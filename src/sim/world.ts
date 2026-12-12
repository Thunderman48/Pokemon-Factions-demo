// Squads, members, orders, movement and combat: the deterministic game simulation. It runs on a fixed tick
// (TICK_RATE) and only changes through commands (src/sim/commands.ts). Renderer-free; views read this
// state and smooth between the previous and current tick (px/py/pz). Orders and targets hold ids, never
// object references, and everything is iterated in id order, so every browser gets the same result.
// Combat follows wiki/Combat.md with its placeholder numbers (src/data/combat.json) and the owner's
// answers of 2026-12-07 (see plans and REPORT.md → Demo Phase 2).
// Movement (owner, 2026-12-12: a total remake after real RTS games) lives in src/sim/move: Pokémon bodies
// (body.ts), squads as formations round a real leader (formation.ts), group moves (group.ts) and melee lines
// (melee.ts). World.step calls them in a fixed order.
import { attackTiming, canAttack, DATA, squadSets, squadSize, type SquadSet } from '../data';
import { dist2, len } from './fmath';
import type { GameMap } from './map';
import { findPath, lineWalkable, nearestReachable, reachableCached } from './path';
import { Rng } from './rng';
import { SightField } from './sight';
import { ENEMY, PLAYER, type SceneDef } from './scene';
import { collideAll, moveAll, setGoal, treeCost } from './move/body';
import { formationGoals, leaderOf } from './move/formation';
import { groupPlaces, leaderSpot, legalPlaces, roomOf } from './move/group';
import { clearMelee, isMelee, meleeTick } from './move/melee';
import { offsets, SHAPES, turn, type Layout, type Shape } from './move/shapes';

/** Ticks per second. */
export const TICK_RATE = DATA.engine.tickRate;
/** Seconds per tick. */
export const DT = 1 / TICK_RATE;
const C = DATA.combat;
const E = DATA.engine;
/** More than two members can move in one tick, each (at their fastest, and pushed apart): the slack in
 *  World.inReachOf's quick test. */
const BOX_SLACK = 2 * (C.moveTilesPerSecond * E.speedMax + 1.6) * DT + 0.05;
/** Ticks between two attacks of one member (placeholder: 1 attack a second). */
export const ATTACK_INTERVAL = Math.round(TICK_RATE / C.attacksPerSecond);

/** How a Pokémon is moving (src/sim/move/body.ts): standing, walking to its goal, stepping aside for a team-mate,
 *  or walking back to its spot after that. */
export type MoveMode = 'idle' | 'move' | 'yield' | 'return';

