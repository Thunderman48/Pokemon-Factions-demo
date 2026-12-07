// Building parts library: boxes, roofs, towers, windows, doors, signs, fences, crates, scaffolding.
// All sizes in tiles; z up; a building's footprint starts at (0, 0).
import { M } from '../render/materials';
import type { Prim } from '../render/trace';

type P4 = [number, number, number, number];

export const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: M, top?: M, tint?: number): Prim =>
  ({ t: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat, top, tint });

/** Gable roof over [x0,x1]×[y0,y1] from height zb, ridge along `axis`, rising by `rise`. */
export function gable(x0: number, y0: number, x1: number, y1: number, zb: number, rise: number, mat: M, axis: 'x' | 'y' = 'x', tint?: number): Prim {
  const planes: P4[] = [[0, 0, -1, -zb]];
  if (axis === 'x') {
    const yc = (y0 + y1) / 2, hw = (y1 - y0) / 2;
    planes.push([-1, 0, 0, -x0], [1, 0, 0, x1], [0, rise, hw, rise * y1 + hw * zb], [0, -rise, hw, -rise * y0 + hw * zb]);
    void yc;
  } else {
    const hw = (x1 - x0) / 2;
    planes.push([0, -1, 0, -y0], [0, 1, 0, y1], [rise, 0, hw, rise * x1 + hw * zb], [-rise, 0, hw, -rise * x0 + hw * zb]);
  }
  return { t: 'poly', planes, mat, tint, uAxis: axis };
}

/** Hip roof (all four sides slope; a pyramid when square). */
export function hip(x0: number, y0: number, x1: number, y1: number, zb: number, rise: number, mat: M, tint?: number): Prim {
  const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
  const h = Math.min(hx, hy);
  return {
    t: 'poly', mat, tint,
    planes: [
      [0, 0, -1, -zb],
      [rise, 0, h, rise * x1 + h * zb],
      [-rise, 0, h, -rise * x0 + h * zb],
      [0, rise, h, rise * y1 + h * zb],
      [0, -rise, h, -rise * y0 + h * zb],
    ],
  };
}

/** Lean-to roof over [x0,x1]×[y0,y1] sloping down toward `downTo`, from zHigh to zLow. */
export function shed(x0: number, y0: number, x1: number, y1: number, zLow: number, zHigh: number, mat: M, downTo: '+y' | '-y' | '+x' | '-x' = '+y'): Prim {
  const rise = zHigh - zLow;
  let plane: P4;
  if (downTo === '+y') plane = [0, rise, y1 - y0, rise * y1 + (y1 - y0) * zLow];
  else if (downTo === '-y') plane = [0, -rise, y1 - y0, -rise * y0 + (y1 - y0) * zLow];
  else if (downTo === '+x') plane = [rise, 0, x1 - x0, rise * x1 + (x1 - x0) * zLow];
  else plane = [-rise, 0, x1 - x0, -rise * x0 + (x1 - x0) * zLow];
  return { t: 'poly', mat, uAxis: downTo === '+x' || downTo === '-x' ? 'y' : 'x', planes: [[0, 0, -1, -zLow + 0.06], [-1, 0, 0, -x0], [1, 0, 0, x1], [0, -1, 0, -y0], [0, 1, 0, y1], plane] };
}

type V3 = [number, number, number];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

/** A square beam of half-width r from point a to point b (any direction: braces, poles, telescopes). */
export function beam(a: V3, b: V3, r: number, mat: M): Prim {
  const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  const ref: V3 = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const u = unit([d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]]);
  const v: V3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const pl = (n: V3, p: V3, off = 0): P4 => [n[0], n[1], n[2], dot3(n, p) + off];
  const neg = (n: V3): V3 => [-n[0], -n[1], -n[2]];
  return { t: 'poly', mat, planes: [pl(d, b), pl(neg(d), a), pl(u, a, r), pl(neg(u), a, r), pl(v, a, r), pl(neg(v), a, r)] };
}

/** A round disc standing upright, facing +y (round doors, windows, plaques): centre (cx, cz), radius r, from y0 to y1. */
export function discY(cx: number, cz: number, r: number, y0: number, y1: number, mat: M, sides = 12): Prim {
  const planes: P4[] = [[0, -1, 0, -y0], [0, 1, 0, y1]];
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    const nx = Math.cos(a), nz = Math.sin(a);
    planes.push([nx, 0, nz, nx * cx + nz * cz + r]);
  }
  if (cz - r < 0) planes.push([0, 0, -1, 0]);
  return { t: 'poly', mat, planes };
}

