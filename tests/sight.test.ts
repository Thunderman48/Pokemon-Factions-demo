// Sight and chasing by walking distance (owner, 2026-12-11): a squad sees what it could walk to within 8 tiles,
// high ground still sees down, looking up it sees 2 tiles onto the cliff, and it picks and chases an enemy on its
// own only when the walk to get it in range (round by the stairs) is within the Dev Mode limit.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { TICK_RATE, type World } from '../src/sim/world';

/** 40 × 40: low ground west of x = 20, a plateau (level 1) east of it, stairs up at x 18–19, y 2–3. */
function plateau(): SceneDef {
  const m = new GameMap(40);
  for (let j = 0; j < 40; j++) for (let i = 20; i < 40; i++) m.level[m.idx(i, j)] = 1;
  m.addRamp({ x0: 18, x1: 19, y0: 2, y1: 3, dir: 'W', high: 1, low: 0, stairs: true });
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 20, y: 20 } };
}
const run = (m: Match, seconds: number) => { for (let k = 0; k < seconds * TICK_RATE; k++) m.step(); };
let seq = 0;
const cmd = (m: Match, c: Parameters<Match['schedule']>[0]['c'], player = 0) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);

describe('sight (owner, 2026-12-11)', () => {
  test('from below: 2 tiles onto the higher ground, not 3; from above: straight down', () => {
    const m = new Match(plateau(), 1);
    const low = spawn(m.world, 'eevee', 0, 17.5, 30.5), high = spawn(m.world, 'eevee', 1, 23.5, 30.5);
    const lf = m.world.sightOf(low), hf = m.world.sightOf(high);
    expect([lf.sees(20, 30), lf.sees(21, 30), lf.sees(22, 30)]).toEqual([true, true, false]);
    expect([hf.sees(19, 30), hf.sees(16, 30)]).toEqual([true, true]);
  });

  test('it sees what it could walk to within 8 tiles, up the stairs too', () => {
    const m = new Match(plateau(), 2);
    const low = spawn(m.world, 'eevee', 0, 17.5, 4.5);
    const f = m.world.sightOf(low);
    // up the stairs and a few tiles onto the plateau: in reach by walking
    expect(f.walk(23, 3)).toBeLessThanOrEqual(DATA.combat.visionTiles);
    expect(f.sees(23, 3)).toBe(true);
    // the plateau beyond 2 tiles past its edge, where the walk is too long
    expect(f.sees(25, 12)).toBe(false);
  });
});

describe('chasing by walking distance (owner, 2026-12-11)', () => {
  test('a melee squad above chases an enemy down the stairs when the walk is in range', () => {
    const m = new Match(plateau(), 3);
    const high = spawn(m.world, 'eevee', 0, 21.5, 5.5), low = spawn(m.world, 'rattata', 1, 17.5, 5.5);
    m.step();
    const w = m.world.walkToReach(high, low);
    expect(w).toBeGreaterThan(1);
    expect(w).toBeLessThanOrEqual(m.world.dev.chaseWalkTiles);
    expect(high.engaged).toBe(low.id);
    const hp = low.hp;
    run(m, 6);
    expect(low.hp).toBeLessThan(hp); // it got down and fought
  });

  test('…and leaves it when the walk round is too long, though it sees it', () => {
    const m = new Match(plateau(), 4);
    const high = spawn(m.world, 'eevee', 0, 21.5, 20.5), low = spawn(m.world, 'bidoof', 1, 18.5, 20.5);
    m.step();
    expect(m.world.canSee(high, low)).toBe(true);
    expect(m.world.walkToReach(high, low)).toBeGreaterThan(m.world.dev.chaseWalkTiles);
    expect(high.engaged).toBe(0);
  });

  test('a squad below goes up the stairs after an enemy it sees on the cliff', () => {
    const m = new Match(plateau(), 5);
    const low = spawn(m.world, 'eevee', 0, 18.5, 6.5), high = spawn(m.world, 'rattata', 1, 21.5, 6.5);
    high.hp = 1e9;
    cmd(m, { t: 'hold', squads: [high.id] }, 1); // it stays up there
    m.step();
    expect(m.world.canSee(low, high)).toBe(true);
    expect(low.engaged).toBe(high.id);
    run(m, 6);
    expect(low.members.some((q) => m.world.map.level[m.world.map.idx(Math.floor(q.x), Math.floor(q.y))] === 1)).toBe(true);
  });

  test('the Dev Mode limit decides: 6 tiles leaves an enemy a 10-tile limit chases', () => {
    const go = (limit: number) => {
      const m = new Match(plateau(), 6);
      cmd(m, { t: 'sbSetDev', key: 'chaseWalkTiles', value: limit });
      m.step();
      const high = spawn(m.world, 'eevee', 0, 21.5, 7.5), low = spawn(m.world, 'rattata', 1, 17.5, 7.5);
      m.step();
      return { w: m.world.walkToReach(high, low), engaged: high.engaged === low.id };
    };
    const a = go(6), b = go(10);
    expect(a.w).toBeGreaterThan(6);
    expect(b.w).toBeGreaterThan(6);
    expect(b.w).toBeLessThanOrEqual(10);
    expect([a.engaged, b.engaged]).toEqual([false, true]);
  });

  test('ranged: it needs no walk when the enemy is already in range across the cliff', () => {
    const m = new Match(plateau(), 7);
    const high = spawn(m.world, 'porygon', 0, 22.5, 20.5), low = spawn(m.world, 'rattata', 1, 18.5, 20.5);
    m.step();
    expect(m.world.walkToReach(high, low)).toBe(0);
    expect(high.engaged).toBe(low.id);
  });
});
