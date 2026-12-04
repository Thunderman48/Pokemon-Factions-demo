// WC3-style map boundary: the hand-made playable map sits inside a decorative ring of rolling hills,
// rock cliffs, dense forest and boulders. The ring is never walkable (GameMap.walkable checks the play
// area), never on the minimap, and the view draws it dimmed and fading to black toward its outer edge.
// Rivers and paths that reach the map edge carry on into the ring, so the world seems to continue.
import { CONFIG } from '../config';
import { fbm, hash2 } from '../render/util';
import { placeDecor } from './groundDetail';
import { GameMap, Ground, Prop, TreeKind } from './map';

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Returns a bigger map: `src` in the middle (shifted by the ring width), boundary all around. */
export function embedInBoundary(src: GameMap, rnd: () => number): GameMap {
  const C = CONFIG.art.boundary;
  const B = C.width, n0 = src.n, N = n0 + 2 * B;
  const m = new GameMap(N);
  m.play = { x0: B, y0: B, x1: B + n0, y1: B + n0 };
  // ---------- copy the playable map ----------
  for (let k = 0; k < N * N; k++) m.variant[k] = Math.floor(rnd() * 256);
  for (let j = 0; j < n0; j++)
    for (let i = 0; i < n0; i++) {
      const a = src.idx(i, j), b = m.idx(i + B, j + B);
      m.ground[b] = src.ground[a]; m.level[b] = src.level[a]; m.ramp[b] = src.ramp[a]; m.prop[b] = src.prop[a];
      m.sub[b] = src.sub[a]; m.variant[b] = src.variant[a]; m.decor[b] = src.decor[a]; m.building[b] = src.building[a];
    }
  for (const r of src.ramps) m.ramps.push({ ...r, x0: r.x0 + B, x1: r.x1 + B, y0: r.y0 + B, y1: r.y1 + B });
  for (const b of src.buildings) m.buildings.push({ ...b, x: b.x + B, y: b.y + B });

  // ---------- each ring tile continues from the nearest play-edge tile ----------
  const P = m.play;
  const srcOf = (i: number, j: number) => m.idx(Math.min(P.x1 - 1, Math.max(P.x0, i)), Math.min(P.y1 - 1, Math.max(P.y0, j)));
  const ring = (i: number, j: number) => !m.inPlay(i, j);
  const dist = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      if (!ring(i, j)) continue;
      const k = m.idx(i, j), s = srcOf(i, j);
      dist[k] = m.outside(i + 0.5, j + 0.5);
      m.level[k] = m.ramp[s] >= 0 ? Math.round(m.heightAt((s % N) + 0.5, ((s / N) | 0) + 0.5)) : m.level[s];
      const g = m.ground[s];
      // water runs straight out; paths and sand fade out after a couple of tiles
      if (g === Ground.Water || g === Ground.Shallow) m.ground[k] = g;
      else if ((g === Ground.Dirt || g === Ground.Sand) && dist[k] < 2 + hash2(i, j, 5) * 1.5) m.ground[k] = g;
      else if (g === Ground.Bridge) m.ground[k] = Ground.Water;
      else m.ground[k] = Ground.Grass;
    }
  // distance (tiles, 8-neighbour steps) from ring water, to keep river banks low and open
  const wDist = new Uint8Array(N * N).fill(255);
  let front: number[] = [];
  for (let k = 0; k < N * N; k++) if (ring(k % N, (k / N) | 0) && m.isWater(k % N, (k / N) | 0)) { wDist[k] = 0; front.push(k); }
  for (let d = 1; d <= 4 && front.length; d++) {
    const next: number[] = [];
    for (const k of front) {
      const i = k % N, j = (k / N) | 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (!m.inside(i + a, j + b)) continue;
        const q = m.idx(i + a, j + b);
        if (wDist[q] > d) { wDist[q] = d; next.push(q); }
      }
    }
    front = next;
  }

  // ---------- hills: rise outward, rolled by noise, low along rivers ----------
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = m.idx(i, j);
      if (!ring(i, j) || m.isWater(i, j)) continue;
      const d = dist[k];
      if (d < 1.5 || wDist[k] <= 1) continue; // the first row continues the play edge; banks stay at water level
      const roll = (fbm(i / C.hillScale, j / C.hillScale, 3, 404) - 0.5) * 2 * C.hillNoise * smooth(1, 3, d);
      const h = m.level[k] + (d - 1.5) * C.rise + roll - Math.max(0, 3.5 - wDist[k]) * 0.7;
      m.level[k] = Math.max(m.level[k], Math.min(2, Math.round(h)));
    }
  // tidy: no one-tile spikes or pits, so every cliff line is at least two tiles long
  for (let pass = 0; pass < 2; pass++)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = m.idx(i, j);
        if (!ring(i, j) || m.isWater(i, j)) continue;
        let lo = 9, hi = -1;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!m.inside(i + a, j + b)) continue;
          const q = m.idx(i + a, j + b);
          if (m.ramp[q] >= 0) continue;
          lo = Math.min(lo, m.level[q]); hi = Math.max(hi, m.level[q]);
        }
        if (hi >= 0 && m.level[k] > hi) m.level[k] = hi;
        else if (lo < 9 && m.level[k] < lo) m.level[k] = lo;
      }

  // ---------- forest and boulders ----------
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = m.idx(i, j);
      if (!ring(i, j) || m.ground[k] !== Ground.Grass) continue;
      const d = dist[k];
      if (d > B - C.emptyEdge) continue; // faded to black out there: nothing worth drawing
      const clump = 0.55 + 0.9 * (fbm(i / 4, j / 4, 2, 505) - 0.5);
      const pTree = (C.treesNear + (C.treesFar - C.treesNear) * smooth(1, 5, d)) * clump;
      const r = rnd();
      if (r < pTree && wDist[k] > 1) {
        m.prop[k] = Prop.Tree;
        const kind = fbm(i / 6, j / 6, 2, 606);
        m.sub[k] = m.level[k] >= 2 || kind < 0.42 ? TreeKind.Pine : kind > 0.7 && hash2(i, j, 7) < 0.5 ? TreeKind.Autumn : TreeKind.Round;
        continue;
      }
      const nearCliff = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => m.inside(i + a, j + b) && m.level[m.idx(i + a, j + b)] !== m.level[k]);
      if (rnd() < C.rocks * (nearCliff ? 4 : 1)) { m.prop[k] = Prop.Rock; m.sub[k] = Math.floor(rnd() * 3); }
    }
  placeDecor(m, rnd, (i, j) => ring(i, j) && dist[m.idx(i, j)] <= B - C.emptyEdge);
  return m;
}
