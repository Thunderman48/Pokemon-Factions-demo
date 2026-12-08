// Combat rules: wiki/Combat.md (placeholder numbers in src/data/combat.json) and the owner's answers (2026-12-07).
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { attackDamage, damageTaken, TICK_RATE, type World } from '../src/sim/world';

/** A flat open 40 × 40 field (all walkable, level 0). */
function field(level?: (i: number, j: number) => number): SceneDef {
  const m = new GameMap(40);
  if (level) for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) m.level[m.idx(i, j)] = level(i, j);
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 20, y: 20 } };
}
const run = (m: Match, seconds: number) => { for (let k = 0; k < seconds * TICK_RATE; k++) m.step(); };
let seq = 0;
const cmd = (m: Match, player: number, c: Parameters<Match['schedule']>[0]['c']) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);

describe('damage numbers (wiki/Combat.md placeholders)', () => {
  test('Attack 50 → a normal attack does 10; Defense 25 → it lands for 8', () => {
    expect(attackDamage(DATA.combat.attack)).toBe(10);
    expect(damageTaken(10, DATA.combat.defense)).toBe(8);
  });
});

describe('fights', () => {
  // Combat.md says "about 12 seconds", which is 400 HP ÷ 32 damage a second with all four members attacking
  // to the end. With members fainting one by one (also Combat.md) the damage falls as the fight goes on:
  // 100/32 + 100/24 + 100/16 + 100/8 ≈ 26 s. Reported to the owner (balance is theirs); this checks the rules.
  test('two identical full squads of 4: about 26 s with members fainting (Combat.md estimate: 12 s)', () => {
    const m = new Match(field(), 1);
    const a = spawn(m.world, 'zigzagoon', 0, 18, 20), b = spawn(m.world, 'zigzagoon', 1, 21, 20);
    let t = 0;
    while (m.world.squadById.has(a.id) && m.world.squadById.has(b.id) && t < 60 * TICK_RATE) { m.step(); t++; }
    const seconds = t / TICK_RATE;
    console.log(`4 v 4 fight: ${seconds.toFixed(1)} s`);
    expect(seconds).toBeGreaterThan(22);
    expect(seconds).toBeLessThan(30);
  });

  test('members faint one by one as HP passes each member line; the one hit goes first', () => {
    const m = new Match(field(), 2);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    expect(s.members.length).toBe(4);
    const hit = s.members[2];
    m.world.damage(s, 150, hit.id, hit.x, hit.y);
    expect(s.hp).toBe(250);
    expect(s.members.length).toBe(3);
    expect(s.members.includes(hit)).toBe(false);
    m.world.damage(s, 250, 0, 10, 10);
    expect(m.world.squadById.has(s.id)).toBe(false);
  });

  test('healing past a member line brings a member back at the squad centre', () => {
    const m = new Match(field(), 3);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 250, 0, 10, 10);
    expect(s.members.length).toBe(2);
    m.world.heal(s, 120);
    expect(s.members.length).toBe(3);
    const back = s.members[s.members.length - 1];
    expect([back.x, back.y]).toEqual([s.x, s.y]);
    expect(m.world.events.some((e) => e.t === 'sendOut')).toBe(true);
  });

  test('area damage hits each squad once, however many members are inside', () => {
    const m = new Match(field(), 4);
    const s = spawn(m.world, 'eevee', 1, 10, 10);
    m.world.blast(10, 10, 3, 100);
    expect(s.hp).toBe(300);
  });

  test('a ranged squad hits from range with homing bolts; workers cannot attack', () => {
    const m = new Match(field(), 5);
    const p = spawn(m.world, 'porygon', 0, 10, 10), e = spawn(m.world, 'bidoof', 1, 14, 10);
    const w = spawn(m.world, 'bidoof', 0, 10, 30);
    cmd(m, 0, { t: 'attack', squads: [p.id, w.id], target: e.id });
    let sawBolt = false;
    for (let k = 0; k < 3 * TICK_RATE; k++) { m.step(); if (m.world.projectiles.length) sawBolt = true; }
    expect(sawBolt).toBe(true);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(w.order).toBeNull(); // a worker can't take an attack order
  });
});

describe('auto-attack', () => {
  test('idle squads fight enemies they can see; fighters are chosen before workers', () => {
    const m = new Match(field(), 6);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    const worker = spawn(m.world, 'bidoof', 1, 13, 10);
    const fighter = spawn(m.world, 'rattata', 1, 16, 10);
    m.step();
    expect(a.engaged).toBe(fighter.id);
    expect(worker.engaged).toBe(0);
  });

  test('high ground: squads do not acquire enemies up a cliff', () => {
    const m = new Match(field((i) => (i >= 20 ? 1 : 0)), 7);
    const low = spawn(m.world, 'eevee', 0, 17, 10), high = spawn(m.world, 'eevee', 1, 22, 10);
    m.step();
    expect(low.engaged).toBe(0); // can't see up
    expect(high.engaged).toBe(low.id); // can see down
  });

  test('a move order ignores enemies; attack-move fights them', () => {
    const m = new Match(field(), 8);
    const a = spawn(m.world, 'eevee', 0, 5, 10), b = spawn(m.world, 'eevee', 0, 5, 14);
    spawn(m.world, 'rattata', 1, 12, 12);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 30, y: 10 });
    cmd(m, 0, { t: 'attackMove', squads: [b.id], x: 30, y: 14 });
    run(m, 1);
    expect(a.engaged).toBe(0);
    expect(b.engaged).not.toBe(0);
  });

  test('hold position never moves', () => {
    const m = new Match(field(), 9);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    spawn(m.world, 'rattata', 1, 15, 10);
    cmd(m, 0, { t: 'hold', squads: [a.id] });
    const x = a.x, y = a.y;
    run(m, 3);
    expect([a.x, a.y]).toEqual([x, y]);
  });

  test('box attack takes the nearest boxed enemy first, then stops when the box is clear', () => {
    const m = new Match(field(), 10);
    const a = spawn(m.world, 'kangaskhan', 0, 10, 10);
    const near = spawn(m.world, 'bidoof', 1, 13, 10), far = spawn(m.world, 'bidoof', 1, 16, 10);
    cmd(m, 0, { t: 'attackList', squads: [a.id], targets: [far.id, near.id] });
    m.step();
    expect(a.engaged).toBe(near.id);
    run(m, 60);
    expect(m.world.squadById.has(near.id) || m.world.squadById.has(far.id)).toBe(false);
    expect(a.order).toBeNull();
  });
});

describe('reinforce (owner, 2026-12-07)', () => {
  test('one press heals 10% of max HP once, after 5 s', () => {
    const m = new Match(field(), 11);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 200, 0, 10, 10);
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    run(m, 4.9);
    expect(s.hp).toBe(200);
    run(m, 0.2);
    expect(s.hp).toBe(240);
    run(m, 10);
    expect(s.hp).toBe(240);
  });

  test('the toggle heals every 5 s until full HP, then turns itself off; one press turns it off', () => {
    const m = new Match(field(), 12);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 300, 0, 10, 10);
    cmd(m, 0, { t: 'reinforceToggle', squads: [s.id] });
    run(m, 5.1);
    expect(s.hp).toBe(140);
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    m.step();
    expect(s.reinforceToggle).toBe(false);
    cmd(m, 0, { t: 'reinforceToggle', squads: [s.id] });
    run(m, 40);
    expect(s.hp).toBe(400);
    expect(s.members.length).toBe(4);
    expect(s.reinforceToggle).toBe(false);
  });
});
