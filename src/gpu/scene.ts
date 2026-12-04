// Builds the GPU-drawn scene for the Painted and Toon styles: meshes for terrain, water, props,
// decor, tall grass, buildings and campfire flames, plus the data textures the shaders read (tile
// info, shore distance, soft shadows, season palettes). Meshes are grouped by depth key so they
// sort with the Pokémon sprites like everything else. Toon adds ink outlines to model parts.
import { BufferImageSource, Geometry, GlProgram, Mesh, Shader, Texture, UniformGroup } from 'pixi.js';
import { CONFIG } from '../config';
import { buildingHeight, buildingModel } from '../models/buildings';
import { box, cyl, ell } from '../models/parts';
import { makeProps } from '../packs/common';
import { M } from '../render/materials';
import { ShadowGrids, type Caster } from '../render/shadows';
import { makeProj, terrainPolys, tileInfo, type Proj } from '../render/terrain';
import type { Prim } from '../render/trace';
import { hash2 } from '../render/util';
import { Decor, Ground, Prop, type GameMap } from '../sim/map';
import { BLADE, INK, litColor, paletteData, ROWS, type GpuStyle, type Season } from './palette';
import { FLAME_FRAG, GBUF_FRAG, OBJECT_FRAG, TERRAIN_FRAG, TOON_OBJECT_FRAG, TOON_TERRAIN_FRAG, TOON_WATER_FRAG, VERTEX, WATER_FRAG } from './shaders';
import { GPU_STYLES, PIXEL3D } from './styles';
import { Builder, tessellate, type InkOptions } from './tessellate';

type V3 = [number, number, number];

const PROPS = makeProps({ lobes: 7, canopy: 1.12, trunk: 1.05, pineTiers: 4 });

function dataTex(w: number, h: number, data: Uint8Array, smooth: boolean): Texture {
  return new Texture({
    source: new BufferImageSource({ resource: data, width: w, height: h, scaleMode: smooth ? 'linear' : 'nearest', alphaMode: 'no-premultiply-alpha' }),
  });
}

function makeMesh(b: Builder, shader: Shader, proj: Proj, ink?: InkOptions): Mesh | null {
  if (!b.triCount) return null;
  const d = b.finish((x, y, z) => proj.p(x, y, z), ink);
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: d.aPosition, format: 'float32x2' },
      aWorld: { buffer: d.aWorld, format: 'float32x3' },
      aNormal: { buffer: d.aNormal, format: 'float32x3' },
      aMat: { buffer: d.aMat, format: 'float32' },
      aUV: { buffer: d.aUV, format: 'float32x2' },
      aHz: { buffer: d.aHz, format: 'float32' },
    },
    indexBuffer: d.index,
  });
  return new Mesh({ geometry, shader } as never) as unknown as Mesh;
}

export interface GpuScene {
  ground: Mesh[];
  water: Mesh[];
  /** Depth-sorted meshes (raised terrain, props, buildings, grass, flames) with their keys. */
  objects: { mesh: Mesh; key: number }[];
  minimap: Uint8ClampedArray;
  setSeason(s: Season): void;
  update(time: number): void;
  /** 3D Pixel only: draw the colour, normal or depth of every mesh (same meshes, same order). */
  setPass(pass: 'color' | 'normal' | 'depth'): void;
  destroy(): void;
}

const TERRAIN_TOP: Record<number, M> = {
  [Ground.Grass]: M.Grass, [Ground.TallGrass]: M.TallGrass, [Ground.Flowers]: M.Flowers, [Ground.Dirt]: M.Dirt,
  [Ground.Paved]: M.Paved, [Ground.Sand]: M.Sand, [Ground.Shallow]: M.Shallow, [Ground.Water]: M.Water, [Ground.Bridge]: M.Bridge,
};

