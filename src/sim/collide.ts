// Unit collision and spacing (movement programme step 2, owner 2026-12-13). Every option is a Dev Mode trial in the
// LAB tab; "old" keeps round 4's soft push inside World.stepMember, and the others run here, after every Pokémon has
// made its own move this tick:
//   1. every pair of bodies that overlap is found from a fresh grid (positions only are read), and the overlap is
//      shared between the two by the rules of the chosen options;
//   2. the pushes are then applied, so the order members are processed in doesn't matter (0 A.D.'s pushing);
//   3. solid bodies (Core + space, Solid, StarCraft II) are then corrected so they don't overlap (engine.bodies.solidPasses).
// Moves go through the world's tryMove, so walls and cliffs stop a push.
import { DATA } from '../data';
import bodies from '../data/bodies.json';
import { SQRT2 } from './fmath';
import type { Member, World } from './world';

const E = DATA.engine;
const B = E.bodies;
type BodyInfo = { shadow: number; widthPx: number; box: { left: number; right: number; top: number; bottom: number } };
const BODY = bodies as unknown as Record<string, BodyInfo | string>;
const info = (species: string): BodyInfo | null => { const b = BODY[species]; return typeof b === 'object' ? b : null; };
const REF = info(B.referenceSpecies)!;

export type BodyModel = 'old' | 'soft' | 'core' | 'solid' | 'sc2';
export type GiveWay = 'old' | 'return' | 'stay' | 'round';
export type EnemyPush = 'old' | 'block' | 'equal' | 'bigger';
export type BodySize = 'same' | 'shadow' | 'measured';
export type Sc2Idle = 'stay' | 'return';
export type Sc2Hitbox = 'ground' | 'upright';

/** Body radius of a species (tiles), by the BODY SIZE option. 'same' is round 4's (half the old spacing). */
export function bodyRadius(species: string, size: BodySize): number {
  const base = E.separationTiles / 2;
  if (size === 'same') return base;
  const b = info(species);
  if (!b) return base; // no sprite: medium
  if (size === 'shadow') return base * B.shadowScale[Math.max(0, Math.min(2, b.shadow))];
  return base * (b.widthPx / REF.widthPx);
}

/** StarCraft II model: the body matches the sprite (owner, 2026-12-13). The sprite's measured body width in px, on
 *  the ground plane: a tile is drawn 2 × tilePx wide along its diagonal, so 1 tile of distance across the screen is
 *  √2 × tilePx px; radius = half the width. */
export function spriteRadius(species: string): number {
  const b = info(species) ?? REF;
  return b.widthPx / 2 / (SQRT2 * DATA.engine.sc2.tilePx);
}

// ---- StarCraft II model, the hit box (owner, 2026-12-13: both in Dev Mode) ----
// "ground": the body is a circle on the ground (the iso view draws it as a flat ellipse, half as tall as wide).
// "upright": what never overlaps is the sprite's upright box on screen. On screen, a world step (dx, dy) moves
// ((dx − dy) × tilePx, (dx + dy) × tilePx / 2) px; boxes are about as wide as the body but much taller than its flat
// ellipse, so the body is a circle in a "body space": the screen axes, with the up-down one squashed by the boxes'
// height-to-width ratio (one shared ratio, the mean over the Pokémon in bodies.json, so the map stays linear and every
// circle test stays a circle test). A body there is a circle whose ellipse on screen spans its box's width and height.
type Sc2Dev = { bodies: BodyModel; bodySize: BodySize; sc2Hitbox?: Sc2Hitbox };
const BOXES = Object.values(BODY).filter((b): b is BodyInfo => typeof b === 'object' && !!b.box);
const MEAN_W = BOXES.reduce((s, b) => s + b.box.right - b.box.left, 0) / BOXES.length;
const MEAN_H = BOXES.reduce((s, b) => s + b.box.bottom - b.box.top, 0) / BOXES.length;
/** Body space's up-down squash for the upright box: a circle of radius ρ there spans ρ√2 × tilePx px across the
 *  screen and ρ × tilePx / (√2 s) px up-down, so s = width / (2 × height) makes it the box's shape. */
