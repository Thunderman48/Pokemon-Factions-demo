// Layer 1 of the movement remake (owner, 2026-12-12): each Pokémon's own body. Research behind it (REPORT.md →
// Seventh feedback round):
// - velocity with an acceleration limit, slowing down to stop on its goal (Reynolds' arrival), and a stop with
//   hysteresis: within stopTiles it stops, and an idle Pokémon only starts again when its goal is more than
//   restartTiles away (no twitching);
// - two radii (Planetary Annihilation, via HowToRTS): a hard body about half the soft one, never overlapped, and the
//   member spacing kept softly, so Pokémon keep their spacing in the open but squeeze through gaps;
// - avoidance aimed to one side of a body it may not push, with the side kept for the whole encounter (jdxdev
//   "Boids for RTS": plain separation traps units; unlocked sides flicker);
// - one strict push order (Age of Empires, Pottinger: without it units "merry-go-round"): holding = fighting =
//   enemies (never pushed) > moving > walking back > idle. A moving Pokémon pushes idle allies aside and they walk
//   back to their spot once it has passed (StarCraft II); pushes pass on (transitive);
// - synchronised arrival (jdxdev; The Maestros' "transitive bumping"): a Pokémon near its spot that touches a
//   squad-mate already standing stops there too.
import { DATA } from '../../data';
import { dist2, len } from '../fmath';
import { findPath, lineWalkable } from '../path';
import type { Member, World } from '../world';

const E = DATA.engine;
const DT = 1 / E.tickRate;

/** Push order (higher is never pushed by lower): 3 holding / fighting, 2 moving, 1 walking back, 0 idle or yielding. */
export function prio(m: Member): number {
  if (m.fight || m.squad.order?.type === 'hold') return 3;
  if (m.mode === 'move') return 2;
  if (m.mode === 'return') return 1;
  return 0;
}

export const hardR = (w: World) => w.dev.memberSpacing * E.bodyHardShare;
export const softR = (w: World) => w.dev.memberSpacing / 2;

/** Walk speed share where a point is: slower on a tree tile (owner, 2026-12-12). */
export function ground(w: World, x: number, y: number) {
  const [i, j] = w.map.tileAt(x, y);
  return w.map.isTree(i, j) ? w.dev.treeSpeed : 1;
}

/** A* cost of a step into a tree tile (they are slow; owner, 2026-12-12). */
export const treeCost = (w: World) => 1 / w.dev.treeSpeed;

/** Spatial grid of Pokémon by tile, filled in id order. */
export function buildGrid(w: World) {
  const g = new Map<number, Member[]>(), n = w.map.n;
  for (const m of w.members) {
    const k = Math.floor(m.y) * n + Math.floor(m.x);
    let c = g.get(k);
    if (!c) g.set(k, (c = []));
    c.push(m);
  }
  return g;
}

/** The Pokémon in the 3 × 3 tiles round (x, y), into a reused list (grid order: rows, then id). */
const nearBuf: Member[] = [];
function near(w: World, g: Map<number, Member[]>, x: number, y: number): Member[] {
  const n = w.map.n, ci = Math.floor(x), cj = Math.floor(y);
  nearBuf.length = 0;
  for (let j = cj - 1; j <= cj + 1; j++)
    for (let i = ci - 1; i <= ci + 1; i++) {
      const c = g.get(j * n + i);
      if (c) for (let k = 0; k < c.length; k++) nearBuf.push(c[k]);
    }
  return nearBuf;
}

/** Sets a Pokémon's goal. A goal it is already standing on (an idle Pokémon within restartTiles) doesn't wake it. */
export function setGoal(m: Member, x: number, y: number) {
  m.gx = x; m.gy = y; m.hasGoal = true;
}

/** The fastest a Pokémon may go now (tiles a second). */
function maxSpeed(w: World, m: Member) {
  const sq = m.squad, g = ground(w, m.x, m.y);
  if (m.mode === 'yield' || m.mode === 'return' || m.fight) return sq.speed * g * E.speedMax;
  return sq.speed * g * m.spd;
}

