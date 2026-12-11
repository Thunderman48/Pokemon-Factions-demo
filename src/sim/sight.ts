// What a squad sees and how far it must walk (owner, 2026-12-11). Sight and the choice of enemies to chase count
// the walk (around cliffs, up or down the stairs), not only the straight distance:
// - it sees every tile it could walk to within the vision range (combat.json visionTiles), up or down;
// - high ground still sees down: every tile at or below its own level within the straight vision circle;
// - looking up, it sees seeUpTiles onto the higher ground past the cliff edge.
// A field is worked out per squad from its tile (integer walk costs: 10 straight, 14 diagonal) and kept until the
// squad changes tile. It depends only on the map and that tile, so when it is worked out never changes a result.
import { DATA } from '../data';
import type { GameMap } from './map';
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

  constructor(map: GameMap, readonly ci: number, readonly cj: number, readonly r: number) {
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
    // sight
    const v = C.visionTiles, v2 = v * v, vc = v * STRAIGHT;
    const own = map.inside(ci, cj) ? map.visionLevel(ci, cj) : 0;
    const low = new Uint8Array(size * size); // seen looking across or down (seeds for looking up)
    for (let j = cj - r; j <= cj + r; j++)
      for (let i = ci - r; i <= ci + r; i++) {
        if (!map.inside(i, j)) continue;
        const k = at(i, j);
        const di = i - ci, dj = j - cj;
        if (cost[k] >= 0 && cost[k] <= vc) seen[k] = 1;
        if (di * di + dj * dj <= v2 && map.visionLevel(i, j) <= own) { seen[k] = 1; low[k] = 1; }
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
        if (near) seen[k] = 1;
      }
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
