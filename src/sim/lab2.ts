// LAB2 movement model, "Flow" (owner, 2026-12-16: the StarCraft II model still felt stiff, spaced out and stuck; build
// a swarm that moves and fights as a team). Built from the research in REPORT.md (LAB2):
// - Hit box in two parts. A small hard core (a share of the sprite's body) never overlaps another core; the rest of the
//   body is soft space, kept by a separation steer that gives way under pressure (howtorts after Planetary
//   Annihilation: hard bodies "jam against each other and hold up everyone behind them"; jdxdev: "a small hard
//   physics radius"; StarCraft II's separate unit Radius and Separation Radius, and its Overlap Index).
// - Pushing, not stopping (Blizzard GDC 2011; 0 A.D.'s unit pushing): walkers push idle or blocked allies aside and
//   press on through a crowd; units on Hold or attacking are never pushed by allies; a fighting unit is never shoved
//   by an enemy only walking (owner, 2026-12-14). Crowd pressure (0 A.D.) slows a unit that is pushed a lot.
// - Shared pathing: each order gets one flow field (Supreme Commander 2's flow fields, Emerson in Game AI Pro) over a
//   half-tile grid, from all of the order's destination points; a Pokémon that can see its own point walks straight
//   to it, else downhill on the field, so streams merge through gaps and fan out at the end.
// - Group feel: alignment with the allies of the same order (Reynolds), no step cuts between allies going the same way
//   (jdxdev's friendly passing), no cohesion pull (it slows the front: howtorts), a soft separation (Detour's
//   (1 − (d/R)²)), and avoidance only of units holding ground, which never waits: it slides and pushes.
// - Arrival: slowing within two bodies of its point (Detour), and a group stop: a walker touching an arrived ally of
//   its order near its own point stops too, within a radius that grows as more arrive (Picarter; jdxdev).
// - Fights: a team attack field (Emerson: "multiple goal flow fields are perfect for zombies chasing heroes", with
//   Pentheny's congestion costs): melee units not yet in reach walk downhill to the nearest free place beside an enemy
//   that still has room, round the fighting line or round a pile, instead of standing behind their allies.
// Everything here is lockstep-safe: integer field costs, fmath only, fixed iteration orders.
import { DATA } from '../data';
import { atan2, cos, dist2, len, PI, sin, SQRT2, TAU } from './fmath';
import type { GameMap } from './map';
import { Heap, lineWalkable } from './path';
import { avoid, type Obstacle } from './steer';
import { spriteRadius, type Motion } from './collide';
import type { Member, Squad, World } from './world';

const E = DATA.engine;
const L = E.lab2;
/** Pathfinding version 3's numbers (owner, 2026-12-22). */
const L3 = E.lab3;
/** Is the squad on a move order (Move or Move only)? Version 3's sort and Keep shape are for those. */
const moveOrder = (sq: Squad) => sq.order?.type === 'move' || sq.order?.type === 'moveOnly';
/** Collision tier by body size (version 3, ZeroSpace's tiers): 0 small, 1 middle, 2 big. */
const tierOf = (species: string) => { const r = spriteRadius(species); let t = 0; for (const c of L3.tierCuts) if (r >= c) t++; return t; };
const DT = 1 / E.tickRate;
/** Attack field keys: a team's by its number, an ordered target's by this plus its squad id. */
const ORDERED = 1 << 20;
/** Field cells per tile (half-tile cells). */
const H = 2;
const STRAIGHT = 10, DIAG = 14;
const NB = [[1, 0, STRAIGHT], [-1, 0, STRAIGHT], [0, 1, STRAIGHT], [0, -1, STRAIGHT], [1, 1, DIAG], [1, -1, DIAG], [-1, 1, DIAG], [-1, -1, DIAG]] as const;

/** The hard core's radius (tiles): the share of the sprite's body that never overlaps another core (owner's pick,
 *  2026-12-16: 80 %). */
export const coreOf = (species: string) => spriteRadius(species) * L.core;

/** What the movement model needs from the world (its private parts, as in collide.ts's CollideHost). */
export interface Lab2Host {
  readonly world: World;
  readonly grid: Map<number, Member[]>;
  readonly motion: Map<number, Motion>;
  memberTarget(m: Member, sq: Squad): Member | undefined;
  inRange(m: Member, e: Member): boolean;
  startAttack(m: Member, e: Member): void;
  release(m: Member): void;
  swingTicks(m: Member): number;
  tryMove(m: Member, dx: number, dy: number): { x: number; y: number };
  ground(x: number, y: number): number;
}

// ---------------------------------------------------------------------------------------------------------------
// Flow fields

/** Per map: each cell's extra cost for being near a wall (so streams don't hug corners), worked out once. */
const clearCache = new WeakMap<GameMap, Uint8Array>();
function clearance(map: GameMap): Uint8Array {
  let c = clearCache.get(map);
  if (c) return c;
  const N = map.n * H;
  const dist = new Int16Array(N * N).fill(99);
  const q: number[] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const ti = Math.floor(i / H), tj = Math.floor(j / H);
      if (!map.walkable(ti, tj) || i === 0 || j === 0 || i === N - 1 || j === N - 1) { dist[j * N + i] = 0; q.push(j * N + i); }
    }
  for (let k = 0; k < q.length; k++) {
    const c0 = q[k], i = c0 % N, j = (c0 - i) / N, d = dist[c0];
    if (d >= 2) continue;
    for (const [di, dj] of NB) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const nk = nj * N + ni;
      if (dist[nk] > d + 1) { dist[nk] = d + 1; q.push(nk); }
    }
  }
  c = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) c[k] = dist[k] === 1 ? L.wallCost1 : dist[k] === 2 ? L.wallCost2 : 0;
  clearCache.set(map, c);
  return c;
}

/** Can a Pokémon step from cell a to the neighbouring cell b (the map's walking rules, no corner cutting)? */
function cellStep(map: GameMap, ai: number, aj: number, bi: number, bj: number): boolean {
  const ta = Math.floor(ai / H), tb = Math.floor(aj / H), tc = Math.floor(bi / H), td = Math.floor(bj / H);
  if (!map.inside(tc, td) || !map.walkable(tc, td)) return false;
  if (ta !== tc || tb !== td) {
    if (!map.canStep(ta, tb, tc, td)) return false;
  }
  if (ai !== bi && aj !== bj) {
    // a diagonal step needs both side cells open too
    if (!cellOpen(map, bi, aj) || !cellOpen(map, ai, bj)) return false;
  }
  return true;
}
const cellOpen = (map: GameMap, i: number, j: number) => {
  const ti = Math.floor(i / H), tj = Math.floor(j / H);
  return map.inside(ti, tj) && map.walkable(ti, tj);
};

