// Squads, members, orders and movement: the deterministic game simulation. It runs on a fixed tick
// (TICK_RATE) and only changes through commands (src/sim/commands.ts). Renderer-free; views read this
// state and smooth between the previous and current tick (px/py/pz). Orders and targets hold ids, never
// object references, and everything is iterated in id order, so every browser gets the same result.
import { DATA, squadSize } from '../data';
import { cos, dist2, len, sin, TAU } from './fmath';
import type { GameMap } from './map';
import { findPath, nearestReachable, reachable } from './path';
import { Rng } from './rng';
import { ENEMY, PLAYER, type SceneDef } from './scene';

/** Ticks per second. */
export const TICK_RATE = DATA.engine.tickRate;
/** Seconds per tick. */
export const DT = 1 / TICK_RATE;

export interface Member {
  id: number;
  squad: Squad;
  x: number;
  y: number;
  z: number; // ground height (levels)
  /** Position at the previous tick (the view draws between the two). */
  px: number;
  py: number;
  pz: number;
  ox: number; // cluster offset from the squad centre
  oy: number;
  fx: number; // facing direction (world space)
  fy: number;
  /** Attacking right now (the view plays the attack animation). */
  attacking: boolean;
  /** Id of the enemy member this one is going for, or 0. */
  targetId: number;
}

export type Order =
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; target: number };

export interface Squad {
  id: number;
  species: string;
  team: number;
  x: number; // squad centre
  y: number;
  path: { x: number; y: number }[];
  order: Order | null;
  members: Member[];
  speed: number;
  /** Shared HP pool of the squad, 0..1 (display only for now: there is no damage yet). */
  hp: number;
}

export class World {
  readonly map: GameMap;
  /** In id order (new squads get higher ids and are appended). */
  readonly squads: Squad[] = [];
  /** In id order. */
  readonly members: Member[] = [];
  readonly squadById = new Map<number, Squad>();
  readonly memberById = new Map<number, Member>();
  /** Ticks run so far. */
  tick = 0;
  nextId = 1;
  readonly rng: Rng;
  private enemyCount = 0;
  private stress: NonNullable<SceneDef['stress']>;

  constructor(scene: SceneDef, seed: number) {
    this.map = scene.map;
    this.rng = new Rng(seed);
    this.stress = scene.stress ?? { player: { x: 20, y: 48 }, enemy: { x: 50, y: 50 } };
    for (const s of scene.squads) this.addSquad(s.species, s.team, s.x, s.y);
  }

  addSquad(species: string, team: number, x: number, y: number): Squad {
    const sq: Squad = {
      id: this.nextId++, species, team, x, y, path: [], order: null, members: [],
      speed: DATA.combat.moveTilesPerSecond,
      // display only until Phase 2 combat: enemies show some fixed HP so the bars can be seen
      hp: team === PLAYER ? 1 : DATA.engine.testEnemyHp[this.enemyCount++ % DATA.engine.testEnemyHp.length],
    };
    const count = squadSize(species);
    const r = DATA.engine.clusterRadiusTiles;
    for (let k = 0; k < count; k++) {
      // spread members evenly around the centre, with a little jitter (loose cluster)
      const a = (k / count) * TAU + this.rng.next() * 0.8;
      const d = count === 1 ? 0 : r * (0.55 + this.rng.next() * 0.45);
      const m: Member = {
        id: this.nextId++, squad: sq,
        x: x + cos(a) * d, y: y + sin(a) * d, z: 0, px: 0, py: 0, pz: 0,
        ox: cos(a) * d, oy: sin(a) * d,
        fx: 0, fy: 1, attacking: false, targetId: 0,
      };
      if (!this.map.walkable(Math.floor(m.x), Math.floor(m.y))) { m.x = x; m.y = y; }
      m.z = this.map.heightAt(m.x, m.y);
      m.px = m.x; m.py = m.y; m.pz = m.z;
      sq.members.push(m);
      this.members.push(m);
      this.memberById.set(m.id, m);
    }
    this.squads.push(sq);
    this.squadById.set(sq.id, sq);
    return sq;
  }

  // ---------- orders (called by applyCommand only) ----------

