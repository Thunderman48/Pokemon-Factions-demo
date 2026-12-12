// The lockstep foundation: the same seed and the same commands must give exactly the same game, every time,
// including after the commands go through JSON (as they will over the network).
import { describe, expect, test } from 'vitest';
import type { Command } from '../src/sim/commands';
import { diffDumps, dumpWorld, hashWorld } from '../src/sim/hash';
import { Match } from '../src/sim/match';
import { buildScene, ENEMY, PLAYER } from '../src/sim/scene';
import { squadSize as squadSizeOf } from '../src/data';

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
  let most = 0;
  for (let t = 1; t <= ticks; t++) {
    m.step();
    most = Math.max(most, m.world.squads.length);
    if (checkpoints.includes(t)) hashes.push(hashWorld(m.world));
  }
  return { m, hashes, most };
}

// these run long games of 100+ squads twice each (army movement, owner 2026-12-11), so they get more time
describe('determinism', { timeout: 20000 }, () => {
  const points = [1, 50, 200, 400, 800, 1200];

  test('same seed and commands give the same state at every checkpoint', () => {
    const a = run(12345, script, 1200, points);
    const b = run(12345, script, 1200, points);
    expect(a.hashes).toEqual(b.hashes);
    expect(diffDumps(dumpWorld(a.m.world), dumpWorld(b.m.world))).toBeNull();
    expect(a.most).toBeGreaterThan(100); // the 100-squad stress spawn happened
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

  /** A fight with every Phase 2 order and sandbox tool, on both sides (crits on, so the RNG is used too). */
  function combatScript(m: Match): Command[] {
    const w = m.world;
    const p = scene.map.play;
    const cx = p.x0 + 24, cy = p.y0 + 30;
    let seq = 0;
    const at = (tick: number, player: number, c: Command['c']): Command => ({ tick, player, seq: seq++, c });
    // squads placed by the sandbox get the next ids in order, so the script can name them ahead
    const n = w.nextId;
    const ids = (k0: number, count: number, perSquad: number[]) => {
      let id = n;
      const out: number[] = [];
      for (let k = 0; k < k0 + count; k++) { if (k >= k0) out.push(id); id += 1 + perSquad[k]; }
      return out;
    };
    const species = ['eevee', 'porygon', 'kangaskhan', 'rattata', 'zigzagoon', 'porygon'];
    const sizes = species.map((sp) => squadSizeOf(sp));
    const blue = ids(0, 3, sizes), red = ids(3, 3, sizes);
    return [
      at(1, PLAYER, { t: 'sbSpawn', species: species[0], team: PLAYER, x: cx, y: cy }),
      at(1, PLAYER, { t: 'sbSpawn', species: species[1], team: PLAYER, x: cx + 1.5, y: cy }),
      at(1, PLAYER, { t: 'sbSpawn', species: species[2], team: PLAYER, x: cx + 3, y: cy }),
      at(1, ENEMY, { t: 'sbSpawn', species: species[3], team: ENEMY, x: cx, y: cy + 12 }),
      at(1, ENEMY, { t: 'sbSpawn', species: species[4], team: ENEMY, x: cx + 2, y: cy + 12 }),
      at(1, ENEMY, { t: 'sbSpawn', species: species[5], team: ENEMY, x: cx + 4, y: cy + 12 }),
      at(2, PLAYER, { t: 'sbSetRes', team: PLAYER, res: [300, 200, 1] }),
      at(2, ENEMY, { t: 'sbSetTier', team: ENEMY, tier: 4 }),
      at(10, PLAYER, { t: 'attackMove', squads: blue.slice(0, 2), x: cx + 1, y: cy + 10 }),
      at(10, PLAYER, { t: 'patrol', squads: [blue[2]], x: cx + 3, y: cy + 8 }),
      at(12, ENEMY, { t: 'hold', squads: red.slice(0, 2) }),
      at(12, ENEMY, { t: 'attackList', squads: [red[2]], targets: blue }),
      at(60, PLAYER, { t: 'reinforce', squads: [blue[0]] }),
      at(61, PLAYER, { t: 'reinforceToggle', squads: [blue[1]] }),
      at(80, ENEMY, { t: 'sbDamage', squad: blue[2], fraction: 0.25 }),
      at(90, PLAYER, { t: 'sbBlast', x: cx + 2, y: cy + 11 }),
      at(120, ENEMY, { t: 'sbHeal', squad: red[0], fraction: 1 }),
      at(150, PLAYER, { t: 'sbSetDev', key: 'squadSet', value: '5-3-1-1' }),
      at(151, ENEMY, { t: 'sbSetDev', key: 'reviveCooldownSec', value: 2 }),
      at(152, PLAYER, { t: 'sbSetDev', key: 'memberSpacing', value: 0.6 }),
      at(40, PLAYER, { t: 'sbSetDev', key: 'duelStyle', value: 'circle' }),
      at(41, ENEMY, { t: 'sbSetDev', key: 'cohesion', value: 'herd' }),
      at(42, PLAYER, { t: 'sbSetDev', key: 'treeSpeed', value: 0.5 }),
      at(43, ENEMY, { t: 'sbSetDev', key: 'forestSight', value: 3 }),
      at(44, PLAYER, { t: 'sbSetDev', key: 'trunkSize', value: 0.35 }),
      at(170, ENEMY, { t: 'sbSetDev', key: 'duelStyle', value: 'line' }),
      at(171, PLAYER, { t: 'sbSetDev', key: 'cohesion', value: 'area' }),
      at(200, ENEMY, { t: 'sbSetDev', key: 'squadSet', value: 'all15' }),
      at(160, PLAYER, { t: 'moveOnly', squads: [blue[0]], x: cx + 6, y: cy }),
      at(300, PLAYER, { t: 'sbReset' }),
      at(310, PLAYER, { t: 'sbSpawn', species: 'porygon', team: PLAYER, x: cx, y: cy }),
    ];
  }

  test('combat, orders and sandbox tools give the same game', () => {
    const go = (cmds: (m: Match) => Command[]) => {
      const m = new Match(scene, 4242);
      m.world.critChance = 0.25;
      for (const c of cmds(m)) m.schedule(c);
      const hashes: string[] = [];
      let faints = 0, hits = 0;
      for (let t = 1; t <= 400; t++) {
        m.step();
        // the ids the script names are the squads the sandbox placed: their orders took
        if (t === 13) expect(['attackMove', 'patrol', 'hold', 'attackList'].map((o) => m.world.squads.some((q) => q.order?.type === o))).toEqual([true, true, true, true]);
        for (const e of m.world.events) { if (e.t === 'faint') faints++; else if (e.t === 'hit') hits++; }
        m.world.events.length = 0;
        if (t % 50 === 0) hashes.push(hashWorld(m.world));
      }
      return { m, hashes, faints, hits };
    };
    const a = go(combatScript);
    const b = go((m) => JSON.parse(JSON.stringify(combatScript(m))) as Command[]);
    expect(b.hashes).toEqual(a.hashes);
    expect(diffDumps(dumpWorld(a.m.world), dumpWorld(b.m.world))).toBeNull();
    // the script really fought (hits and faints happened) before the reset
    expect(a.hits).toBeGreaterThan(10);
    expect(a.faints).toBeGreaterThan(0);
  });

  test('orders for squads of another player are ignored', () => {
    const m = new Match(scene, 5);
    const mine = m.world.squads.find((s) => s.team === PLAYER)!;
    m.schedule({ tick: 0, player: ENEMY, seq: 0, c: { t: 'move', squads: [mine.id], x: 10, y: 10 } });
    m.step();
    expect(mine.order).toBeNull();
  });
});
