// Movement remake (owner, 2026-12-12), after real RTS games: Pokémon bodies that stop and stay stopped, push
// order with step-aside-and-return, squads as Company of Heroes formations round a real leader, group moves, and
// melee as two battle lines of 1v1 pairs with attack room round each Pokémon.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { offsets, turn, type Layout } from '../src/sim/move/shapes';
import { slotCount } from '../src/sim/move/melee';
import { TICK_RATE, type Member, type Squad, type World } from '../src/sim/world';

const E = DATA.engine;
/** A flat open field; `walls`: blocked tiles. */
function field(n = 64, walls: [number, number][] = []): SceneDef {
  const m = new GameMap(n);
  for (const [i, j] of walls) m.ground[m.idx(i, j)] = 7;
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: n / 2, y: n / 2 } };
}
const run = (m: Match, seconds: number, each?: () => void) => { for (let k = 0; k < seconds * TICK_RATE; k++) { m.step(); each?.(); } };
let seq = 0;
const cmd = (m: Match, player: number, c: Parameters<Match['schedule']>[0]['c']) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);
const settled = (w: World) => w.squads.every((q) => !q.path.length) && w.members.every((q) => q.mode === 'idle');
const hard = (w: World) => 2 * w.dev.memberSpacing * E.bodyHardShare;

/** Watches every Pokémon for `seconds`: total movement and direction reversals. */
function watch(m: Match, seconds: number) {
  let moved = 0, flips = 0;
  const last = new Map<number, [number, number]>();
  run(m, seconds, () => {
    for (const q of m.world.members) {
      const d: [number, number] = [q.x - q.px, q.y - q.py];
      moved += Math.hypot(...d);
      const p = last.get(q.id);
      if (p && Math.hypot(...p) > 0.004 && Math.hypot(...d) > 0.004 && p[0] * d[0] + p[1] * d[1] < 0) flips++;
      last.set(q.id, d);
    }
  });
  return { moved, flips };
}

describe('bodies: stop and stay stopped (no twitching)', () => {
  for (const g of ['coh', 'sc2'] as const) {
    test(`${g}: 40 squads moved together settle, then nothing moves or rocks`, () => {
      const m = new Match(field(96), 1);
      cmd(m, 0, { t: 'sbSetDev', key: 'groupPlace', value: g });
      m.step();
      const kinds = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'porygon'];
      Array.from({ length: 40 }, (_, k) => spawn(m.world, kinds[k % 5], 0, 18 + (k % 8) * 1.6, 20 + Math.floor(k / 8) * 1.6));
      run(m, 2);
      cmd(m, 0, { t: 'move', squads: m.world.squads.map((q) => q.id), x: 50, y: 56 });
      run(m, 1);
      let t = 0;
      while (!settled(m.world) && t++ < 40 * TICK_RATE) m.step();
      expect(settled(m.world)).toBe(true);
      const after = watch(m, 3);
      expect(after.moved).toBe(0);
      expect(after.flips).toBe(0);
    });
  }

  test('no two Pokémon ever much closer than the hard bodies, in a 20 v 20 clash (charges included)', () => {
    const m = new Match(field(64), 2);
    const w = m.world;
    const melee = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan'];
    const a: Squad[] = [], b: Squad[] = [];
    for (let k = 0; k < 20; k++) {
      a.push(spawn(w, melee[k % 4], 0, 12 + (k % 10) * 3, 20 + Math.floor(k / 10) * 3));
      b.push(spawn(w, melee[(k + 1) % 4], 1, 12 + (k % 10) * 3, 34 + Math.floor(k / 10) * 3));
    }
    for (const s of [...a, ...b]) s.hp = s.maxHp = 1e6;
    cmd(m, 0, { t: 'attackMove', squads: a.map((q) => q.id), x: 26, y: 40 });
    cmd(m, 1, { t: 'attackMove', squads: b.map((q) => q.id), x: 26, y: 18 });
    let closest = Infinity;
    run(m, 10, () => {
      for (let i = 0; i < w.members.length; i++) for (let j = i + 1; j < w.members.length; j++) {
        const p = w.members[i], q = w.members[j];
        closest = Math.min(closest, Math.hypot(p.x - q.x, p.y - q.y));
      }
    });
    // the hard bodies may give a little in the crush of a charge (three collision passes a tick), never more than 20%
    expect(closest).toBeGreaterThan(hard(w) * 0.8);
  });
});

