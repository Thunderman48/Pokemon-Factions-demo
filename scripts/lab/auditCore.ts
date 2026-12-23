// Pathfinding audit (owner, 2026-12-23: "a final test, tweaking and polish of the pathfinding … many different tests for
// all kinds of aspects and for any hidden bugs … monitor many different values"). Runs many scenarios and watches every
// Pokémon each tick with bug detectors, and measures values per scenario.
//
// Families:
//   A  every LAB scene × squad sets × nudged starts (the movement lab's own scenes)
//   B  random scenarios on generated maps: random Pokémon, sides and orders (move, move only, attack-move, attack,
//      box attack, patrol, hold, stop, Shift-queued chains), re-orders mid-walk, order spam, awkward points (cliffs,
//      water, trees, map edge, off the playable area, inside crowds), real fights (fainting, revives, recalls)
//   C  the normal game map with 100+ squads (the stress spawn), moving and then fighting
//   D  hand-made edge cases on the Lab map
// Bug detectors: non-finite numbers, off the map or on an unwalkable tile, a level step without a ramp, hard cores deep in
// each other for a second, a walker stuck 10 s, an order never done, sustained jitter, wrong-order behaviour (Attack
// order off its squad, Move only attacking, Hold walking, a queue with no order), a squad centre far from its members,
// leftover state for Pokémon that are gone. Determinism: each scenario can run twice (the second time with every
// command through JSON) and the world hashes are compared.
//
// The scenarios, detectors and values live here (scripts/lab/audit.ts runs them from the command line;
// tests/pathAudit.test.ts runs a quick seeded set).
import { DATA } from '../../src/data';
import { startLabScene } from '../../src/dev/labRun';
import { LAB_SCENES, type LabScene } from '../../src/dev/labScenes';
import type { Cmd } from '../../src/sim/commands';
import { coreOf } from '../../src/sim/lab2';
import { hashWorld } from '../../src/sim/hash';
import type { GameMap } from '../../src/sim/map';
import { Match } from '../../src/sim/match';
import { findPath } from '../../src/sim/path';
import { buildLab, buildScene } from '../../src/sim/scene';
import { buildTestMap } from '../../src/sim/testMapGen';
import type { DevKey, Member, Squad, World } from '../../src/sim/world';

/** The audit's options (key=value words on the command line: trace, from, to, dump, only, samples, …). */
let args: Record<string, string> = {};
let VERSION = 3;
let QUICK = false;
const TICK = DATA.engine.tickRate;
export function configure(a: Record<string, string>) { args = a; VERSION = Number(a.version ?? 3); QUICK = !!a.quick; }

type Dev = { key: DevKey; value: number | string }[];
const devFor = (extra: Dev = []): Dev => [{ key: 'bodies', value: 'lab2' }, { key: 'lab2Version', value: VERSION }, ...extra];