/** Moves every Pokémon one tick toward its goal (id order). */
export function moveAll(w: World) {
  const g = buildGrid(w);
  w.navBudget = E.navPathsPerTick;
  for (const m of w.members) moveOne(w, g, m);
}

function moveOne(w: World, g: Map<number, Member[]>, m: Member) {
  const swinging = w.swinging(m);
  let dx = 0, dy = 0;
  if (m.hasGoal && !swinging) {
    const d = len(m.gx - m.x, m.gy - m.y);
    // stop with hysteresis: an idle Pokémon wakes only for a goal further than restartTiles
    if (m.mode === 'idle' && d > E.restartTiles) m.mode = 'move';
    if ((m.mode === 'move' || m.mode === 'return') && d <= E.stopTiles) { m.mode = 'idle'; m.vx = 0; m.vy = 0; m.nav = []; }
    if (m.mode === 'move' || m.mode === 'return') {
      const [tx, ty] = navigate(w, m, m.gx, m.gy);
      const ex = tx - m.x, ey = ty - m.y, el = len(ex, ey) || 1;
      const ux = ex / el, uy = ey / el;
      // arrival: no faster than it can stop in (v² = 2·a·d), so it doesn't overshoot and come back
      const sp = Math.min(maxSpeed(w, m), Math.sqrt(2 * E.accelTilesPerSec2 * d));
      dx = ux * sp; dy = uy * sp;
      // avoidance of a body it may not push, to one kept side
      const side = avoid(w, g, m, ux, uy, Math.max(E.avoidMinTiles, sp * E.avoidLookSec));
      if (side) {
        dx += -uy * side.s * sp * side.k * E.avoidGain; dy += ux * side.s * sp * side.k * E.avoidGain;
        const l = len(dx, dy) || 1;
        dx = (dx / l) * sp; dy = (dy / l) * sp;
      }
      // a little separation from squad-mates while walking (never while standing: no shuffling)
      if (m.mode === 'move' && !m.fight) {
        const s = w.dev.memberSpacing * E.separationShare;
        let px = 0, py = 0;
        for (const o of near(w, g, m.x, m.y)) {
          if (o === m || o.squad !== m.squad) continue;
          const ox = m.x - o.x, oy = m.y - o.y, d2 = ox * ox + oy * oy;
          if (d2 >= s * s || d2 < 1e-12) continue;
          const dd = Math.sqrt(d2), k = (s - dd) / s;
          px += (ox / dd) * k; py += (oy / dd) * k;
        }
        dx += px * sp * E.separationGain; dy += py * sp * E.separationGain;
      }
    }
  }
  // velocity toward the wanted one, at most the acceleration a tick
  let ax = dx - m.vx, ay = dy - m.vy;
  const al = len(ax, ay), amax = E.accelTilesPerSec2 * DT;
  if (al > amax) { ax = (ax / al) * amax; ay = (ay / al) * amax; }
  m.vx += ax; m.vy += ay;
  if (swinging || (dx === 0 && dy === 0 && len(m.vx, m.vy) < amax)) { m.vx = 0; m.vy = 0; }
  if (m.vx || m.vy) {
    const moved = tryMove(w, m, m.vx * DT, m.vy * DT);
    // blocked: the velocity is what it really moved (no speed builds up against a wall)
    m.vx = moved.x / DT; m.vy = moved.y / DT;
    if (!m.fight && len(moved.x, moved.y) > 0.002) { m.fx = moved.x; m.fy = moved.y; }
  }
  m.z = w.map.heightAt(m.x, m.y);
}

/** The nearest body ahead it may not push (an enemy, or an ally of a higher push order: holding, fighting), within
 *  `look` tiles along its way; the side to pass on, kept while it is the same body. */