  /** Move several squads to a point; each gets its own nearby free tile. */
  orderMove(squads: Squad[], x: number, y: number) {
    const used = new Set<number>();
    // nearest squad first; ties by id
    const sorted = [...squads].sort((a, b) => dist2(a.x, a.y, x, y) - dist2(b.x, b.y, x, y) || a.id - b.id);
    const masks = new Map<number, Uint8Array>();
    for (const sq of sorted) {
      const si = Math.floor(sq.x), sj = Math.floor(sq.y);
      const key = sj * this.map.n + si;
      let mask = masks.get(key);
      if (!mask) { mask = reachable(this.map, si, sj); masks.set(key, mask); }
      const dest = nearestReachable(this.map, mask, x, y, used);
      if (!dest) continue;
      used.add(dest.j * this.map.n + dest.i);
      const path = findPath(this.map, si, sj, dest.i, dest.j);
      if (!path) continue;
      // finish at the exact click point when the squad is the one that got the clicked tile
      if (dest.i === Math.floor(x) && dest.j === Math.floor(y) && path.length) path[path.length - 1] = { x, y };
      sq.path = path;
      sq.order = { type: 'move', x: dest.i + 0.5, y: dest.j + 0.5 };
      for (const m of sq.members) m.targetId = 0;
    }
  }

  orderAttack(squads: Squad[], targetId: number) {
    const target = this.squadById.get(targetId);
    if (!target) return;
    for (const sq of squads) {
      if (sq.team === target.team) continue;
      sq.order = { type: 'attack', target: targetId };
      this.repathToTarget(sq, target);
    }
  }

  private repathToTarget(sq: Squad, target: Squad) {
    const si = Math.floor(sq.x), sj = Math.floor(sq.y);
    const mask = reachable(this.map, si, sj);
    const dest = nearestReachable(this.map, mask, target.x, target.y);
    sq.path = dest ? findPath(this.map, si, sj, dest.i, dest.j) ?? [] : [];
  }

  stop(squads: Squad[]) {
    for (const sq of squads) { sq.order = null; sq.path = []; for (const m of sq.members) m.targetId = 0; }
  }

  // ---------- spawning ----------

  /** Adds `count` squads: half for the player near the south-west, half enemy in the east (stress test). */
  spawnMany(count: number) {
    const mine = DATA.stressSpawn.player;
    const theirs = DATA.stressSpawn.enemy;
    const occupied = new Set<number>();
    for (const sq of this.squads) occupied.add(Math.floor(sq.y) * this.map.n + Math.floor(sq.x));
    const ox = this.map.play.x0, oy = this.map.play.y0; // spawn spots are given in play-area coordinates
    const st = this.stress;
    // flood from the walkable tile nearest the player's spot (the spot itself may hold a building or a tree)
    const [bi, bj] = this.nearestWalkable(ox + st.player.x, oy + st.player.y);
    const baseMask = reachable(this.map, bi, bj);
    for (let k = 0; k < count; k++) {
      const team = k % 2 === 0 ? PLAYER : ENEMY;
      const list = team === PLAYER ? mine : theirs;
      const species = list[this.rng.int(list.length)];
      const at = team === PLAYER ? st.player : st.enemy;
      const cx = ox + at.x, cy = oy + at.y;
      const spot = nearestReachable(this.map, baseMask, cx + (this.rng.next() - 0.5) * 6, cy + (this.rng.next() - 0.5) * 6, occupied);
      if (!spot) break;
      occupied.add(spot.j * this.map.n + spot.i);
      this.addSquad(species, team, spot.i + 0.5, spot.j + 0.5);
    }
  }

