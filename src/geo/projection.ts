// Isometric projection: turns world points (x, y in tiles, z in height levels) into screen px,
// and gives the depth keys used to draw things back to front.
// Diamond tiles are 2T px wide and T px tall; one height level (the plateau) is cliffHeightTiles × T px.
import { CONFIG } from '../config';
import type { Building } from '../sim/map';

export class Projection {
  readonly T: number;
  /** Screen px per height level. */
  readonly H: number;

  constructor(T: number) {
    this.T = T;
    this.H = CONFIG.cliffHeightTiles * T;
  }

  /** World point → screen px (before the camera). */
  p(x: number, y: number, z: number): [number, number] {
    const T = this.T;
    return [(x - y) * T, ((x + y) * T) / 2 - z * this.H];
  }

  /** Inverse of p() for a known height. */
  unproject(sx: number, sy: number, z: number): [number, number] {
    const T = this.T;
    const a = sx / T;
    const b = (sy + z * this.H) / (T / 2);
    return [(a + b) / 2, (b - a) / 2];
  }

  /** Direction toward the viewer, for back-face culling. */
  camVec(): [number, number, number] {
    const hr = this.H / this.T;
    return [hr, hr, 1];
  }

  /** Depth key of a unit or prop standing at (x, y, z). Higher = drawn later (in front). */
  keyAt(x: number, y: number, z: number): number {
    return x + y + z;
  }

  /** Depth key of a raised terrain block (plateau or ramp tile). */
  keyBlock(i: number, j: number): number {
    return i + j + 1;
  }

  keyBuilding(b: Building): number {
    return b.x + b.y + (b.w + b.h) / 2;
  }

  /** Screen-space direction of a world-space direction (for choosing which of 8 sprite rows to show). */
  screenDir(dx: number, dy: number): [number, number] {
    return [dx - dy, (dx + dy) / 2];
  }
}

/** PMD sprite sheets have 8 rows: down, down-right, right, up-right, up, up-left, left, down-left. */
export function pmdRow(sx: number, sy: number): number {
  const a = Math.atan2(sy, sx); // screen y points down
  const s = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  return (10 - s) % 8;
}