export const BOX_SQUASH = MEAN_W / (2 * MEAN_H);
const upright = (d: Sc2Dev) => d.bodies === 'sc2' && d.sc2Hitbox === 'upright';
/** The squash for the current options: 1 (no change, plain world space) unless the upright box is on. */
export const squashOf = (d: Sc2Dev) => (upright(d) ? BOX_SQUASH : 1);
/** A world vector in body space (s = 1: unchanged). */
export function toBody(dx: number, dy: number, s: number): [number, number] {
  if (s === 1) return [dx, dy];
  return [(dx - dy) / SQRT2, ((dx + dy) / SQRT2) * s];
}
/** A body-space vector back in the world. */
export function fromBody(bx: number, by: number, s: number): [number, number] {
  if (s === 1) return [bx, by];
  const u = bx * SQRT2, v = (by * SQRT2) / s;
  return [(u + v) / 2, (v - u) / 2];
}
/** Length of a world vector in body space. */
export function bodyLen(dx: number, dy: number, s: number): number {
  if (s === 1) return Math.sqrt(dx * dx + dy * dy);
  const u = (dx - dy) / SQRT2, v = ((dx + dy) / SQRT2) * s;
  return Math.sqrt(u * u + v * v);
}
/** Upright box: the body-space circle whose ellipse on screen spans the sprite box's full width and full height
 *  (half the width, or half the height over the shared ratio, whichever is bigger), so Pokémon side by side or one in
 *  front of the other never have overlapping boxes, whatever their own box's shape. */
function boxRadius(species: string): number {
  const b = info(species) ?? REF;
  const halfW = (b.box.right - b.box.left) / 2, halfH = (b.box.bottom - b.box.top) / 2;
  return Math.max(halfW, halfH * (MEAN_W / MEAN_H)) / (SQRT2 * DATA.engine.sc2.tilePx);
}
/** The furthest a body reaches in the world, from its middle (tiles): its radius, or more along the screen's
 *  up-down when the upright box stretches it. For grids and for the navmesh's clearance. */
export const worldReach = (r: number, s: number) => r / Math.min(1, s);

/** A member's body radius under the current options (in body space for the StarCraft II model): the sprite's in the
 *  StarCraft II model, else BODY SIZE's. */
export const radiusOf = (species: string, d: Sc2Dev) =>
  d.bodies === 'sc2' ? (upright(d) ? boxRadius(species) : spriteRadius(species)) : bodyRadius(species, d.bodySize);

/** StarCraft II's "allied push priority 1" (Thor, Ultralisk, Siege Tank: they shove even busy allies aside while
 *  walking): the species listed in engine.sc2.alliedPushOne (owner, 2026-12-13: Snorlax and Kangaskhan for now). */
export const bulky = (species: string, _size?: BodySize) => (DATA.engine.sc2.alliedPushOne as string[]).includes(species);

/** What a member did this tick, worked out in stepMember before the collision pass. */
export interface Motion {
  /** It walked on its own this tick (not standing, not swinging). */
  walking: boolean;
  /** Attacking, or its squad is fighting at all, even stepping toward its target (owner, 2026-12-13: never pushed
   *  by allies). */
  busy: boolean;
  /** Its squad is on Hold Position. */
  hold: boolean;
  /** StarCraft II model: it is fighting (attacking, or going for a target): an enemy walking into it never pushes it
   *  aside (owner, 2026-12-14: nobody shoves through the enemies fighting them). */
  fight?: boolean;
  /** Its own move this tick (tiles). */
  mx: number;
  my: number;
}

export interface CollideHost {
  readonly world: World;
  motion: Map<number, Motion>;
  /** Moves a member by (dx, dy) as far as walls allow. */
  moveBy(m: Member, dx: number, dy: number): void;
  /** Its spot moved to where it stands (Step aside, stay). */
  keepHere(m: Member, dx: number, dy: number): void;
  /** Where it is heading when not fighting (its slot round the squad centre, plus its own offset). */
  spotOf(m: Member): [number, number];
}

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

// Per-tick working arrays, by index into world.members (reused between ticks, so the pass makes little garbage).
let SA = 0, SB = 0;
const STILL: Motion = { walking: false, busy: false, hold: false, fight: false, mx: 0, my: 0 };
let cap = 0, R = new Float64Array(0), K = new Uint8Array(0), AX = new Float64Array(0), AY = new Float64Array(0), PR = new Float64Array(0);
let NEXT = new Int32Array(0), HEAD = new Int32Array(0), STAMP = new Int32Array(0), gen = 0;
/** StarCraft II: how much more each member may still be pushed this tick. */
let SHOVE = new Float64Array(0);
/** StarCraft II: per member this round, the pushes added up without direction, and the biggest push and its way. */
let PABS = new Float64Array(0), PBIG = new Float64Array(0), PBX = new Float64Array(0), PBY = new Float64Array(0);
let PFX = new Float64Array(0), PFY = new Float64Array(0), PN = new Int32Array(0);
const MO: Motion[] = [];