/** A seeded random source (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- detectors and values

export interface Hit { kind: string; tick: number; what: string }

export class Watch {
  hits = new Map<string, number>();
  samples: Hit[] = [];
  private prevTile = new Map<number, [number, number]>();
  private best = new Map<number, { key: string; d: number; t: number; hit: boolean }>();
  private lastDir = new Map<number, [number, number]>();
  private flips = new Map<number, number[]>();
  private jitterHitAt = new Map<number, number>();
  private overlapRun = new Map<string, number>();
  private orderSeen = new Map<number, { o: unknown; t: number; budget: number; fought: boolean; hit: boolean }>();
  private centreHitAt = new Map<number, number>();
  private anchor = new Map<number, { x: number; y: number; t: number; hit: boolean }>();
  frozenTicks = 0;
  /** Each squad's order and the tick it came (a new order's first second is left out of the order checks: a swing
   *  under way finishes). */
  private orderSince = new Map<number, { o: unknown; t: number }>();
  // values
  ticks = 0; msSum = 0; ms: number[] = []; memberTicks = 0; walkTicks = 0; slowTicks = 0; flipCount = 0; deepTicks = 0;
  atkTicks = 0; engagedTicks = 0; recalls = 0; faints = 0; lastWalking = -1; walked = new Map<number, number>();
  start = new Map<number, [number, number]>();

  constructor(private w: () => World, private name: string) {}

  hit(kind: string, tick: number, what: string) {
    this.hits.set(kind, (this.hits.get(kind) ?? 0) + 1);
    if (this.samples.filter((s) => s.kind === kind).length < 3) this.samples.push({ kind, tick, what: `${this.name}: ${what}` });
  }

  /** After each tick. */
  check(ms: number) {
    const w = this.w(), map = w.map, t = w.tick, full = (sq: Squad) => sq.speed / TICK;
    this.ticks++; this.msSum += ms; this.ms.push(ms);
    for (const e of w.events) { if (e.t === 'recallFar') this.recalls++; if (e.t === 'faint') this.faints++; }
    const alive = new Set<number>();
    // members by tile, for the overlap check
    const grid = new Map<number, Member[]>();
    for (const m of w.members) { const k = Math.floor(m.y) * map.n + Math.floor(m.x); let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(m); }
    for (const m of w.members) {
      alive.add(m.id);
      this.memberTicks++;
      const sq = m.squad, mo = (w as unknown as { motion: Map<number, { mx: number; my: number }> }).motion.get(m.id);
      if (!this.start.has(m.id)) this.start.set(m.id, [m.x, m.y]);
      // non-finite numbers
      if (![m.x, m.y, m.vx, m.vy].every(Number.isFinite)) { this.hit('nonFinite', t, `member ${m.id} ${m.x},${m.y},${m.vx},${m.vy}`); continue; }
      // off the map or on an unwalkable tile
      const [i, j] = map.tileAt(m.x, m.y);
      if (!map.inside(i, j)) this.hit('offMap', t, `member ${m.id} (${sq.species}) at ${m.x.toFixed(2)},${m.y.toFixed(2)}`);
      else if (!map.walkable(i, j)) this.hit('unwalkable', t, `member ${m.id} (${sq.species}) at ${m.x.toFixed(2)},${m.y.toFixed(2)} tile ${i},${j}`);
      // a level step without a ramp (one tick may hold its own step and pushes: up to three legal steps)
      const p = this.prevTile.get(m.id);
      if (p && (p[0] !== i || p[1] !== j) && !legal(map, p[0], p[1], i, j)) this.hit('levelStep', t, `member ${m.id} (${sq.species}) ${p} → ${i},${j} levels ${map.level[p[1] * map.n + p[0]]}→${map.level[j * map.n + i]}`);
      this.prevTile.set(m.id, [i, j]);
      // values: walking, slow, flips
      const own = mo ? Math.hypot(mo.mx, mo.my) : 0;
      this.walked.set(m.id, (this.walked.get(m.id) ?? 0) + own);
      const walking = m.goal && !m.stopped && !sq.engaged;
      if (walking) { this.walkTicks++; this.lastWalking = t; if (own < 0.5 * full(sq)) this.slowTicks++; }
      if (sq.engaged) this.engagedTicks++;
      if (m.atk) this.atkTicks++;
      if (mo && own > 0.25 * full(sq)) {
        const ld = this.lastDir.get(m.id);
        if (ld && mo.mx * ld[0] + mo.my * ld[1] < -0.2 * own * Math.hypot(ld[0], ld[1])) {
          this.flipCount++;
          const f = (this.flips.get(m.id) ?? []).filter((x) => t - x < 2 * TICK);
          f.push(t); this.flips.set(m.id, f);
          // sustained jitter: 10 reversals within 2 s, walking (not a fight's lunge)
          if (f.length >= 10 && !m.atk && t - (this.jitterHitAt.get(m.id) ?? -1e9) > 5 * TICK) { this.jitterHitAt.set(m.id, t); this.hit(sq.engaged ? 'jitterInFight' : 'jitter', t, `member ${m.id} (${sq.species}) at ${m.x.toFixed(1)},${m.y.toFixed(1)} order ${sq.order?.type ?? 'none'} engaged ${!!sq.engaged}`); }
        }
        this.lastDir.set(m.id, [mo.mx, mo.my]);
      }
      // frozen in a fight (owner, 2026-12-23: "some Pokémon don't move" in big fights): in a fighting squad, not
      // attacking, not walked back by the recall, and not 0.1 tile from where it stood 3 s ago. With a reserved place
      // beside an enemy that is a bug (frozenInFight); with none, it is waiting for room (waitForRoom, measured)
      if (sq.engaged && !m.atk && m.farTicks === 0) {
        const a = this.anchor.get(m.id);
        if (!a || Math.hypot(m.x - a.x, m.y - a.y) > 0.1) this.anchor.set(m.id, { x: m.x, y: m.y, t, hit: false });
        else {
          this.frozenTicks++;
          if (!a.hit && t - a.t > 3 * TICK) {
            a.hit = true;
            const L = (w as unknown as { lab2: { placeOf: Map<number, [number, number]> } }).lab2;
            const place = L.placeOf.get(m.id);
            this.hit(place ? 'frozenInFight' : 'waitForRoom', t, `member ${m.id} (${sq.species}) at ${m.x.toFixed(1)},${m.y.toFixed(1)} target ${m.targetId} place ${JSON.stringify(place ?? null)} order ${sq.order?.type ?? 'none'}`);
          }
        }
      } else this.anchor.delete(m.id);
      // stuck: walking to its own point, no nearer by a quarter tile in 10 s
      if (walking && m.farTicks === 0) {
        // (the walking distance left on its order's field, where there is one: the way to a point beyond a gap first goes
        // away from it)
        const fo = (w as unknown as { lab2: { fieldOf(sq: Squad): { at(x: number, y: number): number } | null } }).lab2.fieldOf(sq), fc = fo ? fo.at(m.x, m.y) : -1;
        const key = `${m.gx.toFixed(2)},${m.gy.toFixed(2)}`, d = fc > 20 ? fc / 20 : Math.hypot(m.gx - m.x, m.gy - m.y), b = this.best.get(m.id);
        if (!b || b.key !== key || d < b.d - 0.25) this.best.set(m.id, { key, d, t, hit: false });
        else if (!b.hit && t - b.t > 10 * TICK) {
          b.hit = true;
          // (boxed in by two or more bodies holding ground, enemies or allies fighting: waiting out a fight, not lost)
          const rc0 = coreOf(sq.species);
          const boxed = w.members.filter((q) => q !== m && (q.squad.team !== sq.team || q.atk || q.squad.order?.type === 'hold') && Math.hypot(q.x - m.x, q.y - m.y) < (rc0 + coreOf(q.squad.species)) * 1.4).length >= 2;
          // (or behind its own side's fight with no way in: StarCraft's melee units queue behind the front the same way)
          const behind = !boxed && w.members.some((q) => q.squad.team === sq.team && q.atk && Math.hypot(q.x - m.x, q.y - m.y) < 3);
          // (or queuing in a crowd of its own side's walkers, at a gap: it moves on when they do)
          const queued = !boxed && !behind && w.members.filter((q) => q !== m && q.squad.team === sq.team && q.goal && !q.stopped && Math.hypot(q.x - m.x, q.y - m.y) < 1.5).length >= 4;
          this.hit(boxed ? 'stuckInFight' : behind ? 'waitBehindFight' : queued ? 'waitInCrowd' : 'stuck', t, `member ${m.id} (${sq.species}) at ${m.x.toFixed(1)},${m.y.toFixed(1)} → ${key}, ${d.toFixed(1)} tiles left`);
        }
      } else this.best.delete(m.id);
      // (trace=<member id> from=<tick> to=<tick>: that member's state each tick)
      if (args.trace && m.id === Number(args.trace) && t >= Number(args.from ?? 0) && t <= Number(args.to ?? 1e9)) {
        const L = (w as unknown as { lab2: { placeOf: Map<number, unknown>; returning: Set<number> } }).lab2;
        console.log(`  t${t} m${m.id} ${sq.species} sq${sq.id} at ${m.x.toFixed(2)},${m.y.toFixed(2)} v ${m.vx.toFixed(2)},${m.vy.toFixed(2)} order ${sq.order?.type ?? '-'}${sq.queue.length ? '+' + sq.queue.length : ''} goal ${m.goal ? m.gx.toFixed(1) + ',' + m.gy.toFixed(1) : '-'} stopped ${m.stopped} engaged ${sq.engaged} atk ${m.atk} target ${m.targetId} far ${m.farTicks} ret ${L.returning.has(m.id)} place ${JSON.stringify(L.placeOf.get(m.id) ?? null)} wait ${m.waitT}`);
      }
      // (dump=<tick>: at that tick, the traced member's surroundings)
      if (args.trace && args.dump && m.id === Number(args.trace) && t === Number(args.dump)) {
        const L = (w as unknown as { lab2: { fieldOf(sq: Squad): { smoothDir(x: number, y: number): [number, number] | null; at(x: number, y: number): number } | null } }).lab2;
        const f = L.fieldOf(sq);
        console.log(`  DUMP t${t} m${m.id} at ${m.x.toFixed(2)},${m.y.toFixed(2)} goal ${m.gx.toFixed(2)},${m.gy.toFixed(2)} field ${f ? JSON.stringify(f.smoothDir(m.x, m.y)?.map((v) => +v.toFixed(2))) + ' cost ' + f.at(m.x, m.y) : 'none'} core ${coreOf(sq.species).toFixed(2)}`);
        const R = Number(args.dumpR ?? 2), span = Array.from({ length: 2 * R + 1 }, (_, k) => k - R);
        const fo = (w as unknown as { lab2: { orders: Map<number, { pts: [number, number][]; built: number; squads: number[] }> } }).lab2.orders.get(sq.flow);
        console.log(`    flow ${sq.flow} built ${fo?.built} squads ${fo?.squads.join(',')} pts ${fo?.pts.slice(0, 12).map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')}`);
        console.log(`    order ${JSON.stringify(sq.order)} squad goals ${sq.members.map((q) => `${q.gx.toFixed(1)},${q.gy.toFixed(1)}`).join(' ')} (map from ${i - R},${j - R})`);
        for (const dj of span) console.log('   ', span.map((di) => { const ti = i + di, tj = j + dj; return map.inside(ti, tj) ? `${map.walkable(ti, tj) ? '.' : '#'}${map.level[tj * map.n + ti]}${map.isTree(ti, tj) ? 'T' : ' '}` : 'xx '; }).join(' '));
        for (const q of w.members) if (q !== m && Math.hypot(q.x - m.x, q.y - m.y) < 2.5) console.log(`    near m${q.id} ${q.squad.species} team${q.squad.team} sq${q.squad.id} at ${q.x.toFixed(2)},${q.y.toFixed(2)} d ${Math.hypot(q.x - m.x, q.y - m.y).toFixed(2)} order ${q.squad.order?.type ?? '-'} stopped ${q.stopped} atk ${q.atk} wait ${q.waitT}`);
      }
      // wrong-order behaviour
      const o = sq.order;
      let since = this.orderSince.get(sq.id);
      if (!since || since.o !== o) this.orderSince.set(sq.id, (since = { o, t }));
      const settled = t - since.t > TICK;
      if (settled && o?.type === 'moveOnly' && m.atk) this.hit('moveOnlyAttacks', t, `member ${m.id} squad ${sq.id}`);
      if (settled && o?.type === 'hold' && own > 0.3 * full(sq)) this.hit('holdWalks', t, `member ${m.id} squad ${sq.id} stepped ${own.toFixed(3)}`);
      if (o?.type === 'attack' && m.targetId) { const e = w.memberById.get(m.targetId); if (e && e.squad.id !== o.target) this.hit('attackOffTarget', t, `member ${m.id} squad ${sq.id} → squad ${e.squad.id}, ordered ${o.target}`); }
      if (o?.type === 'attackList' && m.targetId) { const e = w.memberById.get(m.targetId); if (e && !o.targets.includes(e.squad.id)) this.hit('boxOffTarget', t, `member ${m.id} → squad ${e.squad.id} not boxed`); }
      // deep overlap of hard cores, a second long
      const rc = coreOf(sq.species);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        for (const q of grid.get((j + dj) * map.n + i + di) ?? []) {
          if (q.id <= m.id) continue;
          const r = rc + coreOf(q.squad.species), d = Math.hypot(q.x - m.x, q.y - m.y), key = `${m.id}:${q.id}`;
          if (d < 0.7 * r) {
            this.deepTicks++;
            const run = (this.overlapRun.get(key) ?? 0) + 1;
            this.overlapRun.set(key, run);
            if (run === TICK) this.hit('deepOverlap', t, `members ${m.id} (${sq.species}, ${sq.team}) and ${q.id} (${q.squad.species}, ${q.squad.team}) ${d.toFixed(2)} apart, cores ${r.toFixed(2)}`);
          } else this.overlapRun.delete(key);
        }
      }
    }
    for (const id of [...this.prevTile.keys()]) if (!alive.has(id)) { this.prevTile.delete(id); this.lastDir.delete(id); this.flips.delete(id); this.best.delete(id); }
    if (this.overlapRun.size > 20000) this.overlapRun.clear();
    for (const sq of w.squads) {
      // a queue with no order
      if (sq.queue.length && !sq.order) this.hit('queueIdle', t, `squad ${sq.id} has ${sq.queue.length} queued and no order`);
      // a squad centre far from all its members
      if (sq.members.length && !sq.members.some((m) => m.farTicks > 0)) {
        let near = Infinity;
        for (const m of sq.members) near = Math.min(near, Math.hypot(m.x - sq.x, m.y - sq.y));
        if (near > 6 && t - (this.centreHitAt.get(sq.id) ?? -1e9) > 5 * TICK) { this.centreHitAt.set(sq.id, t); this.hit('centreFar', t, `squad ${sq.id} (${sq.species}) centre ${near.toFixed(1)} tiles from its nearest member`); }
      }
      // an order never done: a walk order still on after 3 × its walking time + 5 s, not having fought
      const o = sq.order, seen = this.orderSeen.get(sq.id);
      if (o && (o.type === 'move' || o.type === 'moveOnly' || o.type === 'attackMove')) {
        if (!seen || seen.o !== o) {
          const [si, sj] = map.tileAt(sq.x, sq.y), [gi, gj] = map.tileAt(o.x, o.y);
          const path = findPath(map, si, sj, gi, gj);
          let len = Math.hypot(o.x - sq.x, o.y - sq.y);
          if (path) { len = 0; let px = sq.x, py = sq.y; for (const q of path) { len += Math.hypot(q.x - px, q.y - py); px = q.x; py = q.y; } }
          this.orderSeen.set(sq.id, { o, t, budget: (3 * len) / sq.speed * TICK + 5 * TICK, fought: false, hit: false });
        } else {
          if (sq.engaged) seen.fought = true;
          if (!seen.fought && !seen.hit && t - seen.t > seen.budget) { seen.hit = true; this.hit('neverDone', t, `squad ${sq.id} (${sq.species}) ${o.type} to ${o.x.toFixed(1)},${o.y.toFixed(1)} from ${sq.x.toFixed(1)},${sq.y.toFixed(1)} for ${((t - seen.t) / TICK).toFixed(0)} s, ${sq.members.filter((m) => !m.stopped).length} walking`); }
        }
      } else this.orderSeen.delete(sq.id);
    }
  }

  /** At the end: state kept for Pokémon that are gone. */
  leaks() {
    const w = this.w(), L = (w as unknown as { lab2: Record<string, unknown> }).lab2;
    let gone = 0;
    for (const k of ['placeOf', 'routes', 'returning', 'sight', 'prog', 'lanes', 'best', 'replaced']) {
      const v = L[k] as Map<number, unknown> | Set<number> | undefined;
      if (!v) continue;
      for (const id of v.keys()) if (!w.memberById.has(id as number)) gone++;
    }
    const placeBy = L.placeBy as Map<string, number> | undefined;
    if (placeBy) for (const id of placeBy.values()) if (!w.memberById.has(id)) gone++;
    if (gone) this.hit('leak', w.tick, `${gone} entries for Pokémon that are gone`);
    const orders = (L.orders as Map<number, unknown>).size;
    if (orders > (DATA.engine.lab2 as { maxOrders: number }).maxOrders + 2) this.hit('leak', w.tick, `${orders} order fields kept`);
  }

  values() {
    const w = this.w(), s = [...this.ms].sort((a, b) => a - b);
    let eff = 0, effN = 0, effMax = 0;
    for (const m of w.members) {
      const st = this.start.get(m.id), walked = this.walked.get(m.id) ?? 0;
      if (!st || !m.stopped) continue;
      const [si, sj] = w.map.tileAt(st[0], st[1]), [ei, ej] = w.map.tileAt(m.x, m.y);
      const p = findPath(w.map, si, sj, ei, ej);
      let len = Math.hypot(m.x - st[0], m.y - st[1]);
      if (p && p.length > 1) { len = 0; let px = st[0], py = st[1]; for (const q of p) { len += Math.hypot(q.x - px, q.y - py); px = q.x; py = q.y; } }
      if (len < 3) continue;
      const e = walked / len; eff += e; effN++; effMax = Math.max(effMax, e);
    }
    const r = (x: number, d = 2) => Number(x.toFixed(d));
    return {
      msAvg: r(this.msSum / Math.max(1, this.ticks)), msP99: r(s[Math.floor(s.length * 0.99)] ?? 0), msMax: r(s[s.length - 1] ?? 0),
      lastWalk: r(this.lastWalking / TICK, 1), slow: r(this.slowTicks / Math.max(1, this.walkTicks)), flipsPerS: r(this.flipCount / Math.max(1, this.ticks / TICK), 1),
      deep: r(this.deepTicks / Math.max(1, this.memberTicks), 3), fight: r(this.atkTicks / Math.max(1, this.engagedTicks)), frozen: r(this.frozenTicks / Math.max(1, this.engagedTicks), 3), recalls: this.recalls, faints: this.faints,
      pathEff: r(effN ? eff / effN : 0), pathEffMax: r(effMax), walkersLeft: w.members.filter((m) => m.goal && !m.stopped && !m.squad.engaged).length,
    };
  }
}

