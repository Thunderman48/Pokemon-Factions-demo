// Turns the shared 3D models (boxes, ellipsoids, cylinders, cones, convex roofs) into triangles
// for the GPU. Back faces are dropped, and triangles are drawn back to front (Pixi has no depth
// buffer), so convex parts and whole objects layer correctly.
import { M } from '../render/materials';
import type { Prim } from '../render/trace';

type V3 = [number, number, number];
type Box2 = { x0: number; x1: number; y0: number; y1: number };

/** Rock-like materials are shaded with flat facets (like stylised chiselled stones). */
const FACETED = new Set<number>([M.Rock, M.Ruin, M.RuinMoss]);
const DECAL = new Set<number>([M.PokeBall, M.SignP, M.SignM, M.Crate]);

/** Ink outline settings (Toon style). Sizes are in screen units at zoom 1. */
export interface InkOptions {
  /** Outline width for big parts. */
  width: number;
  /** Parts smaller than fullSize get a thinner line, down to minScale × width. */
  fullSize: number;
  minScale: number;
  /** Parts smaller than this on screen get no outline. */
  minSize: number;
  /** Parts thinner than this (tiles) in any direction get no outline (frames, decals, curtains). */
  thin: number;
  /** Materials that never get an outline (glass, decals, glowing bits). */
  skip: Set<number>;
  /** Material id the outline triangles are drawn with. */
  mat: number;
}

/** Convex hull of 2D points (Andrew's monotone chain). */
function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 1e-9) hi.pop(); hi.push(q); }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}

export class Builder {
  // world position, normal, material, uv, extra (height above base / face top)
  pos: number[] = [];
  nrm: number[] = [];
  mat: number[] = [];
  uv: number[] = [];
  hz: number[] = [];
  private depth: number[] = [];

  constructor(private kz = 1) {}

  get triCount() {
    return this.depth.length;
  }

