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
import { buildEdges, layerAt, type EdgeField } from '../render/edges';
import { Decor, Ground, Prop, WATER_Z, type GameMap } from '../sim/map';
import { buildGroundDetail } from '../sim/groundDetail';
import { BLADE, INK, litColor, paletteData, ROWS, type GpuStyle, type Season } from './palette';
import { FLAME_FRAG, MINI_OBJECT_FRAG, MINI_TERRAIN_FRAG, MINI_WATER_FRAG, OBJECT_FRAG, TERRAIN_FRAG, TOON_OBJECT_FRAG, TOON_TERRAIN_FRAG, TOON_WATER_FRAG, VERTEX, WATER_FRAG } from './shaders';
import { GPU_STYLES } from './styles';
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
  /** The building meshes among the objects (hidden units get an outline where these cover them). */
  buildings: { mesh: Mesh; key: number; id: number }[];
  minimap: Uint8ClampedArray;
  setSeason(s: Season): void;
  update(time: number): void;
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
    const spec = { kind: b.kind, w: b.w, h: b.h, tier: b.tier, construction: b.construction, variant: b.variant, team: b.team };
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
    case Decor.Scree: {
      const out: Prim[] = [];
      for (let k = 0; k < 6 + (v % 3) * 2; k++) {
        const rr = 0.025 + hash2(v, k, 11) * 0.045;
        out.push(ell((hash2(v, k, 12) - 0.5) * 0.8, (hash2(v, k, 13) - 0.5) * 0.8, rr * 0.4, rr, rr * 0.85, rr * 0.7, M.Rock, k));
      }
      return out;
    }
    case Decor.Reeds: {
      const out: Prim[] = [];
      for (let k = 0; k < 6 + (v % 3); k++) {
        const x = (hash2(v, k, 21) - 0.5) * 0.5, y = (hash2(v, k, 22) - 0.5) * 0.5, h = 0.28 + hash2(v, k, 23) * 0.2;
        out.push({ t: 'cone', c: [x, y], r0: 0.016, r1: 0.006, z0: 0, z1: h, mat: M.Leaves, tint: k });
        if (hash2(v, k, 24) < 0.4) out.push({ t: 'cyl', c: [x, y], r: 0.022, z0: h * 0.62, z1: h * 0.82, mat: M.Bark });
      }
      return out;
    }
    case Decor.LilyPads: {
      const out: Prim[] = [];
      for (let k = 0; k < 2 + (v % 2); k++) {
        const x = (hash2(v, k, 31) - 0.5) * 0.6, y = (hash2(v, k, 32) - 0.5) * 0.6, rr = 0.09 + hash2(v, k, 33) * 0.06;
        out.push({ t: 'cyl', c: [x, y], r: rr, z0: 0.005, z1: 0.02, mat: M.Leaves, tint: k });
        if (k === 0 && v % 3 === 0) out.push(ell(x, y, 0.04, 0.035, 0.035, 0.03, M.PlasterWhite));
      }
      return out;
    }
    case Decor.Log: {
      // a fallen log along a world axis: an 8-sided prism
      const along = v % 2 ? 'y' : 'x', rr = 0.075, half = 0.32, zc = rr * 0.85;
      const planes: [number, number, number, number][] = along === 'x' ? [[1, 0, 0, half], [-1, 0, 0, half]] : [[0, 1, 0, half], [0, -1, 0, half]];
      for (let q = 0; q < 8; q++) {
        const a = ((q + 0.5) / 8) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        planes.push(along === 'x' ? [0, c, sn, sn * zc + rr] : [c, 0, sn, sn * zc + rr]);
      }
      return [{ t: 'poly', planes, mat: M.Bark }];
    }
    case Decor.Clover: {
      const out: Prim[] = [];
      for (let k = 0; k < 5; k++) {
        const x = (hash2(v, k, 41) - 0.5) * 0.7, y = (hash2(v, k, 42) - 0.5) * 0.7;
        out.push(ell(x, y, 0.012, 0.045, 0.045, 0.014, M.Leaves, k));
        if (k % 2 === 0) out.push(ell(x + 0.03, y - 0.02, 0.03, 0.014, 0.014, 0.014, M.PlasterWhite));
      }
      return out;
    }
    default: return [];
  }
}