/** A field of walking costs (tenths of a half-tile cell) to the nearest of its sources; -1: unreachable. */
export class FlowField {
  readonly N: number;
  readonly cost: Int32Array;
  /** With sources that carry an id (the attack field: the enemy each free place is beside), the id of the source
   *  each cell leads to. */
  readonly owner: Int32Array | null;
  constructor(readonly map: GameMap, sources: readonly (readonly [number, number, number?])[], treeCost: number, extra?: Int32Array, walls?: Uint8Array, maxCost = Infinity) {
    const N = (this.N = map.n * H);
    const cost = (this.cost = new Int32Array(N * N).fill(-1));
    const owner = (this.owner = sources.some((p) => p[2] !== undefined) ? new Int32Array(N * N) : null);
    const clear = clearance(map);
    const heap = new Heap();
    for (const [x, y, id] of sources) {
      const i = Math.floor(x * H), j = Math.floor(y * H);
      if (i < 0 || j < 0 || i >= N || j >= N || !cellOpen(map, i, j)) continue;
      const k = j * N + i;
      if (cost[k] === 0) continue;
      cost[k] = 0;
      if (owner) owner[k] = id ?? 0;
      heap.push(k, 0);
    }
    while (heap.size) {
      const k = heap.pop();
      const i = k % N, j = (k - i) / N, c = cost[k];
      if (c > maxCost) break;
      for (const [di, dj, step] of NB) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nk = nj * N + ni;
        if (walls && walls[nk]) continue;
        let s = step + clear[nk] + (extra ? extra[nk] : 0);
        const ti = Math.floor(ni / H), tj = Math.floor(nj / H);
        if (map.isTree(ti, tj)) s = Math.round(s * treeCost);
        const nc = c + s;
        if (cost[nk] >= 0 && cost[nk] <= nc) continue;
        if (!cellStep(map, i, j, ni, nj)) continue;
        cost[nk] = nc;
        if (owner) owner[nk] = owner[k];
        heap.push(nk, nc);
      }
    }
  }

  /** The cost where (x, y) is (-1: unreachable or off the field). */
  at(x: number, y: number): number {
    const i = Math.floor(x * H), j = Math.floor(y * H), N = this.N;
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : this.cost[j * N + i];
  }

  /** The cheapest cell at or next to (x, y) (a Pokémon may stand on a cell marked as a wall: itself): its cost and
   *  index, or [-1, -1]. */
  near(x: number, y: number): [number, number] {
    const N = this.N, i = Math.floor(x * H), j = Math.floor(y * H);
    let best = -1, bk = -1;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const c = this.cost[nj * N + ni];
        if (c >= 0 && (best < 0 || c < best)) { best = c; bk = nj * N + ni; }
      }
    return [best, bk];
  }

  /** The source id the cell at (x, y) leads to (0: none). */
  ownerAt(x: number, y: number): number {
    const i = Math.floor(x * H), j = Math.floor(y * H), N = this.N;
    return !this.owner || i < 0 || j < 0 || i >= N || j >= N || this.cost[j * N + i] < 0 ? 0 : this.owner[j * N + i];
  }

  /** Version 2: a smooth downhill direction at (x, y): each nearby cell's pull toward its cheaper neighbours
   *  (weighted by how much cheaper), blended between the four cells round the point; null at a source or nowhere.
   *  (Version 1's `dir` aims at one neighbouring cell's centre, so its heading jumps as a Pokémon crosses cells.) */
  smoothDir(x: number, y: number): [number, number] | null {
    const N = this.N, fx = x * H - 0.5, fy = y * H - 0.5, i0 = Math.floor(fx), j0 = Math.floor(fy), tx = fx - i0, ty = fy - j0;
    let gx = 0, gy = 0;
    for (let dj = 0; dj <= 1; dj++)
      for (let di = 0; di <= 1; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const here = this.cost[j * N + i];
        if (here <= 0) continue;
        const wgt = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty);
        if (wgt <= 0) continue;
        let cx = 0, cy = 0;
        for (const [ni, nj, step] of NB) {
          const ai = i + ni, aj = j + nj;
          if (ai < 0 || aj < 0 || ai >= N || aj >= N) continue;
          const c = this.cost[aj * N + ai];
          if (c < 0 || c >= here || !cellStep(this.map, i, j, ai, aj)) continue;
          const k = (here - c) / step, l = step === STRAIGHT ? 1 : SQRT2;
          cx += (ni / l) * k; cy += (nj / l) * k;
        }
        const cl = len(cx, cy);
        if (cl > 1e-9) { gx += (cx / cl) * wgt; gy += (cy / cl) * wgt; }
      }
    const l = len(gx, gy);
    if (l < 1e-6) return this.dir(x, y);
    return [gx / l, gy / l];
  }

  /** Downhill from (x, y): the direction to the cheapest neighbouring cell's centre, or null at a source / nowhere. */
  dir(x: number, y: number): [number, number] | null {
    const N = this.N, i = Math.floor(x * H), j = Math.floor(y * H);
    if (i < 0 || j < 0 || i >= N || j >= N) return null;
    const here = this.cost[j * N + i];
    if (here === 0) return null;
    let best = here < 0 ? Infinity : here, bi = -1, bj = -1;
    for (const [di, dj] of NB) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const c = this.cost[nj * N + ni];
      if (c < 0 || c >= best) continue;
      if (!cellStep(this.map, i, j, ni, nj)) continue;
      best = c; bi = ni; bj = nj;
    }
    if (bi < 0) return null;
    const dx = (bi + 0.5) / H - x, dy = (bj + 0.5) / H - y, l = len(dx, dy);
    return l > 1e-6 ? [dx / l, dy / l] : null;
  }
}

/** One order's walking: its field, and the slowest pace of its squads (LAB2 row "group pace"). */
interface FlowOrder { id: number; field: FlowField; pace: number; squads: number[]; arrived: number;
  /** Its destination points, and the tick its field was last worked out (version 3 rebuilds it with crowd costs). */
  pts: [number, number][]; built: number }

// ---------------------------------------------------------------------------------------------------------------
// The model

export class Lab2 {
  /** Orders by id (made by `order`), dropped when none of their squads walks them any more. */
  private orders = new Map<number, FlowOrder>();
  /** Last tick each Pokémon checked that it can walk straight to its own point, and the answer. */
  private sight = new Map<number, [number, boolean]>();

  constructor(private h: Lab2Host) {}

  private get w() { return this.h.world; }

  /** A new order for these squads (their members' destinations already set): one flow field to all of them. */
  order(squads: Squad[]) {
    const pts: [number, number][] = [];
    let pace = Infinity;
    for (const sq of squads) {
      if (!sq.members.length) continue;
      pace = Math.min(pace, sq.speed);
      for (const m of sq.members) pts.push([m.gx, m.gy]);
    }
    if (!pts.length) return;
    const w = this.w;
    const id = w.nextId++;
    const field = new FlowField(w.map, pts, 1 / w.dev.treeSpeed);
    this.orders.set(id, { id, field, pace, squads: squads.map((q) => q.id), arrived: 0, pts, built: w.tick });
    for (const sq of squads) { sq.flow = id; this.lastOrder.set(sq.id, id); }
    // drop orders no squad follows any more (old ones first)
    if (this.orders.size > L.maxOrders)
      for (const [oid, o] of this.orders) {
        if (this.orders.size <= L.maxOrders) break;
        if (!o.squads.some((sid) => w.squadById.get(sid)?.flow === oid)) this.orders.delete(oid);
      }
  }

