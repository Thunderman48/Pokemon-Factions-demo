// Gen 3 Route: modelled on the Emerald / FireRed overworld (owner's reference 1). Soft teal-green
// grass with little tufts, flat colour bands (no dithering), rocky ledges with dark outlines, pale
// mint rims around paths and sand, stone stairs, bright water with white foam.
import { M } from '../render/materials';
import { hash2, hex, noise2, pick, put, ramp, type RGB } from '../render/util';
import { Ground, Prop, type GameMap } from '../sim/map';
import { Buf, brightness, makeProps, stamp } from './common';
import { BASE_RAMPS, makeRamps, shadeObjectGeneric, type Style } from './materials';
import type { PixelPack, Sprite2D, Surface } from './types';

const C = {
  grass: ramp('#3b8a64', '#4ea676', '#5fb887', '#74c898', '#9fdcb6'),
  grassHigh: ramp('#4a8a5a', '#5ea46a', '#72b87a', '#8ac88e', '#b0deb0'),
  grassTop: ramp('#5a8c56', '#6ea666', '#84ba76', '#9ccb8c', '#c2e2b0'),
  tallBase: ramp('#357a4c', '#428c58', '#52a064'),
  dirt: ramp('#9c6c3a', '#bc8c54', '#d4aa6c', '#e8c68a'),
  sand: ramp('#c4a25c', '#d8bc78', '#eacf94', '#f8e6b8'),
  paved: ramp('#5c5852', '#8c877c', '#aca698', '#cac4b4', '#e2dccc'),
  stairs: ramp('#5a5652', '#949088', '#bcb8ae', '#dedad0'),
  cliff: ramp('#3e2626', '#6e4440', '#94605a', '#b47e72', '#d4a292'),
  rock: ramp('#3a3030', '#5e5048', '#84705e', '#a8927a', '#cab49a'),
  bank: ramp('#5e4428', '#83643e', '#a88454', '#c8a46e'),
  water: ramp('#3466bc', '#4580d4', '#5e9ce6', '#8cbcf4', '#d4eeff'),
  shallow: ramp('#4692c8', '#5eaad8', '#7ec2e6', '#aadcf2'),
  bridge: ramp('#4e2c14', '#7a4a24', '#9e6634', '#c0864c'),
  bridgeSide: ramp('#2e1a0e', '#4e2e18', '#6e4426'),
  rim: hex('#b6eccb'),
  foam: hex('#eef8ff'),
  outline: hex('#2a3630'),
  tuft: hex('#3e9068'),
  flowers: [hex('#f05a5a'), hex('#fafafa'), hex('#f8d048'), hex('#f290c8')],
};

const STYLE: Style = { amb: 0.26, diff: 0.56, shadowK: 0.5, aoK: 0.35, dither: 0, pattern: 1 };

const RAMPS = makeRamps({
  [M.Leaves]: ['#1c4a32', '#2a6842', '#3a8650', '#55a862', '#86cc7e'],
  [M.LeavesPine]: ['#143a30', '#1f5444', '#2d7052', '#468e60', '#6eae74'],
  [M.LeavesAutumn]: ['#6a2618', '#a63e1c', '#d86a22', '#f4a236', '#fad66c'],
  [M.Rock]: ['#3c3e4e', '#5c5e70', '#7e808f', '#a6a8b4', '#d0d2d8'],
  [M.Ruin]: ['#4c4842', '#6e6a5e', '#928c7c', '#b6b09c', '#d8d2bc'],
}, BASE_RAMPS);

const frac = (v: number) => v - Math.floor(v);

/**
 * Jittered-cell "stones": f1/f2 = distances (tiles) to the nearest and second-nearest stone centre,
 * du/dv = offset from the nearest centre (tiles), rnd = per-stone random.
 */
