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
import { cos, dist2, len, PI, sin, SQRT2, TAU } from './fmath';
import type { GameMap } from './map';
import { Heap, lineWalkable } from './path';
import { avoid, type Obstacle } from './steer';
import { spriteRadius, type Motion } from './collide';
import type { Member, Squad, World } from './world';

const E = DATA.engine;
const L = E.lab2;
/** Pathfinding version 3's numbers (owner, 2026-12-22). */
const L3 = E.lab3;
/** Collision tier by body size (version 3, ZeroSpace's tiers): 0 small, 1 middle, 2 big. */
const tierOf = (species: string) => { const r = spriteRadius(species); let t = 0; for (const c of L3.tierCuts) if (r >= c) t++; return t; };
const DT = 1 / E.tickRate;
/** Attack field keys: a team's by its number, an ordered target's by this plus its squad id. */
/** The attack-field key of an Attack order's squad or a box attack's squads (a team's own field is keyed by the team). */
const orderedKey = (only: Squad[]) => (only.length === 1 ? ORDERED + only[0].id : only.map((q) => q.id).join(','));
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
  /** The enemy squads an Attack order or a box attack holds a squad to (null: any enemy). */
  targetPool(sq: Squad, targetSquad: Squad): Squad[] | null;
  inRange(m: Member, e: Member): boolean;
  startAttack(m: Member, e: Member): void;
  release(m: Member): void;
  swingTicks(m: Member): number;
  tryMove(m: Member, dx: number, dy: number): { x: number; y: number };
  ground(x: number, y: number): number;
  /** The way back toward its squad's centre, by walking distance (version 3's safety recall walk). */
  homeWay(m: Member): [number, number] | null;
  /** The walking distance (tiles) from the member's squad to (x, y), as the safety recall measures it. */
  walkHome(m: Member, x: number, y: number): number;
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

/** The tile a cell is on: by plain coordinates (versions 1 and 2), or (`exact`, version 3) as the movement rules see its
 *  centre, where a raised tile's cut-off corner counts as the low tile beside it (2026-12-22: on hills, a field by plain
 *  coordinates led Pokémon in a cut corner into a cliff the rules wouldn't let them step down, and they stood for
 *  good). */
function cellTile(map: GameMap, i: number, j: number, exact: boolean): [number, number] {
  if (!exact) return [Math.floor(i / H), Math.floor(j / H)];
  const N = map.n * H;
  if (i < 0 || j < 0 || i >= N || j >= N) return [Math.floor(i / H), Math.floor(j / H)];
  const t = cellTiles(map)[j * N + i];
  return [t % map.n, (t - (t % map.n)) / map.n];
}
/** Per map: the tile each cell's centre is on as the rules see it (worked out once; the map's cut corners don't change
 *  during a match). */
const cellTileCache = new WeakMap<GameMap, Int32Array>();
function cellTiles(map: GameMap): Int32Array {
  let c = cellTileCache.get(map);
  if (c) return c;
  const N = map.n * H;
  c = new Int32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) { const [ti, tj] = map.tileAt((i + 0.5) / H, (j + 0.5) / H); c[j * N + i] = tj * map.n + ti; }
  cellTileCache.set(map, c);
  return c;
}

/** Can a Pokémon step from cell a to the neighbouring cell b (the map's walking rules, no corner cutting)? */
function cellStep(map: GameMap, ai: number, aj: number, bi: number, bj: number, exact = false): boolean {
  const [ta, tb] = cellTile(map, ai, aj, exact), [tc, td] = cellTile(map, bi, bj, exact);
  if (!map.inside(tc, td) || !map.walkable(tc, td)) return false;
  if (ta !== tc || tb !== td) {
    if (Math.abs(ta - tc) > 1 || Math.abs(tb - td) > 1) return false;
    if (!map.canStep(ta, tb, tc, td)) return false;
  }
  if (ai !== bi && aj !== bj) {
    // a diagonal step needs both side cells open too
    if (!cellOpen(map, bi, aj, exact) || !cellOpen(map, ai, bj, exact)) return false;
  }
  return true;
}
const cellOpen = (map: GameMap, i: number, j: number, exact = false) => {
  const [ti, tj] = cellTile(map, i, j, exact);
  return map.inside(ti, tj) && map.walkable(ti, tj);
};