function avoid(w: World, g: Map<number, Member[]>, m: Member, ux: number, uy: number, look: number): { s: number; k: number } | null {
  const need = 2 * hardR(w) + w.dev.memberSpacing * E.avoidMarginShare;
  const pm = prio(m);
  let best: Member | null = null, ba = Infinity, bl = 0;
  for (const o of near(w, g, m.x, m.y)) {
    if (o === m || o.squad === m.squad) continue;
    // allies it outranks step aside; allies of its own rank (other walkers) are only touched, not steered round
    // (jdxdev: avoid only what holds its ground; constant steering round walkers makes them weave)
    if (o.squad.team === m.squad.team && prio(o) <= pm) continue;
    if (m.fight && o.id === m.targetId) continue;
    const rx = o.x - m.x, ry = o.y - m.y;
    const along = rx * ux + ry * uy;
    if (along <= 0 || along > look) continue;
    const lat = ux * ry - uy * rx;
    if (Math.abs(lat) >= need) continue;
    if (along < ba) { ba = along; best = o; bl = lat; }
  }
  if (!best) { m.avoidId = 0; return null; }
  if (m.avoidId !== best.id) {
    // pass on the side away from it; both bodies of a head-on pair choose by the same rule, so they pass
    m.avoidSide = bl > 1e-6 ? -1 : bl < -1e-6 ? 1 : m.id < best.id ? 1 : -1;
    m.avoidId = best.id;
  }
  return { s: m.avoidSide, k: 1 - ba / look };
}

/** After everyone moved: pushes and hard collisions by the push order, synchronised arrival, and walking back. */
export function collideAll(w: World) {
  const hard = 2 * hardR(w), soft = w.dev.memberSpacing * E.yieldSoftShare;
  for (const m of w.members) m.touched = false;
  for (let pass = 0; pass < E.collidePasses; pass++) {
    const g = buildGrid(w);
    for (const a of w.members)
      for (const b of near(w, g, a.x, a.y)) {
        if (b.id <= a.id) continue;
        let ex = b.x - a.x, ey = b.y - a.y;
        const d2 = ex * ex + ey * ey;
        if (d2 >= soft * soft && d2 >= hard * hard) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) { ex = a.id < b.id ? 1 : -1; ey = 0; d = 1e-6; } else { ex /= d; ey /= d; }
        const enemies = a.squad.team !== b.squad.team;
        const pa = enemies ? 3 : prio(a), pb = enemies ? 3 : prio(b);
        // synchronised arrival: a squad-mate near its spot touching one that stands there stops too
        if (pass === 0 && !enemies && a.squad === b.squad && d < w.dev.memberSpacing) {
          syncStop(a, b); syncStop(b, a);
        }
        // a mover steps an idle ally aside before they touch (soft), out of its way
        if (pass === 0 && !enemies && d < soft) {
          if (pa === 2 && pb === 0 && heading(a, ex, ey)) yieldAside(w, b, a, soft - d);
          else if (pb === 2 && pa === 0 && heading(b, -ex, -ey)) yieldAside(w, a, b, soft - d);
        }
        if (d >= hard) continue;
        const o = hard - d;
        if (pa === pb) {
          tryMove(w, a, -ex * o / 2, -ey * o / 2); tryMove(w, b, ex * o / 2, ey * o / 2);
          // only a moving body's touch keeps a yielding one waiting (two standing ones settle, then rest)
          if (pa >= 2) a.touched = b.touched = true;
        } else if (pa < pb) {
          pushed(w, a, b, -ex * o, -ey * o);
        } else {
          pushed(w, b, a, ex * o, ey * o);
        }
      }
  }
  // yielding Pokémon walk back to their spot once nobody has touched them for returnWaitTicks
  for (const m of w.members) {
    if (m.mode !== 'yield') continue;
    if (m.touched) { m.yieldT = 0; continue; }
    if (++m.yieldT >= E.returnWaitTicks) { m.mode = 'return'; setGoal(m, m.retX, m.retY); m.nav = []; }
  }
  for (const m of w.members) m.z = w.map.heightAt(m.x, m.y);
}

/** Is `m` heading toward the direction (ux, uy)? */
const heading = (m: Member, ux: number, uy: number) => m.vx * ux + m.vy * uy > 0;