export interface Member {
  id: number;
  squad: Squad;
  /** Its place in the squad's formation (0: the leader's place). */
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
  /** Ticks it has been more than recallFarTiles' walk from its squad's leader (owner, 2026-12-12): it walks back,
   *  and after recallAfterSec it is recalled and sent out at its place. 0: near. */
  farTicks: number;
  // ---- movement (owner, 2026-12-12; src/sim/move) ----
  /** Velocity (tiles a second). */
  vx: number;
  vy: number;
  mode: MoveMode;
  /** Where it is going (its formation place, reserved spot or melee spot), if anywhere. */
  gx: number;
  gy: number;
  hasGoal: boolean;
  /** Speed share from its formation (matched to its place: < 1 ahead of it, > 1 behind). */
  spd: number;
  /** Its reserved spot in the squad's destination formation. */
  spotX: number;
  spotY: number;
  hasSpot: boolean;
  /** The spot to walk back to after stepping aside, and ticks since anyone last touched it. */
  retX: number;
  retY: number;
  yieldT: number;
  /** The body it is passing and on which side (planning memory: the side is kept for the encounter). */
  avoidId: number;
  avoidSide: number;
  /** Personal drift added to its formation place (Company of Heroes: so squads don't look stamped out). */
  dx: number;
  dy: number;
  /** In a fight this tick (its squad fights and it is near). */
  fight: boolean;
  /** Touched by another body this tick (not kept). */
  touched: boolean;
  /** Melee: its attack spot round its target (0: facing it in a pair), waiting behind its line, and its pair's
   *  meeting point on the battle line and the way to the enemy from there. */
  meleeSlot: number;
  waiting: boolean;
  hasAnchor: boolean;
  ax: number;
  ay: number;
  nx: number;
  ny: number;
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
  /** The squad's position: its leader's (owner, 2026-12-12: no invisible centre). */
  x: number;
  y: number;
  /** The leader's path. */
  path: { x: number; y: number }[];
  order: Order | null;
  members: Member[];
  /** How many places its formation has (its full size). */
  size: number;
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
  /** Movement (owner, 2026-12-12; src/sim/move): the leader's id, the way the squad heads now (fx, fy) and the way
   *  it will face when it stands (faceX, faceY), whether its destination spots are reserved, the shape it is laid
   *  out in, and the speed of its group move (the slowest squad's). Stuck check for the leader: `stuckT` ticks of
   *  little progress from (`wx`, `wy`). */
  leaderId: number;
  fx: number;
  fy: number;
  faceX: number;
  faceY: number;
  spotsSet: boolean;
  layout: string;
  groupSpeed: number;
  stuckT: number;
  wx: number;
  wy: number;
  /** Fighting this tick: it has an enemy squad and is close (it stops walking; its members fight). */
  fighting: boolean;
  /** Members recalled for being too far away (owner, 2026-12-12), in their balls until tick `at`, when they are sent
   *  out at their place. They are still members for the HP pool. */
  away: { slot: number; at: number; cooldown: number }[];
}

