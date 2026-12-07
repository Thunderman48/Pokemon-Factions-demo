// Terrain bake: tile tops and cliff/bank faces → G-buffer (per pixel: surface, world position,
// depth) → light, shadows, occlusion → the art pack's terrain shader → RGBA chunks.
// Runs inside the bake worker.
import type { PixelPack, Sprite2D, Surface } from '../packs/types';
import { cutSide, Decor, GameMap, Ground } from '../sim/map';
import { detailAt, type GroundDetail } from '../sim/groundDetail';
import { M, SUN } from './materials';
import type { ShadowGrids } from './shadows';
import { borderAt, gridAt, LAYER_MATS, layerAt, type EdgeField } from './edges';

type V3 = [number, number, number];

export interface TPoly {
  pts: V3[];
  mat: M;
  /** 0 top, 1 +x, 2 +y (only visible faces are generated). */
  face: number;
  owner: number; // tile index
  n: V3;
  // projected bounds (global px)
  bx0: number; by0: number; bx1: number; by1: number;
}

export interface Proj {
  T: number;
  H: number;
  p(x: number, y: number, z: number): [number, number];
}

export function makeProj(T: number, H: number): Proj {
  return { T, H, p: (x, y, z) => [(x - y) * T, ((x + y) * T) / 2 - z * H] };
}

function topMat(map: GameMap, k: number): M {
  const g = map.ground[k];
  const ri = map.ramp[k];
  if (ri >= 0 && map.ramps[ri].stairs) return M.Stairs;
  switch (g) {
    case Ground.TallGrass: return M.TallGrass;
    case Ground.Flowers: return M.Flowers;
    case Ground.Dirt: return M.Dirt;
    case Ground.Paved: return M.Paved;
    case Ground.Sand: return M.Sand;
    case Ground.Shallow: return M.Shallow;
    case Ground.Water: return M.Water;
    case Ground.Bridge: return M.Bridge;
    default: return M.Grass;
  }
}

/** Where to read the height of a cut-off corner (just inside the diagonal neighbour). */
const CUT_PROBE: ((i: number, j: number) => [number, number])[] = [
  (i, j) => [i + 0.5, j + 0.5], (i, j) => [i - 0.5, j - 0.5], (i, j) => [i + 1.5, j - 0.5], (i, j) => [i + 1.5, j + 1.5], (i, j) => [i - 0.5, j + 1.5],
];

/** Cliff wall material: cut stone for the ruin hilltop (level 2 and up), natural rock everywhere else. */
function faceMat(map: GameMap, k: number): M {
  // cut stone only for the ruin hilltop; every other cliff (and the boundary mountains) is natural rock
  return map.level[k] >= 2 && map.inPlay(k % map.n, (k / map.n) | 0) ? M.Cliff : M.RockCliff;
}

