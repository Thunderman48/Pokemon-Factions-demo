// World-space textured polygons for terrain (tile tops, cliff faces, ramp) and buildings.
// The same polygons are rasterised into pixel art by the 2D views and turned into meshes by the 3D view,
// so every style shows the same geometry with the same art.
import type { BuildingArt } from '../art/ArtPack';
import type { Building, GameMap } from '../sim/map';

export type TexRef = 'atlas' | 'face' | 'front' | 'side' | 'roof';

export interface Poly {
  pts: [number, number, number][]; // world x, y, z (z in height levels)
  uv: [number, number][]; // texture px
  tex: TexRef;
  n: [number, number, number]; // outward normal
  shade: number;
  /** Tile index of the raised block this belongs to, or -1 for low ground / buildings. */
  owner: number;
}

const L = (() => {
  const v = [-0.35, 0.55, 1];
  const len = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / len) as [number, number, number];
})();

/** Simple baked lighting from the upper left-front, so faces read in every view. */
export function shadeFor(n: [number, number, number]): number {
  const d = n[0] * L[0] + n[1] * L[1] + n[2] * L[2];
  return 0.55 + (0.45 * Math.max(0, d)) / L[2];
}

function poly(pts: [number, number, number][], uv: [number, number][], tex: TexRef, n: [number, number, number], owner: number): Poly {
  return { pts, uv, tex, n, shade: shadeFor(n), owner };
}

export interface TerrainPolys {
  /** One top polygon per tile, indexed by tile index. */
  tops: Poly[];
  /** Cliff faces and ramp sides, owned by the higher tile. */
  faces: Poly[];
}

/** facePx = cliff face texture height (one level). */
export function terrainPolys(map: GameMap, T: number, facePx: number): TerrainPolys {
  const n = map.n;
  const tops: Poly[] = [];
  const faces: Poly[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = map.idx(i, j);
      const [nw, ne, se, sw] = map.cornerHeights(i, j);
      let nrm: [number, number, number] = [0, 0, 1];
      if (nw !== sw) { const s = nw - sw; const len = Math.hypot(s, 1); nrm = [0, s / len, 1 / len]; }
      tops.push(poly(
        [[i, j, nw], [i + 1, j, ne], [i + 1, j + 1, se], [i, j + 1, sw]],
        [[i * T, j * T], [(i + 1) * T, j * T], [(i + 1) * T, (j + 1) * T], [i * T, (j + 1) * T]],
        'atlas', nrm, map.raised(i, j) ? k : -1,
      ));
    }
  // Faces wherever a tile edge is higher than the neighbour's matching edge.
  const vOf = (z: number) => (1 - z) * facePx;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (!map.raised(i, j)) continue;
      const k = map.idx(i, j);
      const [nw, ne, se, sw] = map.cornerHeights(i, j);
      const edges: { di: number; dj: number; a: [number, number, number]; b: [number, number, number]; nrm: [number, number, number] }[] = [
        { di: 0, dj: 1, a: [i, j + 1, sw], b: [i + 1, j + 1, se], nrm: [0, 1, 0] },
        { di: 1, dj: 0, a: [i + 1, j + 1, se], b: [i + 1, j, ne], nrm: [1, 0, 0] },
        { di: 0, dj: -1, a: [i + 1, j, ne], b: [i, j, nw], nrm: [0, -1, 0] },
        { di: -1, dj: 0, a: [i, j, nw], b: [i, j + 1, sw], nrm: [-1, 0, 0] },
      ];
      for (const e of edges) {
        const ni = i + e.di, nj = j + e.dj;
        if (!map.inside(ni, nj)) continue;
        const nc = map.cornerHeights(ni, nj);
        // neighbour heights at the same two corner points
        const hAt = (x: number, y: number) => {
          const cx = x - ni, cy = y - nj; // 0 or 1 within neighbour
          return cx === 0 ? (cy === 0 ? nc[0] : nc[3]) : cy === 0 ? nc[1] : nc[2];
        };
        const za = hAt(e.a[0], e.a[1]), zb = hAt(e.b[0], e.b[1]);
        if (e.a[2] <= za + 1e-6 && e.b[2] <= zb + 1e-6) continue;
        const along = (p: [number, number, number]) => (e.dj !== 0 ? p[0] : p[1]) * T;
        faces.push(poly(
          [e.a, e.b, [e.b[0], e.b[1], Math.min(zb, e.b[2])], [e.a[0], e.a[1], Math.min(za, e.a[2])]],
          [[along(e.a), vOf(e.a[2])], [along(e.b), vOf(e.b[2])], [along(e.b), vOf(Math.min(zb, e.b[2]))], [along(e.a), vOf(Math.min(za, e.a[2]))]],
          'face', e.nrm, k,
        ));
      }
    }
  return { tops, faces };
}