/** Match settings the Dev Mode trials change through a sandbox command (hashed, so they stay in sync). */
export interface DevSettings {
  squadSet: SquadSet;
  reviveCooldownSec: number;
  /** Movement trials (owner, 2026-12-12): the squads' shape while walking, where a group move puts the squads,
   *  the spacing between a squad's members and the gap between squads (tiles). */
  shape: Shape;
  groupPlace: 'coh' | 'sc2';
  memberSpacing: number;
  squadGap: number;
  /** Trees (owner, 2026-12-12): walk speed share on a tree tile, the sight a tree tile costs from inside a forest
   *  (tiles), and the trunk's radius (tiles) that units walk round. */
  treeSpeed: number;
  forestSight: number;
  trunkSize: number;
}
export type DevKey = keyof DevSettings;
export const defaultDevSettings = (): DevSettings => ({
  squadSet: 'default', reviveCooldownSec: C.reviveCooldownSec,
  shape: 'auto', groupPlace: 'coh', memberSpacing: E.memberSpacingTiles, squadGap: E.squadGapTiles,
  treeSpeed: E.treeSpeedShare, forestSight: E.forestSightTiles, trunkSize: E.trunkTiles,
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
      id: this.nextId++, species, team, x, y, path: [], order: null, members: [], size: count,
      speed: C.moveTilesPerSecond, hp: count * C.memberHp, maxHp: count * C.memberHp,
      engaged: 0, repathAt: 0, healUntil: -1, reinforceToggle: false, reinforceNext: 0, reviveReadyTick: 0,
      leaderId: 0, fx: 0, fy: 1, faceX: 0, faceY: 1, spotsSet: false, layout: '', groupSpeed: C.moveTilesPerSecond,
      stuckT: 0, wx: x, wy: y, fighting: false, away: [],
    };
    // the leader on the spot, the others in the squad's shape behind it
    for (let k = 0; k < count; k++) { const [px, py] = this.placeOf(sq, k, x, y); this.addMember(sq, k, px, py); }
    this.squads.push(sq);
    this.squadById.set(sq.id, sq);
    sq.leaderId = leaderOf(sq)?.id ?? 0;
    return sq;
  }

  /** Where place `slot` of a squad's shape is, with the leader at (lx, ly), facing the squad's facing. */
  private placeOf(sq: Squad, slot: number, lx: number, ly: number): [number, number] {
    const shape = this.dev.shape === 'auto' ? 'wedge' : this.dev.shape;
    const layout = (sq.layout || shape) as Layout;
    const o = offsets(layout, Math.max(sq.size, slot + 1), this.dev.memberSpacing)[slot];
    const [ox, oy] = turn(o, sq.faceX, sq.faceY);
    return [lx + ox, ly + oy];
  }

  /** Dev Mode trial settings (sandbox command). A new squad-size set resizes every squad at once, keeping its
   *  HP percentage, the way the wiki has evolving work (wiki/Units-and-Skills.md). */
  setDev(key: string, value: number | string) {
    const d = this.dev;
    if (key === 'shape' && (SHAPES as string[]).includes(value as string)) { d.shape = value as Shape; this.reform(); }
    else if (key === 'groupPlace' && (value === 'sc2' || value === 'coh')) d.groupPlace = value;
    else if ((key === 'memberSpacing' || key === 'squadGap') && typeof value === 'number' && value >= 0.2 && value <= 4) {
      if (d[key] === value) return;
      d[key] = value;
      if (key === 'memberSpacing') this.reform();
    } else if (key === 'treeSpeed' && typeof value === 'number' && value >= 0.1 && value <= 1) d.treeSpeed = value;
    else if (key === 'forestSight' && typeof value === 'number' && value >= 1 && value <= 8) d.forestSight = value;
    else if (key === 'trunkSize' && typeof value === 'number' && value >= 0 && value <= 0.45) d.trunkSize = value;
    else if (key === 'squadSet' && typeof value === 'string' && (squadSets() as string[]).includes(value)) {
      if (this.dev.squadSet === value) return;
      this.dev.squadSet = value as SquadSet;
      for (const sq of [...this.squads]) this.resize(sq, squadSize(sq.species, this.dev.squadSet));
    } else if (key === 'reviveCooldownSec' && typeof value === 'number' && value >= 0 && value <= 10) this.dev.reviveCooldownSec = value;
  }

  /** Standing squads take their new shape (new spots). */
  private reform() {
    for (const sq of this.squads) { sq.spotsSet = false; sq.layout = ''; for (const m of sq.members) m.hasSpot = false; }
  }

  private resize(sq: Squad, count: number) {
    const frac = sq.hp / sq.maxHp;
    sq.maxHp = count * C.memberHp;
    sq.hp = sq.maxHp * frac;
    sq.size = count;
    sq.away = []; // recalled members come back with the others below
    const alive = Math.min(count, Math.ceil(sq.hp / C.memberHp));
    // the extra members go back to their balls; the kept ones take the first places
    while (sq.members.length > alive) this.faint(sq.members[sq.members.length - 1]);
    sq.members.forEach((m, k) => { m.slot = k; });
    sq.reviveReadyTick = 0;
    sq.spotsSet = false;
    while (sq.members.length < alive) this.reviveOne(sq);
  }

  private addMember(sq: Squad, slot: number, x: number, y: number): Member {
    const m: Member = {
      id: this.nextId++, squad: sq, slot, x, y, z: 0, px: 0, py: 0, pz: 0, fx: 0, fy: 1, targetId: 0,
      cooldown: 0, atkStart: -1, atkScale: 1, hitTick: -1, hitMemberId: 0, hitSquadId: 0, nav: [], farTicks: 0,
      vx: 0, vy: 0, mode: 'idle', gx: x, gy: y, hasGoal: false, spd: 1, spotX: x, spotY: y, hasSpot: false,
      retX: x, retY: y, yieldT: 0, avoidId: 0, avoidSide: 0, dx: 0, dy: 0, fight: false, touched: false,
      meleeSlot: -1, waiting: false, hasAnchor: false, ax: 0, ay: 0, nx: 0, ny: 0,
    };
    // a place in a wall, on another level or behind a cliff from the leader: it starts at the leader
    const [ti, tj] = this.map.tileAt(m.x, m.y), [ci, cj] = this.map.tileAt(sq.x, sq.y);
    if (!this.map.walkable(ti, tj) || (this.map.conn(ti, tj) & this.map.conn(ci, cj)) === 0 || !lineWalkable(this.map, sq.x, sq.y, m.x, m.y, 0)) { m.x = sq.x; m.y = sq.y; }
    m.gx = m.x; m.gy = m.y; m.spotX = m.x; m.spotY = m.y; m.retX = m.x; m.retY = m.y;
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

  /** Moves (owner, 2026-12-12): one squad goes to the point; a group gets a place each (Dev Mode: Company of
   *  Heroes rows or StarCraft II, src/sim/move/group.ts), made legal, and walks at its slowest squad's speed. The
   *  leader paths to the front of its squad's shape on the place; the squad faces the way the group moved. */
  private pathTo(squads: Squad[], x: number, y: number, set: (sq: Squad, dest: { x: number; y: number }) => void, fresh = true) {
    const n = squads.length;
    if (!n) return;
    const places = n === 1 ? null : legalPlaces(this, squads, x, y, groupPlaces(this, squads, x, y));
    let slow = Infinity;
    for (const sq of squads) slow = Math.min(slow, sq.speed);
    const masks = new Map<number, Uint8Array>();
    for (const sq of [...squads].sort((a, b) => a.id - b.id)) {
      const [si, sj] = this.map.tileAt(sq.x, sq.y);
      const key = sj * this.map.n + si;
      let mask = masks.get(key);
      if (!mask) { mask = reachableCached(this.map, si, sj); masks.set(key, mask); }
      // the facing at the end: the group's move direction, or a single squad's own
      let fx: number, fy: number, wx: number, wy: number;
      if (places) {
        const p = places.get(sq.id)!;
        fx = p.fx; fy = p.fy;
        const l = leaderSpot(this, sq, p.x, p.y, fx, fy);
        wx = l.x; wy = l.y;
      } else {
        const l = len(x - sq.x, y - sq.y);
        fx = l > 0.3 ? (x - sq.x) / l : sq.faceX; fy = l > 0.3 ? (y - sq.y) / l : sq.faceY;
        wx = x; wy = y;
      }
      const [wi, wj] = this.map.tileAt(wx, wy);
      let dest: { x: number; y: number }, di: number, dj: number;
      if (this.map.inside(wi, wj) && mask[wj * this.map.n + wi]) { dest = { x: wx, y: wy }; di = wi; dj = wj; }
      else {
        const t = nearestReachable(this.map, mask, wx, wy);
        if (!t) continue;
        dest = { x: t.i + 0.5, y: t.j + 0.5 }; di = t.i; dj = t.j;
      }
      const path = findPath(this.map, si, sj, di, dj, treeCost(this));
      if (!path) continue;
      if (path.length) path[path.length - 1] = { x: dest.x, y: dest.y };
      else path.push({ x: dest.x, y: dest.y });
      sq.path = path;
      if (fresh) { sq.faceX = fx; sq.faceY = fy; sq.groupSpeed = n > 1 ? slow : sq.speed; }
      this.leaveSpots(sq);
      set(sq, dest);
    }
  }

  /** A squad sets off: its reserved spots are given up, and its members walk again. */
  private leaveSpots(sq: Squad) {
    sq.spotsSet = false; sq.stuckT = 0; sq.wx = sq.x; sq.wy = sq.y;
    for (const m of sq.members) { m.hasSpot = false; if (m.mode === 'idle') m.mode = 'move'; }
  }

  private clearFight(sq: Squad) {
    sq.engaged = 0;
    for (const m of sq.members) clearMelee(m);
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
    sq.path = dest ? findPath(this.map, si, sj, dest.i, dest.j, treeCost(this)) ?? [] : [];
    if (sq.path.length) this.leaveSpots(sq);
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
    const alive = Math.min(sq.size, Math.ceil(sq.hp / C.memberHp));
    if (sq.members.length + sq.away.length < alive) this.reviveOne(sq);
  }

  private reviveOne(sq: Squad) {
    const used = new Set([...sq.members.map((m) => m.slot), ...sq.away.map((a) => a.slot)]);
    let slot = 0;
    while (used.has(slot)) slot++;
    this.sendOutAt(sq, slot);
    sq.reviveReadyTick = this.tick + Math.round(this.dev.reviveCooldownSec * TICK_RATE);
  }

  /** A member comes out of its ball at its own place in the squad (owner, 2026-12-08: less clustered), if it can
   *  stand there; else by the leader. */
  private sendOutAt(sq: Squad, slot: number): Member {
    const lead = this.memberById.get(sq.leaderId) ?? leaderOf(sq);
    const lx = lead ? lead.x : sq.x, ly = lead ? lead.y : sq.y;
    // its rank in the shape among the members out now; a new first place comes out beside the leader (never on it)
    const rank = sq.members.filter((q) => q.slot < slot).length;
    let [x, y] = this.placeOf(sq, sq.members.length ? Math.max(1, rank) : 0, lx, ly);
    const [ti, tj] = this.map.tileAt(x, y), [ci, cj] = this.map.tileAt(lx, ly);
    if (!this.map.walkable(ti, tj) || (this.map.conn(ti, tj) & this.map.conn(ci, cj)) === 0 || !lineWalkable(this.map, lx, ly, x, y, 0)) { x = lx; y = ly; }
    const m = this.addMember(sq, slot, x, y);
    sq.spotsSet = false; // a new member: the squad's spots are laid out again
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

  reach(sq: Squad) {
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

  /** Member paths that may still be worked out this tick (src/sim/move/body.ts). */
  navBudget = 0;

  /** Advances the world by one tick (commands for this tick must already be applied). Movement in layers
   *  (owner, 2026-12-12): squads' orders → formation goals → melee lines and attacks → bodies move → pushes and
   *  collisions; then the squads' positions are their leaders'. */
  step() {
    for (const m of this.members) { m.px = m.x; m.py = m.y; m.pz = m.z; }
    for (const p of this.projectiles) { p.px = p.x; p.py = p.y; p.pz = p.z; }
    for (const sq of this.squads) this.stepSquad(sq);
    formationGoals(this);
    meleeTick(this);
    for (const m of this.members) this.fightMember(m);
    moveAll(this);
    collideAll(this);
    for (const sq of this.squads) this.followLeader(sq);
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

  /** The squad is where its leader is; a leader that makes too little progress re-plans its path once. */
  private followLeader(sq: Squad) {
    const lead = leaderOf(sq);
    if (!lead) return;
    sq.leaderId = lead.id;
    sq.x = lead.x; sq.y = lead.y;
    if (!sq.path.length || sq.fighting) { sq.stuckT = 0; sq.wx = sq.x; sq.wy = sq.y; return; }
    if (++sq.stuckT < E.stuckTicks) return;
    const little = len(sq.x - sq.wx, sq.y - sq.wy) < sq.speed * DT * E.stuckTicks * E.stuckMoveShare;
    sq.stuckT = 0; sq.wx = sq.x; sq.wy = sq.y;
    if (!little) return;
    // near the end: it is there; else a new path from here
    const end = sq.path[sq.path.length - 1];
    if (dist2(sq.x, sq.y, end.x, end.y) <= E.arriveStuckTiles * E.arriveStuckTiles) { sq.path = []; return; }
    const [si, sj] = this.map.tileAt(sq.x, sq.y), [ei, ej] = this.map.tileAt(end.x, end.y);
    const p = findPath(this.map, si, sj, ei, ej, treeCost(this));
    if (p && p.length) { p[p.length - 1] = end; sq.path = p; }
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
    const was = sq.fighting;
    sq.fighting = false;

    if (target) {
      if (sq.order?.type === 'hold') { sq.path = []; sq.fighting = true; }
      else {
        // walk toward the target until close (by walking too: across a cliff it keeps walking round by the
        // stairs), then the squad fights. The squads' rooms count: their edges meet before their leaders do
        const close = this.reach(sq) + 1 + roomOf(this, sq) + roomOf(this, target);
        if (dist2(sq.x, sq.y, target.x, target.y) <= close * close && this.walkToReach(sq, target) <= 1) {
          sq.path = [];
          sq.fighting = true;
        } else if (before !== sq.engaged || this.tick >= sq.repathAt || !sq.path.length) this.repathToTarget(sq, target);
      }
    } else if (before) {
      // the fight is over: attack-move and patrol carry on, others stand where they are
      if (o?.type === 'attackMove' || o?.type === 'move') this.pathTo([sq], o.x, o.y, () => {}, false);
      else if (o?.type === 'patrol') this.pathTo([sq], o.leg ? o.bx : o.ax, o.leg ? o.by : o.ay, () => {}, false);
      else sq.path = [];
    }
    if (was && !sq.fighting) { sq.spotsSet = false; for (const m of sq.members) { clearMelee(m); m.hasSpot = false; } }
    for (const m of sq.members) m.fight = sq.fighting && m.farTicks === 0;
    if (!sq.path.length && !target) {
      if (o?.type === 'move' || o?.type === 'moveOnly' || o?.type === 'attackMove') sq.order = null;
      else if (o?.type === 'patrol') {
        o.leg = o.leg ? 0 : 1;
        this.pathTo([sq], o.leg ? o.bx : o.ax, o.leg ? o.by : o.ay, () => {}, false);
      }
    }
  }

  /** Is the member's attack animation playing (it stands still meanwhile)? */
  swinging(m: Member) {
    return m.atkStart >= 0 && this.tick < m.atkStart + this.swingTicks(m);
  }

  /** A member's fight this tick: its pending hit, its target (melee: from its line, src/sim/move/melee.ts;
   *  ranged: the nearest), its spot (ranged: in range) and starting an attack when in reach. */
  private fightMember(m: Member) {
    const sq = m.squad;
    if (m.cooldown > 0) m.cooldown--;
    // a pending hit lands on its tick, even if the target has walked away (melee; owner, 2026-12-07)
    if (m.hitTick === this.tick) this.release(m);
    if (!m.fight) { if (m.targetId && !sq.fighting) m.targetId = 0; return; }
    const targetSquad = this.squadById.get(sq.engaged);
    if (!targetSquad) return;
    const melee = isMelee(sq);
    const e = melee ? this.memberById.get(m.targetId) : this.memberTarget(m, targetSquad);
    if (!e) { if (!melee || !m.hasGoal) setGoal(m, m.x, m.y); return; }
    const reach = this.reach(sq);
    const dx = e.x - m.x, dy = e.y - m.y;
    const d = len(dx, dy);
    if (!melee) {
      // ranged: in range it stands; else it walks into range
      if (d <= reach || sq.order?.type === 'hold') setGoal(m, m.x, m.y);
      else setGoal(m, e.x - (dx / (d || 1)) * reach * E.meleeStandShare, e.y - (dy / (d || 1)) * reach * E.meleeStandShare);
    }
    if (d <= reach && !m.waiting) {
      m.fx = dx; m.fy = dy;
      if (m.cooldown <= 0 && m.hitTick < this.tick) this.startAttack(m, e);
    }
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

  private setTarget(m: Member, id: number) {
    m.targetId = id;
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
    const key = (c: Member, walk: number) => {
      const d = dist2(m.x, m.y, c.x, c.y);
      return walk > 0 ? (walk + Math.sqrt(d)) * (walk + Math.sqrt(d)) : d;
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
  swingTicks(m: Member) {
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

}