describe('formations (Company of Heroes: a real leader, followers in shape)', () => {
  const shapes: [string, Layout][] = [['wedge', 'wedge'], ['line', 'line'], ['column', 'column'], ['loose', 'loose']];
  for (const [shape, layout] of shapes) {
    test(`${shape}: walking in the open, each follower keeps near its place beside the leader`, () => {
      const m = new Match(field(96), 3);
      cmd(m, 0, { t: 'sbSetDev', key: 'shape', value: shape });
      m.step();
      const sq = spawn(m.world, 'zigzagoon', 0, 20, 48);
      run(m, 1);
      cmd(m, 0, { t: 'move', squads: [sq.id], x: 80, y: 48 });
      run(m, 4);
      expect(sq.path.length).toBeGreaterThan(0);
      const ranked = [...sq.members].sort((p, q) => p.slot - q.slot);
      const offs = offsets(layout, ranked.length, m.world.dev.memberSpacing);
      ranked.forEach((q, k) => {
        const [ox, oy] = turn(offs[k], sq.fx, sq.fy);
        expect(Math.hypot(q.x - (sq.x + ox), q.y - (sq.y + oy))).toBeLessThan(E.leaderWaitTiles);
      });
    });
  }

  test('the squad is where its leader is, and the shape squeezes through a one-tile gap without stopping', () => {
    // a wall across x = 30 with a one-tile gap at y = 32
    const walls: [number, number][] = [];
    for (let j = 0; j < 64; j++) if (j !== 32) walls.push([30, j]);
    const m = new Match(field(64, walls), 4);
    const sq = spawn(m.world, 'kangaskhan', 0, 22, 32.5);
    expect(sq.x).toBe(sq.members.find((q) => q.slot === 0)!.x);
    cmd(m, 0, { t: 'move', squads: [sq.id], x: 40, y: 32.5 });
    let still = 0, worst = 0;
    run(m, 12, () => {
      if (!sq.path.length) return;
      const lead = m.world.memberById.get(sq.leaderId)!;
      still = Math.hypot(lead.x - lead.px, lead.y - lead.py) < 0.005 ? still + 1 : 0;
      worst = Math.max(worst, still);
    });
    expect(sq.path.length).toBe(0);
    expect(worst).toBeLessThan(TICK_RATE);
    for (const q of sq.members) expect(q.x).toBeGreaterThan(31);
  });

  test('destination spots are reserved: two squads sent to one point stand apart, never on each other', () => {
    const m = new Match(field(64), 5);
    const a = spawn(m.world, 'zigzagoon', 0, 20, 20), b = spawn(m.world, 'zigzagoon', 0, 20, 40);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 32, y: 30 });
    cmd(m, 0, { t: 'move', squads: [b.id], x: 32, y: 30 });
    run(m, 12);
    const all = [...a.members, ...b.members];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++)
      expect(Math.hypot(all[i].spotX - all[j].spotX, all[i].spotY - all[j].spotY)).toBeGreaterThan(m.world.dev.memberSpacing * E.spotGapShare * 0.99);
  });
});