/** Tile tops + visible faces (+x, +y, and the diagonal of a cut corner) with materials. */
export function terrainPolys(map: GameMap, proj: Proj): TPoly[] {
  const n = map.n;
  const out: TPoly[] = [];
  const bound = (q: TPoly) => {
    q.bx0 = Infinity; q.by0 = Infinity; q.bx1 = -Infinity; q.by1 = -Infinity;
    for (const v of q.pts) {
      const [sx, sy] = proj.p(v[0], v[1], v[2]);
      q.bx0 = Math.min(q.bx0, sx); q.by0 = Math.min(q.by0, sy); q.bx1 = Math.max(q.bx1, sx); q.by1 = Math.max(q.by1, sy);
    }
    return q;
  };
  const heights = (i: number, j: number) => map.cornerHeights(i, j);
  const UP: V3 = [0, 0, 1];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      const [nw, ne, se, sw] = heights(i, j);
      const cut = map.cliffCut(i, j);
      if (cut) {
        // a corner cut off diagonally: a high triangle, the cut-off triangle at the lower height, and
        // (for the corner facing the camera) a diagonal cliff face between them
        const h = nw, zl = map.heightAt(...CUT_PROBE[cut](i, j));
        const P: V3[] = [[i, j, h], [i + 1, j, h], [i + 1, j + 1, h], [i, j + 1, h]];
        const L = (v: V3): V3 => [v[0], v[1], zl];
        const c = cut - 1; // index of the cut corner in P (NW, NE, SE, SW)
        const hi = [P[(c + 1) % 4], P[(c + 2) % 4], P[(c + 3) % 4]];
        const lo = [L(P[(c + 3) % 4]), L(P[c]), L(P[(c + 1) % 4])];
        const mat = topMat(map, k);
        out.push(bound({ pts: hi, mat, face: 0, owner: k, n: UP, bx0: 0, by0: 0, bx1: 0, by1: 0 }));
        out.push(bound({ pts: lo, mat, face: 0, owner: k, n: UP, bx0: 0, by0: 0, bx1: 0, by1: 0 }));
        if (cut === 3) {
          const a = P[1], b = P[3];
          out.push(bound({
            pts: [a, b, L(b), L(a)], mat: faceMat(map, k), face: 3, owner: k, n: [Math.SQRT1_2, Math.SQRT1_2, 0],
            bx0: 0, by0: 0, bx1: 0, by1: 0,
          }));
        }
      } else {
      // top normal from corner heights
      const dzdx = ((ne + se) - (nw + sw)) / 2, dzdy = ((sw + se) - (nw + ne)) / 2;
      const l = Math.hypot(dzdx, dzdy, 1);
      out.push(bound({
        pts: [[i, j, nw], [i + 1, j, ne], [i + 1, j + 1, se], [i, j + 1, sw]],
        mat: topMat(map, k), face: 0, owner: k, n: [-dzdx / l, -dzdy / l, 1 / l],
        bx0: 0, by0: 0, bx1: 0, by1: 0,
      }));
      }
      // +x face (east edge) and +y face (south edge), where the neighbour is lower
      const faceTo = (ni: number, nj: number, a: V3, b: V3, nrm: V3, face: number) => {
        let za: number, zb: number;
        if (map.inside(ni, nj)) {
          const nc = heights(ni, nj);
          // neighbour corner heights at the shared edge
          if (face === 1) { za = nc[0]; zb = nc[3]; } // neighbour's NW (shared with our NE), SW (our SE)
          else { za = nc[0]; zb = nc[1]; } // neighbour's NW (our SW), NE (our SE)
        } else return; // the map simply ends (the boundary fades to black there): no skirt
        if (a[2] <= za + 1e-4 && b[2] <= zb + 1e-4) return;
        const nk = map.inside(ni, nj) ? map.idx(ni, nj) : -1;
        const g = map.ground[k];
        let mat = faceMat(map, k);
        if (g === Ground.Bridge) mat = M.BridgeSide;
        else if (nk >= 0 && (map.ground[nk] === Ground.Water || map.ground[nk] === Ground.Shallow) && Math.max(a[2] - za, b[2] - zb) < 0.3) mat = M.Bank;
        out.push(bound({
          pts: [a, b, [b[0], b[1], Math.min(zb, b[2])], [a[0], a[1], Math.min(za, a[2])]],
          mat, face, owner: k, n: nrm, bx0: 0, by0: 0, bx1: 0, by1: 0,
        }));
      };
      // with a cut corner, only the side whose two ends both stay high keeps its wall
      if (cut !== 2 && cut !== 3) faceTo(i + 1, j, [i + 1, j, ne], [i + 1, j + 1, se], [1, 0, 0], 1);
      if (cut !== 3 && cut !== 4) faceTo(i, j + 1, [i, j + 1, sw], [i + 1, j + 1, se], [0, 1, 0], 2);
    }
  return out;
}

export interface Chunk {
  x: number; // global px of top-left
  y: number;
  w: number;
  h: number;
  data: Uint8ClampedArray; // land layer (alpha 0 = see the water layer below)
  water: Uint8ClampedArray | null; // water layer (null if the chunk has no water)
  /** Chunk index in the grid (row * cols + col). */
  cell?: number;
  /** The same layers compressed as PNG (set by the worker; then `data` / `water` are empty). */
  png?: Blob;
  waterPng?: Blob | null;
}

