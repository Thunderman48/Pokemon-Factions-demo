// Trees (owner, 2026-12-12): units walk between them, slowly, round a small trunk; forests hide what is in them
// (StarCraft II sight blockers) and cost extra sight from inside.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap, Prop } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { defaultDevSettings, TICK_RATE } from '../src/sim/world';

/** 48 × 48 field with a forest band x 20..27, y 0..47 (with a gap at y 40..41 when `gap`). */
function forest(gap = false): SceneDef {
  const m = new GameMap(48);
  for (let j = 0; j < 48; j++) for (let i = 20; i < 28; i++) if (!(gap && j >= 40 && j <= 41)) m.prop[m.idx(i, j)] = Prop.Tree;
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 10, y: 10 } };
}
const run = (m: Match, s: number, each?: () => void) => { for (let k = 0; k < s * TICK_RATE; k++) { m.step(); each?.(); } };

describe('trees (owner, 2026-12-12)', () => {
  test('tree tiles are walkable; rocks still block', () => {
    const m = new GameMap(8);
    m.prop[m.idx(2, 2)] = Prop.Tree; m.prop[m.idx(4, 4)] = Prop.Rock;
    expect(m.walkable(2, 2)).toBe(true);
    expect(m.walkable(4, 4)).toBe(false);
  });

  test('a path crosses a forest when there is no way round, and goes round it when the way round is quicker', () => {
    const map = forest(true).map;
    const tc = 1 / DATA.engine.treeSpeedShare;
    // straight across at y 10: the gap at y 40 is far, so it goes through the trees
    const a = findPath(map, 15, 10, 32, 10, tc)!;
    expect(a).not.toBeNull();
    expect(Math.max(...a.map((p) => Math.abs(p.y - 10.5)))).toBeLessThan(2);
    // near the gap (y 37): round by the gap is quicker than through the forest
    const b = findPath(map, 17, 37, 30, 37, tc)!;
    expect(b.some((p) => p.y >= 39.5 && p.y <= 42.5 && p.x > 19 && p.x < 29)).toBe(true);
  });

  test('a squad walks across a forest more slowly, and no member stands inside a trunk', () => {
    const go = (trees: boolean) => {
      const scene = trees ? forest() : { ...forest(), map: (() => { const g = new GameMap(48); g.freezeCuts(); return g; })() };
      const m = new Match(scene, 1);
      const sq = m.world.addSquad('zigzagoon', 0, 15.5, 10.5);
      m.schedule({ tick: 0, player: 0, seq: 0, c: { t: 'move', squads: [sq.id], x: 32.5, y: 10.5 } });
      let t = 0, inTrunk = 0;
      const r = m.world.dev.trunkSize;
      while (sq.path.length || t === 0) {
        m.step(); t++;
        for (const q of sq.members) {
          const i = Math.floor(q.x), j = Math.floor(q.y);
          if (m.world.map.isTree(i, j) && Math.hypot(q.x - i - 0.5, q.y - j - 0.5) < r - 1e-6) inTrunk++;
        }
        if (t > 60 * TICK_RATE) break;
      }
      run(m, 2);
      return { t, inTrunk, there: Math.hypot(sq.x - 32.5, sq.y - 10.5) };
    };
    const slow = go(true), fast = go(false);
    // (the Pathfinding model: the squad's centre is its members' middle, round the click)
    expect(slow.there).toBeLessThan(defaultDevSettings().bodies === 'lab2' ? 0.8 : 0.1);
    expect(slow.inTrunk).toBe(0);
    expect(slow.t).toBeGreaterThan(fast.t * 1.2);
  });

  test('from outside, a squad in the forest is hidden; from inside, it sees out', () => {
    const m = new Match(forest(), 1);
    const out = m.world.addSquad('zigzagoon', 0, 18.5, 10.5);
    const inside = m.world.addSquad('zigzagoon', 1, 21.5, 10.5);
    expect(m.world.canSee(out, inside)).toBe(false);
    expect(m.world.canSee(inside, out)).toBe(true);
    // nor through: a squad on the far side of the forest is hidden too
    const far = m.world.addSquad('zigzagoon', 1, 28.5, 10.5);
    const near = m.world.addSquad('zigzagoon', 0, 19.5, 10.5);
    expect(m.world.canSee(near, far)).toBe(false);
  });

  test('from inside, each tree tile looked across costs the Dev Mode forest sight', () => {
    const m = new Match(forest(), 1);
    const sq = m.world.addSquad('zigzagoon', 0, 20.5, 10.5);
    const f = m.world.sightOf(sq);
    const v = DATA.combat.visionTiles, cost = m.world.dev.forestSight;
    const reach = Math.floor(v / cost);
    expect(f.sees(20 + reach, 10)).toBe(true);
    expect(f.sees(20 + reach + 1, 10)).toBe(false);
    // the open ground behind (west) is seen to the full range
    expect(f.sees(20 - v, 10)).toBe(true);
  });
});