/** `p` is moved by (dx, dy) out of `by`'s way. An idle or yielding ally of a moving one starts yielding and keeps
 *  the spot to walk back to. */
function pushed(w: World, p: Member, by: Member, dx: number, dy: number) {
  const mover = by.mode === 'move' || by.mode === 'return';
  if (p.squad.team === by.squad.team && mover && (p.mode === 'idle' || p.mode === 'yield')) startYield(p);
  tryMove(w, p, dx, dy);
  if (mover) p.touched = by.touched = true;
}

function startYield(p: Member) {
  if (p.mode !== 'yield') {
    // the spot to come back to: its reserved place if it has one, else where it stood
    if (p.hasSpot) { p.retX = p.spotX; p.retY = p.spotY; } else { p.retX = p.x; p.retY = p.y; }
    p.mode = 'yield';
  }
  p.yieldT = 0;
  p.vx = 0; p.vy = 0;
}

/** An idle ally steps sideways out of a mover's way (perpendicular to the mover's heading, to its own side). */
function yieldAside(w: World, p: Member, mover: Member, overlap: number) {
  const vl = len(mover.vx, mover.vy);
  if (vl < 1e-6) return;
  const hx = mover.vx / vl, hy = mover.vy / vl;
  const rx = p.x - mover.x, ry = p.y - mover.y;
  const side = hx * ry - hy * rx >= 0 ? 1 : -1;
  const step = Math.min(overlap, p.squad.speed * DT * E.yieldSpeedShare);
  startYield(p);
  tryMove(w, p, -hy * side * step, hx * side * step);
  p.touched = mover.touched = true;
}

/** `a`, walking to its spot and within syncStopTiles (less than restartTiles) of it, touches `b` already standing on
 *  its spot: `a` stops there. */
function syncStop(a: Member, b: Member) {
  if (a.mode !== 'move' || a.fight || !a.hasSpot || b.mode !== 'idle' || !b.hasSpot) return;
  if (dist2(a.x, a.y, a.gx, a.gy) > E.syncStopTiles * E.syncStopTiles) return;
  if (a.squad.leaderId === a.id) return;
  // it stops here; its spot (and goal) stay reserved, and as it is within restartTiles of it, it doesn't wake again
  a.mode = 'idle'; a.vx = 0; a.vy = 0; a.nav = [];
}

/** A Pokémon heads straight for its goal, unless the straight line is blocked (a hill, a cliff corner): then it
 *  follows its own short path there (owner, 2026-12-08). Checked every few ticks (staggered by id); a few paths at
 *  most are worked out per tick. */
export function navigate(w: World, m: Member, tx: number, ty: number): [number, number] {
  const map = w.map;
  const far = dist2(m.x, m.y, tx, ty) > 0.36;
  if (!far) m.nav = [];
  let stale = false;
  if (m.nav.length) {
    // the goal moves on (a formation place): the path's end follows it while the end still sees it straight;
    // else the path is planned again at once (the old one is followed until then: no heading into a wall)
    const end = m.nav[m.nav.length - 1];
    if (dist2(end.x, end.y, tx, ty) > 0.0001) {
      const prev = m.nav.length > 1 ? m.nav[m.nav.length - 2] : { x: m.x, y: m.y };
      if (lineWalkable(map, prev.x, prev.y, tx, ty, 0)) m.nav[m.nav.length - 1] = { x: tx, y: ty };
      else stale = true;
    }
  }
  // blocked last tick (it moved much less than it wanted), or its regular check: is the straight line clear?
  const blocked = m.mode !== 'idle' && len(m.x - m.px, m.y - m.py) < m.squad.speed * DT * 0.3;
  if ((stale || (!m.nav.length && (blocked || (w.tick + m.id) % E.navCheckTicks === 0))) && far && !lineWalkable(map, m.x, m.y, tx, ty, 0)) {
    if (w.navBudget > 0) {
      w.navBudget--;
      const [si, sj] = map.tileAt(m.x, m.y);
      let [gi, gj] = map.tileAt(tx, ty);
      // a goal it can't reach (another level): head for its squad's leader instead
      if (!map.walkable(gi, gj) || (map.conn(gi, gj) & map.conn(si, sj)) === 0) [gi, gj] = map.tileAt(m.squad.x, m.squad.y);
      const p = findPath(map, si, sj, gi, gj, treeCost(w));
      m.nav = p && p.length ? p : [];
      for (let k = m.nav.length - 1; k > 0; k--) if (lineWalkable(map, m.x, m.y, m.nav[k].x, m.nav[k].y, 0)) { m.nav.splice(0, k); break; }
      const [ei, ej] = map.tileAt(tx, ty);
      if (m.nav.length && ei === gi && ej === gj) m.nav[m.nav.length - 1] = { x: tx, y: ty };
    }
  }
  while (m.nav.length > 1 && dist2(m.x, m.y, m.nav[0].x, m.nav[0].y) < reachedSq(w, m.nav[0].x, m.nav[0].y, 0.2)) m.nav.shift();
  if (m.nav.length === 1 && dist2(m.x, m.y, m.nav[0].x, m.nav[0].y) < 0.0004) m.nav = [];
  return m.nav.length ? [m.nav[0].x, m.nav[0].y] : [tx, ty];
}