describe('push order: step aside and come back (StarCraft II)', () => {
  test('a walker crosses a line of idle allies: they step aside, then return to their spots', () => {
    const m = new Match(field(64), 6);
    const w = m.world;
    const line = [0, 1, 2, 3, 4].map((k) => spawn(w, 'snorlax', 0, 30, 22 + k * 1.2));
    run(m, 3);
    const spots = new Map(line.flatMap((s) => s.members).map((q) => [q.id, [q.spotX, q.spotY]]));
    const walker = spawn(w, 'eevee', 0, 22, 24.5);
    run(m, 1);
    cmd(m, 0, { t: 'move', squads: [walker.id], x: 38, y: 24.5 });
    let yielded = 0;
    run(m, 10, () => { for (const s of line) for (const q of s.members) if (q.mode === 'yield') yielded++; });
    expect(yielded).toBeGreaterThan(0);
    expect(Math.hypot(walker.x - 38, walker.y - 24.5)).toBeLessThan(1);
    for (const s of line) for (const q of s.members) {
      const [sx, sy] = spots.get(q.id)!;
      expect(Math.hypot(q.x - sx, q.y - sy)).toBeLessThan(E.restartTiles);
    }
  });

  test('Hold Position and enemies are never pushed: the walker goes round them', () => {
    const m = new Match(field(64), 7);
    const w = m.world;
    // the enemy is a worker (it can't attack, so it stands): it blocks, but isn't pushed
    const hold = spawn(w, 'snorlax', 0, 30, 24), foe = spawn(w, 'bidoof', 1, 30, 27);
    cmd(m, 0, { t: 'hold', squads: [hold.id] });
    run(m, 2);
    const at = new Map([...hold.members, ...foe.members].map((q) => [q.id, [q.x, q.y]]));
    const walker = spawn(w, 'eevee', 0, 22, 24);
    cmd(m, 0, { t: 'moveOnly', squads: [walker.id], x: 38, y: 24 });
    run(m, 10);
    expect(Math.hypot(walker.x - 38, walker.y - 24)).toBeLessThan(1);
    for (const q of [...hold.members, ...foe.members]) {
      const [x, y] = at.get(q.id)!;
      expect(Math.hypot(q.x - x, q.y - y)).toBeLessThan(0.05);
    }
  });
});

describe('group moves', () => {
  const block = (m: Match) => {
    const kinds = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan'];
    return Array.from({ length: 12 }, (_, k) => spawn(m.world, kinds[k % 4], 0, 14 + (k % 4) * 2.5, 14 + Math.floor(k / 4) * 2.5));
  };

  test('Company of Heroes rows: squads keep their order (no crossing); every Pokémon on its reserved spot', () => {
    const m = new Match(field(96), 8);
    const sq = block(m);
    run(m, 2);
    // across the move direction (1, 1): x − y. A pair counts as crossed if their order across flipped, among pairs
    // that started more than 1.5 tiles apart across (closer ones have no real order)
    const across = (q: Squad) => (q.x - q.y) / Math.SQRT2;
    const before = new Map(sq.map((q) => [q.id, across(q)]));
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 60, y: 60 });
    run(m, 30);
    expect(settled(m.world)).toBe(true);
    let inv = 0, pairs = 0;
    for (let a = 0; a < sq.length; a++) for (let b = a + 1; b < sq.length; b++) {
      const d0 = before.get(sq[a].id)! - before.get(sq[b].id)!;
      if (Math.abs(d0) <= 1.5) continue;
      pairs++;
      const d1 = across(sq[a]) - across(sq[b]);
      // flipped: on the other side by more than half a tile (the same column is no crossing)
      if (Math.sign(d0) !== Math.sign(d1) && Math.abs(d1) > 0.5) inv++;
    }
    expect(pairs).toBeGreaterThan(30);
    expect(inv).toBe(0);
    for (const q of m.world.members) expect(Math.hypot(q.x - q.spotX, q.y - q.spotY)).toBeLessThan(0.5);
  });

  test('StarCraft II: a spread group sent outside its box keeps its shape; a tight group packs round the click', () => {
    const m = new Match(field(96), 9);
    cmd(m, 0, { t: 'sbSetDev', key: 'groupPlace', value: 'sc2' });
    m.step();
    const a = spawn(m.world, 'eevee', 0, 10, 10), b = spawn(m.world, 'eevee', 0, 22, 10), c = spawn(m.world, 'eevee', 0, 16, 18);
    run(m, 2);
    cmd(m, 0, { t: 'move', squads: [a.id, b.id, c.id], x: 60, y: 60 });
    run(m, 30);
    expect(b.x - a.x).toBeGreaterThan(8);
    expect(c.y - a.y).toBeGreaterThan(4);
    const t = block(m);
    run(m, 2);
    cmd(m, 0, { t: 'move', squads: t.map((q) => q.id), x: 70, y: 30 });
    run(m, 30);
    for (const s of t) expect(Math.hypot(s.x - 70, s.y - 30)).toBeLessThan(10);
  });
});

