// Organic terrain edges, shared by the baked pixel styles and the GPU styles.
//
// Ground materials are stored per tile, which makes every border a tile staircase. Here each
// material becomes a smooth field (like Warcraft III's corner-blended terrain): the tile masks are
// smoothed with a cubic kernel, sampled with a slow world-noise bend, and a material covers a point
// where its field is ≥ 0.5. The layers are cumulative (layer L = all tiles of priority ≥ L), so the
// borders are nested and never leave slivers where three grounds meet. Drawing only: pathing and
// every gameplay rule still use the tiles.
import { CONFIG } from '../config';
import { GameMap, Ground } from '../sim/map';
import { M } from './materials';
import { fbm } from './util';

/** Material per layer, lowest first (layer 0 is the base everywhere). */
export const LAYER_MATS: M[] = [M.Grass, M.Flowers, M.TallGrass, M.Dirt, M.Sand, M.Paved, M.Shallow, M.Water];
const LAYERS = LAYER_MATS.length;
const WATER_LAYER = 6; // Shallow and up

function prioOf(g: Ground): number {
  switch (g) {
    case Ground.Flowers: return 1;
    case Ground.TallGrass: return 2;
    case Ground.Dirt: return 3;
    case Ground.Sand: return 4;
    case Ground.Paved: return 5;
    case Ground.Shallow: return 6;
    case Ground.Water: return 7;
    default: return 0;
  }
}

export interface EdgeField {
  n: number;
  /** Samples per tile. */
  R: number;
  /** n × R. */
  W: number;
  /** Layer fields, interleaved: f[cell * 8 + L] for L = 1..7 (slot 0 unused). Cell centres at (c + 0.5) / R. */
  f: Float32Array;
  /** Distance (tiles) from land to the water's edge (0 in water), and from water to land (0 on land). */
  toWater: Float32Array;
  toLand: Float32Array;
  /** Tiles drawn with their own fixed material (bridges, stairs). */
  fixed: Uint8Array;
  /** Tiles within 2 of a different ground: only these need the per-pixel field lookup. */
  near: Uint8Array;
  /** Per-tile priority (for tiles away from borders). */
  prio: Uint8Array;
}

/** Cubic kernel weights for offset t in [0,1) at taps -1, 0, 1, 2 (blend of B-spline and Catmull-Rom). */
function weights(t: number, s: number, out: Float32Array) {
  const t2 = t * t, t3 = t2 * t;
  // B-spline (smooth, rounds corners)
  const b0 = (1 - t) ** 3 / 6, b1 = (3 * t3 - 6 * t2 + 4) / 6, b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, b3 = t3 / 6;
  // Catmull-Rom (keeps single tiles)
  const c0 = (-t3 + 2 * t2 - t) / 2, c1 = (3 * t3 - 5 * t2 + 2) / 2, c2 = (-3 * t3 + 4 * t2 + t) / 2, c3 = (t3 - t2) / 2;
  out[0] = b0 * s + c0 * (1 - s); out[1] = b1 * s + c1 * (1 - s); out[2] = b2 * s + c2 * (1 - s); out[3] = b3 * s + c3 * (1 - s);
}

/** Squared 1D distance transform (Felzenszwalb & Huttenlocher). */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Euclidean distance (in cells) from every cell to the nearest cell where `inside` is 1. */
function distanceTo(inside: Uint8Array, W: number): Float32Array {
  const INF = 1e12;
  const g = new Float64Array(W * W);
  for (let k = 0; k < W * W; k++) g[k] = inside[k] ? 0 : INF;
  const f = new Float64Array(W), d = new Float64Array(W), v = new Int32Array(W), z = new Float64Array(W + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < W; y++) f[y] = g[y * W + x];
    edt1(f, W, d, v, z);
    for (let y = 0; y < W; y++) g[y * W + x] = d[y];
  }
  const out = new Float32Array(W * W);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    edt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) out[y * W + x] = Math.sqrt(d[x]);
  }
  return out;
}