  /** Squad bookkeeping each tick: its centre follows its members (so the recall and sight rules see where they are),
   *  and its walk is done once all its members have stopped. */
  squadStep(sq: Squad) {
    const ms = sq.members;
    if (!ms.length) return;
    let x = 0, y = 0;
    for (const m of ms) { x += m.x; y += m.y; }
    x /= ms.length; y /= ms.length;
    const map = this.w.map, [ni, nj] = map.tileAt(x, y), [oi, oj] = map.tileAt(sq.x, sq.y);
    if (map.walkable(ni, nj) && (map.conn(ni, nj) & map.conn(oi, oj)) !== 0) { sq.x = x; sq.y = y; }
    if (sq.path.length && ms.every((m) => m.stopped || !m.goal)) { sq.path = []; sq.flow = 0; }
    if (this.shapeOn()) this.stepShape(sq);
  }

  // ---- version 3, walk style Keep shape (Kinetik 2026's virtual anchor; jdxdev's offsets round a centre) ----

  /** Each order's invisible anchor (one for the whole group ordered together, as Kinetik's virtual anchor): where it
   *  is, its heading and velocity, each member's place round it (along the heading, and to its side), the last tick it
   *  moved, and whether the walk has reached its end (members then go to their own points). */
  private shapes = new Map<number, { x: number; y: number; hx: number; hy: number; vx: number; vy: number; slot: Map<number, [number, number]>; gx: number; gy: number; tick: number; done: boolean }>();

  private shapeOn() { const d = this.w.dev; return d.bodies === 'lab2' && d.lab2Version >= 3 && d.v3Walk === 'shape'; }

  /** Moves an order's anchor one tick (once a tick, from the first of its squads): along the order's field at its
   *  slowest squad's pace, slowing while many of its members fall behind, turning only so fast (Kinetik's Steer state),
   *  done near the end of the walk. */
  private stepShape(sq: Squad) {
    const w = this.w, order = sq.flow ? this.orders.get(sq.flow) : undefined;
    if (!order) return;
    let sh = this.shapes.get(order.id);
    if (sh && sh.tick === w.tick) return;
    const ms: Member[] = [];
    for (const sid of order.squads) { const q = w.squadById.get(sid); if (q && q.flow === order.id && !q.engaged && moveOrder(q)) ms.push(...q.members); }
    const walking = ms.filter((m) => m.goal && !m.stopped);
    if (!walking.length) { this.shapes.delete(order.id); return; }
    if (!sh) {
      // set off from the group's middle, facing its destination; each member's place is where its own point is in the
      // block it will stand in (its points were sorted from where they stand: their order matches)
      let gx = 0, gy = 0, cx = 0, cy = 0;
      for (const m of ms) { gx += m.gx; gy += m.gy; cx += m.x; cy += m.y; }
      gx /= ms.length; gy /= ms.length; cx /= ms.length; cy /= ms.length;
      let hx = gx - cx, hy = gy - cy;
      const hl = len(hx, hy);
      if (hl < 1e-6) { hx = 0; hy = 1; } else { hx /= hl; hy /= hl; }
      const slot = new Map<number, [number, number]>();
      for (const m of ms) { const ox = m.gx - gx, oy = m.gy - gy; slot.set(m.id, [ox * hx + oy * hy, -ox * hy + oy * hx]); }
      sh = { x: cx, y: cy, hx, hy, vx: 0, vy: 0, slot, gx, gy, tick: w.tick, done: false };
      this.shapes.set(order.id, sh);
    }
    sh.tick = w.tick;
    if (sh.done) return;
    if (len(sh.gx - sh.x, sh.gy - sh.y) <= L3.shapeEnd) { sh.done = true; sh.vx = 0; sh.vy = 0; return; }
    // the way: straight at the destination's middle when it can walk there, else downhill on the order's field
    let dir: [number, number] | null = null;
    if (!lineWalkable(w.map, sh.x, sh.y, sh.gx, sh.gy, 0.3)) dir = order.field.smoothDir(sh.x, sh.y);
    if (!dir) { const dl = len(sh.gx - sh.x, sh.gy - sh.y); dir = [(sh.gx - sh.x) / dl, (sh.gy - sh.y) / dl]; }
    // the block turns only so fast
    const most = L3.shapeTurn * DT, cur = atan2(sh.hy, sh.hx), want = atan2(dir[1], dir[0]);
    let turn = want - cur;
    while (turn > PI) turn -= TAU;
    while (turn < -PI) turn += TAU;
    const a = cur + Math.max(-most, Math.min(most, turn));
    sh.hx = cos(a); sh.hy = sin(a);
    // slowing while more than a share of the group is far behind its place
    let behind = 0;
    for (const m of walking) { const t = this.slotAt(sh, m); if (t && len(t[0] - m.x, t[1] - m.y) > L3.shapeLag) behind++; }
    let speed = order.pace * this.h.ground(sh.x, sh.y);
    if (behind > L3.shapeBehind * walking.length) speed *= L3.shapeWait;
    // (it walks the way it wants to go; its heading, which turns the block, follows behind)
    const nx = sh.x + dir[0] * speed * DT, ny = sh.y + dir[1] * speed * DT, [ti, tj] = w.map.tileAt(nx, ny);
    if (w.map.walkable(ti, tj)) { sh.vx = (nx - sh.x) / DT; sh.vy = (ny - sh.y) / DT; sh.x = nx; sh.y = ny; } else { sh.vx = 0; sh.vy = 0; }
  }

  /** Can it walk straight to its place round the anchor? Checked every few ticks (staggered), kept in between. */
  private slotSight = new Map<number, [number, boolean]>();
  private seesSlot(m: Member, t: [number, number], r: number): boolean {
    const w = this.w, got = this.slotSight.get(m.id);
    if (got && w.tick - got[0] < L.sightTicks && (w.tick + m.id) % L.sightTicks !== 0) return got[1];
    const ok = lineWalkable(w.map, m.x, m.y, t[0], t[1], r * L.core);
    this.slotSight.set(m.id, [w.tick, ok]);
    return ok;
  }

  /** A member's place round its order's anchor now. */
  private slotAt(sh: { x: number; y: number; hx: number; hy: number; slot: Map<number, [number, number]> }, m: Member): [number, number] | null {
    const s = sh.slot.get(m.id);
    if (!s) return null;
    return [sh.x + s[0] * sh.hx - s[1] * sh.hy, sh.y + s[0] * sh.hy + s[1] * sh.hx];
  }

  /** Were the two squads last ordered together (one move order)? Kept after they arrive. */
  private sameOrder(a: Squad, b: Squad): boolean {
    if (a === b) return true;
    const oa = this.lastOrder.get(a.id);
    return oa !== undefined && oa === this.lastOrder.get(b.id);
  }
  /** Each squad's last move order (version 3's tiers). */
  private lastOrder = new Map<number, number>();

  // ---- one Pokémon's own move ----

