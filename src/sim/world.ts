// Squads, members, orders, movement and combat: the deterministic game simulation. It runs on a fixed tick
// (TICK_RATE) and only changes through commands (src/sim/commands.ts). Renderer-free; views read this
// state and smooth between the previous and current tick (px/py/pz). Orders and targets hold ids, never
// object references, and everything is iterated in id order, so every browser gets the same result.
// Combat follows wiki/Combat.md with its placeholder numbers (src/data/combat.json) and the owner's
// answers of 2026-12-07 (see plans and REPORT.md → Demo Phase 2).
// Movement is round 4's (owner, 2026-12-12: the round 5–7 movement work was reverted; movement is being rebuilt
// part by part with the owner). Kept from later rounds: cliff corners, trees, forest sight, the far-away recall.
import { attackTiming, canAttack, DATA, squadSets, squadSize, type SquadSet } from '../data';
import { cos, dist2, len, PI, sin, SQRT2, TAU } from './fmath';
import type { GameMap } from './map';
import { findPath, lineWalkable, nearestReachable, reachableCached } from './path';
import { Rng } from './rng';
import { SightField } from './sight';
import { ENEMY, PLAYER, type SceneDef } from './scene';
import { locate, navMeshOf, navPath } from './navmesh';
import { avoid, turnToward, type Obstacle } from './steer';
import { FlowField, Lab2 } from './lab2';
import { bodyRadius, collide, radiusOf, spriteRadius, type BodyModel, type BodySize, type EnemyPush, type GiveWay, type Motion, type Sc2Idle } from './collide';

/** At least the widest StarCraft II body radius (tiles; every sprite's ground circle fits inside): how far round a unit
 *  avoidance and personal space look for bodies. */
const MAX_BODY = 0.7;

/** Ticks per second. */
export const TICK_RATE = DATA.engine.tickRate;
/** Seconds per tick. */
export const DT = 1 / TICK_RATE;
const C = DATA.combat;
const E = DATA.engine;
/** More than two members can move in one tick, each (walking at the catch-up speed and pushed apart): the slack in
 *  World.inReachOf's quick test. */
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
  /** StarCraft II model (owner, 2026-12-14: units must not just stand behind allies in a fight): ticks it has been
   *  going for a target but standing blocked; and the enemy it chose to go round to (0: none). */
  waitT: number;
  round: number;
  /** Its short path round the fighters to that enemy (StarCraft II model, going round). */
  rpath: { x: number; y: number }[];
  /** Collision trials (owner, 2026-12-13; not used by the Old option): it has reached its spot and stays put until
   *  the spot is restartTiles away; its crowd pressure (0–1); and its own offset from its slot (Step aside, stay:
   *  the place it was pushed to, cleared by its squad's next order). */
  stopped: boolean;
  pressure: number;
  ox: number;
  oy: number;
  /** StarCraft II model (owner, 2026-12-13): its velocity last tick (tiles a second), its own destination (SC2: every
   *  unit gets its own point), whether it is attacking (in range of its target; never pushed by allies), and the way
   *  it turned to avoid last tick (others read it so they don't turn the same way). */
  vx: number;
  vy: number;
  gx: number;
  gy: number;
  goal: boolean;
  atk: boolean;
  avx: number;
  avy: number;
}

export type Order =
  /** Move: fights enemies met on the way, then carries on (owner, 2026-12-08). */
  | { type: 'move'; x: number; y: number }
  /** Move only: ignores enemies (owner, 2026-12-08: the G order). */
  | { type: 'moveOnly'; x: number; y: number }
  | { type: 'attack'; target: number }
  | { type: 'attackMove'; x: number; y: number }
  /** Patrol through its points in a loop (owner, 2026-12-23: Shift-queued patrol points loop, StarCraft II); `leg` is the
   *  point it is walking to. A plain patrol is from where the squad stood to the clicked point and back. */
  | { type: 'patrol'; pts: { x: number; y: number }[]; leg: number }
  | { type: 'hold' }
  | { type: 'attackList'; targets: number[] };

/** An order waiting in a squad's queue (owner, 2026-12-23: Shift queues orders, StarCraft II). Points are the squad's
 *  own: a small group keeps its spacing (the magic box), worked out when the order was queued. */
export type Queued =
  | { t: 'move' | 'moveOnly' | 'attackMove'; x: number; y: number }
  | { t: 'patrol'; pts: { x: number; y: number }[] }
  | { t: 'attack'; target: number }
  | { t: 'attackList'; targets: number[] }
  | { t: 'hold' };

export interface Squad {
  id: number;
  species: string;
  team: number;
  x: number; // squad centre
  y: number;
  path: { x: number; y: number }[];
  order: Order | null;
  /** Orders queued after the current one, first next (at most orderQueueMax). */
  queue: Queued[];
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
  /** Members recalled for being too far away (owner, 2026-12-12), in their balls until tick `at`, when they are sent
   *  out at their place. They are still members for the HP pool. */
  away: { slot: number; at: number; cooldown: number }[];
  /** StarCraft II model: where its path ends (its members' destinations are offsets from it). */
  gx: number;
  gy: number;
  /** StarCraft II model, group walk "one ball" (owner, 2026-12-14: LAB row): the walking group it belongs to (0: none),
   *  and the pace it walks at in it (the group's slowest; 0: its own speed). */
  group: number;
  pace: number;
  /** LAB2: the order (flow field) its members walk (0: none). */
  flow: number;
}

/** A walking group (group walk "one ball"): the squads of one order, which set off together once gathered. */
export interface WalkGroup {
  id: number;
  squads: number[];
  /** The tick it was ordered, and whether it has set off. */
  start: number;
  go: boolean;
}