export function buildEdges(map: GameMap): EdgeField {
  const A = CONFIG.art.edges;
  const n = map.n, R = A.res, W = n * R;
  const prio = new Uint8Array(n * n), fixed = new Uint8Array(n * n), group = new Int16Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const g = map.ground[k];
    prio[k] = prioOf(g);
    const stairs = map.ramp[k] >= 0 && map.ramps[map.ramp[k]].stairs;
    fixed[k] = g === Ground.Bridge || stairs ? 1 : 0;
    group[k] = map.ramp[k] >= 0 ? -1 : map.level[k];
  }
  // a neighbour tile counts only if it is on the same ground (same level, or a ramp joining it)
  const tapPrio = (own: number, i: number, j: number) => {
    i = Math.min(n - 1, Math.max(0, i)); j = Math.min(n - 1, Math.max(0, j));
    const k = j * n + i;
    if (fixed[k] || fixed[own]) return prio[own];
    const a = group[own], b = group[k];
    if (a !== b && a !== -1 && b !== -1) return prio[own];
    return prio[k];
  };
  const f = new Float32Array(W * W * 8);
  const wx = new Float32Array(4), wy = new Float32Array(4), acc = new Float32Array(LAYERS);
  for (let cy = 0; cy < W; cy++)
    for (let cx = 0; cx < W; cx++) {
      const px = (cx + 0.5) / R, py = (cy + 0.5) / R;
      const own = Math.floor(py) * n + Math.floor(px);
      // slow organic bend plus a little fine wiggle
      const bx = (fbm(px / A.warpScale, py / A.warpScale, 2, 11) - 0.5) * 2 * A.warp + (fbm(px * 1.9, py * 1.9, 2, 13) - 0.5) * A.wiggle;
      const by = (fbm(px / A.warpScale, py / A.warpScale, 2, 17) - 0.5) * 2 * A.warp + (fbm(px * 1.9, py * 1.9, 2, 19) - 0.5) * A.wiggle;
      const sx = px + bx - 0.5, sy = py + by - 0.5; // in tile-centre coordinates
      const ix = Math.floor(sx), iy = Math.floor(sy);
      weights(sx - ix, A.smooth, wx); weights(sy - iy, A.smooth, wy);
      acc.fill(0);
      for (let b = 0; b < 4; b++)
        for (let a = 0; a < 4; a++) acc[tapPrio(own, ix - 1 + a, iy - 1 + b)] += wx[a] * wy[b];
      // cumulative: layer L holds the weight of every tap with priority ≥ L
      let sum = 0;
      const o = (cy * W + cx) * 8;
      for (let L = LAYERS - 1; L >= 1; L--) { sum += acc[L]; f[o + L] = sum; }
    }
  // shore distances from the smooth water edge
  const wet = new Uint8Array(W * W), dry = new Uint8Array(W * W);
  for (let c = 0; c < W * W; c++) {
    const cx = c % W, cy = (c / W) | 0;
    const tk = Math.floor(cy / R) * n + Math.floor(cx / R);
    const w = !fixed[tk] && f[c * 8 + WATER_LAYER] >= 0.5;
    wet[c] = w ? 1 : 0; dry[c] = w ? 0 : 1;
  }
  const dW = distanceTo(wet, W), dL = distanceTo(dry, W);
  const toWater = new Float32Array(W * W), toLand = new Float32Array(W * W);
  for (let c = 0; c < W * W; c++) {
    toWater[c] = Math.max(0, dW[c] - 0.5) / R;
    toLand[c] = Math.max(0, dL[c] - 0.5) / R;
  }
  // tiles near a border (anything within 2 tiles with another priority)
  const near = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      outer: for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
          if (tapPrio(k, ni, nj) !== prio[k]) { near[k] = 1; break outer; }
        }
    }
  return { n, R, W, f, toWater, toLand, fixed, near, prio };
}

/** Bilinear read of one layer at world (x, y). */
export function fieldAt(e: EdgeField, L: number, x: number, y: number): number {
  const gx = Math.min(e.W - 1.001, Math.max(0, x * e.R - 0.5)), gy = Math.min(e.W - 1.001, Math.max(0, y * e.R - 0.5));
  const ix = Math.floor(gx), iy = Math.floor(gy), u = gx - ix, v = gy - iy;
  const o = (iy * e.W + ix) * 8 + L, oW = e.W * 8;
  const f = e.f;
  return (f[o] * (1 - u) + f[o + 8] * u) * (1 - v) + (f[o + oW] * (1 - u) + f[o + oW + 8] * u) * v;
}

/** Bilinear read of a per-cell scalar grid. */
export function gridAt(g: Float32Array, e: EdgeField, x: number, y: number): number {
  const gx = Math.min(e.W - 1.001, Math.max(0, x * e.R - 0.5)), gy = Math.min(e.W - 1.001, Math.max(0, y * e.R - 0.5));
  const ix = Math.floor(gx), iy = Math.floor(gy), u = gx - ix, v = gy - iy;
  const o = iy * e.W + ix;
  return (g[o] * (1 - u) + g[o + 1] * u) * (1 - v) + (g[o + e.W] * (1 - u) + g[o + e.W + 1] * u) * v;
}

/** The layer (0–7) covering world point (x, y) on tile k. */
export function layerAt(e: EdgeField, k: number, x: number, y: number): number {
  if (!e.near[k]) return e.prio[k];
  for (let L = LAYERS - 1; L >= 1; L--) if (fieldAt(e, L, x, y) >= 0.5) return L;
  return 0;
}

/**
 * Distance (tiles) from (x, y), on layer L, to the nearest border with another layer, and that layer's
 * material. Uses the field's slope (good for the short distances the packs need).
 */
export function borderAt(e: EdgeField, k: number, x: number, y: number, L: number): [number, M] {
  if (!e.near[k]) return [9, M.None];
  let best = 9, bm = M.None;
  const h = 0.06;
  const test = (Lf: number, up: boolean) => {
    const v = fieldAt(e, Lf, x, y);
    if (Math.abs(v - 0.5) > 0.45) return;
    const gx = (fieldAt(e, Lf, x + h, y) - fieldAt(e, Lf, x - h, y)) / (2 * h);
    const gy = (fieldAt(e, Lf, x, y + h) - fieldAt(e, Lf, x, y - h)) / (2 * h);
    const gl = Math.hypot(gx, gy);
    if (gl < 1e-4) return;
    const d = Math.abs(v - 0.5) / gl;
    if (d >= best) return;
    // step across the border to see what is there
    const s = (d + 0.08) / gl * (up ? 1 : -1);
    const ox = x + gx * s, oy = y + gy * s;
    const tk = Math.min(e.n - 1, Math.max(0, Math.floor(oy))) * e.n + Math.min(e.n - 1, Math.max(0, Math.floor(ox)));
    const other = layerAt(e, tk, ox, oy);
    if (other === L) return;
    best = d; bm = LAYER_MATS[other];
  };
  if (L < LAYERS - 1) test(L + 1, true);
  if (L > 0) test(L, false);
  return [best, bm];
}
