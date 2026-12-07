// The lockstep foundation: the same seed and the same commands must give exactly the same game, every time,
// including after the commands go through JSON (as they will over the network).
import { describe, expect, test } from 'vitest';
import type { Command } from '../src/sim/commands';
import { diffDumps, dumpWorld, hashWorld } from '../src/sim/hash';
import { Match } from '../src/sim/match';
import { buildScene, ENEMY, PLAYER } from '../src/sim/scene';

const scene = buildScene();

/** A scripted session: moves, attacks, stops and a 100-squad stress spawn, by both players. */
function script(m: Match): Command[] {
  const w = m.world;
  const mine = w.squads.filter((s) => s.team === PLAYER).map((s) => s.id);
  const theirs = w.squads.filter((s) => s.team === ENEMY).map((s) => s.id);
  const p = scene.map.play;
  let seq = 0;
  const at = (tick: number, player: number, c: Command['c']): Command => ({ tick, player, seq: seq++, c });
  return [
    at(5, PLAYER, { t: 'move', squads: mine, x: p.x0 + 30.5, y: p.y0 + 40.25 }),
    at(5, ENEMY, { t: 'move', squads: theirs, x: p.x0 + 34, y: p.y0 + 44 }),
    at(40, PLAYER, { t: 'spawnMany', count: 100 }),
    at(200, PLAYER, { t: 'attack', squads: mine.slice(0, 2), target: theirs[0] }),
    at(260, PLAYER, { t: 'move', squads: mine.slice(2), x: p.x0 + 12, y: p.y0 + 20 }),
    at(400, ENEMY, { t: 'attack', squads: theirs, target: mine[0] }),
    at(600, PLAYER, { t: 'stop', squads: mine }),
    // an order for the other player's squads is ignored, not applied
    at(650, ENEMY, { t: 'stop', squads: mine }),
  ];
}

function run(seed: number, cmds: (m: Match) => Command[], ticks: number, checkpoints: number[]) {
  const m = new Match(scene, seed);
  for (const c of cmds(m)) m.schedule(c);
  const hashes: string[] = [];
  for (let t = 1; t <= ticks; t++) {
    m.step();
    if (checkpoints.includes(t)) hashes.push(hashWorld(m.world));
  }
  return { m, hashes };
}

describe('determinism', () => {
  const points = [1, 50, 200, 400, 800, 1200];

  test('same seed and commands give the same state at every checkpoint', () => {
    const a = run(12345, script, 1200, points);
    const b = run(12345, script, 1200, points);
    expect(a.hashes).toEqual(b.hashes);
    expect(diffDumps(dumpWorld(a.m.world), dumpWorld(b.m.world))).toBeNull();
    expect(a.m.world.squads.length).toBeGreaterThan(100);
  });

  test('commands sent through JSON give the same game', () => {
    const a = run(777, script, 1200, points);
    const viaJson = (m: Match) => JSON.parse(JSON.stringify(script(m))) as Command[];
    const b = run(777, viaJson, 1200, points);
    expect(b.hashes).toEqual(a.hashes);
  });

  test('a different seed or a different command changes the game', () => {
    const a = run(1, script, 600, [600]);
    const b = run(2, script, 600, [600]);
    expect(a.hashes).not.toEqual(b.hashes);
    const changed = (m: Match) => script(m).map((c, k) => (k === 0 && c.c.t === 'move' ? { ...c, c: { ...c.c, x: c.c.x + 1 } } : c));
    const c = run(1, changed, 600, [600]);
    expect(c.hashes).not.toEqual(a.hashes);
  });

  test('orders for squads of another player are ignored', () => {
    const m = new Match(scene, 5);
    const mine = m.world.squads.find((s) => s.team === PLAYER)!;
    m.schedule({ tick: 0, player: ENEMY, seq: 0, c: { t: 'move', squads: [mine.id], x: 10, y: 10 } });
    m.step();
    expect(mine.order).toBeNull();
  });
});