  /** Add one triangle (vertices in world space). */
  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3, mat: number, ua: [number, number], ub: [number, number], uc: [number, number], ha: number, hb: number, hc: number) {
    this.pos.push(...a, ...b, ...c);
    this.nrm.push(...na, ...nb, ...nc);
    this.mat.push(mat, mat, mat);
    this.uv.push(...ua, ...ub, ...uc);
    this.hz.push(ha, hb, hc);
    const kz = this.kz;
    this.depth.push(((a[0] + b[0] + c[0]) * kz + (a[1] + b[1] + c[1]) * kz + (a[2] + b[2] + c[2])) / 3);
  }

  /** Convex parts (one per model primitive): triangle range plus every corner, culled or not. */
  private parts: { s: number; e: number; v: number[] }[] = [];
  private cur: { s: number; e: number; v: number[] } | null = null;

  /** Start a convex part. Parts are ordered by an occlusion test (see orderParts) instead of
   *  per-triangle depth, so a window on a big wall is never cut along the wall's triangle diagonal. */
  beginPart() {
    this.cur = { s: this.depth.length, e: 0, v: [] };
  }
  /** Record corners of the current part (including back faces that are not drawn). */
  note(pts: V3[]) {
    if (this.cur) for (const p of pts) this.cur.v.push(p[0], p[1], p[2]);
  }
  endPart() {
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    c.e = this.depth.length;
    if (c.e > c.s) this.parts.push(c);
  }

  append(o: Builder) {
    const base = this.pos.length;
    void base;
    this.pos.push(...o.pos); this.nrm.push(...o.nrm); this.mat.push(...o.mat); this.uv.push(...o.uv); this.hz.push(...o.hz);
    const off = this.depth.length;
    this.depth.push(...o.depth);
    for (const p of o.parts) this.parts.push({ s: p.s + off, e: p.e + off, v: p.v });
  }

  /** Depth of part k's visible surface at screen point (x, y), or NaN when the point is off it. */
  private surfDepth(k: number, x: number, y: number, scr: Float32Array): number {
    const p = this.parts[k], kz = this.kz, pos = this.pos;
    for (let t = p.s; t < p.e; t++) {
      const i = t * 3;
      const ax = scr[i * 2], ay = scr[i * 2 + 1], bx = scr[i * 2 + 2], by = scr[i * 2 + 3], cx = scr[i * 2 + 4], cy = scr[i * 2 + 5];
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(den) < 1e-9) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den;
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const o = i * 3;
      const da = (pos[o] + pos[o + 1]) * kz + pos[o + 2], db = (pos[o + 3] + pos[o + 4]) * kz + pos[o + 5], dc = (pos[o + 6] + pos[o + 7]) * kz + pos[o + 8];
      return u * da + v * db + w * dc;
    }
    return NaN;
  }

  /** +1 when part b's surface is in front of part a's where they overlap on screen, -1 the other way, 0 if they don't overlap. */
  private compareAt(a: number, b: number, A: Box2, B: Box2, scr: Float32Array): number {
    const x0 = Math.max(A.x0, B.x0), x1 = Math.min(A.x1, B.x1), y0 = Math.max(A.y0, B.y0), y1 = Math.min(A.y1, B.y1);
    const pts: number[] = [];
    const G = 7;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) pts.push(x0 + ((i + 0.5) / G) * (x1 - x0), y0 + ((j + 0.5) / G) * (y1 - y0));
    // triangle centres of both parts inside the overlap (catches thin overlaps the grid misses)
    for (const k of [a, b]) {
      const p = this.parts[k];
      for (let t = p.s; t < p.e && pts.length < 400; t++) {
        const i = t * 6;
        const cx = (scr[i] + scr[i + 2] + scr[i + 4]) / 3, cy = (scr[i + 1] + scr[i + 3] + scr[i + 5]) / 3;
        if (cx > x0 && cx < x1 && cy > y0 && cy < y1) pts.push(cx, cy);
      }
    }
    let sum = 0;
    for (let q = 0; q < pts.length; q += 2) {
      const da = this.surfDepth(a, pts[q], pts[q + 1], scr);
      if (Number.isNaN(da)) continue;
      const db = this.surfDepth(b, pts[q], pts[q + 1], scr);
      if (Number.isNaN(db)) continue;
      if (Math.abs(db - da) > 1e-4) sum += db > da ? 1 : -1;
    }
    return Math.sign(sum);
  }

  /** Triangle order for the parts: a part is drawn after another when it lies wholly on the
   *  camera side of one of the other's visible faces; otherwise by centre depth. */
  private orderParts(project: (x: number, y: number, z: number) => [number, number], scr: Float32Array): number[] {
    const kz = this.kz, P = this.parts;
    const tl = Math.hypot(kz, kz, 1), toCam: V3 = [kz / tl, kz / tl, 1 / tl];
    const info = P.map((p) => {
      let lo = Infinity, hi = -Infinity, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < p.v.length; i += 3) {
        const d = (p.v[i] + p.v[i + 1]) * kz + p.v[i + 2];
        lo = Math.min(lo, d); hi = Math.max(hi, d);
        const [sx, sy] = project(p.v[i], p.v[i + 1], p.v[i + 2]);
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      // visible face planes (outward normal, offset), one per distinct triangle plane
      const planes: number[][] = [];
      for (let t = p.s; t < p.e; t++) {
        const o = t * 9, pos = this.pos;
        const a: V3 = [pos[o], pos[o + 1], pos[o + 2]], b: V3 = [pos[o + 3], pos[o + 4], pos[o + 5]], c: V3 = [pos[o + 6], pos[o + 7], pos[o + 8]];
        let n = cross(sub(b, a), sub(c, a));
        if (Math.hypot(n[0], n[1], n[2]) < 1e-9) continue;
        n = norm(n);
        if (dot(n, toCam) < 0) n = [-n[0], -n[1], -n[2]];
        const d = dot(n, a);
        if (!planes.some((q) => Math.abs(q[0] - n[0]) < 1e-3 && Math.abs(q[1] - n[1]) < 1e-3 && Math.abs(q[2] - n[2]) < 1e-3 && Math.abs(q[3] - d) < 1e-3)) planes.push([n[0], n[1], n[2], d]);
      }
      return { c: (lo + hi) / 2, x0, x1, y0, y1, planes };
    });
    const EPS = 0.045;
    // does part b lie wholly in front of a visible face of part a?
    const inFront = (a: number, b: number) => {
      const v = P[b].v;
      for (const q of info[a].planes) {
        let ok = true;
        for (let i = 0; i < v.length && ok; i += 3) if (q[0] * v[i] + q[1] * v[i + 1] + q[2] * v[i + 2] - q[3] < -EPS) ok = false;
        if (ok) return true;
      }
      return false;
    };
    const n = P.length;
    const after: number[][] = P.map(() => []);
    const indeg = new Array(n).fill(0);
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const A = info[a], B = info[b];
        if (A.x1 <= B.x0 || B.x1 <= A.x0 || A.y1 <= B.y0 || B.y1 <= A.y0) continue;
        let bf = inFront(a, b), af = inFront(b, a);
        if (bf === af) {
          // overlapping (or touching) parts: compare the two front surfaces where both are on screen
          const v = this.compareAt(a, b, info[a], info[b], scr);
          if (v === 0) continue;
          bf = v > 0; af = !bf;
        }
        if (bf) { after[a].push(b); indeg[b]++; } else { after[b].push(a); indeg[a]++; }
      }
    // Kahn's algorithm, picking the farthest ready part first; cycles broken by centre depth
    const done = new Array(n).fill(false);
    const out: number[] = [];
    const byDepth = [...Array(n).keys()].sort((p, q) => info[p].c - info[q].c);
    while (out.length < n) {
      let pick = -1;
      for (const k of byDepth) if (!done[k] && indeg[k] === 0) { pick = k; break; }
      if (pick < 0) for (const k of byDepth) if (!done[k]) { pick = k; break; }
      done[pick] = true;
      out.push(pick);
      for (const k of after[pick]) indeg[k]--;
    }
    return out;
  }

  /**
   * Ink outline for part k (Toon style): the part is convex, so its screen shape is the convex
   * hull of its corners. That hull, grown outward by the ink width, is drawn in ink just before
   * the part, so it shows as a thick line where the part meets whatever is behind it.
   */
  private outlineOf(k: number, project: (x: number, y: number, z: number) => [number, number], ink: InkOptions): number[] | null {
    const p = this.parts[k];
    let any = false;
    for (let t = p.s; t < p.e && !any; t++) if (!ink.skip.has(this.mat[t * 3])) any = true;
    if (!any) return null;
    const v = p.v;
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    const pts: [number, number][] = [];
    for (let i = 0; i < v.length; i += 3) {
      bx0 = Math.min(bx0, v[i]); bx1 = Math.max(bx1, v[i]);
      by0 = Math.min(by0, v[i + 1]); by1 = Math.max(by1, v[i + 1]);
      bz0 = Math.min(bz0, v[i + 2]); bz1 = Math.max(bz1, v[i + 2]);
      pts.push(project(v[i], v[i + 1], v[i + 2]));
    }
    // thin plates (window frames, decals, curtains) get no outline
    if (Math.min(bx1 - bx0, by1 - by0, bz1 - bz0) < ink.thin) return null;
    const hull = convexHull(pts);
    if (hull.length < 3) return null;
    let area = 0;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const sgn = area > 0 ? 1 : -1;
    const size = Math.sqrt(Math.abs(area) / 2);
    if (size < ink.minSize) return null;
    const w = ink.width * Math.min(1, Math.max(ink.minScale, size / ink.fullSize));
    // grow the hull: move each corner along the bisector of its two edge normals (mitre, clamped)
    const out: number[] = [];
    const m = hull.length;
    const nrm = (a: [number, number], b: [number, number]): [number, number] => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [(sgn * dy) / l, (-sgn * dx) / l];
    };
    for (let i = 0; i < m; i++) {
      const prev = hull[(i + m - 1) % m], cur = hull[i], next = hull[(i + 1) % m];
      const n1 = nrm(prev, cur), n2 = nrm(cur, next);
      let bx = n1[0] + n2[0], by = n1[1] + n2[1];
      const bl = Math.hypot(bx, by) || 1;
      bx /= bl; by /= bl;
      const cosH = Math.max(0.4, bx * n1[0] + by * n1[1]);
      out.push(cur[0] + (bx * w) / cosH, cur[1] + (by * w) / cosH);
    }
    return out;
  }


  /** Vertex arrays plus an index buffer that draws triangles from far to near. */
  finish(project: (x: number, y: number, z: number) => [number, number], ink?: InkOptions) {
    const nv = this.pos.length / 3;
    const scr = new Float32Array(nv * 2);
    for (let v = 0; v < nv; v++) {
      const [sx, sy] = project(this.pos[v * 3], this.pos[v * 3 + 1], this.pos[v * 3 + 2]);
      scr[v * 2] = sx; scr[v * 2 + 1] = sy;
    }
    // index list (vertex ids) in draw order; outline vertices are appended after the model's own
    const idx: number[] = [];
    const extra: { scr: number[]; world: number[] } = { scr: [], world: [] };
    const tri = (t: number) => idx.push(t * 3, t * 3 + 1, t * 3 + 2);
    if (this.parts.length) {
      const order = this.orderParts(project, scr);
      // triangles outside any part (none for models) go first
      const inPart = new Uint8Array(this.depth.length);
      for (const k of order) for (let t = this.parts[k].s; t < this.parts[k].e; t++) inPart[t] = 1;
      for (let t = 0; t < this.depth.length; t++) if (!inPart[t]) tri(t);
      for (const k of order) {
        const p = this.parts[k];
        const ring = ink ? this.outlineOf(k, project, ink) : null;
        if (ring) {
          // centre of the part (world), used as the outline's world position
          let cx = 0, cy = 0, cz = 0;
          const c = p.v.length / 3;
          for (let i = 0; i < p.v.length; i += 3) { cx += p.v[i]; cy += p.v[i + 1]; cz += p.v[i + 2]; }
          const base = nv + extra.scr.length / 2;
          for (let i = 0; i < ring.length; i += 2) { extra.scr.push(ring[i], ring[i + 1]); extra.world.push(cx / c, cy / c, cz / c); }
          const m = ring.length / 2;
          for (let i = 1; i + 1 < m; i++) idx.push(base, base + i, base + i + 1);
        }
        for (let t = p.s; t < p.e; t++) tri(t);
      }
    } else this.depth.map((d, i) => [d, i] as [number, number]).sort((p, q) => p[0] - q[0]).forEach((p) => tri(p[1]));
    const ne = extra.scr.length / 2, total = nv + ne;
    const aPosition = new Float32Array(total * 2);
    aPosition.set(scr); aPosition.set(extra.scr, nv * 2);
    const aWorld = new Float32Array(total * 3);
    aWorld.set(this.pos); aWorld.set(extra.world, nv * 3);
    const aNormal = new Float32Array(total * 3);
    aNormal.set(this.nrm);
    for (let i = nv; i < total; i++) aNormal[i * 3 + 2] = 1;
    const aMat = new Float32Array(total);
    aMat.set(this.mat);
    if (ink) aMat.fill(ink.mat, nv);
    const aUV = new Float32Array(total * 2);
    aUV.set(this.uv);
    const aHz = new Float32Array(total);
    aHz.set(this.hz);
    return { aPosition, aWorld, aNormal, aMat, aUV, aHz, index: new Uint32Array(idx) };
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export interface TessOptions {
  /** Translate everything by this (world). */
  origin: V3;
  /** Direction toward the camera (for back-face culling). */
  toCam: V3;
  /** Tessellation detail multiplier. */
  detail?: number;
  /** Cut round shapes at local z = 0 (buildings: no mound or dome pokes out under the ground). */
  clipGround?: boolean;
  /** Miniature style: round box edges and cylinder rims like soft clay (bevel radius in tiles; 0 = sharp). */
  round?: { bevel: number; maxFrac: number; minSize: number };
}

/**
 * Rounded box (Miniature): each face is a grid whose lines sit at the bevel bands; every grid point is
 * clamped to the inner box (shrunk by r) and pushed back out by r along its direction from there, so the
 * faces stay flat and the edges and corners become rounded with smooth normals (the "rounded cube" of a
 * subdivided cube). The bottom stays square (it stands on something). Still one convex part.
 */
function roundedBox(pr: Extract<Prim, { t: 'box' }>, b: Builder, opt: TessOptions, W: (p: V3) => V3, r: number) {
  const [x0, y0, z0] = pr.min, [x1, y1, z1] = pr.max;
  const lo: V3 = [x0 + r, y0 + r, z0], hi: V3 = [x1 - r, y1 - r, z1 - r];
  const xs = [x0, x0 + r, x1 - r, x1], ys = [y0, y0 + r, y1 - r, y1], zs = [z0, z1 - r, z1];
  const map = (p: V3): [V3, V3] => {
    const inner: V3 = [Math.min(hi[0], Math.max(lo[0], p[0])), Math.min(hi[1], Math.max(lo[1], p[1])), Math.min(hi[2], Math.max(lo[2], p[2]))];
    const d = sub(p, inner);
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l < 1e-9) return [p, [0, 0, 1]];
    const n: V3 = [d[0] / l, d[1] / l, d[2] / l];
    return [[inner[0] + n[0] * r, inner[1] + n[1] * r, inner[2] + n[2] * r], n];
  };
  // the five faces (bottom dropped), each as a grid over two axes: [normal, axis lists, point builder]
  const faces: [V3, number[], number[], (u: number, v: number) => V3][] = [
    [[0, 0, 1], xs, ys, (u, v) => [u, v, z1]],
    [[1, 0, 0], ys, zs, (u, v) => [x1, u, v]],
    [[-1, 0, 0], ys, zs, (u, v) => [x0, u, v]],
    [[0, 1, 0], xs, zs, (u, v) => [u, y1, v]],
    [[0, -1, 0], xs, zs, (u, v) => [u, y0, v]],
  ];
  for (const [fn, us, vs, at] of faces) {
    const mat = fn[2] > 0.5 && pr.top !== undefined ? pr.top : pr.mat;
    for (let i = 0; i + 1 < us.length; i++)
      for (let j = 0; j + 1 < vs.length; j++) {
        if (us[i + 1] - us[i] < 1e-6 || vs[j + 1] - vs[j] < 1e-6) continue;
        const q = [at(us[i], vs[j]), at(us[i + 1], vs[j]), at(us[i + 1], vs[j + 1]), at(us[i], vs[j + 1])].map(map);
        const tri = (A: [V3, V3], B: [V3, V3], C: [V3, V3]) => {
          let f = cross(sub(B[0], A[0]), sub(C[0], A[0]));
          if (Math.hypot(...f) < 1e-10) return;
          f = norm(f);
          if (dot(f, fn) < 0) { const t = B; B = C; C = t; f = [-f[0], -f[1], -f[2]]; }
          const P = [W(A[0]), W(B[0]), W(C[0])];
          b.note(P);
          if (dot(f, opt.toCam) <= 1e-4) return;
          b.tri(P[0], P[1], P[2], A[1], B[1], C[1], mat, patternUV(P[0], fn), patternUV(P[1], fn), patternUV(P[2], fn), A[0][2], B[0][2], C[0][2]);
        };
        tri(q[0], q[1], q[2]);
        tri(q[0], q[2], q[3]);
      }
  }
}