/**
 * Thin two-slope roof (the gable wall shows underneath). Footprint [x0,x1]×[y0,y1] is the wall top;
 * `ov` is the eave overhang down the slopes and `ovEnd` past the gable ends. Returns the two slabs
 * and the roof's ridge height.
 */
export function thinGable(x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number, mat: M, axis: 'x' | 'y', ov: number, ovEnd: number, th = 0.07): { parts: Prim[]; top: number } {
  // work in (s, t) where s runs across the slopes and t along the ridge
  const [s0, s1, t0, t1] = axis === 'x' ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
  const hw = (s1 - s0) / 2, sc = (s0 + s1) / 2;
  const k = rise / hw;
  const HW = hw + ov;
  const L = Math.hypot(k, 1);
  const lift = th * L + 0.01;
  const zb = wallH - ov * k + lift;
  const top = zb + HW * k;
  const S0 = s0 - ov, S1 = s1 + ov, T0 = t0 - ovEnd, T1 = t1 + ovEnd;
  // plane helper: coefficients on (s, t, z) mapped to (x, y, z)
  const P = (cs: number, ct: number, cz: number, d: number): P4 => (axis === 'x' ? [ct, cs, cz, d] : [cs, ct, cz, d]);
  const slab = (side: 1 | -1): Prim => {
    // outer: side*k*s + z <= side*k*Sedge + zb ; inner: offset by th along the normal
    const edge = side > 0 ? S1 : S0;
    const d = side * k * edge + zb;
    return {
      t: 'poly', mat, uAxis: axis,
      planes: [
        P(side * k, 0, 1, d),
        P(-side * k, 0, -1, -d + th * L),
        P(-side, 0, 0, -side * sc),
        P(0, -1, 0, -T0), P(0, 1, 0, T1),
        [0, 0, -1, -zb],
      ],
    };
  };
  return { parts: [slab(1), slab(-1)], top };
}

/** A thin flat panel lying on a roof slope (skylights, patches). `lift` above the roof surface. */
export function onSlope(plane: P4, lift: number, th: number, bounds: P4[], mat: M): Prim {
  const L = Math.hypot(plane[0], plane[1], plane[2]);
  return { t: 'poly', mat, planes: [[plane[0], plane[1], plane[2], plane[3] + (lift + th) * L], [-plane[0], -plane[1], -plane[2], -plane[3] - lift * L], ...bounds] };
}

export const cyl = (cx: number, cy: number, r: number, z0: number, z1: number, mat: M, top?: M, tint?: number): Prim =>
  ({ t: 'cyl', c: [cx, cy], r, z0, z1, mat, top, tint });

export const cone = (cx: number, cy: number, r0: number, r1: number, z0: number, z1: number, mat: M, tint?: number): Prim =>
  ({ t: 'cone', c: [cx, cy], r0, r1, z0, z1, mat, tint });

export const ell = (x: number, y: number, z: number, rx: number, ry: number, rz: number, mat: M, tint?: number): Prim =>
  ({ t: 'ell', c: [x, y, z], r: [rx, ry, rz], mat, tint });

/** A window set into the +y (front) wall at y, or the +x wall at x. Returns frame + glass. */
export function windowY(x: number, y: number, z: number, w: number, h: number, glass: M = M.Glass, frame: M = M.Timber): Prim[] {
  return [box(x - 0.03, y - 0.02, z - 0.03, x + w + 0.03, y + 0.03, z + h + 0.03, frame), box(x, y - 0.02, z, x + w, y + 0.045, z + h, glass)];
}
export function windowX(x: number, y: number, z: number, w: number, h: number, glass: M = M.Glass, frame: M = M.Timber): Prim[] {
  return [box(x - 0.02, y - 0.03, z - 0.03, x + 0.03, y + w + 0.03, z + h + 0.03, frame), box(x - 0.02, y, z, x + 0.045, y + w, z + h, glass)];
}
export function doorY(x: number, y: number, w: number, h: number, mat: M = M.DoorWood, frame: M = M.Timber): Prim[] {
  return [box(x - 0.04, y - 0.02, 0, x + w + 0.04, y + 0.03, h + 0.04, frame), box(x, y - 0.02, 0, x + w, y + 0.05, h, mat)];
}
export function doorX(x: number, y: number, w: number, h: number, mat: M = M.DoorWood, frame: M = M.Timber): Prim[] {
  return [box(x - 0.02, y - 0.04, 0, x + 0.03, y + w + 0.04, h + 0.04, frame), box(x - 0.02, y, 0, x + 0.05, y + w, h, mat)];
}

