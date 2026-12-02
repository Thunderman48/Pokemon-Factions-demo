// How each 2D view style turns world points (x, y in tiles, z in height levels) into screen px,
// and the depth keys used to draw things back to front.
import { CONFIG } from '../config';
import type { Building } from '../sim/map';

export type ProjKind = 'flat' | 'top' | 'iso';

export class Projection {
  readonly kind: ProjKind;
  readonly T: number;
  /** Screen px per height level for terrain and units (0 in the flat style). */
  readonly H: number;
  /** Screen px per height level for buildings (flat style still shows their front walls). */
  readonly Hobj: number;

  constructor(kind: ProjKind, T: number) {
    this.kind = kind;
    this.T = T;
    const h = CONFIG.heightLevelTiles;
    this.H = kind === 'flat' ? 0 : (kind === 'iso' ? h.iso : h.topDown) * T;
    this.Hobj = kind === 'flat' ? h.objectsInFlatStyle * T : this.H;
  }

  /** Terrain and unit projection. */
  p(x: number, y: number, z: number): [number, number] {
    const T = this.T;
    if (this.kind === 'iso') return [(x - y) * T, ((x + y) * T) / 2 - z * this.H];
    return [x * T, y * T - z * this.H];
  }

  /** Building projection. */
  pObj(x: number, y: number, z: number): [number, number] {
    const T = this.T;
    if (this.kind === 'iso') return [(x - y) * T, ((x + y) * T) / 2 - z * this.Hobj];
    return [x * T, y * T - z * this.Hobj];
  }

  /** Inverse of p() for a known height. */
  unproject(sx: number, sy: number, z: number): [number, number] {
    const T = this.T;
    if (this.kind === 'iso') {
      const a = sx / T;
      const b = (sy + z * this.H) / (T / 2);
      return [(a + b) / 2, (b - a) / 2];
    }
    return [sx / T, (sy + z * this.H) / T];
  }

  /** Direction toward the viewer, for back-face culling (objects). */
  camVec(obj = true): [number, number, number] {
    const hr = (obj ? this.Hobj : this.H) / this.T;
    if (this.kind === 'iso') return [hr, hr, 1];
    return [0, hr, 1];
  }

  /** Depth key of a unit or prop standing at (x, y, z). Higher = drawn later (in front). */
  keyAt(x: number, y: number, z: number): number {
    if (this.kind === 'iso') return x + y + z;
    if (this.kind === 'top') return y + z;
    return y;
  }

  /** Depth key of a raised terrain block (plateau or ramp tile). */
  keyBlock(i: number, j: number): number {
    return this.kind === 'iso' ? i + j + 1 : j + 1;
  }

  keyBuilding(b: Building): number {
    return this.kind === 'iso' ? b.x + b.y + (b.w + b.h) / 2 : b.y + b.h;
  }

  /** Screen-space direction of a world-space direction (for choosing which of 8 sprite rows to show). */
  screenDir(dx: number, dy: number): [number, number] {
    if (this.kind === 'iso') return [dx - dy, (dx + dy) / 2];
    return [dx, dy];
  }
}

/** PMD sprite sheets have 8 rows: down, down-right, right, up-right, up, up-left, left, down-left. */
export function pmdRow(sx: number, sy: number): number {
  const a = Math.atan2(sy, sx); // screen y points down
  const s = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  return (10 - s) % 8;
}
