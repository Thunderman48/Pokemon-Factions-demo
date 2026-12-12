// Layer 3 of the movement remake (owner, 2026-12-12): where each squad of a group move goes, by the Dev Mode choice.
// - The group's centre leaves out stragglers more than one standard deviation away (The Maestros' "SmartCenter").
// - Company of Heroes rows: rows across the way the group moves, keeping the squads' left-to-right and
//   front-to-back order (so paths don't cross), a squad's room plus the squad gap apart; all face the move.
// - StarCraft II: a group spread wider than the magic box, sent outside its own box, keeps its shape (stragglers
//   pulled in); otherwise the squads pack round the click in rings, each in the same part of the group as now.
// - Every place is made legal: reachable, room for the squad's shape, and its room plus the gap from the others.
// The place is where the middle of the squad's shape goes; the leader stands at the shape's front.
import { DATA } from '../../data';
import { cos, dist2, len, sin, TAU } from '../fmath';
import { reachableCached } from '../path';
import type { Squad, World } from '../world';
import { extent, middle, offsets, turn, type Layout } from './shapes';

const E = DATA.engine;
type Place = { x: number; y: number; fx: number; fy: number };

/** The shape a squad will stand in at the end (Auto: the wedge). */
const endLayout = (w: World): Layout => (w.dev.shape === 'auto' ? 'wedge' : w.dev.shape);
/** A squad's room: how far its shape reaches round its middle. */
export function roomOf(w: World, sq: Squad) {
  const l = endLayout(w), n = Math.max(1, sq.members.length), s = w.dev.memberSpacing;
  const mid = middle(l, n, s);
  let r = 0;
  for (const o of offsets(l, n, s)) r = Math.max(r, len(o.x - mid.x, o.y - mid.y));
  return n === 1 ? extent(l, 1, s) : r + s / 2;
}

/** The leader's spot for a squad whose shape's middle goes on (px, py), facing (fx, fy). */
export function leaderSpot(w: World, sq: Squad, px: number, py: number, fx: number, fy: number) {
  const l = endLayout(w), n = Math.max(1, sq.members.length);
  const [mx, my] = turn(middle(l, n, w.dev.memberSpacing), fx, fy);
  return { x: px - mx, y: py - my };
}

/** Each squad's place for a group move to (x, y), and the way it faces there. */
export function groupPlaces(w: World, squads: Squad[], x: number, y: number): Map<number, Place> {
  const n = squads.length, out = new Map<number, Place>();
  // the centre without stragglers (more than 1 standard deviation from the plain centre)
  let cx = 0, cy = 0;
  for (const sq of squads) { cx += sq.x; cy += sq.y; }
  cx /= n; cy /= n;
  // stragglers: further from the centre than the mean distance plus one standard deviation of the distances
  const dists = squads.map((sq) => len(sq.x - cx, sq.y - cy));
  const mean = dists.reduce((a, d) => a + d, 0) / n;
  const dev = Math.sqrt(dists.reduce((a, d) => a + (d - mean) * (d - mean), 0) / n);
  const sd = mean + dev;
  const core = squads.filter((_, k) => dists[k] <= sd + 1e-9);
  if (core.length && core.length < n) {
    cx = 0; cy = 0;
    for (const sq of core) { cx += sq.x; cy += sq.y; }
    cx /= core.length; cy /= core.length;
  }
  let ux = x - cx, uy = y - cy;
  const ul = len(ux, uy);
  if (ul < 0.001) { ux = 0; uy = 1; } else { ux /= ul; uy /= ul; }
  let room = 0;
  for (const sq of squads) room = Math.max(room, roomOf(w, sq));
  const step = 2 * room + w.dev.squadGap;
  if (w.dev.groupPlace === 'coh') {
    const vx = -uy, vy = ux;
    const cols = Math.min(n, Math.ceil(Math.sqrt(n * E.blockAspect)));
    // columns by the squads' order across the move (left to right), then front to back inside each column, so no
    // squad crosses another's way: neither side to side nor front to back
    const acrossOrder = [...squads].sort((a, b) => (a.x * vx + a.y * vy) - (b.x * vx + b.y * vy) || a.id - b.id);
    const base = Math.floor(n / cols), extra = n % cols;
    // the columns nearest the middle take the extra squads, so the block stays centred
    const byMiddle = Array.from({ length: cols }, (_, c) => c).sort((a, b) => Math.abs(a - (cols - 1) / 2) - Math.abs(b - (cols - 1) / 2) || a - b);
    const sizes = Array.from({ length: cols }, () => base);
    for (let e = 0; e < extra; e++) sizes[byMiddle[e]]++;
    let k = 0;
    for (let c = 0; c < cols; c++) {
      const size = sizes[c];
      const col = acrossOrder.slice(k, k + size).sort((a, b) => (b.x * ux + b.y * uy) - (a.x * ux + a.y * uy) || a.id - b.id);
      k += size;
      const o = (c - (cols - 1) / 2) * step;
      col.forEach((sq, r) => out.set(sq.id, { x: x + vx * o - ux * r * step, y: y + vy * o - uy * r * step, fx: ux, fy: uy }));
    }
    return out;
  }
  // StarCraft II: the magic box (over the core squads)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sq of core.length ? core : squads) { x0 = Math.min(x0, sq.x); y0 = Math.min(y0, sq.y); x1 = Math.max(x1, sq.x); y1 = Math.max(y1, sq.y); }
  const spread = Math.max(x1 - x0, y1 - y0);
  const outside = x < x0 || x > x1 || y < y0 || y > y1;
  if (spread > E.magicBoxMinTiles && outside) {
    const k = Math.min(1, E.magicBoxMaxTiles / spread);
    for (const sq of squads) {
      // stragglers are pulled in along their offset to one standard deviation
      let ox = sq.x - cx, oy = sq.y - cy;
      const ol = len(ox, oy);
      if (ol > sd && ol > 1e-9) { ox *= sd / ol; oy *= sd / ol; }
      out.set(sq.id, { x: x + ox * k, y: y + oy * k, fx: ux, fy: uy });
    }
    return relax(w, squads, out);
  }
  // pack round the click in rings, each squad in the same part of the group as it stands now
  const spots: { x: number; y: number }[] = [{ x, y }];
  for (let ring = 1; spots.length < n; ring++) {
    const m = 6 * ring;
    for (let k = 0; k < m; k++) { const a = (k / m) * TAU; spots.push({ x: x + cos(a) * step * ring, y: y + sin(a) * step * ring }); }
  }
  spots.length = n;
  const rms = (pts: { x: number; y: number }[], ox: number, oy: number) => Math.sqrt(pts.reduce((a, p) => a + dist2(p.x, p.y, ox, oy), 0) / pts.length) || 1;
  const ks = 1 / rms(squads, cx, cy), kp = 1 / rms(spots, x, y);
  const pairs: [number, number, number][] = [];
  squads.forEach((sq, a) => spots.forEach((p, b) => pairs.push([dist2((sq.x - cx) * ks, (sq.y - cy) * ks, (p.x - x) * kp, (p.y - y) * kp), a, b])));
  pairs.sort((p, q) => p[0] - q[0] || squads[p[1]].id - squads[q[1]].id || p[2] - q[2]);
  const done = new Set<number>(), taken = new Set<number>();
  for (const [, a, b] of pairs) {
    if (done.has(a) || taken.has(b)) continue;
    done.add(a); taken.add(b);
    out.set(squads[a].id, { ...spots[b], fx: ux, fy: uy });
  }
  return out;
}

