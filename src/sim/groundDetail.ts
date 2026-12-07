// Ground variety derived from the terrain by natural rules, so nothing looks hand placed:
//  - tone fields: darker forest floor near trees, grass worn to earth around buildings and paths;
//  - decor: scree at cliff feet, reeds and lily pads at shores, logs in forests, leaves under autumn
//    trees, mushrooms and stumps by trees, clover and stones in the open.
// Look only: nothing here changes pathing or gameplay. Both render pipelines read the same data.
import { CONFIG } from '../config';
import { Decor, GameMap, Ground, Prop, TreeKind } from './map';
import { len } from './fmath';

export interface GroundDetail {
  n: number;
  /** Per tile 0..1: how deep in a forest (shaded, darker grass). */
  forest: Float32Array;
  /** Per tile 0..1: how trampled (grass worn to bare earth). */
  wear: Float32Array;
}

export function buildGroundDetail(map: GameMap): GroundDetail {
  const n = map.n;
  const G = CONFIG.art.ground;
  const forest = new Float32Array(n * n), wear = new Float32Array(n * n);
  // forest floor: weighted count of nearby trees
  const R = G.forestRadius, Ri = Math.ceil(R);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (map.prop[map.idx(i, j)] !== Prop.Tree) continue;
      for (let dj = -Ri; dj <= Ri; dj++)
        for (let di = -Ri; di <= Ri; di++) {
          const ni = i + di, nj = j + dj;
          if (!map.inside(ni, nj)) continue;
          const t = 1 - len(di, dj) / R;
          if (t > 0) forest[map.idx(ni, nj)] += t * t;
        }
    }
  for (let k = 0; k < n * n; k++) forest[k] = Math.min(1, forest[k] / G.forestFull);
  // wear: distance to building footprints and to paths
  const wearAt = (k: number, v: number) => { if (v > wear[k]) wear[k] = v; };
  for (const b of map.buildings) {
    const r = Math.ceil(G.buildingWear);
    for (let j = b.y - r; j < b.y + b.h + r; j++)
      for (let i = b.x - r; i < b.x + b.w + r; i++) {
        if (!map.inside(i, j)) continue;
        const dx = Math.max(b.x - (i + 0.5), 0, i + 0.5 - (b.x + b.w));
        const dy = Math.max(b.y - (j + 0.5), 0, j + 0.5 - (b.y + b.h));
        wearAt(map.idx(i, j), Math.max(0, 1 - len(dx, dy) / G.buildingWear));
      }
  }
  const pr = Math.ceil(G.pathWear);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const g = map.ground[map.idx(i, j)];
      if (g !== Ground.Dirt && g !== Ground.Paved) continue;
      for (let dj = -pr; dj <= pr; dj++)
        for (let di = -pr; di <= pr; di++) {
          const ni = i + di, nj = j + dj;
          if (!map.inside(ni, nj)) continue;
          const d = Math.max(0, len(di, dj) - 0.5);
          wearAt(map.idx(ni, nj), Math.max(0, 1 - d / G.pathWear) * G.pathWearAmount);
        }
    }
  return { n, forest, wear };
}

/** Smooth (bilinear between tile centres) value of a per-tile field at world point (x, y). */
export function detailAt(g: GroundDetail, f: Float32Array, x: number, y: number): number {
  const n = g.n;
  const fx = Math.min(n - 1, Math.max(0, x - 0.5)), fy = Math.min(n - 1, Math.max(0, y - 0.5));
  const i = Math.min(n - 2, Math.floor(fx)), j = Math.min(n - 2, Math.floor(fy));
  const tx = fx - i, ty = fy - j;
  const a = f[j * n + i], b = f[j * n + i + 1], c = f[(j + 1) * n + i], d = f[(j + 1) * n + i + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** Scatter decor by natural rules. Only fills tiles that have no decor yet (and pass `only`); `rnd` is the scene's seeded generator. */
export function placeDecor(map: GameMap, rnd: () => number, only?: (i: number, j: number) => boolean) {
  const n = map.n;
  const P = CONFIG.art.ground.decor;
  const g = buildGroundDetail(map);
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const any4 = (i: number, j: number, f: (k: number, ni: number, nj: number) => boolean) =>
    N4.some(([a, b]) => map.inside(i + a, j + b) && f(map.idx(i + a, j + b), i + a, j + b));
  const any8 = (i: number, j: number, f: (k: number) => boolean) => {
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && map.inside(i + a, j + b) && f(map.idx(i + a, j + b))) return true;
    return false;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      if (only && !only(i, j)) continue;
      if (map.decor[k] !== Decor.None || map.prop[k] !== Prop.None || map.building[k] >= 0 || map.ramp[k] >= 0) continue;
      const gr = map.ground[k], lv = map.level[k];
      const r = rnd();
      // water next to land (not by the bridge, where boats would cross)
      if (gr === Ground.Water || gr === Ground.Shallow) {
        const shore = any8(i, j, (q) => !map.isWater(q % n, (q / n) | 0) && map.ground[q] !== Ground.Bridge);
        const bridge = any8(i, j, (q) => map.ground[q] === Ground.Bridge);
        if (shore && !bridge && r < P.lilyPads) map.decor[k] = Decor.LilyPads;
        continue;
      }
      if (gr !== Ground.Grass && gr !== Ground.Dirt && gr !== Ground.Sand) continue;
      // the foot of a cliff: a higher plain (not a ramp) right next to this tile
      const cliffFoot = any4(i, j, (q) => map.level[q] > lv && map.ramp[q] < 0);
      if (cliffFoot) { if (r < P.scree) map.decor[k] = Decor.Scree; continue; }
      // land next to water at the same height
      const wet = any4(i, j, (q) => map.isWater(q % n, (q / n) | 0) && map.level[q] === lv);
      if (wet) { if (r < P.reeds) map.decor[k] = Decor.Reeds; continue; }
      if (gr === Ground.Sand) continue;
      const tree = any4(i, j, (q) => map.prop[q] === Prop.Tree);
      const autumn = any8(i, j, (q) => map.prop[q] === Prop.Tree && map.sub[q] === TreeKind.Autumn);
      if (autumn && gr === Ground.Grass && r < P.leaves) { map.decor[k] = Decor.Leaves; continue; }
      if (tree) {
        if (r < P.mushrooms) map.decor[k] = Decor.Mushrooms;
        else if (r < P.mushrooms + P.stumps) map.decor[k] = Decor.Stump;
        else if (g.forest[k] > 0.35 && g.wear[k] < 0.1 && r < P.mushrooms + P.stumps + P.logs) map.decor[k] = Decor.Log;
        continue;
      }
      if (g.forest[k] > 0.35 && g.wear[k] < 0.1 && r < P.logs) { map.decor[k] = Decor.Log; continue; }
      if (gr === Ground.Grass && g.forest[k] < 0.2 && g.wear[k] < 0.2 && r < P.clover) { map.decor[k] = Decor.Clover; continue; }
      if (r > 1 - P.stones) map.decor[k] = Decor.Stones;
    }
}