/** A field of walking costs (tenths of a half-tile cell) to the nearest of its sources; -1: unreachable. */
export class FlowField {
  readonly N: number;
  readonly cost: Int32Array;
  /** With sources that carry an id (the attack field: the enemy each free place is beside), the id of the source
   *  each cell leads to. */
  readonly owner: Int32Array | null;
  constructor(readonly map: GameMap, sources: readonly (readonly [number, number, number?])[], treeCost: number, extra?: Int32Array, walls?: Uint8Array, maxCost = Infinity, readonly exact = false) {
    const N = (this.N = map.n * H);
    const cost = (this.cost = new Int32Array(N * N).fill(-1));
    const owner = (this.owner = sources.some((p) => p[2] !== undefined) ? new Int32Array(N * N) : null);
    const clear = clearance(map);
    const heap = new Heap();
    for (const [x, y, id] of sources) {
      const i = Math.floor(x * H), j = Math.floor(y * H);
      if (i < 0 || j < 0 || i >= N || j >= N || !cellOpen(map, i, j, exact)) continue;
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
        if (!cellStep(map, i, j, ni, nj, exact)) continue;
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
    // (version 3: only the cells it could step to; a cell across a cliff edge pulled it into the cliff)
    const [mi, mj] = this.exact ? this.map.tileAt(x, y) : [0, 0];
    let gx = 0, gy = 0;
    for (let dj = 0; dj <= 1; dj++)
      for (let di = 0; di <= 1; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        if (this.exact) { const [ci, cj] = cellTile(this.map, i, j, true); if ((ci !== mi || cj !== mj) && (Math.abs(ci - mi) > 1 || Math.abs(cj - mj) > 1 || !this.map.canStep(mi, mj, ci, cj))) continue; }
        const here = this.cost[j * N + i];
        if (here <= 0) continue;
        const wgt = (di ? tx : 1 - tx) * (dj ? ty : 1 - ty);
        if (wgt <= 0) continue;
        let cx = 0, cy = 0;
        for (const [ni, nj, step] of NB) {
          const ai = i + ni, aj = j + nj;
          if (ai < 0 || aj < 0 || ai >= N || aj >= N) continue;
          const c = this.cost[aj * N + ai];
          if (c < 0 || c >= here || !cellStep(this.map, i, j, ai, aj, this.exact)) continue;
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
      if (!cellStep(this.map, i, j, ni, nj, this.exact)) continue;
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
  pts: [number, number][]; built: number;
  /** How far (field cost) its field reaches (version 3; Infinity before). */
  reach: number;
  /** Version 3 (Never give up): the field without crowd costs (progress is measured on it), the field walkers used
   *  before the last rebuild (each takes up the new one at its own tick), and the smoothed count of slow walkers on
   *  each cell. */
  base: FlowField; prev: FlowField | null; dens: Float32Array | null;
  /** The crowd costs of the last rebuild (null: none). */
  extra: Int32Array | null }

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
    // (version 3: the field only reaches as far as the walk could need, a few times the farthest Pokémon's straight
    // distance plus some tiles round walls, not the whole map: a small order mid-fight costs a fraction)
    let reach = Infinity;
    if (w.dev.lab2Version >= 3) {
      let far = 0;
      for (const sq of squads) for (const m of sq.members) far = Math.max(far, len(m.gx - m.x, m.gy - m.y));
      reach = (far * L3.fieldReach + L3.fieldSlack) * STRAIGHT * H;
    }
    const field = new FlowField(w.map, pts, 1 / w.dev.treeSpeed, undefined, undefined, reach, w.dev.lab2Version >= 3);
    this.orders.set(id, { id, field, pace, squads: squads.map((q) => q.id), arrived: 0, pts, built: w.tick, reach, base: field, prev: null, dens: null, extra: null });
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
    if (this.w.dev.lab2Version >= 3) {
      // version 3: the members' median, so one Pokémon far away doesn't drag the squad's centre toward itself (the
      // safety recall measures from it: with the average, a member 9 tiles out of 3 counted as 6)
      const xs = ms.map((m) => m.x).sort((a, b) => a - b), ys = ms.map((m) => m.y).sort((a, b) => a - b), h = ms.length >> 1;
      x = ms.length & 1 ? xs[h] : (xs[h - 1] + xs[h]) / 2;
      y = ms.length & 1 ? ys[h] : (ys[h - 1] + ys[h]) / 2;
    } else {
      for (const m of ms) { x += m.x; y += m.y; }
      x /= ms.length; y /= ms.length;
    }
    const map = this.w.map, [ni, nj] = map.tileAt(x, y), [oi, oj] = map.tileAt(sq.x, sq.y);
    if (map.walkable(ni, nj) && (map.conn(ni, nj) & map.conn(oi, oj)) !== 0) { sq.x = x; sq.y = y; }
    else if (this.w.dev.lab2Version >= 3) {
      // (version 3: the middle fell on a cliff or across one, as on a ramp or with the squad split round a hill; the
      // member standing nearest the last centre is the centre instead, so it never stays behind while the squad walks
      // on, and doesn't jump from one half of a split squad to the other)
      let best = Infinity, bx = sq.x, by = sq.y;
      for (const m of ms) { const d = dist2(m.x, m.y, sq.x, sq.y); if (d < best) { best = d; bx = m.x; by = m.y; } }
      sq.x = bx; sq.y = by;
    }
    if (sq.path.length && ms.every((m) => m.stopped || !m.goal)) { sq.path = []; sq.flow = 0; }
  }

  /** Version 3: when each walker was last given a new place (it gets one at most every patience time). */
  private replaced = new Map<number, number>();

  /** Version 3: the nearest free place to a walker within settleTiles, beside an arrived ally of its order (the 8
   *  places round each such ally, just outside their soft spaces), on its own ground, where its body touches no one
   *  standing or arrived, and that it can walk straight to; null if none. */
  private freePlaceNear(m: Member): [number, number] | null {
    const w = this.w, map = w.map, n = map.n, r = spriteRadius(m.squad.species), rc = r * L.core;
    const [mi, mj] = map.tileAt(m.x, m.y), conn = map.conn(mi, mj);
    const reach = L3.settleTiles, cand: [number, number, number][] = [];
    for (let j = Math.floor(m.y - reach); j <= Math.floor(m.y + reach); j++)
      for (let i = Math.floor(m.x - reach); i <= Math.floor(m.x + reach); i++)
        for (const a of this.h.grid.get(j * n + i) ?? []) {
          if (a === m || !a.stopped || a.squad.flow !== m.squad.flow || dist2(a.x, a.y, m.x, m.y) > reach * reach) continue;
          const d = (r + spriteRadius(a.squad.species)) * L.space * 1.02;
          for (let k = 0; k < 8; k++) {
            const px = a.x + cos((k / 8) * TAU) * d, py = a.y + sin((k / 8) * TAU) * d;
            cand.push([dist2(px, py, m.x, m.y), px, py]);
          }
        }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, px, py] of cand) {
      if (px < rc || py < rc || px >= n - rc || py >= n - rc) continue;
      const [ti, tj] = map.tileAt(px, py);
      if (!map.walkable(ti, tj) || (map.conn(ti, tj) & conn) === 0) continue;
      let free = true;
      for (let j = Math.floor(py) - 1; j <= Math.floor(py) + 1 && free; j++)
        for (let i = Math.floor(px) - 1; i <= Math.floor(px) + 1 && free; i++)
          for (const o of this.h.grid.get(j * n + i) ?? []) {
            if (o === m || (!o.stopped && o.goal)) continue;
            const rr = (r + spriteRadius(o.squad.species)) * L.space;
            if (dist2(o.x, o.y, px, py) < rr * rr) { free = false; break; }
          }
      if (free && lineWalkable(map, m.x, m.y, px, py, rc)) return [px, py];
    }
    return null;
  }