/** Enemy "block" (and StarCraft II enemies): whoever moved into the other this tick takes the overlap (into SA, SB).
 *  n points from b to a. It counts how far each came toward the other, including any push it got from its own side
 *  earlier this tick (an ally shoving it into an enemy doesn't move the enemy); if both are back where they started,
 *  whoever tried to walk into the other; else whoever walked at all; else half each. */
function approach(a: Member, b: Member, ma: Motion, mb: Motion, nx: number, ny: number) {
  let ta = Math.max(0, -((a.x - a.px) * nx + (a.y - a.py) * ny)), tb = Math.max(0, (b.x - b.px) * nx + (b.y - b.py) * ny);
  if (ta + tb <= 1e-9) { ta = Math.max(0, -(ma.mx * nx + ma.my * ny)); tb = Math.max(0, mb.mx * nx + mb.my * ny); }
  if (ta + tb <= 1e-9) { ta = ma.walking ? 1 : 0; tb = mb.walking ? 1 : 0; }
  if (ta + tb > 1e-9) { SA = ta / (ta + tb); SB = tb / (ta + tb); } else { SA = 0.5; SB = 0.5; }
}

/** The shares of an overlap that a and b each take (into SA, SB) by the options; they may sum below 1. */
function shares(a: Member, b: Member, ma: Motion, mb: Motion, ka: boolean, kb: boolean, ra: number, rb: number, nx: number, ny: number, d: World['dev']) {
  const enemy = a.squad.team !== b.squad.team;
  SA = 0.5; SB = 0.5;
  if (d.bodies === 'sc2') {
    // StarCraft II (Blizzard's GDC 2011 talk). "Units being told to hold a position don't get pushed" and "attacking
    // units don't get pushed", by anyone — except that an ally walking with allied push priority 1 shoves even busy
    // allies aside (SC2 data; patches 5.0.14/15)
    if (ma.hold !== mb.hold) { SA = ma.hold ? 0 : 1; SB = 1 - SA; return; }
    const aBusy = ma.busy && !(!enemy && mb.walking && kb), bBusy = mb.busy && !(!enemy && ma.walking && ka);
    if (aBusy !== bBusy) { SA = aBusy ? 0 : 1; SB = 1 - SA; return; }
    // "typically opposing units push each other out of the way equally" — except that one fighting is never shoved
    // aside by an enemy that is only walking (owner, 2026-12-14: nobody shoves through the enemies fighting them)
    if (enemy) {
      const af = !!ma.fight && !mb.fight, bf = !!mb.fight && !ma.fight;
      if (af || bf) { SA = af ? 0 : 1; SB = 1 - SA; }
      return;
    }
    // "idle friendly units get pushed out of the way"
    if (ma.walking !== mb.walking) { SA = ma.walking ? 0 : 1; SB = 1 - SA; return; }
    // a walker with allied push priority 1 shoves allies without it
    if (ma.walking && ka !== kb) { SA = ka ? 0 : 1; SB = 1 - SA; return; }
    // "faster units get pushed out of the way more than slower units": by speed, or the faster takes it all (LAB row)
    // (between two that are moving: one standing still, waiting for a gap, shares half, or a walker squeezed between
    // it and another can never clear the overlap)
    const va = len(ma.mx, ma.my), vb = len(mb.mx, mb.my);
    if (va > 1e-9 && vb > 1e-9) {
      if (d.sc2Faster === 'all') { SA = va > vb ? 1 : va < vb ? 0 : 0.5; SB = 1 - SA; }
      else { SA = va / (va + vb); SB = vb / (va + vb); }
    }
    return;
  }
  if (enemy) {
    if (d.enemies === 'block') approach(a, b, ma, mb, nx, ny);
    else if (d.enemies === 'bigger') { const wa = ra * ra, wb = rb * rb; SA = wb / (wa + wb); SB = wa / (wa + wb); }
    return;
  }
  // allies: attacking or fighting Pokémon are never pushed by allies (both: shared, so nobody is stuck in another)
  if (ma.busy !== mb.busy) { SA = ma.busy ? 0 : 1; SB = 1 - SA; return; }
  if (ma.walking !== mb.walking && d.giveWay !== 'old') {
    // Go round: the walker slides round the standing one; otherwise the standing one steps aside
    const walkerTakes = d.giveWay === 'round';
    SA = ma.walking === walkerTakes ? 1 : 0; SB = 1 - SA;
  }
}