/** Match settings the Dev Mode trials change through a sandbox command (hashed, so they stay in sync). */
export interface DevSettings {
  squadSet: SquadSet;
  reviveCooldownSec: number;
  /** Trees (owner, 2026-12-12): walk speed share on a tree tile, the sight a tree tile costs from inside a forest
   *  (tiles), and the trunk's radius (tiles) that units walk round. */
  treeSpeed: number;
  forestSight: number;
  trunkSize: number;
  /** Collision trials (owner, 2026-12-13; Dev Mode → LAB): bodies, giving way, enemy pushing, body size, and the
   *  StarCraft II version's idle allies (stay where pushed, or walk back). 'old' / 'same' is round 4's. */
  bodies: BodyModel;
  giveWay: GiveWay;
  enemies: EnemyPush;
  bodySize: BodySize;
  sc2Idle: Sc2Idle;
  /** StarCraft II numbers Blizzard never published (owner, 2026-12-13: LAB rows the owner picks from). */
  sc2Rounds: number;
  sc2Faster: 'speed' | 'all';
  sc2Clear: number;
  sc2Look: number;
  /** Spacing (owner, 2026-12-14: Dev Mode rows), as a share of the two hit boxes: where Pokémon stand (destinations)
   *  and the personal space they keep from each other while walking. */
  sc2Space: number;
  sc2WalkSpace: number;
  sc2Flock: 'low' | 'medium' | 'high';
  sc2Box: number;
  sc2Blocked: number;
  sc2Range: 'edge' | 'centre';
  sc2Melee: number;
  /** A melee unit standing blocked behind allies goes round to an enemy it can reach, at most this many tiles
   *  farther than its target (owner, 2026-12-14: LAB row; 0: it waits). */
  sc2GoRound: number;
  /** Going round, the allies standing blocked too: walls it goes round (the crowd peels off from its edge), or pushed
   *  through (owner, 2026-12-14: LAB row). */
  sc2RoundPast: 'edge' | 'push';
  /** How a group ordered together walks (owner, 2026-12-14: LAB row): each squad on its own path, squad-mates drawn
   *  closer while walking, or the whole group gathered into its packed ball and walking as one. */
  sc2GroupWalk: 'own' | 'closer' | 'ball';
  /** Pathfinding (the flow model, bodies `lab2`; owner, 2026-12-16): version 1 as first approved, version 2, or
   *  version 3 (owner, 2026-12-22: "a pathfinding system that doesn't interrupt each other"). */
  lab2Version: number;
  /** Pathfinding version 3's trials (owner, 2026-12-22: each kind of interrupting as a Dev Mode row): inside a squad
   *  (members' points sorted so their paths don't cross), between squads (walkers read each other's way ahead and take
   *  lanes) and nobody gives up (crowd cost and impatience). The owner's picks (2026-12-22) are always on in version 3:
   *  Swarm walking (Keep shape removed), and small can't push big (collision tiers). */
  v3Squad: 'on' | 'off';
  v3Squads: 'on' | 'off';
  v3Patience: 'on' | 'off';
  /** Dev Mode, version 3 (owner, 2026-12-22: "a single Pokémon breaks apart from the group … make it a very bit less"):
   *  Now, or A bit less (a walker leans toward its walking squad-mates when it drifts from them). Session only. */
  v3BreakAway: 'now' | 'less';
}
export type DevKey = keyof DevSettings;
export const defaultDevSettings = (): DevSettings => ({
  squadSet: 'default', reviveCooldownSec: C.reviveCooldownSec,
  treeSpeed: E.treeSpeedShare, forestSight: E.forestSightTiles, trunkSize: E.trunkTiles,
  // the game's movement (owner, 2026-12-22): Pathfinding version 3; the older models stay for Dev Mode comparisons
  bodies: 'lab2', giveWay: 'old', enemies: 'old', bodySize: 'same', sc2Idle: 'stay',
  sc2Rounds: 4, sc2Faster: 'speed', sc2Clear: 1, sc2Look: 1, sc2Space: 1, sc2WalkSpace: 1.15, sc2Flock: 'medium', sc2Box: 5, sc2Blocked: 1,
  sc2Range: 'edge', sc2Melee: 0.1, sc2GoRound: 12, sc2RoundPast: 'edge', sc2GroupWalk: 'own', lab2Version: 3,
  v3Squad: 'on', v3Squads: 'on', v3Patience: 'on', v3BreakAway: 'now',
});
const DEV_OPTIONS: Partial<Record<DevKey, readonly string[]>> = {
  bodies: ['old', 'soft', 'core', 'solid', 'sc2', 'lab2'], giveWay: ['old', 'return', 'stay', 'round'],
  enemies: ['old', 'block', 'equal', 'bigger'], bodySize: ['same', 'shadow', 'measured'], sc2Idle: ['stay', 'return'],
  sc2Faster: ['speed', 'all'], sc2Flock: ['low', 'medium', 'high'], sc2Range: ['edge', 'centre'], sc2RoundPast: ['edge', 'push'], sc2GroupWalk: ['own', 'closer', 'ball'],
  v3Squad: ['on', 'off'], v3Squads: ['on', 'off'], v3Patience: ['on', 'off'], v3BreakAway: ['now', 'less'],
};
/** Numeric StarCraft II rows and the values each may take. */
const DEV_NUMS: Partial<Record<DevKey, number[]>> = {
  sc2Rounds: [1, 2, 4], sc2Clear: [1, 1.5, 2], sc2Space: [0.9, 1, 1.15], sc2WalkSpace: [0.9, 1, 1.15], sc2Look: [0.5, 1, 1.5], sc2Box: [5, 6], sc2Blocked: [0, 1, 2], sc2Melee: [0.1, 0.5, 1], sc2GoRound: [0, 6, 12, 20], lab2Version: [1, 2, 3],
};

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
  /** Walking groups (group walk "one ball"), in the order they were made. */
  readonly groups: WalkGroup[] = [];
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
  readonly rng: Rng;
  private stress: NonNullable<SceneDef['stress']>;
  private pendingHits: { squadId: number; memberId: number; damage: number; crit: boolean; x: number; y: number; src: HitSource | null }[] = [];
  /** Dev Mode trials (match settings, changed by a sandbox command; a Reset keeps them). */
  readonly dev: DevSettings = defaultDevSettings();
  /** Movement lab overlay (Dev Mode; owner 2026-12-13): while `debugOn`, each tick records every member's spot (where
   *  it was heading before its short path) and the separation push it got. For the view only: never hashed, never read
   *  by the simulation, so it can't change a result. */
  debugOn = false;
  readonly debug = new Map<number, { sx: number; sy: number; px: number; py: number }>();

  constructor(private scene: SceneDef, seed: number) {
    this.map = scene.map;
    // the map is final once a match starts: cliff cuts (used by every move) are looked up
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
      id: this.nextId++, species, team, x, y, path: [], order: null, queue: [], members: [], slots: [],
      speed: C.moveTilesPerSecond, hp: count * C.memberHp, maxHp: count * C.memberHp,
      engaged: 0, repathAt: 0, healUntil: -1, reinforceToggle: false, reinforceNext: 0, reviveReadyTick: 0, away: [], gx: x, gy: y, group: 0, pace: 0, flow: 0,
    };
    sq.slots = this.makeSlots(count, species);
    for (let k = 0; k < count; k++) this.addMember(sq, k, x + sq.slots[k].ox, y + sq.slots[k].oy);
    this.squads.push(sq);
    this.squadById.set(sq.id, sq);
    return sq;
  }

  /** Formation offsets for a squad of `count`: a loose ring around the centre with a little jitter; bigger squads
   *  (the Dev Mode trial of 15 or 20) fill rings outward at the same spacing so they don't pile up. */
  private makeSlots(count: number, species = ''): { ox: number; oy: number }[] {
    // StarCraft II model (owner, 2026-12-13): bodies match the sprites and squad-mates stand touching (SC2's
    // separation radius = radius), on a ring just wide enough, or hexagonal rings for big squads
    if (this.sc2Family) {
      const br = this.br(species), out: { ox: number; oy: number }[] = [];
      const put = (ox: number, oy: number) => { out.push({ ox, oy }); };
      if (count === 1) return [{ ox: 0, oy: 0 }];
      if (count <= DATA.engine.ringMaxMembers) {
        const rr = br / sin(PI / count); // neighbours on the ring are 2 radii apart
        for (let k = 0; k < count; k++) { const a = (k / count) * TAU; put(cos(a) * rr, sin(a) * rr); }
        return out;
      }
      out.push({ ox: 0, oy: 0 });
      for (let ring = 1; out.length < count; ring++) {
        const n = Math.min(6 * ring, count - out.length);
        for (let k = 0; k < n; k++) { const a = (k / n) * TAU; put(cos(a) * 2 * br * ring, sin(a) * 2 * br * ring); }
      }
      return out;
    }
    const r = DATA.engine.clusterRadiusTiles;
    const slots: { ox: number; oy: number }[] = [];
    if (count <= DATA.engine.ringMaxMembers) {
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU + this.rng.next() * 0.8;
        const d = count === 1 ? 0 : r * (0.55 + this.rng.next() * 0.45);
        slots.push({ ox: cos(a) * d, oy: sin(a) * d });
      }
      return slots;
    }
    // rings: 1 in the middle, then 6, 12, 18… at the member spacing, each with a little jitter
    const gap = DATA.engine.bigSquadSpacingTiles;
    slots.push({ ox: 0, oy: 0 });
    for (let ring = 1; slots.length < count; ring++) {
      const n = Math.min(6 * ring, count - slots.length);
      const turn = this.rng.next();
      for (let k = 0; k < n; k++) {
        const a = ((k + turn) / n) * TAU;
        const d = gap * ring * (0.9 + this.rng.next() * 0.2);
        slots.push({ ox: cos(a) * d, oy: sin(a) * d });
      }
    }
    return slots;
  }

  /** Dev Mode trial settings (sandbox command). A new squad-size set resizes every squad at once, keeping its
   *  HP percentage, the way the wiki has evolving work (wiki/Units-and-Skills.md). */
  setDev(key: string, value: number | string) {
    if (key === 'squadSet' && typeof value === 'string' && (squadSets() as string[]).includes(value)) {
      if (this.dev.squadSet === value) return;
      this.dev.squadSet = value as SquadSet;
      for (const sq of [...this.squads]) this.resize(sq, squadSize(sq.species, this.dev.squadSet));
    } else if (key === 'reviveCooldownSec' && typeof value === 'number' && value >= 0 && value <= 10) this.dev.reviveCooldownSec = value;
    else if (key === 'treeSpeed' && typeof value === 'number' && value >= 0.1 && value <= 1) this.dev.treeSpeed = value;
    else if (key === 'forestSight' && typeof value === 'number' && value >= 1 && value <= 8) this.dev.forestSight = value;
    else if (key === 'trunkSize' && typeof value === 'number' && value >= 0 && value <= 0.45) this.dev.trunkSize = value;
    else if (typeof value === 'number' && DEV_NUMS[key as DevKey]?.includes(value)) (this.dev as unknown as Record<string, number>)[key] = value;
    else if (typeof value === 'string' && DEV_OPTIONS[key as DevKey]?.includes(value)) {
      (this.dev as unknown as Record<string, string>)[key] = value;
      // the StarCraft II model spaces squads by body size (and back): new places for everyone
      if (key === 'bodies') for (const sq of this.squads) sq.slots = this.makeSlots(sq.slots.length, sq.species);
      // a change of model starts everyone afresh (nobody keeps a stop, a pushed-to place or crowd pressure)
      for (const m of this.members) { m.stopped = false; m.pressure = 0; m.ox = 0; m.oy = 0; }
    }
  }

  private resize(sq: Squad, count: number) {
    const frac = sq.hp / sq.maxHp;
    sq.maxHp = count * C.memberHp;
    sq.hp = sq.maxHp * frac;
    sq.slots = this.makeSlots(count, sq.species);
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
      cooldown: 0, atkStart: -1, atkScale: 1, hitTick: -1, hitMemberId: 0, hitSquadId: 0, nav: [], farTicks: 0, waitT: 0, round: 0, rpath: [],
      stopped: false, pressure: 0, ox: 0, oy: 0, vx: 0, vy: 0, gx: x, gy: y, goal: false, atk: false, avx: 0, avy: 0,
    };
    // a place in a wall, on another level or behind a cliff from the centre: it starts at the centre
    const [ti, tj] = this.map.tileAt(m.x, m.y), [ci, cj] = this.map.tileAt(sq.x, sq.y);
    if (!this.map.walkable(ti, tj) || (this.map.conn(ti, tj) & this.map.conn(ci, cj)) === 0 || !lineWalkable(this.map, sq.x, sq.y, m.x, m.y, 0)) { m.x = sq.x; m.y = sq.y; }
    // StarCraft II model: it appears where its hit box is free (the nearest such place), as SC2 places a unit that is
    // made or unloaded, so it never starts inside another
    if (this.sc2Family) [m.x, m.y] = this.freeSpot(sq.species, m.x, m.y, this.members.map((o) => [o.x, o.y, o.squad.species] as const));
    m.z = this.map.heightAt(m.x, m.y);
    m.px = m.x; m.py = m.y; m.pz = m.z;
    m.gx = m.x; m.gy = m.y;
    // StarCraft II model: a Pokémon sent out (or back out) joins its squad's place: its slot round where the squad's
    // path ends (or the nearest free place to it among the others' destinations), so it walks there instead of
    // standing wherever it appeared
    if (this.sc2Family && sq.members.length) {
      const sl = sq.slots[slot] ?? { ox: 0, oy: 0 };
      const goals = this.members.filter((o) => o.goal).map((o) => [o.gx, o.gy, o.squad.species] as const);
      let [gx, gy] = this.freeSpot(sq.species, sq.gx + sl.ox, sq.gy + sl.oy, goals);
      // (Pathfinding version 3: a hard core's room from the map's edge, where it could never stand)
      if (this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3) {
        const c = spriteRadius(sq.species) * E.lab2.core, n = this.map.n;
        gx = Math.min(n - c, Math.max(c, gx)); gy = Math.min(n - c, Math.max(c, gy));
        // (and only a place it can walk straight to: one up a cliff beside it, with no order's field to lead it round,
        // it pressed against for ever: audit 2026-12-23)
        if (!lineWalkable(this.map, m.x, m.y, gx, gy, 0)) { gx = m.x; gy = m.y; }
      }
      if (locate(navMeshOf(this.map), gx, gy) >= 0) { m.gx = gx; m.gy = gy; m.goal = true; }
    }
    sq.members.push(m);
    sq.members.sort((a, b) => a.id - b.id);
    // keep world.members in id order: a new member always has the highest id
    this.members.push(m);
    this.memberById.set(m.id, m);
    return m;
  }

  /** StarCraft II model: the nearest place to (x, y) where a body of this species touches none of `others` (x, y,
   *  species), on walkable ground the navmesh covers and connected to (x, y); searched on rings, half a
   *  body apart. (x, y) itself when it is free or nothing is found. */
  private freeSpot(species: string, x: number, y: number, others: (readonly [number, number, string])[]): [number, number] {
    const r = this.br(species), mesh = navMeshOf(this.map), map = this.map;
    const [ki, kj] = map.tileAt(x, y), conn0 = map.walkable(ki, kj) ? map.conn(ki, kj) : 0;
    const near = others.filter(([ox, oy]) => Math.abs(ox - x) < 12 && Math.abs(oy - y) < 12);
    const free = (px: number, py: number) => {
      for (const [ox, oy, os] of near) if (len(ox - px, oy - py) < r + this.br(os) - 1e-6) return false;
      return true;
    };
    if (free(x, y)) return [x, y];
    const step = r * 0.5;
    for (let ring = 1; ring <= 24; ring++) {
      const count = 6 * ring;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU;
        const ox = cos(a) * step * ring, oy = sin(a) * step * ring;
        const px = x + ox, py = y + oy, [i, j] = map.tileAt(px, py);
        if (!map.walkable(i, j) || (conn0 && (map.conn(i, j) & conn0) === 0) || locate(mesh, px, py) < 0) continue;
        if (free(px, py)) return [px, py];
      }
    }
    return [x, y];
  }

  // ---------- orders (called by applyCommand only) ----------

  /** Path every squad to its own free tile near a point. */
  private pathTo(squads: Squad[], x: number, y: number, set: (sq: Squad, dest: { x: number; y: number }) => void, walkOnly = false) {
    // a new order: members drop any place they were pushed to (Step aside, stay)
    for (const sq of squads) { sq.group = 0; sq.pace = 0; for (const m of sq.members) { m.ox = 0; m.oy = 0; m.stopped = false; } }
    if (this.sc2Family && (this.keepFormation(squads, x, y, set) || this.packGoals(squads, x, y, set, walkOnly))) {
      if (this.dev.bodies === 'lab2') this.lab2.order(squads);
      return;
    }
    const used = new Set<number>();
    // nearest squad first; ties by id
    const sorted = [...squads].sort((a, b) => dist2(a.x, a.y, x, y) - dist2(b.x, b.y, x, y) || a.id - b.id);
    const masks = new Map<number, Uint8Array>();
    for (const sq of sorted) {
      const [si, sj] = this.map.tileAt(sq.x, sq.y);
      const key = sj * this.map.n + si;
      let mask = masks.get(key);
      if (!mask) { mask = reachableCached(this.map, si, sj); masks.set(key, mask); }
      const dest = nearestReachable(this.map, mask, x, y, used);
      if (!dest) continue;
      used.add(dest.j * this.map.n + dest.i);
      // finish at the exact click point when the squad is the one that got the clicked tile (the tile as the rules
      // see it: a click on a cliff's cut-off corner is low ground)
      const [ci, cj] = this.map.tileAt(x, y);
      const exact = dest.i === ci && dest.j === cj;
      const path = this.sc2Family
        ? this.sc2Path(sq, sq.x, sq.y, exact ? x : dest.i + 0.5, exact ? y : dest.j + 0.5)
        : findPath(this.map, si, sj, dest.i, dest.j, this.treeCost());
      // (Pathfinding version 3 walks by its order's field, not this path: a squad whose centre is somewhere a big body's
      // path can't start still goes, instead of ignoring the order)
      if (!path && !(this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3)) continue;
      if (!path) {
        const ex = exact ? x : dest.i + 0.5, ey = exact ? y : dest.j + 0.5;
        // (its end point as the path: an empty path reads as arrived, and the order was dropped on the next tick)
        sq.path = [{ x: ex, y: ey }];
        this.setGoals(sq, ex, ey, (m) => [ex + (sq.slots[m.slot]?.ox ?? 0), ey + (sq.slots[m.slot]?.oy ?? 0)]);
        set(sq, { x: dest.i + 0.5, y: dest.j + 0.5 });
        continue;
      }
      if (exact && path.length) path[path.length - 1] = { x, y };
      sq.path = path;
      if (this.sc2Family) {
        // StarCraft II: every unit gets its own destination point, never shared (GDC 2011): its place in the squad
        // round where the squad's path ends
        const end = path.length ? path[path.length - 1] : { x: sq.x, y: sq.y };
        this.setGoals(sq, end.x, end.y, (m) => [end.x + (sq.slots[m.slot]?.ox ?? 0), end.y + (sq.slots[m.slot]?.oy ?? 0)]);
      }
      set(sq, { x: dest.i + 0.5, y: dest.j + 0.5 });
    }
    if (this.dev.bodies === 'lab2') this.lab2.order(squads);
  }

  /** StarCraft II's "magic box" (community measurements): a group small enough (no wider or taller than the LAB box
   *  size) ordered to a point outside its own box keeps its spacing: every unit moves by the same offset. Returns false
   *  (converge round the click instead) when the group is too big, the click is inside its box, or a squad can't
   *  keep its place there. */
  private keepFormation(squads: Squad[], x: number, y: number, set: (sq: Squad, dest: { x: number; y: number }) => void): boolean {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0, n = 0;
    for (const sq of squads) for (const m of sq.members) {
      x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); y0 = Math.min(y0, m.y); y1 = Math.max(y1, m.y);
      cx += m.x; cy += m.y; n++;
    }
    if (!n || (x >= x0 && x <= x1 && y >= y0 && y <= y1) || x1 - x0 > this.dev.sc2Box || y1 - y0 > this.dev.sc2Box) return false;
    cx /= n; cy /= n;
    const ox = x - cx, oy = y - cy, mesh = navMeshOf(this.map);
    const paths = new Map<Squad, { x: number; y: number }[]>();
    // (Pathfinding version 3: every member's own point must have room for its hard core, else the group packs round the
    // click instead; a moved formation could put a point against the map's edge or a cliff, where nobody can stand)
    if (this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3) {
      const map = this.map, [ki, kj] = map.tileAt(x, y), conn0 = map.conn(ki, kj);
      const stands = (px: number, py: number) => { if (px < 0 || py < 0 || px >= map.n || py >= map.n) return false; const [i, j] = map.tileAt(px, py); return map.walkable(i, j) && (map.conn(i, j) & conn0) !== 0; };
      for (const sq of squads) {
        const c = spriteRadius(sq.species) * E.lab2.core;
        for (const m of sq.members) {
          const px = m.x + ox, py = m.y + oy;
          if (!stands(px - c, py) || !stands(px + c, py) || !stands(px, py - c) || !stands(px, py + c)) return false;
        }
      }
    }
    for (const sq of squads) {
      if (locate(mesh, sq.x + ox, sq.y + oy) < 0) return false;
      const p = this.sc2Path(sq, sq.x, sq.y, sq.x + ox, sq.y + oy);
      if (!p) return false;
      paths.set(sq, p);
    }
    for (const sq of squads) {
      sq.path = paths.get(sq)!;
      const ex = sq.x + ox, ey = sq.y + oy;
      this.setGoals(sq, ex, ey, (m) => [m.x + ox, m.y + oy]);
      set(sq, { x: ex, y: ey });
    }
    return true;
  }

  /**
   * StarCraft II model: every Pokémon ordered gets its own destination, with room for its hit box (GDC: "each
   * individual unit gets its own destination point … never two units to the same location"). Points are packed round
   * the click, on the click's walkable ground: each Pokémon takes the nearest free place where its own hit box ×
   * personal space touches nobody else's, so small and
   * big bodies pack without gaps. Squads take theirs side by side, in the place each squad's middle has in the group
   * (the group's spread scaled to the packed spread; middle squads first), and inside a squad each member takes the
   * point on its own side, so paths don't cross. Each squad walks one path to the middle of its members' points.
   * False when the ground there can't take them all (then squads use free tiles).
   */
  private packGoals(squads: Squad[], x: number, y: number, set: (sq: Squad, dest: { x: number; y: number }) => void, walkOnly = false): boolean {
    const units = squads.flatMap((sq) => sq.members);
    if (!units.length) return false;
    const mesh = navMeshOf(this.map), map = this.map, space = this.dev.bodies === 'lab2' ? E.lab2.space : this.dev.sc2Space;
    const [ki, kj] = map.tileAt(x, y);
    if (!map.walkable(ki, kj)) return false;
    const conn0 = map.conn(ki, kj);
    // Pathfinding version 3: only points a short walk from the click (not just near it in a straight line), so nobody's
    // point is on the far side of a wall from the click, behind a gap the rest of the group is coming through
    // (only as far as the packing can reach: its candidates lie within `limit` below, worked out from the group)
    let walkFrom: FlowField | null = null;
    // (and room for a body's hard core there: a point against the map's edge or a cliff can't be stood on)
    let coreRoom = 0;
    if (this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3) for (const u of units) coreRoom = Math.max(coreRoom, spriteRadius(u.squad.species) * E.lab2.core);
    const stands = (px: number, py: number) => { if (px < 0 || py < 0 || px >= map.n || py >= map.n) return false; const [i, j] = map.tileAt(px, py); return map.walkable(i, j) && (map.conn(i, j) & conn0) !== 0; };
    // (cheapest checks first)
    const ok = (px: number, py: number) => {
      const [i, j] = map.tileAt(px, py);
      if (!map.walkable(i, j) || (map.conn(i, j) & conn0) === 0) return false;
      if (walkFrom) {
        const c = walkFrom.at(px, py);
        if (c < 0 || c / 20 > E.lab3.walkShare * len(px - x, py - y) + 1) return false;
        if (!stands(px - coreRoom, py) || !stands(px + coreRoom, py) || !stands(px, py - coreRoom) || !stands(px, py + coreRoom)) return false;
        // (and in sight of the click: through a one-tile gap the walk is short, but a point beyond it is behind the
        // wall the group comes through; walkers against the wall followed the field toward such a point, away from
        // their own: audit 2026-12-23, 320 Pokémon ordered through the Choke's gap flicked back and forth there)
        if (!lineWalkable(map, x, y, px, py, 0)) return false;
      }
      return locate(mesh, px, py) >= 0;
    };
    // room each needs (radius × personal space), and the area they cover all together
    let rmin = Infinity, rmax = 0, area = 0, cx = 0, cy = 0;
    const room = new Map<number, number>();
    for (const u of units) {
      const ru = this.br(u.squad.species) * space;
      room.set(u.id, ru);
      rmin = Math.min(rmin, ru); rmax = Math.max(rmax, ru); area += ru * ru;
      cx += u.x; cy += u.y;
    }
    cx /= units.length; cy /= units.length;
    // candidate places: a fine hexagonal grid (half the smallest body) round the click, out to a disc a good deal
    // bigger than they need packed, on walkable ground
    const step = rmin, limit = Math.sqrt(area / 0.6) + 2 * rmax, v3 = this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3;
    const cand: { bx: number; by: number; wx: number; wy: number }[] = [];
    /** Candidates where not even the smallest body fits any more (skipped from then on, until a fresh packing). */
    const dead: number[] = [];
    const key = (i: number, j: number) => i + ',' + j;
    const G = Math.max(step * 4, 1e-3), cgrid = new Map<string, number[]>();
    if (v3) walkFrom = new FlowField(map, [[x, y]], 1 / this.dev.treeSpeed, undefined, undefined, (E.lab3.walkShare * limit + 2) * 20, true);
    const rows = Math.ceil(limit / (step * 0.866));
    for (let jr = -rows; jr <= rows; jr++)
      for (let ir = -rows - 1; ir <= rows + 1; ir++) {
        const bx = (ir + (jr & 1 ? 0.5 : 0)) * step, by = jr * step * 0.866;
        if (bx * bx + by * by > limit * limit || !ok(x + bx, y + by)) continue;
        const kk = key(Math.floor(bx / G), Math.floor(by / G));
        let l = cgrid.get(kk); if (!l) cgrid.set(kk, (l = []));
        l.push(cand.length);
        cand.push({ bx, by, wx: x + bx, wy: y + by });
        dead.push(0);
      }
    const rings = Math.ceil((2 * limit) / G) + 2;
    if (!cand.length) return false;
    // places taken so far, in a grid
    const cell = 2 * rmax, placed = new Map<string, [number, number, number][]>();
    const fits = (bx: number, by: number, ru: number) => {
      const ci = Math.floor(bx / cell), cj = Math.floor(by / cell);
      for (let j = cj - 1; j <= cj + 1; j++)
        for (let i = ci - 1; i <= ci + 1; i++)
          for (const [px, py, pr] of placed.get(key(i, j)) ?? []) if ((px - bx) * (px - bx) + (py - by) * (py - by) < (pr + ru) * (pr + ru) - 1e-9) return false;
      return true;
    };
    const take = (bx: number, by: number, ru: number) => {
      const k = key(Math.floor(bx / cell), Math.floor(by / cell));
      if (!placed.has(k)) placed.set(k, []);
      placed.get(k)!.push([bx, by, ru]);
    };
    /** The free candidate nearest (qx, qy) (from the click) where a body of room ru fits; -1 if none (ties: the
     *  lowest index). Searched ring by ring over a grid of the candidates, nearest rings first, so a big order doesn't
     *  sort every candidate for every Pokémon (the same answer as sorting them all; 2026-12-22: a 200 ms hitch on an
     *  iPad-sized order before). */
    const nearest = (qx: number, qy: number, ru: number) => {
      const qi = Math.floor(qx / G), qj = Math.floor(qy / G);
      let bestD = Infinity, bestK = -1;
      for (let r = 0; r <= rings; r++) {
        const ring: [number, number][] = [];
        for (let j = qj - r; j <= qj + r; j++)
          for (let i = qi - r; i <= qi + r; i++) {
            if (Math.max(Math.abs(i - qi), Math.abs(j - qj)) !== r) continue;
            for (const k of cgrid.get(key(i, j)) ?? []) if (!dead[k]) ring.push([(cand[k].bx - qx) * (cand[k].bx - qx) + (cand[k].by - qy) * (cand[k].by - qy), k]);
          }
        ring.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
        for (const [d, k] of ring) {
          if (d > bestD || (d === bestD && k > bestK)) break;
          if (fits(cand[k].bx, cand[k].by, ru)) { bestD = d; bestK = k; break; }
          if (ru <= rmin) dead[k] = 1;
        }
        // (anything in a farther ring is at least r cells away along one axis)
        if (bestK >= 0 && bestD < (r * G) * (r * G)) break;
      }
      return bestK;
    };
    // the group's spread, scaled to the packed spread (a disc of the area they need)
    let su = 0;
    for (const u of units) su = Math.max(su, len(u.x - cx, u.y - cy));
    // (squads' middles spread to the packed disc's radius less a squad's own radius, so the outer squads' points
    // stay inside the disc instead of growing past it)
    let sqR = 0, nsq = 0;
    for (const sq of squads) if (sq.members.length) { let a2 = 0; for (const mm of sq.members) { const q = room.get(mm.id)!; a2 += q * q; } sqR += Math.sqrt(a2); nsq++; }
    const discR = Math.max(0, Math.sqrt(area / 0.9) - (nsq ? sqR / nsq : 0));
    const scale = su > 1e-6 ? discR / su : 0;
    const order = squads.filter((sq) => sq.members.length).map((sq) => {
      let mx = 0, my = 0;
      for (const mm of sq.members) { mx += mm.x; my += mm.y; }
      mx /= sq.members.length; my /= sq.members.length;
      const tx = mx - cx, ty = my - cy;
      return { sq, mx, my, tx: tx * scale, ty: ty * scale };
    });
    order.sort((p, q) => p.tx * p.tx + p.ty * p.ty - (q.tx * q.tx + q.ty * q.ty) || p.sq.id - q.sq.id);
    const goal = new Map<number, [number, number]>();
    for (const o of order) {
      // the squad's members, biggest first, each next to the squad's points so far
      const ms = [...o.sq.members].sort((a, b) => room.get(b.id)! - room.get(a.id)! || a.id - b.id);
      const mine: number[] = [];
      let ax = o.tx, ay = o.ty;
      for (const mm of ms) {
        const k = nearest(ax, ay, room.get(mm.id)!);
        if (k < 0) return false;
        take(cand[k].bx, cand[k].by, room.get(mm.id)!);
        mine.push(k);
        ax = mine.reduce((s2, q) => s2 + cand[q].bx, 0) / mine.length;
        ay = mine.reduce((s2, q) => s2 + cand[q].by, 0) / mine.length;
      }
      // inside the squad: each member to the point on its own side (sizes kept: a point is swapped only between
      // members of the same room)
      const mid = [mine.reduce((s2, q) => s2 + cand[q].wx, 0) / mine.length, mine.reduce((s2, q) => s2 + cand[q].wy, 0) / mine.length];
      // Pathfinding version 3, inside a squad (Kinetik 2026's fluid sort): members and points in the move's frame, both
      // sorted front-to-back, cut into rows, each row left-to-right; member n takes point n, so no two paths cross
      // (move orders only: on an attack-move the fight decides where they end up, and the sorted points there made
      // fights wobble more: 40 v 40, 37 → 52 reversals a second)
      if (walkOnly && this.v3('v3Squad')) {
        const pts = mine.map((k) => [cand[k].wx, cand[k].wy] as [number, number]);
        fluidSort(ms, pts, x - cx, y - cy).forEach(([mm, p]) => goal.set(mm.id, p));
        continue;
      }
      const pairs: [number, number, number][] = [];
      ms.forEach((mm, a) => mine.forEach((k, b) => {
        if (room.get(mm.id) !== room.get(ms[b].id)) return;
        pairs.push([dist2(mm.x - o.mx, mm.y - o.my, cand[k].wx - mid[0], cand[k].wy - mid[1]), a, b]);
      }));
      pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
      const used = new Set<number>();
      for (const [, a, b] of pairs) {
        const mm = ms[a];
        if (used.has(b) || goal.has(mm.id)) continue;
        used.add(b); goal.set(mm.id, [cand[mine[b]].wx, cand[mine[b]].wy]);
      }
    }
    const ends = new Map<Squad, [number, number]>();
    for (const sq of squads) {
      if (!sq.members.length) continue;
      let ex = 0, ey = 0;
      for (const mm of sq.members) { const g = goal.get(mm.id)!; ex += g[0]; ey += g[1]; }
      ends.set(sq, [ex / sq.members.length, ey / sq.members.length]);
    }
    const ball = this.dev.bodies === 'sc2' && this.dev.sc2GroupWalk === 'ball' && ends.size > 1 && this.ballPaths(ends, cx, cy);
    for (const [sq, [ex, ey]] of ends) {
      // (Pathfinding version 3 walks by its order's field: a squad whose centre is somewhere a big body's path can't
      // start keeps its end point as the path, instead of an empty one that reads as arrived; audit 2026-12-23, two
      // Kangaskhan squads of a big order on the normal map ignored it)
      if (!ball) sq.path = this.sc2Path(sq, sq.x, sq.y, ex, ey) ?? (this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3 ? [{ x: ex, y: ey }] : []);
      this.setGoals(sq, ex, ey, (mm) => goal.get(mm.id)!);
      set(sq, { x: ex, y: ey });
    }
    return true;
  }

  /**
   * Group walk "one ball" (owner, 2026-12-14: LAB row): the squads of one order walk as their packed ball. One path is
   * worked out for the group, from where its members are now (cx, cy) to the middle of their destinations; each squad's
   * centre takes the same path moved by its own place in the ball, starting at that place round the group's middle
   * (its members gather there), and walks it at the group's slowest pace once the whole group has gathered. False
   * (each squad on its own path) when the moved paths would leave the walkable ground.
   */
  private ballPaths(ends: Map<Squad, [number, number]>, cx: number, cy: number): boolean {
    let gx = 0, gy = 0, n = 0, rmax = 0, pace = Infinity;
    for (const [sq, [ex, ey]] of ends) { gx += ex; gy += ey; n++; rmax = Math.max(rmax, this.br(sq.species)); pace = Math.min(pace, sq.speed); }
    gx /= n; gy /= n;
    const mesh = navMeshOf(this.map);
    const gp = navPath(mesh, cx, cy, gx, gy, rmax, this.treeCost());
    if (!gp) return false;
    const plans = new Map<Squad, { x: number; y: number }[]>();
    for (const [sq, [ex, ey]] of ends) {
      const ox = ex - gx, oy = ey - gy;
      const pts = [{ x: cx + ox, y: cy + oy }, ...gp.map((p) => ({ x: p.x + ox, y: p.y + oy }))];
      for (let k = 0; k < pts.length; k++) {
        if (locate(mesh, pts[k].x, pts[k].y) < 0) return false;
        if (k && !lineWalkable(this.map, pts[k - 1].x, pts[k - 1].y, pts[k].x, pts[k].y, 0)) return false;
      }
      pts[pts.length - 1] = { x: ex, y: ey };
      plans.set(sq, pts);
    }
    const id = this.nextId++;
    this.groups.push({ id, squads: [...plans.keys()].map((q) => q.id), start: this.tick, go: false });
    for (const [sq, pts] of plans) {
      // the centre moves to its place in the gathered ball; the members walk there to gather
      sq.x = pts[0].x; sq.y = pts[0].y;
      sq.path = pts.slice(1);
      sq.group = id; sq.pace = pace;
    }
    return true;
  }

  /** Walking groups: one sets off once its members have gathered round their places (or after gatherSec); a group
   *  none of whose squads is still in it is dropped. */
  private stepGroups() {
    for (let k = this.groups.length - 1; k >= 0; k--) {
      const g = this.groups[k];
      const sqs = g.squads.map((id) => this.squadById.get(id)).filter((q): q is Squad => !!q && q.group === g.id);
      if (!sqs.length) { this.groups.splice(k, 1); continue; }
      if (g.go) continue;
      let near = 0, all = 0;
      for (const sq of sqs) for (const m of sq.members) {
        all++;
        if (len(sq.x + (m.gx - sq.gx) - m.x, sq.y + (m.gy - sq.gy) - m.y) <= E.sc2.gatherTiles) near++;
      }
      if (near >= E.sc2.gatherShare * all || this.tick - g.start >= E.sc2.gatherSec * TICK_RATE) g.go = true;
    }
  }

  /** StarCraft II model: the squad's path end and each member's own destination (moved to the squad's end when it
   *  would be off the walkable ground). */
  private setGoals(sq: Squad, ex: number, ey: number, goal: (m: Member) => [number, number]) {
    sq.gx = ex; sq.gy = ey;
    const mesh = navMeshOf(this.map);
    const v3 = this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3, map = this.map;
    for (const m of sq.members) {
      let [gx, gy] = goal(m);
      if (locate(mesh, gx, gy) < 0) { gx = ex; gy = ey; }
      // (Pathfinding version 3: a member standing where its point can't be walked to, as when its squad is split by
      // water and the squad's centre is on the other side, takes the nearest place it can walk to; audit 2026-12-23:
      // half a squad pressed against the water's edge for good, its points on the far side)
      if (v3) {
        const [mi, mj] = map.tileAt(m.x, m.y), [gi, gj] = map.tileAt(gx, gy);
        if (map.walkable(mi, mj)) {
          const mask = reachableCached(map, mi, mj);
          if (!map.inside(gi, gj) || !mask[gj * map.n + gi]) {
            const d = nearestReachable(map, mask, gx, gy);
            [gx, gy] = d ? [d.i + 0.5, d.j + 0.5] : [m.x, m.y];
          }
        }
      }
      m.gx = gx; m.gy = gy; m.goal = true; m.stopped = false;
    }
  }

  /** StarCraft II model: members stay where they stand (Hold, Stop, a fight that ends without an order to go on). */
  private goalsHere(sq: Squad) {
    sq.group = 0; sq.pace = 0;
    for (const m of sq.members) { m.gx = m.x; m.gy = m.y; m.goal = true; m.stopped = false; }
    sq.gx = sq.x; sq.gy = sq.y;
  }

  private clearFight(sq: Squad) {
    sq.engaged = 0;
    for (const m of sq.members) m.targetId = 0;
  }

  /** Move: walks to a point and fights enemies met on the way (owner, 2026-12-08). */
  orderMove(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    this.pathTo(squads, x, y, (sq, d) => { sq.order = { type: 'move', x: d.x, y: d.y }; }, true);
  }

  /** Move only: ignores enemies on the way (StarCraft's move; owner, 2026-12-08). */
  orderMoveOnly(squads: Squad[], x: number, y: number) {
    for (const sq of squads) this.clearFight(sq);
    this.pathTo(squads, x, y, (sq, d) => { sq.order = { type: 'moveOnly', x: d.x, y: d.y }; }, true);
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
    this.pathTo(squads, x, y, (sq, d) => { const a = from.get(sq.id)!; sq.order = { type: 'patrol', pts: [{ x: a.x, y: a.y }, { x: d.x, y: d.y }], leg: 1 }; });
  }

  /**
   * Shift-queue (owner, 2026-12-23, StarCraft II): squads with an order (or orders queued) take `q` after the rest; the
   * others act on it at once, as without Shift. At most orderQueueMax wait in a squad's queue; more are left out.
   * Points: a small group whose box the point is outside of keeps its spacing (the magic box, as keepFormation), each
   * squad's offset measured from where it will be when the step starts (its last point); else they all go to the point.
   * Patrol points join the patrol before them, so they loop.
   */
  queueOrder(squads: Squad[], q: Queued) {
    const busy = squads.filter((sq) => sq.order || sq.queue.length), idle = squads.filter((sq) => !sq.order && !sq.queue.length);
    if (idle.length) this.startNow(idle, q);
    if (!busy.length) return;
    const pointed = q.t === 'move' || q.t === 'moveOnly' || q.t === 'attackMove' || q.t === 'patrol';
    const click = q.t === 'patrol' ? q.pts[0] : 'x' in q ? { x: q.x, y: q.y } : null;
    let offset: Map<Squad, { x: number; y: number }> | null = null;
    if (pointed && click) {
      // where each squad will be when this step starts: its last point
      const at = new Map(busy.map((sq) => [sq, this.lastPoint(sq)] as const));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
      for (const p of at.values()) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); cx += p.x; cy += p.y; }
      cx /= busy.length; cy /= busy.length;
      const inside = click.x >= x0 && click.x <= x1 && click.y >= y0 && click.y <= y1;
      if (busy.length > 1 && !inside && x1 - x0 <= this.dev.sc2Box && y1 - y0 <= this.dev.sc2Box) {
        offset = new Map();
        for (const [sq, p] of at) {
          const px = click.x + p.x - cx, py = click.y + p.y - cy, [i, j] = this.map.tileAt(px, py);
          // (a point it can't stand on: the clicked point itself)
          offset.set(sq, this.map.inside(i, j) && this.map.walkable(i, j) ? { x: px, y: py } : click);
        }
      }
    }
    for (const sq of busy) {
      const own = offset?.get(sq) ?? click;
      const item: Queued = q.t === 'patrol' ? { t: 'patrol', pts: [own!] } : 'x' in q ? { ...q, x: own!.x, y: own!.y } : JSON.parse(JSON.stringify(q));
      // (patrol points join the patrol before them, queued or under way)
      const last = sq.queue[sq.queue.length - 1];
      if (item.t === 'patrol' && last?.t === 'patrol') { if (last.pts.length < E.orderQueueMax) last.pts.push(item.pts[0]); continue; }
      if (item.t === 'patrol' && !sq.queue.length && sq.order?.type === 'patrol') { if (sq.order.pts.length < E.orderQueueMax + 1) sq.order.pts.push(item.pts[0]); continue; }
      if (sq.queue.length < E.orderQueueMax) sq.queue.push(item);
    }
  }

  /** Where a squad will be once its current order and queue are done (for queued points). */
  private lastPoint(sq: Squad): { x: number; y: number } {
    for (let k = sq.queue.length - 1; k >= 0; k--) {
      const q = sq.queue[k];
      if (q.t === 'patrol') return q.pts[q.pts.length - 1];
      if ('x' in q) return { x: q.x, y: q.y };
    }
    const o = sq.order;
    if (o && 'x' in o) return { x: o.x, y: o.y };
    if (o?.type === 'patrol') return o.pts[o.pts.length - 1];
    return { x: sq.x, y: sq.y };
  }

  /** Gives `q` to squads at once (a queued order with nothing before it, or the next one coming up). */
  private startNow(squads: Squad[], q: Queued) {
    if (q.t === 'move') this.orderMove(squads, q.x, q.y);
    else if (q.t === 'moveOnly') this.orderMoveOnly(squads, q.x, q.y);
    else if (q.t === 'attackMove') this.orderAttackMove(squads, q.x, q.y);
    else if (q.t === 'attack') this.orderAttack(squads, q.target);
    else if (q.t === 'attackList') this.orderAttackList(squads, q.targets);
    else if (q.t === 'hold') this.orderHold(squads);
    else if (q.t === 'patrol') {
      this.orderPatrol(squads, q.pts[0].x, q.pts[0].y);
      for (const sq of squads) if (sq.order?.type === 'patrol') sq.order.pts.push(...q.pts.slice(1));
    }
  }

  /** The squad's order is done: the next queued one that can still be done starts (a target gone is skipped). */
  private nextQueued(sq: Squad) {
    while (!sq.order && sq.queue.length) this.startNow([sq], sq.queue.shift()!);
  }

  /** A plain order (no Shift) or Stop: whatever was queued is dropped. */
  clearQueue(squads: Squad[]) { for (const sq of squads) sq.queue = []; }

  /** Hold position: never moves, attacks what comes in reach. */
  orderHold(squads: Squad[]) {
    for (const sq of squads) { sq.order = { type: 'hold' }; sq.path = []; this.clearFight(sq); if (this.sc2Family) this.goalsHere(sq); }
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
    for (const sq of squads) { sq.order = null; sq.path = []; this.clearFight(sq); if (this.sc2Family) this.goalsHere(sq); }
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
    sq.path = !dest ? [] : this.sc2Family
      ? this.sc2Path(sq, sq.x, sq.y, dest.i + 0.5, dest.j + 0.5) ?? []
      : findPath(this.map, si, sj, dest.i, dest.j, this.treeCost()) ?? [];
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
    let x = sq.x + off.ox, y = sq.y + off.oy;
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
    m.targetId = 0;
    sq.members.splice(sq.members.indexOf(m), 1);
    this.members.splice(this.members.indexOf(m), 1);
    this.memberById.delete(m.id);
    // (the movement model drops what it kept for it, such as a free place it held: audit 2026-12-23, it never did)
    this.lab2.forget(m.id);
    // sent out in order of recall (a later recall never comes out first)
    sq.away.push({ slot: m.slot, at: this.tick + Math.round(E.recallFarSec * TICK_RATE), cooldown: m.cooldown });
  }

  private faint(m: Member) {
    const sq = m.squad;
    this.events.push({ t: 'faint', species: sq.species, team: sq.team, memberId: m.id, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy });
    sq.members.splice(sq.members.indexOf(m), 1);
    this.members.splice(this.members.indexOf(m), 1);
    this.memberById.delete(m.id);
    this.lab2.forget(m.id);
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
      // fields depend only on the map, the tile, the range and the forest choice: shared by every squad there, and
      // the cache is emptied when it grows large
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
  /** What each member did this tick, for the collision pass (worked out again every tick; not game state). */
  private motion = new Map<number, Motion>();
  /** The StarCraft II model or LAB2 (which shares its orders, own destinations, squads and targeting). */
  /** Is this Pathfinding version 3 row on (the flow model, version 3)? */
  /** Pathfinding version 3's collision tiers (owner's pick, 2026-12-22: small doesn't push big): always on in it. */
  v3Tiers(): boolean { return this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3; }
  v3(key: 'v3Squad' | 'v3Squads' | 'v3Patience'): boolean { return this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3 && this.dev[key] === 'on'; }
  private get sc2Family() { return this.dev.bodies === 'sc2' || this.dev.bodies === 'lab2'; }
  /** LAB2's movement model (src/sim/lab2.ts). */
  readonly lab2: Lab2 = new Lab2({
    world: this as World,
    grid: this.grid,
    motion: this.motion,
    memberTarget: (m, sq) => this.memberTarget(m, sq),
    targetPool: (sq, t) => this.targetPool(sq, t),
    inRange: (m, e) => this.inRangeSc2(m, e),
    startAttack: (m, e) => this.startAttack(m, e),
    release: (m) => this.release(m),
    swingTicks: (m) => this.swingTicks(m),
    tryMove: (m, dx, dy) => this.tryMove(m, dx, dy),
    ground: (x, y) => this.ground(x, y),
    walkHome: (m, x, y) => { const [i, j] = this.map.tileAt(x, y); return this.sightOf(m.squad).walk(i, j); },
    homeWay: (m) => {
      // downhill on the squad's walking-distance field (the one the recall rule measures), to the next tile nearer
      // (a tile its body can walk to in a straight line: heading for a diagonal one past a cliff's corner, its body
      // cut through the corner tile, farther from home, whose own way home led back; audit 2026-12-23: a Bidoof walked
      // back and forth there for good)
      const f = this.sightOf(m.squad), map = this.map, [i, j] = map.tileAt(m.x, m.y), rc = spriteRadius(m.squad.species) * E.lab2.core;
      let best = f.walk(i, j), bi = -1, bj = -1;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if ((!di && !dj) || !map.canStep(i, j, i + di, j + dj)) continue;
          const c = f.walk(i + di, j + dj);
          if (c < best && lineWalkable(map, m.x, m.y, i + di + 0.5, j + dj + 0.5, rc)) { best = c; bi = i + di; bj = j + dj; }
        }
      if (bi < 0) return null;
      const dx = bi + 0.5 - m.x, dy = bj + 0.5 - m.y, l = len(dx, dy);
      return l > 1e-6 ? [dx / l, dy / l] : null;
    },
  });
  private collideHost = {
    world: this as World,
    motion: this.motion,
    moveBy: (m: Member, dx: number, dy: number) => {
      const r = this.tryMove(m, dx, dy);
      m.z = this.map.heightAt(m.x, m.y);
      if (this.debugOn) { const d = this.debug.get(m.id); if (d) { d.px += r.x; d.py += r.y; } }
    },
    keepHere: (m: Member, dx: number, dy: number) => { if (this.sc2Family) { m.gx += dx; m.gy += dy; } else { m.ox += dx; m.oy += dy; } },
    spotOf: (m: Member): [number, number] => {
      const sl = m.squad.slots[m.slot] ?? { ox: 0, oy: 0 };
      return [m.squad.x + sl.ox + m.ox, m.squad.y + sl.oy + m.oy];
    },
  };
  /** Pathfinding version 3: squads whose fight ended this tick, by their order (type and point), to carry on together. */
  private resume = new Map<string, Squad[]>();
  /** Member paths that may still be worked out this tick. */
  private navBudget = 0;
  private roundBudget = 0;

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
    if (this.debug.size) this.debug.clear();
    this.stepGroups();
    for (const sq of this.squads) this.stepSquad(sq);
    for (const [key, g] of this.resume) {
      const live = g.filter((q) => this.squadById.has(q.id) && q.order && (q.order.type === 'move' || q.order.type === 'attackMove'));
      if (!live.length) continue;
      let x = 0, y = 0;
      for (const q of live) { const o = q.order as { x: number; y: number }; x += o.x; y += o.y; }
      this.pathTo(live, x / live.length, y / live.length, () => {}, key.startsWith('move:'));
    }
    this.resume.clear();
    this.navBudget = DATA.engine.navPathsPerTick;
    this.roundBudget = E.sc2.goRoundPerTick;
    this.motion.clear();
    for (const m of this.members) this.stepMember(m);
    if (this.dev.bodies === 'lab2') this.lab2.collide();
    else if (this.dev.bodies !== 'old') collide(this.collideHost);
    if (this.dev.bodies === 'sc2') this.blockedArrival();
    if (this.dev.bodies === 'lab2') this.lab2.groupStop();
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
      if (sq.group) { sq.group = 0; sq.pace = 0; }
      if (sq.order?.type === 'hold') { sq.path = []; return; }
      // walk toward the target until close, then the members close in on their own
      // (close by walking too: across a cliff it keeps walking round by the stairs)
      const close = this.reach(sq) + 1;
      // StarCraft II model: each member picks and chases its own target, so the squad never walks a path of its own
      // to the enemy squad while fighting (its centre drifting away made fighting members "far", and they left the
      // fight); its centre just follows its members
      if (this.sc2Family || (dist2(sq.x, sq.y, target.x, target.y) <= close * close && this.walkToReach(sq, target) <= 1)) {
        sq.path = [];
        // the squad centre follows its members while they fight, so the formation re-forms where they are
        // (not onto another level or into a wall: then it stays where it is)
        // (Pathfinding version 3: not counting members beyond the safety recall's distance, walking back; one far off
        // moved the centre each time a fight began, out of sight of the enemy, and the squad dropped the fight, took it
        // up again from its members' median, and so on every tick: audit 2026-12-23)
        if (sq.members.length) {
          const v3 = this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3;
          const near = v3 && sq.members.some((m) => m.farTicks === 0) ? sq.members.filter((m) => m.farTicks === 0) : sq.members;
          let ax = 0, ay = 0;
          for (const m of near) { ax += m.x; ay += m.y; }
          ax /= near.length; ay /= near.length;
          const [ni, nj] = this.map.tileAt(ax, ay), [oi, oj] = this.map.tileAt(sq.x, sq.y);
          if (this.map.walkable(ni, nj) && (this.map.conn(ni, nj) & this.map.conn(oi, oj)) !== 0) { sq.x = ax; sq.y = ay; }
        }
        return;
      }
      if (before !== sq.engaged || this.tick >= sq.repathAt) this.repathToTarget(sq, target);
    } else if (before) {
      // the fight is over: attack-move and patrol carry on, others stand where they are
      if ((o?.type === 'attackMove' || o?.type === 'move') && this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3) {
        // (Pathfinding version 3: the squads whose fight ends on this tick, with the same order point, carry on together
        // after every squad's step, one walk for them all: thirty squads ending a fight at once each worked out their
        // own way, a 300 ms tick)
        // (each squad keeps its own point of the order; those of one order carry on round the middle of theirs)
        const key = `${o.type}:${this.lab2.orderOf(sq)}`;
        let g = this.resume.get(key);
        if (!g) this.resume.set(key, (g = []));
        g.push(sq);
      } else if (o?.type === 'attackMove' || o?.type === 'move') this.pathTo([sq], o.x, o.y, () => {}, o.type === 'move');
      else if (o?.type === 'patrol') this.pathTo([sq], o.pts[o.leg].x, o.pts[o.leg].y, () => {});
      else { sq.path = []; if (this.sc2Family) this.goalsHere(sq); }
    }
    // LAB2: the squad's centre follows its members, and its walk ends when they have all stopped
    if (this.dev.bodies === 'lab2') { if (!target) this.lab2.squadStep(sq); }
    else this.walk(sq);
    if (!sq.path.length && sq.group) { sq.group = 0; sq.pace = 0; }
    if (!sq.path.length && !target) {
      if (o?.type === 'move' || o?.type === 'moveOnly' || o?.type === 'attackMove') sq.order = null;
      else if (o?.type === 'patrol') {
        o.leg = (o.leg + 1) % o.pts.length;
        this.pathTo([sq], o.pts[o.leg].x, o.pts[o.leg].y, () => {});
      }
    }
    // (Shift-queue: its order is done, the next one starts, each squad on its own as in StarCraft II)
    if (!sq.order && sq.queue.length) this.nextQueued(sq);
  }

  /** A* cost of a step into a tree tile (they are slow; owner, 2026-12-12). */
  private treeCost() { return 1 / this.dev.treeSpeed; }

  /** Walk speed share where a point is: slower on a tree tile (owner, 2026-12-12). */
  private ground(x: number, y: number) {
    const [i, j] = this.map.tileAt(x, y);
    return this.map.isTree(i, j) ? this.dev.treeSpeed : 1;
  }

  private walk(sq: Squad) {
    // in a walking group ("one ball"): it waits for the group to gather, then walks at the group's pace
    const g = sq.group ? this.groups.find((q) => q.id === sq.group) : undefined;
    if (sq.group && !g) { sq.group = 0; sq.pace = 0; }
    if (g && !g.go) return;
    let step = (g ? sq.pace : sq.speed) * DT * this.ground(sq.x, sq.y);
    let reached = false;
    while (step > 0 && sq.path.length) {
      const p = sq.path[0];
      const dx = p.x - sq.x, dy = p.y - sq.y;
      const d = len(dx, dy);
      if (d <= step) { sq.x = p.x; sq.y = p.y; sq.path.shift(); step -= d; reached = true; }
      else { sq.x += (dx / d) * step; sq.y += (dy / d) * step; step = 0; }
    }
    // StarCraft II keeps only the next two steps of a plan and plans again as it goes (GDC 2011): each time a step is
    // reached, the rest of the way to the goal is planned afresh from here
    if (reached && this.sc2Family && sq.path.length > 1 && !g) {
      const goal = sq.path[sq.path.length - 1];
      const p = this.sc2Path(sq, sq.x, sq.y, goal.x, goal.y);
      if (p) sq.path = p;
    }
  }

  /** StarCraft II model: a path on the navigation mesh for the squad's body (owner, 2026-12-13), or null. */
  private sc2Path(sq: Squad, x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] | null {
    return navPath(navMeshOf(this.map), x0, y0, x1, y1, this.br(sq.species), this.treeCost());
  }

  /** StarCraft II model: a body's radius (its ground circle), which is also the room the navmesh keeps from walls, so
   *  paths never squeeze a body through. */
  private br(species: string): number { return radiusOf(species, this.dev); }

  /** StarCraft II model: the gap between two ground circles (negative when they overlap); what an attack has to cover. */
  private gapSc2(a: Member, b: Member): number {
    return len(b.x - a.x, b.y - a.y) - this.br(a.squad.species) - this.br(b.squad.species);
  }

  private stepMember(m: Member) {
    if (this.dev.bodies === 'lab2') { this.lab2.stepMember(m); return; }
    if (this.dev.bodies === 'sc2') { this.stepMemberSc2(m); return; }
    const sq = m.squad;
    const map = this.map;
    let tx: number, ty: number;
    if (m.cooldown > 0) m.cooldown--;
    const targetSquad = this.squadById.get(sq.engaged);
    // too far from its squad (owner, 2026-12-12): it stops fighting and walks back to its place
    if (m.farTicks > 0) m.targetId = 0;
    const fighting = targetSquad && !sq.path.length && m.farTicks === 0;

    // a pending hit lands on its tick, even if the target has walked away (melee; owner, 2026-12-07)
    if (m.hitTick === this.tick) this.release(m);

    if (fighting) {
      const e = this.memberTarget(m, targetSquad);
      if (e) {
        const reach = this.reach(sq);
        const dx = e.x - m.x, dy = e.y - m.y;
        const d = len(dx, dy);
        if (d <= reach) {
          m.fx = dx; m.fy = dy;
          tx = m.x; ty = m.y;
          if (m.cooldown <= 0 && m.hitTick < this.tick) this.startAttack(m, e);
        } else if (sq.order?.type === 'hold') {
          tx = m.x; ty = m.y;
        } else {
          tx = e.x - (dx / d) * reach * 0.8;
          ty = e.y - (dy / d) * reach * 0.8;
        }
      } else { tx = m.x; ty = m.y; }
    } else {
      const s = sq.slots[m.slot] ?? { ox: 0, oy: 0 };
      tx = sq.x + s.ox + m.ox;
      ty = sq.y + s.oy + m.oy;
      // offset spot inside a wall or on another level (cut cliff corners count as low ground): follow the centre
      const [ti, tj] = map.tileAt(tx, ty);
      const [si, sj] = map.tileAt(sq.x, sq.y);
      if (!map.walkable(ti, tj) || (map.conn(ti, tj) & map.conn(si, sj)) === 0 || !lineWalkable(map, sq.x, sq.y, tx, ty, 0)) { tx = sq.x; ty = sq.y; }
    }
    // a spot inside a tree trunk is moved to the trunk's edge (else the member is pushed out and walks back in)
    { const [ox, oy] = this.offTrunks(tx, ty, 0, 0); tx += ox; ty += oy; }
    const spotX = tx, spotY = ty; // (for the lab overlay)
    // members stand still while their attack animation plays
    const swinging = m.atkStart >= 0 && this.tick < m.atkStart + this.swingTicks(m);
    // collision trials (not Old): stop on the spot and stay stopped until it is restartTiles away (anti-twitch)
    const fresh = this.dev.bodies !== 'old';
    if (fresh) {
      if (fighting || swinging || sq.path.length) m.stopped = false;
      else {
        const off = len(spotX - m.x, spotY - m.y);
        if (m.stopped) { if (off > E.bodies.restartTiles) m.stopped = false; }
        else if (off < E.bodies.stopTiles) m.stopped = true;
      }
    }
    if (swinging || (fresh && m.stopped)) { tx = m.x; ty = m.y; }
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

    // separation from nearby members (Old: round 4's soft push; the other models push in the collision pass)
    const rm = this.dev.bodySize === 'same' ? 0 : bodyRadius(sq.species, this.dev.bodySize);
    const n = map.n;
    const ci = Math.floor(m.x), cj = Math.floor(m.y);
    let px = 0, py = 0;
    if (!fresh) for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const cell = this.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          const sep = rm ? rm + bodyRadius(o.squad.species, this.dev.bodySize) : DATA.engine.separationTiles;
          // fainted members are out of the game at once: nothing collides with them (owner, 2026-12-07)
          if (o === m || !this.memberById.has(o.id)) continue;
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
    if (this.debugOn) {
      const ps = pushLen > 0 && !swinging ? Math.min(pushLen, 1) * 1.6 * DT / pushLen : 0;
      this.debug.set(m.id, { sx: spotX, sy: spotY, px: px * ps, py: py * ps });
    }

    const moved = this.tryMove(m, mx, my);
    if (fresh) this.motion.set(m.id, {
      walking: !swinging && len(moved.x, moved.y) > 1e-4, busy: (!!targetSquad && m.farTicks === 0) || swinging, hold: sq.order?.type === 'hold', mx: moved.x, my: moved.y,
    });
    if (!swinging && !fighting && dist > 0.03 && len(moved.x, moved.y) > 0.0005) { m.fx = dx; m.fy = dy; }
    m.z = map.heightAt(m.x, m.y);
  }

  /**
   * StarCraft II model (owner, 2026-12-13), one member's tick. Blizzard's GDC 2011 talk: planning (the squad's
   * navmesh path; the member's own short path round walls), then steering (following its place in the group,
   * separation and flocking with squad-mates, avoidance, arrival), then collision (the pass in collide.ts).
   * - Fighting: it attacks when its target is within range (measured edge to edge, as in SC2, unless the LAB row says
   *   centre to centre) and then stands firm (attacking units are never pushed by allies); else it closes in.
   * - On the move: it follows its place round the squad's path point; when the path is done, it walks to its own
   *   destination and stops there (and, for SC2's idle allies, stays where pushed or walks back, by the LAB row).
   * - It turns no tighter than SC2's turning arc (speed² / lateral acceleration, scaled to its body).
   */
  private stepMemberSc2(m: Member) {
    const sq = m.squad, d = this.dev, S = E.sc2;
    if (m.cooldown > 0) m.cooldown--;
    const targetSquad = this.squadById.get(sq.engaged);
    if (m.farTicks > 0) m.targetId = 0;
    if (m.hitTick === this.tick) this.release(m);
    const r = this.br(sq.species);
    const hold = sq.order?.type === 'hold';
    const swinging = m.atkStart >= 0 && this.tick < m.atkStart + this.swingTicks(m);
    let tx = m.x, ty = m.y, attacking = false, chase: Member | null = null, transit = false, targetId = 0;
    if (targetSquad && m.farTicks === 0) {
      const e = this.memberTarget(m, targetSquad);
      if (e) {
        targetId = e.id;
        const ranged = DATA.species[sq.species]?.attack === 'ranged';
        const re = this.br(e.squad.species), rm = r;
        const edge = d.sc2Range === 'edge';
        // edge to edge (between the ground circles); the centre option is round 4's
        // plain distance
        const dx = e.x - m.x, dy = e.y - m.y, dd = len(dx, dy) || 1e-6;
        const range = edge ? (ranged ? C.rangeRangedTiles : d.sc2Melee) : this.reach(sq);
        const gap = edge ? dd - rm - re : dd;
        if (gap <= range) {
          attacking = true;
          m.fx = dx; m.fy = dy;
          if (m.cooldown <= 0 && m.hitTick < this.tick) this.startAttack(m, e);
        } else if (!hold) {
          // close in to just inside range (the plan allows for attack range; GDC)
          const want = edge ? rm + re + range * 0.5 : range * 0.8;
          tx = e.x - (dx / dd) * want; ty = e.y - (dy / dd) * want;
          chase = e;
          // going round: its short path round the fighters first
          while (m.rpath.length && dist2(m.x, m.y, m.rpath[0].x, m.rpath[0].y) < 0.09) m.rpath.shift();
          if (m.rpath.length) { tx = m.rpath[0].x; ty = m.rpath[0].y; }
        }
      }
    } else if (sq.path.length) {
      transit = true;
      // group walk "squads closer" (LAB row): its place in the squad drawn in toward the centre while walking, opening
      // out over the last stretch
      let k = 1;
      if (d.sc2GroupWalk === 'closer') {
        let left = len(sq.path[0].x - sq.x, sq.path[0].y - sq.y);
        for (let q = 1; q < sq.path.length && left < S.walkOpenTiles; q++) left += len(sq.path[q].x - sq.path[q - 1].x, sq.path[q].y - sq.path[q - 1].y);
        k = S.walkSquash + (1 - S.walkSquash) * Math.max(0, 1 - left / S.walkOpenTiles);
      }
      tx = sq.x + (m.gx - sq.gx) * k; ty = sq.y + (m.gy - sq.gy) * k;
    } else if (m.goal) { tx = m.gx; ty = m.gy; }
    const spotX = tx, spotY = ty;

    // arrival: it stops on its own destination and stays stopped (idle) until told otherwise
    const idle = !attacking && !chase && !transit;
    if (!idle || swinging) m.stopped = false;
    else {
      const off = len(m.gx - m.x, m.gy - m.y);
      if (m.stopped) { if (d.sc2Idle === 'return' && off > S.returnTiles) m.stopped = false; }
      else if (off <= S.arriveTiles) m.stopped = true;
    }
    const stand = swinging || attacking || (hold && !chase) || m.stopped || (idle && !m.goal);

    let mx = 0, my = 0, avx = 0, avy = 0;
    if (!stand) {
      [tx, ty] = this.navigate(m, tx, ty);
      const wx = tx - m.x, wy = ty - m.y, dist = len(wx, wy);
      if (dist > 1e-4) {
        let hx = wx / dist, hy = wy / dist;
        const speed = sq.speed * this.ground(m.x, m.y) * (transit || chase ? E.catchUpFactor : 1);
        // flocking: heading with squad-mates while the squad walks (LAB row)
        let ax = 0, ay = 0, na = 0;
        if (transit) for (const o of sq.members) if (o !== m && (o.vx || o.vy)) { const lv = len(o.vx, o.vy); ax += o.vx / lv; ay += o.vy / lv; na++; }
        const flockW = S.flocking[d.sc2Flock];
        if (na) { hx += (ax / na) * flockW; hy += (ay / na) * flockW; const lh = len(hx, hy) || 1; hx /= lh; hy /= lh; }
        // avoidance (GDC rules; jdxdev): only units holding ground — attacking or on Hold, either side — are steered
        // round, never its own target; moving units and idle allies are left to personal space and collision
        // (positions are from this member)
        const look = Math.min(speed * d.sc2Look, dist);
        const obs: Obstacle[] = [];
        const reachC = Math.ceil(look + r + MAX_BODY * (1 + d.sc2Clear));
        const ci = Math.floor(m.x), cj = Math.floor(m.y), n = this.map.n;
        for (let j = cj - reachC; j <= cj + reachC; j++)
          for (let i = ci - reachC; i <= ci + reachC; i++) {
            const cell = this.grid.get(j * n + i);
            if (!cell) continue;
            for (const o of cell) {
              if (o === m || o.id === targetId || !this.memberById.has(o.id)) continue;
              if (!o.atk && o.squad.order?.type !== 'hold') continue;
              obs.push({ x: o.x - m.x, y: o.y - m.y, r: this.br(o.squad.species), vx: o.vx, vy: o.vy, avx: o.avx, avy: o.avy });
            }
          }
        if (obs.length) {
          const mesh = navMeshOf(this.map), wr = r + 0.3;
          let bhx = hx, bhy = hy;
          const bl = len(bhx, bhy) || 1;
          bhx /= bl; bhy /= bl;
          const wall = (qx: number, qy: number) => {
            const wl = len(qx, qy) || 1;
            return locate(mesh, m.x + (qx / wl) * wr, m.y + (qy / wl) * wr) >= 0;
          };
          const a = avoid(0, 0, bhx, bhy, r, look, d.sc2Clear, obs, wall, m.avx, m.avy);
          const nhx = a.hx, nhy = a.hy, nl = len(nhx, nhy);
          hx = nl > 1e-9 ? nhx / nl : 0; hy = nl > 1e-9 ? nhy / nl : 0;
          avx = a.avx; avy = a.avy;
          // boxed in: wait for a gap rather than shove into the bodies (and remember the side it was going round)
          if (a.wait) { hx = 0; hy = 0; avx = m.avx; avy = m.avy; }
        }
        // turning: no tighter than SC2's arc (turn radius = turnRadiusPerBody × its radius)
        const pv = len(m.vx, m.vy);
        if (pv > 0.05 && (hx || hy)) {
          const most = (speed / (S.turnRadiusPerBody * r)) * DT;
          [hx, hy] = turnToward(m.vx / pv, m.vy / pv, hx, hy, most);
        }
        // personal space (jdxdev: "the seek force is reduced depending on how much it points towards a close neighbour
        // & what the properties of that neighbour are"): the part of the step that would carry its hit box into a
        // neighbour's space is taken away, leaving the sideways part, so it slides round instead of pushing
        const step = Math.min(dist, speed * DT);
        [mx, my] = this.keepSpace(m, r, hx * step, hy * step, targetId, wx / dist, wy / dist);
        // what is left of a blocked step is only a quiver: it stands and waits instead
        if (len(mx, my) < 0.15 * speed * DT) { mx = 0; my = 0; }
      }
    }
    if (this.debugOn) this.debug.set(m.id, { sx: spotX, sy: spotY, px: 0, py: 0 });
    const moved = this.tryMove(m, mx, my);
    const ml = len(moved.x, moved.y);
    m.vx = moved.x / DT; m.vy = moved.y / DT;
    m.avx = avx; m.avy = avy;
    m.atk = attacking || swinging;
    // wanting to walk but standing blocked: how long (going round; and whether allies still expect it to set off)
    m.waitT = !stand && !attacking && !swinging && len(mx, my) === 0 ? m.waitT + 1 : 0;
    if (!attacking && !swinging && ml > 0.0005) { m.fx = moved.x; m.fy = moved.y; }
    m.z = this.map.heightAt(m.x, m.y);
    // "walking" means it wants to move (a unit waiting for a gap still has its order: it isn't an idle ally to push aside)
    this.motion.set(m.id, { walking: !stand, busy: attacking || swinging, hold, fight: attacking || swinging || !!chase, mx: moved.x, my: moved.y });
  }

  /** StarCraft II model, personal space (jdxdev's seek reduction): from the step (vx, vy) (tiles this tick), takes away
   *  the part that would close in on a neighbour faster than it is moving away, once the step would end inside its
   *  space — so a follower matches the speed of the one ahead instead of running into it, and stops for an enemy or a
   *  unit that attacks or holds. An idle ally doesn't stop it: it gets pushed out of the way (GDC). Space round an ally is the hit boxes × the LAB row's personal space; round an enemy,
   *  the hit boxes themselves (so melee can touch its target). A walking ally gives way by the LAB row's share. */
  private keepSpace(m: Member, r: number, wvx: number, wvy: number, targetId: number, dx: number, dy: number): [number, number] {
    const d = this.dev, n = this.map.n, ci = Math.floor(m.x), cj = Math.floor(m.y);
    let vx = wvx, vy = wvy;
    const step = len(vx, vy);
    const cells = Math.ceil((r + MAX_BODY) * Math.max(1, d.sc2WalkSpace) + step + 0.3);
    // the neighbours whose space it holds back for, with the room round each and the way to it (jdxdev: seek is reduced
    // toward enemies and friends holding ground): enemies; allies holding ground (attacking, on Hold, or fighting but
    // blocked: going for a target and standing still); and walking allies, as far as it would close in on them (a
    // follower matches the speed of the one ahead). An ally standing still with no fight (waiting at the start of a
    // move, or arrived) is never stopped for, so a crowd can't wait on itself: it only drifts gently out of their
    // personal space, and the collision pushes the idle ones aside (GDC)
    const near: { nx: number; ny: number; dd: number; room: number; ovx: number; ovy: number }[] = [];
    let sx = 0, sy = 0;
    for (let j = cj - cells; j <= cj + cells; j++)
      for (let i = ci - cells; i <= ci + cells; i++) {
        const cell = this.grid.get(j * n + i);
        if (!cell) continue;
        for (const o of cell) {
          if (o === m || !this.memberById.has(o.id)) continue;
          const enemy = o.squad.team !== m.squad.team;
          const ro = this.br(o.squad.species);
          const still = len(o.vx, o.vy) < 0.05;
          // (one going round doesn't stop for an ally that is only standing blocked: it pushes it aside)
          // (and one wanting to walk but blocked for more than a tick: it isn't idle, it can't be pushed out of the way, so
          // walking into it only packs a jam tighter; owner 2026-12-14, big fights)
          // (one going round with the LAB row on "push through" doesn't stop for an ally only standing blocked: it pushes it)
          const holding = !enemy && (o.atk || o.squad.order?.type === 'hold' || (!!o.targetId && still) || (still && o.waitT > 1))
            && !(m.round && d.sc2RoundPast === 'push' && this.stuckAlly(o));
          // walking: moving, or on its way and just held up for a moment (not arrived): followed, not walked into
          // (not one that has already stood blocked a while: in a jam it isn't about to move, and walking into it packs the
          // crowd tighter and tighter)
          const onWay = still && !o.stopped && o.goal && o.waitT <= 1 && (o.squad.path.length > 0 || len(o.gx - o.x, o.gy - o.y) > E.sc2.arriveTiles * 4);
          const walking = !enemy && !holding && (!still || onWay);
          const room = (r + ro) * (enemy || o.id === targetId ? 1 : d.sc2WalkSpace);
          const ex = o.x - m.x, ey = o.y - m.y, dd = len(ex, ey);
          if (dd > room + step + 0.3 || dd < 1e-6) continue;
          // separation (boids): a gentle drift away from an ally inside its personal space
          if (!enemy && !holding && dd < room) { const k = ((room - dd) / dd) * E.sc2.separationRate; sx -= ex * k; sy -= ey * k; }
          if (!enemy && !holding && !walking) continue;
          // its own move this tick toward us is counted too (members later in the tick haven't moved yet); one standing on
          // its way is expected to set off toward its destination at its walking speed, so a whole crowd starts together
          // instead of each layer waiting a tick for the one in front
          let obx = o.vx * DT, oby = o.vy * DT;
          if (onWay && !enemy && !holding) {
            const tx = o.squad.path.length ? o.squad.x + (o.gx - o.squad.gx) - o.x : o.gx - o.x, ty = o.squad.path.length ? o.squad.y + (o.gy - o.squad.gy) - o.y : o.gy - o.y;
            const tl = len(tx, ty);
            if (tl > 1e-6) { obx = (tx / tl) * o.squad.speed * DT; oby = (ty / tl) * o.squad.speed * DT; }
          }
          near.push({ nx: ex / dd, ny: ey / dd, dd, room, ovx: o.id < m.id ? 0 : obx * E.sc2.trustAhead, ovy: o.id < m.id ? 0 : oby * E.sc2.trustAhead });
        }
      }
    // the drift is at most half a step
    const sl = len(sx, sy), most = 0.5 * Math.max(step, len(vx, vy));
    if (sl > most && sl > 1e-9) { sx *= most / sl; sy *= most / sl; }
    vx += sx; vy += sy;
    // a few rounds, so what is left after holding back for one (the sideways part) doesn't carry it into another
    for (let round = 0; round < 3; round++) {
      let cutAny = false;
      for (const q of near) {
        const closing = (vx - q.ovx) * q.nx + (vy - q.ovy) * q.ny;
        if (closing <= 1e-9) continue;
        if (q.dd - closing >= q.room) continue; // the step still ends outside its space
        // close in only as far as its space allows (never past it)
        const cut = Math.max(0, closing - Math.max(0, q.dd - q.room));
        if (cut <= 1e-9) continue;
        vx -= cut * q.nx; vy -= cut * q.ny;
        cutAny = true;
      }
      if (!cutAny) break;
    }
    // never a step back from where it is going (dx, dy): taking away the parts toward one neighbour after another, or
    // drifting out of a walker's space, can leave a step that points backward; it slides sideways or waits instead
    // (owner, 2026-12-14: units in big fights walked the other way)
    const back = vx * dx + vy * dy;
    if (back < 0) { vx -= back * dx; vy -= back * dy; }
    return [vx, vy];
  }

  /**
   * StarCraft II model, a member's target (Liquipedia, Automatic Targeting): one it is attacking in range is kept
   * ("until it ceases being a valid target, leaves the weapon range…"). Otherwise, at each scan, the closest enemy,
   * fighters first; for melee, an enemy already ringed by as many attackers as fit round it counts as farther (by
   * fullPenalty: my rule, owner 2026-12-14: targets spread and the swarm wraps round instead of all going for one).
   * Hold only takes enemies already in range.
   */
  /** Pathfinding version 3: is (x, y) past the safety recall's line for this squad (by walking distance from its
   *  centre, less leashMargin)? */
  pastRecall(sq: Squad, x: number, y: number): boolean {
    const [i, j] = this.map.tileAt(x, y);
    return this.sightOf(sq).walk(i, j) > E.recallFarTiles - E.lab3.leashMargin;
  }

  private memberTargetSc2(m: Member, pool: Squad[] | null, cur: Member | undefined, hold: boolean): Member | undefined {
    const valid = (e: Member | undefined) => !!e && this.memberById.has(e.id) && (!pool || pool.includes(e.squad));
    if (valid(cur) && m.atk && this.inRangeSc2(m, cur!)) return cur;
    // Pathfinding version 3 (owner, 2026-12-22: "they ignored an enemy next to them and went after a farther one"):
    // an enemy it may attack already in its reach comes first, at once (StarCraft II: a target in range takes over),
    // not only at the next target check, and not after one it was going round to
    if (this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3 && !(valid(cur) && this.inRangeSc2(m, cur!))) {
      const n = this.map.n, ci = Math.floor(m.x), cj = Math.floor(m.y);
      let near: Member | undefined, nd = Infinity;
      for (let j = cj - 2; j <= cj + 2; j++)
        for (let i = ci - 2; i <= ci + 2; i++)
          for (const e of this.grid.get(j * n + i) ?? []) {
            if (e.squad.team === m.squad.team || !valid(e) || (!pool && !canAttack(e.squad.species)) || !this.inRangeSc2(m, e)) continue;
            const d = dist2(m.x, m.y, e.x, e.y);
            if (d < nd) { nd = d; near = e; }
          }
      if (near) {
        m.round = 0; m.rpath = [];
        if (this.ringTick === this.tick && m.targetId !== near.id) {
          if (m.targetId && this.ring.has(m.targetId)) this.ring.set(m.targetId, this.ring.get(m.targetId)! - 1);
          this.ring.set(near.id, (this.ring.get(near.id) ?? 0) + 1);
        }
        m.targetId = near.id;
        return near;
      }
    }
    if (valid(cur) && (this.tick + m.id) % DATA.engine.retargetTicks !== 0) return cur;
    const r = this.br(m.squad.species), melee = DATA.species[m.squad.species]?.attack !== 'ranged';
    const stuck = melee && !hold && this.dev.sc2GoRound > 0 && m.waitT >= E.sc2.blockedWaitSec * TICK_RATE;
    // an enemy it chose to go round to is kept while it is on its way (not blocked again), so it doesn't swing back
    // to the closer one it can't reach
    if (valid(cur) && m.round === cur!.id && !stuck) return cur;
    if (!valid(cur) || m.round !== cur!.id) { m.round = 0; m.rpath = []; }
    // how many are going for each enemy (attacking it or on their way), counted once a tick and kept up to date as
    // units choose
    if (this.ringTick !== this.tick) {
      this.ringTick = this.tick;
      this.ring.clear();
      for (const f of this.members) if (f.targetId && this.memberById.has(f.targetId)) this.ring.set(f.targetId, (this.ring.get(f.targetId) ?? 0) + 1);
    }
    /** An enemy with as many going for it as fit round it (its edge, one body of ours out, over our width) has no room
     *  for another melee unit that isn't touching it yet. */
    const full = (e: Member) => {
      const re = this.br(e.squad.species), fit = Math.floor((PI * (re + r)) / r);
      return (this.ring.get(e.id) ?? 0) - (m.targetId === e.id ? 1 : 0) >= fit;
    };
    let best: Member | undefined, bk = Infinity, bestFighter = false;
    const v3 = this.dev.bodies === 'lab2' && this.dev.lab2Version >= 3;
    const consider = (e: Member, fighter: boolean) => {
      if (hold && !this.inRangeSc2(m, e)) return;
      // an enemy already within its reach comes first (Liquipedia: a target with higher priority that comes into range
      // takes over); the rest by distance, the closest first, those with no room left round them counted farther
      const gap = this.gapSc2(m, e);
      let k = this.inRangeSc2(m, e) ? gap - 1000 : gap + (melee && full(e) ? E.sc2.fullPenalty : 0);
      // (Pathfinding version 3, owner 2026-12-23: an enemy past the safety recall's line, by walk from its squad,
      // counts as far farther, so it takes one inside the line; chasing one past it, it was turned back at the line and
      // came again, over and over. With none inside, the leash stops it at the line)
      if (v3 && !this.inRangeSc2(m, e) && this.pastRecall(m.squad, e.x, e.y)) k += E.lab3.pastRecallPenalty;
      if ((fighter && !bestFighter) || (fighter === bestFighter && k < bk)) { best = e; bk = k; bestFighter = fighter; }
    };
    if (pool) for (const t of pool) for (const e of t.members) consider(e, true);
    else for (const c of this.candidates(m.squad, hold)) {
      if (bestFighter && !c.fighter) continue;
      for (const e of c.t.members) consider(e, c.fighter);
    }
    // standing blocked behind allies (owner, 2026-12-14): go round to the closest enemy it can reach, one with room left
    // round it and nothing in the way, no more than the LAB row's tiles farther than the one it is stuck behind
    if (stuck && best && (this.tick + m.id) % TICK_RATE === 0 && this.roundBudget > 0) {
      this.roundBudget--;
      const limit = this.gapSc2(m, best) + this.dev.sc2GoRound;
      const open: Member[] = [];
      const add = (e: Member) => { if (this.gapSc2(m, e) <= limit && !full(e)) open.push(e); };
      if (pool) for (const t of pool) for (const e of t.members) add(e);
      else for (const c of this.candidates(m.squad, hold)) if (c.fighter === bestFighter) for (const e of c.t.members) add(e);
      const found = open.length ? this.roundPath(m, open, limit) : null;
      if (found) { best = found.e; m.round = found.e.id; m.rpath = found.path; m.waitT = 0; }
    }
    // the counts follow each choice at once, so units choosing in the same tick don't all take the same free enemy
    if (m.targetId !== (best?.id ?? 0)) {
      if (m.targetId && this.ring.has(m.targetId)) this.ring.set(m.targetId, this.ring.get(m.targetId)! - 1);
      if (best) this.ring.set(best.id, (this.ring.get(best.id) ?? 0) + 1);
    }
    m.targetId = best ? best.id : 0;
    return best;
  }
  private ringTick = -1;
  private ring = new Map<number, number>();

  /** An ally wanting to walk but standing blocked a while (not attacking, not on Hold). */
  private stuckAlly(o: Member): boolean {
    return !o.atk && o.waitT >= E.sc2.blockedWaitSec * TICK_RATE && o.squad.order?.type !== 'hold';
  }

  /**
   * StarCraft II model, going round (owner, 2026-12-14): the shortest walk from m, round the bodies holding ground,
   * to a place beside one of `open` (enemies with room left round them), no longer than `limit` tiles; null if none.
   * A search on a half-tile grid round m: walls are enemies, allies standing (attacking, on Hold, or blocked too) and
   * the map's unwalkable tiles; allies walking are no wall (they move on). So a waiting crowd peels off from its edge,
   * unless the LAB row says to push through the allies standing blocked.
   */
  private roundPath(m: Member, open: Member[], limit: number): { e: Member; path: { x: number; y: number }[] } | null {
    const h = 0.5, r = this.br(m.squad.species), W = Math.min(limit + 1, E.sc2.goRoundWindow), N = Math.ceil((2 * W) / h) + 1;
    const x0 = m.x - W, y0 = m.y - W, map = this.map, n = map.n, push = this.dev.sc2RoundPast === 'push';
    const wall = new Uint8Array(N * N), goal = new Int32Array(N * N).fill(-1);
    const cellOf = (x: number, y: number) => { const i = Math.round((x - x0) / h), j = Math.round((y - y0) / h); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
    // walls: the map, then every body holding ground (its radius plus ours, a little overlap allowed)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) { const [ti, tj] = map.tileAt(x0 + i * h, y0 + j * h); if (!map.walkable(ti, tj)) wall[j * N + i] = 1; }
    const stamp = (o: Member, rad: number, fn: (c: number) => void) => {
      const i0 = Math.max(0, Math.ceil((o.x - rad - x0) / h)), i1 = Math.min(N - 1, Math.floor((o.x + rad - x0) / h));
      const j0 = Math.max(0, Math.ceil((o.y - rad - y0) / h)), j1 = Math.min(N - 1, Math.floor((o.y + rad - y0) / h));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = x0 + i * h - o.x, dy = y0 + j * h - o.y; if (dx * dx + dy * dy <= rad * rad) fn(j * N + i); }
    };
    const ci0 = Math.floor(x0), cj0 = Math.floor(y0), cells = Math.ceil(2 * W) + 1;
    for (let cj = cj0; cj <= cj0 + cells; cj++)
      for (let ci = ci0; ci <= ci0 + cells; ci++) {
        const cell = this.grid.get(cj * n + ci);
        if (!cell) continue;
        for (const o of cell) {
          if (o === m || !this.memberById.has(o.id)) continue;
          const enemy = o.squad.team !== m.squad.team;
          if (!enemy && !o.atk && o.squad.order?.type !== 'hold' && (len(o.vx, o.vy) >= 0.05 || (push && this.stuckAlly(o)))) continue;
          stamp(o, r + this.br(o.squad.species) - E.sc2.goRoundSlack, (c) => { wall[c] = 1; });
        }
      }
    // goals: free places touching an open enemy (within melee reach of its edge)
    open.forEach((e, k) => {
      const re = this.br(e.squad.species), reach = r + re + this.dev.sc2Melee;
      stamp(e, reach + h * 0.75, (c) => { if (!wall[c] && goal[c] < 0) goal[c] = k; });
    });
    // breadth-first over the grid (8 neighbours, fixed order), from m's own cell (free whatever touches it)
    const start = cellOf(m.x, m.y);
    if (start < 0) return null;
    const dist = new Float32Array(N * N).fill(-1), from = new Int32Array(N * N).fill(-1);
    const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DC = [h, h, h, h, h * SQRT2, h * SQRT2, h * SQRT2, h * SQRT2];
    // a few buckets of equal cost keep it in order of distance without a heap: cells are settled in rounds of h / 2
    const buckets: number[][] = [[start]];
    dist[start] = 0;
    let hit = -1;
    for (let b = 0; b < buckets.length && hit < 0; b++) {
      const q = buckets[b];
      if (!q) continue;
      for (let k = 0; k < q.length && hit < 0; k++) {
        const c = q[k], dc = dist[c];
        if (Math.floor(dc / (h / 2)) !== b) continue; // settled from a better bucket already
        if (goal[c] >= 0 && c !== start) { hit = c; break; }
        const ci = c % N, cj = (c - ci) / N;
        for (let d = 0; d < 8; d++) {
          const ni = ci + DI[d], nj = cj + DJ[d];
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const nc = nj * N + ni;
          if (wall[nc]) continue;
          // no cutting a corner between two walls
          if (d >= 4 && (wall[cj * N + ni] || wall[nj * N + ci])) continue;
          const nd = dc + DC[d];
          if (nd > limit || (dist[nc] >= 0 && dist[nc] <= nd)) continue;
          dist[nc] = nd; from[nc] = c;
          const nb = Math.floor(nd / (h / 2));
          (buckets[nb] ??= []).push(nc);
        }
      }
    }
    if (hit < 0) return null;
    // the path back, kept only where it turns
    const cellsOnPath: number[] = [];
    for (let c = hit; c >= 0 && c !== start; c = from[c]) cellsOnPath.push(c);
    cellsOnPath.reverse();
    const path: { x: number; y: number }[] = [];
    for (let k = 0; k < cellsOnPath.length; k++) {
      const c = cellsOnPath[k], last = k === cellsOnPath.length - 1;
      if (!last) {
        const a = k ? cellsOnPath[k - 1] : start, b = cellsOnPath[k + 1];
        if (c - a === b - c) continue;
      }
      path.push({ x: x0 + (c % N) * h, y: y0 + Math.floor(c / N) * h });
    }
    return { e: open[goal[hit]], path };
  }

  /** StarCraft II model: is an enemy member within attack range (edge to edge by default)? */
  private inRangeSc2(m: Member, e: Member): boolean {
    const d = this.dev;
    if (d.sc2Range !== 'edge') return len(e.x - m.x, e.y - m.y) <= this.reach(m.squad);
    const range = DATA.species[m.squad.species]?.attack === 'ranged' ? C.rangeRangedTiles : d.sc2Melee;
    return this.gapSc2(m, e) <= range + 0.05;
  }

  /** StarCraft II model, after the collision pass: a walker that touches an ally already stopped near its own
   *  destination (within the LAB row's body widths) stops too, so a crowd doesn't shove for the last spots. */
  private blockedArrival() {
    const reachB = this.dev.sc2Blocked;
    if (!reachB) return;
    const n = this.map.n;
    for (const m of this.members) {
      if (m.stopped || !m.goal || m.atk || m.squad.path.length || m.squad.engaged) continue;
      const r = this.br(m.squad.species);
      if (len(m.gx - m.x, m.gy - m.y) > reachB * 2 * r) continue;
      const ci = Math.floor(m.x), cj = Math.floor(m.y), cells = Math.ceil(r + MAX_BODY + 0.02);
      let hit = false;
      for (let j = cj - cells; j <= cj + cells && !hit; j++)
        for (let i = ci - cells; i <= ci + cells && !hit; i++) {
          const cell = this.grid.get(j * n + i);
          if (!cell) continue;
          for (const o of cell) {
            if (o === m || !o.stopped || o.squad.team !== m.squad.team || !this.memberById.has(o.id)) continue;
            if (this.gapSc2(m, o) <= 0.02) { hit = true; break; }
          }
        }
      if (hit) { m.stopped = true; m.gx = m.x; m.gy = m.y; }
    }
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
        // StarCraft II model: its own path on the navigation mesh, to the spot itself when the spot is reachable
        const [spi, spj] = map.tileAt(tx, ty), onSpot = spi === gi && spj === gj;
        const p = this.sc2Family
          ? navPath(navMeshOf(map), m.x, m.y, onSpot ? tx : gi + 0.5, onSpot ? ty : gj + 0.5, this.br(m.squad.species), this.treeCost())
          : findPath(map, si, sj, gi, gj, this.treeCost());
        m.nav = p && p.length ? p : [];
        // start from where it stands: skip to the farthest waypoint it can walk to straight away
        for (let k = m.nav.length - 1; k > 0; k--) if (lineWalkable(map, m.x, m.y, m.nav[k].x, m.nav[k].y, 0)) { m.nav.splice(0, k); break; }
        const [ei, ej] = map.tileAt(tx, ty);
        if (m.nav.length && ei === gi && ej === gj) m.nav[m.nav.length - 1] = { x: tx, y: ty };
      }
    }
    // a waypoint on a tree tile is its trunk: passed at the trunk's edge
    while (m.nav.length && dist2(m.x, m.y, m.nav[0].x, m.nav[0].y) < this.reachedSq(m.nav[0].x, m.nav[0].y)) m.nav.shift();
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

  /** The enemy squads an order holds a member to, or null when it may take any enemy it sees: an Attack order's one
   *  squad (owner, 2026-12-22: like StarCraft, nothing else until it is gone), and a box attack's squads, every one
   *  still standing (owner, 2026-12-22: each Pokémon takes the nearest of all the boxed enemies, not only those of the
   *  one boxed squad its own squad walks to, so it never walks past a boxed enemy beside it). */
  targetPool(sq: Squad, targetSquad: Squad): Squad[] | null {
    const o = sq.order;
    if (o?.type === 'attack') return [targetSquad];
    if (o?.type !== 'attackList') return null;
    const pool: Squad[] = [];
    for (const id of o.targets) { const t = this.squadById.get(id); if (t && t.members.length) pool.push(t); }
    if (!pool.includes(targetSquad)) pool.push(targetSquad);
    return pool;
  }

  /** The enemy member this member goes for (owner, 2026-12-08): the closest one it can see, fighters before
   *  workers, looked at again every few ticks so a closer enemy takes over. An Attack order (or a box attack)
   *  keeps it to that squad's members. Ties: the lowest id (members are in id order). */
  private memberTarget(m: Member, targetSquad: Squad): Member | undefined {
    const sq = m.squad, o = sq.order;
    const cur = this.memberById.get(m.targetId);
    const pool = this.targetPool(sq, targetSquad), fixed = !!pool;
    if (this.sc2Family) return this.memberTargetSc2(m, pool, cur, o?.type === 'hold');
    const recheck = (this.tick + m.id) % DATA.engine.retargetTicks === 0;
    if (cur && !recheck && (!pool || pool.includes(cur.squad))) return cur;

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
    if (pool) for (const t of pool) for (const c of t.members) consider(c, true, 0);
    else {
      for (const c of this.candidates(sq, hold)) {
        if (bestFighter && !c.fighter) continue;
        for (const e of c.t.members) consider(e, c.fighter, c.walk);
      }
    }
    // keep the current target unless the new one is really closer (no flicker between two at the same distance)
    if (cur && best && best !== cur && this.memberById.has(cur.id) && (!pool || pool.includes(cur.squad))) {
      const dc = key(cur, fixed || hold ? 0 : this.walkToReach(sq, cur.squad));
      const curFighter = canAttack(cur.squad.species);
      if (curFighter === bestFighter && dc <= bd + 0.0625) best = cur;
    }
    m.targetId = best ? best.id : 0;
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

  /** How near a path point counts as passed (squared): 0.2 tiles; on a tree tile, the trunk's edge and a bit more. */
  private reachedSq(x: number, y: number) {
    const [i, j] = this.map.tileAt(x, y);
    const r = this.map.isTree(i, j) ? Math.max(0.2, this.dev.trunkSize + 0.15) : 0.2;
    return r * r;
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
        let ux: number, uy: number;
        if (d > 1e-6) { ux = ex / d; uy = ey / d; } else { const l = len(dx, dy); if (l > 1e-9) { ux = -dx / l; uy = -dy / l; } else { ux = 0; uy = 1; } }
        const nx = i + 0.5 + ux * r, ny = j + 0.5 + uy * r;
        dx += nx - x; dy += ny - y; x = nx; y = ny;
      }
    return [dx, dy];
  }

  /** Move with sliding along walls and cliffs, and round tree trunks. Returns the movement actually made. */
  private tryMove(m: Member, dx: number, dy: number): { x: number; y: number } {
    const map = this.map;
    const ok = (x: number, y: number) => {
      // tiles as the rules see them (a raised tile's cut-off corner is low ground)
      const [ai, aj] = map.tileAt(m.x, m.y);
      const [bi, bj] = map.tileAt(x, y);
      if (ai === bi && aj === bj) return true;
      if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
      return map.canStep(ai, aj, bi, bj);
    };
    [dx, dy] = this.offTrunks(m.x + dx, m.y + dy, dx, dy);
    if (ok(m.x + dx, m.y + dy)) { m.x += dx; m.y += dy; return { x: dx, y: dy }; }
    if (ok(m.x + dx, m.y)) { m.x += dx; return { x: dx, y: 0 }; }
    if (ok(m.x, m.y + dy)) { m.y += dy; return { x: 0, y: dy }; }
    return { x: 0, y: 0 };
  }
}

