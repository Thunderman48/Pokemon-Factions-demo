// Squads, members, orders, movement and combat: the deterministic game simulation. It runs on a fixed tick
// (TICK_RATE) and only changes through commands (src/sim/commands.ts). Renderer-free; views read this
// state and smooth between the previous and current tick (px/py/pz). Orders and targets hold ids, never
// object references, and everything is iterated in id order, so every browser gets the same result.
// Combat follows wiki/Combat.md with its placeholder numbers (src/data/combat.json) and the owner's
// answers of 2026-12-07 (see plans and REPORT.md → Demo Phase 2).
import { attackTiming, canAttack, DATA, squadSets, squadSize, type SquadSet } from '../data';
import { cos, dist2, len, sin, TAU } from './fmath';
import type { GameMap } from './map';
import { findPath, lineWalkable, nearestReachable, reachableCached } from './path';
import { Rng } from './rng';
import { SightField } from './sight';
import { ENEMY, PLAYER, type SceneDef } from './scene';

/** Ticks per second. */
export const TICK_RATE = DATA.engine.tickRate;
/** Seconds per tick. */
export const DT = 1 / TICK_RATE;
const C = DATA.combat;
const E = DATA.engine;
/** More than two members can move in one tick, each (walking at the catch-up speed and pushed apart): the slack in
 *  World.inReachOf's quick test. */
/** The Formation cohesion's most turn a tick (engine.formationTurnDeg). */
const TURN_COS = cos((E.formationTurnDeg * TAU) / 360), TURN_SIN = sin((E.formationTurnDeg * TAU) / 360);
const BOX_SLACK = 2 * (C.moveTilesPerSecond * DATA.engine.catchUpFactor + 1.6) * DT + 0.05;
/** Ticks between two attacks of one member (placeholder: 1 attack a second). */
export const ATTACK_INTERVAL = Math.round(TICK_RATE / C.attacksPerSecond);

export interface Member {
  id: number;
  squad: Squad;
  /** Its place in the squad's formation (squad.slots). */
  slot: number;
  x: number;
  y: number;
  z: number; // ground height (levels)
  /** Position at the previous tick (the view draws between the two). */
  px: number;
  py: number;
  pz: number;
  fx: number; // facing direction (world space)
  fy: number;
  /** Id of the enemy member this one is going for, or 0. */
  targetId: number;
  /** Ticks until it may start its next attack. */
  cooldown: number;
  /** Tick its current attack started (-1: none). The view plays the attack animation from here. */
  atkStart: number;
  /** Attack animation speed-up, when the animation is longer than the attack interval (1 = normal). */
  atkScale: number;
  /** Tick its pending hit lands or its shot leaves (-1: none), and at whom. */
  hitTick: number;
  hitMemberId: number;
  hitSquadId: number;
  /** Its own short path, when the straight line to where it's going is blocked (a hill, a cliff corner). */
  nav: { x: number; y: number }[];
  /** Ticks it has been more than recallFarTiles' walk from its squad's centre (owner, 2026-12-12): it walks back,
   *  and after recallAfterSec it is recalled and sent out at its place. 0: near. */
  farTicks: number;
  /** Its own offset from the squad centre (world axes) in the Area cohesion: kept while the squad walks. */
  ox: number;
  oy: number;
}

export type Order =
  /** Move: fights enemies met on the way, then carries on (owner, 2026-12-08). */
  | { type: 'move'; x: number; y: number }
  /** Move only: ignores enemies (owner, 2026-12-08: the G order). */
  | { type: 'moveOnly'; x: number; y: number }
  | { type: 'attack'; target: number }
  | { type: 'attackMove'; x: number; y: number }
  | { type: 'patrol'; ax: number; ay: number; bx: number; by: number; leg: 0 | 1 }
  | { type: 'hold' }
  | { type: 'attackList'; targets: number[] };

export interface Squad {
  id: number;
  species: string;
  team: number;
  x: number; // squad centre
  y: number;
  path: { x: number; y: number }[];
  order: Order | null;
  members: Member[];
  /** Formation offsets from the centre, one per member slot. */
  slots: { ox: number; oy: number }[];
  speed: number;
  /** Shared HP pool, in HP points; members = ceil(hp / member HP). */
  hp: number;
  maxHp: number;
  /** The enemy squad it is fighting now (from its order or found on its own), or 0. */
  engaged: number;
  /** Next tick it may re-plan its path to the target. */
  repathAt: number;
  /** Reinforce (owner, 2026-12-09): heals a little every second. A press heals until `healUntil` (5 s more per
   *  press); the toggle (a double-tap) keeps healing whenever the squad is hurt, until it is turned off.
   *  `reinforceNext`: the tick of the next one-second heal. */
  healUntil: number;
  reinforceToggle: boolean;
  reinforceNext: number;
  /** No member comes back before this tick (owner, 2026-12-11: a short wait after a faint or a revive). */
  reviveReadyTick: number;
  /** Army movement (owner, 2026-12-11). `body`: radius of the squad's formation in tiles (its slots plus half the
   *  member spacing); squads keep the squad gap between bodies. `group`: the group move it last got (0: none);
   *  `arrive`: how near its place counts as there when it is blocked (grows with the group). Stuck check: every
   *  stuckTicks of walking it compares where it is with where it was (`wx, wy`); `stuck` counts the ticks of the
   *  window and `stuckHits` the windows in a row with too little progress. */
  body: number;
  group: number;
  arrive: number;
  stuck: number;
  stuckHits: number;
  wx: number;
  wy: number;
  /** Ticks left in which it may still settle apart from a team-mate it overlaps, after it stops or is bumped
   *  (owner, 2026-12-12: squads settle once, then stand still; no shoving forever where they don't fit). */
  settle: number;
  /** Which way the squad faces (unit vector; owner, 2026-12-12: the Formation cohesion turns its places to it), and
   *  how far its centre moved this tick. */
  fx: number;
  fy: number;
  vx: number;
  vy: number;
  /** Members recalled for being too far away (owner, 2026-12-12), in their balls until tick `at`, when they are sent
   *  out at their place. They are still members for the HP pool. */
  away: { slot: number; at: number; cooldown: number }[];
}

/** Match settings the Dev Mode trials change through a sandbox command (hashed, so they stay in sync). */
export interface DevSettings {
  squadSet: SquadSet;
  reviveCooldownSec: number;
  /** Army movement trials (owner, 2026-12-11): how a group move places squads, which squads movers may push,
   *  the spacing between a squad's members and the gap between squads (tiles). */
  groupMove: 'sc2' | 'coh';
  pushing: 'idle' | 'fighting';
  memberSpacing: number;
  squadGap: number;
  /** Trees (owner, 2026-12-12): walk speed share on a tree tile, the sight a tree tile costs from inside a forest
   *  (tiles), and the trunk's radius (tiles) that units walk round. */
  treeSpeed: number;
  forestSight: number;
  trunkSize: number;
  /** How a squad stays together (owner, 2026-12-12): turning formation places (Company of Heroes), anywhere inside
   *  its area (Dawn of War), or a loose herd that follows the centre. */
  cohesion: 'formation' | 'area' | 'herd';
  /** How melee members duel (owner, 2026-12-12): see World.meleeSpot. */
  duelStyle: DuelStyle;
}
export type DuelStyle = 'front' | 'line' | 'free' | 'circle' | 'light';
const DUEL_STYLES: DuelStyle[] = ['front', 'line', 'free', 'circle', 'light'];
export type DevKey = keyof DevSettings;
export const defaultDevSettings = (): DevSettings => ({
  squadSet: 'default', reviveCooldownSec: C.reviveCooldownSec,
  groupMove: 'sc2', pushing: 'idle', memberSpacing: E.memberSpacingTiles, squadGap: E.squadGapTiles,
  treeSpeed: E.treeSpeedShare, forestSight: E.forestSightTiles, trunkSize: E.trunkTiles, cohesion: 'formation', duelStyle: 'front',
});

export interface Projectile {
  id: number;
  team: number;
  x: number; y: number; z: number;
  px: number; py: number; pz: number;
  /** The member it homes in on, and that member's squad. */
  targetId: number;
  squadId: number;
  damage: number;
  crit: boolean;
  /** The member that fired it and its species (they decide the look and the hit's source). */
  srcId: number;
  species: string;
}

/** What happened in a tick, for effects in the view (not part of the game state). */
export type SimEvent =
  /** A hit landed. The attacker fields are for the view's effects (0 / '' when there's no attacker, e.g. the sandbox). */
  | { t: 'hit'; squadId: number; memberId: number; x: number; y: number; z: number; damage: number; crit: boolean; attackerId: number; attackerSpecies: string; ax: number; ay: number; az: number; ranged: boolean }
  /** A ranged member fired a projectile (for the view's charge flash and projectile look). */
  | { t: 'fire'; projectileId: number; memberId: number; species: string; x: number; y: number; z: number; fx: number; fy: number }
  /** A ranged member fired an instant beam at a target member (beam mode). */
  | { t: 'beam'; memberId: number; species: string; x: number; y: number; z: number; fx: number; fy: number; targetId: number; tx: number; ty: number; tz: number }
  | { t: 'faint'; species: string; team: number; memberId: number; x: number; y: number; z: number; fx: number; fy: number }
  | { t: 'sendOut'; squadId: number; memberId: number }
  /** A member too far from its squad goes back into its ball (owner, 2026-12-12); it is sent out again later. */
  | { t: 'recallFar'; species: string; team: number; memberId: number; x: number; y: number; z: number; fx: number; fy: number }
  | { t: 'blast'; x: number; y: number; z: number; radius: number };

/** Who made a hit, for the view's effects only. */
export interface HitSource { id: number; species: string; x: number; y: number; z: number; ranged: boolean }

export interface TeamState { res: [number, number, number]; tier: number }

/** Damage of one normal attack before Defense, and after it (wiki/Combat.md: Attack ÷ 5, then × 100 / (100 + Defense)). */
export const attackDamage = (attack: number) => attack / 5;
export const damageTaken = (damage: number, defense: number) => (damage * 100) / (100 + defense);

export class World {
  readonly map: GameMap;
  /** In id order (new squads get higher ids and are appended). */
  readonly squads: Squad[] = [];
  /** In id order. */
  readonly members: Member[] = [];
  readonly projectiles: Projectile[] = [];
  readonly squadById = new Map<number, Squad>();
  readonly memberById = new Map<number, Member>();
  /** Critical hit chance (combat.json; tests can raise it to check crits stay in sync). */
  critChance = C.critChance;
  readonly teams: TeamState[] = [{ res: [0, 0, 0], tier: 1 }, { res: [0, 0, 0], tier: 1 }];
  /** Effects since the view last took them (not hashed: the view drains this). */
  events: SimEvent[] = [];
  /** Ticks run so far. */
  tick = 0;
  nextId = 1;
  /** Id for the next group move (squads of one move share it, for arriving together). */
  nextGroup = 1;
  readonly rng: Rng;
  private stress: NonNullable<SceneDef['stress']>;
  private pendingHits: { squadId: number; memberId: number; damage: number; crit: boolean; x: number; y: number; src: HitSource | null }[] = [];
  /** Dev Mode trials (match settings, changed by a sandbox command; a Reset keeps them). */
  readonly dev: DevSettings = defaultDevSettings();