/** The shares two overlapping bodies take under the current options (for tests). */
export function sharesFor(a: Member, b: Member, ma: Motion, mb: Motion, w: World): [number, number] {
  const dx = a.x - b.x, dy = a.y - b.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
  shares(a, b, ma, mb, bulky(a.squad.species), bulky(b.squad.species), radiusOf(a.squad.species, w.dev), radiusOf(b.squad.species, w.dev), dx / d, dy / d, w.dev);
  return [SA, SB];
}

/** A walker that takes the whole push from a body that isn't walking (Go round, busy allies, a standing enemy)
 *  also slides round it, on the side it is already passing, so it gets past instead of stalling head-on and
 *  doesn't flip sides (jdxdev: side-locked avoidance). Head-on, the side comes from the member id. */
function slide(i: number, j: number, a: Member, b: Member, ma: Motion, mb: Motion, nx: number, ny: number, k: number, ax: Float64Array, ay: Float64Array) {
  let wi: number, wk: Member, mw: Motion;
  if (ma.walking && !mb.walking && SA >= 1 && SB <= 0) { wi = i; wk = a; mw = ma; }
  else if (mb.walking && !ma.walking && SB >= 1 && SA <= 0) { wi = j; wk = b; mw = mb; }
  else return;
  const tx = -ny, ty = nx; // tangent to the contact
  const along = mw.mx * tx + mw.my * ty;
  const side = along > 1e-9 ? 1 : along < -1e-9 ? -1 : wk.id % 2 ? 1 : -1;
  ax[wi] += tx * side * k;
  ay[wi] += ty * side * k;
}