/** A legal move between two tiles in one tick (tests/hills.test.ts): a single legal step, or up to three through the
 *  tiles round both. */
function legal(map: GameMap, ai: number, aj: number, bi: number, bj: number) {
  if (map.canStep(ai, aj, bi, bj)) return true;
  if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
  const i0 = Math.min(ai, bi) - 1, j0 = Math.min(aj, bj) - 1, seen = new Set([ai * 1000 + aj]);
  let front = [[ai, aj]];
  for (let step = 0; step < 3; step++) {
    const next: number[][] = [];
    for (const [i, j] of front)
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = i + di, nj = j + dj;
          if (ni < i0 || nj < j0 || ni > i0 + 3 || nj > j0 + 3 || seen.has(ni * 1000 + nj) || !map.canStep(i, j, ni, nj)) continue;
          if (ni === bi && nj === bj) return true;
          seen.add(ni * 1000 + nj); next.push([ni, nj]);
        }
    front = next;
  }
  return false;
}

// ---------------------------------------------------------------- scenarios

export interface Scenario {
  id: string;
  family: string;
  ticks: number;
  /** Builds the match and schedules every command (through `send`, so a second run can pass them through JSON). */
  setup(send: (m: Match, tick: number, player: number, c: Cmd) => void): Match;
}