/** A row of fence posts with a rail between (x0,y0)→(x1,y1), axis-aligned. */
export function fence(x0: number, y0: number, x1: number, y1: number, mat: M = M.Plank, h = 0.32): Prim[] {
  const out: Prim[] = [];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.round(len / 0.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    out.push(box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, h, mat));
  }
  if (x0 === x1) out.push(box(x0 - 0.02, Math.min(y0, y1), h * 0.55, x0 + 0.02, Math.max(y0, y1), h * 0.75, mat));
  else out.push(box(Math.min(x0, x1), y0 - 0.02, h * 0.55, Math.max(x0, x1), y0 + 0.02, h * 0.75, mat));
  return out;
}

export function crate(x: number, y: number, s = 0.22, z = 0): Prim {
  return box(x, y, z, x + s, y + s, z + s, M.Crate);
}

export function sack(x: number, y: number, z = 0): Prim {
  return ell(x, y, z + 0.1, 0.11, 0.1, 0.12, M.Sack);
}

/** Banner on a pole (cloth hanging toward +y). */
export function banner(x: number, y: number, h: number, cloth: M): Prim[] {
  return [cyl(x, y, 0.025, 0, h, M.Timber), box(x - 0.01, y + 0.02, h - 0.42, x + 0.02, y + 0.24, h - 0.04, cloth)];
}

/** Crenellations (battlements) on top of a rectangular wall top at height z. */
export function crenels(x0: number, y0: number, x1: number, y1: number, z: number, mat: M, size = 0.14): Prim[] {
  const out: Prim[] = [];
  const along = (ax0: number, ax1: number, fixed: number, isX: boolean) => {
    const n = Math.max(1, Math.floor((ax1 - ax0) / (size * 2)));
    const step = (ax1 - ax0) / n;
    for (let i = 0; i < n; i++) {
      const a = ax0 + i * step;
      out.push(isX ? box(a, fixed, z, a + step * 0.5, fixed + size, z + size, mat) : box(fixed, a, z, fixed + size, a + step * 0.5, z + size, mat));
    }
  };
  along(x0, x1, y0, true);
  along(x0, x1, y1 - size, true);
  along(y0, y1, x0, false);
  along(y0, y1, x1 - size, false);
  return out;
}

/** Translate parts by (dx, dy, dz). */
export function move(parts: Prim[], dx: number, dy: number, dz = 0): Prim[] {
  return parts.map((p): Prim => {
    switch (p.t) {
      case 'box': return { ...p, min: [p.min[0] + dx, p.min[1] + dy, p.min[2] + dz], max: [p.max[0] + dx, p.max[1] + dy, p.max[2] + dz] };
      case 'ell': return { ...p, c: [p.c[0] + dx, p.c[1] + dy, p.c[2] + dz] };
      case 'cyl': return { ...p, c: [p.c[0] + dx, p.c[1] + dy], z0: p.z0 + dz, z1: p.z1 + dz };
      case 'cone': return { ...p, c: [p.c[0] + dx, p.c[1] + dy], z0: p.z0 + dz, z1: p.z1 + dz };
      case 'poly': return { ...p, planes: p.planes.map(([a, b, c, d]) => [a, b, c, d + a * dx + b * dy + c * dz] as P4) };
    }
  });
}

/** Highest point of a part list. */
export function topOf(parts: Prim[]): number {
  let z = 0;
  for (const p of parts) {
    if (p.t === 'box') z = Math.max(z, p.max[2]);
    else if (p.t === 'ell') z = Math.max(z, p.c[2] + p.r[2]);
    else if (p.t === 'cyl' || p.t === 'cone') z = Math.max(z, p.z1);
    else z = Math.max(z, polyTop(p.planes));
  }
  return z;
}

/**
 * Taller buildings: everything above `keep` (door height) is stretched so the model's top reaches
 * k × its old height. Below `keep` nothing changes (doors, crates and fences keep their size). Round
 * parts and parts made of `rigid` materials (decals, lamps, crystals) keep their shape; only their
 * centre moves up.
 */
