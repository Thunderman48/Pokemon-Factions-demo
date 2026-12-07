// Generated test maps (96, 128, 192, 256 tiles) for measuring Classic on big maps. A measuring tool only
// (owner, 2026-12-07): the real 1v1 maps are designed in Phase 5. Uses the existing terrain kinds:
// three height levels with cliffs and ramps, a winding river with shallows and fords, forests, rocks,
// tall grass and flowers. No buildings or resources. The same size and seed always give the same map.
import { fbm } from '../render/util';
import { embedInBoundary } from './boundary';
import { sin } from './fmath';
import { placeDecor } from './groundDetail';
import { GameMap, Ground, Prop, TreeKind, type Ramp } from './map';
import { mulberry32 } from './rng';
import type { SceneDef } from './scene';

export const TEST_MAP_SIZES = [96, 128, 192, 256] as const;

export function buildTestMap(n: number, seed = 1): SceneDef {
  const m = new GameMap(n);
  const rnd = mulberry32(seed * 7919 + n);
  const s = seed * 31 + n;
  for (let k = 0; k < n * n; k++) m.variant[k] = Math.floor(rnd() * 256);

  // ---------- river centre line, winding north to south ----------
  const cx = (y: number) => n * 0.46 + n * 0.1 * sin(y / (n * 0.12) + seed) + 2.5 * sin(y / 7.3);
  const riverDist = (i: number, j: number) => Math.abs(i + 0.5 - cx(j + 0.5));

  // ---------- heights: noise cut into levels, low ground along the river ----------
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const h = fbm(i / 17, j / 17, 4, s) - (riverDist(i, j) < 9 ? 0.25 : 0);
      m.level[m.idx(i, j)] = h > 0.66 ? 2 : h > 0.55 ? 1 : 0;
    }
  // clean the shapes: plateaus at least 2 tiles thick, no single-tile holes, level 2 only well inside level 1
  const lv = (i: number, j: number) => (m.inside(i, j) ? m.level[m.idx(i, j)] : 0);
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = m.idx(i, j), L = m.level[k];
        const up = (a: number, b: number) => (lv(a, b) >= L ? 1 : 0);
        if (L > 0) {
          // thin bits: a raised tile needs raised neighbours on both sides along x or along y blocks of 2
          const hx = up(i - 1, j) + up(i + 1, j), hy = up(i, j - 1) + up(i, j + 1);
          let low8 = false;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (lv(i + di, j + dj) < L - 1) low8 = true;
          if (hx === 0 || hy === 0 || low8) { m.level[k] = L - 1; changed = true; }
        } else {
          // holes: a low tile surrounded on 3 or 4 sides is filled
          const ring = [lv(i - 1, j), lv(i + 1, j), lv(i, j - 1), lv(i, j + 1)];
          const hi = Math.min(...ring);
          if (ring.filter((v) => v > L).length >= 3 && hi > L) { m.level[k] = Math.min(...ring.filter((v) => v > L)); changed = true; }
        }
      }
    if (!changed) break;
  }

  // ---------- ramps: on straight cliff edges, a few per plateau ----------
  const placed: Ramp[] = [];
  const flatRow = (x0: number, x1: number, y0: number, y1: number, L: number) => {
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      if (!m.inside(i, j) || m.level[m.idx(i, j)] !== L || m.ramp[m.idx(i, j)] >= 0) return false;
    }
    return true;
  };
  const candidates: Ramp[] = [];
  for (let j = 2; j < n - 3; j++)
    for (let i = 2; i < n - 3; i++) {
      const L = m.level[m.idx(i, j)];
      if (L === 0) continue;
      const low = L - 1;
      // high edge 2 tiles wide (plus a tile either side) at level L, ramp area 2 deep below it at L-1, with room around
      if (flatRow(i - 1, i + 2, j, j, L) && flatRow(i - 1, i + 2, j + 1, j + 3, low)) candidates.push({ x0: i, x1: i + 1, y0: j + 1, y1: j + 2, dir: 'S', high: L, low, stairs: false });
      if (flatRow(i - 1, i + 2, j, j, L) && flatRow(i - 1, i + 2, j - 3, j - 1, low)) candidates.push({ x0: i, x1: i + 1, y0: j - 2, y1: j - 1, dir: 'N', high: L, low, stairs: false });
      if (flatRow(i, i, j - 1, j + 2, L) && flatRow(i + 1, i + 3, j - 1, j + 2, low)) candidates.push({ x0: i + 1, x1: i + 2, y0: j, y1: j + 1, dir: 'E', high: L, low, stairs: false });
      if (flatRow(i, i, j - 1, j + 2, L) && flatRow(i - 3, i - 1, j - 1, j + 2, low)) candidates.push({ x0: i - 2, x1: i - 1, y0: j, y1: j + 1, dir: 'W', high: L, low, stairs: false });
    }
  // shuffle deterministically, then keep ramps at least 12 tiles apart
  for (let k = candidates.length - 1; k > 0; k--) { const r = Math.floor(rnd() * (k + 1)); [candidates[k], candidates[r]] = [candidates[r], candidates[k]]; }
  for (const c of candidates) {
    if (placed.some((p) => Math.abs(p.x0 - c.x0) + Math.abs(p.y0 - c.y0) < 12)) continue;
    if (!flatRow(c.x0, c.x1, c.y0, c.y1, c.low)) continue;
    c.stairs = rnd() < 0.3;
    m.addRamp(c);
    placed.push(c);
  }

  // ---------- river ground ----------
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = m.idx(i, j);
      if (m.level[k] !== 0 || m.ramp[k] >= 0) continue;
      const d = riverDist(i, j);
      const ford = (j % 28) >= 10 && (j % 28) <= 13;
      if (d < 1.7) m.ground[k] = ford ? Ground.Shallow : Ground.Water;
      else if (d < 2.7) m.ground[k] = Ground.Shallow;
      else if (d < 3.6 + (m.variant[k] % 3) * 0.3) m.ground[k] = Ground.Sand;
    }

  // ---------- tall grass, flowers, forests, rocks ----------
  const open = (k: number) => m.ground[k] === Ground.Grass && m.prop[k] === Prop.None && m.ramp[k] < 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = m.idx(i, j);
      if (!open(k)) continue;
      if (fbm(i / 6, j / 6, 2, s + 9) > 0.68) m.ground[k] = Ground.TallGrass;
      else if (fbm(i / 5, j / 5, 2, s + 13) > 0.7) m.ground[k] = Ground.Flowers;
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = m.idx(i, j);
      if (!open(k)) continue;
      const f = fbm(i / 9, j / 9, 3, s + 5);
      if (f > 0.56 && rnd() < 0.55) {
        m.prop[k] = Prop.Tree;
        const kind = fbm(i / 23, j / 23, 2, s + 21);
        m.sub[k] = m.level[k] >= 2 || kind < 0.42 ? TreeKind.Pine : kind > 0.62 ? TreeKind.Autumn : TreeKind.Round;
      } else if (rnd() < (m.level[k] > 0 ? 0.02 : 0.008)) {
        m.prop[k] = Prop.Rock;
        m.sub[k] = Math.floor(rnd() * 3);
      }
    }

  placeDecor(m, rnd);
  const world = embedInBoundary(m, rnd);
  const R = world.play.x0;
  return {
    name: `gen${n}`,
    map: world,
    squads: [],
    start: { x: n / 2 + R, y: n / 2 + R },
    // the benchmark's 100 squads: one side west of the river, the other east, both near the middle
    stress: { player: { x: Math.round(n * 0.25), y: Math.round(n * 0.5) }, enemy: { x: Math.round(n * 0.7), y: Math.round(n * 0.5) } },
  };
}