  constructor(private scene: SceneDef, seed: number) {
    this.map = scene.map;
    // the map is final once a match starts: cliff cuts (used by every move since 2026-12-12) are looked up
    this.map.freezeCuts();
    this.rng = new Rng(seed);
    this.stress = scene.stress ?? { player: { x: 20, y: 48 }, enemy: { x: 50, y: 50 } };
    for (const s of scene.squads) this.addSquad(s.species, s.team, s.x, s.y);
  }

  /** Back to the scene's start (sandbox Reset). The random generator carries on, so a reset is still in step. */
  reset() {
    for (const m of [...this.members]) this.memberById.delete(m.id);
    this.squads.length = 0; this.members.length = 0; this.projectiles.length = 0;
    this.squadById.clear(); this.memberById.clear(); this.pendingHits = []; this.sightFields.clear();
    for (const t of this.teams) { t.res = [0, 0, 0]; t.tier = 1; }
    for (const s of this.scene.squads) this.addSquad(s.species, s.team, s.x, s.y);
  }

  addSquad(species: string, team: number, x: number, y: number): Squad {
    const count = squadSize(species, this.dev.squadSet);
    const sq: Squad = {
      id: this.nextId++, species, team, x, y, path: [], order: null, members: [], slots: [],
      speed: C.moveTilesPerSecond, hp: count * C.memberHp, maxHp: count * C.memberHp,
      engaged: 0, repathAt: 0, healUntil: -1, reinforceToggle: false, reinforceNext: 0, reviveReadyTick: 0,
      body: 0, group: 0, arrive: E.arriveBaseTiles, stuck: 0, stuckHits: 0, wx: x, wy: y, settle: E.settleTicks, fx: 0, fy: 1, vx: 0, vy: 0, away: [],
    };
    this.setSlots(sq, count);
    for (let k = 0; k < count; k++) this.addMember(sq, k, x + sq.slots[k].ox, y + sq.slots[k].oy);
    this.squads.push(sq);
    this.squadById.set(sq.id, sq);
    return sq;
  }

  /** Formation offsets for a squad of `count` (owner, 2026-12-11: spread out, not a clump): members stand the member
   *  spacing apart. Up to 6: one ring whose neighbours are that far apart; more (the trial of 15 or 20): one in the
   *  middle, then rings of 6, 12, 18… Each place gets a little jitter so squads don't look stamped out. */
  private makeSlots(count: number): { ox: number; oy: number }[] {
    const s = this.dev.memberSpacing, slots: { ox: number; oy: number }[] = [];
    const jit = () => (this.rng.next() - 0.5) * s * 0.2;
    if (count === 1) return [{ ox: 0, oy: 0 }];
    if (count <= 6) {
      const r = s / (2 * sin(TAU / (2 * count))), turn = this.rng.next() * TAU;
      for (let k = 0; k < count; k++) { const a = turn + (k / count) * TAU; slots.push({ ox: cos(a) * r + jit(), oy: sin(a) * r + jit() }); }
      return slots;
    }
    slots.push({ ox: jit(), oy: jit() });
    for (let ring = 1; slots.length < count; ring++) {
      const n = Math.min(6 * ring, count - slots.length), turn = this.rng.next();
      for (let k = 0; k < n; k++) {
        const a = ((k + turn) / n) * TAU;
        slots.push({ ox: cos(a) * s * ring + jit(), oy: sin(a) * s * ring + jit() });
      }
    }
    return slots;
  }

  /** New formation places for a squad, and its body radius from them. */
  private setSlots(sq: Squad, count: number) {
    sq.slots = this.makeSlots(count);
    let r = 0;
    for (const q of sq.slots) r = Math.max(r, len(q.ox, q.oy));
    sq.body = r + this.dev.memberSpacing / 2;
  }

  /** Dev Mode trial settings (sandbox command). A new squad-size set resizes every squad at once, keeping its
   *  HP percentage, the way the wiki has evolving work (wiki/Units-and-Skills.md). */
  setDev(key: string, value: number | string) {
    const d = this.dev;
    if (key === 'groupMove' && (value === 'sc2' || value === 'coh')) d.groupMove = value;
    else if (key === 'cohesion' && (value === 'formation' || value === 'area' || value === 'herd')) d.cohesion = value;
    else if (key === 'duelStyle' && (DUEL_STYLES as string[]).includes(value as string)) d.duelStyle = value as DuelStyle;
    else if (key === 'pushing' && (value === 'idle' || value === 'fighting')) d.pushing = value;
    else if ((key === 'memberSpacing' || key === 'squadGap') && typeof value === 'number' && value >= 0.2 && value <= 4) {
      if (d[key] === value) return;
      d[key] = value;
      // new formations at the new spacing; members keep their places' numbers
      if (key === 'memberSpacing') for (const sq of this.squads) this.setSlots(sq, sq.slots.length);
    } else if (key === 'treeSpeed' && typeof value === 'number' && value >= 0.1 && value <= 1) d.treeSpeed = value;
    else if (key === 'forestSight' && typeof value === 'number' && value >= 1 && value <= 8) d.forestSight = value;
    else if (key === 'trunkSize' && typeof value === 'number' && value >= 0 && value <= 0.45) d.trunkSize = value;
    else if (key === 'squadSet' && typeof value === 'string' && (squadSets() as string[]).includes(value)) {
      if (this.dev.squadSet === value) return;
      this.dev.squadSet = value as SquadSet;
      for (const sq of [...this.squads]) this.resize(sq, squadSize(sq.species, this.dev.squadSet));
    } else if (key === 'reviveCooldownSec' && typeof value === 'number' && value >= 0 && value <= 10) this.dev.reviveCooldownSec = value;
  }

  private resize(sq: Squad, count: number) {
    const frac = sq.hp / sq.maxHp;
    sq.maxHp = count * C.memberHp;
    sq.hp = sq.maxHp * frac;
    this.setSlots(sq, count);
    sq.away = []; // recalled members come back with the others below
    const alive = Math.min(count, Math.ceil(sq.hp / C.memberHp));
    // the extra members go back to their balls; the kept ones take the first places
    while (sq.members.length > alive) this.faint(sq.members[sq.members.length - 1]);
    sq.members.forEach((m, k) => { m.slot = k; });
    sq.reviveReadyTick = 0;
    while (sq.members.length < alive) this.reviveOne(sq);
  }

  private addMember(sq: Squad, slot: number, x: number, y: number): Member {
    const m: Member = {
      id: this.nextId++, squad: sq, slot, x, y, z: 0, px: 0, py: 0, pz: 0, fx: 0, fy: 1, targetId: 0,
      cooldown: 0, atkStart: -1, atkScale: 1, hitTick: -1, hitMemberId: 0, hitSquadId: 0, nav: [], farTicks: 0, ox: x - sq.x, oy: y - sq.y,
    };
    // a place in a wall, on another level or behind a cliff from the centre: it starts at the centre
    const [ti, tj] = this.map.tileAt(m.x, m.y), [ci, cj] = this.map.tileAt(sq.x, sq.y);
    if (!this.map.walkable(ti, tj) || (this.map.conn(ti, tj) & this.map.conn(ci, cj)) === 0 || !lineWalkable(this.map, sq.x, sq.y, m.x, m.y, 0)) { m.x = sq.x; m.y = sq.y; }
    m.z = this.map.heightAt(m.x, m.y);
    m.px = m.x; m.py = m.y; m.pz = m.z;
    sq.members.push(m);
    sq.members.sort((a, b) => a.id - b.id);
    // keep world.members in id order: a new member always has the highest id
    this.members.push(m);
    this.memberById.set(m.id, m);
    return m;
  }

  // ---------- orders (called by applyCommand only) ----------

  /** Group moves (owner, 2026-12-11: an army over a wide area, not a ball). Works out each squad's own place for
   *  the group, by the Dev Mode choice, and paths it there:
   *  - StarCraft II: a group spread wider than the magic box that is sent outside its own area keeps its shape
   *    (squeezed if very wide); otherwise the squads gather round the click in rings, a squad gap apart;
   *  - Company of Heroes: rows across the way the group moves, wider than deep, front squads in front.
   *  A single squad goes to the exact point. */
  private pathTo(squads: Squad[], x: number, y: number, set: (sq: Squad, dest: { x: number; y: number }) => void, fresh = true) {
    const n = squads.length;
    if (!n) return;
    const places = n === 1 ? new Map([[squads[0].id, { x, y }]]) : this.legalPlaces(squads, x, y, this.groupPlaces(squads, x, y));
    const group = n > 1 ? this.nextGroup++ : 0;
    const arrive = E.arriveBaseTiles + (n > 1 ? E.arrivePerSqrtSquad * Math.sqrt(n) : 0);
    const used = new Set<number>();
    const masks = new Map<number, Uint8Array>();
    // squads in id order (places are already decided, so the order only settles who gets a shared tile)
    for (const sq of [...squads].sort((a, b) => a.id - b.id)) {
      const want = places.get(sq.id)!;
      const [si, sj] = this.map.tileAt(sq.x, sq.y);
      const key = sj * this.map.n + si;
      let mask = masks.get(key);
      if (!mask) { mask = reachableCached(this.map, si, sj); masks.set(key, mask); }
      // its place, if it can get there; else the nearest tile it can reach that no other squad took
      const [wi, wj] = this.map.tileAt(want.x, want.y), wk = wj * this.map.n + wi;
      let dest: { x: number; y: number }, di: number, dj: number;
      if (this.map.inside(wi, wj) && mask[wk] && (n > 1 || !used.has(wk))) { dest = want; di = wi; dj = wj; }
      else {
        const t = nearestReachable(this.map, mask, want.x, want.y, used);
        if (!t) continue;
        dest = { x: t.i + 0.5, y: t.j + 0.5 }; di = t.i; dj = t.j;
      }
      used.add(dj * this.map.n + di);
      const path = findPath(this.map, si, sj, di, dj, this.treeCost());
      if (!path) continue;
      if (path.length) path[path.length - 1] = { x: dest.x, y: dest.y };
      sq.path = path;
      if (fresh) { sq.group = group; sq.arrive = arrive; }
      sq.stuck = 0; sq.stuckHits = 0; sq.wx = sq.x; sq.wy = sq.y;
      set(sq, dest);
    }
  }