  stepMember(m: Member) {
    const h = this.h, w = this.w, sq = m.squad;
    if (m.cooldown > 0) m.cooldown--;
    const targetSquad = w.squadById.get(sq.engaged);
    if (m.farTicks > 0) m.targetId = 0;
    if (m.hitTick === w.tick) h.release(m);
    const r = spriteRadius(sq.species);
    const hold = sq.order?.type === 'hold';
    const swinging = m.atkStart >= 0 && w.tick < m.atkStart + h.swingTicks(m);
    let attacking = false, chase: Member | null = null, wantX = 0, wantY = 0, want = false, walk = false, targetId = 0;
    let order: FlowOrder | undefined;
    /** Keep shape: the share of its speed it needs to keep its place (1 when not keeping shape). */
    let shapeShare = 1;

    if (targetSquad && m.farTicks === 0) {
      let e = h.memberTarget(m, targetSquad);
      // a melee Pokémon not yet in reach follows its team's attack field to the nearest free place beside an enemy it
      // can walk to, and that enemy is its target ("closest by walk")
      let way: [number, number] | null = null;
      if (e && !h.inRange(m, e) && !hold) {
        const go = this.attackWay(m, e, targetSquad);
        if (go) { e = go.e; way = go.dir; }
      }
      if (!way) m.round = 0;
      if (e) {
        targetId = e.id;
        if (e.id !== m.targetId) { m.avx = 0; m.avy = 0; }
        if (h.inRange(m, e)) {
          attacking = true;
          m.round = 0; m.avx = 0; m.avy = 0;
          m.fx = e.x - m.x; m.fy = e.y - m.y;
          if (m.cooldown <= 0 && m.hitTick < w.tick) h.startAttack(m, e);
        } else if (!hold) {
          chase = e;
          if (way) { wantX = way[0]; wantY = way[1]; }
          else { const dx = e.x - m.x, dy = e.y - m.y, dd = len(dx, dy) || 1e-6; wantX = dx / dd; wantY = dy / dd; }
          want = true;
        }
      }
    } else if (m.goal && !m.stopped) {
      walk = true;
      order = sq.flow ? this.orders.get(sq.flow) : undefined;
      if (order && w.v3('v3Patience')) this.crowdField(order);
      const gx = m.gx - m.x, gy = m.gy - m.y, gl = len(gx, gy);
      if (gl <= L.arriveTiles) { m.stopped = true; if (order) order.arrived++; }
      else {
        // straight to its own point when it can walk there, else downhill on its order's field
        // (version 3, nobody gives up: one stuck a while follows the field, which leads round where the crowd is stuck,
        // instead of pressing on along its straight line)
        let dir: [number, number] | null = null;
        // (version 3, Keep shape: to its place round its group's anchor, keeping up with the anchor; through a gap or
        // round a corner where that place is behind a wall, on the field, closing up again after: Kinetik's Tunnel)
        // (move orders only: an attack-move walks as Swarm, as the fight takes over; kept shape there made the swarm
        // wrap round big enemies less: Surround 98 % → 77 %)
        const sh = this.shapeOn() && order && moveOrder(sq) ? this.shapes.get(order.id) : undefined;
        if (sh && !sh.done) {
          const t = this.slotAt(sh, m);
          if (t) {
            const [ti, tj] = w.map.tileAt(t[0], t[1]);
            if (w.map.walkable(ti, tj) && this.seesSlot(m, t, r)) {
              const vx = sh.vx + (t[0] - m.x) * L3.shapeGain, vy = sh.vy + (t[1] - m.y) * L3.shapeGain, vl = len(vx, vy);
              if (vl > 1e-6) { dir = [vx / vl, vy / vl]; shapeShare = Math.min(1, vl / sq.speed); }
              else shapeShare = 0;
            }
          }
        }
        const impatient = w.v3('v3Patience') && this.stuckTicks(m) > L3.patienceTicks;
        if (!dir && (impatient || !this.seesGoal(m, r)) && order) dir = w.dev.lab2Version >= 2 ? order.field.smoothDir(m.x, m.y) : order.field.dir(m.x, m.y);
        if (!dir) dir = [gx / gl, gy / gl];
        wantX = dir[0]; wantY = dir[1]; want = shapeShare > 0;
      }
    }

    const stand = swinging || attacking || (hold && !chase) || !want;
    let vx = 0, vy = 0;
    if (!stand) {
      let speed = sq.speed * h.ground(m.x, m.y);
      if (chase) speed *= E.catchUpFactor;
      // crowd pressure (0 A.D.): pushed a lot lately, it walks a little slower
      speed *= 1 - Math.min(L.pressureSlowMax, m.pressure * L.pressureSlow);
      // version 2: a walker that is being pushed and has stopped getting closer to its point (the crowd ahead has
      // stalled) slows right down instead of shoving on; one still getting there, as through a gap, or walking freely,
      // keeps its speed
      if (walk && w.dev.lab2Version >= 2) { const pr = this.progress(m); if (m.pressure > L.stallPressure) speed *= pr; }
      // arrival: slowing within two bodies of its own point (Detour)
      if (walk) { const gl = len(m.gx - m.x, m.gy - m.y); speed *= Math.max(L.arriveMinSpeed, Math.min(1, gl / (2 * r))); }
      if (walk) speed *= shapeShare;
      // version 3, between squads: a lane past the walkers of other orders coming its way
      if (walk && order && w.v3('v3Squads')) [wantX, wantY] = this.lane(m, wantX, wantY, speed, order.id);
      [vx, vy] = this.steer(m, r, wantX, wantY, speed, walk ? (order?.id ?? 0) : 0, targetId);
    }
    // acceleration: quick, but a step never snaps (Detour's limited velocity change)
    const most = L.accel * sq.speed * DT;
    let ax = vx - m.vx, ay = vy - m.vy;
    const al = len(ax, ay);
    if (al > most) { ax *= most / al; ay *= most / al; }
    vx = stand ? 0 : m.vx + ax; vy = stand ? 0 : m.vy + ay;
    const moved = h.tryMove(m, vx * DT, vy * DT);
    m.vx = moved.x / DT; m.vy = moved.y / DT;
    m.atk = attacking || swinging;
    if (!attacking && !swinging && len(moved.x, moved.y) > L.faceStep * sq.speed * DT) { m.fx = moved.x; m.fy = moved.y; }
    m.z = w.map.heightAt(m.x, m.y);
    m.waitT = !stand && len(moved.x, moved.y) < 0.1 * sq.speed * DT ? m.waitT + 1 : 0;
    m.targetId = targetId || (attacking ? m.targetId : 0);
    h.motion.set(m.id, { walking: !stand, busy: attacking || swinging, hold, fight: attacking || swinging || !!chase, mx: moved.x, my: moved.y });
  }

  // ---- version 3, between squads: where walkers will be (Silver 2005's reservation table, lightened) ----

  /** Half-tile cell → the walkers expected there in the next second: [order, ticks ahead, heading x, heading y, team]
   *  each. */
  private intent = new Map<number, number[]>();
  private intentTick = -1;
  /** Each walker's lane (which candidate heading) and since when, so it keeps a lane instead of flicking. */
  private lanes = new Map<number, [number, number]>();

  /** Every few ticks: every walker marks the cells it will cross in the next `windowTicks`, going on as it goes now. */
  private markIntent() {
    const w = this.w;
    if (this.intentTick >= 0 && w.tick - this.intentTick < L3.reserveEvery) return;
    this.intentTick = w.tick;
    this.intent.clear();
    const N = w.map.n * H;
    for (const o of w.members) {
      const sq = o.squad;
      if (!o.goal || o.stopped || !sq.flow || sq.engaged) continue;
      const v = len(o.vx, o.vy);
      if (v < 0.1 * sq.speed) continue;
      const hx = o.vx / v, hy = o.vy / v;
      let last = -1;
      for (let t = 0; t <= L3.windowTicks; t += L3.sampleTicks) {
        const x = o.x + o.vx * t * DT, y = o.y + o.vy * t * DT, i = Math.floor(x * H), j = Math.floor(y * H);
        if (i < 0 || j < 0 || i >= N || j >= N) break;
        const k = j * N + i;
        if (k === last) continue;
        last = k;
        let e = this.intent.get(k);
        if (!e) this.intent.set(k, (e = []));
        e.push(sq.flow, t, hx, hy, sq.team);
      }
    }
  }

