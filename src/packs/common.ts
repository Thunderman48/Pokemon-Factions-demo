// Shared toolkit for art packs: prop models (3D primitives), world-anchored stamps for terrain
// details, light helpers and a tiny 2D pixel buffer for flat sprites. Packs pick parameters and
// colours; the shapes stay consistent between packs.
import { M } from '../render/materials';
import type { Prim } from '../render/trace';
import { clamp01, hash2, type RGB } from '../render/util';
import type { PropStyle, Sprite2D, Surface } from './types';

// ---------------------------------------------------------------- light

/** Brightness 0..1 from sun, cast shadow and occlusion. */
export function brightness(s: Surface, amb: number, diff: number, shadowK: number, aoK: number): number {
  const sun = Math.max(0, s.ndl) * (1 - s.shadow * shadowK);
  return clamp01(amb + diff * sun - s.ao * aoK);
}

// ---------------------------------------------------------------- stamps

/**
 * World-anchored, screen-aligned stamps (grass tufts, flowers, pebbles): stamps sit at random points
 * on a world grid of `cell` tiles, but are drawn as upright pixel shapes, as a pixel artist would.
 * `shape(dx, dy, r)` returns a colour code >= 0 if the stamp covers pixel offset (dx, dy).
 */
export function stamp(s: Surface, cell: number, density: number, seed: number, reach: number, shape: (dx: number, dy: number, r: number) => number): number {
  const cx = Math.floor(s.wx / cell), cy = Math.floor(s.wy / cell);
  const T = s.T;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const gx = cx + di, gy = cy + dj;
      const r = hash2(gx, gy, seed);
      if (r >= density) continue;
      const px = (gx + 0.15 + 0.7 * hash2(gx, gy, seed + 1)) * cell;
      const py = (gy + 0.15 + 0.7 * hash2(gx, gy, seed + 2)) * cell;
      const ddx = px - s.wx, ddy = py - s.wy;
      const ox = Math.round(-(ddx - ddy) * T), oy = Math.round(-((ddx + ddy) * T) / 2);
      if (Math.abs(ox) > reach || Math.abs(oy) > reach) continue;
      const c = shape(ox, oy, hash2(gx, gy, seed + 3));
      if (c >= 0) return c;
    }
  return -1;
}

// ---------------------------------------------------------------- 2D pixel buffer

export class Buf {
  readonly data: Uint8ClampedArray;
  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }
  set(x: number, y: number, c: RGB, a = 255) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const o = (y * this.w + x) * 4;
    this.data[o] = c[0]; this.data[o + 1] = c[1]; this.data[o + 2] = c[2]; this.data[o + 3] = a;
  }
  alpha(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, col: (nx: number, ny: number, x: number, y: number) => RGB | null) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny > 1) continue;
        const c = col(nx, ny, x, y);
        if (c) this.set(x, y, c);
      }
  }
  /** Filled triangle. */
  tri(a: [number, number], b: [number, number], c: [number, number], col: (x: number, y: number) => RGB | null) {
    const minX = Math.floor(Math.min(a[0], b[0], c[0])), maxX = Math.ceil(Math.max(a[0], b[0], c[0]));
    const minY = Math.floor(Math.min(a[1], b[1], c[1])), maxY = Math.ceil(Math.max(a[1], b[1], c[1]));
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) return;
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        if (w0 < 0 || w1 < 0 || 1 - w0 - w1 < 0) continue;
        const cc = col(x, y);
        if (cc) this.set(x, y, cc);
      }
  }
  /** 1 px outline around opaque pixels. */
  outline(c: RGB | ((x: number, y: number) => RGB)) {
    const a = new Uint8Array(this.w * this.h);
    for (let k = 0; k < a.length; k++) a[k] = this.data[k * 4 + 3] > 0 ? 1 : 0;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (a[y * this.w + x]) continue;
        const nb = (x > 0 && a[y * this.w + x - 1]) || (x < this.w - 1 && a[y * this.w + x + 1]) || (y > 0 && a[(y - 1) * this.w + x]) || (y < this.h - 1 && a[(y + 1) * this.w + x]);
        if (nb) this.set(x, y, typeof c === 'function' ? c(x, y) : c);
      }
  }
  sprite(ax: number, ay: number): Sprite2D {
    return { w: this.w, h: this.h, data: this.data, ax, ay };
  }
}

// ---------------------------------------------------------------- prop models

export interface PropParams {
  /** Round-tree canopy lumpiness: number of side lobes. */
  lobes: number;
  canopy: number; // canopy size factor
  trunk: number; // trunk height factor
  pineTiers: number;
}