let seq = 0;
export const makeSend = (json: boolean) => (m: Match, tick: number, player: number, c: Cmd) => m.schedule({ tick, player, seq: seq++, c: json ? JSON.parse(JSON.stringify(c)) : c });

// A: the LAB scenes
export function familyA(): Scenario[] {
  const out: Scenario[] = [];
  const sets = QUICK ? ['default'] : ['default', '5-3-1-1', 'all20'];
  const seeds = QUICK ? [0] : [0, 1, 2, 3];
  const ticksOf: Record<string, number> = { crowd: 900, choke: 900, gaps: 900, headon: 800, cross: 700, order: 600, line: 700, v40: 700 };
  for (const sc of LAB_SCENES) for (const set of sets) for (const sd of seeds) {
    // (all20 makes a scene of 20 squads into 400 Pokémon: the big fights are left to family C)
    if (set === 'all20' && sc.squads.length > 20) continue;
    out.push({
      id: `A ${sc.id} ${set} s${sd}`, family: 'A', ticks: ticksOf[sc.id] ?? 600,
      setup: (send) => {
        const m = new Match(buildLab(), DATA.sandbox.labSeed);
        let h = sd * 2654435761 >>> 0;
        const rnd = () => { h = (h ^ (h >>> 15)) * 2246822519 >>> 0; h = (h + 0x9e3779b9) >>> 0; return (h & 0xffff) / 0xffff - 0.5; };
        const scene: LabScene = sd ? { ...sc, squads: sc.squads.map((q) => ({ ...q, x: q.x + rnd() * 0.5, y: q.y + rnd() * 0.5 })) } : sc;
        // (the lab's own way of starting a scene: its commands go through the match's schedule)
        const orig = m.schedule.bind(m);
        m.schedule = (cmd) => { send({ schedule: orig } as unknown as Match, cmd.tick, cmd.player, cmd.c); };
        startLabScene(m, scene, devFor([{ key: 'squadSet', value: set }]));
        m.schedule = orig;
        return m;
      },
    });
  }
  return out;
}

