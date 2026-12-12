// What a squad sees and how far it must walk (owner, 2026-12-11). Sight and the choice of enemies to chase count
// the walk (around cliffs, up or down the stairs), not only the straight distance:
// - it sees every tile it could walk to within the vision range (combat.json visionTiles), up or down;
// - high ground still sees down: every tile at or below its own level within the straight vision circle;
// - looking up, it sees seeUpTiles onto the higher ground past the cliff edge.
// - forests (owner, 2026-12-12; StarCraft II's sight blockers plus a cost): from outside a forest nothing sees into
//   it, nor through it; a squad standing in a forest sees out, but each tree tile it looks across costs `forest`
//   tiles of its sight instead of one (the Dev Mode choice).
// A field is worked out per squad from its tile (integer walk costs: 10 straight, 14 diagonal) and kept until the
// squad changes tile. It depends only on the map and that tile, so when it is worked out never changes a result.
import { DATA } from '../data';
import { Prop, type GameMap } from './map';
import { Heap } from './path';

const C = DATA.combat;
const STRAIGHT = 10, DIAG = 14;
const DIRS = [[1, 0, STRAIGHT], [-1, 0, STRAIGHT], [0, 1, STRAIGHT], [0, -1, STRAIGHT], [1, 1, DIAG], [1, -1, DIAG], [-1, 1, DIAG], [-1, -1, DIAG]];

export class SightField {
  /** Window: tiles (ci - r … ci + r, cj - r … cj + r). */
  readonly size: number;
  /** Walk cost (tenths of a tile) from the squad's tile, or -1: not reachable within the radius. */
  readonly cost: Int32Array;
  /** 1 where the squad sees the tile. */
  readonly seen: Uint8Array;

  constructor(map: GameMap, readonly ci: number, readonly cj: number, readonly r: number, readonly forest = 1) {
    const size = (this.size = 2 * r + 1);
    const cost = (this.cost = new Int32Array(size * size).fill(-1));
    const seen = (this.seen = new Uint8Array(size * size));
    const max = r * STRAIGHT;
    // walk costs (Dijkstra over the window)
    const heap = new Heap();
    const at = (i: number, j: number) => (j - cj + r) * size + (i - ci + r);
    cost[at(ci, cj)] = 0;
    heap.push(at(ci, cj), 0);
    while (heap.size) {
      const k = heap.pop();
      const i = (k % size) + ci - r, j = Math.floor(k / size) + cj - r;
      const c = cost[k];
      for (const [di, dj, step] of DIRS) {
        const ni = i + di, nj = j + dj;
        if (ni < ci - r || nj < cj - r || ni > ci + r || nj > cj + r) continue;
        const nc = c + step;
        if (nc > max) continue;
        const nk = at(ni, nj);
        if (cost[nk] >= 0 && cost[nk] <= nc) continue;
        if (!map.inside(ni, nj) || !map.canStep(i, j, ni, nj)) continue;
        cost[nk] = nc;
        heap.push(nk, nc);
      }
    }
    // sight: the same walk, but a tree tile costs `forest` tiles from inside a forest and can't be seen from outside
    const v = C.visionTiles, v2 = v * v, vc = v * STRAIGHT;
    // tree tiles in the window (null: none)
    const tm = this.treeMask(map, ci, cj, r);
    const trees = !!tm;
    const tree = (i: number, j: number) => !!tm && tm[at(i, j)] === 1;
    const inside = tree(ci, cj);
    const hidden = (i: number, j: number) => !inside && tree(i, j);
    let look = cost;
    // the straight look (down or across) doesn't pass a tree tile either (only the walk-like look above does):
    // worked out ring by ring outward, a tile is shaded if the tile before it on the line from the squad is a tree
    // or shaded
    let shade: Uint8Array | null = null;
    if (trees) {
      shade = new Uint8Array(size * size);
      const sh = shade, t = tm!;
      const mark = (di: number, dj: number, d: number) => {
        const pk = (dj * (d - 1)) / d, pi = (di * (d - 1)) / d;
        const q = (Math.round(pk) + r) * size + Math.round(pi) + r;
        if (sh[q] || t[q]) sh[(dj + r) * size + di + r] = 1;
      };
      // each ring's edge once: top and bottom rows, then the two sides between them
      for (let d = 2; d <= r; d++) {
        for (let a = -d; a <= d; a++) { mark(a, -d, d); mark(a, d, d); }
        for (let a = -d + 1; a <= d - 1; a++) { mark(-d, a, d); mark(d, a, d); }
      }
    }
    const clear = (i: number, j: number) => !shade || (!shade[at(i, j)] && !tree(i, j));
    if (trees && (!inside || this.forest !== 1)) {
      look = new Int32Array(size * size).fill(-1);
      look[at(ci, cj)] = 0;
      heap.push(at(ci, cj), 0);
      while (heap.size) {
        const k = heap.pop();
        const i = (k % size) + ci - r, j = Math.floor(k / size) + cj - r;
        for (const [di, dj, step] of DIRS) {
          const ni = i + di, nj = j + dj;
          if (ni < ci - r || nj < cj - r || ni > ci + r || nj > cj + r) continue;
          const nk = at(ni, nj);
          if (cost[nk] < 0) continue;
          const isTree = tm![nk] === 1;
          if (isTree && !inside) continue;
          const nc = look[k] + (isTree ? Math.round(step * this.forest) : step);
          if (nc > vc || (look[nk] >= 0 && look[nk] <= nc) || !map.canStep(i, j, ni, nj)) continue;
          look[nk] = nc;
          heap.push(nk, nc);
        }
      }
    }
    const own = map.inside(ci, cj) ? map.visionLevel(ci, cj) : 0;
    const low = new Uint8Array(size * size); // seen looking across or down (seeds for looking up)
    for (let j = cj - r; j <= cj + r; j++)
      for (let i = ci - r; i <= ci + r; i++) {
        if (!map.inside(i, j)) continue;
        const k = at(i, j);
        const di = i - ci, dj = j - cj;
        if (look[k] >= 0 && look[k] <= vc) seen[k] = 1;
        if (di * di + dj * dj <= v2 && map.visionLevel(i, j) <= own && clear(i, j)) { seen[k] = 1; low[k] = 1; }
      }
    const up = C.seeUpTiles;
    for (let j = cj - r; j <= cj + r; j++)
      for (let i = ci - r; i <= ci + r; i++) {
        const k = at(i, j);
        if (seen[k] || !map.inside(i, j)) continue;
        const di = i - ci, dj = j - cj;
        if (di * di + dj * dj > v2) continue;
        let near = false;
        for (let b = Math.max(cj - r, j - up); b <= Math.min(cj + r, j + up) && !near; b++)
          for (let a = Math.max(ci - r, i - up); a <= Math.min(ci + r, i + up); a++) if (low[at(a, b)]) { near = true; break; }
        if (near && !hidden(i, j)) seen[k] = 1;
      }
  }