/** Places pushed apart until every two are their rooms and the squad gap apart (pairs in id order). */
function relax(w: World, squads: Squad[], places: Map<number, Place>) {
  const list = [...squads].sort((a, b) => a.id - b.id);
  const rooms = list.map((sq) => roomOf(w, sq));
  const pts = list.map((sq) => ({ ...places.get(sq.id)! }));
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < list.length; b++) {
        const need = rooms[a] + rooms[b] + w.dev.squadGap;
        let dx = pts[b].x - pts[a].x, dy = pts[b].y - pts[a].y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= need * need * 0.98) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) { dx = 1; dy = 0; d = 1; } else { dx /= d; dy /= d; }
        const h = (need - d) / 2;
        pts[a].x -= dx * h; pts[a].y -= dy * h; pts[b].x += dx * h; pts[b].y += dy * h;
        moved = true;
      }
    if (!moved) break;
  }
  const out = new Map<number, Place>();
  list.forEach((sq, k) => out.set(sq.id, pts[k]));
  return out;
}

/** Group places made legal: nearest the click first, each keeps its place if the squad can reach it, its shape has
 *  room there, and it is its room and the gap from the places kept; else the nearest point (half tiles) that is. */
export function legalPlaces(w: World, squads: Squad[], x: number, y: number, places: Map<number, Place>): Map<number, Place> {
  const map = w.map, gap = w.dev.squadGap;
  const first = [...squads].sort((a, b) => a.id - b.id)[0];
  const [fi, fj] = map.tileAt(first.x, first.y);
  const mask = reachableCached(map, fi, fj);
  const order = [...squads].sort((a, b) => {
    const pa = places.get(a.id)!, pb = places.get(b.id)!;
    return dist2(pa.x, pa.y, x, y) - dist2(pb.x, pb.y, x, y) || a.id - b.id;
  });
  const kept: { x: number; y: number; room: number }[] = [];
  const fits = (sq: Squad, room: number, px: number, py: number) => {
    const [i, j] = map.tileAt(px, py);
    if (!map.inside(i, j) || !mask[j * map.n + i]) return false;
    for (const k of kept) { const need = k.room + room + gap; if (dist2(px, py, k.x, k.y) < need * need * 0.98) return false; }
    const c = map.conn(i, j), r = Math.min(room, 0.6);
    for (let a = 0; a < 8; a++) {
      const [ti, tj] = map.tileAt(px + cos((a / 8) * TAU) * r, py + sin((a / 8) * TAU) * r);
      if (!map.walkable(ti, tj) || (map.conn(ti, tj) & c) === 0) return false;
    }
    return true;
  };
  const out = new Map<number, Place>();
  for (const sq of order) {
    const want = places.get(sq.id)!, room = roomOf(w, sq);
    let got: Place | null = fits(sq, room, want.x, want.y) ? want : null;
    for (let ring = 1; !got && ring <= 24; ring++) {
      let bd = Infinity;
      for (let b = -ring; b <= ring; b++)
        for (let a = -ring; a <= ring; a++) {
          if (Math.max(Math.abs(a), Math.abs(b)) !== ring) continue;
          const px = want.x + a * 0.5, py = want.y + b * 0.5;
          if (!fits(sq, room, px, py)) continue;
          const d = dist2(px, py, want.x, want.y);
          if (d < bd) { bd = d; got = { x: px, y: py, fx: want.fx, fy: want.fy }; }
        }
    }
    const p = got ?? want;
    kept.push({ x: p.x, y: p.y, room });
    out.set(sq.id, p);
  }
  return out;
}