const KINDS = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'snorlax', 'munchlax', 'porygon', 'bidoof'];

/** A random walkable point (or an awkward one) on a map's playable area. */
function pointOn(map: GameMap, rnd: () => number, awkward: boolean): [number, number] {
  const P = map.play;
  if (awkward) {
    const k = Math.floor(rnd() * 6);
    if (k === 0) return [P.x0 + 0.1, P.y0 + 0.1]; // a corner
    if (k === 1) return [P.x1 - 0.1, P.y0 + rnd() * (P.y1 - P.y0)]; // the edge
    if (k === 2) return [P.x0 - 3, P.y0 + rnd() * (P.y1 - P.y0)]; // off the playable area
    // an unwalkable tile (water, a cliff face, a rock, a tree trunk…) or any tile at all
    for (let g = 0; g < 200; g++) { const i = P.x0 + Math.floor(rnd() * (P.x1 - P.x0)), j = P.y0 + Math.floor(rnd() * (P.y1 - P.y0)); if (!map.walkable(i, j) || k === 5) return [i + rnd(), j + rnd()]; }
  }
  for (let g = 0; g < 500; g++) { const i = P.x0 + Math.floor(rnd() * (P.x1 - P.x0)), j = P.y0 + Math.floor(rnd() * (P.y1 - P.y0)); if (map.walkable(i, j)) return [i + 0.5, j + 0.5]; }
  return [(P.x0 + P.x1) / 2, (P.y0 + P.y1) / 2];
}

