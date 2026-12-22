// Cliff corners (owner, 2026-12-12): a raised tile whose corner is drawn cut off diagonally is only half high ground.
// Paths, clicks and sight treat the cut-off triangle as the low ground it is drawn as.
import { describe, expect, test } from 'vitest';
import { GameMap } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { TICK_RATE } from '../src/sim/world';

/** Low field with a raised block (10..19, 10..19): tile (10, 10) has its north-west corner cut off. */
function plateau(): SceneDef {
  const m = new GameMap(40);
  for (let j = 10; j < 20; j++) for (let i = 10; i < 20; i++) m.level[m.idx(i, j)] = 1;
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 5, y: 5 } };
}

describe('cliff corners (owner, 2026-12-12)', () => {
  test('the corner tile is cut, and its cut-off triangle is low ground', () => {
    const map = plateau().map;
    expect(map.cliffCut(10, 10)).toBe(1);
    expect(map.tileAt(10.1, 10.1)).toEqual([9, 9]);
    expect(map.heightAt(10.1, 10.1)).toBe(0);
  });

  test('a low path cuts across the triangle instead of going round the whole tile', () => {
    const map = plateau().map;
    expect(map.canStep(9, 10, 10, 9)).toBe(true);
    expect(map.canStep(10, 9, 9, 10)).toBe(true);
    // the high side still can't step down through it
    expect(map.canStep(10, 10, 9, 9)).toBe(false);
    const p = findPath(map, 9, 10, 10, 9)!;
    expect(p).toEqual([{ x: 10.5, y: 9.5 }]);
  });

  test('a click on the triangle sends a squad there on low ground, not up the hill', () => {
    const scene = plateau();
    const m = new Match(scene, 1);
    const sq = m.world.addSquad('zigzagoon', 0, 5.5, 5.5);
    m.schedule({ tick: 0, player: 0, seq: 0, c: { t: 'move', squads: [sq.id], x: 10.15, y: 10.15 } });
    for (let k = 0; k < 10 * TICK_RATE; k++) m.step();
    // (the Pathfinding model, the game's movement since 2026-12-22: each Pokémon stops at its own point round the
    // click, those next to the cliff a little further out on the low side; the old model put the squad's leader on it)
    if (m.world.dev.bodies === 'lab2') for (const mem of sq.members) expect(Math.hypot(mem.x - 10.15, mem.y - 10.15)).toBeLessThan(2.5);
    else expect(Math.hypot(sq.x - 10.15, sq.y - 10.15)).toBeLessThan(0.05);
    for (const mem of sq.members) expect(mem.z).toBe(0);
  });

  test('a squad standing in the triangle sees as low ground, and is seen there', () => {
    const scene = plateau();
    const m = new Match(scene, 1);
    const sq = m.world.addSquad('zigzagoon', 0, 10.15, 10.15);
    const f = m.world.sightOf(sq);
    expect([f.ci, f.cj]).toEqual([9, 9]);
    // a low watcher next to it sees it (the triangle is its own level)
    const w = m.world.addSquad('zigzagoon', 1, 6.5, 6.5);
    expect(m.world.canSee(w, sq)).toBe(true);
  });
});
