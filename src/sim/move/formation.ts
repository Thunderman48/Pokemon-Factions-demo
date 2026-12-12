// Layer 2 of the movement remake (owner, 2026-12-12): squads as Company of Heroes formations (Chris Jurney,
// "Company of Heroes Squad Formations Explained", AI Game Programming Wisdom 4):
// - a real leader (the Pokémon in the first place) walks the squad's path; the squad's position is the leader's;
// - followers aim at their place in the shape round where the leader will be leadSec ahead on its path, turned to
//   the path's heading there, plus a little personal drift so they don't look stamped out;
// - each follower's speed is matched: slower when ahead of its place beside the leader now, faster when behind;
// - places are "softened": a place behind a wall is replaced by the nearest tile a short search from the leader's
//   future spot reaches, so the shape squeezes at chokepoints and never sends anyone round a wall;
// - a follower takes a new goal only when it moved more than goalDeltaTiles (no twitching);
// - near the end, a destination formation: each Pokémon reserves its own spot, facing the way it was sent (or the
//   enemy), and nobody else may stop there.
import { DATA } from '../../data';
import { cos, dist2, len, sin } from '../fmath';
import { lineWalkable } from '../path';
import type { Member, Squad, World } from '../world';
import { reachedSq, setGoal } from './body';
import { offsets, turn, type Layout } from './shapes';

const E = DATA.engine;

/** Tiles from each tile to the nearest blocked tile (capped), per map: the room Auto reads. Worked out once. */
const clearCache = new WeakMap<object, Uint8Array>();
function clearance(w: World): Uint8Array {
  let c = clearCache.get(w.map);
  if (c) return c;
  const map = w.map, n = map.n, cap = 8;
  c = new Uint8Array(n * n).fill(cap);
  const q: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (!map.walkable(i, j)) { c[j * n + i] = 0; q.push(j * n + i); }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % n, j = (k / n) | 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ni = i + a, nj = j + b;
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const nk = nj * n + ni;
      if (c[nk] > c[k] + 1) { c[nk] = c[k] + 1; q.push(nk); }
    }
  }
  clearCache.set(w.map, c);
  return c;
}

/** The shape a squad lays out now. Auto (Company of Heroes) reads the room round the leader: a wide wedge in the
 *  open, a wedge in narrower places, a column through gaps; it narrows at once and widens only with a tile to spare. */
export function layoutOf(w: World, sq: Squad, lx: number, ly: number): Layout {
  const s = w.dev.shape;
  if (s !== 'auto') return s;
  const [i, j] = w.map.tileAt(lx, ly);
  const c = w.map.inside(i, j) ? clearance(w)[j * w.map.n + i] : 0;
  const want: Layout = c >= E.wideClearTiles ? 'wide' : c >= 2 ? 'wedge' : 'column';
  const rank = (l: Layout) => (l === 'wide' ? 2 : l === 'wedge' ? 1 : 0);
  const cur = (sq.layout as Layout) || want;
  if (rank(want) < rank(cur)) return want;
  if (rank(want) > rank(cur)) {
    const c2 = want === 'wide' ? E.wideClearTiles + 1 : 3;
    return c >= c2 ? want : cur;
  }
  return cur;
}

/** The squad's leader: the Pokémon in its first place (the next one when it faints). */
export function leaderOf(sq: Squad): Member | undefined {
  let best: Member | undefined;
  for (const m of sq.members) if (!best || m.slot < best.slot) best = m;
  return best;
}

/** Members in place order (the leader first): their rank is their place in the shape. */
const ranked = (sq: Squad) => [...sq.members].sort((a, b) => a.slot - b.slot);

/** Where the leader will be `dist` tiles further on its path, and the path's heading there. */
function ahead(sq: Squad, lx: number, ly: number, dist: number): { x: number; y: number; hx: number; hy: number } {
  let x = lx, y = ly, left = dist, hx = sq.fx, hy = sq.fy;
  for (const p of sq.path) {
    const dx = p.x - x, dy = p.y - y, d = len(dx, dy);
    if (d > 1e-6) { hx = dx / d; hy = dy / d; }
    if (d >= left) return { x: x + hx * left, y: y + hy * left, hx, hy };
    left -= d; x = p.x; y = p.y;
  }
  return { x, y, hx, hy };
}

/** Tiles a short search (at most softenNodes) reaches from a start tile, by allowed steps: where a squad's places
 *  may go. Shared by a squad's followers for the tick. */