// B: random scenarios on generated maps
export function familyB(): Scenario[] {
  const out: Scenario[] = [];
  const count = QUICK ? 6 : 40;
  for (let k = 0; k < count; k++) {
    const size = k % 3 === 2 ? 128 : 96, mapSeed = 1 + (k % 5), r0 = rng(1000 + k);
    const style = ['mixed', 'spam', 'queue', 'awkward', 'fight', 'chase'][k % 6];
    out.push({
      id: `B${k} ${style} map${size}/${mapSeed}`, family: 'B', ticks: QUICK ? 600 : 1500,
      setup: (send) => {
        const rnd = rng(1000 + k);
        void r0;
        const scene = buildTestMap(size, mapSeed);
        const m = new Match({ ...scene, squads: [] }, 7 + k);
        const map = m.world.map;
        for (const d of devFor()) send(m, 0, 0, { t: 'sbSetDev', key: d.key, value: d.value });
        // two sides, each round its own centre (or spread out)
        const sides = [0, 1].map(() => pointOn(map, rnd, false));
        const per = [1 + Math.floor(rnd() * (style === 'fight' ? 30 : 16)), 1 + Math.floor(rnd() * (style === 'fight' ? 30 : 16))];
        const spread = rnd() < 0.3;
        for (const team of [0, 1]) for (let s = 0; s < per[team]; s++) {
          const sp = KINDS[Math.floor(rnd() * KINDS.length)];
          let x = sides[team][0] + (rnd() - 0.5) * (spread ? 30 : 8), y = sides[team][1] + (rnd() - 0.5) * (spread ? 30 : 8);
          const [i, j] = map.tileAt(x, y);
          if (!map.inside(i, j) || !map.walkable(i, j)) [x, y] = sides[team];
          send(m, 0, 0, { t: 'sbSpawn', species: sp, team, x: Math.round(x * 256) / 256, y: Math.round(y * 256) / 256 });
        }
        m.step();
        const w = m.world, ids = (team: number) => w.squads.filter((q) => q.team === team).map((q) => q.id);
        if (style !== 'fight' && rnd() < 0.5) for (const id of [...ids(0), ...ids(1)]) send(m, 1, 0, { t: 'sbTough', squad: id });
        // the order program for both sides
        const pick = (list: number[]) => list.filter(() => rnd() < 0.6).concat(list.length ? [list[Math.floor(rnd() * list.length)]] : []).filter((v, i2, a) => a.indexOf(v) === i2);
        const total = QUICK ? 600 : 1500;
        for (const team of [0, 1]) {
          let t = 2 + Math.floor(rnd() * 20);
          while (t < total - 200) {
            const mine = pick(ids(team)), theirs = ids(1 - team);
            if (!mine.length) break;
            const kind = rnd(), awk = style === 'awkward' ? rnd() < 0.6 : rnd() < 0.1;
            const [x, y] = style === 'chase' && theirs.length ? (() => { const e = w.squadById.get(theirs[0])!; return [e.x, e.y] as [number, number]; })() : pointOn(map, rnd, awk);
            const q = (style === 'queue' && rnd() < 0.7) || rnd() < 0.15 ? { queue: true as const } : {};
            const qx = Math.round(x * 256) / 256, qy = Math.round(y * 256) / 256;
            let c: Cmd;
            if (kind < 0.25) c = { t: 'move', squads: mine, x: qx, y: qy, ...q };
            else if (kind < 0.35) c = { t: 'moveOnly', squads: mine, x: qx, y: qy, ...q };
            else if (kind < 0.55) c = { t: 'attackMove', squads: mine, x: qx, y: qy, ...q };
            else if (kind < 0.65 && theirs.length) c = { t: 'attack', squads: mine, target: theirs[Math.floor(rnd() * theirs.length)], ...q };
            else if (kind < 0.72 && theirs.length) c = { t: 'attackList', squads: mine, targets: theirs.filter(() => rnd() < 0.5).concat([theirs[0]]), ...q };
            else if (kind < 0.82) c = { t: 'patrol', squads: mine, x: qx, y: qy, ...q };
            else if (kind < 0.9) c = { t: 'hold', squads: mine, ...q };
            else c = { t: 'stop', squads: mine };
            send(m, t, team, c);
            t += style === 'spam' ? 5 : Math.floor((2 + rnd() * 6) * TICK);
          }
        }
        return m;
      },
    });
  }
  return out;
}

// C: the normal game map, 100+ squads
export function familyC(): Scenario[] {
  const out: Scenario[] = [];
  for (const [n, set] of (QUICK ? [[60, 'default']] : [[60, 'default'], [100, 'default'], [100, '5-3-1-1']]) as [number, string][]) {
    out.push({
      id: `C normal map ${n} squads ${set}`, family: 'C', ticks: 900,
      setup: (send) => {
        const m = new Match(buildScene(), 7);
        for (const d of devFor([{ key: 'squadSet', value: set }])) send(m, 0, 0, { t: 'sbSetDev', key: d.key, value: d.value });
        send(m, 0, 0, { t: 'spawnMany', count: n });
        m.step();
        const w = m.world, P = w.map.play, mine = (team: number) => w.squads.filter((q) => q.team === team).map((q) => q.id);
        const cx = (P.x0 + P.x1) / 2, cy = (P.y0 + P.y1) / 2;
        send(m, 5, 0, { t: 'move', squads: mine(0), x: cx, y: cy });
        send(m, 5, 1, { t: 'move', squads: mine(1), x: cx + 6, y: cy + 6 });
        send(m, 205, 0, { t: 'attackMove', squads: mine(0), x: cx + 10, y: cy + 10 });
        send(m, 400, 1, { t: 'attackList', squads: mine(1), targets: mine(0) });
        send(m, 650, 0, { t: 'moveOnly', squads: mine(0), x: P.x0 + 8, y: P.y0 + 8 });
        return m;
      },
    });
  }
  return out;
}

