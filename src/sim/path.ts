// A* pathfinding on the tile grid (8 directions, no corner cutting, height changes only via the ramp),
// plus helpers to find reachable tiles near a clicked point.
import type { GameMap } from './map';
import { len, sq, SQRT1_2, SQRT2 } from './fmath';

const DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/** Binary heap keyed by a number (A*'s f-score, the sight field's walk cost). */
export class Heap {
  private items: number[] = [];
  private keys: number[] = [];
  get size() { return this.items.length; }
  push(item: number, key: number) {
    const a = this.items, k = this.keys;
    a.push(item); k.push(key);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [a[p], a[i]] = [a[i], a[p]];
      [k[p], k[i]] = [k[i], k[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.items, k = this.keys;
    const top = a[0];
    const lastA = a.pop()!, lastK = k.pop()!;
    if (a.length) {
      a[0] = lastA; k[0] = lastK;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < a.length && k[l] < k[s]) s = l;
        if (r < a.length && k[r] < k[s]) s = r;
        if (s === i) break;
        [a[s], a[i]] = [a[i], a[s]];
        [k[s], k[i]] = [k[i], k[s]];
        i = s;
      }
    }
    return top;
  }
}

/** Returns tile centres from start to goal (excluding the start tile), or null if unreachable. `treeCost`: a step into
 *  a tree tile costs that many times more (they are slow to walk through; owner, 2026-12-12), so paths go round a
 *  forest unless going through is still quicker. */
export function findPath(map: GameMap, si: number, sj: number, gi: number, gj: number, treeCost = 1): { x: number; y: number }[] | null {
  const n = map.n;
  if (!map.walkable(gi, gj)) return null;
  if (si === gi && sj === gj) return [];
  const start = sj * n + si;
  const goal = gj * n + gi;
  const g = new Float64Array(n * n).fill(Infinity);
  const from = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const h = (k: number) => {
    const dx = Math.abs((k % n) - gi), dy = Math.abs(Math.floor(k / n) - gj);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
  };
  const open = new Heap();
  g[start] = 0;
  open.push(start, h(start));
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = cur % n, cj = (cur / n) | 0;
    for (const [dx, dy] of DIRS) {
      const ni = ci + dx, nj = cj + dy;
      if (!map.inside(ni, nj)) continue;
      const nk = nj * n + ni;
      if (closed[nk] || !map.canStep(ci, cj, ni, nj)) continue;
      const cost = g[cur] + (dx && dy ? SQRT2 : 1) * (treeCost !== 1 && map.isTree(ni, nj) ? treeCost : 1);
      if (cost < g[nk]) {
        g[nk] = cost;
        from[nk] = cur;
        open.push(nk, cost + h(nk));
      }
    }
  }
  if (from[goal] < 0) return null;
  const tiles: number[] = [];
  for (let k = goal; k !== start; k = from[k]) tiles.push(k);
  tiles.reverse();
  return smooth(map, si + 0.5, sj + 0.5, tiles.map((k) => ({ x: (k % n) + 0.5, y: Math.floor(k / n) + 0.5 })), treeCost, tiles.map((k) => g[k]));
}

/** The cost of walking a straight line (tiles, a tree tile's part counted `treeCost` times). */
function lineCost(map: GameMap, x0: number, y0: number, x1: number, y1: number, treeCost: number) {
  const dist = len(x1 - x0, y1 - y0);
  if (treeCost === 1) return dist;
  const steps = Math.max(1, Math.ceil(dist / 0.1)), part = dist / steps;
  let c = 0;
  for (let s = 0; s < steps; s++) {
    const t = (s + 0.5) / steps;
    const [i, j] = map.tileAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    c += map.isTree(i, j) ? part * treeCost : part;
  }
  return c;
}

/** Can a unit walk in a straight line between two points without breaking movement rules? With `clear`, the
 *  line also keeps that far from obstacles and from cliff edges (a different level), so squads don't hug corners. */
export function lineWalkable(map: GameMap, x0: number, y0: number, x1: number, y1: number, clear = 0.3): boolean {
  const dist = len(x1 - x0, y1 - y0);
  const steps = Math.ceil(dist / 0.2);
  let [pi, pj] = map.tileAt(x0, y0);
  const d = clear * SQRT1_2;
  const offs = clear ? [[clear, 0], [-clear, 0], [0, clear], [0, -clear], [d, d], [d, -d], [-d, d], [-d, -d]] : [];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    const [i, j] = map.tileAt(x, y);
    if (!map.walkable(i, j)) return false;
    if (i !== pi || j !== pj) {
      if (Math.abs(i - pi) > 1 || Math.abs(j - pj) > 1 || !map.canStep(pi, pj, i, j)) return false;
      pi = i; pj = j;
    }
    // clearance: the points around must be walkable and on the same level group
    const here = map.conn(i, j);
    for (const [ox, oy] of offs) {
      const [ci, cj] = map.tileAt(x + ox, y + oy);
      if (!map.walkable(ci, cj) || (map.conn(ci, cj) & here) === 0) return false;
    }
  }
  return true;
}

