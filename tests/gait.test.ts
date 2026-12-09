// Walking (owner, 2026-12-08): Pokémon move only on the walk frames where a foot pushes, faster then, so their
// average speed stays the data's move speed; the walk animation runs slower when the movement is slower.
import { describe, expect, test } from 'vitest';
import { DATA, walkGait } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { DT, TICK_RATE } from '../src/sim/world';

const field = (): SceneDef => {
  const map = new GameMap(64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) map.level[j * 64 + i] = 0;
  return { name: 'map', map, squads: [], start: { x: 32, y: 32 } };
};

const frameOf = (species: string, t: number) => {
  const g = walkGait(species)!;
  let f = 0;
  while (f < g.durations.length - 1 && t >= g.durations[f]) { t -= g.durations[f]; f++; }
  return f;
};

describe('walk step sync', () => {
  for (const species of ['eevee', 'zigzagoon', 'snorlax', 'kangaskhan']) {
    test(`${species}: no movement on frames without a push; same average speed`, () => {
      const g = walkGait(species)!;
      expect(g.push.length).toBe(g.durations.length);
      const m = new Match(field(), 1);
      const sq = m.world.addSquad(species, 0, 10.5, 32.5);
      m.schedule({ tick: 0, player: 0, seq: 0, c: { t: 'moveOnly', squads: [sq.id], x: 50.5, y: 32.5 } });
      const lead = sq.members[0];
      let still = 0, pushes = 0;
      // after the start-up second, while the squad walks
      for (let t = 0; t < 8 * TICK_RATE; t++) {
        m.step();
        if (t < TICK_RATE) continue;
        const moved = Math.hypot(lead.x - lead.px, lead.y - lead.py);
        const f = frameOf(species, lead.gait);
        if (g.push[f] === 0 && g.mean > 0 && g.mean < 1) { if (moved > 0.02) still++; } else pushes++;
      }
      expect(still).toBe(0); // feet in the air: it doesn't slide forward
      expect(pushes).toBeGreaterThan(0);
      // the squad keeps the data's speed on average: about 8 s × speed covered (minus the start-up)
      expect(sq.x - 10.5).toBeGreaterThan(DATA.combat.moveTilesPerSecond * 6.5 * 0.9);
      expect(sq.x - 10.5).toBeLessThan(DATA.combat.moveTilesPerSecond * 8 * 1.05 + DT);
    });
  }
});