export function makeProps(p: PropParams): PropStyle {
  const rnd = (v: number, s: number) => hash2(v, s, 99);
  return {
    tree(kind, v) {
      const sc = 0.92 + rnd(v, 1) * 0.16;
      const out: Prim[] = [];
      if (kind === 1) {
        // pine: trunk + stacked drooping tiers
        out.push({ t: 'cyl', c: [0, 0], r: 0.08, z0: 0, z1: 0.5 * p.trunk, mat: M.Bark });
        const tiers = p.pineTiers;
        for (let t = 0; t < tiers; t++) {
          const f = t / tiers;
          const z0 = (0.3 + f * 1.15) * sc, r0 = (0.58 - f * 0.34) * sc;
          out.push({ t: 'cone', c: [0, 0], r0, r1: 0.02, z0, z1: z0 + (0.75 - f * 0.18) * sc, mat: M.LeavesPine, tint: t });
        }
        return out;
      }
      const mat = kind === 2 ? M.LeavesAutumn : M.Leaves;
      const s = p.canopy * sc;
      out.push({ t: 'cyl', c: [0, 0], r: 0.085, z0: 0, z1: 0.75 * p.trunk, mat: M.Bark });
      out.push({ t: 'cone', c: [0, 0], r0: 0.14, r1: 0.06, z0: 0, z1: 0.16, mat: M.Bark }); // root flare
      const zc = 0.62 * p.trunk + 0.5 * s;
      out.push({ t: 'ell', c: [0, 0, zc], r: [0.56 * s, 0.56 * s, 0.46 * s], mat, tint: 0 });
      for (let l = 0; l < p.lobes; l++) {
        const a = (l / p.lobes) * Math.PI * 2 + rnd(v, 5 + l) * 0.8;
        const rr = 0.3 * s * (0.85 + rnd(v, 20 + l) * 0.3);
        out.push({ t: 'ell', c: [Math.cos(a) * 0.36 * s, Math.sin(a) * 0.36 * s, zc + (rnd(v, 40 + l) - 0.4) * 0.25 * s], r: [rr, rr, rr * 0.85], mat, tint: l + 1 });
      }
      out.push({ t: 'ell', c: [-0.06 * s, -0.06 * s, zc + 0.34 * s], r: [0.34 * s, 0.34 * s, 0.28 * s], mat, tint: 9 });
      return out;
    },
    rock(size, v) {
      const s = 0.55 + size * 0.28;
      const out: Prim[] = [{ t: 'ell', c: [0.02, 0, 0.08 * s], r: [0.34 * s, 0.3 * s, 0.26 * s], mat: M.Rock, tint: 0 }];
      out.push({ t: 'ell', c: [0.2 * s, 0.14 * s, 0.05 * s], r: [0.2 * s, 0.18 * s, 0.16 * s], mat: M.Rock, tint: 1 });
      if (size > 0) out.push({ t: 'ell', c: [-0.2 * s, 0.16 * s, 0.03 * s], r: [0.16 * s, 0.15 * s, 0.12 * s], mat: M.Rock, tint: 2 });
      if (v === 1) out.push({ t: 'ell', c: [-0.14 * s, -0.16 * s, 0.02], r: [0.13 * s, 0.12 * s, 0.1 * s], mat: M.Rock, tint: 3 });
      return out;
    },
    bush(color, v) {
      const out: Prim[] = [];
      const bare = color >= 4;
      out.push({ t: 'ell', c: [0, 0, 0.24], r: [0.38, 0.36, 0.27], mat: bare ? M.BerryBare : M.Leaves, tint: 20 });
      out.push({ t: 'ell', c: [-0.18, 0.12, 0.2], r: [0.22, 0.22, 0.2], mat: bare ? M.BerryBare : M.Leaves, tint: 21 });
      out.push({ t: 'ell', c: [0.16, -0.14, 0.3], r: [0.2, 0.2, 0.18], mat: bare ? M.BerryBare : M.Leaves, tint: 22 });
      if (!bare) {
        const pts = [[-0.12, 0.3, 0.32], [0.18, 0.26, 0.3], [0.33, 0.06, 0.36], [0.02, 0.24, 0.45], [-0.3, 0.12, 0.3], [0.26, 0.28, 0.18], [0.1, -0.05, 0.5]];
        pts.slice(0, 5 + v * 2).forEach(([x, y, z]) => out.push({ t: 'ell', c: [x, y, z], r: [0.065, 0.065, 0.065], mat: M.Berry, tint: color }));
      }
      return out;
    },
    pillar(broken) {
      const h = broken ? 0.85 : 1.55;
      const out: Prim[] = [
        { t: 'box', min: [-0.3, -0.3, 0], max: [0.3, 0.3, 0.14], mat: M.Ruin },
        { t: 'cyl', c: [0, 0], r: 0.2, z0: 0.14, z1: h, mat: M.Ruin, top: M.Ruin, tint: 1 },
      ];
      if (!broken) out.push({ t: 'box', min: [-0.28, -0.28, h], max: [0.28, 0.28, h + 0.14], mat: M.Ruin, tint: 2 });
      else {
        out.push({ t: 'poly', planes: [[0, 0, -1, -h], [0.5, 0.2, 1, h + 0.25], [-1, 0, 0, 0.2], [1, 0, 0, 0.2], [0, -1, 0, 0.2], [0, 1, 0, 0.2]], mat: M.Ruin, tint: 3 });
        out.push({ t: 'box', min: [0.18, 0.22, 0], max: [0.5, 0.45, 0.16], mat: M.Ruin, tint: 4 });
      }
      return out;
    },
    ruinWall(v) {
      const out: Prim[] = [];
      const heights = [[0.75, 0.55, 0.35], [0.5, 0.8, 0.45], [0.6, 0.35, 0.7]][v % 3];
      for (let s = 0; s < 3; s++) {
        const x0 = -0.48 + s * 0.32;
        out.push({ t: 'box', min: [x0, -0.15, 0], max: [x0 + 0.32, 0.15, heights[s]], mat: M.Ruin, top: M.RuinMoss, tint: s });
      }
      out.push({ t: 'box', min: [0.12, 0.18, 0], max: [0.34, 0.38, 0.14], mat: M.Ruin, tint: 5 });
      return out;
    },
    statue() {
      // a stone guardian Pokémon on a plinth
      return [
        { t: 'box', min: [-0.36, -0.36, 0], max: [0.36, 0.36, 0.12], mat: M.Ruin, tint: 0 },
        { t: 'box', min: [-0.28, -0.28, 0.12], max: [0.28, 0.28, 0.42], mat: M.Ruin, tint: 1 },
        { t: 'ell', c: [0, 0.02, 0.72], r: [0.2, 0.18, 0.3], mat: M.Ruin, tint: 2 },
        { t: 'ell', c: [0, 0.06, 1.1], r: [0.17, 0.16, 0.15], mat: M.Ruin, tint: 3 },
        { t: 'cone', c: [-0.1, 0.03], r0: 0.06, r1: 0.0, z0: 1.18, z1: 1.45, mat: M.Ruin, tint: 4 },
        { t: 'cone', c: [0.1, 0.03], r0: 0.06, r1: 0.0, z0: 1.18, z1: 1.45, mat: M.Ruin, tint: 4 },
        { t: 'ell', c: [0.0, -0.22, 0.6], r: [0.08, 0.14, 0.08], mat: M.RuinMoss, tint: 5 }, // tail
      ];
    },
    crystal() {
      const k = 1;
      return [
        { t: 'poly', planes: hexBipyramid(0.22, 0.25, 0.85, k), mat: M.Crystal },
        { t: 'poly', planes: hexBipyramid(0.12, 0.1, 0.5, k).map(([a, b, c, d]) => [a, b, c, d + a * 0.22 - b * 0.1] as [number, number, number, number]), mat: M.Crystal, tint: 1 },
      ];
    },
    bridgeRail(along) {
      const out: Prim[] = [];
      const L = (a: number, b: number, z0: number, z1: number, mat: M): Prim => along === 'x'
        ? { t: 'box', min: [a, 0, z0], max: [b, 0.12, z1], mat }
        : { t: 'box', min: [0, a, z0], max: [0.12, b, z1], mat };
      out.push(L(0, 0.12, 0, 0.42, M.Log));
      out.push(L(0.88, 1, 0, 0.42, M.Log));
      out.push(L(0, 1, 0.3, 0.38, M.Plank));
      return out;
    },
  };
}

function hexBipyramid(r: number, zMid: number, zTop: number, k: number): [number, number, number, number][] {
  const planes: [number, number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const nx = Math.cos(a), ny = Math.sin(a);
    // upper facets
    const up = zTop - zMid;
    planes.push([nx * up, ny * up, r, r * zTop]);
    // lower facets
    planes.push([nx * zMid * k, ny * zMid * k, -r, 0]);
  }
  return planes;
}
