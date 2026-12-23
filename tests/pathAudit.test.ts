// The pathfinding audit (owner, 2026-12-23: "a final test, tweaking and polish of the pathfinding … many different tests
// for all kinds of aspects and for any hidden bugs"): a quick seeded set of its scenarios (scripts/lab/auditCore.ts),
// asserting that no bug detector fires, plus the cases where the audit found bugs in Pathfinding version 3.
import { describe, expect, test } from 'vitest';
import { configure, familyA, familyB, familyD, runScenario, type Scenario } from '../scripts/lab/auditCore';
import { Match } from '../src/sim/match';
import { buildScene } from '../src/sim/scene';

/** Detectors that are always a bug (the others, such as waiting in a crowd at a gap, are measured, not asserted). */
const BUGS = ['nonFinite', 'offMap', 'unwalkable', 'levelStep', 'leak', 'moveOnlyAttacks', 'holdWalks', 'attackOffTarget', 'boxOffTarget', 'queueIdle', 'determinism'];

const bugsOf = (hits: Record<string, number>) => Object.fromEntries(Object.entries(hits).filter(([k]) => BUGS.includes(k)));

function scenario(list: Scenario[], id: string): Scenario {
  const sc = list.find((s) => s.id.startsWith(id));
  if (!sc) throw new Error(`no audit scenario ${id}`);
  return sc;
}

describe('pathfinding audit, quick set', () => {
  configure({ quick: '1' });
  const list = [...familyB(), ...familyD()];
  for (const sc of list)
    test(`${sc.id}: no bug detector fires, and two runs agree`, () => {
      const { result } = runScenario(sc, true);
      expect(bugsOf(result.hits)).toEqual({});
      expect(result.det).toBe('same');
    }, 120_000);
});

describe('pathfinding audit: bugs found and fixed (version 3)', () => {
  test('B9 (chases, fights and safety recalls on an awkward map): no sustained jitter in a fight', () => {
    // (the audit first found a Porygon here chasing a fleeing enemy, turned back by the safety recall at its edge, coming
    // on again and turned back, round and round; then an idle squad taking up a fight and dropping it every tick, its
    // centre jumping between the members' median and their average)
    configure({});
    // (the two left, 2026-12-23: chasing an enemy that stands still, at the safety recall's edge, where the leash no
    // longer applies (owner: only for fleeing enemies); whether it should is a question for the owner)
    const { result } = runScenario(scenario(familyB(), 'B9 '));
    expect(result.hits.jitterInFight ?? 0).toBeLessThanOrEqual(2);
    expect(bugsOf(result.hits)).toEqual({});
  }, 180_000);

  for (const set of ['default', '5-3-1-1'])
    test(`Line rush (box attack, ${set}): nobody stands frozen with a place beside an enemy (owner, 2026-12-23)`, () => {
      // (before: Pokémon behind their own front row held a place beyond it, walked straight at it into their own
      // attackers and stood there; 20-30 % of the fight time frozen)
      configure({});
      const { result } = runScenario(scenario(familyA(), `A line ${set} s0`));
      // (standing still waiting for room, with no place, is the owner's pick when the way starts backwards: not counted)
      expect(result.hits.frozenInFight ?? 0).toBeLessThanOrEqual(3);
    }, 120_000);

  test('Move only through a held enemy line: every walker gets round it and arrives', () => {
    configure({});
    const { result } = runScenario(scenario(familyD(), 'D move only through an enemy line'));
    expect(result.hits.neverDone ?? 0).toBe(0);
    expect(result.values.walkersLeft).toBe(0);
  }, 120_000);

  test('240 Pokémon through the five gaps: no one sent back to the near side (no sustained jitter)', () => {
    configure({});
    const { result } = runScenario(scenario(familyA(), 'A gaps all20 s0'));
    expect(result.hits.jitter ?? 0).toBe(0);
    expect(result.values.flipsPerS).toBeLessThan(5);
  }, 180_000);

  test('every squad of a big order on the normal map gets the order (a big body whose path cannot start keeps it)', () => {
    const m = new Match(buildScene(), 7);
    let seq = 0;
    m.schedule({ tick: 0, player: 0, seq: seq++, c: { t: 'spawnMany', count: 100 } });
    m.step();
    const w = m.world, P = w.map.play;
    const mine = w.squads.filter((q) => q.team === 1).map((q) => q.id);
    m.schedule({ tick: 5, player: 1, seq: seq++, c: { t: 'move', squads: mine, x: (P.x0 + P.x1) / 2 + 6, y: (P.y0 + P.y1) / 2 + 6 } });
    while (w.tick <= 6) m.step();
    const without = w.squads.filter((q) => q.team === 1 && !q.order);
    expect(without.map((q) => `${q.id} ${q.species}`)).toEqual([]);
  }, 120_000);
});
