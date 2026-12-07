// Iso ray tracer for props and buildings. Objects are built from simple 3D primitives in tile
// units; each sprite pixel shoots one orthographic ray (matching the isometric projection) and the
// hit is shaded by the art pack. Gives consistent lighting, self-shadowing and crisp pixel edges.
import type { PixelPack, Surface } from '../packs/types';
import { M, SUN } from './materials';

type V3 = [number, number, number];

export type Prim = (
  | { t: 'box'; min: V3; max: V3; mat: M; top?: M; tint?: number }
  | { t: 'ell'; c: V3; r: V3; mat: M; tint?: number }
  | { t: 'cyl'; c: [number, number]; r: number; z0: number; z1: number; mat: M; top?: M; tint?: number }
  | { t: 'cone'; c: [number, number]; r0: number; r1: number; z0: number; z1: number; mat: M; tint?: number }
  /** Convex polyhedron: points p with n·p <= d for every plane [nx, ny, nz, d]. */
  | { t: 'poly'; planes: [number, number, number, number][]; mat: M; tint?: number; uAxis?: 'x' | 'y' }
) & {
  /** Flag cloth (or a crest on it): local y of the pole and of the free end. Waves in the GPU styles. */
  wave?: [number, number];
  /** A chimney top: the ambient layer puffs light smoke from it. */
  emit?: 'smoke';
};

interface Hit {
  t: number;
  n: V3;
  prim: number;
}

const EPS = 1e-6;

function hitBox(p: Extract<Prim, { t: 'box' }>, o: V3, d: V3, h: Hit, idx: number) {
  let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < EPS) {
      if (o[a] < p.min[a] || o[a] > p.max[a]) return;
      continue;
    }
    let t1 = (p.min[a] - o[a]) / d[a], t2 = (p.max[a] - o[a]) / d[a];
    let s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return;
  }
  if (tmin > EPS && tmin < h.t) {
    h.t = tmin; h.prim = idx;
    h.n = [0, 0, 0]; h.n[axis] = sign;
  }
}

function hitEll(p: Extract<Prim, { t: 'ell' }>, o: V3, d: V3, h: Hit, idx: number) {
  const ox = (o[0] - p.c[0]) / p.r[0], oy = (o[1] - p.c[1]) / p.r[1], oz = (o[2] - p.c[2]) / p.r[2];
  const dx = d[0] / p.r[0], dy = d[1] / p.r[1], dz = d[2] / p.r[2];
  const a = dx * dx + dy * dy + dz * dz, b = 2 * (ox * dx + oy * dy + oz * dz), c = ox * ox + oy * oy + oz * oz - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t > EPS && t < h.t) {
    const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
    const n: V3 = [px / p.r[0], py / p.r[1], pz / p.r[2]];
    const l = Math.hypot(n[0], n[1], n[2]);
    h.t = t; h.prim = idx; h.n = [n[0] / l, n[1] / l, n[2] / l];
  }
}

/** Vertical cylinder or cone frustum (r0 at z0, r1 at z1). */
function hitCone(c: [number, number], r0: number, r1: number, z0: number, z1: number, o: V3, d: V3, h: Hit, idx: number) {
  const k = (r1 - r0) / (z1 - z0);
  const ox = o[0] - c[0], oy = o[1] - c[1];
  // radius at z: r(z) = r0 + k (z - z0)
  const rz0 = r0 + k * (o[2] - z0);
  const A = d[0] * d[0] + d[1] * d[1] - k * k * d[2] * d[2];
  const B = 2 * (ox * d[0] + oy * d[1] - rz0 * k * d[2]);
  const C = ox * ox + oy * oy - rz0 * rz0;
  const consider = (t: number) => {
    if (t <= EPS || t >= h.t) return;
    const z = o[2] + d[2] * t;
    if (z < z0 || z > z1) return;
    const r = r0 + k * (z - z0);
    if (r < 0) return;
    const px = ox + d[0] * t, py = oy + d[1] * t;
    const n: V3 = [px, py, -k * r];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    h.t = t; h.prim = idx; h.n = [n[0] / l, n[1] / l, n[2] / l];
  };
  if (Math.abs(A) > EPS) {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      consider((-B - s) / (2 * A));
      consider((-B + s) / (2 * A));
    }
  } else if (Math.abs(B) > EPS) consider(-C / B);
  // caps
  for (const [z, r, nz] of [[z1, r1, 1], [z0, r0, -1]] as const) {
    if (Math.abs(d[2]) < EPS || r <= 0) continue;
    const t = (z - o[2]) / d[2];
    if (t <= EPS || t >= h.t) continue;
    const px = ox + d[0] * t, py = oy + d[1] * t;
    if (px * px + py * py <= r * r) { h.t = t; h.prim = idx; h.n = [0, 0, nz]; }
  }
}