/** How near a path point counts as passed (squared): a tile centre on a tree tile is its trunk, so there it is the
 *  trunk's edge and a little more. */
export function reachedSq(w: World, x: number, y: number, r: number) {
  const [i, j] = w.map.tileAt(x, y);
  const t = w.map.isTree(i, j) ? Math.max(r, w.dev.trunkSize + 0.15) : r;
  return t * t;
}

/** A step (dx, dy) ending at (x, y), changed so it ends outside every tree trunk near there (a circle of the Dev
 *  Mode trunk size round the tree tile's centre): pushed out to the trunk's edge, so the Pokémon slides round it. */
function offTrunks(w: World, x: number, y: number, dx: number, dy: number): [number, number] {
  const r = w.dev.trunkSize;
  if (r <= 0) return [dx, dy];
  const ci = Math.floor(x), cj = Math.floor(y);
  for (let j = cj - 1; j <= cj + 1; j++)
    for (let i = ci - 1; i <= ci + 1; i++) {
      if (!w.map.isTree(i, j)) continue;
      const ex = x - (i + 0.5), ey = y - (j + 0.5), d2 = ex * ex + ey * ey;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2);
      let ux: number, uy: number;
      if (d > 1e-6) { ux = ex / d; uy = ey / d; } else { const l = len(dx, dy); if (l > 1e-9) { ux = -dx / l; uy = -dy / l; } else { ux = 0; uy = 1; } }
      const nx = i + 0.5 + ux * r, ny = j + 0.5 + uy * r;
      dx += nx - x; dy += ny - y; x = nx; y = ny;
    }
  return [dx, dy];
}

/** Moves a Pokémon, sliding along walls and cliffs and round tree trunks. Returns the movement actually made. */
export function tryMove(w: World, m: Member, dx: number, dy: number): { x: number; y: number } {
  const map = w.map;
  const ok = (x: number, y: number) => {
    // tiles as the rules see them (a raised tile's cut-off corner is low ground). Checked from the tile it started
    // the tick on, so several small moves in one tick (walking, then pushes) never add up to a step past a cliff
    // corner that one move couldn't make
    const [ai, aj] = map.tileAt(m.px, m.py);
    const [bi, bj] = map.tileAt(x, y);
    if (ai === bi && aj === bj) return true;
    if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
    return map.canStep(ai, aj, bi, bj);
  };
  [dx, dy] = offTrunks(w, m.x + dx, m.y + dy, dx, dy);
  if (ok(m.x + dx, m.y + dy)) { m.x += dx; m.y += dy; return { x: dx, y: dy }; }
  if (ok(m.x + dx, m.y)) { m.x += dx; return { x: dx, y: 0 }; }
  if (ok(m.x, m.y + dy)) { m.y += dy; return { x: 0, y: dy }; }
  return { x: 0, y: 0 };
}