export function stretchUp(parts: Prim[], k: number, keep: number, rigid: Set<M>): Prim[] {
  const top = topOf(parts);
  if (k === 1 || top <= keep + 0.05) return parts;
  const s = (k * top - keep) / (top - keep);
  const f = (z: number) => (z <= keep ? z : keep + (z - keep) * s);
  // an affine z map (z' = a + b z) that takes the part's [z0, z1] to [f(z0), f(z1)], or just moves it
  const affine = (z0: number, z1: number, keepShape: boolean): [number, number] => {
    if (keepShape || z1 - z0 < 1e-6) { const c = (z0 + z1) / 2; return [f(c) - c, 1]; }
    const b = (f(z1) - f(z0)) / (z1 - z0);
    return [f(z0) - b * z0, b];
  };
  return parts.map((p): Prim => {
    const keepShape = rigid.has(p.mat);
    switch (p.t) {
      case 'box': {
        const [a, b] = affine(p.min[2], p.max[2], keepShape);
        return { ...p, min: [p.min[0], p.min[1], a + b * p.min[2]], max: [p.max[0], p.max[1], a + b * p.max[2]] };
      }
      case 'ell': return { ...p, c: [p.c[0], p.c[1], f(p.c[2])] };
      case 'cyl': case 'cone': {
        const [a, b] = affine(p.z0, p.z1, keepShape);
        return { ...p, z0: a + b * p.z0, z1: a + b * p.z1 };
      }
      case 'poly': {
        const [z0, z1] = polyRange(p.planes);
        const [a, b] = affine(z0, z1, keepShape);
        // plane n·p <= d with z = (z' - a) / b  →  (nx, ny, nz / b)·p' <= d + nz a / b, renormalised
        const planes = p.planes.map(([nx, ny, nz, d]): P4 => {
          const nz2 = nz / b, d2 = d + (nz * a) / b, l = Math.hypot(nx, ny, nz2);
          return [nx / l, ny / l, nz2 / l, d2 / l];
        });
        return { ...p, planes };
      }
    }
  });
}

/** Height of the model's top surface above ground point (x, y), or 0 where nothing is there. */
export function surfaceTop(parts: Prim[], x: number, y: number): number {
  let top = 0;
  for (const p of parts) {
    let z = -Infinity;
    if (p.t === 'box') { if (x >= p.min[0] && x <= p.max[0] && y >= p.min[1] && y <= p.max[1]) z = p.max[2]; }
    else if (p.t === 'cyl') { if (Math.hypot(x - p.c[0], y - p.c[1]) <= p.r) z = p.z1; }
    else if (p.t === 'cone') {
      const d = Math.hypot(x - p.c[0], y - p.c[1]);
      if (d <= p.r0) z = p.r0 === p.r1 ? p.z1 : p.z0 + ((p.z1 - p.z0) * (p.r0 - d)) / (p.r0 - p.r1 || 1e-6);
      if (z > p.z1) z = p.z1;
    } else if (p.t === 'ell') {
      const q = ((x - p.c[0]) / p.r[0]) ** 2 + ((y - p.c[1]) / p.r[1]) ** 2;
      if (q <= 1) z = p.c[2] + p.r[2] * Math.sqrt(1 - q);
    } else {
      // vertical line through (x, y): the highest z every plane allows
      let hi = Infinity, lo = -Infinity, ok = true;
      for (const [nx, ny, nz, d] of p.planes) {
        const r = d - nx * x - ny * y;
        if (Math.abs(nz) < 1e-9) { if (r < -1e-6) { ok = false; break; } }
        else if (nz > 0) hi = Math.min(hi, r / nz);
        else lo = Math.max(lo, r / nz);
      }
      if (ok && hi >= lo && hi < Infinity) z = hi;
    }
    if (z > top) top = z;
  }
  return top;
}

/** Lowest and highest vertex of a convex polyhedron given as planes (a·p <= d). */
function polyRange(planes: P4[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  const n = planes.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        if (Math.abs(det) < 1e-9) continue;
        const dx = a[3] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[3] * c[2] - b[2] * c[3]) + a[2] * (b[3] * c[1] - b[1] * c[3]);
        const dy = a[0] * (b[3] * c[2] - b[2] * c[3]) - a[3] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[3] - b[3] * c[0]);
        const dz = a[0] * (b[1] * c[3] - b[3] * c[1]) - a[1] * (b[0] * c[3] - b[3] * c[0]) + a[3] * (b[0] * c[1] - b[1] * c[0]);
        const p = [dx / det, dy / det, dz / det];
        if (planes.every((q) => q[0] * p[0] + q[1] * p[1] + q[2] * p[2] <= q[3] + 1e-6)) { lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); }
      }
  return lo === Infinity ? [0, 0] : [lo, hi];
}