function hitPoly(p: Extract<Prim, { t: 'poly' }>, o: V3, d: V3, h: Hit, idx: number) {
  let tmin = -Infinity, tmax = Infinity, best = -1;
  for (let i = 0; i < p.planes.length; i++) {
    const [nx, ny, nz, dd] = p.planes[i];
    const den = nx * d[0] + ny * d[1] + nz * d[2];
    const num = dd - (nx * o[0] + ny * o[1] + nz * o[2]);
    if (Math.abs(den) < EPS) { if (num < 0) return; continue; }
    const t = num / den;
    if (den < 0) { if (t > tmin) { tmin = t; best = i; } }
    else if (t < tmax) tmax = t;
    if (tmin > tmax) return;
  }
  if (best >= 0 && tmin > EPS && tmin < h.t) {
    const [nx, ny, nz] = p.planes[best];
    const l = Math.hypot(nx, ny, nz);
    h.t = tmin; h.prim = idx; h.n = [nx / l, ny / l, nz / l];
  }
}

function intersect(prims: Prim[], o: V3, d: V3, h: Hit) {
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i];
    switch (p.t) {
      case 'box': hitBox(p, o, d, h, i); break;
      case 'ell': hitEll(p, o, d, h, i); break;
      case 'cyl': hitCone(p.c, p.r, p.r, p.z0, p.z1, o, d, h, i); break;
      case 'cone': hitCone(p.c, p.r0, p.r1, p.z0, p.z1, o, d, h, i); break;
      case 'poly': hitPoly(p, o, d, h, i); break;
    }
  }
}

/** World-space bounds of a primitive. */
function bounds(p: Prim): [V3, V3] {
  switch (p.t) {
    case 'box': return [p.min, p.max];
    case 'ell': return [[p.c[0] - p.r[0], p.c[1] - p.r[1], p.c[2] - p.r[2]], [p.c[0] + p.r[0], p.c[1] + p.r[1], p.c[2] + p.r[2]]];
    case 'cyl': return [[p.c[0] - p.r, p.c[1] - p.r, p.z0], [p.c[0] + p.r, p.c[1] + p.r, p.z1]];
    case 'cone': { const r = Math.max(p.r0, p.r1); return [[p.c[0] - r, p.c[1] - r, p.z0], [p.c[0] + r, p.c[1] + r, p.z1]]; }
    case 'poly': {
      // brute force: sample a grid of the box the planes allow, using the vertices of plane triples
      const pts: V3[] = [];
      const P = p.planes;
      for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) for (let c = b + 1; c < P.length; c++) {
        const v = solve3(P[a], P[b], P[c]);
        if (v && P.every((q) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2] <= q[3] + 1e-4)) pts.push(v);
      }
      const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
      for (const v of pts) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); }
      return [mn, mx];
    }
  }
}

function solve3(a: number[], b: number[], c: number[]): V3 | null {
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  if (Math.abs(det) < 1e-9) return null;
  const dx = a[3] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[3] * c[2] - b[2] * c[3]) + a[2] * (b[3] * c[1] - b[1] * c[3]);
  const dy = a[0] * (b[3] * c[2] - b[2] * c[3]) - a[3] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[3] - b[3] * c[0]);
  const dz = a[0] * (b[1] * c[3] - b[3] * c[1]) - a[1] * (b[0] * c[3] - b[3] * c[0]) + a[3] * (b[0] * c[1] - b[1] * c[0]);
  return [dx / det, dy / det, dz / det];
}