export function stones(u: number, v: number, cw: number, ch: number, seed: number) {
  const cu = Math.floor(u / cw), cv = Math.floor(v / ch);
  let f1 = 9, f2 = 9, du = 0, dv = 0, rnd = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const gx = cu + i, gy = cv + j;
      const px = (gx + 0.2 + 0.6 * hash2(gx, gy, seed)) * cw;
      const py = (gy + 0.2 + 0.6 * hash2(gx, gy, seed + 1)) * ch;
      const d = Math.hypot((u - px) / cw, (v - py) / ch) * Math.min(cw, ch);
      if (d < f1) { f2 = f1; f1 = d; du = (u - px) / cw; dv = (v - py) / ch; rnd = hash2(gx, gy, seed + 2); }
      else if (d < f2) f2 = d;
    }
  return { f1, f2, du, dv, rnd };
}

/**
 * Natural rock cliff face: rough boulders in uneven strata, lit on top, dark crevices, the odd crack,
 * grass hanging over the lip and shade at the foot. `lip` is the grass ramp of the ground above.
 */
export function rockFace(s: Surface, rock: RGB[], lip: RGB[]): RGB {
  const side = s.face === 1 ? -1 : s.face === 3 ? -0.5 : 0;
  const fromTop = s.faceH - s.edge;
  const hang = 0.05 + noise2(s.u * 7, 1.3) * 0.12 + (hash2(Math.floor((s.u * s.T) / 3), 7, 3) < 0.2 ? 0.08 : 0);
  if (fromTop < hang) {
    if (fromTop > hang - 1.2 / s.T) return lip[0]; // shade under the overhang
    const li = (fromTop * s.T < 1.5 ? lip.length - 1 : lip.length - 2) + Math.round(side);
    return lip[Math.max(0, Math.min(lip.length - 1, li))];
  }
  const wav = noise2(s.u * 1.3, 5.7) * 0.25;
  const st = stones(s.u, s.v + wav, 0.42, 0.26, 23);
  if ((st.f2 - st.f1) * s.T < 1.2) return rock[0];
  let b = 0.55 + st.dv * 1.5 + (st.rnd - 0.5) * 0.35 + side * 0.35;
  if (Math.abs(noise2(s.u * 6, s.v * 2.5, 9) - 0.5) < 0.03 && st.rnd > 0.5) b -= 0.4; // cracks
  if (s.edge < 0.12) b -= 0.25 * (1 - s.edge / 0.12); // shade at the foot
  return rock[Math.max(1, Math.min(rock.length - 1, Math.round(1 + b * (rock.length - 2))))];
}

/** Cut stone wall (ruins): staggered blocks with lit top edges and moss. */
export function blockFace(s: Surface, stone: RGB[], moss: RGB[]): RGB {
  const side = s.face === 1 ? -1 : 0;
  const fromTop = s.faceH - s.edge;
  const drip = 0.05 + noise2(s.u * 9, 3) * 0.12;
  if (fromTop < drip) return moss[Math.max(0, Math.min(moss.length - 1, (fromTop * s.T < 1.5 ? moss.length - 1 : moss.length - 2) + side))];
  const bw = 0.42, bh = 0.2;
  const row = Math.floor(s.v / bh), off = (row & 1) * bw * 0.5;
  const fu = ((s.u + off) / bw) % 1, fv = (s.v / bh) % 1;
  const px = 1 / s.T;
  if ((fu < 0 ? fu + 1 : fu) * bw < px || (fv < 0 ? fv + 1 : fv) * bh < px) return stone[0];
  let i = 2 + side + (hash2(Math.floor((s.u + off) / bw), row, 4) < 0.3 ? -1 : 0);
  if ((1 - (fv < 0 ? fv + 1 : fv)) * bh < px * 1.5) i += 1;
  if (s.edge < 0.1) i -= 1;
  return stone[Math.max(0, Math.min(stone.length - 1, i))];
}