/** Shadow casters for props and buildings (same shapes as the pixel bake). */
function casters(map: GameMap): Caster[] {
  const out: Caster[] = [];
  const n = map.n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j), pr = map.prop[k], sub = map.sub[k];
      const cx = i + 0.5, cy = j + 0.5, z = map.heightAt(cx, cy);
      if (pr === Prop.Tree) out.push({ kind: 'blob', x: cx, y: cy, base: z, height: sub === 1 ? 1.3 : 1.5, r: sub === 1 ? 0.45 : 0.66, trunk: 0.07 });
      else if (pr === Prop.Rock) out.push({ kind: 'blob', x: cx, y: cy, base: z, height: 0.15 + sub * 0.12, r: 0.25 + sub * 0.12, trunk: 0 });
      else if (pr === Prop.Bush) out.push({ kind: 'blob', x: cx, y: cy, base: z, height: 0.3, r: 0.36, trunk: 0 });
      else if (pr === Prop.Pillar) out.push({ kind: 'rect', x0: cx - 0.2, y0: cy - 0.2, x1: cx + 0.2, y1: cy + 0.2, base: z, height: sub ? 0.9 : 1.7 });
      else if (pr === Prop.RuinWall) out.push({ kind: 'rect', x0: cx - 0.45, y0: cy - 0.15, x1: cx + 0.45, y1: cy + 0.15, base: z, height: 0.7 });
      else if (pr === Prop.Statue) out.push({ kind: 'rect', x0: cx - 0.3, y0: cy - 0.3, x1: cx + 0.3, y1: cy + 0.3, base: z, height: 1.6 });
    }
  for (const b of map.buildings) {
    const spec = { kind: b.kind, w: b.w, h: b.h, tier: b.tier, construction: b.construction, variant: b.variant };
    out.push({ kind: 'rect', x0: b.x + 0.1, y0: b.y + 0.1, x1: b.x + b.w - 0.1, y1: b.y + b.h - 0.1, base: b.level, height: buildingHeight(spec) });
  }
  return out;
}

function decorPrims(d: Decor, v: number): Prim[] {
  const r = (s: number) => hash2(v, s, 5);
  switch (d) {
    case Decor.Stones: return [ell(-0.12, 0.05, 0.03, 0.09, 0.08, 0.06, M.Rock, 1), ell(0.1, -0.06, 0.02, 0.07, 0.06, 0.05, M.Rock, 2), ell(0.02, 0.15, 0.02, 0.05, 0.05, 0.04, M.Rock, 3)];
    case Decor.Mushrooms: return [cyl(0, 0, 0.03, 0, 0.1, M.PlasterCream), ell(0, 0, 0.11, 0.08, 0.08, 0.05, M.ClothRed), cyl(0.12, 0.08, 0.02, 0, 0.07, M.PlasterCream), ell(0.12, 0.08, 0.08, 0.055, 0.055, 0.035, M.ClothRed)];
    case Decor.Stump: return [cyl(0, 0, 0.16, 0, 0.14, M.Bark, M.Log)];
    case Decor.Rubble: return [box(-0.15, -0.05, 0, 0.0, 0.1, 0.08, M.Ruin, undefined, 1), box(0.05 + r(1) * 0.05, -0.12, 0, 0.18, 0.0, 0.06, M.Ruin, undefined, 2)];
    default: return [];
  }
}

/** Materials that never get a Toon outline (glass, decals, glowing flat bits). */
const NO_INK = new Set<number>([M.Glass, M.GlassLit, M.DoorGlass, M.PokeBall, M.SignP, M.SignM, M.Fire, M.FieldLine, M.WaterPool, BLADE]);

