// Shift-queue (owner, 2026-12-23, after StarCraft II): orders given with Shift wait until the ones before are done; each
// squad goes on as soon as its own step is done; at most 8 wait; a plain order or Stop drops them; queued patrol points
// loop; a queued Hold ends the queue. And the alerts Space jumps to.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { hashWorld } from '../src/sim/hash';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { TICK_RATE, type World } from '../src/sim/world';
import { Alerts } from '../src/ui/alerts';

function field(): SceneDef {
  const m = new GameMap(40);
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 20, y: 20 } };
}
const run = (m: Match, seconds: number) => { for (let k = 0; k < seconds * TICK_RATE; k++) m.step(); };
let seq = 0;
const cmd = (m: Match, player: number, c: Parameters<Match['schedule']>[0]['c']) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);
const near = (sq: { x: number; y: number }, x: number, y: number, r = 1.5) => Math.hypot(sq.x - x, sq.y - y) <= r;

describe('Shift-queue', () => {
  test('a queued move waits for the move before it, then the squad walks on', () => {
    const m = new Match(field(), 1);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 16, y: 8 });
    cmd(m, 0, { t: 'move', squads: [a.id], x: 16, y: 18, queue: true });
    m.step();
    expect(a.order?.type).toBe('move');
    expect(a.queue.length).toBe(1);
    // on the way to the first point it doesn't turn toward the second
    run(m, 1);
    expect(a.y).toBeLessThan(10);
    run(m, 12);
    expect(near(a, 16, 18)).toBe(true);
    expect(a.queue.length).toBe(0);
  });

  test('a squad with nothing to do acts on a queued order at once', () => {
    const m = new Match(field(), 2);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    cmd(m, 0, { t: 'attackMove', squads: [a.id], x: 14, y: 8, queue: true });
    m.step();
    expect(a.order?.type).toBe('attackMove');
    expect(a.queue.length).toBe(0);
  });

  test('each squad goes on as soon as its own step is done (StarCraft II)', () => {
    const m = new Match(field(), 3);
    const nearer = spawn(m.world, 'eevee', 0, 14, 10), farther = spawn(m.world, 'eevee', 0, 4, 30);
    cmd(m, 0, { t: 'move', squads: [nearer.id, farther.id], x: 18, y: 12 });
    cmd(m, 0, { t: 'move', squads: [nearer.id, farther.id], x: 30, y: 4, queue: true });
    run(m, 4);
    // the nearer one has arrived and started its next step while the other is still on its first
    expect(nearer.queue.length).toBe(0);
    expect(farther.queue.length).toBe(1);
  });

  test('at most 8 orders wait; a plain order or Stop drops them', () => {
    const m = new Match(field(), 4);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 30, y: 30 });
    for (let k = 0; k < 12; k++) cmd(m, 0, { t: 'move', squads: [a.id], x: 10 + k, y: 20, queue: true });
    m.step();
    expect(a.queue.length).toBe(DATA.engine.orderQueueMax);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 12, y: 12 });
    m.step();
    expect(a.queue.length).toBe(0);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 20, y: 20, queue: true });
    m.step();
    expect(a.queue.length).toBe(1);
    cmd(m, 0, { t: 'stop', squads: [a.id] });
    m.step();
    expect(a.queue.length).toBe(0);
    expect(a.order).toBe(null);
  });

  test('queued patrol points loop through all of them', () => {
    const m = new Match(field(), 5);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    cmd(m, 0, { t: 'patrol', squads: [a.id], x: 16, y: 8 });
    cmd(m, 0, { t: 'patrol', squads: [a.id], x: 16, y: 16, queue: true });
    cmd(m, 0, { t: 'patrol', squads: [a.id], x: 8, y: 16, queue: true });
    m.step();
    const o = a.order;
    expect(o?.type).toBe('patrol');
    if (o?.type !== 'patrol') return;
    expect(o.pts.length).toBe(4);
    // it visits every corner, and comes back round to the start
    const seen = new Set<number>();
    for (let t = 0; t < 60 * TICK_RATE; t++) {
      m.step();
      o.pts.forEach((p, k) => { if (near(a, p.x, p.y)) seen.add(k); });
      if (seen.size === 4) break;
    }
    expect(seen.size).toBe(4);
  });

  test('a queued Hold starts when the moves before it are done, and nothing after it runs', () => {
    const m = new Match(field(), 6);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 14, y: 8 });
    cmd(m, 0, { t: 'hold', squads: [a.id], queue: true });
    cmd(m, 0, { t: 'move', squads: [a.id], x: 30, y: 30, queue: true });
    m.step();
    expect(a.order?.type).toBe('move');
    run(m, 8);
    expect(a.order?.type).toBe('hold');
    run(m, 5);
    expect(near(a, 14, 8)).toBe(true);
  });

  test('queued attacks wait their turn, and an attack on a squad already gone is skipped', () => {
    const m = new Match(field(), 7);
    const a = spawn(m.world, 'eevee', 0, 8, 8);
    const gone = spawn(m.world, 'rattata', 1, 30, 30), next = spawn(m.world, 'rattata', 1, 30, 8);
    cmd(m, 0, { t: 'move', squads: [a.id], x: 14, y: 8 });
    cmd(m, 0, { t: 'attack', squads: [a.id], target: gone.id, queue: true });
    cmd(m, 0, { t: 'attackList', squads: [a.id], targets: [next.id], queue: true });
    m.step();
    m.world.damage(gone, gone.hp + 1, 0, gone.x, gone.y);
    run(m, 8);
    expect(a.order?.type).toBe('attackList');
  });

  test('the queue is part of the game state (same commands, same hash)', () => {
    const play = () => {
      const m = new Match(field(), 8);
      const a = spawn(m.world, 'eevee', 0, 8, 8);
      m.schedule({ tick: 0, player: 0, seq: 0, c: { t: 'move', squads: [a.id], x: 20, y: 8 } });
      m.schedule({ tick: 0, player: 0, seq: 1, c: { t: 'move', squads: [a.id], x: 20, y: 20, queue: true } });
      run(m, 2);
      return hashWorld(m.world);
    };
    expect(play()).toBe(play());
  });
});