/** Materials that never get a Toon outline (glass, decals, glowing flat bits). */
const NO_INK = new Set<number>([M.Glass, M.GlassLit, M.DoorGlass, M.PokeBall, M.SignP, M.SignM, M.Fire, M.FieldLine, M.WaterPool, BLADE]);

export function buildGpuScene(map: GameMap, T: number, season: Season, style: GpuStyle): GpuScene {
  const n = map.n;
  map.freezeCuts();
  const st = GPU_STYLES[style];
  const ink: InkOptions | undefined = st.ink
    ? { width: st.ink.width * T, fullSize: st.ink.fullSize * T, minScale: st.ink.minScale, minSize: st.ink.minSize * T, thin: st.ink.thin, skip: NO_INK, mat: INK }
    : undefined;
  const H = T * CONFIG.cliffHeightTiles;
  const proj = makeProj(T, H);
  const kz = H / T;
  const toCam: V3 = (() => { const l = Math.hypot(kz, kz, 1); return [kz / l, kz / l, 1 / l]; })();
  // Miniature: rounded clay edges on boxes and cylinder rims
  const mc = CONFIG.art.miniature;
  const round = style === 'miniature' ? { bevel: mc.bevel, maxFrac: mc.bevelMaxFrac, minSize: mc.bevelMinSize } : undefined;

  // ---------------- data textures ----------------
  const info = tileInfo(map);
  const tileData = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j), o = k * 4;
      tileData[o] = TERRAIN_TOP[map.ground[k]] ?? M.Grass;
      tileData[o + 1] = info.lower[k] | (map.cliffCut(i, j) << 4);
      tileData[o + 2] = info.higher[k];
      tileData[o + 3] = Math.min(3, map.level[k]) * 64 + (map.variant[k] % 64);
    }
  // organic borders (shared with the baked styles): smooth material fields and shore distances
  const edges = buildEdges(map);
  const EW = edges.W;
  const shoreData = new Uint8Array(EW * EW * 4), edgeA = new Uint8Array(EW * EW * 4), edgeB = new Uint8Array(EW * EW * 4);
  const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let c = 0; c < EW * EW; c++) {
    const o = c * 4, f = c * 8;
    shoreData[o] = u8(edges.toWater[c] / 3.2);
    shoreData[o + 1] = u8(edges.toLand[c] / 3.2);
    // B: ford mask, 1 in shallow water and on land, fading to 0 in deep water
    const deep = edges.f[f + 7];
    shoreData[o + 2] = u8(1 - Math.min(1, Math.max(0, (deep - 0.3) / 0.4)));
    shoreData[o + 3] = 255;
    for (let L = 1; L <= 4; L++) edgeA[o + L - 1] = u8(edges.f[f + L]);
    for (let L = 5; L <= 7; L++) edgeB[o + L - 5] = u8(edges.f[f + L]);
    edgeB[o + 3] = 255;
  }
  // ground variety tones (R forest floor, G wear), shared with the baked styles
  const gd = buildGroundDetail(map);
  const groundData = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) { groundData[k * 4] = u8(gd.forest[k]); groundData[k * 4 + 1] = u8(gd.wear[k]); groundData[k * 4 + 3] = 255; }
  const cast = casters(map);
  const shadows = new ShadowGrids(map, cast, st.shadow);
  const textures = {
    tile: dataTex(n, n, tileData, false),
    shore: dataTex(EW, EW, shoreData, true),
    edgeA: dataTex(EW, EW, edgeA, true),
    edgeB: dataTex(EW, EW, edgeB, true),
    ground: dataTex(n, n, groundData, true),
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
  const mk = (frag: string, name: string, extra: Record<string, unknown>) =>
    new Shader({ glProgram: GlProgram.from({ vertex: `#version 300 es\n${VERTEX}`, fragment: `#version 300 es\n${frag}`, name }), resources: { gpuUniforms: uniforms, uPalette: palette(), ...extra } });
  const frags = style === 'toon' ? [TOON_TERRAIN_FRAG, TOON_WATER_FRAG, TOON_OBJECT_FRAG]
    : style === 'miniature' ? [MINI_TERRAIN_FRAG, MINI_WATER_FRAG, MINI_OBJECT_FRAG]
    : [TERRAIN_FRAG, WATER_FRAG, OBJECT_FRAG];
  const shaders = {
    terrain: mk(frags[0], `${style}-terrain`, { uTileTex: textures.tile.source, uShadow: textures.shadow.source, uShore: textures.shore.source, uEdgeA: textures.edgeA.source, uEdgeB: textures.edgeB.source, uGround: textures.ground.source }),
    water: mk(frags[1], `${style}-water`, { uShore: textures.shore.source, uShadow: textures.shadow.source }),
    object: mk(frags[2], `${style}-object`, {}),
    flame: mk(FLAME_FRAG, `${style}-flame`, {}),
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
    if (q.mat === M.Bank) continue; // the organic shore replaces the little bank walls
    const isWater = q.face === 0 && (q.mat === M.Water || q.mat === M.Shallow);
    const tb = raised ? group(i + j + map.topHeight(i, j)) : ground;
    const b = isWater ? waterB : tb;
    if (q.face === 0 && !edges.fixed[q.owner]) {
      const lv = map.level[q.owner];
      if (isWater) {
        // land that reaches into the water tile: drawn by the terrain shader at land height (water parts discard)
        const up = (v: V3): V3 => [v[0], v[1], lv];
        const n0: V3 = [0, 0, 1];
        for (let t = 1; t + 1 < q.pts.length; t++) tb.tri(up(q.pts[0]), up(q.pts[t]), up(q.pts[t + 1]), n0, n0, n0, q.mat, [0, 0], [0, 0], [0, 0], 0, 0, 0);
      } else if (nearWaterSameLevel(map, i, j)) {
        // water under shore land, seen where the organic water edge reaches into this tile
        const dn = (v: V3): V3 => [v[0], v[1], lv + WATER_Z];
        const n0: V3 = [0, 0, 1];
        for (let t = 1; t + 1 < q.pts.length; t++) waterB.tri(dn(q.pts[0]), dn(q.pts[t]), dn(q.pts[t + 1]), n0, n0, n0, M.Water, [0, 0], [0, 0], [0, 0], 0, 0, 0);
      }
    }
    const n3 = q.n;
    if (q.face === 0) {
      for (let t = 1; t + 1 < q.pts.length; t++) b.tri(q.pts[0], q.pts[t], q.pts[t + 1], n3, n3, n3, q.mat, [0, 0], [0, 0], [0, 0], 0, 0, 0);
    } else {
      const [a, bb, c, d] = q.pts;
      const top = Math.max(a[2], bb[2]);
      // faces carry (face, bottom z) in uv and their top height in hz
      const uvA: [number, number] = [q.face, d[2]], uvB: [number, number] = [q.face, c[2]];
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
      const ringTree = !map.inPlay(i, j) ? CONFIG.art.boundary.treeDetail : 0.85; // the dim boundary gets lighter meshes
      if (prims.length) tessellate(prims, objGroup(key), { origin: [cx, cy, z], toCam, round, detail: map.prop[k] === Prop.Tree ? ringTree : 1 });
      const d = map.decor[k];
      if (d !== Decor.None && map.prop[k] === Prop.None) tessellate(decorPrims(d, map.variant[k]), objGroup(key - 0.3), { origin: [cx + (hash2(i, j, 2) - 0.5) * 0.3, cy + (hash2(i, j, 3) - 0.5) * 0.3, z], toCam, round, detail: 0.6 });
      if (map.prop[k] === Prop.None && map.building[k] < 0 && !edges.fixed[k] && (edges.prio[k] === 2 || edges.near[k])) addTallGrass(map, edges, i, j, z, objGroup(key - 0.45), objGroup(key + 0.45));
      if (map.ground[k] === Ground.Bridge) {
        const wet = (a: number, b: number) => map.inside(a, b) && map.isWater(a, b);
        if (wet(i, j - 1)) tessellate(PROPS.bridgeRail('x'), objGroup(i + j + 0.05), { origin: [i, j, 0], toCam, round });
        if (wet(i, j + 1)) tessellate(PROPS.bridgeRail('x'), objGroup(i + j + 1.9), { origin: [i, j + 0.88, 0], toCam, round });
        if (wet(i - 1, j)) tessellate(PROPS.bridgeRail('y'), objGroup(i + j + 0.05), { origin: [i, j, 0], toCam, round });
        if (wet(i + 1, j)) tessellate(PROPS.bridgeRail('y'), objGroup(i + j + 1.9), { origin: [i + 0.88, j, 0], toCam, round });
      }
    }

  // ---------------- buildings ----------------
  const objects: { mesh: Mesh; key: number }[] = [];
  const buildingMeshes: { mesh: Mesh; key: number; id: number }[] = [];
  const flames: Mesh[] = [];
  for (const b of map.buildings) {
    const spec = { kind: b.kind, w: b.w, h: b.h, tier: b.tier, construction: b.construction, variant: b.variant, team: b.team };
    const bb = new Builder(kz);
    tessellate(buildingModel(spec), bb, { origin: [b.x, b.y, b.level], toCam, round, clipGround: true });
    const mesh = makeMesh(bb, shaders.object, proj, ink);
    if (mesh) {
      const o = { mesh, key: b.x + b.y + (b.w + b.h) / 2 + b.level };
      objects.push(o);
      buildingMeshes.push({ ...o, id: b.id });
    }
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

  const allShaders = Object.values(shaders);
  return {
    ground: groundMesh ? [groundMesh] : [],
    water: waterMesh ? [waterMesh] : [],
    objects,
    buildings: buildingMeshes,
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
    destroy() {
      for (const t of Object.values(textures)) t.destroy(true);
      for (const sh of allShaders) sh.destroy();
    },
  };
}

/** Tall grass as blades: the half behind the tile centre and the half in front (hides Pokémon's feet). */
function addTallGrass(map: GameMap, edges: EdgeField, i: number, j: number, z: number, back: Builder, front: Builder) {
  const k0 = map.idx(i, j);
  const v = map.variant[k0];
  for (let a = 0; a < 4; a++)
    for (let c = 0; c < 4; c++) {
      const fx = (a + 0.5) / 4 + (hash2(i * 4 + a, j * 4 + c, v) - 0.5) * 0.15;
      const fy = (c + 0.5) / 4 + (hash2(i * 4 + a, j * 4 + c, v + 9) - 0.5) * 0.15;
      const b = fx + fy < 1 ? back : front;
      const bx = i + fx, by = j + fy;
      if (layerAt(edges, k0, bx, by) !== 2) continue; // only where the organic tall-grass patch is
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

function nearWaterSameLevel(map: GameMap, i: number, j: number): boolean {
  if (map.ramp[map.idx(i, j)] >= 0) return false;
  const lv = map.level[map.idx(i, j)];
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const ni = i + di, nj = j + dj;
      if (map.inside(ni, nj) && map.isWater(ni, nj) && map.level[map.idx(ni, nj)] === lv) return true;
    }
  return false;
}