describe('melee: battle lines of 1v1 pairs, room round each Pokémon', () => {
  const mutual = (w: World, sq: Squad) => sq.members.filter((a) => { const t = w.memberById.get(a.targetId); return t && t.targetId === a.id; });

  test('4 v 4: four pairs on two straight facing lines, kept until one faints', () => {
    const m = new Match(field(), 10);
    const w = m.world;
    const a = spawn(w, 'eevee', 0, 20, 20), b = spawn(w, 'rattata', 1, 20, 26);
    a.hp = a.maxHp = b.hp = b.maxHp = 1e6;
    run(m, 4);
    const pairs = mutual(w, a);
    expect(pairs.length).toBe(4);
    const partners = new Map(pairs.map((p) => [p.id, p.targetId]));
    // each squad stands in a row across the way between the two: under 0.4 tiles deep
    for (const sq of [a, b]) {
      const ux = b.x - a.x, uy = b.y - a.y, l = Math.hypot(ux, uy);
      const along = sq.members.map((q) => (q.x * ux + q.y * uy) / l);
      expect(Math.max(...along) - Math.min(...along)).toBeLessThan(0.4);
    }
    run(m, 4);
    for (const p of a.members) expect(p.targetId).toBe(partners.get(p.id));
  });

  test('4 v 2: both enemies are fought; nobody has more attackers than its attack room', () => {
    const m = new Match(field(), 11);
    const w = m.world;
    const a = spawn(w, 'eevee', 0, 20, 20), b = spawn(w, 'kangaskhan', 1, 20, 26);
    a.hp = a.maxHp = b.hp = b.maxHp = 1e6;
    run(m, 4);
    for (const e of b.members) expect(a.members.some((q) => q.targetId === e.id && !q.waiting)).toBe(true);
    for (const e of b.members) expect(a.members.filter((q) => q.targetId === e.id && !q.waiting).length).toBeLessThanOrEqual(slotCount());
  });

  test('with no room left, extras wait behind their line; they step in when a spot frees', () => {
    const m = new Match(field(), 12);
    const w = m.world;
    cmd(m, 0, { t: 'sbSetDev', key: 'squadSet', value: 'all15' });
    m.step();
    const a = spawn(w, 'eevee', 0, 20, 21), b = spawn(w, 'snorlax', 1, 20, 26);
    // one enemy Pokémon that doesn't go down
    w.damage(b, (b.members.length - 1) * DATA.combat.memberHp, b.members[1].id, 0, 0);
    b.size = 1; b.hp = b.maxHp = 1e6; a.hp = a.maxHp = 1e6;
    run(m, 5);
    const e = b.members[0];
    const on = a.members.filter((q) => q.targetId === e.id && !q.waiting);
    const waiting = a.members.filter((q) => q.waiting);
    expect(on.length).toBe(slotCount());
    expect(waiting.length).toBe(a.members.length - slotCount());
    const far = (l: Member[]) => l.reduce((s, q) => s + Math.hypot(q.x - e.x, q.y - e.y), 0) / l.length;
    expect(far(waiting)).toBeGreaterThan(far(on));
    // a fighter faints: a waiter steps in
    w.damage(a, DATA.combat.memberHp * 0 + 0, 0, 0, 0);
    const gone = on[0];
    a.hp = a.members.length * DATA.combat.memberHp; a.maxHp = a.hp;
    w.damage(a, DATA.combat.memberHp, gone.id, gone.x, gone.y);
    run(m, 1);
    expect(a.members.filter((q) => q.targetId === e.id && !q.waiting).length).toBe(slotCount());
  });
});