// D: hand-made edge cases on the Lab map (wall with a one-tile gap at 40,12; corridor x 58–62; five-gap wall at y 36;
// plateau 46–57 × 42–55 with its ramp at x 44–45, y 48–49; forest 44–51 × 26–33)
export function familyD(): Scenario[] {
  type Spawn = [string, number, number, number];
  const cases: { id: string; spawns: Spawn[]; orders: (ids: (team: number) => number[], all: Squad[]) => [number, number, Cmd][]; ticks?: number; tough?: boolean }[] = [
    { id: 'corner pocket and map corners', spawns: [['eevee', 0, 2, 2], ['kangaskhan', 0, 61, 61]], orders: (ids) => [[2, 0, { t: 'move', squads: [ids(0)[0]], x: 0.05, y: 0.05 }], [2, 0, { t: 'move', squads: [ids(0)[1]], x: 63.95, y: 63.95 }], [200, 0, { t: 'move', squads: ids(0), x: 0, y: 63.99 }]] },
    { id: 'order onto its own spot', spawns: [['eevee', 0, 20, 20], ['snorlax', 0, 24, 20]], orders: (ids, all) => [[2, 0, { t: 'move', squads: [ids(0)[0]], x: all[0].x, y: all[0].y }], [3, 0, { t: 'move', squads: ids(0), x: 22, y: 20 }]] },
    { id: 'two groups swap places', spawns: [...[0, 1, 2, 3].map((k) => ['rattata', 0, 10, 40 + k * 2.4] as Spawn), ...[0, 1, 2, 3].map((k) => ['zigzagoon', 0, 30, 40 + k * 2.4] as Spawn)], orders: (_, all) => [[2, 0, { t: 'move', squads: all.slice(0, 4).map((q) => q.id), x: 30, y: 43.6 }], [2, 0, { t: 'move', squads: all.slice(4).map((q) => q.id), x: 10, y: 43.6 }]] },
    { id: 'gap from both sides', spawns: [...[0, 1, 2, 3, 4, 5].map((k) => ['eevee', 0, 33, 7 + k * 2] as Spawn), ...[0, 1, 2, 3, 4, 5].map((k) => ['rattata', 0, 47, 7 + k * 2] as Spawn)], orders: (_, all) => [[2, 0, { t: 'move', squads: all.slice(0, 6).map((q) => q.id), x: 48, y: 12 }], [2, 0, { t: 'move', squads: all.slice(6).map((q) => q.id), x: 32, y: 12 }]], ticks: 1200 },
    { id: 'hold being walked through', spawns: [['snorlax', 0, 20, 45], ...[0, 1, 2, 3, 4, 5].map((k) => ['eevee', 0, 10, 41 + k * 1.8] as Spawn)], orders: (_, all) => [[2, 0, { t: 'hold', squads: [all[0].id] }], [3, 0, { t: 'move', squads: all.slice(1).map((q) => q.id), x: 30, y: 45 }]] },
    { id: 'move only through an enemy line', spawns: [...[0, 1, 2, 3].map((k) => ['eevee', 0, 10, 48 + k * 2] as Spawn), ...[0, 1, 2, 3, 4].map((k) => ['rattata', 1, 20, 46 + k * 2.2] as Spawn)], orders: (ids) => [[2, 1, { t: 'hold', squads: ids(1) }], [2, 0, { t: 'moveOnly', squads: ids(0), x: 30, y: 51 }]], tough: true },
    { id: 'attack a squad behind the wall', spawns: [...[0, 1, 2].map((k) => ['zigzagoon', 0, 34, 6 + k * 2.5] as Spawn), ['rattata', 1, 46, 8]], orders: (ids) => [[2, 1, { t: 'hold', squads: ids(1) }], [2, 0, { t: 'attack', squads: ids(0), target: ids(1)[0] }]], tough: true, ticks: 900 },
    { id: 'patrol along the cliff and up the ramp', spawns: [['eevee', 0, 45, 41.2], ['kangaskhan', 0, 40, 48.5]], orders: (ids) => [[2, 0, { t: 'patrol', squads: [ids(0)[0]], x: 58, y: 41.2 }], [2, 0, { t: 'patrol', squads: [ids(0)[1]], x: 51, y: 48.5 }]], ticks: 1500 },
    { id: 'ranged behind melee', spawns: [['porygon', 0, 20, 14], ['porygon', 0, 23, 14], ...[0, 1, 2].map((k) => ['eevee', 0, 18 + k * 2.6, 17] as Spawn), ...[0, 1, 2, 3].map((k) => ['rattata', 1, 17 + k * 2.6, 24] as Spawn)], orders: (ids) => [[2, 0, { t: 'attackMove', squads: ids(0), x: 21, y: 26 }], [2, 1, { t: 'attackMove', squads: ids(1), x: 21, y: 12 }]], tough: true },
    { id: 'kangaskhan through the one-tile gap', spawns: [['kangaskhan', 0, 34, 10], ['kangaskhan', 0, 34, 14], ['snorlax', 0, 32, 12]], orders: (ids) => [[2, 0, { t: 'move', squads: ids(0), x: 48, y: 12 }]], ticks: 1200 },
    { id: 'orders onto rock, into the forest, onto the plateau', spawns: [['eevee', 0, 30, 8], ['rattata', 0, 30, 30], ['snorlax', 0, 38, 50]], orders: (ids) => [[2, 0, { t: 'move', squads: [ids(0)[0]], x: 40.5, y: 8.5 }], [2, 0, { t: 'move', squads: [ids(0)[1]], x: 47.5, y: 29.5 }], [2, 0, { t: 'move', squads: [ids(0)[2]], x: 52, y: 47 }]], ticks: 900 },
    { id: 'into its own crowd', spawns: [...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ['eevee', 0, 14 + (k % 4) * 2.4, 40 + Math.floor(k / 4) * 2.4] as Spawn)], orders: (_, all) => [[2, 0, { t: 'move', squads: [all[0].id], x: 17.6, y: 42.4 }], [40, 0, { t: 'move', squads: all.slice(1, 3).map((q) => q.id), x: 15, y: 40 }]] },
    { id: 'queued chain, stopped midway, queued again', spawns: [['zigzagoon', 0, 10, 10], ['eevee', 0, 12, 10]], orders: (ids) => [[2, 0, { t: 'move', squads: ids(0), x: 20, y: 10 }], [3, 0, { t: 'move', squads: ids(0), x: 20, y: 20, queue: true }], [3, 0, { t: 'patrol', squads: ids(0), x: 10, y: 20, queue: true }], [3, 0, { t: 'patrol', squads: ids(0), x: 10, y: 30, queue: true }], [100, 0, { t: 'stop', squads: ids(0) }], [120, 0, { t: 'attackMove', squads: ids(0), x: 30, y: 30, queue: true }], [121, 0, { t: 'hold', squads: ids(0), queue: true }]], ticks: 900 },
    { id: 'order spam', spawns: [...[0, 1, 2, 3].map((k) => ['rattata', 0, 10 + k * 2.4, 50] as Spawn)], orders: (ids) => Array.from({ length: 60 }, (_, k) => [2 + k * 5, 0, { t: k % 3 ? 'move' : 'attackMove', squads: ids(0), x: 15 + (k % 7), y: 50 + (k % 5) }] as [number, number, Cmd]) },
    { id: 'fight to the end with revives', spawns: [...[0, 1, 2, 3].map((k) => ['eevee', 0, 10 + k * 2.4, 46] as Spawn), ...[0, 1, 2].map((k) => ['kangaskhan', 1, 11 + k * 3, 54] as Spawn)], orders: (ids) => [[2, 0, { t: 'attackMove', squads: ids(0), x: 14, y: 56 }], [2, 1, { t: 'attackMove', squads: ids(1), x: 14, y: 44 }]], ticks: 2400 },
    { id: 'big ones crowd the corridor', spawns: [...[0, 1, 2].map((k) => ['snorlax', 0, 60, 4 + k * 0.1] as Spawn), ...[0, 1, 2].map((k) => ['kangaskhan', 0, 60, 21 + k * 0.1] as Spawn)], orders: (_, all) => [[2, 0, { t: 'move', squads: all.slice(0, 3).map((q) => q.id), x: 60, y: 22 }], [2, 0, { t: 'move', squads: all.slice(3).map((q) => q.id), x: 60, y: 4 }]], ticks: 1200 },
  ];
  return cases.map((c) => ({
    id: `D ${c.id}`, family: 'D', ticks: c.ticks ?? 700,
    setup: (send) => {
      const m = new Match(buildLab(), DATA.sandbox.labSeed);
      for (const d of devFor()) send(m, 0, 0, { t: 'sbSetDev', key: d.key, value: d.value });
      for (const [sp, team, x, y] of c.spawns) send(m, 0, 0, { t: 'sbSpawn', species: sp, team, x, y });
      m.step();
      const w = m.world, all = [...w.squads], ids = (team: number) => all.filter((q) => q.team === team).map((q) => q.id);
      if (c.tough) for (const q of all) send(m, 1, 0, { t: 'sbTough', squad: q.id });
      for (const [t, player, cmd] of c.orders(ids, all)) send(m, t, player, cmd);
      return m;
    },
  }));
}