/** Drop path points that can be skipped with a straight walk (with slow trees: only where the straight walk costs
 *  no more than the path it skips, so a path round a forest isn't cut back through it). `g`: the path's cost to
 *  each point. */
function smooth(map: GameMap, sx: number, sy: number, pts: { x: number; y: number }[], treeCost = 1, g: number[] = []) {
  if (pts.length < 2) return pts;
  const out: { x: number; y: number }[] = [];
  let ax = sx, ay = sy, ag = 0;
  let i = 0;
  while (i < pts.length) {
    let far = i;
    for (let k = pts.length - 1; k > i; k--) {
      if (!lineWalkable(map, ax, ay, pts[k].x, pts[k].y)) continue;
      if (treeCost !== 1 && lineCost(map, ax, ay, pts[k].x, pts[k].y, treeCost) > g[k] - ag + 0.25) continue;
      far = k; break;
    }
    out.push(pts[far]);
    ax = pts[far].x; ay = pts[far].y; ag = g[far] ?? 0;
    i = far + 1;
  }
  return out;
}

/** All tiles reachable from a start tile (flood fill), as a mask. */
export function reachable(map: GameMap, si: number, sj: number): Uint8Array {
  const n = map.n;
  const seen = new Uint8Array(n * n);
  if (!map.walkable(si, sj)) return seen;
  const q = [sj * n + si];
  seen[q[0]] = 1;
  while (q.length) {
    const cur = q.pop()!;
    const ci = cur % n, cj = (cur / n) | 0;
    for (const [dx, dy] of DIRS) {
      const ni = ci + dx, nj = cj + dy;
      if (!map.inside(ni, nj)) continue;
      const nk = nj * n + ni;
      if (!seen[nk] && map.canStep(ci, cj, ni, nj)) { seen[nk] = 1; q.push(nk); }
    }
  }
  return seen;
}

/** Areas you can walk between (the map's terrain doesn't change during a match), worked out once per area. */
const areaCache = new WeakMap<GameMap, { label: Int32Array; masks: Uint8Array[] }>();

/** The same as `reachable`, from a cache: one mask per connected area, shared, so callers must not change it.
 *  (Steps are two-way between walkable tiles, so every tile of an area reaches the same tiles.) Call
 *  `forgetAreas` if the terrain of a map is ever changed after a match starts. */
export function reachableCached(map: GameMap, si: number, sj: number): Uint8Array {
  if (!map.walkable(si, sj)) return reachable(map, si, sj);
  let c = areaCache.get(map);
  if (!c) areaCache.set(map, (c = { label: new Int32Array(map.n * map.n).fill(-1), masks: [] }));
  const k = sj * map.n + si;
  if (c.label[k] < 0) {
    const mask = reachable(map, si, sj), id = c.masks.length;
    c.masks.push(mask);
    for (let t = 0; t < mask.length; t++) if (mask[t]) c.label[t] = id;
  }
  return c.masks[c.label[k]];
}

export function forgetAreas(map: GameMap) { areaCache.delete(map); }

/** The reachable tile nearest to a point (spiral search). */
export function nearestReachable(map: GameMap, mask: Uint8Array, x: number, y: number, exclude?: Set<number>): { i: number; j: number } | null {
  const n = map.n;
  // the tile the point is on as the rules see it (a click on a cliff's cut-off corner is low ground)
  const [ti, tj] = map.tileAt(x, y);
  if (map.inside(ti, tj) && mask[tj * n + ti] && !exclude?.has(tj * n + ti)) return { i: ti, j: tj };
  const ci = Math.floor(x), cj = Math.floor(y);
  for (let r = 0; r < n; r++) {
    let best: { i: number; j: number } | null = null;
    let bestD = Infinity;
    for (let j = cj - r; j <= cj + r; j++)
      for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        if (!map.inside(i, j)) continue;
        const k = j * n + i;
        if (!mask[k] || exclude?.has(k)) continue;
        const d = sq(i + 0.5 - x) + sq(j + 0.5 - y);
        if (d < bestD) { bestD = d; best = { i, j }; }
      }
    if (best) return best;
  }
  return null;
}
