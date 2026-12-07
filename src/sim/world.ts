// Squads, members, orders and movement. Renderer-free: views read this state every frame.
import { CONFIG } from '../config';
import type { Building, GameMap } from './map';
import { findPath, nearestReachable, reachable } from './path';
import { mulberry32 } from './rng';
import { ENEMY, PLAYER, type SceneDef } from './scene';

export type AnimName = 'idle' | 'walk' | 'attack';

export interface Member {
  id: number;
  squad: Squad;
  x: number;
  y: number;
  z: number; // ground height (levels)
  ox: number; // cluster offset from the squad centre
  oy: number;
  fx: number; // facing direction (world space)
  fy: number;
  anim: AnimName;
  animTime: number; // seconds into the current animation
  target: Member | null;
}

export type Order =
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; target: Squad };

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
  readonly squads: Squad[] = [];
  readonly members: Member[] = [];
  readonly selected = new Set<Squad>();
  /** A selected building (StarCraft: one at a time, never together with squads). */
  selectedBuilding: Building | null = null;
  private nextId = 1;
  private rnd = mulberry32(99);
  private enemyCount = 0;
  /** Incremented when squads are added, so views can rebuild sprite pools. */
  version = 0;

  constructor(scene: SceneDef) {
    this.map = scene.map;
    for (const s of scene.squads) this.addSquad(s.species, s.team, s.x, s.y);
  }

  addSquad(species: string, team: number, x: number, y: number): Squad {
    const sq: Squad = {
      id: this.nextId++, species, team, x, y, path: [], order: null, members: [],
      speed: CONFIG.units.speed[species] ?? 2.5,
      hp: team === PLAYER ? 1 : CONFIG.testEnemyHp[this.enemyCount++ % CONFIG.testEnemyHp.length],
    };
    const count = CONFIG.units.squadSize[species] ?? 1;
    const r = CONFIG.units.clusterRadius;
    for (let k = 0; k < count; k++) {
      // spread members evenly around the centre, with a little jitter (loose cluster)
      const a = (k / count) * Math.PI * 2 + this.rnd() * 0.8;
      const d = count === 1 ? 0 : r * (0.55 + this.rnd() * 0.45);
      const m: Member = {
        id: this.nextId++, squad: sq,
        x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, z: 0,
        ox: Math.cos(a) * d, oy: Math.sin(a) * d,
        fx: 0, fy: 1, anim: 'idle', animTime: this.rnd() * 2, target: null,
      };
      if (!this.map.walkable(Math.floor(m.x), Math.floor(m.y))) { m.x = x; m.y = y; }
      m.z = this.map.heightAt(m.x, m.y);
      sq.members.push(m);
      this.members.push(m);
    }
    this.squads.push(sq);
    this.version++;
    return sq;
  }

  // ---------- orders ----------

  /** Move several squads to a point; each gets its own nearby free tile. */
  orderMove(squads: Squad[], x: number, y: number) {
    const used = new Set<number>();
    const sorted = [...squads].sort((a, b) => (a.x - x) ** 2 + (a.y - y) ** 2 - ((b.x - x) ** 2 + (b.y - y) ** 2));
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
      for (const m of sq.members) m.target = null;
    }
  }

  orderAttack(squads: Squad[], target: Squad) {
    for (const sq of squads) {
      if (sq.team === target.team) continue;
      sq.order = { type: 'attack', target };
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
    for (const sq of squads) { sq.order = null; sq.path = []; for (const m of sq.members) m.target = null; }
  }

  // ---------- spawning ----------

  /** Adds `count` squads: half yours near the south-west, half enemy in the east. */
  spawnMany(count: number) {
    const mine = ['eevee', 'zigzagoon', 'snorlax'];
    const theirs = ['rattata', 'bidoof', 'kangaskhan'];
    const occupied = new Set<number>();
    for (const sq of this.squads) occupied.add(Math.floor(sq.y) * this.map.n + Math.floor(sq.x));
    const ox = this.map.play.x0, oy = this.map.play.y0; // spawn spots are given in play-area coordinates
    const baseMask = reachable(this.map, ox + 19, oy + 47);
    for (let k = 0; k < count; k++) {
      const team = k % 2 === 0 ? PLAYER : ENEMY;
      const list = team === PLAYER ? mine : theirs;
      const species = list[Math.floor(this.rnd() * list.length)];
      const cx = ox + (team === PLAYER ? 20 : 50);
      const cy = oy + (team === PLAYER ? 48 : 50);
      const spot = nearestReachable(this.map, baseMask, cx + (this.rnd() - 0.5) * 6, cy + (this.rnd() - 0.5) * 6, occupied);
      if (!spot) break;
      occupied.add(spot.j * this.map.n + spot.i);
      this.addSquad(species, team, spot.i + 0.5, spot.j + 0.5);
    }
  }

  // ---------- update ----------

  private grid = new Map<number, Member[]>();

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    // spatial grid for separation
    this.grid.clear();
    const n = this.map.n;
    for (const m of this.members) {
      const k = Math.floor(m.y) * n + Math.floor(m.x);
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = []));
      cell.push(m);
    }
    for (const sq of this.squads) this.updateSquad(sq, dt);
    for (const m of this.members) this.updateMember(m, dt);
  }

  private updateSquad(sq: Squad, dt: number) {
    if (sq.order?.type === 'attack') {
      const t = sq.order.target;
      const d = Math.hypot(t.x - sq.x, t.y - sq.y);
      if (d < 1.6) sq.path = [];
    }
    if (!sq.path.length) {
      if (sq.order?.type === 'move') sq.order = null;
      return;
    }
    let step = sq.speed * dt;
    while (step > 0 && sq.path.length) {
      const p = sq.path[0];
      const dx = p.x - sq.x, dy = p.y - sq.y;
      const d = Math.hypot(dx, dy);
      if (d <= step) { sq.x = p.x; sq.y = p.y; sq.path.shift(); step -= d; }
      else { sq.x += (dx / d) * step; sq.y += (dy / d) * step; step = 0; }
    }
  }

  private updateMember(m: Member, dt: number) {
    const sq = m.squad;
    const map = this.map;
    let tx: number, ty: number;
    let attacking = false;
    const order = sq.order;

    if (order?.type === 'attack' && !sq.path.length) {
      // pick the nearest member of the target squad
      if (!m.target || m.target.squad !== order.target) {
        let best: Member | null = null, bd = Infinity;
        for (const e of order.target.members) {
          const d = (e.x - m.x) ** 2 + (e.y - m.y) ** 2;
          if (d < bd) { bd = d; best = e; }
        }
        m.target = best;
      }
      const e = m.target!;
      const dx = e.x - m.x, dy = e.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d <= CONFIG.units.attackRange) {
        attacking = true;
        m.fx = dx; m.fy = dy;
        tx = m.x; ty = m.y;
        // the dummy turns to face its attacker
        e.fx = -dx; e.fy = -dy;
      } else {
        tx = e.x - (dx / d) * CONFIG.units.attackRange * 0.8;
        ty = e.y - (dy / d) * CONFIG.units.attackRange * 0.8;
      }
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
    const dist = Math.hypot(dx, dy);
    const speed = sq.speed * CONFIG.units.catchUpFactor;
    if (dist > 0.03) {
      const s = Math.min(dist, speed * dt);
      mx = (dx / dist) * s;
      my = (dy / dist) * s;
    }

    // separation from nearby members
    const sep = CONFIG.units.separation;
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
    const pushLen = Math.hypot(px, py);
    if (pushLen > 0) {
      const ps = Math.min(pushLen, 1) * 1.6 * dt;
      mx += (px / pushLen) * ps;
      my += (py / pushLen) * ps;
    }

    const moved = this.tryMove(m, mx, my);
    const movedDist = Math.hypot(moved.x, moved.y);
    if (!attacking && dist > 0.03 && movedDist > 0.0005) { m.fx = dx; m.fy = dy; }
    m.z = map.heightAt(m.x, m.y);

    const next: AnimName = attacking ? 'attack' : movedDist > sq.speed * dt * 0.25 ? 'walk' : 'idle';
    if (next !== m.anim) { m.anim = next; m.animTime = 0; }
    else m.animTime += dt * (next === 'walk' ? Math.max(0.6, sq.speed * CONFIG.units.walkAnimRate) : 1);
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