// ---------------------------------------------------------------- run

export interface Result { id: string; family: string; hits: Record<string, number>; values: ReturnType<Watch['values']>; det?: string }

/** Runs one scenario, watching every tick; with det, a second time with every command through JSON, comparing hashes. */
export function runScenario(sc: Scenario, det = false): { result: Result; samples: Hit[] } {
  const m = sc.setup(makeSend(false));
  const watch = new Watch(() => m.world, sc.id);
  const hashes: string[] = [];
  for (let t = 0; t < sc.ticks; t++) {
    const a = performance.now();
    m.step();
    watch.check(performance.now() - a);
    m.world.events.length = 0;
    if (det && t % 100 === 99) hashes.push(hashWorld(m.world));
  }
  watch.leaks();
  let same: string | undefined;
  if (det) {
    const m2 = sc.setup(makeSend(true));
    let bad = -1;
    for (let t = 0; t < sc.ticks; t++) { m2.step(); m2.world.events.length = 0; if (t % 100 === 99 && hashWorld(m2.world) !== hashes[(t - 99) / 100] && bad < 0) bad = t; }
    same = bad < 0 ? 'same' : `differs at tick ${bad}`;
    if (bad >= 0) watch.hit('determinism', bad, 'two runs of the same commands differ');
  }
  return { result: { id: sc.id, family: sc.family, hits: Object.fromEntries(watch.hits), values: watch.values(), det: same }, samples: watch.samples };
}