/** Cylinder with a rounded top rim (Miniature): side up to z1 - r, a quarter-round ring (two steps), then the cap. */
function roundedCyl(pr: Extract<Prim, { t: 'cyl' }>, b: Builder, opt: TessOptions, W: (p: V3) => V3, det: number, r: number) {
  const S = Math.max(8, Math.round(16 * det));
  const R = pr.r;
  // profile from the bottom: [radius, z, normal radial, normal z]
  const prof: [number, number, number, number][] = [[R, pr.z0, 1, 0], [R, pr.z1 - r, 1, 0]];
  for (const a of [Math.PI / 4, Math.PI / 2]) prof.push([R - r + Math.cos(a) * r, pr.z1 - r + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
  const at = (k: number, j: number): [V3, V3] => {
    const a = (j / S) * Math.PI * 2, [rr, z, nr, nz] = prof[k];
    return [[pr.c[0] + Math.cos(a) * rr, pr.c[1] + Math.sin(a) * rr, z], norm([Math.cos(a) * nr, Math.sin(a) * nr, nz])];
  };
  const uvAt = (j: number, z: number): [number, number] => [(j / S) * Math.PI * 2 * R, z + opt.origin[2]];
  for (let k = 0; k + 1 < prof.length; k++) {
    const mat = k === prof.length - 2 && pr.top !== undefined ? pr.top : pr.mat;
    for (let j = 0; j < S; j++) {
      const [a, na] = at(k, j), [bb, nb] = at(k, j + 1), [c, nc] = at(k + 1, j + 1), [d, nd] = at(k + 1, j);
      b.note([W(a), W(bb), W(c), W(d)]);
      const mid = norm([na[0] + nb[0] + nc[0] + nd[0], na[1] + nb[1] + nc[1] + nd[1], na[2] + nb[2] + nc[2] + nd[2]]);
      if (dot(mid, opt.toCam) <= -0.05) continue;
      b.tri(W(a), W(d), W(c), na, nd, nc, mat, uvAt(j, a[2]), uvAt(j, d[2]), uvAt(j + 1, c[2]), a[2], d[2], c[2]);
      b.tri(W(a), W(c), W(bb), na, nc, nb, mat, uvAt(j, a[2]), uvAt(j + 1, c[2]), uvAt(j + 1, bb[2]), a[2], c[2], bb[2]);
    }
  }
  const top = pr.top !== undefined ? pr.top : pr.mat;
  const pts = Array.from({ length: S }, (_, j): V3 => { const a = (j / S) * Math.PI * 2; return [pr.c[0] + Math.cos(a) * (R - r), pr.c[1] + Math.sin(a) * (R - r), pr.z1]; });
  polyFan(b, pts.map(W), [0, 0, 1], top, pts.map((p) => patternUV(W(p), [0, 0, 1])), pts.map(() => pr.z1), opt);
}

/** Bevel radius for a box or cylinder in the Miniature style, or 0 to keep it sharp. */
function bevelFor(opt: TessOptions, mat: number, ...sides: number[]): number {
  const rd = opt.round;
  if (!rd || rd.bevel <= 0 || DECAL.has(mat) || mat === M.Glass || mat === M.GlassLit || mat === M.DoorGlass) return 0;
  const m = Math.min(...sides);
  if (m < rd.minSize) return 0;
  return Math.min(rd.bevel, m * rd.maxFrac);
}

/** Add a polygon (convex, coplanar) as a fan of triangles. */
function polyFan(b: Builder, pts: V3[], n: V3, mat: number, uvs: [number, number][], hzs: number[], opt: TessOptions) {
  b.note(pts);
  if (dot(n, opt.toCam) <= 1e-4) return;
  for (let k = 1; k + 1 < pts.length; k++) b.tri(pts[0], pts[k], pts[k + 1], n, n, n, mat, uvs[0], uvs[k], uvs[k + 1], hzs[0], hzs[k], hzs[k + 1]);
}

/** Pattern uv for a flat surface with normal n at point p (matches the pixel ray tracer). */
function patternUV(p: V3, n: V3): [number, number] {
  if (Math.abs(n[2]) > 0.9) return [p[0], p[1]];
  return Math.abs(n[0]) > Math.abs(n[1]) ? [p[1], p[2]] : [p[0], p[2]];
}

export function tessellate(prims: Prim[], b: Builder, opt: TessOptions) {
  const [ox, oy, oz] = opt.origin;
  const W = (p: V3): V3 => [p[0] + ox, p[1] + oy, p[2] + oz];
  const det = opt.detail ?? 1;
  for (const pr of prims) {
    b.beginPart();
    const h0 = b.hz.length;
    tessPrim(pr, b, opt, W, det);
    if (pr.wave) markWave(b, h0, pr.wave[0] + oy, pr.wave[1] + oy);
    b.endPart();
  }
}

/** Flag cloth: hz = 100 + distance from the pole (0 at the pole, 1 at the free end); the vertex shader waves it. */
function markWave(b: Builder, h0: number, pole: number, end: number) {
  for (let v = h0; v < b.hz.length; v++) b.hz[v] = 100 + Math.max(0, Math.min(1, (b.pos[v * 3 + 1] - pole) / (end - pole)));
}

function tessPrim(pr: Prim, b: Builder, opt: TessOptions, W: (p: V3) => V3, det: number) {
  {
    switch (pr.t) {
      case 'box': {
        const [x0, y0, z0] = pr.min, [x1, y1, z1] = pr.max;
        const rb = bevelFor(opt, pr.mat, x1 - x0, y1 - y0, z1 - z0);
        if (rb > 0) { roundedBox(pr, b, opt, W, rb); break; }
        const faces: [V3, V3[]][] = [
          [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
          [[1, 0, 0], [[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]]],
          [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
          [[-1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]]],
          [[0, -1, 0], [[x1, y0, z1], [x0, y0, z1], [x0, y0, z0], [x1, y0, z0]]],
        ];
        for (const [n, pts] of faces) {
          const mat = n[2] > 0.5 && pr.top !== undefined ? pr.top : pr.mat;
          const sz: V3 = [x1 - x0 || 1, y1 - y0 || 1, z1 - z0 || 1];
          const uvs = pts.map((p): [number, number] => {
            if (DECAL.has(mat)) {
              const r = [(p[0] - x0) / sz[0], (p[1] - y0) / sz[1], (p[2] - z0) / sz[2]];
              if (n[2] > 0.5) return [r[0], r[1]];
              if (Math.abs(n[0]) > 0.5) return [n[0] > 0 ? 1 - r[1] : r[1], 1 - r[2]];
              return [n[1] > 0 ? r[0] : 1 - r[0], 1 - r[2]];
            }
            if (mat === M.Berry) return [pr.tint ?? 0, 0];
            return patternUV(W(p), n);
          });
          polyFan(b, pts.map(W), n, mat, uvs, pts.map((p) => p[2]), opt);
        }
        break;
      }
      case 'ell': {
        const L = Math.max(4, Math.round(7 * det)), S = Math.max(6, Math.round(12 * det));
        const faceted = FACETED.has(pr.mat);
        const P = (i: number, j: number): [V3, V3] => {
          const th = (i / L) * Math.PI, ph = (j / S) * Math.PI * 2 + (pr.tint ?? 0) * 0.37;
          const u: V3 = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
          const p: V3 = [pr.c[0] + u[0] * pr.r[0], pr.c[1] + u[1] * pr.r[1], pr.c[2] + u[2] * pr.r[2]];
          if (opt.clipGround && p[2] < 0) p[2] = 0;
          return [p, norm([u[0] / pr.r[0], u[1] / pr.r[1], u[2] / pr.r[2]])];
        };
        const uvOf = (p: V3): [number, number] => (pr.mat === M.Berry ? [pr.tint ?? 0, 0] : [Math.atan2(p[1] - pr.c[1], p[0] - pr.c[0]) * 0.3 + p[0] * 0, p[2]]);
        for (let i = 0; i < L; i++)
          for (let j = 0; j < S; j++) {
            const [a, na] = P(i, j), [bb, nb] = P(i + 1, j), [c, nc] = P(i + 1, j + 1), [d, nd] = P(i, j + 1);
            const tri = (p: V3, q: V3, r: V3, np: V3, nq: V3, nr: V3) => {
              if (opt.clipGround && p[2] <= 0 && q[2] <= 0 && r[2] <= 0) return;
              let fn = cross(sub(q, p), sub(r, p));
              if (Math.hypot(...fn) < 1e-9) return;
              fn = norm(fn);
              if (dot(fn, np) < 0) { const t = q; q = r; r = t; const tn = nq; nq = nr; nr = tn; fn = [-fn[0], -fn[1], -fn[2]]; }
              const [A, B, C] = [W(p), W(q), W(r)];
              b.note([A, B, C]);
              if (dot(fn, opt.toCam) <= 0) return;
              const [n1, n2, n3] = faceted ? [fn, fn, fn] : [np, nq, nr];
              b.tri(A, B, C, n1, n2, n3, pr.mat, uvOf(A), uvOf(B), uvOf(C), p[2], q[2], r[2]);
            };
            tri(a, bb, c, na, nb, nc);
            tri(a, c, d, na, nc, nd);
          }
        break;
      }
      case 'cyl': case 'cone': {
        // Miniature: a cylinder gets a soft rounded rim; its side stops short and a ring rolls over to the cap
        const rb = pr.t === 'cyl' ? bevelFor(opt, pr.mat, pr.r * 2, pr.z1 - pr.z0) : 0;
        if (rb > 0) { roundedCyl(pr as Extract<Prim, { t: 'cyl' }>, b, opt, W, det, rb); break; }
        const r0 = pr.t === 'cyl' ? pr.r : pr.r0, r1 = pr.t === 'cyl' ? pr.r : pr.r1;
        const S = Math.max(8, Math.round(16 * det));
        const k = (r0 - r1) / (pr.z1 - pr.z0);
        const ring = (r: number, z: number, j: number): V3 => {
          const a = (j / S) * Math.PI * 2;
          return [pr.c[0] + Math.cos(a) * r, pr.c[1] + Math.sin(a) * r, z];
        };
        const nAt = (j: number): V3 => { const a = (j / S) * Math.PI * 2; return norm([Math.cos(a), Math.sin(a), k]); };
        const uvAt = (j: number, z: number): [number, number] => [(j / S) * Math.PI * 2 * Math.max(r0, r1), z + opt.origin[2]];
        for (let j = 0; j < S; j++) {
          const a = ring(r0, pr.z0, j), bb = ring(r0, pr.z0, j + 1), c = ring(r1, pr.z1, j + 1), d = ring(r1, pr.z1, j);
          const na = nAt(j), nb = nAt(j + 1);
          const mid = norm([na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]]);
          b.note([W(a), W(bb), W(c), W(d)]);
          if (dot(mid, opt.toCam) <= -0.05) continue;
          b.tri(W(a), W(d), W(c), na, na, nb, pr.mat, uvAt(j, pr.z0), uvAt(j, pr.z1), uvAt(j + 1, pr.z1), pr.z0, pr.z1, pr.z1);
          b.tri(W(a), W(c), W(bb), na, nb, nb, pr.mat, uvAt(j, pr.z0), uvAt(j + 1, pr.z1), uvAt(j + 1, pr.z0), pr.z0, pr.z1, pr.z0);
        }
        if (r1 > 0.001) {
          const top = pr.t === 'cyl' && pr.top !== undefined ? pr.top : pr.mat;
          const pts = Array.from({ length: S }, (_, j) => ring(r1, pr.z1, j));
          polyFan(b, pts.map(W), [0, 0, 1], top, pts.map((p) => patternUV(W(p), [0, 0, 1])), pts.map(() => pr.z1), opt);
        }
        break;
      }
      case 'poly': {
        // each plane's face = a big square on the plane clipped by all the other planes
        const planes = pr.planes;
        for (let i = 0; i < planes.length; i++) {
          const [a, bq, c, d] = planes[i];
          const len = Math.hypot(a, bq, c);
          const n: V3 = [a / len, bq / len, c / len];
          const center: V3 = [n[0] * d / len, n[1] * d / len, n[2] * d / len];
          const t = norm(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
          const bt = cross(n, t);
          const R = 40;
          let poly: V3[] = [
            [center[0] + (t[0] + bt[0]) * R, center[1] + (t[1] + bt[1]) * R, center[2] + (t[2] + bt[2]) * R],
            [center[0] + (t[0] - bt[0]) * R, center[1] + (t[1] - bt[1]) * R, center[2] + (t[2] - bt[2]) * R],
            [center[0] + (-t[0] - bt[0]) * R, center[1] + (-t[1] - bt[1]) * R, center[2] + (-t[2] - bt[2]) * R],
            [center[0] + (-t[0] + bt[0]) * R, center[1] + (-t[1] + bt[1]) * R, center[2] + (-t[2] + bt[2]) * R],
          ];
          for (let j = 0; j < planes.length && poly.length; j++) {
            if (j === i) continue;
            const [pa, pb, pc, pd] = planes[j];
            const f = (p: V3) => pa * p[0] + pb * p[1] + pc * p[2] - pd;
            const out: V3[] = [];
            for (let k = 0; k < poly.length; k++) {
              const p = poly[k], q = poly[(k + 1) % poly.length];
              const fp = f(p), fq = f(q);
              if (fp <= 1e-7) out.push(p);
              if ((fp <= 1e-7) !== (fq <= 1e-7)) {
                const s = fp / (fp - fq);
                out.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[2] + (q[2] - p[2]) * s]);
              }
            }
            poly = out;
          }
          if (poly.length < 3) continue;
          b.note(poly.map(W));
          if (dot(n, opt.toCam) <= 1e-4) continue;
          // make the winding face the normal
          const fn = cross(sub(poly[1], poly[0]), sub(poly[2], poly[0]));
          if (dot(fn, n) < 0) poly.reverse();
          const roofU = (p: V3): [number, number] => {
            const w = W(p);
            if (Math.abs(n[2]) > 0.9) return [w[0], w[1]];
            const alongY = pr.uAxis === 'y' || (pr.uAxis === undefined && Math.abs(n[0]) > Math.abs(n[1]));
            return [alongY ? w[1] : w[0], w[2]];
          };
          polyFan(b, poly.map(W), n, pr.mat, poly.map(roofU), poly.map((p) => p[2]), opt);
        }
        break;
      }
    }
  }
}