  /** Each squad's place in a group move (see pathTo). Deterministic: sorts break ties by id. */
  private groupPlaces(squads: Squad[], x: number, y: number): Map<number, { x: number; y: number }> {
    const n = squads.length, out = new Map<number, { x: number; y: number }>();
    let cx = 0, cy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, body = 0;
    for (const sq of squads) {
      cx += sq.x; cy += sq.y; body = Math.max(body, sq.body);
      x0 = Math.min(x0, sq.x); y0 = Math.min(y0, sq.y); x1 = Math.max(x1, sq.x); y1 = Math.max(y1, sq.y);
    }
    cx /= n; cy /= n;
    const step = 2 * body + this.dev.squadGap;
    if (this.dev.groupMove === 'coh') {
      // rows across the move direction (Company of Heroes)
      let ux = x - cx, uy = y - cy;
      const l = len(ux, uy);
      if (l < 0.001) { ux = 0; uy = 1; } else { ux /= l; uy /= l; }
      const vx = -uy, vy = ux;
      const cols = Math.min(n, Math.ceil(Math.sqrt(n * E.blockAspect)));
      // front squads (furthest along the move) take the front row; inside a row, left to right
      const along = [...squads].sort((a, b) => (b.x * ux + b.y * uy) - (a.x * ux + a.y * uy) || a.id - b.id);
      for (let r = 0; r * cols < n; r++) {
        const row = along.slice(r * cols, r * cols + cols).sort((a, b) => (a.x * vx + a.y * vy) - (b.x * vx + b.y * vy) || a.id - b.id);
        row.forEach((sq, c) => {
          const o = (c - (row.length - 1) / 2) * step;
          out.set(sq.id, { x: x + vx * o - ux * r * step, y: y + vy * o - uy * r * step });
        });
      }
      return this.relaxPlaces(squads, out);
    }
    // StarCraft II: the magic box
    const spread = Math.max(x1 - x0, y1 - y0);
    const outside = x < x0 || x > x1 || y < y0 || y > y1;
    if (spread > E.magicBoxMinTiles && outside) {
      const k = Math.min(1, E.magicBoxMaxTiles / spread);
      for (const sq of squads) out.set(sq.id, { x: x + (sq.x - cx) * k, y: y + (sq.y - cy) * k });
      // squads standing closer than their bodies and the gap are spread to it first, so they don't shove there
      return this.relaxPlaces(squads, out);
    }
    // rings round the click, a squad gap apart: 1 in the middle, then 6, 12, …; nearest squads choose first
    const spots: { x: number; y: number }[] = [{ x, y }];
    for (let ring = 1; spots.length < n; ring++) {
      const m = 6 * ring;
      for (let k = 0; k < m; k++) { const a = (k / m) * TAU; spots.push({ x: x + cos(a) * step * ring, y: y + sin(a) * step * ring }); }
    }
    spots.length = n;
    // each squad takes the ring place in the same part of the group as it stands now (owner, 2026-12-12: no
    // crossing): squads and places are matched by their offsets from their own centre, scaled to the same size,
    // closest pairs first (Company of Heroes keeps squads' relative order the same way)
    const rms = (pts: { x: number; y: number }[], ox: number, oy: number) => Math.sqrt(pts.reduce((a, p) => a + dist2(p.x, p.y, ox, oy), 0) / pts.length) || 1;
    const ks = 1 / rms(squads, cx, cy), kp = 1 / rms(spots, x, y);
    const pairs: [number, number, number][] = [];
    squads.forEach((sq, a) => spots.forEach((p, b) => pairs.push([dist2((sq.x - cx) * ks, (sq.y - cy) * ks, (p.x - x) * kp, (p.y - y) * kp), a, b])));
    pairs.sort((p, q) => p[0] - q[0] || squads[p[1]].id - squads[q[1]].id || p[2] - q[2]);
    const done = new Set<number>(), taken = new Set<number>();
    for (const [, a, b] of pairs) {
      if (done.has(a) || taken.has(b)) continue;
      done.add(a); taken.add(b);
      out.set(squads[a].id, spots[b]);
    }
    return out;
  }

  /** Group-move places made legal (owner, 2026-12-12: squads piled up where their places were in a wall): nearest
   *  the click first, each keeps its place if the squad can reach it, its body fits there, and it is its body and
   *  the squad gap from the places already kept; else it takes the nearest point (half-tile steps, ring by ring)
   *  that is. So every squad has its own free spot on open ground near the group's shape. */
  private legalPlaces(squads: Squad[], x: number, y: number, places: Map<number, { x: number; y: number }>) {
    const map = this.map, gap = this.dev.squadGap;
    const first = [...squads].sort((a, b) => a.id - b.id)[0];
    const [fi, fj] = map.tileAt(first.x, first.y);
    const mask = reachableCached(map, fi, fj);
    const order = [...squads].sort((a, b) => {
      const pa = places.get(a.id)!, pb = places.get(b.id)!;
      return dist2(pa.x, pa.y, x, y) - dist2(pb.x, pb.y, x, y) || a.id - b.id;
    });
    const kept: { x: number; y: number; body: number }[] = [];
    const fits = (sq: Squad, px: number, py: number) => {
      const [i, j] = map.tileAt(px, py);
      if (!map.inside(i, j) || !mask[j * map.n + i]) return false;
      for (const k of kept) { const need = k.body + sq.body + gap; if (dist2(px, py, k.x, k.y) < need * need * 0.98) return false; }
      // room for the body: points round it on the same ground
      const c = map.conn(i, j), r = Math.min(sq.body, 0.6);
      for (let a = 0; a < 8; a++) {
        const [ti, tj] = map.tileAt(px + cos((a / 8) * TAU) * r, py + sin((a / 8) * TAU) * r);
        if (!map.walkable(ti, tj) || (map.conn(ti, tj) & c) === 0) return false;
      }
      return true;
    };
    const out = new Map<number, { x: number; y: number }>();
    for (const sq of order) {
      const want = places.get(sq.id)!;
      let got: { x: number; y: number } | null = fits(sq, want.x, want.y) ? want : null;
      for (let ring = 1; !got && ring <= 24; ring++) {
        let bd = Infinity;
        for (let b = -ring; b <= ring; b++)
          for (let a = -ring; a <= ring; a++) {
            if (Math.max(Math.abs(a), Math.abs(b)) !== ring) continue;
            const px = want.x + a * 0.5, py = want.y + b * 0.5;
            if (!fits(sq, px, py)) continue;
            const d = dist2(px, py, want.x, want.y);
            if (d < bd) { bd = d; got = { x: px, y: py }; }
          }
      }
      const p = got ?? want;
      kept.push({ x: p.x, y: p.y, body: sq.body });
      out.set(sq.id, p);
    }
    return out;
  }