  /**
   * The heading a walker takes past other orders' walkers coming its way: of a few headings near the one it wants
   * (straight first, then turning right, then left: everyone prefers the same side, so two coming head-on pass), the one
   * whose next second crosses the fewest cells others will be in at about the same time, coming against it (Continuum
   * Crowds: walking into an opposing flow costs more), less a cost for turning. Walkers crossing its way side-on, or
   * going its way, don't count (tried: swerving for them, or easing off to let the order with the turn go first as in
   * Silver's priorities, only made crossing groups slower).
   */
  private lane(m: Member, hx: number, hy: number, speed: number, flow: number): [number, number] {
    this.markIntent();
    if (!this.intent.size) return [hx, hy];
    const w = this.w, N = w.map.n * H;
    const angles = [0, L3.laneTurn[0], -L3.laneTurn[0], L3.laneTurn[1], -L3.laneTurn[1]];
    const kept = this.lanes.get(m.id);
    let best = -1, bestScore = Infinity;
    for (let c = 0; c < angles.length; c++) {
      const a = angles[c], ca = cos(a), sa = sin(a);
      const dx = hx * ca - hy * sa, dy = hx * sa + hy * ca;
      let score = L3.turnCost * Math.abs(a), last = -1;
      for (let t = L3.sampleTicks; t <= L3.windowTicks; t += L3.sampleTicks) {
        const x = m.x + dx * speed * t * DT, y = m.y + dy * speed * t * DT, i = Math.floor(x * H), j = Math.floor(y * H);
        if (i < 0 || j < 0 || i >= N || j >= N) break;
        const k = j * N + i;
        if (k === last) continue;
        last = k;
        const e = this.intent.get(k);
        if (!e) continue;
        for (let q = 0; q < e.length; q += 5) {
          // (allies only: enemies coming its way are to be met, not passed)
          if (e[q] === flow || e[q + 4] !== m.squad.team || Math.abs(e[q + 1] - t) > L3.sampleTicks) continue;
          const dot = dx * e[q + 2] + dy * e[q + 3];
          score += (dot < -L3.againstDot ? L3.counterWeight : dot > L3.againstDot ? 0 : L3.sideWeight) * (L3.sampleTicks / t);
        }
      }
      // (a lane kept a little while: its score counts a little less)
      if (kept && kept[0] === c && w.tick - kept[1] < L3.keepTicks) score *= 0.8;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (!kept || kept[0] !== best) this.lanes.set(m.id, [best, w.tick]);
    const a = angles[best], ca = cos(a), sa = sin(a);
    return [hx * ca - hy * sa, hx * sa + hy * ca];
  }

  // ---- version 3, nobody gives up: crowd costs on the way ----

  /** Every `crowdTicks`: the order's field again, with an extra cost where Pokémon stand stuck (Pentheny's congestion
   *  map, Continuum Crowds' discomfort), so walkers behind them spread to other gaps instead of queuing. */
  private crowdField(order: FlowOrder) {
    const w = this.w;
    if (w.tick - order.built < L3.crowdTicks) return;
    order.built = w.tick;
    const N = w.map.n * H, extra = new Int32Array(N * N);
    let any = false;
    for (const o of w.members) {
      if (o.squad.team !== w.squadById.get(order.squads[0])?.team) continue;
      if (this.stuckTicks(o) <= L3.stallTicks || o.stopped || !o.goal) continue;
      any = true;
      const rad = spriteRadius(o.squad.species);
      const i0 = Math.max(0, Math.floor((o.x - rad) * H)), i1 = Math.min(N - 1, Math.floor((o.x + rad) * H));
      const j0 = Math.max(0, Math.floor((o.y - rad) * H)), j1 = Math.min(N - 1, Math.floor((o.y + rad) * H));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) extra[j * N + i] += L3.crowdCost;
    }
    order.field = new FlowField(w.map, order.pts, 1 / w.dev.treeSpeed, any ? extra : undefined);
  }

  /** How a walker is getting on (version 2): a running average of how much nearer its destination it gets each tick,
   *  as a share of its step. Returned: the speed share it walks at (1 while it gets on; down to stallSpeed when it
   *  doesn't). */
  private prog = new Map<number, [number, number, number, boolean]>();
  /** Version 3: each walker's order, nearest it has got on this walk, since when, and by which measure. */
  private best = new Map<number, [number, number, number, boolean]>();
  /** Version 3: ticks since a walker last got nearer its destination (0 when it hasn't started measuring). */
  private stuckTicks(m: Member): number { const b = this.best.get(m.id); return b && b[0] === m.squad.flow ? this.w.tick - b[2] : 0; }
  private progress(m: Member): number {
    // (the walking distance left: its order's field where there is one, so a walk sideways to a gap still counts)
    const w = this.w, step = m.squad.speed * DT, f = m.squad.flow ? this.orders.get(m.squad.flow)?.field : undefined;
    // (the field measures to the nearest of the order's points, so near the end, its own point; a switch between the
    // two measures starts the average afresh)
    const c = f ? f.at(m.x, m.y) / (STRAIGHT * H) : -1, byField = c > L.progressFieldTiles, d = byField ? c : len(m.gx - m.x, m.gy - m.y);
    const got = this.prog.get(m.id);
    // (version 3: how long since it last got a quarter tile nearer than ever before on this walk: circling a crowd
    // for a way in counts as stuck too)
    const best = this.best.get(m.id);
    if (!best || best[0] !== m.squad.flow || best[3] !== byField || d < best[1] - L3.bestStep) this.best.set(m.id, [m.squad.flow, d, w.tick, byField]);
    if (!got || w.tick - got[2] > 1 || got[3] !== byField) { this.prog.set(m.id, [d, 1, w.tick, byField]); return 1; }
    const p = got[1] * (1 - L.progressRate) + ((got[0] - d) / step) * L.progressRate;
    this.prog.set(m.id, [d, p, w.tick, byField]);
    return p >= L.progressLow ? 1 : Math.max(L.stallSpeed, p / L.progressLow);
  }

  /** Can it walk straight to its own point? Checked every few ticks (staggered), kept in between. */
  private seesGoal(m: Member, r: number): boolean {
    const w = this.w, got = this.sight.get(m.id);
    // (far from its point it follows the field, which leads the same way in the open)
    if (dist2(m.x, m.y, m.gx, m.gy) > L.sightTiles * L.sightTiles) return false;
    if (got && w.tick - got[0] < L.sightTicks && (w.tick + m.id) % L.sightTicks !== 0) return got[1];
    const ok = lineWalkable(w.map, m.x, m.y, m.gx, m.gy, Math.max(0.05, r * L.core));
    this.sight.set(m.id, [w.tick, ok]);
    return ok;
  }

