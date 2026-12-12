// Formation shapes (owner, 2026-12-12: shapes in Dev Mode). Company of Heroes squads move in shapes round a real
// leader: a wedge in the open, a tight wedge in narrow places, a column through gaps (Chris Jurney, "Company of
// Heroes Squad Formations Explained", AI Game Programming Wisdom 4). Offsets are in the squad's own frame:
// x to the right, y forward; the leader is at (0, 0) and followers stand behind (y < 0) or beside it.
import { cos, sin, TAU } from '../fmath';

export type Shape = 'auto' | 'wedge' | 'line' | 'column' | 'loose';
export const SHAPES: Shape[] = ['auto', 'wedge', 'line', 'column', 'loose'];
/** The shape actually laid out (Auto picks one of the first three by the room round the leader). */
export type Layout = 'wide' | 'wedge' | 'line' | 'column' | 'loose';

/** Offsets for `n` places at spacing `s`: place 0 is the leader's. Deterministic, no randomness. */
export function offsets(layout: Layout, n: number, s: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [{ x: 0, y: 0 }];
  if (layout === 'wedge' || layout === 'wide') {
    // a filled wedge behind the leader: row r holds r + 1 places, centred; the wide wedge spreads them further
    const w = layout === 'wide' ? 1.4 : 1, d = 0.87;
    for (let r = 1; out.length < n; r++) {
      // row r: places at (k − r/2) spacings across, filled from the middle outward (a part row stays centred)
      const ks = Array.from({ length: r + 1 }, (_, k) => k).sort((a, b) => Math.abs(a - r / 2) - Math.abs(b - r / 2) || a - b);
      for (const k of ks) { if (out.length >= n) break; out.push({ x: (k - r / 2) * s * w, y: -r * s * d }); }
    }
    return out;
  }
  if (layout === 'line') {
    // a row across the heading, leader in the middle; more than 7: further rows behind
    const per = 7;
    for (let k = 1; out.length < n; k++) {
      const row = Math.floor(k / per), i = k % per;
      if (row > 0 && i === 0) { out.push({ x: 0, y: -row * s }); continue; }
      const side = i % 2 === 1 ? 1 : -1, step = Math.ceil(i / 2);
      out.push({ x: side * step * s, y: -row * s });
    }
    return out;
  }
  if (layout === 'column') {
    // single file behind the leader; more than 6: two files
    const files = n > 6 ? 2 : 1;
    for (let k = 1; out.length < n; k++) {
      if (files === 1) out.push({ x: 0, y: -k * s });
      else out.push({ x: (k % 2 === 0 ? -0.5 : 0.5) * s, y: -Math.ceil(k / 2) * s });
    }
    return out;
  }
  // loose: hex rings round the leader
  for (let ring = 1; out.length < n; ring++) {
    const m = 6 * ring;
    for (let k = 0; k < m && out.length < n; k++) {
      const a = (k / m) * TAU + ring * 0.5;
      out.push({ x: cos(a) * s * ring, y: sin(a) * s * ring });
    }
  }
  return out;
}

/** How far the shape reaches from the leader (tiles), plus half a spacing: a squad's room in a group. */
export function extent(layout: Layout, n: number, s: number): number {
  let r = 0;
  for (const o of offsets(layout, n, s)) r = Math.max(r, Math.sqrt(o.x * o.x + o.y * o.y));
  return r + s / 2;
}

/** The middle of the shape (the leader stands at its front), to place a squad's shape on a spot by its middle. */
export function middle(layout: Layout, n: number, s: number): { x: number; y: number } {
  const o = offsets(layout, n, s);
  let x = 0, y = 0;
  for (const p of o) { x += p.x; y += p.y; }
  return { x: x / o.length, y: y / o.length };
}

/** Local offset (x right, y forward) turned to face (fx, fy) in world space. */
export function turn(o: { x: number; y: number }, fx: number, fy: number): [number, number] {
  // forward (0, 1) → (fx, fy); right (1, 0) → (fy, −fx)
  return [o.x * fy + o.y * fx, -o.x * fx + o.y * fy];
}