export interface TileInfo {
  /** Bits: 1 = -y lower, 2 = +x lower, 4 = +y lower, 8 = -x lower (cliff rims on tops). */
  lower: Uint8Array;
  /** Bits for 8 neighbours that are higher (for ambient occlusion at cliff bases). */
  higher: Uint8Array;
  /** Tile is within 2 tiles of water (needs shore distance). */
  nearWater: Uint8Array;
  /** Top material per tile, and whether any 8-neighbour has a different one. */
  mat: Uint8Array;
  diff: Uint8Array;
  top: Float32Array; // top height (max corner)
}

const N8: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

export function tileInfo(map: GameMap): TileInfo {
  const n = map.n;
  const top = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) top[map.idx(i, j)] = map.topHeight(i, j);
  const lower = new Uint8Array(n * n), higher = new Uint8Array(n * n), nearWater = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      const h = map.ramp[k] >= 0 ? map.heightAt(i + 0.5, j + 0.5) : top[k];
      for (let d = 0; d < 8; d++) {
        const [di, dj] = N8[d];
        const ni = i + di, nj = j + dj;
        if (!map.inside(ni, nj)) continue;
        const nk = map.idx(ni, nj);
        const nh = map.ramp[nk] >= 0 ? map.heightAt(ni + 0.5, nj + 0.5) : top[nk];
        if (d < 4 && nh < h - 0.3 && map.ramp[k] < 0) lower[k] |= 1 << d;
        if (nh > h + 0.3 && map.ramp[nk] < 0) higher[k] |= 1 << d;
      }
      let near = false;
      for (let dj = -2; dj <= 2 && !near; dj++) for (let di = -2; di <= 2; di++) {
        const ni = i + di, nj = j + dj;
        if (map.inside(ni, nj) && map.isWater(ni, nj)) { near = true; break; }
      }
      nearWater[k] = near ? 1 : 0;
    }
  const mat = new Uint8Array(n * n), diff = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) mat[k] = topMat(map, k);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      for (const [di, dj] of N8) {
        const ni = i + di, nj = j + dj;
        if (map.inside(ni, nj) && mat[map.idx(ni, nj)] !== mat[k]) { diff[k] = 1; break; }
      }
    }
  return { lower, higher, nearWater, top, mat, diff };
}

/** Distance from point (x, y) to the unit square of tile (i, j). */
function distToTile(x: number, y: number, i: number, j: number): number {
  const dx = x < i ? i - x : x > i + 1 ? x - i - 1 : 0;
  const dy = y < j ? j - y : y > j + 1 ? y - j - 1 : 0;
  return Math.hypot(dx, dy);
}

export interface BakeTerrainInput {
  map: GameMap;
  pack: PixelPack;
  proj: Proj;
  polys: TPoly[];
  info: TileInfo;
  shadows: ShadowGrids;
  decor: Map<string, Sprite2D | null>;
  occluderTiles: Set<number>;
  edges: EdgeField;
  ground: GroundDetail;
  /** Optional speed-up: only these polygons / decor tiles can touch the chunk (ascending order, so overlaps draw the same). */
  polyIds?: number[];
  decorTiles?: number[];
}