export function buildGpuScene(map: GameMap, T: number, season: Season, style: GpuStyle, opts: { pixel?: boolean } = {}): GpuScene {
  const n = map.n;
  const st = GPU_STYLES[style];
  const ink: InkOptions | undefined = st.ink
    ? { width: st.ink.width * T, fullSize: st.ink.fullSize * T, minScale: st.ink.minScale, minSize: st.ink.minSize * T, thin: st.ink.thin, skip: NO_INK, mat: INK }
    : undefined;
  const H = T * CONFIG.cliffHeightTiles;
  const proj = makeProj(T, H);
  const kz = H / T;
  const toCam: V3 = (() => { const l = Math.hypot(kz, kz, 1); return [kz / l, kz / l, 1 / l]; })();

  // ---------------- data textures ----------------
  const info = tileInfo(map);
  const tileData = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j), o = k * 4;
      tileData[o] = TERRAIN_TOP[map.ground[k]] ?? M.Grass;
      tileData[o + 1] = info.lower[k];
      tileData[o + 2] = info.higher[k];
      tileData[o + 3] = Math.min(3, map.level[k]) * 64 + (map.variant[k] % 64);
    }
  const R = 8;
  const shoreData = new Uint8Array(n * R * n * R * 4);
  for (let cy = 0; cy < n * R; cy++)
    for (let cx = 0; cx < n * R; cx++) {
      const x = (cx + 0.5) / R, y = (cy + 0.5) / R;
      const ti = Math.floor(x), tj = Math.floor(y);
      if (!info.nearWater[map.idx(ti, tj)]) { shoreData[(cy * n * R + cx) * 4] = 255; shoreData[(cy * n * R + cx) * 4 + 1] = 255; continue; }
      const wet = map.isWater(ti, tj);
      let best = 3.2;
      for (let dj = -3; dj <= 3; dj++)
        for (let di = -3; di <= 3; di++) {
          const ni = ti + di, nj = tj + dj;
          if (!map.inside(ni, nj) || map.isWater(ni, nj) === wet) continue;
          const dx = x < ni ? ni - x : x > ni + 1 ? x - ni - 1 : 0, dy = y < nj ? nj - y : y > nj + 1 ? y - nj - 1 : 0;
          best = Math.min(best, Math.hypot(dx, dy));
        }
      const o = (cy * n * R + cx) * 4;
      shoreData[o] = wet ? 0 : (best / 3.2) * 255;
      shoreData[o + 1] = wet ? (best / 3.2) * 255 : 0;
      shoreData[o + 3] = 255;
    }
  // B: soft "shallow ford" mask (box-blurred), so fords fade into deep water instead of tile steps
  {
    const W = n * R, tmp = new Float32Array(W * W), rad = 5;
    for (let cy = 0; cy < W; cy++)
      for (let cx = 0; cx < W; cx++) {
        const ti = Math.floor(cx / R), tj = Math.floor(cy / R);
        tmp[cy * W + cx] = map.ground[map.idx(ti, tj)] === Ground.Shallow || !map.isWater(ti, tj) ? 1 : 0;
      }
    const blur = (src: Float32Array, dx: number, dy: number) => {
      const out = new Float32Array(W * W);
      for (let cy = 0; cy < W; cy++)
        for (let cx = 0; cx < W; cx++) {
          let acc = 0, cnt = 0;
          for (let k = -rad; k <= rad; k++) {
            const x = cx + k * dx, y = cy + k * dy;
            if (x < 0 || y < 0 || x >= W || y >= W) continue;
            acc += src[y * W + x]; cnt++;
          }
          out[cy * W + cx] = acc / cnt;
        }
      return out;
    };
    const bl = blur(blur(tmp, 1, 0), 0, 1);
    for (let k = 0; k < W * W; k++) shoreData[k * 4 + 2] = Math.round(bl[k] * 255);
  }
  const cast = casters(map);
  const shadows = new ShadowGrids(map, cast, st.shadow);
  const textures = {
    tile: dataTex(n, n, tileData, false),
    shore: dataTex(n * R, n * R, shoreData, true),
    shadow: dataTex(shadows.cells, shadows.cells, shadows.rgba(), true),
    summer: dataTex(4, ROWS, paletteData('summer', style), false),
    autumn: dataTex(4, ROWS, paletteData('autumn', style), false),
  };

  // ---------------- shaders ----------------
  const uniforms = new UniformGroup({
    uTime: { value: 0, type: 'f32' },
    uWind: { value: 1, type: 'f32' },
    uTile: { value: T, type: 'f32' },
    uSeason: { value: season === 'autumn' ? 1 : 0, type: 'f32' },
    uMapN: { value: n, type: 'f32' },
    uInk: { value: st.terrainInk, type: 'f32' },
  });
  const palette = () => (season === 'autumn' ? textures.autumn : textures.summer).source;
  const def = opts.pixel ? `#define PIXEL 1\n#define PX_DITHER ${PIXEL3D.bandDither.toFixed(4)}\n` : '';
  const tag = opts.pixel ? `${style}-px` : style;
  const mk = (frag: string, name: string, extra: Record<string, unknown>) =>
    new Shader({ glProgram: GlProgram.from({ vertex: `#version 300 es\n${VERTEX}`, fragment: `#version 300 es\n${def}${frag}`, name }), resources: { gpuUniforms: uniforms, uPalette: palette(), ...extra } });
  const toon = style === 'toon';
  const shaders = {
    terrain: mk(toon ? TOON_TERRAIN_FRAG : TERRAIN_FRAG, `${tag}-terrain`, { uTileTex: textures.tile.source, uShadow: textures.shadow.source, uShore: textures.shore.source }),
    water: mk(toon ? TOON_WATER_FRAG : WATER_FRAG, `${tag}-water`, { uShore: textures.shore.source, uShadow: textures.shadow.source }),
    object: mk(toon ? TOON_OBJECT_FRAG : OBJECT_FRAG, `${tag}-object`, {}),
    flame: mk(FLAME_FRAG, `${tag}-flame`, {}),
  };

  // ---------------- terrain ----------------
  const ground = new Builder(kz), waterB = new Builder(kz);
  const groups = new Map<number, Builder>();
  const group = (key: number) => {
    const q = Math.round(key * 100);
    let b = groups.get(q);
    if (!b) { b = new Builder(kz); groups.set(q, b); }
    return b;
  };
  for (const q of terrainPolys(map, proj)) {
    const i = q.owner % n, j = Math.floor(q.owner / n);
    const raised = map.raised(i, j);
    const isWater = q.face === 0 && (q.mat === M.Water || q.mat === M.Shallow);
    const b = isWater ? waterB : raised ? group(i + j + map.topHeight(i, j)) : ground;
    const [a, bb, c, d] = q.pts;
    const top = Math.max(a[2], bb[2]);
    // faces carry (face, bottom z) in uv and their top height in hz
    const uvA: [number, number] = [q.face, d[2]], uvB: [number, number] = [q.face, c[2]];
    const n3 = q.n;
    if (q.face === 0) {
      b.tri(a, bb, c, n3, n3, n3, q.mat, [0, 0], [0, 0], [0, 0], 0, 0, 0);
      b.tri(a, c, d, n3, n3, n3, q.mat, [0, 0], [0, 0], [0, 0], 0, 0, 0);
    } else {
      b.tri(a, bb, c, n3, n3, n3, q.mat, uvA, uvB, uvB, top, top, top);
      b.tri(a, c, d, n3, n3, n3, q.mat, uvA, uvB, uvA, top, top, top);
    }
  }

  // ---------------- props, decor, tall grass, rails ----------------
  const objB = new Map<number, Builder>();
  const objGroup = (key: number) => {
    const q = Math.round(key * 100);
    let b = objB.get(q);
    if (!b) { b = new Builder(kz); objB.set(q, b); }
    return b;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      const cx = i + 0.5, cy = j + 0.5, z = map.heightAt(cx, cy);
      const v = map.variant[k] % 4, sub = map.sub[k];
      const key = cx + cy + z;
      let prims: Prim[] = [];
      switch (map.prop[k]) {
        case Prop.Tree: prims = PROPS.tree(sub, v); break;
        case Prop.Rock: prims = PROPS.rock(sub, v % 2); break;
        case Prop.Bush: prims = PROPS.bush(sub, v % 2); break;
        case Prop.Pillar: prims = PROPS.pillar(sub); break;
        case Prop.RuinWall: prims = PROPS.ruinWall(sub); break;
        case Prop.Statue: prims = PROPS.statue(); break;
      }
      if (prims.length) tessellate(prims, objGroup(key), { origin: [cx, cy, z], toCam, detail: map.prop[k] === Prop.Tree ? 0.85 : 1 });
      const d = map.decor[k];
      if (d !== Decor.None && map.prop[k] === Prop.None) tessellate(decorPrims(d, map.variant[k]), objGroup(key - 0.3), { origin: [cx + (hash2(i, j, 2) - 0.5) * 0.3, cy + (hash2(i, j, 3) - 0.5) * 0.3, z], toCam, detail: 0.6 });
      if (map.ground[k] === Ground.TallGrass && map.prop[k] === Prop.None && map.building[k] < 0) addTallGrass(map, i, j, z, objGroup(key - 0.45), objGroup(key + 0.45));
      if (map.ground[k] === Ground.Bridge) {
        const wet = (a: number, b: number) => map.inside(a, b) && map.isWater(a, b);
        if (wet(i, j - 1)) tessellate(PROPS.bridgeRail('x'), objGroup(i + j + 0.05), { origin: [i, j, 0], toCam });
        if (wet(i, j + 1)) tessellate(PROPS.bridgeRail('x'), objGroup(i + j + 1.9), { origin: [i, j + 0.88, 0], toCam });
        if (wet(i - 1, j)) tessellate(PROPS.bridgeRail('y'), objGroup(i + j + 0.05), { origin: [i, j, 0], toCam });
        if (wet(i + 1, j)) tessellate(PROPS.bridgeRail('y'), objGroup(i + j + 1.9), { origin: [i + 0.88, j, 0], toCam });
      }
    }

  // ---------------- buildings ----------------
  const objects: { mesh: Mesh; key: number }[] = [];
  const flames: Mesh[] = [];
  for (const b of map.buildings) {
    const spec = { kind: b.kind, w: b.w, h: b.h, tier: b.tier, construction: b.construction, variant: b.variant };
    const bb = new Builder(kz);
    tessellate(buildingModel(spec), bb, { origin: [b.x, b.y, b.level], toCam, clipGround: true });
    const mesh = makeMesh(bb, shaders.object, proj, ink);
    if (mesh) objects.push({ mesh, key: b.x + b.y + (b.w + b.h) / 2 + b.level });
    if (b.kind === 'campfire' && !b.construction) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const flame = flameMesh(proj, cx, cy, b.level + 0.08, T, shaders.flame);
      flames.push(flame);
      objects.push({ mesh: flame, key: cx + cy + b.level + 0.2 });
    }
  }

  for (const [q, b] of groups) { const mesh = makeMesh(b, shaders.terrain, proj); if (mesh) objects.push({ mesh, key: q / 100 }); }
  for (const [q, b] of objB) { const mesh = makeMesh(b, shaders.object, proj, ink); if (mesh) objects.push({ mesh, key: q / 100 }); }
  const groundMesh = makeMesh(ground, shaders.terrain, proj);
  const waterMesh = makeMesh(waterB, shaders.water, proj);

  const gbuf = opts.pixel
    ? {
      normal: new Shader({ glProgram: GlProgram.from({ vertex: `#version 300 es\n${VERTEX}`, fragment: `#version 300 es\n${GBUF_FRAG(0, kz)}`, name: 'gbuf-normal' }), resources: { gpuUniforms: uniforms } }),
      depth: new Shader({ glProgram: GlProgram.from({ vertex: `#version 300 es\n${VERTEX}`, fragment: `#version 300 es\n${GBUF_FRAG(1, kz)}`, name: 'gbuf-depth' }), resources: { gpuUniforms: uniforms } }),
    }
    : null;
  const allMeshes: { mesh: Mesh; shader: Shader }[] = [];
  for (const m of [groundMesh, waterMesh, ...objects.map((o) => o.mesh)]) if (m && !flames.includes(m)) allMeshes.push({ mesh: m, shader: m.shader as Shader });
  const allShaders: Shader[] = [...Object.values(shaders), ...(gbuf ? [gbuf.normal, gbuf.depth] : [])];
  return {
    ground: groundMesh ? [groundMesh] : [],
    water: waterMesh ? [waterMesh] : [],
    objects,
    minimap: minimapColors(map, season, style),
    setSeason(s) {
      season = s;
      uniforms.uniforms.uSeason = s === 'autumn' ? 1 : 0;
      for (const sh of allShaders) sh.resources.uPalette = palette();
      this.minimap = minimapColors(map, s, style);
    },
    update(time) {
      uniforms.uniforms.uTime = time;
    },
    setPass(pass) {
      if (!gbuf) return;
      // flames are left out of the normal and depth passes: their pixels take the ground's depth
      for (const f of flames) f.visible = pass === 'color';
      for (const { mesh, shader } of allMeshes) (mesh as unknown as { shader: Shader }).shader = pass === 'color' ? shader : gbuf[pass];
    },
    destroy() {
      for (const t of Object.values(textures)) t.destroy(true);
      for (const sh of allShaders) sh.destroy();
    },
  };
}