export interface TracedSprite {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** Pixel position of the object's local origin (0, 0, 0). */
  ax: number;
  ay: number;
}

export interface TraceOptions {
  T: number; // tile size px
  H: number; // px per height level
  scale?: number; // render scale (2 for the smooth pack)
  /** Pixel offset added to the global pixel coordinates passed to the shader (for stable dithering). */
  seedX?: number;
  seedY?: number;
}

/**
 * Render primitives (local tile coordinates, z up, ground at z = 0) into an RGBA sprite.
 * The anchor (ax, ay) is where local (0, 0, 0) lands.
 */
export function traceSprite(prims: Prim[], pack: PixelPack, opt: TraceOptions): TracedSprite {
  const S = opt.scale ?? 1;
  const T = opt.T * S, H = opt.H * S;
  const proj = (x: number, y: number, z: number): [number, number] => [(x - y) * T, ((x + y) * T) / 2 - z * H];
  // sprite bounds
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, zTop = 0;
  for (const p of prims) {
    const [mn, mx] = bounds(p);
    zTop = Math.max(zTop, mx[2]);
    for (const x of [mn[0], mx[0]]) for (const y of [mn[1], mx[1]]) for (const z of [mn[2], mx[2]]) {
      const [sx, sy] = proj(x, y, z);
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
  }
  const pad = 2;
  const ox = Math.floor(x0) - pad, oy = Math.floor(y0) - pad;
  const w = Math.ceil(x1) - ox + pad, h = Math.ceil(y1) - oy + pad;
  const data = new Uint8ClampedArray(w * h * 4);
  const depth = new Float32Array(w * h).fill(-Infinity);
  const primAt = new Int16Array(w * h).fill(-1);

  // view ray: toward the camera is +dir; we shoot along -dir
  const kz = H / T; // world z per unit along the projection direction
  const dirLen = Math.hypot(kz, kz, 1);
  const D: V3 = [-kz / dirLen, -kz / dirLen, -1 / dirLen];
  const sun = SUN;
  const s: Surface = {
    mat: 0, face: 5, wx: 0, wy: 0, wz: 0, nx: 0, ny: 0, nz: 1, u: 0, v: 0, sx: 0, sy: 0, T,
    ndl: 0, shadow: 0, ao: 0, edge: 9, shore: 9, border: 9, borderMat: 0, forest: 0, wear: 0, tint: 0, part: 0, hz: 0, faceH: 0, pu: 0, pv: 0,
  };
  const hit: Hit = { t: Infinity, n: [0, 0, 1], prim: -1 };
  const shadowHit: Hit = { t: Infinity, n: [0, 0, 1], prim: -1 };
  const zStart = zTop + 2;

  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      // world point on this pixel's ray at height zStart
      const sx = (px + ox + 0.5) / T, sy = (py + oy + 0.5);
      const b = (sy + zStart * H) / (T / 2);
      const O: V3 = [(sx + b) / 2, (b - sx) / 2, zStart];
      hit.t = Infinity; hit.prim = -1;
      intersect(prims, O, D, hit);
      if (hit.prim < 0) continue;
      const P: V3 = [O[0] + D[0] * hit.t, O[1] + D[1] * hit.t, O[2] + D[2] * hit.t];
      const pr = prims[hit.prim];
      const n = hit.n;
      // self shadow
      shadowHit.t = Infinity; shadowHit.prim = -1;
      intersect(prims, [P[0] + n[0] * 0.01 + sun[0] * 0.01, P[1] + n[1] * 0.01 + sun[1] * 0.01, P[2] + n[2] * 0.01 + sun[2] * 0.01], sun, shadowHit);
      const ndl = n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2];
      s.mat = pr.t === 'box' && pr.top !== undefined && n[2] > 0.5 ? pr.top
        : pr.t === 'cyl' && pr.top !== undefined && n[2] > 0.5 ? pr.top : pr.mat;
      s.nx = n[0]; s.ny = n[1]; s.nz = n[2];
      s.wx = P[0]; s.wy = P[1]; s.wz = P[2]; s.hz = P[2];
      s.face = n[2] > 0.9 ? 0 : n[0] > 0.9 ? 1 : n[1] > 0.9 ? 2 : n[0] < -0.9 ? 3 : n[1] < -0.9 ? 4 : 5;
      // pattern coordinates: tops use x/y; walls use along-wall and height
      if (s.face === 0) { s.u = P[0]; s.v = P[1]; }
      else if (Math.abs(n[0]) > Math.abs(n[1])) { s.u = P[1]; s.v = P[2]; }
      else { s.u = P[0]; s.v = P[2]; }
      if (pr.t === 'poly' && s.face === 5) {
        // sloped roof: along the eaves + height (shingle rows run at constant height)
        s.u = pr.uAxis === 'y' || (pr.uAxis === undefined && Math.abs(n[0]) > Math.abs(n[1])) ? P[1] : P[0];
        s.v = P[2];
      }
      if (pr.t === 'box') {
        const sz = [pr.max[0] - pr.min[0], pr.max[1] - pr.min[1], pr.max[2] - pr.min[2]];
        const r = [(P[0] - pr.min[0]) / sz[0], (P[1] - pr.min[1]) / sz[1], (P[2] - pr.min[2]) / sz[2]];
        if (Math.abs(n[2]) > 0.5) { s.pu = r[0]; s.pv = r[1]; }
        else if (Math.abs(n[0]) > 0.5) { s.pu = n[0] > 0 ? 1 - r[1] : r[1]; s.pv = 1 - r[2]; }
        else { s.pu = n[1] > 0 ? r[0] : 1 - r[0]; s.pv = 1 - r[2]; }
      } else if (pr.t === 'cyl' || pr.t === 'cone') {
        const a = Math.atan2(P[1] - pr.c[1], P[0] - pr.c[0]);
        s.pu = (a / (Math.PI * 2) + 1) % 1;
        s.pv = 1 - (P[2] - pr.z0) / (pr.z1 - pr.z0);
      } else { s.pu = 0.5; s.pv = 0.5; }
      s.ndl = ndl;
      s.shadow = shadowHit.prim >= 0 ? 1 : 0;
      s.ao = Math.max(0, 1 - P[2] / 0.35) * 0.5;
      s.tint = pr.tint ?? 0;
      s.part = hit.prim;
      s.sx = px + ox + (opt.seedX ?? 0); s.sy = py + oy + (opt.seedY ?? 0);
      const o = (py * w + px) * 4;
      pack.shadeObject(s, data, o);
      depth[py * w + px] = (P[0] + P[1]) * kz + P[2];
      primAt[py * w + px] = hit.prim;
    }

  outline(data, depth, primAt, w, h, pack);
  return { w, h, data, ax: -ox, ay: -oy };
}

