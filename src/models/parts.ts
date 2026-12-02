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

/** Lean-to roof sloping down toward +y (or -y). */
export function shed(x0: number, y0: number, x1: number, y1: number, zLow: number, zHigh: number, mat: M, downTo: '+y' | '-y' = '+y'): Prim {
  const d = y1 - y0, rise = zHigh - zLow;
  const plane: P4 = downTo === '+y' ? [0, rise, d, rise * y1 + d * zLow] : [0, -rise, d, -rise * y0 + d * zLow];
  return { t: 'poly', mat, planes: [[0, 0, -1, -Math.min(zLow, zHigh) + 0.0001 - 0.06], [-1, 0, 0, -x0], [1, 0, 0, x1], [0, -1, 0, -y0], [0, 1, 0, y1], plane] };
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
    else {
      // roofs: estimate from the slope planes (ridge height)
      for (const [, , c, d] of p.planes) if (c > 0) z = Math.max(z, d / c);
    }
  }
  return z;
}