/** Polygons of one building (walls + roof). UVs are in px of the art pack's textures. */
export function buildingPolys(b: Building, art: BuildingArt, T: number): Poly[] {
  const out: Poly[] = [];
  const x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const W = art.wallHeight;
  const texH = Math.round(W * T);
  const vWall = (z: number) => ((W - z) / W) * texH;
  const center: [number, number, number] = [cx, cy, (W + art.roofHeight) / 2];
  const roofUV = (p: [number, number, number]): [number, number] => [p[0] * T, (p[1] - p[2] * 0.5) * T];

  const add = (pts: [number, number, number][], uv: [number, number][], tex: TexRef) => {
    // outward normal from the first three points, flipped to face away from the building centre
    const [a, bb, c] = pts;
    const u = [bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nrm: [number, number, number] = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...nrm) || 1;
    nrm = nrm.map((q) => q / len) as [number, number, number];
    const m = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
    if ((m[0] - center[0]) * nrm[0] + (m[1] - center[1]) * nrm[1] + (m[2] - center[2]) * nrm[2] < 0) nrm = nrm.map((q) => -q) as [number, number, number];
    out.push(poly(pts, uv, tex, nrm, -1));
  };

  if (art.roof === 'dome') {
    // round hut: elliptical wall + faceted dome
    const seg = 16;
    const rx = b.w / 2, ry = b.h / 2;
    const ring = (f: number, z: number, ov: number) =>
      Array.from({ length: seg }, (_, s) => {
        const a = (s / seg) * Math.PI * 2;
        return [cx + Math.cos(a) * (rx + ov) * f, cy + Math.sin(a) * (ry + ov) * f, z] as [number, number, number];
      });
    const bot = ring(1, 0, 0), top = ring(1, W, 0);
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      const front = Math.sin(((s + 0.5) / seg) * Math.PI * 2) > 0.35;
      const u = (p: [number, number, number]) => (p[0] - x0) * T;
      add([top[s], top[s2], bot[s2], bot[s]], [[u(top[s]), 0], [u(top[s2]), 0], [u(bot[s2]), texH], [u(bot[s]), texH]], front ? 'front' : 'side');
    }
    const steps = [0, 0.45, 0.75, 0.93];
    const ov = art.overhang;
    let prev = ring(1, W, ov);
    for (let r = 1; r < steps.length; r++) {
      const phi = (steps[r] * Math.PI) / 2;
      const cur = ring(Math.cos(phi), W + art.roofHeight * Math.sin(phi), ov);
      for (let s = 0; s < seg; s++) {
        const s2 = (s + 1) % seg;
        const q: [number, number, number][] = [prev[s], prev[s2], cur[s2], cur[s]];
        add(q, q.map(roofUV), 'roof');
      }
      prev = cur;
    }
    const apex: [number, number, number] = [cx, cy, W + art.roofHeight];
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      const q: [number, number, number][] = [prev[s], prev[s2], apex];
      add(q, q.map(roofUV), 'roof');
    }
    return out;
  }

  // box walls
  const sw = Math.round(b.h * T);
  add([[x0, y1, W], [x1, y1, W], [x1, y1, 0], [x0, y1, 0]], [[0, 0], [b.w * T, 0], [b.w * T, texH], [0, texH]], 'front');
  add([[x1, y1, W], [x1, y0, W], [x1, y0, 0], [x1, y1, 0]], [[0, 0], [sw, 0], [sw, texH], [0, texH]], 'side');
  add([[x0, y0, W], [x0, y1, W], [x0, y1, 0], [x0, y0, 0]], [[0, 0], [sw, 0], [sw, texH], [0, texH]], 'side');
  add([[x1, y0, W], [x0, y0, W], [x0, y0, 0], [x1, y0, 0]], [[0, 0], [b.w * T, 0], [b.w * T, texH], [0, texH]], 'side');

  const ov = art.overhang;
  const ex0 = x0 - ov, ex1 = x1 + ov, ey0 = y0 - ov, ey1 = y1 + ov;
  const top = W + art.roofHeight;
  const R = (pts: [number, number, number][]) => add(pts, pts.map(roofUV), 'roof');
  if (art.roof === 'tent') {
    const apex: [number, number, number] = [cx, cy, top];
    R([[ex0, ey1, W], [ex1, ey1, W], apex]);
    R([[ex1, ey1, W], [ex1, ey0, W], apex]);
    R([[ex1, ey0, W], [ex0, ey0, W], apex]);
    R([[ex0, ey0, W], [ex0, ey1, W], apex]);
  } else if (art.roof === 'gable') {
    R([[ex0, ey1, W], [ex1, ey1, W], [ex1, cy, top], [ex0, cy, top]]);
    R([[ex1, ey0, W], [ex0, ey0, W], [ex0, cy, top], [ex1, cy, top]]);
    const gv = (z: number) => vWall(z);
    add([[x1, y1, W], [x1, y0, W], [x1, cy, top]], [[0, gv(W)], [sw, gv(W)], [sw / 2, gv(top)]], 'side');
    add([[x0, y0, W], [x0, y1, W], [x0, cy, top]], [[0, gv(W)], [sw, gv(W)], [sw / 2, gv(top)]], 'side');
  } else {
    // hip roof: ridge along the longer side (a pyramid when square)
    const half = Math.min(ex1 - ex0, ey1 - ey0) / 2;
    const ra: [number, number, number] = [ex0 + half, cy, top];
    const rb: [number, number, number] = [ex1 - half, cy, top];
    if (ex1 - ex0 >= ey1 - ey0) {
      R([[ex0, ey1, W], [ex1, ey1, W], rb, ra]);
      R([[ex1, ey0, W], [ex0, ey0, W], ra, rb]);
      R([[ex1, ey1, W], [ex1, ey0, W], rb]);
      R([[ex0, ey0, W], [ex0, ey1, W], ra]);
    } else {
      const ca: [number, number, number] = [cx, ey0 + (ex1 - ex0) / 2, top];
      const cb: [number, number, number] = [cx, ey1 - (ex1 - ex0) / 2, top];
      R([[ex0, ey1, W], [ex1, ey1, W], cb]);
      R([[ex1, ey0, W], [ex0, ey0, W], ca]);
      R([[ex1, ey1, W], [ex1, ey0, W], ca, cb]);
      R([[ex0, ey0, W], [ex0, ey1, W], cb, ca]);
    }
  }
  return out;
}