  /** The squad's last move order's id (0: none). */
  orderOf(sq: Squad): number { return this.lastOrder.get(sq.id) ?? 0; }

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

    // version 3, the safety recall (owner, 2026-12-12): one too far from its squad stops fighting and walks back to it,
    // the way the walking distance leads (it is recalled if still that far after 5 s)
    // (while its squad walks an order its place is its own point there, which it is walking to already: a squad split
    // round a hill doesn't turn back to find itself)
    const onOrder = !!sq.flow && m.goal && !m.stopped;
    if (w.dev.lab2Version >= 3 && m.farTicks > 0 && !onOrder) this.returning.add(m.id);
    if (onOrder) this.returning.delete(m.id);
    const back = this.returning.has(m.id);
    if (back) {
      const dx = sq.x - m.x, dy = sq.y - m.y, d = len(dx, dy);
      // (back with its squad: it carries on with whatever it was doing, its own point on the squad's walk included)
      if (d <= L3.returnTiles) this.returning.delete(m.id);
      else {
        let dir: [number, number] | null = lineWalkable(w.map, m.x, m.y, sq.x, sq.y, r * L.core) ? [dx / d, dy / d] : h.homeWay(m);
        if (!dir) dir = [dx / d, dy / d];
        wantX = dir[0]; wantY = dir[1]; want = true;
      }
    } else if (targetSquad && m.farTicks === 0) {
      let e = h.memberTarget(m, targetSquad);
      // a melee Pokémon not yet in reach follows its team's attack field to the nearest free place beside an enemy it
      // can walk to, and that enemy is its target ("closest by walk")
      let way: [number, number] | null = null, waitRoom = false;
      if (e && !h.inRange(m, e) && !hold) {
        const go = this.attackWay(m, e, targetSquad);
        if (go) { e = go.e; way = go.dir; waitRoom = !!go.wait; }
      }
      if (!way) { m.round = 0; this.releasePlace(m.id); }
      if (e) {
        targetId = e.id;
        if (e.id !== m.targetId) { m.avx = 0; m.avy = 0; }
        if (h.inRange(m, e)) {
          attacking = true;
          m.round = 0; m.avx = 0; m.avy = 0;
          this.releasePlace(m.id);
          m.fx = e.x - m.x; m.fy = e.y - m.y;
          if (m.cooldown <= 0 && m.hitTick < w.tick) h.startAttack(m, e);
        } else if (!hold) {
          chase = e;
          const dx = e.x - m.x, dy = e.y - m.y, dd = len(dx, dy) || 1e-6;
          want = true;
          if (way) { wantX = way[0]; wantY = way[1]; }
          else { wantX = dx / dd; wantY = dy / dd; }
          // (version 3, a melee Pokémon in a fight: no step back from its enemy, only the sideways part of it; and
          // waiting for room it stands; owner, 2026-12-23)
          if (w.dev.lab2Version >= 3 && DATA.species[sq.species]?.attack !== 'ranged') {
            if (waitRoom) want = false;
            else {
              const back = (wantX * dx + wantY * dy) / dd;
              if (back < 0) {
                wantX -= (back * dx) / dd; wantY -= (back * dy) / dd;
                const l = len(wantX, wantY);
                if (l < L3.slideMin) want = false; else { wantX /= l; wantY /= l; }
              }
            }
          }
        }
      }
    } else if (m.goal && !m.stopped && w.dev.lab2Version >= 3 && !(sq.flow && this.orders.get(sq.flow)) && !lineWalkable(w.map, m.x, m.y, m.gx, m.gy, Math.max(0.05, r * L.core))) {
      // version 3 (audit 2026-12-23): walking to its place with no order's field to lead it round, and the way there
      // blocked (a cliff, a wall): it stops where it is rather than press against it for ever
      m.stopped = true; m.gx = m.x; m.gy = m.y;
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
        // (each at its own moment: the back of a queue doesn't all turn away together)
        // (not near the end: there the field only leads to the nearest of the order's points, taken already, and an
        // impatient one would circle the arrived group; the group stop takes care of it)
        const impatient = w.v3('v3Patience') && this.stuckTicks(m) > L3.patienceTicks + (m.id % L3.patienceSpread)
          && !!order && order.base.at(m.x, m.y) >= L3.crowdNearGoal * STRAIGHT * H;
        // (version 3: the order's field says it is at one of the order's points, but its own is still far and out of
        // sight, and it hasn't got nearer for its patience, as when the order's squads ended up on both sides of water:
        // that field leads it nowhere, so its squad gets a field of its own; audit 2026-12-23: Bidoof pressed against the water's edge, flicking back and forth
        // between its point across the water and another squad's beside it)
        if (w.dev.lab2Version >= 3 && order && order.squads.length > 1 && gl > L3.splitTiles && this.stuckTicks(m) > L3.patienceTicks) {
          const c = order.base.at(m.x, m.y);
          if (c >= 0 && c < L3.crowdNearGoal * STRAIGHT * H && !this.seesGoal(m, r)) { this.order([sq]); order = this.orders.get(sq.flow); }
        }
        if ((impatient || !this.seesGoal(m, r)) && order) { const f = this.fieldFor(m, order); dir = w.dev.lab2Version >= 2 ? f.smoothDir(m.x, m.y) : f.dir(m.x, m.y); }
        if (!dir) dir = [gx / gl, gy / gl];
        wantX = dir[0]; wantY = dir[1]; want = true;
        // (Dev row Break away, A bit less (owner, 2026-12-22): one drifting more than squadPullTiles from its walking
        // squad-mates, with nothing in the way, leans their way by squadPull)
        const pull = w.dev.lab2Version >= 3 && w.dev.v3BreakAway === 'less' ? L3.squadPull : 0;
        if (pull > 0) {
          let cx = 0, cy = 0, n = 0;
          for (const o of sq.members) if (o !== m && o.goal && !o.stopped) { cx += o.x; cy += o.y; n++; }
          if (n) {
            cx /= n; cy /= n;
            const dx = cx - m.x, dy = cy - m.y, d = len(dx, dy);
            if (d > L3.squadPullTiles && lineWalkable(w.map, m.x, m.y, cx, cy, r * L.core)) {
              wantX += (pull * dx) / d; wantY += (pull * dy) / d;
              const l = len(wantX, wantY) || 1; wantX /= l; wantY /= l;
            }
          }
        }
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
      // (version 3: not one stuck past its patience: it would crawl at the edge of a gap the others stream through, not
      // getting nearer because it crawls)
      if (walk && w.dev.lab2Version >= 2) {
        const pr = this.progress(m);
        if (m.pressure > L.stallPressure && !(w.v3('v3Patience') && this.stuckTicks(m) > L3.patienceTicks)) speed *= pr;
      }
      // arrival: slowing within two bodies of its own point (Detour)
      if (walk) { const gl = len(m.gx - m.x, m.gy - m.y); speed *= Math.max(L.arriveMinSpeed, Math.min(1, gl / (2 * r))); }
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
    // version 3, a leash (audit 2026-12-23): chasing, it never steps farther from its squad than the safety recall's
    // distance less leashMargin; it stops at the edge instead of crossing it, being turned back, and chasing again (a
    // Porygon chasing a fleeing enemy walked out and back over the line every second)
    // (owner, 2026-12-23: only when chasing an enemy walking away, the case it was made for; never on the way to its
    // place beside an enemy in a fight, where it froze Pokémon spread along a box attack's line)
    const fleeing = !!chase && !this.placeOf.has(m.id) && (chase.vx * (chase.x - m.x) + chase.vy * (chase.y - m.y)) > L3.fleeShare * chase.squad.speed * len(chase.x - m.x, chase.y - m.y);
    // (and, owner 2026-12-23, with no place, when the enemy it chases is past the recall's line: it takes one inside the
    // line where there is one, h.memberTarget, so this is only when there is none; it stops at the line and waits)
    const pastLine = !!chase && !this.placeOf.has(m.id) && h.walkHome(m, chase.x, chase.y) > E.recallFarTiles - L3.leashMargin;
    if (chase && (fleeing || pastLine) && !stand && w.dev.lab2Version >= 3) {
      const limit = E.recallFarTiles - L3.leashMargin, next = h.walkHome(m, m.x + vx * DT, m.y + vy * DT);
      if (next > limit && next > h.walkHome(m, m.x, m.y)) { vx = 0; vy = 0; }
    }
    const moved = h.tryMove(m, vx * DT, vy * DT);
    m.vx = moved.x / DT; m.vy = moved.y / DT;
    m.atk = attacking || swinging;
    if (!attacking && !swinging && len(moved.x, moved.y) > L.faceStep * sq.speed * DT) { m.fx = moved.x; m.fy = moved.y; }
    m.z = w.map.heightAt(m.x, m.y);
    m.waitT = !stand && len(moved.x, moved.y) < 0.1 * sq.speed * DT ? m.waitT + 1 : 0;
    m.targetId = targetId || (attacking ? m.targetId : 0);
    if (!chase) this.releasePlace(m.id);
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

  /**
   * Every `crowdTicks`, for an order of at least `crowdMin` walkers: the order's field again, with an extra cost on the
   * cells where its walkers are slow (Continuum Crowds' density, Pentheny's congestion map), smoothed over time, so as
   * a queue forms at a gap the ones behind spread to other gaps early, a few at a time, and as it clears the gap is
   * cheap again. (2026-12-22, owner: counting only Pokémon already stuck started too late, and with the whole queue
   * switching at once the middle gap emptied.) A small order keeps its plain field: a squad slowing itself on a ramp
   * mustn't steer itself off its way.
   */
  private crowdField(order: FlowOrder) {
    const w = this.w;
    // (each order on its own ticks, so two big orders don't rebuild on the same one)
    if (w.tick - order.built < L3.crowdTicks || (w.tick + order.id) % L3.crowdTicks !== 0) return;
    order.built = w.tick;
    const walkers = w.members.filter((o) => o.squad.flow === order.id && o.goal && !o.stopped);
    if (walkers.length < L3.crowdMin) {
      if (order.field !== order.base) { order.prev = order.field; order.field = order.base; order.extra = null; }
      return;
    }
    const N = w.map.n * H;
    const dens = order.dens ?? (order.dens = new Float32Array(N * N));
    let most = 0;
    for (let k = 0; k < dens.length; k++) { dens[k] *= L3.crowdDecay; if (dens[k] < 1e-3) dens[k] = 0; }
    const mark = (o: Member, rad: number) => {
      const i0 = Math.max(0, Math.floor((o.x - rad) * H)), i1 = Math.min(N - 1, Math.floor((o.x + rad) * H));
      const j0 = Math.max(0, Math.floor((o.y - rad) * H)), j1 = Math.min(N - 1, Math.floor((o.y + rad) * H));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) dens[j * N + i] += 1 - L3.crowdDecay;
    };
    const held = new Set<number>();
    for (const o of walkers) {
      // (slow only because it is arriving, at the edge of its arrived group: not a queue; the plain field measures the
      // walk to the nearest of the order's points)
      if (len(o.vx, o.vy) >= L3.crowdSlow * o.squad.speed) continue;
      const toEnd = order.base.at(o.x, o.y);
      if (toEnd >= 0 && toEnd < L3.crowdNearGoal * STRAIGHT * H) continue;
      const rad = spriteRadius(o.squad.species) * L.core;
      mark(o, rad);
      // (and the enemies standing still that it is pressed against: a line holding ground is no way through for a
      // walker that may not fight it, so the queue in front of it spreads round its ends like one at a wall; audit
      // 2026-12-23: Move only through a held enemy line, part of the squads waited in front of it for ever)
      if (w.dev.lab2Version >= 3) {
        const ti = Math.floor(o.x), tj = Math.floor(o.y), n = w.map.n;
        for (let j = tj - 1; j <= tj + 1; j++)
          for (let i = ti - 1; i <= ti + 1; i++)
            for (const e of this.h.grid.get(j * n + i) ?? []) {
              if (e.squad.team === o.squad.team || held.has(e.id) || !w.memberById.has(e.id) || len(e.vx, e.vy) >= L3.crowdSlow * e.squad.speed) continue;
              const re = spriteRadius(e.squad.species) * L.core;
              if (len(e.x - o.x, e.y - o.y) > (rad + re) * L3.crowdEnemyTouch) continue;
              held.add(e.id);
              mark(e, re);
            }
      }
    }
    for (let k = 0; k < dens.length; k++) if (dens[k] > most) most = dens[k];
    if (most < L3.crowdMinDens) {
      if (order.field !== order.base) { order.prev = order.field; order.field = order.base; order.extra = null; }
      return;
    }
    const extra = new Int32Array(N * N);
    for (let k = 0; k < dens.length; k++) if (dens[k] >= L3.crowdMinDens) extra[k] = Math.round(L3.crowdCost * dens[k]);
    order.prev = order.field;
    order.extra = extra;
    order.field = new FlowField(w.map, order.pts, 1 / w.dev.treeSpeed, extra, undefined, order.reach, true);
    this.routes.clear();
  }

