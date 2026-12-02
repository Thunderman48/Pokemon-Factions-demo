// Vector terrain for the hand-painted (non-pixel) pack: every tile top and cliff face is a smooth
// filled polygon with slight per-tile colour variation (low-poly look), with stair and plank lines,
// flower dots, foam along the shore and soft layered shadows. Raised tiles become separate depth-
// sorted shapes so Pokémon behind cliffs are hidden correctly.
import { Container, Graphics } from 'pixi.js';
import type { VectorStyle } from '../packs/types';
import { M, SUN } from '../render/materials';
import type { Caster } from '../render/shadows';
import { terrainPolys, type Proj, type TPoly } from '../render/terrain';
import { hash2 } from '../render/util';
import type { GameMap } from '../sim/map';

export interface VectorTerrain {
  ground: Graphics;
  water: Graphics;
  shadows: Graphics;
  blocks: { g: Graphics; key: number }[];
}

function vary(c: number, f: number): number {
  const r = Math.min(255, ((c >> 16) & 255) * f), g = Math.min(255, ((c >> 8) & 255) * f), b = Math.min(255, (c & 255) * f);
  return (r << 16) | (g << 8) | b;
}

export function buildVectorTerrain(map: GameMap, v: VectorStyle, proj: Proj, casters: Caster[]): VectorTerrain {
  const n = map.n;
  const ground = new Graphics();
  const water = new Graphics();
  const shadows = new Graphics();
  const blocks = new Map<number, Graphics>();
  const polys = terrainPolys(map, proj);
  const P = (x: number, y: number, z: number) => proj.p(x, y, z);
  const flat = (pts: [number, number, number][]) => pts.flatMap(([x, y, z]) => P(x, y, z));

  const colorOf = (q: TPoly): number => {
    const k = q.owner, i = k % n, j = (k / n) | 0;
    const f = 0.965 + hash2(i, j, 3) * 0.07;
    const lv = Math.round(Math.max(...q.pts.map((p) => p[2])));
    if (q.face !== 0) {
      if (q.mat === M.Bank) return vary(v.bank, q.face === 1 ? 0.8 : 1);
      if (q.mat === M.BridgeSide) return vary(v.bridgeLine, q.face === 1 ? 0.8 : 1);
      return q.face === 1 ? v.cliffDark : v.cliffLit;
    }
    const slope = q.n[2] < 0.98 ? (q.n[0] * SUN[0] + q.n[1] * SUN[1] + q.n[2] * SUN[2] > 0.84 ? 1.06 : 0.9) : 1;
    switch (q.mat) {
      case M.Grass: case M.Flowers: {
        const set = lv >= 2 ? v.grassTop : lv === 1 ? v.grassHigh : v.grass;
        return vary(set[Math.floor(hash2(i, j, 1) * set.length)], f * slope);
      }
      case M.TallGrass: return vary(v.tall, f);
      case M.Dirt: return vary(v.dirt, f * slope);
      case M.Sand: return vary(v.sand, f);
      case M.Paved: return vary(v.paved, f);
      case M.Stairs: return vary(v.stairs, slope);
      case M.Bridge: return vary(v.bridge, f);
      case M.Shallow: return v.shallow;
      case M.Water: return v.water;
      default: return vary(v.grass[1], f);
    }
  };

  const target = (q: TPoly): Graphics => {
    const i = q.owner % n, j = (q.owner / n) | 0;
    if (q.face === 0 && (q.mat === M.Water || q.mat === M.Shallow)) return water;
    if (!map.raised(i, j)) return ground;
    let g = blocks.get(q.owner);
    if (!g) { g = new Graphics(); blocks.set(q.owner, g); }
    return g;
  };

  // faces first, then tops (per target this keeps tops in front of their own faces)
  const ordered = [...polys].sort((a, b) => (a.face === 0 ? 1 : 0) - (b.face === 0 ? 1 : 0));
  for (const q of ordered) {
    const g = target(q);
    g.poly(flat(q.pts)).fill({ color: colorOf(q) });
    if (q.face !== 0 && q.mat === M.Cliff) {
      // darker band along the bottom of cliff faces
      const [a, b, c, d] = q.pts;
      const t = 0.32;
      const lerp = (p: [number, number, number], r: [number, number, number]) => [p[0] + (r[0] - p[0]) * (1 - t), p[1] + (r[1] - p[1]) * (1 - t), p[2] + (r[2] - p[2]) * (1 - t)] as [number, number, number];
      g.poly(flat([lerp(a, d), lerp(b, c), c, d])).fill({ color: v.cliffBand, alpha: 0.55 });
      g.poly(flat([a, b, lerp(b, c), lerp(a, d)])).stroke({ width: 0.8, color: 0x000000, alpha: 0.15 });
    }
    if (q.face === 0) detail(g, q, v, map, P);
  }

  // foam along shores
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (!map.isWater(i, j)) continue;
      const z = map.heightAt(i + 0.5, j + 0.5);
      const edge = (di: number, dj: number, a: [number, number], b: [number, number]) => {
        const ni = i + di, nj = j + dj;
        if (!map.inside(ni, nj) || map.isWater(ni, nj)) return;
        const [x0, y0] = P(a[0], a[1], z), [x1, y1] = P(b[0], b[1], z);
        water.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: proj.T * 0.12, color: v.foam, alpha: 0.9, cap: 'round' });
      };
      edge(0, -1, [i, j], [i + 1, j]);
      edge(1, 0, [i + 1, j], [i + 1, j + 1]);
      edge(0, 1, [i, j + 1], [i + 1, j + 1]);
      edge(-1, 0, [i, j], [i, j + 1]);
    }

  // soft shadows: a few nested translucent shapes instead of a blur filter
  const sdx = (-SUN[0] / SUN[2]) * 0.9, sdy = (-SUN[1] / SUN[2]) * 0.9;
  const raisedShadows: { g: Graphics; key: number }[] = [];
  for (const c of casters) {
    const g = c.base >= 0.5 ? new Graphics() : shadows;
    if (c.kind === 'blob') {
      const [cx, cy] = P(c.x + sdx * c.height, c.y + sdy * c.height, c.base);
      for (const [f, a] of [[1.25, 0.07], [1.05, 0.08], [0.8, 0.1]] as const)
        g.ellipse(cx, cy, c.r * proj.T * 1.35 * f, c.r * proj.T * 0.68 * f).fill({ color: v.shadow, alpha: a * (v.shadowAlpha / 0.25) });
    } else {
      const pts: [number, number][] = [];
      for (const [x, y] of [[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]]) {
        pts.push([x, y], [x + sdx * c.height, y + sdy * c.height]);
      }
      const hull = convexHull(pts);
      for (const [grow, a] of [[0.12, 0.07], [0, 0.16]] as const) {
        const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
        const grown = hull.map(([x, y]) => [x + (x - cx) * grow * 0.3 + Math.sign(x - cx) * grow, y + (y - cy) * grow * 0.3 + Math.sign(y - cy) * grow] as [number, number]);
        g.poly(grown.flatMap(([x, y]) => P(x, y, c.base))).fill({ color: v.shadow, alpha: a * (v.shadowAlpha / 0.25) });
      }
    }
    if (g !== shadows) raisedShadows.push({ g, key: (c.kind === 'blob' ? c.x + c.y : (c.x0 + c.x1 + c.y0 + c.y1) / 2) + c.base - 0.6 });
  }

  const out: VectorTerrain = { ground, water, shadows, blocks: [] };
  for (const [k, g] of blocks) {
    const i = k % n, j = (k / n) | 0;
    out.blocks.push({ g, key: i + j + map.topHeight(i, j) });
  }
  out.blocks.push(...raisedShadows);
  return out;
}