  /**
   * The velocity it walks at: the way it wants to go, with the allies of its order (alignment), out of its allies'
   * soft space (separation, never backward), and round the units holding ground (slides along them, never waits).
   */
  private steer(m: Member, r: number, hx: number, hy: number, speed: number, orderId: number, targetId: number): [number, number] {
    const w = this.w, n = w.map.n;
    const space = L.space;
    const reach = (r + L.maxBody) * space * L.lookBodies;
    const cells = Math.ceil(reach);
    const ci = Math.floor(m.x), cj = Math.floor(m.y);
    let sx = 0, sy = 0, sn = 0, ax = 0, ay = 0, an = 0;
    const obs: Obstacle[] = [];
    // the cores it must not walk into: units holding ground (attacking, on Hold, enemies other than its target) and
    // allies wedged in place (standing blocked a while); jdxdev: the seek is reduced toward those, not toward walkers
    const walls: { nx: number; ny: number; dd: number; room: number; ovx: number; ovy: number }[] = [];
    const rc = r * L.core;
    const tiers = w.v3('v3Tiers'), myTier = tierOf(m.squad.species);
    for (let j = cj - cells; j <= cj + cells; j++)
      for (let i = ci - cells; i <= ci + cells; i++) {
        const cell = this.h.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          if (o === m || o.id === targetId || !w.memberById.has(o.id)) continue;
          const dx = m.x - o.x, dy = m.y - o.y, dd = len(dx, dy);
          if (dd < 1e-6 || dd > reach) continue;
          const ally = o.squad.team === m.squad.team;
          const ro = spriteRadius(o.squad.species), R = (r + ro) * space;
          // separation: out of its allies' soft space (Detour: weight 1 − (d/R)²)
          if (ally && dd < R) { const k = (1 - (dd * dd) / (R * R)) / dd; sx += dx * k; sy += dy * k; sn++; }
          // alignment: with the allies walking the same order
          if (ally && orderId && o.squad.flow === orderId && !o.stopped && (o.vx || o.vy) && dd < L.lookBodies * R) { const ol = len(o.vx, o.vy); ax += o.vx / ol; ay += o.vy / ol; an++; }
          // the nearest body holding ground ahead (attacking, on Hold, or an enemy) that it would walk into
          // (version 2: to a Pokémon only walking, allies already in a fight don't move out of its way either: it
          // doesn't shove into the back of its own fighting crowd, it waits behind until its own squad joins in)
          // (version 3, big v small: a bigger ally standing still doesn't make way for a smaller one, which walks round it)
          const holding = !ally || o.atk || o.squad.order?.type === 'hold' || (w.dev.lab2Version >= 2 && !targetId && !!o.squad.engaged && !m.squad.engaged)
            || (tiers && tierOf(o.squad.species) > myTier && len(o.vx, o.vy) < 0.1 * o.squad.speed && !this.sameOrder(m.squad, o.squad));
          const wedged = ally && !holding && o.waitT > L.wedgeTicks && len(o.vx, o.vy) < 0.1 * o.squad.speed;
          const room = rc + ro * L.core + L.wallGap;
          if (dd < room + speed * DT * 2) {
            // bodies that won't move: not into their cores at all; allies walking: not into their cores faster than they
            // move away (a follower keeps its core off the one ahead's, without keeping a wide space)
            // (only in a fight, where many converge on the same free places: a walking crowd pushes through instead)
            if (holding || wedged) walls.push({ nx: -dx / dd, ny: -dy / dd, dd, room, ovx: 0, ovy: 0 });
            else if (ally && targetId) walls.push({ nx: -dx / dd, ny: -dy / dd, dd, room, ovx: o.id > m.id ? o.vx : 0, ovy: o.id > m.id ? o.vy : 0 });
          }
          // what it steers round: bodies that won't move (by their cores, so it can squeeze past)
          if ((holding || wedged) && dd < rc + ro * L.core + speed * L.lookSec) obs.push({ x: -dx, y: -dy, r: ro * L.core, vx: o.vx, vy: o.vy, avx: o.avx, avy: o.avy });
        }
      }
    let dx = hx, dy = hy;
    if (an) { dx += (ax / an) * L.alignWeight; dy += (ay / an) * L.alignWeight; const l = len(dx, dy) || 1; dx /= l; dy /= l; }
    // round the bodies that won't move: the nearest gap in front, side-locked (the SC2 model's GDC avoidance,
    // src/sim/steer.ts), short look-ahead (Guy & Karamouzas: a long one spreads units out); boxed in, it keeps pressing
    // on (the cut below stops it at their cores) instead of turning away
    if (obs.length) {
      const map = w.map;
      const wall = (qx: number, qy: number) => { const [ti, tj] = map.tileAt(m.x + qx * (rc + 0.3), m.y + qy * (rc + 0.3)); return map.walkable(ti, tj); };
      const a = avoid(0, 0, dx, dy, rc, speed * L.lookSec, 1, obs, wall, m.avx, m.avy);
      // (the side it chose is kept, even through a tick with the way ahead clear, until it attacks or changes target:
      // dropping it whenever the way cleared for a moment made boxed-in units pick a new side every other tick)
      if (!a.wait) { dx = a.hx; dy = a.hy; if (a.avx || a.avy) { m.avx = a.avx; m.avy = a.avy; } }
      // boxed in on its way to a target (no gap in front): it holds still this tick rather than press and rock
      else if (targetId) return [0, 0];
    } else if (!targetId) { m.avx = 0; m.avy = 0; }
    let vx = dx * speed, vy = dy * speed;
    // never step into a core that won't move: take away the part of the step that would (sliding along it stays)
    for (let round = 0; round < 2; round++)
      for (const q of walls) {
        const closing = ((vx - q.ovx) * q.nx + (vy - q.ovy) * q.ny) * DT;
        if (closing <= 0) continue;
        const allowed = Math.max(0, q.dd - q.room);
        if (closing <= allowed) continue;
        const cut = (closing - allowed) / DT;
        vx -= cut * q.nx; vy -= cut * q.ny;
      }
    // version 2: what the cuts leave never points back from where it wants to go, and hemmed in (little left between
    // two or more bodies that won't move) it holds still rather than shuffle a different way every tick
    if (w.dev.lab2Version >= 2 && walls.length) {
      const back = vx * hx + vy * hy;
      if (back < 0) { vx -= back * hx; vy -= back * hy; }
      if (walls.length >= 2 && len(vx, vy) < L.boxedShare * speed) return [0, 0];
    }
    if (sn) {
      // Detour: the displacement averaged over the neighbours; never a step back from where it is going
      let px = (sx / sn) * L.sepWeight * speed, py = (sy / sn) * L.sepWeight * speed;
      const back = px * hx + py * hy;
      if (back < 0) { px -= back * hx; py -= back * hy; }
      vx += px; vy += py;
      const vl = len(vx, vy);
      if (vl > speed) { vx *= speed / vl; vy *= speed / vl; }
    }
    return [vx, vy];
  }

  // ---- fights: the team attack field ----

  /** Team attack fields, worked out every few ticks: from the free places beside enemies with room round them. */
  private attack = new Map<number, { tick: number; field: FlowField | null }>();

  /**
   * The attack field's way for a melee Pokémon not yet in reach of `e`: the enemy whose free place the field leads it
   * to, and the way there (null: straight at `e`). Taken when that walk is no more than the LAB2 row's tiles longer
   * than the straight gap to `e`, and kept while it follows it (m.round), so it doesn't flick between the two. Not for
   * ranged Pokémon.
   * A direct attack order (attack one squad, or a box of them): version 1 goes straight at the target; version 2
   * (owner, 2026-12-16: "the units find a way around even though they are far away") follows a field of its own to
   * the free places round that squad's members, from any distance and with no "+8 tiles" limit, ranged Pokémon too.
   */
  private attackWay(m: Member, e: Member, targetSquad: Squad): { e: Member; dir: [number, number] | null } | null {
    const w = this.w, o = m.squad.order?.type, ordered = o === 'attack' || o === 'attackList';
    if (ordered && w.dev.lab2Version < 2) return null;
    if (!ordered && (DATA.species[m.squad.species]?.attack === 'ranged' || !L.reach)) return null;
    const f = ordered ? this.attackField(m.squad.team, targetSquad) : this.attackField(m.squad.team);
    if (!f) return null;
    const [here, k] = f.near(m.x, m.y);
    if (here < 0 || !f.owner) return null;
    const to = w.memberById.get(f.owner[k]);
    if (!to || to.squad.team === m.squad.team) return null;
    if (!m.round && !ordered) {
      const direct = len(e.x - m.x, e.y - m.y) - spriteRadius(e.squad.species) - spriteRadius(m.squad.species);
      if (here / (STRAIGHT * H) > direct + L.reach) return null;
    }
    m.round = to.id;
    // (standing on a cell that is itself marked as a wall: toward the cheapest cell next to it)
    let dir = w.dev.lab2Version >= 2 ? f.smoothDir(m.x, m.y) : f.dir(m.x, m.y);
    if (!dir && f.cost[k] > 0) { const cx = ((k % f.N) + 0.5) / H - m.x, cy = (Math.floor(k / f.N) + 0.5) / H - m.y, l = len(cx, cy); if (l > 1e-6) dir = [cx / l, cy / l]; }
    return { e: to, dir };
  }

  /** A team's attack field (`only` unset), or the field to one ordered target squad (version 2: no distance cap, and
   *  when every place round it is taken, its members' places anyway, so attackers still come and wait close by). */
  private attackField(team: number, only?: Squad): FlowField | null {
    const key = only ? ORDERED + only.id : team;
    const w = this.w, got = this.attack.get(key);
    if (got && w.tick - got.tick < L.attackTicks) return got.field;
    const N = w.map.n * H;
    const walls = new Uint8Array(N * N), extra = new Int32Array(N * N);
    const cellOf = (x: number, y: number) => { const i = Math.floor(x * H), j = Math.floor(y * H); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
    const stamp = (x: number, y: number, rad: number, fn: (k: number) => void) => {
      const i0 = Math.max(0, Math.floor((x - rad) * H)), i1 = Math.min(N - 1, Math.floor((x + rad) * H));
      const j0 = Math.max(0, Math.floor((y - rad) * H)), j1 = Math.min(N - 1, Math.floor((y + rad) * H));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const cx = (i + 0.5) / H - x, cy = (j + 0.5) / H - y; if (cx * cx + cy * cy <= rad * rad) fn(j * N + i); }
    };
    // walls: anyone attacking or on Hold (they won't move), and the enemies; extra cost: allies waiting (congestion)
    const ring = new Map<number, number>();
    for (const o of w.members) if (o.squad.team === team && o.targetId && o.atk) ring.set(o.targetId, (ring.get(o.targetId) ?? 0) + 1);
    for (const o of w.members) {
      const ro = spriteRadius(o.squad.species) * L.core;
      // (allies wedged in a pile are walls too, so the field leads round a pile rather than through it, the way the
      // steering will actually let a Pokémon walk; allies on the move only cost a little: they make way)
      const wedged = o.waitT > L.wedgeTicks && len(o.vx, o.vy) < 0.1 * o.squad.speed;
      if (o.squad.team !== team || o.atk || o.squad.order?.type === 'hold' || wedged) stamp(o.x, o.y, ro + 0.15, (k) => { walls[k] = 1; });
      else if (o.squad.engaged) stamp(o.x, o.y, ro, (k) => { extra[k] += L.crowdCost; });
    }
    // sources: places just beside enemies that still have room round them
    const src: [number, number, number][] = [];
    const add = (full: boolean) => {
      for (const e of only ? only.members : w.members) {
        if (e.squad.team === team) continue;
        const re = spriteRadius(e.squad.species);
        const fit = Math.floor((PI * (re + L.meleeBody)) / L.meleeBody);
        if (!full && (ring.get(e.id) ?? 0) >= fit) continue;
        const rr = re + L.meleeBody;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU, x = e.x + cos(a) * rr, y = e.y + sin(a) * rr;
          const c = cellOf(x, y);
          if (c >= 0 && (full || !walls[c])) src.push([x, y, e.id]);
        }
      }
    };
    add(false);
    if (!src.length && only) add(true);
    if (!src.length) { this.attack.set(key, { tick: w.tick, field: null }); return null; }
    const field = new FlowField(w.map, src, 1 / w.dev.treeSpeed, extra, walls, only ? Infinity : L.attackMaxCost);
    this.attack.set(key, { tick: w.tick, field });
    return field;
  }

  // ---- collision: the hard cores ----

  /**
   * After every Pokémon's own move: cores that overlap are moved apart (Detour: 0.7 × half the overlap per pass,
   * averaged over contacts, a few passes), each taking a share by SC2's push rules; then each one's pressure.
   */
  collide() {
    const w = this.w, h = this.h, ms = w.members, n = w.map.n, v2 = w.dev.lab2Version >= 2;
    const N = ms.length;
    const R = new Float64Array(N), PX = new Float64Array(N), PY = new Float64Array(N), C = new Float64Array(N), MO: Motion[] = [];
    // wedged: wanting to walk but standing blocked a while (SC2: allies of equal push priority "cannot significantly
    // move stationary units"; pushing them only crushed a pile tighter)
    const W = new Uint8Array(N);
    for (let i = 0; i < N; i++) W[i] = ms[i].waitT > L.wedgeTicks && len(ms[i].vx, ms[i].vy) < 0.1 * ms[i].squad.speed ? 1 : 0;
    for (let i = 0; i < N; i++) { R[i] = coreOf(ms[i].squad.species); MO.push(h.motion.get(ms[i].id) ?? { walking: false, busy: false, hold: false, mx: 0, my: 0 }); }
    let rmax = 0;
    for (let i = 0; i < N; i++) rmax = Math.max(rmax, R[i]);
    const total = new Float64Array(N);
    for (let pass = 0; pass < L.passes; pass++) {
      // a grid of where everyone is now
      const grid = new Map<number, number[]>();
      for (let i = 0; i < N; i++) { const k = Math.floor(ms[i].y) * n + Math.floor(ms[i].x); let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(i); }
      PX.fill(0); PY.fill(0); C.fill(0);
      const cells = Math.max(1, Math.ceil(2 * rmax));
      let any = false;
      for (let i = 0; i < N; i++) {
        const a = ms[i], ci = Math.floor(a.x), cj = Math.floor(a.y);
        for (let cy = cj - cells; cy <= cj + cells; cy++)
          for (let cx = ci - cells; cx <= ci + cells; cx++) {
            const c = grid.get(cy * n + cx);
            if (!c) continue;
            for (const j of c) {
              if (j <= i) continue;
              const b = ms[j], r = R[i] + R[j];
              const ex = a.x - b.x, ey = a.y - b.y, d2 = ex * ex + ey * ey;
              if (d2 >= r * r) continue;
              const dd = Math.sqrt(d2);
              let [nx, ny] = dd > 1e-6 ? [ex / dd, ey / dd] : a.id % 2 ? [1, 0] : [0, 1];
              // version 2 (0 A.D.: "compare the average position of the two units over the turn"): the push's direction
              // from where the pair were on average this tick, so it doesn't swing back and forth from tick to tick (in a
              // fight: crossing walkers need the push of where they are now)
              if (v2 && (MO[i].fight || MO[j].fight)) {
                const ax = (a.x + a.px) / 2 - (b.x + b.px) / 2, ay = (a.y + a.py) / 2 - (b.y + b.py) / 2, al = len(ax, ay);
                if (al > 1e-6) { nx = ax / al; ny = ay / al; }
              }
              const [sa, sb] = this.shares(a, b, MO[i], MO[j], W[i] === 1, W[j] === 1);
              const over = (r - dd) * L.resolve;
              if (sa > 0) { PX[i] += nx * over * sa; PY[i] += ny * over * sa; C[i]++; }
              if (sb > 0) { PX[j] -= nx * over * sb; PY[j] -= ny * over * sb; C[j]++; }
              any = true;
            }
          }
      }
      if (!any) break;
      for (let i = 0; i < N; i++) {
        if (!C[i]) continue;
        // (Detour averages over contacts, so a Pokémon in a pile isn't thrown out in one go)
        let px = PX[i] / Math.sqrt(C[i]), py = PY[i] / Math.sqrt(C[i]);
        const m = ms[i], cap = L.shoveCap * m.squad.speed * DT;
        const l = len(px, py);
        if (l > cap) { px *= cap / l; py *= cap / l; }
        const moved = h.tryMove(m, px, py);
        total[i] += len(moved.x, moved.y);
        // an idle one stays where it is pushed (SC2: idle allies are pushed out of the way)
        if (m.stopped || !m.goal) { m.gx = m.x; m.gy = m.y; }
      }
    }
    // pressure (0 A.D.): rises with how far it was pushed, eases off every tick
    for (let i = 0; i < N; i++) {
      const m = ms[i];
      m.pressure = m.pressure * L.pressureDecay + total[i] / (m.squad.speed * DT);
    }
  }

  /** The shares of an overlap two cores take (SC2 GDC rules; an ally wedged in place counts as holding ground). */
  private shares(a: Member, b: Member, ma: Motion, mb: Motion, aWedged: boolean, bWedged: boolean): [number, number] {
    const enemy = a.squad.team !== b.squad.team;
    const aHeld = ma.hold || ma.busy || aWedged, bHeld = mb.hold || mb.busy || bWedged;
    if (!enemy && aHeld !== bHeld) return aHeld ? [0, 1] : [1, 0];
    // version 3, big v small (ZeroSpace's collision tiers): between allies, the smaller one takes the whole push
    // (not inside one order arriving together: its own points are packed for its bodies, and it settles as before)
    if (!enemy && this.w.v3('v3Tiers') && !this.sameOrder(a.squad, b.squad)) { const ta = tierOf(a.squad.species), tb = tierOf(b.squad.species); if (ta !== tb) return ta < tb ? [1, 0] : [0, 1]; }
    if (enemy) {
      // a fighting unit is never shoved aside by an enemy only walking (owner, 2026-12-14)
      const af = !!ma.fight && !mb.fight, bf = !!mb.fight && !ma.fight;
      if (af || bf) return af ? [0, 1] : [1, 0];
      return [0.5, 0.5];
    }
    if (aHeld && bHeld) return [0.5, 0.5];
    // walking pushes idle allies aside
    const aMoves = ma.walking && len(ma.mx, ma.my) > 1e-4, bMoves = mb.walking && len(mb.mx, mb.my) > 1e-4;
    if (aMoves !== bMoves) return aMoves ? [0, 1] : [1, 0];
    // both walking (or both standing): faster ones are pushed more (GDC), else half each
    const va = len(ma.mx, ma.my), vb = len(mb.mx, mb.my);
    if (va + vb > 1e-9) return [va / (va + vb), vb / (va + vb)];
    return [0.5, 0.5];
  }

  /** After the collision: the group stop. A walker touching an arrived ally of its own order, close enough to its own
   *  point, stops there too (the radius grows as more of its order arrive), so a group doesn't shove for the last
   *  places. */
  groupStop() {
    const w = this.w, n = w.map.n;
    for (const m of w.members) {
      if (m.stopped || !m.goal || m.squad.engaged || !m.squad.flow) continue;
      const order = this.orders.get(m.squad.flow);
      if (!order) continue;
      const r = spriteRadius(m.squad.species);
      // (version 3, nobody gives up: one stuck a while beside its arrived group, its own point deep inside it, stops
      // there from further out instead of circling the group for a way in)
      const stuck = w.v3('v3Patience') && this.stuckTicks(m) > L3.patienceTicks;
      const stopR = r * (L.stopBase + L.stopGrow * Math.sqrt(order.arrived)) * (stuck ? L3.patienceStop : 1);
      if (dist2(m.x, m.y, m.gx, m.gy) > stopR * stopR) continue;
      // (stuck three times as long, that close to its point: it is there, wedged against a cliff or a wall, touching
      // nobody; it stops rather than press on for ever)
      if (stuck && this.stuckTicks(m) > 3 * L3.patienceTicks) { m.stopped = true; m.gx = m.x; m.gy = m.y; order.arrived++; continue; }
      const ci = Math.floor(m.x), cj = Math.floor(m.y);
      let hit = false;
      for (let j = cj - 1; j <= cj + 1 && !hit; j++)
        for (let i = ci - 1; i <= ci + 1 && !hit; i++) {
          const cell = this.h.grid.get(j * n + i);
          if (!cell) continue;
          for (const o of cell) {
            if (o === m || !o.stopped || o.squad.flow !== m.squad.flow) continue;
            const reach = (r + spriteRadius(o.squad.species)) * L.space * L.touch;
            if (dist2(m.x, m.y, o.x, o.y) <= reach * reach) { hit = true; break; }
          }
        }
      if (hit) { m.stopped = true; m.gx = m.x; m.gy = m.y; order.arrived++; }
    }
  }

  /** Forget a Pokémon that is gone. */
  forget(id: number) { this.sight.delete(id); this.prog.delete(id); this.lanes.delete(id); this.best.delete(id); this.slotSight.delete(id); }

  /** For the overlay: the order field a squad follows, and its team's attack field. */
  fieldOf(sq: Squad): FlowField | null {
    const o = sq.order?.type;
    if (sq.engaged && (o === 'attack' || o === 'attackList') && this.w.dev.lab2Version >= 2) return this.attack.get(ORDERED + sq.engaged)?.field ?? null;
    if (sq.engaged) return this.attack.get(sq.team)?.field ?? null;
    return sq.flow ? (this.orders.get(sq.flow)?.field ?? null) : null;
  }
}