/**
 * Kinetik 2026's fluid-based allocation (Pathfinding version 3): who goes to which point so their paths don't cross.
 * Members and points are turned into the move's frame (forward along (fx, fy)), sorted front-to-back and cut into rows
 * as wide as the block (about √n), each row sorted left-to-right; the n-th member takes the n-th point. Ties by id and
 * position, so it is the same in every browser.
 */
export function fluidSort<M extends { id: number; x: number; y: number }>(ms: readonly M[], pts: readonly [number, number][], fx: number, fy: number): [M, [number, number]][] {
  const n = Math.min(ms.length, pts.length);
  if (!n) return [];
  let l = len(fx, fy);
  if (l < 1e-9) { fx = 0; fy = 1; l = 1; }
  fx /= l; fy /= l;
  const fwd = (x: number, y: number) => x * fx + y * fy, side = (x: number, y: number) => x * -fy + y * fx;
  const cols = Math.max(1, Math.round(Math.sqrt(n)));
  const rowsOf = <T>(xs: T[], at: (t: T) => [number, number], tie: (t: T) => number) => {
    const s = [...xs].sort((a, b) => { const [ax, ay] = at(a), [bx, by] = at(b); return fwd(bx, by) - fwd(ax, ay) || tie(a) - tie(b); });
    const out: T[] = [];
    for (let k = 0; k < s.length; k += cols) {
      const row = s.slice(k, k + cols);
      row.sort((a, b) => { const [ax, ay] = at(a), [bx, by] = at(b); return side(ax, ay) - side(bx, by) || tie(a) - tie(b); });
      out.push(...row);
    }
    return out;
  };
  const sm = rowsOf([...ms].slice(0, n), (m) => [m.x, m.y], (m) => m.id);
  const sp = rowsOf(pts.map((p, k) => [p[0], p[1], k] as [number, number, number]).slice(0, n), (p) => [p[0], p[1]], (p) => p[2]);
  // the rows only match when the group and its points have the same shape; any two whose lines still cross swap
  // points (each swap makes the walks shorter in total, so it ends), in a fixed order
  const turn = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const crosses = (i: number, j: number) => {
    const a = sm[i], b = sm[j], p = sp[i], q = sp[j];
    return turn(a.x, a.y, p[0], p[1], b.x, b.y) * turn(a.x, a.y, p[0], p[1], q[0], q[1]) < 0 && turn(b.x, b.y, q[0], q[1], a.x, a.y) * turn(b.x, b.y, q[0], q[1], p[0], p[1]) < 0;
  };
  for (let pass = 0, swapped = true; swapped && pass < 4 * n; pass++) {
    swapped = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        if (crosses(i, j)) { const t = sp[i]; sp[i] = sp[j]; sp[j] = t; swapped = true; }
  }
  return sm.map((m, k) => [m, [sp[k][0], sp[k][1]]]);
}