  /** The window's tree tiles (1), or null when there are none (then the sight pass reuses the walk costs). */
  private treeMask(map: GameMap, ci: number, cj: number, r: number): Uint8Array | null {
    const size = 2 * r + 1;
    let m: Uint8Array | null = null;
    for (let j = Math.max(0, cj - r); j <= Math.min(map.n - 1, cj + r); j++)
      for (let i = Math.max(0, ci - r); i <= Math.min(map.n - 1, ci + r); i++)
        if (map.prop[map.idx(i, j)] === Prop.Tree) { (m ??= new Uint8Array(size * size))[(j - cj + r) * size + i - ci + r] = 1; }
    return m;
  }

  private index(i: number, j: number): number {
    const di = i - this.ci + this.r, dj = j - this.cj + this.r;
    if (di < 0 || dj < 0 || di >= this.size || dj >= this.size) return -1;
    return dj * this.size + di;
  }

  sees(i: number, j: number): boolean {
    const k = this.index(i, j);
    return k >= 0 && this.seen[k] === 1;
  }

  /** Walk to this tile in tiles, or Infinity. */
  walk(i: number, j: number): number {
    const k = this.index(i, j);
    return k < 0 || this.cost[k] < 0 ? Infinity : this.cost[k] / STRAIGHT;
  }

  /** The shortest walk (tiles) to a tile whose centre is within `reach` of the point (x, y), or Infinity. */
  walkWithin(x: number, y: number, reach: number): number {
    let best = Infinity;
    const r2 = reach * reach;
    for (let j = Math.floor(y - reach); j <= Math.floor(y + reach); j++)
      for (let i = Math.floor(x - reach); i <= Math.floor(x + reach); i++) {
        const dx = i + 0.5 - x, dy = j + 0.5 - y;
        if (dx * dx + dy * dy > r2) continue;
        const w = this.walk(i, j);
        if (w < best) best = w;
      }
    return best;
  }
}