// tuft: a small "v" of darker grass with a light tip
function tuftShape(dx: number, dy: number, r: number): number {
  if (r < 0.45) {
    // a "w" tuft:  x . x . x / . x . x .
    if (dy === 0 && (dx === -2 || dx === 0 || dx === 2)) return 1;
    if (dy === 1 && (dx === -1 || dx === 1)) return 1;
    if (dy === -1 && (dx === -2 || dx === 2)) return 3;
    return -1;
  }
  if (r < 0.8) {
    // a "v" tuft
    if ((dy === 0 && (dx === -1 || dx === 1)) || (dy === 1 && dx === 0)) return 1;
    if (dy === -1 && (dx === -1 || dx === 1)) return 3;
    return -1;
  }
  // light speck pair
  if (dy === 0 && (dx === 0 || dx === 1)) return 3;
  return -1;
}

function flowerShape(dx: number, dy: number, r: number): number {
  const col = Math.floor(r * 4);
  if (dx === 0 && dy === 0) return 20; // centre
  if ((Math.abs(dx) === 1 && dy === 0) || (dx === 0 && Math.abs(dy) === 1)) return 10 + col;
  if (dx === 0 && dy === 2) return 1; // stem shadow
  return -1;
}

function shadeGrass(s: Surface, out: Uint8ClampedArray, o: number, base: number) {
  const lv = Math.round(s.wz);
  const G = lv >= 2 ? C.grassTop : lv === 1 ? C.grassHigh : C.grass;
  let i = base;
  // soft large patches of lighter grass
  if (noise2(s.wx * 0.9, s.wy * 0.9, 3) > 0.64) i += 1;
  // ramps: lighter when they face the sun, darker when they face away
  if (s.nz < 0.98) i += s.ndl > 0.84 ? 1 : -1;
  if (s.shadow > 0.45) i -= 1;
  if (s.ao > 0.3) i -= 1;
  if (s.ao > 0.75) i -= 1;
  // cliff lip: a light line along the top edge of ledges
  if (s.edge * s.T < 1) { put(out, o, G[4]); return; }
  // pale mint rim around paths, sand and water (Gen 3 style)
  const rim = 0.05 + noise2(s.wx * 6, s.wy * 6) * 0.06;
  if ((s.border < rim && (s.borderMat === M.Dirt || s.borderMat === M.Sand || s.borderMat === M.Paved || s.borderMat === M.Stairs)) || s.shore < rim * 0.8) {
    put(out, o, s.shadow > 0.45 ? G[3] : C.rim);
    return;
  }
  // forest floor: darker grass near trees, with fallen needles and leaves
  const fd = s.forest - noise2(s.wx * 0.7, s.wy * 0.7, 9) * 0.5;
  if (fd > 0.22) i -= 1;
  if (fd > 0.55) i -= 1;
  if (fd > 0.3 && hash2(s.sx, s.sy, 41) < (fd - 0.3) * 0.1) { put(out, o, C.dirt[s.shadow > 0.45 ? 0 : 1]); return; }
  // worn ground near buildings and paths: patches of bare earth ringed by trampled grass
  const wd = s.wear - noise2(s.wx * 2.1, s.wy * 2.1, 13) * 0.72;
  if (wd > 0.4 && s.mat === M.Grass) {
    let d = s.shadow > 0.45 || s.ao > 0.3 ? 1 : 2;
    if (wd < 0.44) d -= 1;
    else if (stamp(s, 0.35, 0.45, 41, 2, pebbles) === 2) d += 1;
    put(out, o, C.dirt[Math.max(0, d)]);
    return;
  }
  const worn = wd > 0.28;
  if (worn) i -= 1;
  if (s.mat === M.Flowers) {
    const f = stamp(s, 0.3, 0.7, 31, 3, flowerShape);
    if (f === 20) { put(out, o, hex('#f8d048')); return; }
    if (f >= 10) { put(out, o, C.flowers[(f - 10) % 4]); return; }
    if (f === 1) { put(out, o, G[Math.max(0, i - 1)]); return; }
  }
  const t = worn ? -1 : stamp(s, 0.34, 0.8, 17, 3, tuftShape);
  if (t === 1) i = Math.min(i, base) - 1;
  else if (t === 3) i = base + 2;
  else if (hash2(s.sx, s.sy, 2) < 0.012) i += 1;
  put(out, o, G[Math.max(0, Math.min(4, i))]);
}