  /** Each walker's choice on its order's latest crowd field: [the field it decided for, whether to take its way]. */
  private routes = new Map<number, [FlowField, boolean]>();

  /** Does the crowd field's way save a walker real walking compared with keeping to the plain way through the crowd?
   *  (With only one gap there is no other way: the crowd field would only spread the queue along the wall.) Worked out
   *  once per walker per rebuild: the crowd costs met along the plain way, against what the crowd way costs. */
  private takesCrowdWay(m: Member, order: FlowOrder): boolean {
    const f = order.field, got = this.routes.get(m.id);
    if (got && got[0] === f) return got[1];
    let yes = true;
    const extra = order.extra;
    if (extra) {
      const N = f.N, base = order.base;
      let [c, k] = base.near(m.x, m.y), met = 0;
      for (let steps = 0; k >= 0 && c > 0 && steps < 4 * N; steps++) {
        met += extra[k];
        const i = k % N, j = (k - i) / N;
        let bk = -1, bc = c;
        for (const [di, dj] of NB) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const nc = base.cost[nj * N + ni];
          if (nc >= 0 && nc < bc) { bc = nc; bk = nj * N + ni; }
        }
        k = bk; c = bc;
      }
      const [plain] = base.near(m.x, m.y), [crowd] = f.near(m.x, m.y);
      yes = crowd >= 0 && plain >= 0 && crowd + L3.crowdSave < plain + met;
    }
    this.routes.set(m.id, [f, yes]);
    return yes;
  }


  /** The field a walker follows: a new crowd field is taken up at the walker's own tick after it is made, so a queue
   *  peels off a few at a time instead of all at once. */
  private fieldFor(m: Member, order: FlowOrder): FlowField {
    if (order.field === order.base) return order.base;
    if (order.prev && this.w.tick - order.built < m.id % L3.crowdTicks) return order.prev === order.base || this.routes.get(m.id)?.[1] !== false ? order.prev : order.base;
    return this.takesCrowdWay(m, order) ? order.field : order.base;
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
    const w = this.w, step = m.squad.speed * DT, f = m.squad.flow ? this.orders.get(m.squad.flow)?.base : undefined;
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
    const tiers = w.v3Tiers(), myTier = tierOf(m.squad.species);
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
  private attack = new Map<number | string, { tick: number; field: FlowField | null; places?: [number, number][] }>();

  /** Version 3: the free place each melee Pokémon picked beside an enemy (enemy id, which of its 8 places), and who
   *  holds each place ("enemy:place"). */
  private placeOf = new Map<number, [number, number]>();
  /** Version 3: the side each blocked Pokémon slides to, for the place it holds: [place, left]. */
  private slideSide = new Map<number, [string, boolean]>();
  private placeBy = new Map<string, number>();

  private releasePlace(id: number) {
    this.slideSide.delete(id);
    const p = this.placeOf.get(id);
    if (!p) return;
    this.placeOf.delete(id);
    const key = `${p[0]}:${p[1]}`;
    if (this.placeBy.get(key) === id) this.placeBy.delete(key);
  }

  /** Where place `k` beside enemy `e` is now (it moves with the enemy), or null when it's no good for `m` any more:
   *  off its ground, an ally holding ground already standing on it, or as many attacking `e` as fit round it. */
  private placeOk(m: Member, e: Member, k: number): [number, number] | null {
    const w = this.w, map = w.map, n = map.n;
    if (e.squad.team === m.squad.team) return null;
    const re = spriteRadius(e.squad.species), rr = re + L.meleeBody, a = (k / 8) * TAU;
    const x = e.x + cos(a) * rr, y = e.y + sin(a) * rr;
    const [ti, tj] = map.tileAt(x, y), [mi, mj] = map.tileAt(m.x, m.y);
    if (!map.inside(ti, tj) || !map.walkable(ti, tj) || (map.conn(ti, tj) & map.conn(mi, mj)) === 0) return null;
    const fit = Math.floor((PI * (re + L.meleeBody)) / L.meleeBody), rc = coreOf(m.squad.species);
    let ring = 0;
    for (let j = Math.floor(e.y) - 2; j <= Math.floor(e.y) + 2; j++)
      for (let i = Math.floor(e.x) - 2; i <= Math.floor(e.x) + 2; i++)
        for (const o of this.h.grid.get(j * n + i) ?? []) {
          if (o === m || o.squad.team !== m.squad.team) continue;
          if (o.atk && o.targetId === e.id && ++ring >= fit) return null;
          const holding = o.atk || o.squad.order?.type === 'hold' || (o.waitT > L.wedgeTicks && len(o.vx, o.vy) < 0.1 * o.squad.speed);
          const rr2 = rc + coreOf(o.squad.species);
          if (holding && dist2(o.x, o.y, x, y) < rr2 * rr2) return null;
        }
    return [x, y];
  }

  /**
   * The attack field's way for a melee Pokémon not yet in reach of `e`: the enemy whose free place the field leads it
   * to, and the way there (null: straight at `e`). Taken when that walk is no more than the LAB2 row's tiles longer
   * than the straight gap to `e`, and kept while it follows it (m.round), so it doesn't flick between the two. Not for
   * ranged Pokémon.
   * A direct attack order (attack one squad, or a box of them): version 1 goes straight at the target; version 2
   * (owner, 2026-12-16: "the units find a way around even though they are far away") follows a field of its own to
   * the free places round that squad's members, from any distance and with no "+8 tiles" limit, ranged Pokémon too.
   */
  private attackWay(m: Member, e: Member, targetSquad: Squad): { e: Member; dir: [number, number] | null; wait?: boolean } | null {
    const w = this.w, o = m.squad.order?.type, ordered = o === 'attack' || o === 'attackList';
    if (ordered && w.dev.lab2Version < 2) return null;
    if (!ordered && (DATA.species[m.squad.species]?.attack === 'ranged' || !L.reach)) return null;
    const pool = ordered ? this.h.targetPool(m.squad, targetSquad) ?? [targetSquad] : null;
    const key = pool ? orderedKey(pool) : m.squad.team;
    const f = pool ? this.attackField(m.squad.team, pool) : this.attackField(m.squad.team);
    const v3 = w.dev.lab2Version >= 3;
    // version 3 (owner, 2026-12-22, the StarCraft II / Warcraft III way): a Pokémon keeps the free place it picked
    // and walks to it, even when that starts with a step back, until the place is taken, its enemy is gone, or an
    // enemy comes into its reach; no turning back halfway because a nearer place opened for a moment
    if (v3) {
      const held = this.placeOf.get(m.id);
      if (held) {
        const en = w.memberById.get(held[0]);
        const spot = en && (!pool || pool.includes(en.squad)) ? this.placeOk(m, en, held[1]) : null;
        if (en && spot) {
          m.round = en.id;
          const dx = spot[0] - m.x, dy = spot[1] - m.y, d = len(dx, dy), r = spriteRadius(m.squad.species);
          // (straight only when nobody holding ground stands on the way: its place was often beyond its own front row,
          // the steering cancelled every step into the attackers, and it stood there for good instead of taking the
          // field's way round; owner, 2026-12-23: "some Pokémon don't move" in big fights)
          let dir: [number, number] | null = d > 1e-6 && lineWalkable(w.map, m.x, m.y, spot[0], spot[1], r * L.core) && !this.heldOnWay(m, spot[0], spot[1]) ? [dx / d, dy / d] : null;
          // (blocked: it slides sideways along the blockers toward the side its place is on, square to its enemy, never
          // back; owner, 2026-12-23, after research: StarCraft II units slide along their allies, and a troop already
          // close keeps its distance instead of stepping back. The side is its place's, so it doesn't flip. Making no
          // headway for slideWaitTicks it lets the place go: someone who can reach it takes it, and it looks for
          // another free place it can reach without stepping back, or waits)
          if (!dir) {
            if (m.waitT > L3.slideWaitTicks) { this.releasePlace(m.id); return { e: en, dir: null, wait: true }; }
            const ux = en.x - m.x, uy = en.y - m.y, ul = len(ux, uy) || 1e-6, nx = ux / ul, ny = uy / ul;
            // (the side, once picked, is kept for this place: with its place nearly straight ahead it flipped every tick)
            const pk = `${held[0]}:${held[1]}`, got = this.slideSide.get(m.id);
            const left = got && got[0] === pk ? got[1] : nx * dy - ny * dx >= 0;
            this.slideSide.set(m.id, [pk, left]);
            dir = left ? [-ny, nx] : [ny, -nx];
          }
          return { e: en, dir };
        }
        this.releasePlace(m.id);
      }
    }
    if (!f) return null;
    const [here, k] = f.near(m.x, m.y);
    if (here < 0 || !f.owner) return null;
    // (version 3: each free place carries its own number, so the Pokémon knows which place it is walking to)
    const place = v3 ? this.attack.get(key)?.places?.[f.owner[k] - 1] : undefined;
    const to = w.memberById.get(place ? place[0] : f.owner[k]);
    if (!to || to.squad.team === m.squad.team) return null;
    if (!m.round && !ordered) {
      const direct = len(e.x - m.x, e.y - m.y) - spriteRadius(e.squad.species) - spriteRadius(m.squad.species);
      if (here / (STRAIGHT * H) > direct + L.reach) return null;
    }
    // (version 3, a melee Pokémon: not a place whose way starts with a step back from that enemy; it waits for room
    // instead, owner 2026-12-23)
    let dir = v3 ? this.lookAhead(f, m) : w.dev.lab2Version >= 2 ? f.smoothDir(m.x, m.y) : f.dir(m.x, m.y);
    if (v3 && dir && len(to.x - m.x, to.y - m.y) > 1e-6 && (dir[0] * (to.x - m.x) + dir[1] * (to.y - m.y)) / len(to.x - m.x, to.y - m.y) < -L3.backDot) return { e, dir: null, wait: true };
    m.round = to.id;
    // (a free place: nobody holds it; the field may be a few ticks old, and someone may have picked it since)
    const by = place ? this.placeBy.get(`${place[0]}:${place[1]}`) : undefined;
    if (place && (by === undefined || !w.memberById.has(by)) && this.placeOk(m, to, place[1])) {
      this.placeBy.set(`${place[0]}:${place[1]}`, m.id);
      this.placeOf.set(m.id, place);
    }
    // (standing on a cell that is itself marked as a wall: toward the cheapest cell next to it)
    if (!dir && f.cost[k] > 0) { const cx = ((k % f.N) + 0.5) / H - m.x, cy = (Math.floor(k / f.N) + 0.5) / H - m.y, l = len(cx, cy); if (l > 1e-6) dir = [cx / l, cy / l]; }
    return { e: to, dir };
  }

  /** Version 3: the way down the field as seen from just outside its own body (lookAheadTiles beyond its hard core),
   *  the lowest of lookAheadDirs points round it (ties: the first, from east, counter-clockwise). From where it stands
   *  the field counts its own crowding cost (allies in a fight cost a little), so the cheapest cell beside it was
   *  often behind it: a Pokémon behind an ally walked back, or waited, with free places round the enemy (research:
   *  "don't go to the exact pixel with the least cost, but look 3-4 pixels ahead"). Null when no point is reached. */
  private lookAhead(f: FlowField, m: Member): [number, number] | null {
    const rr = spriteRadius(m.squad.species) * L.core + L3.lookAheadTiles, n = L3.lookAheadDirs;
    let best = Infinity, bx = 0, by = 0;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU, cx = cos(a), cy = sin(a), c = f.at(m.x + cx * rr, m.y + cy * rr);
      if (c >= 0 && c < best) { best = c; bx = cx; by = cy; }
    }
    return best < Infinity ? [bx, by] : null;
  }

  /** Version 3: does a body holding ground (attacking, on Hold, an enemy, or an ally wedged) stand on the straight way
   *  from m to (tx, ty)? (the bodies on the tiles the way crosses, closer to it than the two hard cores) */
  private heldOnWay(m: Member, tx: number, ty: number): boolean {
    const w = this.w, n = w.map.n, rc = spriteRadius(m.squad.species) * L.core;
    const dx = tx - m.x, dy = ty - m.y, d = len(dx, dy);
    if (d < 1e-6) return false;
    const seen = new Set<number>();
    for (let s = 0; s <= d + 0.5; s += 0.5) {
      const px = m.x + (dx * Math.min(s, d)) / d, py = m.y + (dy * Math.min(s, d)) / d, ti = Math.floor(px), tj = Math.floor(py);
      for (let j = tj - 1; j <= tj + 1; j++)
        for (let i = ti - 1; i <= ti + 1; i++)
          for (const o of this.h.grid.get(j * n + i) ?? []) {
            if (o === m || seen.has(o.id)) continue;
            seen.add(o.id);
            const holding = o.squad.team !== m.squad.team || o.atk || o.squad.order?.type === 'hold' || (o.waitT > L.wedgeTicks && len(o.vx, o.vy) < 0.1 * o.squad.speed);
            if (!holding) continue;
            // distance from o to the segment, past its start (it may stand touching m already) and short of the place
            const t = ((o.x - m.x) * dx + (o.y - m.y) * dy) / (d * d);
            if (t <= 0 || t >= 1) continue;
            const qx = m.x + dx * t, qy = m.y + dy * t;
            if (len(o.x - qx, o.y - qy) < rc + spriteRadius(o.squad.species) * L.core) return true;
          }
    }
    return false;
  }

  /** A team's attack field (`only` unset), or the field to one ordered target squad (version 2: no distance cap, and
   *  when every place round it is taken, its members' places anyway, so attackers still come and wait close by). */
  private attackField(team: number, only?: Squad[]): FlowField | null {
    const key = only ? orderedKey(only) : team;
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
    const v3 = w.dev.lab2Version >= 3, places: [number, number][] = [];
    const add = (full: boolean) => {
      for (const e of only ? only.flatMap((q) => q.members) : w.members) {
        if (e.squad.team === team) continue;
        const re = spriteRadius(e.squad.species);
        const fit = Math.floor((PI * (re + L.meleeBody)) / L.meleeBody);
        if (!full && (ring.get(e.id) ?? 0) >= fit) continue;
        const rr = re + L.meleeBody;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU, x = e.x + cos(a) * rr, y = e.y + sin(a) * rr;
          const c = cellOf(x, y);
          if (c < 0 || (!full && walls[c])) continue;
          // (version 3: a place another Pokémon has picked isn't offered again; numbered from 1)
          if (v3) {
            const by = this.placeBy.get(`${e.id}:${k}`);
            if (!full && by !== undefined && w.memberById.has(by)) continue;
            places.push([e.id, k]);
            src.push([x, y, places.length]);
          } else src.push([x, y, e.id]);
        }
      }
    };
    add(false);
    if (!src.length && only) add(true);
    if (!src.length) { this.attack.set(key, { tick: w.tick, field: null }); return null; }
    const field = new FlowField(w.map, src, 1 / w.dev.treeSpeed, extra, walls, only ? Infinity : L.attackMaxCost, w.dev.lab2Version >= 3);
    this.attack.set(key, { tick: w.tick, field, places: v3 ? places : undefined });
    // (fields nobody has asked for in a while go: each Attack order and box attack has its own, audit 2026-12-23)
    for (const [k, got] of this.attack) if (w.tick - got.tick > 20 * L.attackTicks) this.attack.delete(k);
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
    if (!enemy && this.w.v3Tiers() && !this.sameOrder(a.squad, b.squad)) { const ta = tierOf(a.squad.species), tb = tierOf(b.squad.species); if (ta !== tb) return ta < tb ? [1, 0] : [0, 1]; }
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
    const w = this.w, n = w.map.n, v3 = w.dev.lab2Version >= 3;
    // (version 3: how many each order has, to know when most of it has arrived)
    const size = new Map<number, number>();
    if (v3) for (const o of w.members) if (o.squad.flow) size.set(o.squad.flow, (size.get(o.squad.flow) ?? 0) + 1);
    for (const m of w.members) {
      if (m.stopped || !m.goal || m.squad.engaged || !m.squad.flow) continue;
      const order = this.orders.get(m.squad.flow);
      if (!order) continue;
      const r = spriteRadius(m.squad.species);
      // (version 3, the Maestros' "transitive bumping": once most of its order has arrived, a slow walker touching an
      // arrived ally within a few tiles of its point has arrived too, instead of creeping for ever toward a point deep
      // inside the arrived crowd, as on hills where the crowd packs against cliffs)
      const most = v3 && order.arrived >= L3.settleShare * (size.get(order.id) ?? Infinity);
      // (the touch it needs to an arrived ally never comes across a wall: one queuing at a gap the rest went through
      // touches nobody that has arrived)
      const settle = most && len(m.vx, m.vy) < L3.crowdSlow * m.squad.speed;
      // (version 3, last: most of its order there and no nearer for a very long while, wall or not: it stops where it is
      // rather than circle for ever; a queue at a gap clears long before)
      if (most && this.stuckTicks(m) > L3.settleGiveUpTicks) { m.stopped = true; m.gx = m.x; m.gy = m.y; order.arrived++; continue; }
      // (version 3: most of its order there and stuck a while, its point out of reach: it takes a free place nearby it can
      // walk straight to, at the edge of its group, as later arrivals do in StarCraft II)
      // (not one whose way to its point is a narrow opening, a thin line through but no room for a body: it is queuing at
      // a gap, which clears)
      const narrow = () => {
        if (!lineWalkable(w.map, m.x, m.y, m.gx, m.gy, 0) || lineWalkable(w.map, m.x, m.y, m.gx, m.gy, L3.narrowRoom)) return false;
        // (and others of its order walking round it: a queue; one alone against a cliff gets a place)
        let q = 0;
        for (const o of w.members) if (o !== m && o.squad.flow === m.squad.flow && o.goal && !o.stopped && dist2(o.x, o.y, m.x, m.y) < 4) q++;
        return q >= 2;
      };
      if (most && this.stuckTicks(m) > L3.patienceTicks && w.tick - (this.replaced.get(m.id) ?? -1e9) > L3.patienceTicks && !narrow()) {
        this.replaced.set(m.id, w.tick);
        const spot = this.freePlaceNear(m);
        if (spot) { m.gx = spot[0]; m.gy = spot[1]; this.best.delete(m.id); continue; }
      }
      // (version 3, nobody gives up: one stuck a while beside its arrived group, its own point deep inside it, stops
      // there from further out instead of circling the group for a way in)
      const stuck = w.v3('v3Patience') && this.stuckTicks(m) > L3.patienceTicks;
      const stopR = settle ? Math.max(L3.settleTiles, r * (L.stopBase + L.stopGrow * Math.sqrt(order.arrived))) : r * (L.stopBase + L.stopGrow * Math.sqrt(order.arrived)) * (stuck ? L3.patienceStop : 1);
      if (dist2(m.x, m.y, m.gx, m.gy) > stopR * stopR) continue;
      // (stuck three times as long, that close to its point: it is there, wedged against a cliff or a wall, touching
      // nobody; it stops rather than press on for ever)
      // (version 3: not with a wall between it and its point, as when queuing at a gap: that clears)
      if (stuck && this.stuckTicks(m) > 3 * L3.patienceTicks && (!v3 || lineWalkable(w.map, m.x, m.y, m.gx, m.gy, 0))) { m.stopped = true; m.gx = m.x; m.gy = m.y; order.arrived++; continue; }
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
  /** Version 3: Pokémon walking back to their squad (the safety recall). */
  private returning = new Set<number>();

  forget(id: number) { this.slideSide.delete(id); this.releasePlace(id); this.replaced.delete(id); this.routes.delete(id); this.returning.delete(id); this.sight.delete(id); this.prog.delete(id); this.lanes.delete(id); this.best.delete(id); }

  /** For the overlay: the order field a squad follows, and its team's attack field. */
  fieldOf(sq: Squad): FlowField | null {
    const o = sq.order?.type;
    const t = this.w.squadById.get(sq.engaged);
    if (t && (o === 'attack' || o === 'attackList') && this.w.dev.lab2Version >= 2) return this.attack.get(orderedKey(this.h.targetPool(sq, t) ?? [t]))?.field ?? null;
    if (sq.engaged) return this.attack.get(sq.team)?.field ?? null;
    return sq.flow ? (this.orders.get(sq.flow)?.field ?? null) : null;
  }
}