export interface OccluderPiece {
  tile: number;
  key: number;
  x: number; // global px
  y: number;
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

/**
 * Shade one chunk. Writes occluder pixels into `occ` (pieces for blocks that can hide units).
 */
export function bakeChunk(inp: BakeTerrainInput, cx: number, cy: number, cw: number, ch: number, occ: Map<number, OccluderPiece>): Chunk {
  const { map, pack, proj, polys, info, shadows, edges, ground } = inp;
  const n = map.n;
  // 1 px border so outlines see their neighbours
  const X0 = cx - 1, Y0 = cy - 1, W = cw + 2, Hh = ch + 2;
  const size = W * Hh;
  const depth = new Float32Array(size).fill(-Infinity);
  const pidx = new Int32Array(size).fill(-1);
  const wxA = new Float32Array(size), wyA = new Float32Array(size), wzA = new Float32Array(size);
  const kz = proj.H / proj.T;

  // ---------- geometry pass ----------
  const ids = inp.polyIds;
  const count = ids ? ids.length : polys.length;
  for (let qi = 0; qi < count; qi++) {
    const q = ids ? ids[qi] : qi;
    const pl = polys[q];
    if (pl.bx1 < X0 || pl.bx0 > X0 + W || pl.by1 < Y0 || pl.by0 > Y0 + Hh) continue;
    const s = pl.pts.map((v) => { const [sx, sy] = proj.p(v[0], v[1], v[2]); return [sx - X0, sy - Y0]; });
    for (let t = 1; t + 1 < s.length; t++) {
      const a = s[0], b = s[t], c = s[t + 1];
      const A = pl.pts[0], B = pl.pts[t], C = pl.pts[t + 1];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-9) continue;
      const inv = 1 / area;
      const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
      const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
      const maxY = Math.min(Hh - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = minY; y <= maxY; y++) {
        const py = y + 0.5;
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5;
          const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) * inv;
          const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) * inv;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const wx = w0 * A[0] + w1 * B[0] + w2 * C[0];
          const wy = w0 * A[1] + w1 * B[1] + w2 * C[1];
          const wz = w0 * A[2] + w1 * B[2] + w2 * C[2];
          const d = (wx + wy) * kz + wz + (pl.face === 0 ? 0.0005 : 0);
          const k = y * W + x;
          if (d > depth[k]) { depth[k] = d; pidx[k] = q; wxA[k] = wx; wyA[k] = wy; wzA[k] = wz; }
        }
      }
    }
  }

  // ---------- shading pass ----------
  const land = new Uint8ClampedArray(size * 4);
  let water: Uint8ClampedArray | null = null;
  const s: Surface = {
    mat: 0, face: 0, wx: 0, wy: 0, wz: 0, nx: 0, ny: 0, nz: 1, u: 0, v: 0, sx: 0, sy: 0, T: proj.T,
    ndl: 0, shadow: 0, ao: 0, edge: 9, shore: 9, border: 9, borderMat: 0, forest: 0, wear: 0, tint: 0, part: 0, hz: 0, faceH: 0, pu: 0, pv: 0,
  };
  for (let y = 0; y < Hh; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const q = pidx[k];
      if (q < 0) continue;
      const pl = polys[q];
      const wx = wxA[k], wy = wyA[k], wz = wzA[k];
      const tile = pl.owner;
      const ti = tile % n, tj = (tile / n) | 0;
      s.mat = pl.mat; s.face = pl.face;
      s.wx = wx; s.wy = wy; s.wz = wz;
      s.nx = pl.n[0]; s.ny = pl.n[1]; s.nz = pl.n[2];
      s.sx = x + X0; s.sy = y + Y0;
      s.ndl = s.nx * SUN[0] + s.ny * SUN[1] + s.nz * SUN[2];
      s.tint = map.variant[tile];
      s.part = tile;
      // organic borders: the ground material comes from the smooth fields, not the tile
      let layer = -1;
      const organic = !edges.fixed[tile] && (pl.face === 0 || pl.mat === M.Bank);
      if (organic) {
        layer = layerAt(edges, tile, wx, wy);
        s.mat = LAYER_MATS[layer];
        if (pl.face !== 0) { s.face = 0; s.nx = 0; s.ny = 0; s.nz = 1; s.ndl = SUN[2]; }
      }
      if (s.face === 0) {
        s.u = wx; s.v = wy;
        // distance to a cliff rim
        const lm = info.lower[tile];
        let e = 9;
        if (lm) {
          const fx = wx - ti, fy = wy - tj;
          if (lm & 1) e = Math.min(e, fy);
          if (lm & 2) e = Math.min(e, 1 - fx);
          if (lm & 4) e = Math.min(e, 1 - fy);
          if (lm & 8) e = Math.min(e, fx);
        }
        s.edge = e;
        s.faceH = 0;
        // occlusion at the base of higher ground
        const hm = info.higher[tile];
        let ao = 0;
        if (hm) {
          const fx = wx - ti, fy = wy - tj;
          const side = (dist: number) => { const t = 1 - dist / 0.7; if (t > 0) ao = Math.max(ao, t * t); };
          if (hm & 1) side(fy);
          if (hm & 2) side(1 - fx);
          if (hm & 4) side(1 - fy);
          if (hm & 8) side(fx);
          if (hm & 16) side(Math.hypot(1 - fx, fy));
          if (hm & 32) side(Math.hypot(1 - fx, 1 - fy));
          if (hm & 64) side(Math.hypot(fx, 1 - fy));
          if (hm & 128) side(Math.hypot(fx, fy));
        }
        // a cut corner: the lip follows the diagonal; the cut-off triangle is low ground at the cliff's foot
        const cut = map.cliffCut(ti, tj);
        if (cut) {
          const dd = cutSide(cut, wx - ti, wy - tj);
          if (wz < info.top[tile] - 0.25) { s.edge = 9; const t = 1 - Math.abs(dd) / 0.7; if (t > 0) ao = Math.max(ao, t * t); }
          else s.edge = Math.min(s.edge, dd);
        }
        s.ao = ao;
      } else {
        s.u = pl.face === 1 ? wy : wx;
        s.v = wz;
        const zTop = Math.max(pl.pts[0][2], pl.pts[1][2]);
        const zBot = Math.min(pl.pts[2][2], pl.pts[3][2]);
        const along = pl.face === 1 ? (wy - pl.pts[0][1]) / (pl.pts[1][1] - pl.pts[0][1] || 1) : (wx - pl.pts[0][0]) / (pl.pts[1][0] - pl.pts[0][0] || 1);
        const bot = pl.pts[3][2] + (pl.pts[2][2] - pl.pts[3][2]) * along;
        s.edge = wz - bot;
        s.faceH = zTop - zBot;
        s.ao = Math.max(0, 1 - s.edge / 0.35) * 0.6;
      }
      // shore distance (from the smooth water edge)
      let shore = 9;
      if (info.nearWater[tile] || edges.near[tile]) {
        const wetHere = layer >= 0 ? layer >= 6 : map.isWater(ti, tj);
        shore = Math.min(9, gridAt(wetHere ? edges.toLand : edges.toWater, edges, wx, wy));
      }
      s.shore = shore;
      // border to a different ground material (for rims and grass creeping over paths)
      let border = 9, bmat = 0;
      if (layer >= 0) [border, bmat] = borderAt(edges, tile, wx, wy, layer);
      else if (pl.face === 0 && info.diff[tile]) {
        const myMat = info.mat[tile];
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ni = ti + di, nj = tj + dj;
            if ((di === 0 && dj === 0) || !map.inside(ni, nj)) continue;
            const nm = info.mat[map.idx(ni, nj)];
            if (nm === myMat) continue;
            const d = distToTile(wx, wy, ni, nj);
            if (d < border) { border = d; bmat = nm; }
          }
      }
      s.border = border; s.borderMat = bmat;
      // ground variety tones
      if (s.face === 0) { s.forest = detailAt(ground, ground.forest, wx, wy); s.wear = detailAt(ground, ground.wear, wx, wy); }
      else { s.forest = 0; s.wear = 0; }
      // cast shadows
      s.shadow = pl.face === 0 ? shadows.sample(wx, wy, wz) : shadows.sampleObj(wx + pl.n[0] * 0.05, wy + pl.n[1] * 0.05, wz) * 0.7;
      const o = k * 4;
      const isWater = pack.shadeTerrain(s, land, o);
      if (isWater) {
        if (!water) water = new Uint8ClampedArray(size * 4);
        pack.shadeWater(s, water, o);
        land[o + 3] = 0;
      }
    }

  // ---------- decor stamps ----------
  stampDecor(inp, X0, Y0, W, Hh, pidx, land);

  // ---------- terrain silhouette outline ----------
  const oc = pack.terrainOutline;
  if (oc) {
    const mark = new Uint8Array(size);
    for (let y = 1; y < Hh - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = y * W + x;
        if (pidx[k] < 0) continue;
        const d = depth[k];
        // a neighbour clearly farther away (above/left/right) means we're on a silhouette edge
        if (d - depth[k - W] > 0.55 || d - depth[k - 1] > 0.55 || d - depth[k + 1] > 0.55) mark[k] = 1;
      }
    for (let k = 0; k < size; k++) if (mark[k]) {
      const o = k * 4;
      land[o] = oc[0]; land[o + 1] = oc[1]; land[o + 2] = oc[2]; land[o + 3] = 255;
    }
  }

  // ---------- crop the border, collect occluder pixels ----------
  const outLand = new Uint8ClampedArray(cw * ch * 4);
  const outWater = water ? new Uint8ClampedArray(cw * ch * 4) : null;
  for (let y = 0; y < ch; y++) {
    const src = ((y + 1) * W + 1) * 4;
    outLand.set(land.subarray(src, src + cw * 4), y * cw * 4);
    if (water && outWater) outWater.set(water.subarray(src, src + cw * 4), y * cw * 4);
  }
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const k = (y + 1) * W + (x + 1);
      const q = pidx[k];
      if (q < 0) continue;
      const tile = polys[q].owner;
      const piece = occ.get(tile);
      if (!piece) continue;
      const gx = cx + x - piece.x, gy = cy + y - piece.y;
      if (gx < 0 || gy < 0 || gx >= piece.w || gy >= piece.h) continue;
      const o = k * 4, po = (gy * piece.w + gx) * 4;
      piece.data[po] = land[o]; piece.data[po + 1] = land[o + 1]; piece.data[po + 2] = land[o + 2]; piece.data[po + 3] = land[o + 3];
    }
  return { x: cx, y: cy, w: cw, h: ch, data: outLand, water: outWater };
}