function pebbles(dx: number, dy: number, r: number): number {
  if (dx === 0 && dy === 0) return 0;
  if (r > 0.5 && dx === 1 && dy === 0) return 0;
  if (dx === 0 && dy === -1) return 2;
  return -1;
}

const pack: PixelPack = {
  id: 'classic',
  name: 'Gen 3 Route',
  kind: 'pixel',
  outline: hex('#253028'),
  innerOutline: 0.45,
  terrainOutline: C.outline,
  shadow: { strength: 0.5, soft: 0.08, length: 0.55 },
  waterAnim: 0.7,
  wind: 0.25,
  grade: { saturation: 1.05, contrast: 1.03, brightness: 1.0, warmth: 0, vignette: 0, haze: 0 },

  shadeTerrain(s, out, o) {
    if (s.face !== 0) {
      // ---------- faces ----------
      const side = s.face === 1 ? -1 : 0; // +x faces are on the shadow side
      if (s.mat === M.Bank) {
        const i = s.edge * s.T < 1.5 ? 0 : s.faceH - s.edge < 1 / s.T ? 3 : 2 + side;
        put(out, o, C.bank[Math.max(0, i)]);
        return false;
      }
      if (s.mat === M.BridgeSide) {
        const beam = frac(s.u * 2) < 0.12;
        put(out, o, C.bridgeSide[beam ? 0 : 1 + (side < 0 ? 0 : 1)]);
        return false;
      }
      if (s.mat === M.RockCliff) { put(out, o, rockFace(s, C.rock, s.wz > 1.5 ? C.grassTop : C.grassHigh)); return false; }
      // ruin walls: cut stone blocks
      put(out, o, blockFace(s, C.paved, C.grassTop));
      return false;
    }
    // ---------- tops ----------
    switch (s.mat) {
      case M.Grass: case M.Flowers:
        shadeGrass(s, out, o, 2);
        return false;
      case M.TallGrass: {
        let i = 1;
        if (s.shadow > 0.45 || s.ao > 0.4) i = 0;
        if (hash2(s.sx >> 1, s.sy >> 1, 5) < 0.2) i = Math.min(2, i + 1);
        put(out, o, C.tallBase[i]);
        return false;
      }
      case M.Dirt: case M.Sand: {
        const r = s.mat === M.Dirt ? C.dirt : C.sand;
        let i = 2;
        if (s.shadow > 0.45 || s.ao > 0.4) i = 1;
        if (s.border * s.T < 1.5 && s.borderMat !== M.Dirt && s.borderMat !== M.Sand) i -= 1;
        const p = stamp(s, 0.35, 0.45, 41, 2, pebbles);
        if (p === 0) i = Math.max(0, i - 1);
        else if (p === 2) i = Math.min(3, i + 1);
        // wet sand at the waterline
        if (s.shore < 0.12) i = Math.max(0, i - 1);
        put(out, o, r[Math.max(0, i)]);
        return false;
      }
      case M.Paved: {
        const bw = 0.5;
        const r = Math.floor(s.v / bw), off = (r & 1) * bw * 0.5;
        const fu = frac((s.u + off) / bw), fv = frac(s.v / bw);
        const px = 1 / s.T;
        let i = 3;
        if (fu * bw < px || fv * bw < px) i = 1;
        else if ((1 - fv) * bw < px || (1 - fu) * bw < px) i = 4;
        else if (hash2(Math.floor((s.u + off) / bw), r, 3) < 0.25) i = 2;
        if (s.shadow > 0.45 || s.ao > 0.4) i -= 1;
        put(out, o, C.paved[Math.max(0, i)]);
        return false;
      }
      case M.Stairs: {
        const f = frac(s.wz * 4 + 0.02);
        let i = f < 0.2 ? 0 : f > 0.82 ? 3 : 2;
        if (s.shadow > 0.45) i = Math.max(0, i - 1);
        put(out, o, C.stairs[i]);
        return false;
      }
      case M.Bridge: {
        const gap = frac(s.wx * 4) * 0.25 * s.T < 1;
        let i = gap ? 0 : 2 + (hash2(Math.floor(s.wx * 4), 0, 8) < 0.3 ? 1 : 0);
        if (s.shadow > 0.45) i = Math.max(0, i - 1);
        put(out, o, C.bridge[i]);
        return false;
      }
      case M.Water: case M.Shallow: {
        const px = s.shore * s.T;
        if (px < 1.6) { put(out, o, C.foam); return false; }
        if (px < 3.2) { put(out, o, (s.mat === M.Water ? C.water : C.shallow)[3]); return false; }
        return true;
      }
      default:
        put(out, o, C.grass[2]);
        return false;
    }
  },

  shadeWater(s, out, o) {
    const r = s.mat === M.Water ? C.water : C.shallow;
    let i = s.mat === M.Water ? (s.shore > 0.9 ? 1 : 2) : 2;
    if (s.shadow > 0.45) i -= 1;
    const w = stamp(s, 0.5, 0.55, 51, 4, (dx, dy, rr) => (dy === 0 && dx >= -2 && dx <= 1 + Math.floor(rr * 2) ? 3 : dy === 1 && dx >= -1 && dx <= 0 ? 2 : -1));
    if (w === 3) i = 3;
    else if (w === 2) i = Math.max(i, 2);
    put(out, o, r[Math.max(0, i)]);
  },

  shadeObject(s, out, o) {
    if (s.mat === M.Leaves || s.mat === M.LeavesAutumn || s.mat === M.LeavesPine) {
      const r = RAMPS.get(s.mat)!;
      let b = brightness(s, 0.28, 0.72, 0.55, 0.3);
      const clump = noise2(s.wx * 5 + s.wz * 3, s.wy * 5 - s.wz * 2, 7);
      b += (clump - 0.5) * 0.45;
      if (s.mat === M.LeavesPine) b += (frac(s.wz * 3.2) < 0.2 ? -0.18 : 0);
      put(out, o, pick(r, b));
      return;
    }
    if (s.mat === M.BerryBare) {
      const r = RAMPS.get(M.BerryBare)!;
      const twig = frac((s.wx * 0.7 + s.wz) * 9 + noise2(s.wy * 6, s.wz * 6) * 2) < 0.28;
      const b = brightness(s, 0.3, 0.6, 0.5, 0.3) + (twig ? 0.35 : -0.15);
      put(out, o, pick(r, b));
      return;
    }
    shadeObjectGeneric(s, out, o, RAMPS, STYLE);
  },

  props: makeProps({ lobes: 5, canopy: 1.0, trunk: 1.0, pineTiers: 4 }),

  tallGrass(T, variant, front, mask) {
    return tallGrassSprite(T, variant, front, ramp('#2f7446', '#3f8c52', '#58a862', '#86c67a'), hex('#21503a'), 4, mask);
  },

  decor(kind, T, v) {
    return decorSprite(kind, T, v, {
      stone: ramp('#5a5c6a', '#8a8c98', '#bcbec8'),
      mush: [hex('#e04848'), hex('#ffffff'), hex('#e8d8b8')],
      wood: ramp('#5a3620', '#8a5a34', '#c09060', '#e0b880'),
      leaves: [hex('#e07828'), hex('#f0b030'), hex('#c84020')],
      outline: hex('#2a3630'),
      reed: [hex('#3c6a3a'), hex('#6a9a48'), hex('#8cb85a'), hex('#7a4a28')],
      lily: [hex('#2e7a48'), hex('#48a060'), hex('#70c07a'), hex('#f8a0c0')],
      clover: [hex('#3a8058'), hex('#56a06c'), hex('#f4f4e8')],
    });
  },

  flame(T, f) {
    return flameSprite(T, f);
  },

  minimap(map, i, j) {
    return minimapColor(map, i, j, {
      grass: C.grass[2], tall: C.tallBase[1], dirt: C.dirt[2], sand: C.sand[2], paved: C.paved[3],
      water: C.water[2], shallow: C.shallow[2], bridge: C.bridge[2], tree: hex('#2a6842'), rock: hex('#8a8c98'),
      bush: hex('#c05080'), ruin: hex('#b6b09c'), high: C.grass[3], higher: C.grass[4],
    });
  },
};

