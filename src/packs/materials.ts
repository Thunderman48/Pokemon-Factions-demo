// Generic shader for props and buildings, used by every pixel pack: surface patterns (bricks,
// planks, logs, shingles, thatch, plaster, glass, crates) and decals (Poké Ball emblem, P / M signs,
// braille dots). A pack supplies ramps (dark → light colours per material) and a style.
import { M, SUN } from '../render/materials';
import { bayer, clamp01, grainPick, hash2, noise2, pick, put, ramp, type RGB } from '../render/util';
import { brightness } from './common';
import type { Surface } from './types';

export interface Style {
  amb: number;
  diff: number;
  shadowK: number;
  aoK: number;
  /** 0 = hard colour bands (GBA style); ~1 = ordered dithering between bands (painterly). */
  dither: number;
  /** Pattern contrast multiplier. */
  pattern: number;
  /** Blend smoothly between ramp colours instead of picking bands (non-pixel pack). */
  smooth?: boolean;
  /** Grainy random dither (0 = off): a 3D render reduced to a palette, like StarCraft's sprites. */
  grain?: number;
  /** Specular highlight strength (0 = off), scaled per material by SHINE. */
  spec?: number;
}

/** View direction (toward the camera) of the iso projection. */
const VIEW = (() => { const v = [1, 1, 1.25]; const l = Math.hypot(v[0], v[1], v[2]); return v.map((c) => c / l); })();
const HALF = (() => { const v = [SUN[0] + VIEW[0], SUN[1] + VIEW[1], SUN[2] + VIEW[2]]; const l = Math.hypot(v[0], v[1], v[2]); return v.map((c) => c / l); })();

/** How shiny each material is for the specular highlight (default 0.3). */
const SHINE: Partial<Record<M, number>> = {
  [M.Metal]: 1, [M.Gold]: 1, [M.Glass]: 0.9, [M.GlassLit]: 0.6, [M.Crystal]: 1, [M.DoorGlass]: 0.9,
  [M.RoofSlate]: 0.6, [M.Shingle]: 0.35, [M.Marble]: 0.7, [M.TempleStone]: 0.5, [M.RoofRed]: 0.55, [M.RoofBlue]: 0.55, [M.StoneBlock]: 0.45, [M.StoneBrick]: 0.4, [M.Ruin]: 0.45,
  [M.PlasterWhite]: 0.35, [M.Thatch]: 0.12, [M.Sod]: 0.1, [M.Canvas]: 0.2,
};

/** Blinn specular for a surface sample (0 in cast shadow or facing away). */
export function specular(s: Surface, k: number): number {
  if (!k || s.ndl <= 0) return 0;
  const nh = Math.max(0, s.nx * HALF[0] + s.ny * HALF[1] + s.nz * HALF[2]);
  return k * (SHINE[s.mat] ?? 0.3) * Math.pow(nh, 22) * (1 - s.shadow);
}

/** Pick a ramp colour using the style's dithering. */
export function stylePick(r: RGB[], b: number, s: Surface, st: Style): RGB {
  if (st.smooth) return lerpRamp(r, b);
  return st.grain ? grainPick(r, b, s.sx, s.sy, st.grain) : pick(r, b, s.sx, s.sy, st.dither);
}