/** Tall grass as blades: the half behind the tile centre and the half in front (hides Pokémon's feet). */
function addTallGrass(map: GameMap, i: number, j: number, z: number, back: Builder, front: Builder) {
  const v = map.variant[map.idx(i, j)];
  for (let a = 0; a < 4; a++)
    for (let c = 0; c < 4; c++) {
      const fx = (a + 0.5) / 4 + (hash2(i * 4 + a, j * 4 + c, v) - 0.5) * 0.15;
      const fy = (c + 0.5) / 4 + (hash2(i * 4 + a, j * 4 + c, v + 9) - 0.5) * 0.15;
      const b = fx + fy < 1 ? back : front;
      const bx = i + fx, by = j + fy;
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI + hash2(a, c, k + v) * 0.6;
        const h = 0.32 + hash2(a + k, c, 3) * 0.16;
        const dx = Math.cos(ang) * 0.05, dy = Math.sin(ang) * 0.05;
        const tip: V3 = [bx + dx * 3, by + dy * 3, z + h];
        const n: V3 = [0.5, 0.5, 0.7];
        b.tri([bx - dy * 0.5, by + dx * 0.5, z], [bx + dy * 0.5, by - dx * 0.5, z], tip, n, n, n, BLADE, [0, 0], [0, 0], [0, 0], 0, 0, h);
      }
    }
}