export default pack;

// ---------------------------------------------------------------- shared 2D sprite makers (also used by other packs)

/** A tile of tall grass, split into the half behind and the half in front of the tile centre. */
export function tallGrassSprite(T: number, variant: number, front: boolean, r: RGB[], outline: RGB, blades = 5, mask = 511): Sprite2D {
  const ch = Math.round(T * 0.48), cw = Math.round(T * 0.44);
  const W = T * 2 + 6, Hh = T + ch + 6;
  const b = new Buf(W, Hh);
  const topX = T + 3, topY = ch + 3; // the tile's top corner
  const clumps: [number, number][] = [];
  for (let a = 0; a < 3; a++)
    for (let c = 0; c < 3; c++) {
      if (!((mask >> (a * 3 + c)) & 1)) continue;
      const fx = (a + 0.5) / 3 + (hash2(a, c, variant * 7 + 1) - 0.5) * 0.12;
      const fy = (c + 0.5) / 3 + (hash2(a, c, variant * 7 + 2) - 0.5) * 0.12;
      if ((fx + fy < 1) === front) continue;
      clumps.push([topX + (fx - fy) * T, topY + ((fx + fy) * T) / 2]);
    }
  clumps.sort((p, q) => p[1] - q[1]);
  for (const [bx, by] of clumps) {
    for (let k = 0; k < blades; k++) {
      const t = blades === 1 ? 0 : k / (blades - 1) - 0.5;
      const tip: [number, number] = [bx + t * cw * 0.9, by - ch * (1 - Math.abs(t) * 0.45)];
      b.tri([bx + t * cw * 0.3 - 1.4, by + 0.5], [bx + t * cw * 0.3 + 1.4, by + 0.5], tip, (_x, y) => {
        const f = (by - y) / ch;
        return r[Math.min(r.length - 1, Math.max(0, Math.floor(f * r.length + (t < 0 ? 0.3 : -0.2))))];
      });
    }
  }
  b.outline(outline);
  return b.sprite(topX, topY + T / 2);
}