function reachSet(w: World, x: number, y: number): Set<number> {
  const map = w.map, n = map.n;
  const [si, sj] = map.tileAt(x, y);
  const seen = new Set<number>([sj * n + si]);
  const q = [sj * n + si];
  for (let h = 0; h < q.length && seen.size < E.softenNodes; h++) {
    const k = q[h], i = k % n, j = (k / n) | 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue;
      const ni = i + a, nj = j + b, nk = nj * n + ni;
      if (seen.has(nk) || !map.inside(ni, nj) || !map.canStep(i, j, ni, nj)) continue;
      seen.add(nk); q.push(nk);
      if (seen.size >= E.softenNodes) break;
    }
  }
  return seen;
}

/** A place softened (Company of Heroes): kept if the straight line from the anchor reaches it; else the reached tile
 *  nearest to it (its point clamped into that tile). */
function soften(w: World, ax: number, ay: number, px: number, py: number, reach: () => Set<number>): [number, number] {
  if (lineWalkable(w.map, ax, ay, px, py, 0)) return [px, py];
  const n = w.map.n, set = reach();
  const [pi, pj] = w.map.tileAt(px, py);
  if (set.has(pj * n + pi)) return [px, py];
  let bk = -1, bd = Infinity;
  for (const k of set) {
    const d = dist2((k % n) + 0.5, ((k / n) | 0) + 0.5, px, py);
    if (d < bd || (d === bd && k < bk)) { bd = d; bk = k; }
  }
  if (bk < 0) return [ax, ay];
  const i = bk % n, j = (bk / n) | 0;
  return [Math.min(i + 0.9, Math.max(i + 0.1, px)), Math.min(j + 0.9, Math.max(j + 0.1, py))];
}

/** Each Pokémon's personal drift wanders a little (match random numbers, so every browser agrees), every few ticks. */
function drift(w: World, m: Member, loose: boolean) {
  if ((w.tick + m.id) % E.driftEveryTicks !== 0) return;
  const max = loose ? E.driftLooseTiles : E.driftTiles, step = max * 0.5;
  m.dx += (w.rng.next() - 0.5) * step; m.dy += (w.rng.next() - 0.5) * step;
  const l = len(m.dx, m.dy);
  if (l > max) { m.dx *= max / l; m.dy *= max / l; }
}

/** Goals for every squad that isn't fighting: the leader along its path, followers in the shape. */
export function formationGoals(w: World) {
  // reserved spots of every Pokémon (destination formations), by tile, for spot reservation
  const spots = new Map<number, Member[]>(), n = w.map.n;
  for (const m of w.members) if (m.hasSpot) {
    const k = Math.floor(m.spotY) * n + Math.floor(m.spotX);
    let c = spots.get(k);
    if (!c) spots.set(k, (c = []));
    c.push(m);
  }
  for (const sq of w.squads) {
    const leader = leaderOf(sq);
    if (!leader) continue;
    sq.leaderId = leader.id;
    if (sq.fighting) continue;
    const layout = layoutOf(w, sq, leader.x, leader.y);
    sq.layout = layout;
    const ms = ranked(sq), s = w.dev.memberSpacing;
    const offs = offsets(layout, ms.length, s);
    if (sq.path.length) walking(w, sq, leader, ms, offs, layout === 'loose');
    else standing(w, sq, leader, ms, offs, spots);
    // far from the squad (owner, 2026-12-12): walk back to the leader
    for (const m of ms) if (m.farTicks > 0 && m !== leader) { setGoal(m, leader.x, leader.y); m.mode = 'move'; }
  }
}

function walking(w: World, sq: Squad, leader: Member, ms: Member[], offs: { x: number; y: number }[], loose: boolean) {
  // a new walk: spots are given up
  if (sq.spotsSet) { for (const m of ms) m.hasSpot = false; sq.spotsSet = false; }
  // the leader follows its path: the next point it can't yet skip
  while (sq.path.length > 1 && dist2(leader.x, leader.y, sq.path[0].x, sq.path[0].y) < reachedSq(w, sq.path[0].x, sq.path[0].y, E.waypointTiles)) sq.path.shift();
  const p0 = sq.path[0];
  if (sq.path.length === 1 && dist2(leader.x, leader.y, p0.x, p0.y) <= E.stopTiles * E.stopTiles) { sq.path = []; return; }
  setGoal(leader, p0.x, p0.y);
  if (leader.mode !== 'yield') leader.mode = 'move';
  // heading now: toward the next path point
  const hl = len(p0.x - leader.x, p0.y - leader.y);
  if (hl > 1e-6) { sq.fx = (p0.x - leader.x) / hl; sq.fy = (p0.y - leader.y) / hl; }
  const F = ahead(sq, leader.x, leader.y, sq.speed * E.leadSec);
  let reach: Set<number> | null = null;
  const reachF = () => (reach ??= reachSet(w, F.x, F.y));
  let behind = 0;
  ms.forEach((m, k) => {
    if (k === 0 || m.farTicks > 0) return;
    drift(w, m, loose);
    const o = { x: offs[k].x + m.dx, y: offs[k].y + m.dy };
    const [ox, oy] = turn(o, F.hx, F.hy);
    const [gx, gy] = soften(w, F.x, F.y, F.x + ox, F.y + oy, reachF);
    if (!m.hasGoal || dist2(gx, gy, m.gx, m.gy) > E.goalDeltaTiles * E.goalDeltaTiles) setGoal(m, gx, gy);
    if (m.mode === 'idle') m.mode = 'move';
    // speed matching: ahead of its place beside the leader now → slower; behind → faster
    const [cx, cy] = turn(o, sq.fx, sq.fy);
    const e = (m.x - (leader.x + cx)) * sq.fx + (m.y - (leader.y + cy)) * sq.fy;
    m.spd = Math.min(E.speedMax, Math.max(E.speedMin, 1 - E.speedGain * e));
    behind = Math.max(behind, -e);
  });
  // the leader slows down for followers more than leaderWaitTiles behind (the group keeps together)
  const over = behind - E.leaderWaitTiles;
  leader.spd = (over > 0 ? Math.max(E.leaderMinShare, 1 - over / (2 * E.leaderWaitTiles)) : 1) * (sq.groupSpeed / sq.speed);
}