function flameMesh(proj: Proj, x: number, y: number, z: number, T: number, shader: Shader): Mesh {
  const [sx, sy] = proj.p(x, y, z);
  const w = T * 0.28, h = T * 0.75;
  const pos = new Float32Array([sx - w, sy, sx + w, sy, sx + w, sy - h, sx - w, sy - h]);
  const world = new Float32Array([x, y, z, x, y, z, x, y, z, x, y, z]);
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: pos, format: 'float32x2' },
      aWorld: { buffer: world, format: 'float32x3' },
      aNormal: { buffer: new Float32Array(12).fill(0.5), format: 'float32x3' },
      aMat: { buffer: new Float32Array(4).fill(M.Fire), format: 'float32' },
      aUV: { buffer: new Float32Array([-1, 0, 1, 0, 1, 1, -1, 1]), format: 'float32x2' },
      aHz: { buffer: new Float32Array(4), format: 'float32' },
    },
    indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  return new Mesh({ geometry, shader } as never) as unknown as Mesh;
}

function minimapColors(map: GameMap, season: Season, style: GpuStyle): Uint8ClampedArray {
  const n = map.n;
  const out = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      const p = map.prop[k];
      const m = p === Prop.Tree ? (map.sub[k] === 1 ? M.LeavesPine : map.sub[k] === 2 ? M.LeavesAutumn : M.Leaves)
        : p === Prop.Rock ? M.Rock : p === Prop.Bush ? M.Leaves : p !== Prop.None ? M.Ruin : (TERRAIN_TOP[map.ground[k]] ?? M.Grass);
      const c = litColor(season, m, style);
      const f = 1 + map.level[k] * 0.06;
      out[k * 4] = Math.min(255, c[0] * f); out[k * 4 + 1] = Math.min(255, c[1] * f); out[k * 4 + 2] = Math.min(255, c[2] * f); out[k * 4 + 3] = 255;
    }
  return out;
}