export interface DecorColors {
  stone: RGB[]; mush: RGB[]; wood: RGB[]; leaves: RGB[]; outline: RGB;
  /** Reed stalks dark → light, then the cattail head. */
  reed: RGB[];
  /** Lily pad dark → light, then the flower. */
  lily: RGB[];
  /** Clover dark, light, then the little white flower. */
  clover: RGB[];
}

/** Small ground decorations. kind: 1 stones, 2 mushrooms, 3 stump, 4 leaves, 5 rubble, 6 scree, 7 reeds, 8 lily pads, 9 log, 10 clover. */
export function decorSprite(kind: number, T: number, v: number, c: DecorColors): Sprite2D | null {
  const W = Math.round(T * 1.2), Hh = Math.round(T * 0.8);
  const b = new Buf(W, Hh);
  const cx = W / 2, cy = Hh * 0.62;
  const sc = T / 24;
  switch (kind) {
    case 1: case 5: case 6: {
      const scree = kind === 6;
      const n = kind === 5 ? 4 : scree ? 6 + v * 2 : 2 + v;
      for (let k = 0; k < n; k++) {
        const x = cx + (hash2(k, v, kind) - 0.5) * T * (scree ? 1.0 : 0.7), y = cy + (hash2(k, v, kind + 9) - 0.5) * T * (scree ? 0.42 : 0.3);
        const rx = (kind === 5 ? 2.2 : scree ? 0.9 + hash2(k, v, 3) * 1.3 : 1.6 + hash2(k, v, 3) * 1.4) * sc, ry = rx * 0.7;
        b.ellipse(x, y, rx, ry, (nx, ny) => (nx + ny < -0.5 ? c.stone[2] : ny > 0.3 ? c.stone[0] : c.stone[1]));
      }
      break;
    }
    case 2: {
      for (let k = 0; k < 2 + (v % 2); k++) {
        const x = cx + (k - 1) * 4 * sc, y = cy + (k % 2) * 2 * sc;
        b.ellipse(x, y + 1.5 * sc, 0.9 * sc, 1.6 * sc, () => c.mush[2]);
        b.ellipse(x, y - 0.5 * sc, 2.4 * sc, 1.6 * sc, (nx, ny) => (ny < 0 && hash2(Math.round(nx * 4), Math.round(ny * 4), k) < 0.25 ? c.mush[1] : c.mush[0]));
      }
      break;
    }
    case 3: {
      b.ellipse(cx, cy + 1.5 * sc, 4.5 * sc, 3 * sc, (_nx, ny) => (ny > 0.2 ? c.wood[0] : c.wood[1]));
      b.ellipse(cx, cy - 0.5 * sc, 4 * sc, 2 * sc, (nx, ny) => (Math.hypot(nx, ny) < 0.45 ? c.wood[3] : c.wood[2]));
      break;
    }
    case 4: {
      for (let k = 0; k < 6; k++) {
        const x = Math.round(cx + (hash2(k, v, 4) - 0.5) * T), y = Math.round(cy + (hash2(k, v, 5) - 0.5) * T * 0.45);
        const col = c.leaves[k % c.leaves.length];
        b.set(x, y, col); b.set(x + 1, y, col);
      }
      return b.sprite(cx, cy);
    }
    case 7: {
      // reeds: a clump of upright stalks, some with a cattail head
      const stalks = 5 + v;
      for (let k = 0; k < stalks; k++) {
        const x0 = cx + (hash2(k, v, 71) - 0.5) * T * 0.6, y0 = cy + (hash2(k, v, 72) - 0.5) * T * 0.22;
        const h = (6 + hash2(k, v, 73) * 5) * sc * 1.5, lean = (hash2(k, v, 74) - 0.5) * 3 * sc;
        for (let t = 0; t <= h; t++) {
          const x = x0 + lean * (t / h) * (t / h), y = y0 - t;
          b.set(x, y, t < h * 0.3 ? c.reed[0] : k % 2 ? c.reed[1] : c.reed[2]);
        }
        if (hash2(k, v, 75) < 0.4) for (let t = 0; t < 3 * sc * 1.5; t++) b.set(x0 + lean, y0 - h * 0.78 - t, c.reed[3]);
      }
      // no outline: 1 px stalks would be all outline
      return b.sprite(cx, cy);
    }
    case 8: {
      // lily pads: flat round leaves with a notch, one may carry a flower
      const pads = 2 + (v % 2);
      for (let k = 0; k < pads; k++) {
        const x = cx + (hash2(k, v, 81) - 0.5) * T * 0.75, y = cy + (hash2(k, v, 82) - 0.5) * T * 0.3;
        const r = (2.2 + hash2(k, v, 83) * 1.6) * sc, a0 = hash2(k, v, 84) * Math.PI * 2;
        b.ellipse(x, y, r, r * 0.55, (nx, ny) => {
          const a = Math.atan2(ny, nx), da = Math.abs(((a - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (da < 0.35 && nx * nx + ny * ny > 0.08) return null; // the notch
          return ny < -0.25 ? c.lily[2] : ny > 0.45 ? c.lily[0] : c.lily[1];
        });
        if (k === 0 && v % 3 === 0) { b.set(x, y - 1, c.lily[3]); b.set(x + 1, y - 1, c.lily[3]); b.set(x, y - 2, c.lily[3]); }
      }
      b.outline(c.outline);
      return b.sprite(cx, cy);
    }
    case 9: {
      // a fallen log lying along a world axis, with the cut end showing rings
      const dir = v % 2 ? -1 : 1, len = 5.5 * sc * 1.2, r = 1.9 * sc * 1.2;
      for (let t = -len; t <= len; t += 0.5) {
        const x = cx + t * dir, y = cy + t * 0.5;
        b.ellipse(x, y, r * 0.6, r, (_nx, ny) => (ny < -0.35 ? c.wood[2] : ny > 0.4 ? c.wood[0] : c.wood[1]));
      }
      b.ellipse(cx + len * dir, cy + len * 0.5, r * 0.75, r, (nx, ny) => (Math.hypot(nx, ny) < 0.45 ? c.wood[2] : c.wood[3]));
      b.outline(c.outline);
      return b.sprite(cx, cy);
    }
    case 10: {
      // clover: a few small three-leaf clumps and tiny white flowers (no outline, it lies in the grass)
      for (let k = 0; k < 5 + v; k++) {
        const x = Math.round(cx + (hash2(k, v, 91) - 0.5) * T * 0.9), y = Math.round(cy + (hash2(k, v, 92) - 0.5) * T * 0.4);
        if (hash2(k, v, 93) < 0.3) { b.set(x, y, c.clover[2]); b.set(x, y + 1, c.clover[0]); continue; }
        b.set(x, y, c.clover[1]); b.set(x + 1, y, c.clover[1]); b.set(x, y + 1, c.clover[0]); b.set(x + 1, y + 1, c.clover[0]);
        b.set(x - 1, y + 1, c.clover[0]);
      }
      return b.sprite(cx, cy);
    }
    default:
      return null;
  }
  b.outline(c.outline);
  return b.sprite(cx, cy);
}

/** Campfire flame, 4 animation frames. */
export function flameSprite(T: number, f: number): Sprite2D {
  const W = Math.round(T * 0.6), Hh = Math.round(T * 0.8);
  const b = new Buf(W, Hh);
  const cx = W / 2, base = Hh - 2;
  const fr = ramp('#c02814', '#f06018', '#fca02a', '#fde060', '#fffbe0');
  const sway = [0, 1, 0, -1][f % 4];
  const hgt = Hh * (0.7 + [0, 0.12, 0.05, 0.15][f % 4]);
  for (let y = 0; y < Hh; y++)
    for (let x = 0; x < W; x++) {
      const t = (base - y) / hgt; // 0 at base, 1 at tip
      if (t < 0 || t > 1) continue;
      const half = (W * 0.42) * Math.sin(Math.PI * Math.min(1, t * 1.3 + 0.15)) * (1 - t * 0.6);
      const dx = x + 0.5 - (cx + sway * t * 2);
      if (Math.abs(dx) > half) continue;
      const inner = 1 - Math.abs(dx) / (half + 0.01);
      const v = inner * 0.8 + (1 - t) * 0.4;
      b.set(x, y, pick(fr, v));
    }
  return b.sprite(cx, base);
}

export interface MiniColors {
  grass: RGB; tall: RGB; dirt: RGB; sand: RGB; paved: RGB; water: RGB; shallow: RGB; bridge: RGB;
  tree: RGB; rock: RGB; bush: RGB; ruin: RGB; high: RGB; higher: RGB;
}

export function minimapColor(map: GameMap, i: number, j: number, c: MiniColors): RGB {
  const k = map.idx(i, j);
  const p = map.prop[k];
  if (p === Prop.Tree) return c.tree;
  if (p === Prop.Rock) return c.rock;
  if (p === Prop.Bush) return c.bush;
  if (p !== Prop.None) return c.ruin;
  switch (map.ground[k]) {
    case Ground.Water: return c.water;
    case Ground.Shallow: return c.shallow;
    case Ground.Bridge: return c.bridge;
    case Ground.Dirt: return c.dirt;
    case Ground.Sand: return c.sand;
    case Ground.Paved: return c.paved;
    case Ground.TallGrass: return c.tall;
  }
  const lv = map.level[k];
  return lv >= 2 ? c.higher : lv === 1 ? c.high : c.grass;
}