/** Highest vertex of a convex polyhedron given as planes (a·p <= d). */
function polyTop(planes: P4[]): number {
  let best = -Infinity;
  const n = planes.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        if (Math.abs(det) < 1e-9) continue;
        // Cramer's rule
        const dx = a[3] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[3] * c[2] - b[2] * c[3]) + a[2] * (b[3] * c[1] - b[1] * c[3]);
        const dy = a[0] * (b[3] * c[2] - b[2] * c[3]) - a[3] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[3] - b[3] * c[0]);
        const dz = a[0] * (b[1] * c[3] - b[3] * c[1]) - a[1] * (b[0] * c[3] - b[3] * c[0]) + a[3] * (b[0] * c[1] - b[1] * c[0]);
        const p = [dx / det, dy / det, dz / det];
        if (p[2] <= best) continue;
        if (planes.every((q) => q[0] * p[0] + q[1] * p[1] + q[2] * p[2] <= q[3] + 1e-6)) best = p[2];
      }
  return best === -Infinity ? 0 : best;
}

/** A dome (half ellipsoid) as a stack of frusta (convex parts, no hidden half): base radius r at z0, height h. */
export function dome(cx: number, cy: number, r: number, z0: number, h: number, mat: M, steps = 4, tint?: number): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI / 2, a1 = ((i + 1) / steps) * Math.PI / 2;
    out.push({ t: 'cone', c: [cx, cy], r0: r * Math.cos(a0), r1: Math.max(0.01, r * Math.cos(a1)), z0: z0 + h * Math.sin(a0), z1: z0 + h * Math.sin(a1), mat, tint });
  }
  return out;
}

/** A pointed round roof. */
export const coneRoof = (cx: number, cy: number, r: number, z0: number, h: number, mat: M): Prim => cone(cx, cy, r, 0.01, z0, z0 + h, mat);

/**
 * Gambrel (barn) roof over [x0,x1]×[y0,y1] from height zb, ridge along `axis`: a steep lower slope up
 * to zb + h1, then a shallow upper gable rising h2.
 */
export function gambrel(x0: number, y0: number, x1: number, y1: number, zb: number, h1: number, h2: number, mat: M, axis: 'x' | 'y'): Prim[] {
  const hw = axis === 'x' ? (y1 - y0) / 2 : (x1 - x0) / 2;
  const inset = hw * 0.32;
  const steep = gable(x0, y0, x1, y1, zb, (h1 * hw) / inset, mat, axis) as Extract<Prim, { t: 'poly' }>;
  const lower: Prim = { ...steep, planes: [...steep.planes, [0, 0, 1, zb + h1]] };
  const upper = axis === 'x' ? gable(x0, y0 + inset, x1, y1 - inset, zb + h1, h2, mat, 'x') : gable(x0 + inset, y0, x1 - inset, y1, zb + h1, h2, mat, 'y');
  return [lower, upper];
}

/** An iron lantern on a post (the glass glows). */
export function ironLamp(x: number, y: number, h: number): Prim[] {
  return [
    box(x - 0.03, y - 0.03, 0, x + 0.03, y + 0.03, h, M.Metal),
    box(x - 0.06, y - 0.06, h, x + 0.06, y + 0.06, h + 0.02, M.Metal),
    box(x - 0.045, y - 0.045, h + 0.02, x + 0.045, y + 0.045, h + 0.15, M.GlassLit),
    hip(x - 0.075, y - 0.075, x + 0.075, y + 0.075, h + 0.15, 0.08, M.Metal),
  ];
}

/** A ring of beams in the vertical plane through (cx, cy) spanned by direction (dx, dy) and up. */
export function vRing(cx: number, cy: number, cz: number, r: number, dx: number, dy: number, th: number, mat: M, n = 14): Prim[] {
  const out: Prim[] = [];
  const pt = (a: number): [number, number, number] => [cx + dx * Math.cos(a) * r, cy + dy * Math.cos(a) * r, cz + Math.sin(a) * r];
  for (let i = 0; i < n; i++) out.push(beam(pt((i / n) * Math.PI * 2), pt(((i + 1) / n) * Math.PI * 2), th, mat));
  return out;
}
