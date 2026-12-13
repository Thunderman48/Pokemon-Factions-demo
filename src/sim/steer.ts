// StarCraft II avoidance (owner, 2026-12-13; LAB → Bodies → StarCraft II). Blizzard's GDC 2011 talk (as summarised
// on Game Development Stack Exchange) gives the rules, in order:
//   1. figure out what you can ignore (allies moving the same general way; idle allies, which get pushed instead);
//   2. plot the obstacles;
//   3. don't turn if the centre path is clear, otherwise aim for the closest gap;
//   4. don't steer into walls;
//   5. check the steering intent of oncoming traffic, so you don't both turn the same way (the "hallway dance").
// The gap is found the way the site's moderator describes: each nearby body, widened for clearance, is an interval of
// headings; the union of the intervals that cover straight ahead is the block, and its nearest edge is the gap.
// Rule 1 (what to ignore) is decided by the caller, which knows the units' states.
import { asin, atan2, cos, PI, sin } from './fmath';

/** How much nearer (radians) the other gap must be before a unit already going round switches sides. */
const SIDE_MARGIN = 0.35;

export interface Obstacle {
  x: number; y: number; r: number;
  /** Its velocity last tick (tiles a second). */
  vx: number; vy: number;
  /** The way it turned to avoid last tick (a unit vector across its heading, or 0, 0). */
  avx: number; avy: number;
}

export interface Avoided {
  /** The heading to walk (unit vector). */
  hx: number; hy: number;
  /** The way this unit turned (a unit vector across its heading), or 0, 0 when it didn't. */
  avx: number; avy: number;
  /** Every way is blocked (no gap within reach, or only into walls): wait for a gap to open. */
  wait?: boolean;
}

/**
 * The heading for a body at (px, py) of radius r that wants to walk along (dx, dy) (a unit vector), looking `look`
 * tiles ahead, keeping `clear` × its radius from every obstacle. `walkable(hx, hy)` says whether a heading leads
 * into a wall.
 */
export function avoid(px: number, py: number, dx: number, dy: number, r: number, look: number, clear: number, obstacles: Obstacle[],
  walkable: (hx: number, hy: number) => boolean, prevX = 0, prevY = 0): Avoided {
  // 2. plot: the headings (angles from straight ahead, left positive) each obstacle blocks
  const lo: number[] = [], hi: number[] = [], who: number[] = [];
  for (let k = 0; k < obstacles.length; k++) {
    const o = obstacles[k];
    const rx = o.x - px, ry = o.y - py;
    const d = Math.sqrt(rx * rx + ry * ry);
    const R = o.r + r * clear;
    if (d > look + R) continue;
    const fwd = rx * dx + ry * dy, lat = dx * ry - dy * rx;
    if (fwd < -R) continue; // behind
    const c = atan2(lat, fwd), b = d <= R ? PI / 2 : asin(R / d);
    lo.push(c - b); hi.push(c + b); who.push(k);
  }
  // 3. is straight ahead clear?
  let blockLo = 0, blockHi = 0, blocked = false;
  const inBlock: number[] = [];
  for (let k = 0; k < lo.length; k++) if (lo[k] <= 0 && hi[k] >= 0) { blocked = true; blockLo = Math.min(blockLo, lo[k]); blockHi = Math.max(blockHi, hi[k]); }
  if (!blocked) return { hx: dx, hy: dy, avx: 0, avy: 0 };
  // grow the block by every interval that overlaps it (the union round straight ahead)
  for (let grew = true; grew;) {
    grew = false;
    for (let k = 0; k < lo.length; k++) {
      if (hi[k] < blockLo || lo[k] > blockHi) continue;
      if (!inBlock.includes(k)) inBlock.push(k);
      if (lo[k] < blockLo) { blockLo = lo[k]; grew = true; }
      if (hi[k] > blockHi) { blockHi = hi[k]; grew = true; }
    }
  }
  // the two gaps: just past the block's left edge and its right edge
  const left = blockHi + 0.02, right = blockLo - 0.02;
  // 5. oncoming units' intent: don't turn the same way an oncoming unit already turned
  const lx = -dy, ly = dx; // "left" across the heading
  let leftBad = 0, rightBad = 0;
  for (const k of inBlock) {
    const o = obstacles[who[k]];
    const rx = o.x - px, ry = o.y - py;
    const oncoming = -(o.vx * rx + o.vy * ry) > 0;
    if (!oncoming || (o.avx === 0 && o.avy === 0)) continue;
    const s = o.avx * lx + o.avy * ly;
    if (s > 0) leftBad++; else if (s < 0) rightBad++;
  }
  const heading = (a: number): [number, number] => { const c = cos(a), s = sin(a); return [dx * c - dy * s, dx * s + dy * c]; };
  // the nearer gap first, unless that is the way an oncoming unit turned; a unit already going round keeps its side
  // while it is still blocked unless the other gap is clearly nearer (jdxdev: side-locked avoidance, or it flips
  // between two gaps every tick)
  const order: [number, number][] = [[left, 1], [right, -1]];
  const prevSide = prevX * lx + prevY * ly > 0 ? 1 : prevX * lx + prevY * ly < 0 ? -1 : 0;
  const nearer = Math.abs(right) < Math.abs(left) ? -1 : 1;
  const margin = Math.abs(Math.abs(right) - Math.abs(left));
  const pick = prevSide && (prevSide === nearer || margin < SIDE_MARGIN) ? prevSide : nearer;
  if (pick === -1) order.reverse();
  // oncoming intent decides a fresh choice only: a unit already committed to a side keeps it (two units reading each
  // other's last turn would otherwise both flip every tick)
  if (!prevSide && ((order[0][1] === 1 && leftBad > rightBad) || (order[0][1] === -1 && rightBad > leftBad))) order.reverse();
  for (const [a, side] of order) {
    // a gap must be ahead (the GDC talk's cone of vision in front of the unit); a unit already going round a line on
    // this side keeps going round it a little further (up to 120°), so it walks along the line to its end
    if (Math.abs(a) > (side === prevSide ? (2 * PI) / 3 : PI / 2)) continue;
    const [hx, hy] = heading(a);
    // 4. never steer into a wall
    if (!walkable(hx, hy)) continue;
    return { hx, hy, avx: lx * side, avy: ly * side };
  }
  return { hx: dx, hy: dy, avx: 0, avy: 0, wait: true };
}

/** Turns heading (ax, ay) toward (bx, by) by at most `most` radians (both unit vectors). */
export function turnToward(ax: number, ay: number, bx: number, by: number, most: number): [number, number] {
  const a = atan2(ax * by - ay * bx, ax * bx + ay * by);
  if (Math.abs(a) <= most) return [bx, by];
  const t = a > 0 ? most : -most, c = cos(t), s = sin(t);
  return [ax * c - ay * s, ax * s + ay * c];
}