describe('alerts (Space)', () => {
  test('an attacked squad alerts once in a while and place; a fainted squad alerts; Space steps back through 3', () => {
    const m = new Match(field(), 9);
    const w = m.world;
    const mine = spawn(w, 'eevee', 0, 10, 10);
    const al = new Alerts(() => 0);
    const hit = (x: number, y: number) => ({ t: 'hit', squadId: mine.id, memberId: 0, x, y, z: 0, damage: 1, crit: false, attackerId: 0, attackerSpecies: '', ax: 0, ay: 0, az: 0, ranged: false } as const);
    al.update(w, 0);
    al.see(hit(10, 10), w, 0);
    al.see(hit(11, 10), w, 0); // the same place, at once: no new alert
    expect(al.list.length).toBe(1);
    al.see(hit(30, 30), w, 0); // far away: a new one
    expect(al.list.length).toBe(2);
    run(m, DATA.engine.alerts.repeatSec + 1);
    al.see(hit(10, 10), w, 1); // the first place again, after the repeat time
    expect(al.list.length).toBe(3);
    // the squad loses its last Pokémon
    al.update(w, 1);
    w.damage(mine, mine.hp + 1, 0, mine.x, mine.y);
    for (const e of w.events) al.see(e, w, 2);
    w.events.length = 0;
    expect(al.list.at(-1)?.kind).toBe('fainted');
    expect(al.list.length).toBe(DATA.engine.alerts.kept);
    // Space: newest, then the ones before, then round to the newest
    const a1 = al.next(), a2 = al.next(), a3 = al.next(), a4 = al.next();
    expect(a1).toBe(al.list[2]);
    expect(a2).toBe(al.list[1]);
    expect(a3).toBe(al.list[0]);
    expect(a4).toBe(al.list[2]);
  });
});