/** Continuous colour along a ramp. */
export function lerpRamp(r: RGB[], v: number): RGB {
  const f = Math.max(0, Math.min(1, v)) * (r.length - 1);
  const i = Math.min(r.length - 2, Math.floor(f));
  const t = f - i;
  const a = r[i], b = r[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export type Ramps = Map<M, RGB[]>;

export function makeRamps(def: Partial<Record<M, string[]>>, base?: Ramps): Ramps {
  const m: Ramps = new Map(base ?? []);
  for (const [k, v] of Object.entries(def)) m.set(Number(k) as M, ramp(...(v as string[])));
  return m;
}

/** Default ramps (packs override what they want). */
export const BASE_RAMPS = makeRamps({
  [M.Leaves]: ['#1e4a34', '#2c6644', '#3c8452', '#57a465', '#86c780'],
  [M.LeavesPine]: ['#163a33', '#21524a', '#2f6e57', '#478a64', '#6ca878'],
  [M.LeavesAutumn]: ['#6a2a1c', '#a3401f', '#d06a26', '#eea03a', '#f8d070'],
  [M.Bark]: ['#3a2218', '#5a3622', '#7c4e30', '#9a6a44'],
  [M.BerryBare]: ['#4a3020', '#6e4a30', '#8e6a48'],
  [M.Rock]: ['#3e4050', '#5e6070', '#80828f', '#a4a6b0', '#cacbd2'],
  [M.Ruin]: ['#4e4a44', '#6e6a60', '#8e8a7c', '#b0ab9a', '#d2ccba'],
  [M.RuinMoss]: ['#2e4a2e', '#3e6a3a', '#5a8a48', '#7ca85a', '#a6c878'],
  [M.StoneBrick]: ['#4a4a52', '#6a6a72', '#8c8c92', '#aeaeb2', '#d0d0d0'],
  [M.StoneBlock]: ['#4e4a46', '#6e6a64', '#908a80', '#b2ac9e', '#d4cebc'],
  [M.StoneDark]: ['#2c2c36', '#3e3e4a', '#54545e', '#6c6c76', '#888890'],
  [M.Cobble]: ['#4a4640', '#6a6458', '#8a8474', '#aaa490', '#cac4ae'],
  [M.PlasterWhite]: ['#8a8a92', '#b4b4ba', '#d8d8dc', '#f0f0f0', '#ffffff'],
  [M.PlasterCream]: ['#8a7c62', '#b8a882', '#dccca2', '#f2e4be', '#fff6dc'],
  [M.Timber]: ['#2e1c14', '#44281a', '#5e3822', '#784a2c'],
  [M.Plank]: ['#4a2e1c', '#6e4628', '#946236', '#b88048', '#d6a064'],
  [M.Log]: ['#3e2616', '#5e3a20', '#80522c', '#a06c3a', '#c08a50'],
  [M.Thatch]: ['#6a4e22', '#94702e', '#bc943c', '#dab654', '#f0d478'],
  [M.RoofRed]: ['#5a1418', '#8a2024', '#b8302c', '#de4a3a', '#f47a5a'],
  [M.RoofBlue]: ['#1a2a5a', '#243c86', '#3256b2', '#4a78d4', '#78a2ec'],
  [M.RoofSlate]: ['#22263a', '#323850', '#464e68', '#5e6882', '#7e88a0'],
  [M.RoofGreen]: ['#1a3a2a', '#245a3a', '#327a4a', '#4a9a5a', '#72ba72'],
  [M.RoofOrange]: ['#5a2a12', '#8a401a', '#b85a22', '#de7c32', '#f4a454'],
  [M.Glass]: ['#1e3050', '#2e4a78', '#4a6ea0', '#78a0c8', '#c4dcf0'],
  [M.GlassLit]: ['#8a5a20', '#c48a30', '#eec050', '#fce07a', '#fff4c0'],
  [M.DoorWood]: ['#2e1a10', '#4a2a18', '#6a3e22', '#8a5430'],
  [M.DoorGlass]: ['#203a5a', '#30568a', '#4a7cb4', '#7aaada', '#c8e4f8'],
  [M.Metal]: ['#2a2e36', '#454b56', '#666e7a', '#8c96a2', '#c0c8d0'],
  [M.Gold]: ['#5a3a0a', '#8a6014', '#c09024', '#e8c040', '#fff090'],
  [M.ClothRed]: ['#4a0e12', '#7a161c', '#aa2228', '#d63a36', '#f06a5a'],
  [M.ClothBlue]: ['#0e1e4a', '#16307a', '#2248aa', '#3a68d0', '#6a94ea'],
  [M.ClothWhite]: ['#8a8a90', '#b0b0b6', '#d4d4d8', '#ececee', '#ffffff'],
  [M.ClothPurple]: ['#2a1240', '#421e64', '#5e2e8a', '#7c46aa', '#a26ec8'],
  [M.Fire]: ['#a02010', '#e04a14', '#f88a1c', '#fcc840', '#fff4a0'],
  [M.Crystal]: ['#4a1260', '#7a2090', '#b040c0', '#e070d8', '#ffc8f4'],
  [M.Sod]: ['#2e5a2a', '#3e7a36', '#56984a', '#78b45e', '#9ccc78'],
  [M.Hay]: ['#7a5a1a', '#a88024', '#d0a836', '#eccc52', '#fae68a'],
  [M.Crate]: ['#4a2c16', '#6e4420', '#946030', '#b47e44', '#d09c5c'],
  [M.Sack]: ['#6a5a3e', '#8e7c58', '#b2a074', '#d0c094', '#e8dcb4'],
  [M.Field]: ['#2e6a3a', '#3e8448', '#54a058', '#6cb866', '#8ccc80'],
  [M.FieldLine]: ['#b8b8b0', '#d8d8d0', '#f0f0e8', '#ffffff'],
  [M.PokeBall]: ['#ffffff'],
  [M.SignP]: ['#ffffff'],
  [M.SignM]: ['#ffffff'],
  [M.Lamp]: ['#c88a20', '#f0c040', '#fff080', '#ffffd0'],
  [M.Scaffold]: ['#5a3e22', '#7e5a32', '#a47a46', '#c49a60'],
  [M.Ash]: ['#1a1a1e', '#2e2e32', '#46464a', '#5e5e62'],
  [M.WaterPool]: ['#1e4a8a', '#2e66b0', '#4a8ad0', '#7ab4ea', '#c4e4fa'],
  [M.Unown]: ['#2a2a32', '#3a3a46', '#50505e', '#6a6a78', '#8a8a98'],
  [M.Rope]: ['#6a5030', '#8e7044', '#b2925c', '#d0b27a'],
  [M.Shingle]: ['#3a2418', '#5a3822', '#7e5232', '#a26e44', '#c48e5c'],
  [M.Canvas]: ['#7a7260', '#a89e86', '#cfc6a8', '#e8e0c4', '#f8f2dc'],
  [M.TempleStone]: ['#1c343c', '#2a4a52', '#3c646a', '#568284', '#7ea4a2'],
  [M.Marble]: ['#7e8296', '#a8acba', '#ced0d8', '#e8e8ec', '#fafaf8'],
  [M.Berry]: ['#2a3a8a', '#3a5ad0', '#6a8af0', '#b0c8ff'],
  [M.Sand]: ['#9a7a48', '#bc9a62', '#d6b67c', '#ead096'],
  [M.Dirt]: ['#6a4a2a', '#8a643a', '#a88050', '#c49c6a'],
});

const BERRY: string[][] = [
  ['#1a2a7a', '#2a4ac8', '#5a80f0', '#b0c8ff'], // Oran (blue)
  ['#7a1a4a', '#c83a7a', '#f070a8', '#ffc0dc'], // Pecha (pink)
  ['#7a5a0a', '#c89a14', '#f0cc3a', '#fff0a0'], // Sitrus (yellow)
  ['#6a0a10', '#c01a24', '#f04a40', '#ffb0a0'], // Cheri (red)
];
const BERRY_RAMPS = BERRY.map((b) => ramp(...b));

const EMISSIVE = new Set([M.Fire, M.Crystal, M.Lamp, M.GlassLit]);

// 5×7 glyphs for the Pokémon Center (P) and Mart (M) signs
const GLYPH_P = ['1111.', '1...1', '1...1', '1111.', '1....', '1....', '1....'];
const GLYPH_M = ['1...1', '11.11', '1.1.1', '1.1.1', '1...1', '1...1', '1...1'];
function glyph(g: string[], pu: number, pv: number): boolean {
  const gx = Math.floor(((pu - 0.2) / 0.6) * 5), gy = Math.floor(((pv - 0.15) / 0.7) * 7);
  if (gx < 0 || gy < 0 || gx > 4 || gy > 6) return false;
  return g[gy][gx] === '1';
}

const frac = (v: number) => v - Math.floor(v);

/** Pattern brightness offset (and -9 for "draw as darkest line"). */
function pattern(s: Surface): number {
  const px = 1 / s.T; // one pixel in tiles
  const u = s.u, v = s.v;
  switch (s.mat) {
    case M.StoneBrick: case M.StoneDark: case M.Ruin: case M.StoneBlock: case M.TempleStone: {
      if (s.face === 0) {
        // paving on top surfaces
        const bw = s.mat === M.StoneBlock ? 0.5 : 0.33;
        const r = Math.floor(s.v / bw), off = (r & 1) * bw * 0.5, c = Math.floor((s.u + off) / bw);
        const fu = frac((s.u + off) / bw), fv = frac(s.v / bw);
        if (fu * bw < px || fv * bw < px) return -9;
        return (hash2(c, r, 3) - 0.5) * 0.14;
      }
      const bw = s.mat === M.StoneBrick ? 0.25 : s.mat === M.Ruin ? 0.3 : 0.42, bh = s.mat === M.StoneBrick ? 0.12 : 0.18;
      const r = Math.floor(v / bh), off = (r & 1) * bw * 0.5, c = Math.floor((u + off) / bw);
      const fu = frac((u + off) / bw), fv = frac(v / bh);
      if (fu * bw < px || fv * bh < px) return -9;
      let b = (hash2(c, r, 7) - 0.5) * 0.14;
      if ((1 - fv) * bh < px * 1.5) b += 0.12; // lit top edge of each brick
      return b;
    }
    case M.Cobble: {
      const cs = 0.16;
      const cx = Math.floor(u / cs), cy = Math.floor(v / cs);
      const fx = frac(u / cs) - 0.5, fy = frac(v / cs) - 0.5;
      const d = Math.hypot(fx, fy);
      if (d > 0.45) return -9;
      return (0.2 - d) * 0.6 + (hash2(cx, cy, 5) - 0.5) * 0.1;
    }
    case M.PlasterWhite: case M.PlasterCream: case M.Marble: {
      let b = (noise2(u * 14, v * 14) - 0.5) * 0.06;
      if (s.hz < 0.12 && s.face !== 0) b -= 0.12;
      return b;
    }
    case M.Plank: case M.DoorWood: case M.Scaffold: {
      const pw = s.mat === M.Scaffold ? 0.08 : 0.14;
      const across = s.face === 0 ? u : u;
      const c = Math.floor(across / pw);
      if (frac(across / pw) * pw < px) return -9;
      return (hash2(c, 1, 11) - 0.5) * 0.16 + (noise2(c * 3, v * 9) - 0.5) * 0.1;
    }
    case M.Log: {
      const lh = 0.16;
      const fv = frac(v / lh);
      if (fv * lh < px) return -9;
      return (fv - 0.45) * 0.4;
    }
    case M.Timber:
      return (noise2(u * 6, v * 20) - 0.5) * 0.12;
    case M.Thatch: {
      const rh = 0.14;
      const r = Math.floor(v / rh);
      const fv = frac(v / rh);
      const ragged = hash2(Math.floor(u / px / 2), r, 9) * 0.35;
      if (fv < 0.12 + ragged * 0.3) return -0.28;
      return (noise2(u * 40, v * 3) - 0.5) * 0.3;
    }
    case M.RoofRed: case M.RoofBlue: case M.RoofSlate: case M.RoofGreen: case M.RoofOrange: case M.Shingle: {
      const rh = 0.11, tw = 0.2;
      const r = Math.floor(v / rh), off = (r & 1) * tw * 0.5;
      const fv = frac(v / rh), fu = frac((u + off) / tw);
      if (fv * rh < px * 1.2) return -0.45; // shadow under each row
      if (fu * tw < px) return -0.22;
      return (fv - 0.5) * 0.18 + (hash2(Math.floor((u + off) / tw), r, 13) - 0.5) * 0.08;
    }
    case M.Canvas:
      return (noise2(u * 14, v * 14) - 0.5) * 0.1 + (frac(u / 0.45) < 0.06 ? -0.1 : 0);
    case M.Glass: case M.DoorGlass: {
      if (frac((u * 0.7 + v) * 2.2) < 0.2) return 0.32;
      return 0;
    }
    case M.Crate: {
      if (s.pu < 0.14 || s.pu > 0.86 || s.pv < 0.14 || s.pv > 0.86) return 0.06;
      if (Math.abs(s.pu - s.pv) < 0.09) return 0.04;
      return -0.12 + (frac(s.pv * 4) < 0.12 ? -0.12 : 0);
    }
    case M.Sack:
      return (noise2(u * 10, v * 10) - 0.5) * 0.2;
    case M.Field: {
      const stripe = Math.floor((u + v) / 0.5) & 1;
      return stripe ? 0.05 : -0.04;
    }
    case M.Hay:
      return (noise2(u * 30, v * 6) - 0.5) * 0.35;
    case M.Sod:
      return (noise2(u * 18, v * 18) - 0.5) * 0.25;
    case M.Rock: case M.RuinMoss:
      return (noise2(u * 7 + v * 3, v * 7, 4) - 0.5) * 0.25;
    case M.Unown: {
      // braille-like dots (Regi chambers)
      const cell = 0.12;
      const cx = Math.floor(u / cell), cy = Math.floor(v / cell);
      const on = hash2(cx, cy, 21) < 0.45;
      const fx = frac(u / cell) - 0.5, fy = frac(v / cell) - 0.5;
      if (on && fx * fx + fy * fy < 0.07) return 0.35;
      return 0;
    }
    default:
      return 0;
  }
}

/** Shade a prop or building surface with a pack's ramps and style. */
export function shadeObjectGeneric(s: Surface, out: Uint8ClampedArray, o: number, R: Ramps, st: Style) {
  const mat = s.mat;
  // decals
  if (mat === M.PokeBall) {
    const dx = s.pu - 0.5, dy = s.pv - 0.5, d = Math.hypot(dx, dy);
    let c: RGB;
    if (d > 0.47) c = R.get(M.PlasterWhite)![3];
    else if (d > 0.42) c = [30, 30, 36];
    else if (Math.abs(dy) < 0.055) c = [30, 30, 36];
    else if (d < 0.11) c = [250, 250, 250];
    else if (d < 0.17) c = [30, 30, 36];
    else c = dy < 0 ? [222, 52, 52] : [248, 248, 248];
    if (dy < 0 && d < 0.42 && d > 0.2 && dx < -0.1 && dy < -0.15 && d > 0.28) c = [250, 140, 130];
    put(out, o, shadeC(c, s, st));
    return;
  }
  if (mat === M.SignP || mat === M.SignM) {
    const board: RGB = mat === M.SignP ? [216, 56, 48] : [48, 96, 208];
    const edge = s.pu < 0.06 || s.pu > 0.94 || s.pv < 0.08 || s.pv > 0.92;
    const on = glyph(mat === M.SignP ? GLYPH_P : GLYPH_M, s.pu, s.pv);
    const c: RGB = edge ? [40, 40, 48] : on ? [252, 252, 252] : board;
    put(out, o, shadeC(c, s, st));
    return;
  }
  if (mat === M.Berry) {
    const r = BERRY_RAMPS[s.tint % 4];
    const b = s.ndl > 0.7 ? 1 : s.ndl > 0.2 ? 0.66 : s.ndl > -0.2 ? 0.33 : 0;
    put(out, o, r[Math.round(b * (r.length - 1))]);
    return;
  }
  const r = R.get(mat) ?? R.get(M.StoneBlock)!;
  if (EMISSIVE.has(mat)) {
    let b = 0.65 + Math.max(0, s.ndl) * 0.35;
    if (mat === M.Crystal) b = 0.35 + Math.max(0, s.ndl) * 0.5 + (s.face === 5 ? hash2(s.part, 0) * 0.2 : 0.1);
    if (mat === M.Fire) b = clamp01(1 - s.hz * 1.4);
    put(out, o, stylePick(r, b + specular(s, st.spec ?? 0), s, st));
    return;
  }
  const p = pattern(s);
  if (p <= -9) { put(out, o, r[0]); return; }
  const b = brightness(s, st.amb, st.diff, st.shadowK, st.aoK) + p * st.pattern + specular(s, st.spec ?? 0);
  put(out, o, stylePick(r, b, s, st));
}

function shadeC(c: RGB, s: Surface, st: Style): RGB {
  const b = brightness(s, st.amb, st.diff, st.shadowK, st.aoK);
  const f = 0.55 + 0.6 * b + specular(s, st.spec ?? 0) * 0.5;
  return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
}

export { bayer };