/** Small painted details on a tile top. */
function detail(g: Graphics, q: TPoly, v: VectorStyle, map: GameMap, P: (x: number, y: number, z: number) => [number, number]) {
  const n = map.n;
  const i = q.owner % n, j = (q.owner / n) | 0;
  const [nw, ne, se, sw] = q.pts.map((p) => p[2]);
  const at = (fx: number, fy: number) => {
    const z = nw * (1 - fx) * (1 - fy) + ne * fx * (1 - fy) + se * fx * fy + sw * (1 - fx) * fy;
    return P(i + fx, j + fy, z);
  };
  const line = (a: [number, number], b: [number, number], color: number, width = 0.9, alpha = 0.8) =>
    g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ width, color, alpha });
  switch (q.mat) {
    case M.Paved:
      line(at(0.5, 0), at(0.5, 1), v.pavedLine);
      line(at(0, 0.5), at(1, 0.5), v.pavedLine);
      break;
    case M.Stairs: {
      const alongY = Math.abs(nw - sw) > Math.abs(nw - ne); // height changes along y
      for (const t of [0.25, 0.5, 0.75]) line(alongY ? at(0, t) : at(t, 0), alongY ? at(1, t) : at(t, 1), v.stairLine, 1.1);
      break;
    }
    case M.Bridge:
      for (const t of [0.25, 0.5, 0.75]) line(at(t, 0), at(t, 1), v.bridgeLine, 1);
      break;
    case M.Flowers:
      for (let k = 0; k < 5; k++) {
        const [x, y] = at(0.15 + hash2(i, j, 10 + k) * 0.7, 0.15 + hash2(i, j, 20 + k) * 0.7);
        g.circle(x, y, 1.3).fill({ color: v.flowers[k % v.flowers.length] });
      }
      break;
    case M.Grass:
      if (hash2(i, j, 9) < 0.06) {
        const [x, y] = at(0.3 + hash2(i, j, 4) * 0.4, 0.3 + hash2(i, j, 5) * 0.4);
        g.circle(x, y, 1.1).fill({ color: v.flowers[1] });
      }
      break;
  }
}

function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

export type { Container };