/** Stamp small flat decorations (stones, mushrooms, stumps, leaves, rubble) onto the ground. */
function stampDecor(inp: BakeTerrainInput, X0: number, Y0: number, W: number, Hh: number, pidx: Int32Array, land: Uint8ClampedArray) {
  const { map, proj, polys } = inp;
  const n = map.n;
  const tiles = inp.decorTiles;
  const count = tiles ? tiles.length : n * n;
  for (let ti = 0; ti < count; ti++) {
      const k = tiles ? tiles[ti] : ti;
      const i = k % n, j = (k - i) / n;
      const d = map.decor[k];
      if (d === Decor.None) continue;
      const spr = inp.decor.get(`${d}:${map.variant[k] % 3}`);
      if (!spr) continue;
      const z = map.heightAt(i + 0.5, j + 0.5);
      const [sx, sy] = proj.p(i + 0.5, j + 0.5, z);
      const left = Math.round(sx - spr.ax) - X0, top = Math.round(sy - spr.ay) - Y0;
      if (left > W || top > Hh || left + spr.w < 0 || top + spr.h < 0) continue;
      for (let y = 0; y < spr.h; y++)
        for (let x = 0; x < spr.w; x++) {
          const gx = left + x, gy = top + y;
          if (gx < 0 || gy < 0 || gx >= W || gy >= Hh) continue;
          const so = (y * spr.w + x) * 4;
          const a = spr.data[so + 3];
          if (!a) continue;
          const pk = gy * W + gx;
          const q = pidx[pk];
          if (q < 0 || polys[q].face !== 0) continue;
          // same ground height (water next to the shore counts, so reeds and lily pads aren't clipped)
          const ok = polys[q].owner === k || Math.abs(map.topHeight(polys[q].owner % n, (polys[q].owner / n) | 0) - z) < 0.2;
          if (!ok) continue;
          const o = pk * 4;
          const t = a / 255;
          land[o] = land[o] * (1 - t) + spr.data[so] * t;
          land[o + 1] = land[o + 1] * (1 - t) + spr.data[so + 1] * t;
          land[o + 2] = land[o + 2] * (1 - t) + spr.data[so + 2] * t;
          land[o + 3] = 255;
        }
    }
}