/** One tick of collision for the new models (anything but 'old'). */
export function collide(host: CollideHost) {
  const w = host.world, d = w.dev, ms = w.members, n = w.map.n, N = ms.length;
  const soft = d.bodies === 'soft' || d.bodies === 'core';
  const coreShare = d.bodies === 'core' ? B.coreShare : d.bodies === 'solid' || d.bodies === 'sc2' ? 1 : 0;
  if (N > cap) {
    cap = Math.max(N, cap * 2, 64);
    R = new Float64Array(cap); K = new Uint8Array(cap); AX = new Float64Array(cap); AY = new Float64Array(cap); PR = new Float64Array(cap);
    NEXT = new Int32Array(cap);
  }
  if (HEAD.length < n * n) { HEAD = new Int32Array(n * n); STAMP = new Int32Array(n * n); gen = 0; }
  MO.length = N;
  for (let i = 0; i < N; i++) {
    const m = ms[i];
    R[i] = radiusOf(m.squad.species, d);
    K[i] = bulky(m.squad.species, d.bodySize) ? 1 : 0;
    MO[i] = host.motion.get(m.id) ?? STILL;
  }
  /** Spatial grid of member indices (1-tile cells) as linked lists, each in index order; a stamp marks live cells. */
  const fill = () => {
    gen++;
    for (let i = N - 1; i >= 0; i--) {
      const m = ms[i];
      const c = Math.floor(m.y) * n + Math.floor(m.x);
      if (c < 0 || c >= n * n) continue;
      if (STAMP[c] !== gen) { STAMP[c] = gen; HEAD[c] = -1; }
      NEXT[i] = HEAD[c];
      HEAD[c] = i;
    }
  };
  /** Calls fn for every pair i < j closer than (R[i] + R[j]) × scale, with the unit vector n from j to i. */
  // StarCraft II's upright box: distances in body space, and n is the world move that adds one body-space tile of
  // distance along the contact (not a unit vector in the world then)
  const sq = squashOf(d);
  let rmax = 0;
  for (let i = 0; i < N; i++) rmax = Math.max(rmax, R[i]);
  const pairs = (scale: number, fn: (i: number, j: number, dd: number, nx: number, ny: number, r: number) => void) => {
    const cells = sq === 1 ? 1 : Math.ceil(worldReach(2 * rmax * scale, sq));
    for (let i = 0; i < N; i++) {
      const a = ms[i];
      const ci = Math.floor(a.x), cj = Math.floor(a.y);
      for (let cy = cj - cells; cy <= cj + cells; cy++) {
        if (cy < 0 || cy >= n) continue;
        for (let cx = ci - cells; cx <= ci + cells; cx++) {
          if (cx < 0 || cx >= n) continue;
          const c = cy * n + cx;
          if (STAMP[c] !== gen) continue;
          for (let j = HEAD[c]; j !== -1; j = NEXT[j]) {
            if (j <= i) continue;
            const b = ms[j];
            const r = (R[i] + R[j]) * scale;
            const [ex, ey] = toBody(a.x - b.x, a.y - b.y, sq), d2 = ex * ex + ey * ey;
            if (d2 >= r * r) continue;
            const dd = Math.sqrt(d2);
            // exactly on top of each other: a fixed direction by id (0 A.D.)
            const [ux, uy] = dd > 1e-6 ? [ex / dd, ey / dd] : a.id % 2 ? [1, 0] : [0, 1];
            const [nx, ny] = fromBody(ux, uy, sq);
            fn(i, j, dd, nx, ny, r);
          }
        }
      }
    }
  };
  const clear = () => { AX.fill(0, 0, N); AY.fill(0, 0, N); };

  // ---- soft spacing (Soft, Core + space) ----
  if (soft) {
    fill();
    clear();
    PR.fill(0, 0, N);
    pairs(1, (i, j, dd, nx, ny, r) => {
      const a = ms[i], b = ms[j], ma = MO[i], mb = MO[j];
      const over = r - dd;
      shares(a, b, ma, mb, K[i] === 1, K[j] === 1, R[i], R[j], nx, ny, d);
      slide(i, j, a, b, ma, mb, nx, ny, over * B.softRate * B.slide, AX, AY);
      const k = over * B.softRate;
      AX[i] += nx * k * SA; AY[i] += ny * k * SA;
      AX[j] -= nx * k * SB; AY[j] -= ny * k * SB;
      const p = (over / r) * B.pressureGain;
      PR[i] += p; PR[j] += p;
    });
    for (let i = 0; i < N; i++) {
      const m = ms[i];
      // crowd pressure (0 A.D.): fades each tick, rises with overlaps, and makes a crowded Pokémon harder to push
      m.pressure = Math.min(1, m.pressure * B.pressureDecayPerTick + PR[i]);
      let px = AX[i], py = AY[i];
      if (px === 0 && py === 0) continue;
      const damp = 1 - (1 - B.pressureFloor) * m.pressure;
      px *= damp; py *= damp;
      const l = len(px, py);
      if (l < B.minPushTilesPerSec * DTS) continue; // tiny pushes are dropped, so nobody creeps forever
      const most = m.squad.speed * DTS; // at most its walk speed (Beyond All Reason)
      if (l > most) { px *= most / l; py *= most / l; }
      apply(host, m, MO[i], px, py);
    }
  }

  // ---- solid bodies (Core + space: the core; Solid and StarCraft II: the whole body) ----
  if (SHOVE.length < N) { SHOVE = new Float64Array(cap); PABS = new Float64Array(cap); PBIG = new Float64Array(cap); PBX = new Float64Array(cap); PBY = new Float64Array(cap); PFX = new Float64Array(cap); PFY = new Float64Array(cap); PN = new Int32Array(cap); }
  const sc2 = d.bodies === 'sc2';
  SHOVE.fill(DATA.engine.sc2.shovePerTick, 0, N);
  // StarCraft II: "the simulation is limited in the number of rounds" (GDC); how many is a LAB row
  const rounds = d.bodies === 'sc2' ? d.sc2Rounds : B.solidPasses;
  if (coreShare > 0)
    for (let pass = 0; pass < rounds; pass++) {
      fill();
      clear();
      if (sc2) { PABS.fill(0, 0, N); PBIG.fill(0, 0, N); PFX.fill(0, 0, N); PFY.fill(0, 0, N); PN.fill(0, 0, N); }
      let any = false;
      pairs(coreShare, (i, j, dd, nx, ny, r) => {
        const a = ms[i], b = ms[j], ma = MO[i], mb = MO[j];
        // StarCraft II: between two that aren't moving this tick, half the overlap a round, so a crowd squeezed from
        // both sides settles instead of being shoved back and forth by the whole overlap every tick
        const still = sc2 && len(ma.mx, ma.my) < 1e-9 && len(mb.mx, mb.my) < 1e-9;
        const over = (r - dd) * (still ? DATA.engine.sc2.stillRelax : 1);
        shares(a, b, ma, mb, K[i] === 1, K[j] === 1, R[i], R[j], nx, ny, d);
        const sum = SA + SB;
        if (sum <= 0) { SA = 0.5; SB = 0.5; } else { SA /= sum; SB /= sum; }
        slide(i, j, a, b, ma, mb, nx, ny, over * B.slide, AX, AY);
        AX[i] += nx * over * SA; AY[i] += ny * over * SA;
        AX[j] -= nx * over * SB; AY[j] -= ny * over * SB;
        // StarCraft II: the pushes each gets in full from bodies it can't move (it takes the whole overlap): added up
        // with and without their direction, and the biggest one's direction
        if (sc2) {
          if (SA >= 1) { PABS[i] += over; PFX[i] += nx * over; PFY[i] += ny * over; PN[i]++; if (over > PBIG[i]) { PBIG[i] = over; PBX[i] = nx; PBY[i] = ny; } }
          if (SB >= 1) { PABS[j] += over; PFX[j] -= nx * over; PFY[j] -= ny * over; PN[j]++; if (over > PBIG[j]) { PBIG[j] = over; PBX[j] = -nx; PBY[j] = -ny; } }
        }
        any = true;
      });
      // StarCraft II: wedged between bodies it can't move (on Hold, attacking) that push it from opposite sides (the
      // pushes cancel), a Pokémon slides out sideways along the contact instead, toward the side the rest of its
      // pushes lean, or by id
      if (sc2)
        for (let i = 0; i < N; i++) {
          if (PN[i] < 2 || PABS[i] < 0.01 || len(PFX[i], PFY[i]) > 0.25 * PABS[i]) continue;
          const tx = -PBY[i], ty = PBX[i];
          const lean = AX[i] * tx + AY[i] * ty;
          const side = lean > 1e-9 ? 1 : lean < -1e-9 ? -1 : ms[i].id % 2 ? 1 : -1;
          AX[i] = tx * side * PABS[i] * 0.5; AY[i] = ty * side * PABS[i] * 0.5;
        }
      if (!any) break;
      for (let i = 0; i < N; i++) {
        if (AX[i] === 0 && AY[i] === 0) continue;
        let px = AX[i], py = AY[i];
        // StarCraft II: a push never moves a Pokémon further in a tick than it could walk (a walker caught between
        // units that can't be pushed would otherwise be shoved straight through them); what is left stays for later
        if (d.bodies === 'sc2') {
          // (measured in body space, like the overlap it clears)
          const l = bodyLen(px, py, sq), left = SHOVE[i];
          if (l > left) { const k = left / l; px *= k; py *= k; }
          SHOVE[i] = Math.max(0, left - bodyLen(px, py, sq));
          if (px === 0 && py === 0) continue;
        }
        apply(host, ms[i], MO[i], px, py);
      }
    }

  if (d.bodies === 'sc2') return; // StarCraft II has its own arrival rules (World.blockedArrival)
  // ---- arrival when the spot is taken (Beyond All Reason: a unit whose goal lies inside a body it touches counts
  // as arrived), so two Pokémon whose spots overlap don't shove each other forever ----
  fill();
  const arrive = (m: Member, mo: Motion, o: Member, r: number) => {
    if (!mo.walking || mo.busy || m.squad.path.length || m.stopped) return;
    const [sx, sy] = host.spotOf(m);
    if ((sx - o.x) * (sx - o.x) + (sy - o.y) * (sy - o.y) < r * r) m.stopped = true;
  };
  pairs(B.touch, (i, j, _d, _nx, _ny, r) => {
    const rr = r / B.touch;
    arrive(ms[i], MO[i], ms[j], rr);
    arrive(ms[j], MO[j], ms[i], rr);
  });
}

const DTS = 1 / DATA.engine.tickRate;

/** Moves a member by a push; a standing one whose spot follows it (Step aside, stay) keeps the new place. */
function apply(host: CollideHost, m: Member, mo: Motion, dx: number, dy: number) {
  const x0 = m.x, y0 = m.y;
  host.moveBy(m, dx, dy);
  const d = host.world.dev;
  const stays = d.bodies === 'sc2' ? d.sc2Idle === 'stay' : d.giveWay === 'stay';
  if (stays && mo !== STILL && !mo.walking && !mo.busy) host.keepHere(m, m.x - x0, m.y - y0);
}
