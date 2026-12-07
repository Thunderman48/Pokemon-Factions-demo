import { describe, expect, test } from 'vitest';
import { Match } from '../src/sim/match';
import { reachable } from '../src/sim/path';
import { buildTestMap, TEST_MAP_SIZES } from '../src/sim/testMapGen';
import { mapFingerprint } from './helpers';

describe('generated test maps', () => {
  for (const n of TEST_MAP_SIZES) {
    test(`${n} × ${n}: same every time, mostly connected, 100 squads fit`, () => {
      const t0 = performance.now();
      const a = buildTestMap(n);
      const ms = performance.now() - t0;
      expect(mapFingerprint(a.map)).toBe(mapFingerprint(buildTestMap(n).map));
      const m = a.map, P = m.play;
      expect(P.x1 - P.x0).toBe(n);
      // the largest connected walkable area covers most walkable tiles
      let walk = 0, got = 0;
      const seen = new Uint8Array(m.n * m.n);
      for (let j = P.y0; j < P.y1; j++)
        for (let i = P.x0; i < P.x1; i++) {
          if (!m.walkable(i, j)) continue;
          walk++;
          if (seen[m.idx(i, j)]) continue;
          const area = reachable(m, i, j);
          let size = 0;
          for (let k = 0; k < area.length; k++) if (area[k]) { size++; seen[k] = 1; }
          got = Math.max(got, size);
        }
      console.log(`gen${n}: ${ms.toFixed(0)} ms, ${m.ramps.length} ramps, walkable ${walk}, largest connected ${got} (${((100 * got) / walk).toFixed(0)}%)`);
      expect(got / walk).toBeGreaterThan(0.6);
      const match = new Match(a, 3);
      match.schedule({ tick: 0, player: 0, seq: 0, c: { t: 'spawnMany', count: 100 } });
      match.step();
      expect(match.world.squads.length).toBe(100);
    }, 60000);
  }
});