function standing(w: World, sq: Squad, leader: Member, ms: Member[], offs: { x: number; y: number }[], spots: Map<number, Member[]>) {
  if (!sq.spotsSet) assignSpots(w, sq, leader, ms, offs, spots);
  for (const m of ms) {
    if (m.farTicks > 0 || !m.hasSpot) continue;
    m.spd = 1;
    // a Pokémon pushed aside walks back on its own (body layer); others keep their spot as goal
    if (m.mode === 'yield' || m.mode === 'return') continue;
    if (!m.hasGoal || m.gx !== m.spotX || m.gy !== m.spotY) setGoal(m, m.spotX, m.spotY);
  }
}

/** The destination formation: the leader's spot is where it stands; each follower's spot is its place in the shape
 *  facing the squad's facing, softened, and moved to the nearest free point if another Pokémon reserved it. */
function assignSpots(w: World, sq: Squad, leader: Member, ms: Member[], offs: { x: number; y: number }[], spots: Map<number, Member[]>) {
  const n = w.map.n, minD = w.dev.memberSpacing * E.spotGapShare;
  let reach: Set<number> | null = null;
  const reachL = () => (reach ??= reachSet(w, leader.x, leader.y));
  const [li, lj] = w.map.tileAt(leader.x, leader.y);
  const conn = w.map.conn(li, lj);
  const free = (x: number, y: number, self: Member) => {
    const [i, j] = w.map.tileAt(x, y);
    if (!w.map.walkable(i, j) || (w.map.conn(i, j) & conn) === 0 || !reachL().has(j * n + i)) return false;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const c = spots.get(b * n + a);
      if (c) for (const o of c) if (o !== self && o.hasSpot && dist2(o.spotX, o.spotY, x, y) < minD * minD) return false;
    }
    return true;
  };
  const reserve = (m: Member, x: number, y: number) => {
    m.spotX = x; m.spotY = y; m.hasSpot = true;
    const k = Math.floor(y) * n + Math.floor(x);
    let c = spots.get(k);
    if (!c) spots.set(k, (c = []));
    c.push(m);
  };
  ms.forEach((m, k) => {
    // the leader's spot is where it stands (moved off another squad's spot if needed); the others' are in the shape
    let px: number, py: number;
    if (k === 0) { px = m.x; py = m.y; }
    else {
      const o = { x: offs[k].x + m.dx, y: offs[k].y + m.dy };
      const [ox, oy] = turn(o, sq.faceX, sq.faceY);
      [px, py] = soften(w, leader.x, leader.y, leader.x + ox, leader.y + oy, reachL);
    }
    if (!free(px, py, m)) {
      // nearest free point, ring by ring (quarter tiles), in a fixed order
      let got: [number, number] | null = null;
      for (let r = 1; r <= E.spotSearchRings && !got; r++) {
        const pts = 8 * r;
        let bd = Infinity;
        for (let t = 0; t < pts; t++) {
          const a = (t / pts) * 6.283185307179586;
          const x = px + cos(a) * r * 0.25, y = py + sin(a) * r * 0.25;
          if (!free(x, y, m)) continue;
          const d = dist2(x, y, px, py);
          if (d < bd) { bd = d; got = [x, y]; }
        }
      }
      if (got) [px, py] = got;
      else { px = m.x; py = m.y; }
    }
    reserve(m, px, py);
  });
  sq.spotsSet = true;
}