  /** The walkable tile nearest a tile (ring by ring, rows then columns, so the result is fixed). */
  private nearestWalkable(i0: number, j0: number): [number, number] {
    for (let r = 0; r < this.map.n; r++)
      for (let j = j0 - r; j <= j0 + r; j++)
        for (let i = i0 - r; i <= i0 + r; i++)
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) === r && this.map.walkable(i, j)) return [i, j];
    return [i0, j0];
  }

  // ---------- one tick ----------

  private grid = new Map<number, Member[]>();

  /** Advances the world by one tick (commands for this tick must already be applied). */
  step() {
    for (const m of this.members) { m.px = m.x; m.py = m.y; m.pz = m.z; }
    // spatial grid for separation (cells filled in member id order)
    this.grid.clear();
    const n = this.map.n;
    for (const m of this.members) {
      const k = Math.floor(m.y) * n + Math.floor(m.x);
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = []));
      cell.push(m);
    }
    for (const sq of this.squads) this.stepSquad(sq);
    for (const m of this.members) this.stepMember(m);
    this.tick++;
  }

  private stepSquad(sq: Squad) {
    if (sq.order?.type === 'attack') {
      const t = this.squadById.get(sq.order.target);
      if (!t) { sq.order = null; sq.path = []; }
      else if (len(t.x - sq.x, t.y - sq.y) < 1.6) sq.path = [];
    }
    if (!sq.path.length) {
      if (sq.order?.type === 'move') sq.order = null;
      return;
    }
    let step = sq.speed * DT;
    while (step > 0 && sq.path.length) {
      const p = sq.path[0];
      const dx = p.x - sq.x, dy = p.y - sq.y;
      const d = len(dx, dy);
      if (d <= step) { sq.x = p.x; sq.y = p.y; sq.path.shift(); step -= d; }
      else { sq.x += (dx / d) * step; sq.y += (dy / d) * step; step = 0; }
    }
  }

  private stepMember(m: Member) {
    const sq = m.squad;
    const map = this.map;
    let tx: number, ty: number;
    let attacking = false;
    const order = sq.order;
    const targetSquad = order?.type === 'attack' ? this.squadById.get(order.target) : undefined;

    if (targetSquad && !sq.path.length) {
      // pick the nearest member of the target squad (ties: lowest id, because members are in id order)
      let e = this.memberById.get(m.targetId);
      if (!e || e.squad !== targetSquad) {
        let best: Member | undefined, bd = Infinity;
        for (const c of targetSquad.members) {
          const d = dist2(m.x, m.y, c.x, c.y);
          if (d < bd) { bd = d; best = c; }
        }
        e = best;
        m.targetId = best ? best.id : 0;
      }
      if (e) {
        const reach = DATA.species[sq.species]?.attack === 'ranged' ? DATA.combat.rangeRangedTiles : DATA.combat.rangeMeleeTiles;
        const dx = e.x - m.x, dy = e.y - m.y;
        const d = len(dx, dy);
        if (d <= reach) {
          attacking = true;
          m.fx = dx; m.fy = dy;
          tx = m.x; ty = m.y;
          // the dummy turns to face its attacker
          e.fx = -dx; e.fy = -dy;
        } else {
          tx = e.x - (dx / d) * reach * 0.8;
          ty = e.y - (dy / d) * reach * 0.8;
        }
      } else { tx = m.x; ty = m.y; }
    } else {
      tx = sq.x + m.ox;
      ty = sq.y + m.oy;
      // offset spot inside a wall or on another level: just follow the centre
      const ti = Math.floor(tx), tj = Math.floor(ty);
      const si = Math.floor(sq.x), sj = Math.floor(sq.y);
      if (!map.walkable(ti, tj) || (map.conn(ti, tj) & map.conn(si, sj)) === 0) { tx = sq.x; ty = sq.y; }
    }

    let mx = 0, my = 0;
    const dx = tx - m.x, dy = ty - m.y;
    const dist = len(dx, dy);
    const speed = sq.speed * DATA.engine.catchUpFactor;
    if (dist > 0.03) {
      const s = Math.min(dist, speed * DT);
      mx = (dx / dist) * s;
      my = (dy / dist) * s;
    }

    // separation from nearby members
    const sep = DATA.engine.separationTiles;
    const n = map.n;
    const ci = Math.floor(m.x), cj = Math.floor(m.y);
    let px = 0, py = 0;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const cell = this.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          if (o === m) continue;
          const ex = m.x - o.x, ey = m.y - o.y;
          const d2 = ex * ex + ey * ey;
          if (d2 >= sep * sep) continue;
          const d = Math.sqrt(d2) || 0.001;
          const push = ((sep - d) / sep) * (o.squad === sq ? 1.5 : 1.0);
          px += (ex / d) * push;
          py += (ey / d) * push;
        }
      }
    const pushLen = len(px, py);
    if (pushLen > 0) {
      const ps = Math.min(pushLen, 1) * 1.6 * DT;
      mx += (px / pushLen) * ps;
      my += (py / pushLen) * ps;
    }

    const moved = this.tryMove(m, mx, my);
    if (!attacking && dist > 0.03 && len(moved.x, moved.y) > 0.0005) { m.fx = dx; m.fy = dy; }
    m.z = map.heightAt(m.x, m.y);
    m.attacking = attacking;
  }

  /** Move with sliding along walls and cliffs. Returns the movement actually made. */
  private tryMove(m: Member, dx: number, dy: number): { x: number; y: number } {
    const map = this.map;
    const ok = (x: number, y: number) => {
      const ai = Math.floor(m.x), aj = Math.floor(m.y);
      const bi = Math.floor(x), bj = Math.floor(y);
      if (ai === bi && aj === bj) return true;
      if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
      return map.canStep(ai, aj, bi, bj);
    };
    if (ok(m.x + dx, m.y + dy)) { m.x += dx; m.y += dy; return { x: dx, y: dy }; }
    if (ok(m.x + dx, m.y)) { m.x += dx; return { x: dx, y: 0 }; }
    if (ok(m.x, m.y + dy)) { m.y += dy; return { x: 0, y: dy }; }
    return { x: 0, y: 0 };
  }
}
