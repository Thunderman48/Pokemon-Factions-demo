// Safety recall (owner, 2026-12-12): a member more than 8 tiles' walk from its squad's centre walks back; if it is
// still that far after 5 s, it is recalled into its Poké Ball and sent out at its place in the squad.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { TICK_RATE } from '../src/sim/world';

const E = DATA.engine;
/** Open field; with `island`, a walled-off pocket (30..33, 30..33) nothing can walk out of. */
function field(island = false): SceneDef {
  const m = new GameMap(48);
  if (island) for (let k = 28; k <= 35; k++) for (const [i, j] of [[k, 28], [k, 35], [28, k], [35, k]]) m.ground[m.idx(i, j)] = 7;
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 10, y: 10 } };
}

describe('safety recall (owner, 2026-12-12)', () => {
  test('a member 9 tiles away walks back before it is recalled', () => {
    const m = new Match(field(), 1);
    const sq = m.world.addSquad('zigzagoon', 0, 10.5, 10.5);
    const mem = sq.members[sq.members.length - 1]; // a follower (the first is the leader: the squad's position)
    mem.x = 19.6; mem.y = 10.5;
    m.step();
    expect(mem.farTicks).toBeGreaterThan(0);
    for (let k = 0; k < 4 * TICK_RATE; k++) m.step();
    expect(m.world.memberById.get(mem.id)).toBe(mem);
    expect(mem.farTicks).toBe(0);
    expect(Math.hypot(mem.x - sq.x, mem.y - sq.y)).toBeLessThan(2);
  });

  test('one that can\'t get back is recalled after 5 s and sent out at its place, with the squad\'s HP unchanged', () => {
    const m = new Match(field(true), 1);
    const sq = m.world.addSquad('zigzagoon', 0, 10.5, 10.5);
    const count = sq.members.length, hp = sq.hp;
    const mem = sq.members[sq.members.length - 1], slot = mem.slot;
    mem.x = 31.5; mem.y = 31.5;
    const recallAt = Math.round(E.recallAfterSec * TICK_RATE);
    for (let k = 0; k < recallAt - 1; k++) m.step();
    expect(m.world.memberById.get(mem.id)).toBe(mem);
    m.step();
    expect(m.world.memberById.has(mem.id)).toBe(false);
    expect(sq.members.length).toBe(count - 1);
    expect(sq.away.length).toBe(1);
    expect(m.world.events.some((e) => e.t === 'recallFar' && e.memberId === mem.id)).toBe(true);
    for (let k = 0; k < Math.round(E.recallFarSec * TICK_RATE); k++) m.step();
    expect(sq.members.length).toBe(count);
    expect(sq.away.length).toBe(0);
    const back = sq.members.find((q) => q.slot === slot)!;
    expect(Math.hypot(back.x - sq.x, back.y - sq.y)).toBeLessThan(2);
    expect(sq.hp).toBe(hp);
  });

  test('damage while it is in its ball takes the members on the field first', () => {
    const m = new Match(field(true), 1);
    const sq = m.world.addSquad('zigzagoon', 0, 10.5, 10.5);
    sq.members[sq.members.length - 1].x = 31.5; sq.members[sq.members.length - 1].y = 31.5;
    for (let k = 0; k < Math.round(E.recallAfterSec * TICK_RATE); k++) m.step();
    expect(sq.away.length).toBe(1);
    const before = sq.members.length;
    m.world.damage(sq, DATA.combat.memberHp, sq.members[0].id, sq.x, sq.y);
    expect(sq.members.length).toBe(before - 1);
    expect(sq.away.length).toBe(1);
  });
});