  /** Places of a group move pushed apart until every two are their bodies and the squad gap apart (a few rounds,
   *  pairs in id order), so the squads arrive spread and don't shove each other into place. */
  private relaxPlaces(squads: Squad[], places: Map<number, { x: number; y: number }>) {
    const list = [...squads].sort((a, b) => a.id - b.id);
    const pts = list.map((sq) => ({ ...places.get(sq.id)! }));
    for (let round = 0; round < 12; round++) {
      let moved = false;
      for (let a = 0; a < list.length; a++)
        for (let b = a + 1; b < list.length; b++) {
          const need = list[a].body + list[b].body + this.dev.squadGap;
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
    const out = new Map<number, { x: number; y: number }>();
    list.forEach((sq, k) => out.set(sq.id, pts[k]));
    return out;
  }

  private clearFight(sq: Squad) {
    sq.engaged = 0;
    for (const m of sq.members) m.targetId = 0;
  }

  /** Move: walks to a point and fights enemies met on the way (owner, 2026-12-08). */
  orderMove(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    this.pathTo(squads, x, y, (sq, d) => { sq.order = { type: 'move', x: d.x, y: d.y }; });
  }

  /** Move only: ignores enemies on the way (StarCraft's move; owner, 2026-12-08). */
  orderMoveOnly(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    this.pathTo(squads, x, y, (sq, d) => { sq.order = { type: 'moveOnly', x: d.x, y: d.y }; });
  }

  /** Attack-move: walk to a point, fighting every enemy met on the way (StarCraft A + ground). */
  orderAttackMove(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    this.pathTo(squads, x, y, (sq, d) => { sq.order = { type: 'attackMove', x: d.x, y: d.y }; });
  }

  /** Patrol between where the squad stands and a point, fighting enemies met on the way. */
  orderPatrol(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    const from = new Map(squads.map((s) => [s.id, { x: s.x, y: s.y }]));
    this.pathTo(squads, x, y, (sq, d) => { const a = from.get(sq.id)!; sq.order = { type: 'patrol', ax: a.x, ay: a.y, bx: d.x, by: d.y, leg: 1 }; });
  }

  /** Hold position: never moves, attacks what comes in reach. */
  orderHold(squads: Squad[]) {
    for (const sq of squads) { sq.order = { type: 'hold' }; sq.path = []; this.clearFight(sq); }
  }

  orderAttack(squads: Squad[], targetId: number) {
    const target = this.squadById.get(targetId);
    if (!target) return;
    for (const sq of squads) {
      if (sq.team === target.team || !canAttack(sq.species)) continue;
      sq.order = { type: 'attack', target: targetId };
      sq.engaged = targetId;
      this.repathToTarget(sq, target);
    }
  }

  /** Box attack: every enemy squad in a list, nearest first, then stop (owner, 2026-12-07). */
  orderAttackList(squads: Squad[], targets: number[]) {
    for (const sq of squads) {
      const list = targets.filter((id) => { const t = this.squadById.get(id); return t && t.team !== sq.team; });
      if (!list.length || !canAttack(sq.species)) continue;
      sq.order = { type: 'attackList', targets: list };
      sq.engaged = 0;
    }
  }

  stop(squads: Squad[]) {
    for (const sq of squads) { sq.order = null; sq.path = []; this.clearFight(sq); }
  }

  /** Reinforce, one press (owner, 2026-12-09): heals every second for the reinforce time (5 s, 5% of max HP in
   *  all); another press adds the same again. It doesn't touch the toggle. */
  reinforce(squads: Squad[]) {
    const span = Math.round(C.reinforceSeconds * TICK_RATE);
    for (const sq of squads) {
      if (!this.healing(sq)) sq.reinforceNext = this.tick + TICK_RATE;
      sq.healUntil = Math.max(sq.healUntil, this.tick) + span;
    }
  }

  /** Reinforce, double-tap: turns the repeat on or off. While on, the squad heals every second whenever it is
   *  hurt, and stays on at full HP (owner, 2026-12-09: it doesn't turn itself off). */
  reinforceToggle(squads: Squad[]) {
    for (const sq of squads) {
      sq.healUntil = -1; // the press that began the double-tap doesn't count
      sq.reinforceToggle = !sq.reinforceToggle;
      if (sq.reinforceToggle) sq.reinforceNext = this.tick + TICK_RATE;
    }
  }

  /** Is the squad healing now (a press in progress, or the repeat on and the squad hurt)? */
  healing(sq: Squad): boolean {
    return this.tick <= sq.healUntil || (sq.reinforceToggle && sq.hp < sq.maxHp);
  }

  private repathToTarget(sq: Squad, target: Squad) {
    const [si, sj] = this.map.tileAt(sq.x, sq.y);
    const mask = reachableCached(this.map, si, sj);
    const dest = nearestReachable(this.map, mask, target.x, target.y);
    sq.path = dest ? findPath(this.map, si, sj, dest.i, dest.j, this.treeCost()) ?? [] : [];
    sq.repathAt = this.tick + DATA.engine.repathTicks;
  }

  // ---------- HP ----------

  /** Damage to a squad's shared HP. Members faint as it drops past each member's line, the hit one first. */
  damage(sq: Squad, amount: number, hitMemberId: number, hx: number, hy: number, crit = false, src: HitSource | null = null) {
    if (!this.squadById.has(sq.id) || amount <= 0) return;
    const hit = this.memberById.get(hitMemberId);
    const at = hit && hit.squad === sq ? hit : null;
    this.events.push({
      t: 'hit', squadId: sq.id, memberId: at?.id ?? 0, x: at?.x ?? hx, y: at?.y ?? hy, z: at?.z ?? this.map.heightAt(hx, hy), damage: amount, crit,
      attackerId: src?.id ?? 0, attackerSpecies: src?.species ?? '', ax: src?.x ?? hx, ay: src?.y ?? hy, az: src?.z ?? 0, ranged: src?.ranged ?? false,
    });
    sq.hp = Math.max(0, sq.hp - amount);
    const alive = Math.ceil(sq.hp / C.memberHp);
    while (sq.members.length + sq.away.length > alive) {
      // members in their balls after a recall (too far away) count last
      if (!sq.members.length) { sq.away.pop(); continue; }
      // the member that was hit faints first, then the ones nearest the hit (owner, 2026-12-07)
      let victim = at && sq.members.includes(at) ? at : null;
      if (!victim) {
        let bd = Infinity;
        for (const m of sq.members) { const d = dist2(m.x, m.y, hx, hy); if (d < bd) { bd = d; victim = m; } }
      }
      this.faint(victim!);
    }
    if (sq.hp <= 0) this.removeSquad(sq);
  }

  /** Healing: members come back at their own place in the squad as the HP passes each member's line. */
  heal(sq: Squad, amount: number) {
    if (!this.squadById.has(sq.id) || amount <= 0) return;
    sq.hp = Math.min(sq.maxHp, sq.hp + amount);
    this.reviveOwed(sq);
  }

  /** Brings back one member if the HP has passed its line and the revive wait is over (owner, 2026-12-11: so a
   *  squad near a line doesn't come back, faint and come back again). Checked every tick. */
  private reviveOwed(sq: Squad) {
    if (this.tick < sq.reviveReadyTick) return;
    const alive = Math.min(sq.slots.length, Math.ceil(sq.hp / C.memberHp));
    if (sq.members.length + sq.away.length < alive) this.reviveOne(sq);
  }

  private reviveOne(sq: Squad) {
    const used = new Set([...sq.members.map((m) => m.slot), ...sq.away.map((a) => a.slot)]);
    let slot = 0;
    while (used.has(slot)) slot++;
    this.sendOutAt(sq, slot);
    sq.reviveReadyTick = this.tick + Math.round(this.dev.reviveCooldownSec * TICK_RATE);
  }

  /** A member comes out of its ball at its own place in the squad, not the centre (owner, 2026-12-08: less
   *  clustered), if it can stand there. */
  private sendOutAt(sq: Squad, slot: number): Member {
    const off = sq.slots[slot] ?? { ox: 0, oy: 0 };
    // its place turned to the squad's facing (the same as the Formation cohesion's; no turn while facing +y)
    let x = sq.x + off.ox * sq.fy + off.oy * sq.fx, y = sq.y - off.ox * sq.fx + off.oy * sq.fy;
    const [ti, tj] = this.map.tileAt(x, y), [ci, cj] = this.map.tileAt(sq.x, sq.y);
    if (!this.map.walkable(ti, tj) || (this.map.conn(ti, tj) & this.map.conn(ci, cj)) === 0 || !lineWalkable(this.map, sq.x, sq.y, x, y, 0)) { x = sq.x; y = sq.y; }
    const m = this.addMember(sq, slot, x, y);
    this.events.push({ t: 'sendOut', squadId: sq.id, memberId: m.id });
    return m;
  }

  /** Safety recall (owner, 2026-12-12): a member more than recallFarTiles' walk from its squad's centre walks back;
   *  if it is still that far after recallAfterSec, it goes back into its ball and is sent out at its place in the
   *  squad recallFarSec later (the length of the recall). HP is the squad's, so it keeps it. */
  private stepFar() {
    const after = Math.round(E.recallAfterSec * TICK_RATE);
    for (const sq of this.squads) {
      for (const m of [...sq.members]) {
        const [i, j] = this.map.tileAt(m.x, m.y);
        const far = this.sightOf(sq).walk(i, j) > E.recallFarTiles;
        m.farTicks = far ? m.farTicks + 1 : 0;
        if (m.farTicks >= after) this.recallFar(m);
      }
      while (sq.away.length && sq.away[0].at <= this.tick) {
        const a = sq.away.shift()!;
        this.sendOutAt(sq, a.slot).cooldown = a.cooldown;
      }
    }
  }

  private recallFar(m: Member) {
    const sq = m.squad;
    this.events.push({ t: 'recallFar', species: sq.species, team: sq.team, memberId: m.id, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy });
    this.setTarget(m, 0);
    sq.members.splice(sq.members.indexOf(m), 1);
    this.members.splice(this.members.indexOf(m), 1);
    this.memberById.delete(m.id);
    // sent out in order of recall (a later recall never comes out first)
    sq.away.push({ slot: m.slot, at: this.tick + Math.round(E.recallFarSec * TICK_RATE), cooldown: m.cooldown });
  }

  private faint(m: Member) {
    const sq = m.squad;
    this.events.push({ t: 'faint', species: sq.species, team: sq.team, memberId: m.id, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy });
    sq.members.splice(sq.members.indexOf(m), 1);
    this.members.splice(this.members.indexOf(m), 1);
    this.memberById.delete(m.id);
    sq.reviveReadyTick = this.tick + Math.round(this.dev.reviveCooldownSec * TICK_RATE);
  }

  private removeSquad(sq: Squad) {
    for (const m of [...sq.members]) this.faint(m);
    this.squads.splice(this.squads.indexOf(sq), 1);
    this.squadById.delete(sq.id);
    this.sightFields.delete(sq.id);
  }

  /** Area damage: every squad with a member inside the circle is hit once (wiki: area damage hits a squad once). */
  blast(x: number, y: number, radius: number, amount: number) {
    this.events.push({ t: 'blast', x, y, z: this.map.heightAt(x, y), radius });
    const hitSquads: Squad[] = [];
    for (const sq of this.squads)
      if (sq.members.some((m) => dist2(m.x, m.y, x, y) <= radius * radius)) hitSquads.push(sq);
    for (const sq of hitSquads) {
      // the member nearest the blast centre is the one hit
      let near: Member | null = null, bd = Infinity;
      for (const m of sq.members) { const d = dist2(m.x, m.y, x, y); if (d < bd) { bd = d; near = m; } }
      this.damage(sq, amount, near?.id ?? 0, x, y);
    }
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
    const baseMask = reachableCached(this.map, bi, bj);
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

  /** Sandbox: one full squad on the nearest walkable tile to a point. */
  spawnAt(species: string, team: number, x: number, y: number) {
    if (!DATA.species[species]) return;
    const [ti, tj] = this.map.tileAt(x, y);
    const [i, j] = this.nearestWalkable(ti, tj);
    if (!this.map.walkable(i, j)) return;
    const ci = ti === i && tj === j;
    this.addSquad(species, team, ci ? x : i + 0.5, ci ? y : j + 0.5);
  }

  /** The walkable tile nearest a tile (ring by ring, rows then columns, so the result is fixed). */
  private nearestWalkable(i0: number, j0: number): [number, number] {
    for (let r = 0; r < this.map.n; r++)
      for (let j = j0 - r; j <= j0 + r; j++)
        for (let i = i0 - r; i <= i0 + r; i++)
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) === r && this.map.walkable(i, j)) return [i, j];
    return [i0, j0];
  }

  // ---------- seeing and choosing targets ----------

  /** Sight and walk costs around each squad (src/sim/sight.ts), kept until it changes tile. Worked out from the
   *  map and the tile only, so this cache is not game state (not hashed). */
  private sightFields = new Map<number, SightField>();
  private fieldCache = new Map<number, SightField>();
  /** Walks to reach worked out this tick (squad id × 1e6 + target id). */
  private walkCache = new Map<number, number>();
  private walkCacheTick = -1;

  /** What this squad sees and how far it walks from its tile (owner, 2026-12-11). */
  sightOf(sq: Squad): SightField {
    const [ci, cj] = this.map.tileAt(sq.x, sq.y);
    const r = Math.ceil(Math.max(C.visionTiles, C.chaseWalkTiles + this.reach(sq), E.recallFarTiles)) + 1;
    let f = this.sightFields.get(sq.id);
    const forest = this.dev.forestSight;
    if (!f || f.ci !== ci || f.cj !== cj || f.r !== r || f.forest !== forest) {
      // fields depend only on the map, the tile, the range and the forest choice: shared by every squad there (a
      // fight crosses the same tiles back and forth), and the cache is emptied when it grows large
      const key = ((ci * 4096 + cj) * 64 + r) * 16 + Math.round(forest * 2);
      f = this.fieldCache.get(key);
      if (!f) {
        if (this.fieldCache.size >= 4096) this.fieldCache.clear();
        this.fieldCache.set(key, (f = new SightField(this.map, ci, cj, r, forest)));
      }
      this.sightFields.set(sq.id, f);
    }
    return f;
  }

  /** Can this squad see that one? (owner, 2026-12-11: by walking distance; high ground sees down; 2 tiles up). */
  canSee(sq: Squad, t: Squad): boolean {
    // everything it sees is within the vision circle (a tile's width of slack for the squad's place in its tile)
    const v = C.visionTiles + 1.5;
    if (dist2(sq.x, sq.y, t.x, t.y) > v * v) return false;
    const [ti, tj] = this.map.tileAt(t.x, t.y);
    return this.sightOf(sq).sees(ti, tj);
  }

  /** How far (tiles) this squad must walk to get that one in attack range: 0 when it already is (owner,
   *  2026-12-11). Melee walks to the enemy; ranged walks to the nearest tile in range. Infinity: too far. */
  walkToReach(sq: Squad, t: Squad): number {
    if (this.walkCacheTick !== this.tick) { this.walkCache.clear(); this.walkCacheTick = this.tick; }
    const key = sq.id * 1e6 + t.id;
    const got = this.walkCache.get(key);
    if (got !== undefined) return got;
    let w: number;
    const reach = this.reach(sq);
    if (this.inReachOf(sq, t)) w = 0;
    else {
      const f = this.sightOf(sq);
      if (DATA.species[sq.species]?.attack === 'ranged') w = f.walkWithin(t.x, t.y, reach);
      else {
        const [ti, tj] = this.map.tileAt(t.x, t.y);
        w = f.walk(ti, tj);
        for (const e of t.members) { const [ei, ej] = this.map.tileAt(e.x, e.y); w = Math.min(w, f.walk(ei, ej)); }
        w = Math.max(0, w - reach);
      }
    }
    this.walkCache.set(key, w);
    return w;
  }

  /** Is that enemy close enough by walking to pick or keep chasing on its own (Dev Mode limit, owner 2026-12-11)? */
  private chaseable(sq: Squad, t: Squad) {
    return this.walkToReach(sq, t) <= C.chaseWalkTiles;
  }

  private reach(sq: Squad) {
    return DATA.species[sq.species]?.attack === 'ranged' ? C.rangeRangedTiles : C.rangeMeleeTiles;
  }

  /** The enemy to fight on its own: fighters before workers (StarCraft; owner, 2026-12-07), then the shortest walk
   *  to get it in range, then the nearest (owner, 2026-12-11). Hold (`hold`) only looks within reach and never walks. */
  private acquire(sq: Squad, hold: boolean): Squad | null {
    let best: Squad | null = null, bestFighter = false, bw = Infinity, bd = Infinity;
    const near = this.reach(sq) + 1;
    for (const t of this.squads) {
      if (t.team === sq.team || !this.canSee(sq, t)) continue;
      const d = dist2(sq.x, sq.y, t.x, t.y);
      if (hold && d > near * near) continue;
      const w = hold ? 0 : this.walkToReach(sq, t);
      if (w > C.chaseWalkTiles) continue;
      const fighter = canAttack(t.species);
      if ((fighter && !bestFighter) || (fighter === bestFighter && (w < bw || (w === bw && d < bd)))) { best = t; bestFighter = fighter; bw = w; bd = d; }
    }
    return best;
  }

  // ---------- one tick ----------

  private grid = new Map<number, Member[]>();
  /** Member paths that may still be worked out this tick. */
  private navBudget = 0;

  /** Advances the world by one tick (commands for this tick must already be applied). */
  step() {
    for (const m of this.members) { m.px = m.x; m.py = m.y; m.pz = m.z; }
    for (const p of this.projectiles) { p.px = p.x; p.py = p.y; p.pz = p.z; }
    // spatial grid for separation (cells filled in member id order)
    this.grid.clear();
    const n = this.map.n;
    for (const m of this.members) {
      const k = Math.floor(m.y) * n + Math.floor(m.x);
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = []));
      cell.push(m);
    }
    const at = this.squads.map((sq) => [sq.x, sq.y]);
    for (const sq of this.squads) this.stepSquad(sq);
    this.resolveSquads();
    this.squads.forEach((sq, k) => { sq.vx = sq.x - at[k][0]; sq.vy = sq.y - at[k][1]; this.turnSquad(sq); });
    this.navBudget = DATA.engine.navPathsPerTick;
    this.buildAttackers();
    for (const m of this.members) this.stepMember(m);
    this.stepFar();
    this.stepProjectiles();
    // hits land after everyone has moved, in the order they happened (member id order)
    const hits = this.pendingHits;
    this.pendingHits = [];
    for (const h of hits) { const sq = this.squadById.get(h.squadId); if (sq) this.damage(sq, h.damage, h.memberId, h.x, h.y, h.crit, h.src); }
    this.stepReinforce();
    // effects the view hasn't taken (e.g. headless tests) don't pile up
    if (this.events.length > 4000) this.events.splice(0, this.events.length - 4000);
    this.tick++;
  }

  /** Reinforce heals once a second: the reinforce amount spread over the reinforce time (1% of max HP a second). */
  private stepReinforce() {
    const perSecond = C.reinforceHealFraction / C.reinforceSeconds;
    for (const sq of [...this.squads]) {
      this.reviveOwed(sq);
      if (!this.healing(sq)) { if (sq.reinforceNext <= this.tick) sq.reinforceNext = this.tick + TICK_RATE; continue; }
      if (sq.reinforceNext > this.tick) continue;
      sq.reinforceNext = this.tick + TICK_RATE;
      if (sq.hp < sq.maxHp) this.heal(sq, sq.maxHp * perSecond);
    }
  }

  /** Which enemy squad this squad fights this tick (0: none), from its order or found on its own. */
  private chooseTarget(sq: Squad): number {
    const o = sq.order;
    if (!canAttack(sq.species)) return 0;
    if (o?.type === 'moveOnly') return 0;
    if (o?.type === 'attack') return this.squadById.has(o.target) ? o.target : 0;
    if (o?.type === 'attackList') {
      o.targets = o.targets.filter((id) => this.squadById.has(id));
      let best = 0, bd = Infinity;
      for (const id of o.targets) { const t = this.squadById.get(id)!; const d = dist2(sq.x, sq.y, t.x, t.y); if (d < bd) { bd = d; best = id; } }
      return best;
    }
    // idle, move, attack-move, patrol, hold: keep chasing while the enemy stays in sight and the walk to it is in
    // reach (owner, 2026-12-11), else look for a new one
    const cur = this.squadById.get(sq.engaged);
    if (cur && this.canSee(sq, cur)) {
      if (o?.type !== 'hold') { if (this.chaseable(sq, cur)) return cur.id; }
      else if (this.inReachOf(sq, cur)) return cur.id;
    }
    const found = this.acquire(sq, o?.type === 'hold');
    return found ? found.id : 0;
  }

  /** Each squad's members' bounding box this tick (x0, y0, x1, y1), for a quick "too far apart" test. */
  private boxes = new Map<number, [number, number, number, number]>();
  private boxTick = -1;
  private box(sq: Squad): [number, number, number, number] {
    if (this.boxTick !== this.tick) { this.boxes.clear(); this.boxTick = this.tick; }
    let b = this.boxes.get(sq.id);
    if (!b) {
      b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const m of sq.members) { b[0] = Math.min(b[0], m.x); b[1] = Math.min(b[1], m.y); b[2] = Math.max(b[2], m.x); b[3] = Math.max(b[3], m.y); }
      this.boxes.set(sq.id, b);
    }
    return b;
  }

  private inReachOf(sq: Squad, t: Squad) {
    const r = this.reach(sq) + 0.5;
    // boxes further apart than the reach can't have a pair in reach. The boxes are taken once a tick, and members
    // move a little during it (less than BOX_SLACK tiles), so the test keeps that much slack: it never says no
    // where the member-by-member test would say yes.
    const a = this.box(sq), b = this.box(t), far = r + BOX_SLACK;
    const gx = Math.max(0, a[0] - b[2], b[0] - a[2]), gy = Math.max(0, a[1] - b[3], b[1] - a[3]);
    if (gx * gx + gy * gy > far * far) return false;
    return sq.members.some((m) => t.members.some((e) => dist2(m.x, m.y, e.x, e.y) <= r * r));
  }

  private stepSquad(sq: Squad) {
    const o = sq.order;
    const before = sq.engaged;
    sq.engaged = this.chooseTarget(sq);
    if (o?.type === 'attack' && !sq.engaged) { sq.order = null; sq.path = []; }
    if (o?.type === 'attackList' && !o.targets.length) { sq.order = null; sq.path = []; }
    const target = this.squadById.get(sq.engaged);

    if (target) {
      if (sq.order?.type === 'hold') { sq.path = []; return; }
      // walk toward the target until close, then the members close in on their own
      // (close by walking too: across a cliff it keeps walking round by the stairs). Bodies count: the edges of
      // two spread-out squads are close well before their centres are
      const close = this.reach(sq) + 1 + Math.max(0, sq.body + target.body - this.dev.memberSpacing);
      if (dist2(sq.x, sq.y, target.x, target.y) <= close * close && this.walkToReach(sq, target) <= 1) {
        sq.path = [];
        // the squad centre follows its members while they fight, so the formation re-forms where they are
        // (not onto another level or into a wall: then it stays where it is)
        if (sq.members.length) {
          let ax = 0, ay = 0;
          for (const m of sq.members) { ax += m.x; ay += m.y; }
          ax /= sq.members.length; ay /= sq.members.length;
          const [ni, nj] = this.map.tileAt(ax, ay), [oi, oj] = this.map.tileAt(sq.x, sq.y);
          if (this.map.walkable(ni, nj) && (this.map.conn(ni, nj) & this.map.conn(oi, oj)) !== 0) { sq.x = ax; sq.y = ay; }
        }
        return;
      }
      if (before !== sq.engaged || this.tick >= sq.repathAt) this.repathToTarget(sq, target);
    } else if (before) {
      // the fight is over: attack-move and patrol carry on, others stand where they are
      if (o?.type === 'attackMove' || o?.type === 'move') this.pathTo([sq], o.x, o.y, () => {}, false);
      else if (o?.type === 'patrol') this.pathTo([sq], o.leg ? o.bx : o.ax, o.leg ? o.by : o.ay, () => {}, false);
      else sq.path = [];
    }
    this.walk(sq);
    if (!sq.path.length && !target) {
      if (o?.type === 'move' || o?.type === 'moveOnly' || o?.type === 'attackMove') sq.order = null;
      else if (o?.type === 'patrol') {
        o.leg = o.leg ? 0 : 1;
        this.pathTo([sq], o.leg ? o.bx : o.ax, o.leg ? o.by : o.ay, () => {}, false);
      }
    }
  }

  /** The squad turns toward where it walks, or in a fight toward the enemy squad, at most formationTurnRate a tick. */
  private turnSquad(sq: Squad) {
    let wx = sq.vx, wy = sq.vy;
    const t = this.squadById.get(sq.engaged);
    if (t && !sq.path.length) { wx = t.x - sq.x; wy = t.y - sq.y; }
    const l = len(wx, wy);
    if (l < 1e-4) return;
    wx /= l; wy /= l;
    const dot = sq.fx * wx + sq.fy * wy, cross = sq.fx * wy - sq.fy * wx;
    if (dot >= TURN_COS) { sq.fx = wx; sq.fy = wy; return; }
    const sgn = cross >= 0 ? 1 : -1;
    const nx = sq.fx * TURN_COS - sq.fy * TURN_SIN * sgn, ny = sq.fx * TURN_SIN * sgn + sq.fy * TURN_COS;
    const nl = len(nx, ny);
    sq.fx = nx / nl; sq.fy = ny / nl;
  }

  /** Where a member not in a fight heads, by the cohesion choice (owner, 2026-12-12):
   *  - formation: its place, turned to the squad's facing (places are laid out facing +y);
   *  - area: while the squad walks, its own offset from the centre; stopped, it stays where it is unless it is
   *    outside the squad's area, then it steps just inside;
   *  - herd: it stays where it is while within a comfort circle round the centre, else steps back to its edge;
   *    while the squad walks it drifts along with it a little slower, so the herd trails behind. */
  private memberSpot(m: Member): [number, number] {
    const sq = m.squad, c = this.dev.cohesion, s = sq.slots[m.slot] ?? { ox: 0, oy: 0 };
    if (c === 'formation') return [sq.x + s.ox * sq.fy + s.oy * sq.fx, sq.y - s.ox * sq.fx + s.oy * sq.fy];
    const walking = len(sq.vx, sq.vy) > 1e-4;
    const ex = m.x - sq.x, ey = m.y - sq.y, d = len(ex, ey);
    if (c === 'area') {
      const r = Math.max(0, sq.body - this.dev.memberSpacing / 2);
      if (walking) return [sq.x + m.ox, sq.y + m.oy];
      // stopped: its offset is where it stands now (kept inside the area) for the next walk
      const k = d > r && d > 1e-6 ? r / d : 1;
      m.ox = ex * k; m.oy = ey * k;
      return [sq.x + m.ox, sq.y + m.oy];
    }
    const comfort = sq.body * E.herdComfortShare;
    let tx = m.x, ty = m.y;
    if (walking) { tx += sq.vx * E.herdAlign; ty += sq.vy * E.herdAlign; }
    const fx = tx - sq.x, fy = ty - sq.y, fd = len(fx, fy);
    if (fd > comfort) { tx = sq.x + (fx / fd) * comfort; ty = sq.y + (fy / fd) * comfort; }
    return [tx, ty];
  }

  /** A* cost of a step into a tree tile (they are slow; owner, 2026-12-12). */
  private treeCost() { return 1 / this.dev.treeSpeed; }

  /** Walk speed share where a point is: slower on a tree tile (owner, 2026-12-12). */
  private ground(x: number, y: number) {
    const [i, j] = this.map.tileAt(x, y);
    return this.map.isTree(i, j) ? this.dev.treeSpeed : 1;
  }

  private walk(sq: Squad) {
    let step = sq.speed * DT * this.ground(sq.x, sq.y);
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
    if (m.cooldown > 0) m.cooldown--;
    const targetSquad = this.squadById.get(sq.engaged);
    // too far from its squad (owner, 2026-12-12): it stops fighting and walks back to its place
    if (m.farTicks > 0 && m.targetId) this.setTarget(m, 0);
    const fighting = targetSquad && !sq.path.length && m.farTicks === 0;

    // a pending hit lands on its tick, even if the target has walked away (melee; owner, 2026-12-07)
    if (m.hitTick === this.tick) this.release(m);

    if (fighting) {
      const melee = DATA.species[sq.species]?.attack !== 'ranged';
      const light = this.dev.duelStyle === 'light';
      const e = melee && !light ? this.duelTarget(m, targetSquad) : this.memberTarget(m, targetSquad);
      if (e) {
        const reach = this.reach(sq);
        const dx = e.x - m.x, dy = e.y - m.y;
        const d = len(dx, dy);
        // melee: its own spot round the target (face to face in a duel; extras on other sides); ranged: in range
        const [sx, sy] = melee && !light ? this.meleeSpot(m, e, reach) : [e.x - (dx / (d || 1)) * reach * E.meleeStandShare, e.y - (dy / (d || 1)) * reach * E.meleeStandShare];
        if (d <= reach) {
          m.fx = dx; m.fy = dy;
          if (m.cooldown <= 0 && m.hitTick < this.tick) this.startAttack(m, e);
          // in reach: ranged and holding members stand; melee members edge to their spot between swings
          if (melee && sq.order?.type !== 'hold') { tx = sx; ty = sy; } else { tx = m.x; ty = m.y; }
        } else if (sq.order?.type === 'hold') {
          tx = m.x; ty = m.y;
        } else { tx = sx; ty = sy; }
      } else { tx = m.x; ty = m.y; }
    } else {
      [tx, ty] = this.memberSpot(m);
      const s = { ox: tx - sq.x, oy: ty - sq.y };
      // offset spot inside a wall or on another level (cut cliff corners count as low ground): the furthest point
      // toward it that is fine (so a spot just past an edge doesn't send the member back to the centre)
      const [si, sj] = map.tileAt(sq.x, sq.y);
      const fine = (x: number, y: number) => {
        const [ti, tj] = map.tileAt(x, y);
        return map.walkable(ti, tj) && (map.conn(ti, tj) & map.conn(si, sj)) !== 0 && lineWalkable(map, sq.x, sq.y, x, y, 0);
      };
      if (!fine(tx, ty)) {
        let f = 0.75;
        while (f > 0 && !fine(sq.x + s.ox * f, sq.y + s.oy * f)) f -= 0.25;
        if (f > 0) { tx = sq.x + s.ox * f; ty = sq.y + s.oy * f; }
        // nothing toward its spot is fine (the centre is crossing a cut corner): a member that is itself fine and
        // near holds for the tick instead of running back to the centre
        else if (fine(m.x, m.y) && dist2(m.x, m.y, sq.x, sq.y) <= sq.body * sq.body) { tx = m.x; ty = m.y; }
        else { tx = sq.x; ty = sq.y; }
      }
    }
    // members stand still while their attack animation plays
    const swinging = m.atkStart >= 0 && this.tick < m.atkStart + this.swingTicks(m);
    if (swinging) { tx = m.x; ty = m.y; }
    else [tx, ty] = this.navigate(m, tx, ty);

    let mx = 0, my = 0;
    const dx = tx - m.x, dy = ty - m.y;
    const dist = len(dx, dy);
    const speed = sq.speed * DATA.engine.catchUpFactor * this.ground(m.x, m.y);
    if (dist > 0.03) {
      const s = Math.min(dist, speed * DT);
      mx = (dx / dist) * s;
      my = (dy / dist) * s;
    }

    // separation from nearby members
    // in a fight, members keep a full member spacing from everyone but their own opponent, so duels stand apart
    // as separate fights (owner, 2026-12-11: a clash, not a ball)
    const sep = this.dev.memberSpacing * (fighting ? E.fightSeparationShare : E.separationShare), hard = this.dev.memberSpacing * E.memberCollideShare;
    const n = map.n;
    const ci = Math.floor(m.x), cj = Math.floor(m.y);
    let px = 0, py = 0;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const cell = this.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          // fainted members are out of the game at once: nothing collides with them (owner, 2026-12-07)
          if (o === m || !this.memberById.has(o.id)) continue;
          if (fighting && (o.id === m.targetId || o.targetId === m.id)) continue;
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
    if (pushLen > 0 && !swinging) {
      const ps = Math.min(pushLen, 1) * 1.6 * DT;
      mx += (px / pushLen) * ps;
      my += (py / pushLen) * ps;
    }

    // a member settled near its spot ignores tiny nudges (no shuffling against a wall or a neighbour)
    if (!fighting && !m.nav.length && dist < 0.3 && len(mx, my) < E.settleTiles) { mx = 0; my = 0; }
    // collisions (owner, 2026-12-11): where it is about to stand is moved out of any other member's hard limit by
    // its half of the overlap; the other takes the other half on its own step, so a walker squeezing past a
    // standing member bumps it aside instead of being stopped dead (taken even mid-swing)
    let nx = m.x + mx, ny = m.y + my;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const cell = this.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          if (o === m || !this.memberById.has(o.id)) continue;
          const ex = nx - o.x, ey = ny - o.y, d2 = ex * ex + ey * ey;
          if (d2 >= hard * hard) continue;
          const d = Math.sqrt(d2);
          const to = (d + hard) / 2;
          if (d > 0.001) { nx = o.x + (ex / d) * to; ny = o.y + (ey / d) * to; }
          else { nx = o.x + (m.id < o.id ? -to : to); }
        }
      }
    mx = nx - m.x; my = ny - m.y;
    // …and after the collision too: a settled member doesn't rock back and forth against a neighbour
    if (!fighting && !m.nav.length && dist < 0.3 && len(mx, my) < E.settleTiles) { mx = 0; my = 0; }
    const moved = this.tryMove(m, mx, my, !fighting && !m.nav.length && dist < 0.6);
    if (!swinging && !fighting && dist > 0.03 && len(moved.x, moved.y) > 0.0005) { m.fx = dx; m.fy = dy; }
    m.z = map.heightAt(m.x, m.y);
  }

  /** A member heads straight for its spot, unless the straight line is blocked (a hill, a cliff corner): then it
   *  follows its own short path there, so it doesn't get stuck or wiggle against the cliff (owner, 2026-12-08).
   *  Checked every few ticks (staggered by id); a few paths at most are worked out per tick. */
  private navigate(m: Member, tx: number, ty: number): [number, number] {
    const map = this.map;
    const far = dist2(m.x, m.y, tx, ty) > 0.36;
    // a path it already has is kept until walked, unless the spot has moved well away from its end
    if (m.nav.length) {
      const end = m.nav[m.nav.length - 1];
      if (!far || dist2(end.x, end.y, tx, ty) > 2.25) m.nav = [];
    }
    if (!m.nav.length && far && (this.tick + m.id) % DATA.engine.navCheckTicks === 0 && !lineWalkable(map, m.x, m.y, tx, ty, 0)) {
      if (this.navBudget > 0) {
        this.navBudget--;
        const [si, sj] = map.tileAt(m.x, m.y);
        let [gi, gj] = map.tileAt(tx, ty);
        // a spot it can't reach (another level): head for the squad centre instead
        if (!map.walkable(gi, gj) || (map.conn(gi, gj) & map.conn(si, sj)) === 0) [gi, gj] = map.tileAt(m.squad.x, m.squad.y);
        const p = findPath(map, si, sj, gi, gj, this.treeCost());
        m.nav = p && p.length ? p : [];
        // start from where it stands: skip to the farthest waypoint it can walk to straight away
        for (let k = m.nav.length - 1; k > 0; k--) if (lineWalkable(map, m.x, m.y, m.nav[k].x, m.nav[k].y, 0)) { m.nav.splice(0, k); break; }
        const [ei, ej] = map.tileAt(tx, ty);
        if (m.nav.length && ei === gi && ej === gj) m.nav[m.nav.length - 1] = { x: tx, y: ty };
      }
    }
    while (m.nav.length && dist2(m.x, m.y, m.nav[0].x, m.nav[0].y) < 0.04) m.nav.shift();
    return m.nav.length ? [m.nav[0].x, m.nav[0].y] : [tx, ty];
  }

  /** The enemy squads a squad's members may go for on their own this tick (seen, and the walk to them within the
   *  limit unless holding), in id order. Worked out once a tick per squad, during the members' step (squad centres
   *  and member lists don't change then), so every member of the squad shares it. */
  private cand = new Map<number, { t: Squad; walk: number; fighter: boolean }[]>();
  private candTick = -1;
  private candidates(sq: Squad, hold: boolean) {
    if (this.candTick !== this.tick) { this.cand.clear(); this.candTick = this.tick; }
    let list = this.cand.get(sq.id);
    if (!list) {
      list = [];
      for (const t of this.squads) {
        if (t.team === sq.team || !t.members.length || !this.canSee(sq, t)) continue;
        const walk = hold ? 0 : this.walkToReach(sq, t);
        if (walk > C.chaseWalkTiles) continue;
        list.push({ t, walk, fighter: canAttack(t.species) });
      }
      this.cand.set(sq.id, list);
    }
    return list;
  }

  // ---------- army movement (owner, 2026-12-11: real RTS methods, so a big army spreads out, not a ball) ----------

  /** May this squad be pushed out of a team-mate's way (StarCraft II: idle squads; Dev Mode: fighting ones too)?
   *  Squads on Hold never are. */
  private pushable(sq: Squad) {
    if (sq.path.length || sq.order?.type === 'hold') return false;
    return !sq.engaged || this.dev.pushing === 'fighting';
  }

  /** Moves a squad centre, sliding along walls and cliffs (never onto another level). A fighting squad's members
   *  are moved with it (its centre follows them). */
  private moveCentre(sq: Squad, dx: number, dy: number) {
    const map = this.map;
    const ok = (x: number, y: number) => {
      const [ai, aj] = map.tileAt(sq.x, sq.y), [bi, bj] = map.tileAt(x, y);
      if (ai === bi && aj === bj) return true;
      if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
      return map.canStep(ai, aj, bi, bj);
    };
    let mx = 0, my = 0;
    if (ok(sq.x + dx, sq.y + dy)) { mx = dx; my = dy; }
    else if (ok(sq.x + dx, sq.y)) mx = dx;
    else if (ok(sq.x, sq.y + dy)) my = dy;
    sq.x += mx; sq.y += my;
    if (sq.engaged && (mx || my)) for (const m of sq.members) this.tryMove(m, mx, my);
  }

  /** How far a squad still has to walk along its path (tiles). */
  private remaining(sq: Squad) {
    let l = 0, x = sq.x, y = sq.y;
    for (const p of sq.path) { l += len(p.x - x, p.y - y); x = p.x; y = p.y; }
    return l;
  }

  /** Squads keep a gap between their bodies (owner, 2026-12-11), StarCraft II style:
   *  - collisions: overlapping squads are pushed apart; separation: walking team-mates also drift apart a little
   *    before they touch;
   *  - transitive bumping: a walking squad pushes your squads that may be pushed (idle; Dev Mode: fighting too) out
   *    of its way, and a pushed squad counts as moving, so it pushes the next;
   *  - squads that can't be pushed (Hold, enemies, fighting squads under the idle rule, team-mates of the same group
   *    move that have arrived) block: the walker is pushed out and slides round them;
   *  - arrival: a blocked walker within its group's arrival radius of its place stops there; a walker that hardly
   *    moves for a while re-plans, and gives up near its place.
   *  Enemy squads that are fighting are left to their members (they mix in duels). Pairs in id order. */
  private resolveSquads() {
    const gap = this.dev.squadGap;
    const active = new Set<number>();
    for (const sq of this.squads) if (sq.path.length) active.add(sq.id);
    const walked = new Set(active);
    const blocked = new Set<number>();
    let maxBody = 0.5;
    for (const sq of this.squads) maxBody = Math.max(maxBody, sq.body);
    const cell = Math.ceil((2 * maxBody + gap) * 1.3);
    const n = Math.ceil(this.map.n / cell) + 1;
    for (let pass = 0; pass < 2; pass++) {
      const grid = new Map<number, Squad[]>();
      for (const sq of this.squads) {
        const k = Math.floor(sq.y / cell) * n + Math.floor(sq.x / cell);
        let c = grid.get(k);
        if (!c) grid.set(k, (c = []));
        c.push(sq);
      }
      for (const a of this.squads) {
        const ci = Math.floor(a.x / cell), cj = Math.floor(a.y / cell);
        for (let j = cj - 1; j <= cj + 1; j++)
          for (let i = ci - 1; i <= ci + 1; i++) {
            const c = grid.get(j * n + i);
            if (c) for (const b of c) if (b.id > a.id) this.squadPair(a, b, gap, active, blocked);
          }
      }
    }
    for (const sq of this.squads) {
      if (!sq.path.length) {
        // it has just stopped (or was bumped): a short time to settle; else the time runs out
        const bumped = active.has(sq.id) && !walked.has(sq.id);
        sq.settle = walked.has(sq.id) || bumped ? E.settleTicks : Math.max(0, sq.settle - 1);
        // bumped squads stand where they were pushed (StarCraft II; they don't walk back)
        sq.stuck = 0; sq.stuckHits = 0; sq.wx = sq.x; sq.wy = sq.y;
        continue;
      }
      // blocked near its place: there (arrival radius scaling: a bigger group stops further out)
      if (blocked.has(sq.id) && this.remaining(sq) <= sq.arrive) { sq.path = []; sq.settle = E.settleTicks; continue; }
      if (++sq.stuck < E.stuckTicks) continue;
      // a window of walking with too little progress (also catches being shoved back and forth)
      const little = len(sq.x - sq.wx, sq.y - sq.wy) < sq.speed * DT * E.stuckTicks * E.stuckMoveShare;
      sq.stuck = 0; sq.wx = sq.x; sq.wy = sq.y;
      if (!little) { sq.stuckHits = 0; continue; }
      sq.stuckHits++;
      // near its place it gives up at once; further away it keeps trying (re-planning) for a while longer
      if (sq.stuckHits >= E.stuckGiveUp || this.remaining(sq) <= sq.arrive) { sq.path = []; sq.settle = E.settleTicks; continue; }
      // re-plan from where it was pushed to
      const end = sq.path[sq.path.length - 1];
      const [si, sj] = this.map.tileAt(sq.x, sq.y);
      const [ei, ej] = this.map.tileAt(end.x, end.y);
      const p = findPath(this.map, si, sj, ei, ej, this.treeCost());
      if (p && p.length) { p[p.length - 1] = end; sq.path = p; }
    }
  }

  private squadPair(a: Squad, b: Squad, gap: number, active: Set<number>, blocked: Set<number>) {
    const same = a.team === b.team;
    if (!same && (a.engaged || b.engaged)) return;
    let dx = b.x - a.x, dy = b.y - a.y;
    const minD = a.body + b.body + gap, soft = minD * 1.3;
    if (dx * dx + dy * dy >= soft * soft) return;
    let d = len(dx, dy);
    if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; } // exactly on top: apart along x (the lower id goes west)
    const ux = dx / d, uy = dy / d;
    const aAct = active.has(a.id), bAct = active.has(b.id);
    // separation steering: walking squads drift apart a little each tick (no hard shove, so a group walking
    // together doesn't hold itself back; their members still never overlap)
    if (aAct && bAct) {
      // a group walking to its places is already spread by them: only squads of different moves steer apart
      if (a.group > 0 && a.group === b.group) return;
      // stronger the closer they are, at most squadSoftSep of a walking step each
      const k = ((soft - d) / soft) * Math.min(a.speed, b.speed) * DT * E.squadSoftSep;
      this.moveCentre(a, -ux * k, -uy * k); this.moveCentre(b, ux * k, uy * k);
      return;
    }
    if (d >= minD) return;
    const o = minD - d;
    // who gives way: a squad of the same group move that has arrived isn't bumped by a group-mate that is near its
    // own place (StarCraft II's arrival chain: that one stops instead); further out it is bumped like any idle squad,
    const arrivedMate = (w: Squad, s: Squad) => same && w.group > 0 && w.group === s.group && !s.path.length && this.remaining(w) <= w.arrive;
    const canPush = (w: Squad, s: Squad) => same && !arrivedMate(w, s) && (active.has(s.id) || this.pushable(s));
    if (aAct && !bAct) {
      if (canPush(a, b)) { this.moveCentre(b, ux * o, uy * o); active.add(b.id); }
      else { this.slide(a, -ux, -uy, o); blocked.add(a.id); }
      return;
    }
    if (bAct && !aAct) {
      if (canPush(b, a)) { this.moveCentre(a, -ux * o, -uy * o); active.add(a.id); }
      else { this.slide(b, ux, uy, o); blocked.add(b.id); }
      return;
    }
    // neither walking: idle squads don't shove each other (StarCraft II; owner, 2026-12-12: no jitter after
    // arriving). Only team-mates overlapping by more than half the gap (e.g. sent out on top of each other) settle
    // apart, a little each tick, until they overlap by no more than that
    if (!same || o <= gap / 2) return;
    const pa = this.pushable(a) && a.settle > 0, pb = this.pushable(b) && b.settle > 0;
    const k = Math.min(o - gap / 2, Math.min(a.speed, b.speed) * DT * E.squadSoftSep);
    // only one of the two gives way: the one that stopped last (the other was there first), so two squads never
    // take turns pushing each other
    const moveA = pa && (!pb || a.settle > b.settle || (a.settle === b.settle && a.id > b.id));
    if (moveA) this.moveCentre(a, -ux * k, -uy * k);
    else if (pb) this.moveCentre(b, ux * k, uy * k);
  }

  /** A walker pushed out of a squad it can't move (along (nx, ny) by o), plus a sideways step toward the side its
   *  path already leans, so it slides round instead of stopping dead. */
  private slide(sq: Squad, nx: number, ny: number, o: number) {
    let tx = -ny, ty = nx;
    const p = sq.path[0];
    if (p && (p.x - sq.x) * tx + (p.y - sq.y) * ty < 0) { tx = -tx; ty = -ty; }
    const t = Math.min(o, sq.speed * DT) * E.squadTangent;
    this.moveCentre(sq, nx * o + tx * t, ny * o + ty * t);
  }

  /** Melee members going for each enemy member this tick, in id order (for duels and surround spots). */
  private attackers = new Map<number, number[]>();
  /** Surround spots taken round each enemy member this tick. */
  private spotsTaken = new Map<number, Set<number>>();

  private buildAttackers() {
    this.attackers.clear();
    this.spotsTaken.clear();
    for (const m of this.members)
      if (m.targetId && m.squad.engaged && DATA.species[m.squad.species]?.attack !== 'ranged') this.addAttacker(m.targetId, m.id);
  }

  private addAttacker(target: number, id: number) {
    let l = this.attackers.get(target);
    if (!l) this.attackers.set(target, (l = []));
    if (l.includes(id)) return;
    let k = l.length;
    while (k > 0 && l[k - 1] > id) k--;
    l.splice(k, 0, id);
  }

  private dropAttacker(target: number, id: number) {
    const l = this.attackers.get(target);
    if (l) { const k = l.indexOf(id); if (k >= 0) l.splice(k, 1); }
  }

  private setTarget(m: Member, id: number) {
    if (m.targetId === id) return;
    if (m.targetId) this.dropAttacker(m.targetId, m.id);
    m.targetId = id;
    if (id && DATA.species[m.squad.species]?.attack !== 'ranged') this.addAttacker(id, m.id);
  }

  /** Is this member in a duel (its target goes for it too)? */
  private dueling(m: Member) {
    const t = this.memberById.get(m.targetId);
    return !!t && t.targetId === m.id;
  }

  /** Melee: 1v1 where it can (owner, 2026-12-11; Dawn of War IV), so a clash reads as many fights side by side:
   *  a member keeps its target while it lives and stays in reach of the squad's choices; otherwise it takes the
   *  nearest enemy member nobody is fighting yet (else the one with fewest attackers), fighters before workers.
   *  A melee enemy that isn't in a duel answers, so the two face each other. An Attack order or box attack keeps
   *  it to that squad. */
  private duelTarget(m: Member, targetSquad: Squad): Member | undefined {
    const sq = m.squad, o = sq.order;
    const fixed = o?.type === 'attack' || o?.type === 'attackList';
    const hold = o?.type === 'hold';
    const list = fixed ? [{ t: targetSquad, walk: 0, fighter: true }] : this.candidates(sq, hold);
    const cur = this.memberById.get(m.targetId);
    if (cur && list.some((c) => c.t === cur.squad) && (canAttack(cur.squad.species) || !list.some((c) => c.fighter))) return cur;
    let best: Member | undefined, bf = false, bn = Infinity, bd = Infinity;
    for (const c of list) {
      if (bf && !c.fighter) continue;
      for (const e of c.t.members) {
        const taken = this.attackers.get(e.id)?.length ?? 0;
        const d = c.walk + Math.sqrt(dist2(m.x, m.y, e.x, e.y));
        if ((c.fighter && !bf) || (c.fighter === bf && (taken < bn || (taken === bn && d < bd)))) { best = e; bf = c.fighter; bn = taken; bd = d; }
      }
    }
    this.setTarget(m, best ? best.id : 0);
    // the enemy answers if it is melee, not already in a duel, and free to fight this squad
    if (best && DATA.species[best.squad.species]?.attack !== 'ranged' && canAttack(best.squad.species) && !this.dueling(best)) {
      const eo = best.squad.order;
      const tied = (eo?.type === 'attack' && eo.target !== sq.id) || (eo?.type === 'attackList' && !eo.targets.includes(sq.id)) || eo?.type === 'moveOnly';
      if (!tied) this.setTarget(best, m.id);
    }
    return best;
  }

  /** Where a melee member stands to fight `e`: in a duel, face to face on its own side; extras take free spots round
   *  the target (surroundSpots of them, then a second ring between them), nearest first, claimed in id order. */
  private meleeSpot(m: Member, e: Member, reach: number): [number, number] {
    const r = reach * E.meleeStandShare;
    const list = this.attackers.get(e.id) ?? [];
    const partner = this.memberById.get(e.targetId);
    const anchor = partner && partner.targetId === e.id && list.includes(partner.id) ? partner : this.memberById.get(list[0] ?? m.id) ?? m;
    // a duel faces along the line between the two squads, so the duels stand side by side along a front (a clash,
    // not a ball); otherwise the first attacker keeps the side it came from
    const duel = anchor.targetId === e.id && e.targetId === anchor.id;
    const style = this.dev.duelStyle;
    // front: along the line between the squads; free and circling: where the pair met (the side it came from)
    const front = duel && style === 'front';
    let ux = front ? anchor.squad.x - e.squad.x : anchor.x - e.x, uy = front ? anchor.squad.y - e.squad.y : anchor.y - e.y;
    let l = len(ux, uy);
    if (l < 1e-6) { ux = anchor.x - e.x; uy = anchor.y - e.y; l = len(ux, uy); }
    if (l < 1e-6) { ux = 0; uy = 1; } else { ux /= l; uy /= l; }
    if (style === 'line' && duel) return this.lineSpot(m, e, r, anchor === m);
    if (anchor === m) {
      // circling: between swings, the pair steps round each other (the same way for both: by the lower id)
      if (style === 'circle' && duel) {
        const a = (E.circleStepTiles / r) * (Math.min(m.id, e.id) % 2 === 0 ? 1 : -1), c = cos(a), sn = sin(a);
        [ux, uy] = [ux * c - uy * sn, ux * sn + uy * c];
      }
      return [e.x + ux * r, e.y + uy * r];
    }
    let taken = this.spotsTaken.get(e.id);
    if (!taken) this.spotsTaken.set(e.id, (taken = new Set()));
    const S = E.surroundSpots;
    let best = -1, bd = Infinity, bx = e.x + ux * r, by = e.y + uy * r;
    for (let j = 1; j < 2 * S; j++) {
      if (taken.has(j)) continue;
      // spots 1..S-1 every 360/S degrees from the anchor; then S.. 2S-1 halfway between
      const a = j < S ? (j / S) * TAU : ((j - S + 0.5) / S) * TAU;
      const c = cos(a), sn = sin(a);
      const x = e.x + (ux * c - uy * sn) * r, y = e.y + (ux * sn + uy * c) * r;
      const d = dist2(m.x, m.y, x, y);
      if (d < bd) { bd = d; best = j; bx = x; by = y; }
      if (j === S - 1 && best >= 0) break; // the first ring has room: use it
    }
    if (best >= 0) taken.add(best);
    return [bx, by];
  }

  /** Battle line (owner, 2026-12-12; Total War): the two squads meet along a line halfway between them, across the
   *  way from one to the other. A dueling member stands on its own side of the line at half its reach, at its
   *  duel's place along the line (so each pair faces the other across it); an extra stands one member spacing
   *  further back, behind its target, and steps into the front when a duel opens for it. */
  private lineSpot(m: Member, e: Member, r: number, front: boolean): [number, number] {
    const A = m.squad, B = e.squad;
    let ux = B.x - A.x, uy = B.y - A.y;
    const l = len(ux, uy);
    if (l < 1e-6) { ux = e.x - m.x; uy = e.y - m.y; const l2 = len(ux, uy) || 1; ux /= l2; uy /= l2; } else { ux /= l; uy /= l; }
    const vx = -uy, vy = ux, cx = (A.x + B.x) / 2, cy = (A.y + B.y) / 2;
    const px = front ? (m.x + e.x) / 2 : e.x, py = front ? (m.y + e.y) / 2 : e.y;
    const t = (px - cx) * vx + (py - cy) * vy, back = r / 2 + (front ? 0 : this.dev.memberSpacing);
    return [cx + vx * t - ux * back, cy + vy * t - uy * back];
  }

  /** The enemy member this member goes for (owner, 2026-12-08): the closest one it can see, fighters before
   *  workers, looked at again every few ticks so a closer enemy takes over. An Attack order (or a box attack)
   *  keeps it to that squad's members. Ties: the lowest id (members are in id order). */
  private memberTarget(m: Member, targetSquad: Squad): Member | undefined {
    const sq = m.squad, o = sq.order;
    const cur = this.memberById.get(m.targetId);
    const fixed = o?.type === 'attack' || o?.type === 'attackList';
    const recheck = (this.tick + m.id) % DATA.engine.retargetTicks === 0;
    if (cur && !recheck && (!fixed || cur.squad === targetSquad)) return cur;
    // distance: straight, plus the squad's walk to get that squad in range (owner, 2026-12-11), squared
    const hold = o?.type === 'hold';
    // light duels (owner, 2026-12-12): melee prefers an enemy fewer of its side are on, by crowd tiles each
    const crowd = DATA.species[sq.species]?.attack !== 'ranged' ? E.lightCrowdTiles : 0;
    const key = (c: Member, walk: number) => {
      const d = dist2(m.x, m.y, c.x, c.y);
      const extra = walk + (crowd ? crowd * (this.attackers.get(c.id)?.filter((id) => id !== m.id).length ?? 0) : 0);
      return extra > 0 ? (extra + Math.sqrt(d)) * (extra + Math.sqrt(d)) : d;
    };
    let best: Member | undefined, bd = Infinity, bestFighter = false;
    const consider = (c: Member, fighter: boolean, walk: number) => {
      const d = key(c, walk);
      if ((fighter && !bestFighter) || (fighter === bestFighter && d < bd)) { best = c; bd = d; bestFighter = fighter; }
    };
    if (fixed) for (const c of targetSquad.members) consider(c, true, 0);
    else {
      for (const c of this.candidates(sq, hold)) {
        if (bestFighter && !c.fighter) continue;
        for (const e of c.t.members) consider(e, c.fighter, c.walk);
      }
    }
    // keep the current target unless the new one is really closer (no flicker between two at the same distance)
    if (cur && best && best !== cur && this.memberById.has(cur.id) && (!fixed || cur.squad === targetSquad)) {
      const dc = key(cur, fixed || hold ? 0 : this.walkToReach(sq, cur.squad));
      const curFighter = canAttack(cur.squad.species);
      if (curFighter === bestFighter && dc <= bd + 0.0625) best = cur;
    }
    this.setTarget(m, best ? best.id : 0);
    return best;
  }

  /** Ticks one attack animation lasts (sped up to fit the attack interval when it is longer). */
  private swingTicks(m: Member) {
    const t = attackTiming(m.squad.species);
    return t ? Math.max(1, Math.round(t.totalSec / m.atkScale / DT)) : 1;
  }

  private startAttack(m: Member, e: Member) {
    const t = attackTiming(m.squad.species);
    // a ranged shot leaves at the bottom of the lean (fireSec, owner 2026-12-11); otherwise on the hit frame
    const total = t ? t.totalSec : 0, hitSec = t ? t.fireSec ?? t.hitSec : 0;
    const window = ATTACK_INTERVAL * DT;
    m.atkScale = total > window ? total / window : 1;
    m.atkStart = this.tick;
    // a small random wait, ± with the same average, so members don't all strike at once (owner, 2026-12-08)
    const jitter = C.attackJitterSec / DT;
    m.cooldown = ATTACK_INTERVAL + Math.round((this.rng.next() * 2 - 1) * jitter);
    // the hit lands (or the shot leaves) on the animation's hit frame
    m.hitTick = this.tick + Math.max(1, Math.round(hitSec / m.atkScale / DT));
    m.hitMemberId = e.id;
    m.hitSquadId = e.squad.id;
  }

  /** The hit frame: melee damage is queued; a ranged shot leaves toward its target member. */
  private release(m: Member) {
    m.hitTick = -1;
    const sq = this.squadById.get(m.hitSquadId);
    if (!sq) return;
    // damage (wiki/Combat.md): Attack ÷ 5, ×1.5 on a crit (rolled with the match's one random generator),
    // then × 100 / (100 + Defense). Everyone uses the placeholder Attack and Defense for now.
    let dmg = attackDamage(C.attack);
    let crit = false;
    if (this.critChance > 0 && this.rng.next() < this.critChance) { dmg *= C.critMultiplier; crit = true; }
    dmg = damageTaken(dmg, C.defense);
    const ranged = DATA.species[m.squad.species]?.attack === 'ranged';
    const src: HitSource = { id: m.id, species: m.squad.species, x: m.x, y: m.y, z: m.z, ranged };
    const e = this.memberById.get(m.hitMemberId);
    if (ranged && DATA.species[m.squad.species]?.rangedKind === 'beam') {
      // instant beam (owner, 2026-12-08): lands on the hit frame, like melee, if its target is still there
      if (!e) return;
      this.events.push({ t: 'beam', memberId: m.id, species: m.squad.species, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy, targetId: e.id, tx: e.x, ty: e.y, tz: e.z });
      this.pendingHits.push({ squadId: sq.id, memberId: e.id, damage: dmg, crit, x: e.x, y: e.y, src });
    } else if (ranged) {
      if (!e) return; // its target already fainted: no shot
      const id = this.nextId++;
      this.projectiles.push({ id, team: m.squad.team, x: m.x, y: m.y, z: m.z, px: m.x, py: m.y, pz: m.z, targetId: e.id, squadId: sq.id, damage: dmg, crit, srcId: m.id, species: m.squad.species });
      this.events.push({ t: 'fire', projectileId: id, memberId: m.id, species: m.squad.species, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy });
    } else {
      this.pendingHits.push({ squadId: sq.id, memberId: m.hitMemberId, damage: dmg, crit, x: e?.x ?? m.x, y: e?.y ?? m.y, src });
    }
  }

  /** Homing shots: fly at the placeholder speed; vanish if their target member fainted (owner, 2026-12-07). */
  private stepProjectiles() {
    const step = C.projectileTilesPerSecond * DT;
    for (let k = 0; k < this.projectiles.length; k++) {
      const p = this.projectiles[k];
      const e = this.memberById.get(p.targetId);
      if (!e) { this.projectiles.splice(k--, 1); continue; }
      const dx = e.x - p.x, dy = e.y - p.y, dz = e.z - p.z;
      const d = len(dx, dy);
      if (d <= step) {
        this.pendingHits.push({ squadId: p.squadId, memberId: e.id, damage: p.damage, crit: p.crit, x: e.x, y: e.y, src: { id: p.srcId, species: p.species, x: p.x, y: p.y, z: p.z, ranged: true } });
        this.projectiles.splice(k--, 1);
        continue;
      }
      p.x += (dx / d) * step; p.y += (dy / d) * step; p.z += (dz * step) / d;
    }
  }

  /** A step (dx, dy) ending at (x, y), changed so it ends outside every tree trunk near there (a circle of the Dev
   *  Mode trunk size round the tree tile's centre): pushed out to the trunk's edge, so the member slides round it. */
  private offTrunks(x: number, y: number, dx: number, dy: number): [number, number] {
    const r = this.dev.trunkSize;
    if (r <= 0) return [dx, dy];
    const ci = Math.floor(x), cj = Math.floor(y);
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (!this.map.isTree(i, j)) continue;
        const ex = x - (i + 0.5), ey = y - (j + 0.5), d2 = ex * ex + ey * ey;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        // exactly on the centre: out the way it came from
        const [ux, uy] = d > 1e-6 ? [ex / d, ey / d] : (() => { const l = len(dx, dy); return l > 1e-9 ? [-dx / l, -dy / l] : [0, 1]; })();
        const nx = i + 0.5 + ux * r, ny = j + 0.5 + uy * r;
        dx += nx - x; dy += ny - y; x = nx; y = ny;
      }
    return [dx, dy];
  }

  /** Move with sliding along walls and cliffs. Returns the movement actually made. */
  private tryMove(m: Member, dx: number, dy: number, near = false): { x: number; y: number } {
    const map = this.map;
    const ok = (x: number, y: number) => {
      // tiles as the rules see them (a raised tile's cut-off corner is low ground)
      const [ai, aj] = map.tileAt(m.x, m.y);
      const [bi, bj] = map.tileAt(x, y);
      if (ai === bi && aj === bj) return true;
      if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
      return map.canStep(ai, aj, bi, bj);
    };
    // tree trunks (owner, 2026-12-12): where it would stand is moved out of any trunk, so it walks round it
    [dx, dy] = this.offTrunks(m.x + dx, m.y + dy, dx, dy);
    if (ok(m.x + dx, m.y + dy)) { m.x += dx; m.y += dy; return { x: dx, y: dy }; }
    // slide along the wall; near its spot, not when the slide is a sliver of the step (no shuffling against it)
    const min = near ? (Math.abs(dx) + Math.abs(dy)) * E.slideMinShare : 0;
    if (Math.abs(dx) >= min && ok(m.x + dx, m.y)) { m.x += dx; return { x: dx, y: 0 }; }
    if (Math.abs(dy) >= min && ok(m.x, m.y + dy)) { m.y += dy; return { x: 0, y: dy }; }
    return { x: 0, y: 0 };
  }
}