/** Outer outline around the silhouette, and darker inner lines where parts overlap in depth. */
function outline(data: Uint8ClampedArray, depth: Float32Array, primAt: Int16Array, w: number, h: number, pack: PixelPack) {
  const inner = pack.innerOutline;
  if (inner > 0) {
    const dark = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        if (primAt[k] < 0) continue;
        const dk = depth[k];
        // this pixel is behind a neighbour that is clearly in front → edge line on the back object
        for (const nk of [k - 1, k + 1, k - w, k + w]) {
          if (primAt[nk] >= 0 && primAt[nk] !== primAt[k] && depth[nk] - dk > 0.35) { dark[k] = 1; break; }
        }
      }
    for (let k = 0; k < w * h; k++) if (dark[k]) {
      const o = k * 4;
      data[o] *= 1 - inner; data[o + 1] *= 1 - inner; data[o + 2] *= 1 - inner;
    }
  }
  const oc = pack.outline;
  for (let pass = 0; oc && pass < (pack.outlineWidth ?? 1); pass++) {
    const alpha = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) alpha[k] = data[k * 4 + 3] > 0 ? 1 : 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (alpha[k]) continue;
        if ((x > 0 && alpha[k - 1]) || (x < w - 1 && alpha[k + 1]) || (y > 0 && alpha[k - w]) || (y < h - 1 && alpha[k + w])) {
          const o = k * 4;
          data[o] = oc[0]; data[o + 1] = oc[1]; data[o + 2] = oc[2]; data[o + 3] = 255;
        }
      }
  }
}
