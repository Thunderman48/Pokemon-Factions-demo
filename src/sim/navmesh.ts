// StarCraft II-style navigation mesh (owner, 2026-12-13; LAB → Bodies → StarCraft II). From Blizzard's GDC 2011
// talk (as summarised on Game Development Stack Exchange and by jdxdev): paths are planned with A* and the funnel
// algorithm on a constrained Delaunay triangulation of the walkable ground, with corners widened by the unit's
// radius; a sparse grid finds which triangle a unit is in; moving units are not part of the mesh.
//
// Built from the tile map:
// - every tile is two half-cells (split along its cut diagonal when a cliff corner is cut, see GameMap.cliffCut);
// - a "wall" is any half-cell edge where walking stops (unwalkable ground, a cliff between height groups that don't
//   connect, the map's edge), and forest borders are kept as edges too (trees are slow to walk through);
// - the wall end points are triangulated (Bowyer–Watson, exact: all points are whole tile corners), missing walls
//   are restored by edge flips, and the triangles off the walkable ground are dropped.
// Everything is integer arithmetic until the path itself, so every browser builds the same mesh.
import type { GameMap } from './map';
import { Heap } from './path';

export interface NavMesh {
  n: number;
  /** Vertex coordinates (whole tile corners). */
  vx: Float64Array;
  vy: Float64Array;
  /** The vertex is on a wall (an obstacle corner a body must keep its radius from). */
  solid: Uint8Array;
  /** Triangles: 3 vertices each, counter-clockwise. */
  tv: Int32Array;
  /** The triangle across edge k (vertex k → vertex k+1), or -1. */
  tn: Int32Array;
  /** Edge k is a wall (nothing walks across). */
  tw: Uint8Array;
  /** The triangle is forest ground (slow). */
  tree: Uint8Array;
  /** Point location: a coarse grid of cells listing the triangles that overlap them. */
  cell: number;
  gw: number;
  gStart: Int32Array;
  gList: Int32Array;
}

// ---------------- half-cells ----------------

const enum Split { Main = 0, Anti = 1 } // Main: "\" (i,j)-(i+1,j+1); Anti: "/" (i+1,j)-(i,j+1)
interface HalfClass { walk: boolean; conn: number; tree: boolean }

function splitOf(map: GameMap, i: number, j: number): Split {
  const c = map.cliffCut(i, j);
  return c === 1 || c === 3 ? Split.Anti : Split.Main;
}

/** The two halves of a tile: [A, B]. Main split: A holds the top and right sides, B the left and bottom. Anti
 *  split: A holds the top and left sides, B the right and bottom. A cut corner's half takes its diagonal
 *  neighbour's ground (cut 1 and 2: half A; cut 3 and 4: half B). */
function halfClasses(map: GameMap, i: number, j: number): [HalfClass, HalfClass] {
  const own = cls(map, i, j);
  const c = map.cliffCut(i, j);
  if (!c) return [own, own];
  const DIAG = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
  const low = cls(map, i + DIAG[c][0], j + DIAG[c][1]);
  return c <= 2 ? [low, own] : [own, low];
}

function cls(map: GameMap, i: number, j: number): HalfClass {
  if (!map.inside(i, j) || !map.walkable(i, j)) return { walk: false, conn: 0, tree: false };
  return { walk: true, conn: map.conn(i, j), tree: map.isTree(i, j) };
}

/** Which half of tile (i, j) holds a side: 0 top, 1 right, 2 bottom, 3 left. */
function halfOnSide(split: Split, side: number): 0 | 1 {
  if (split === Split.Main) return side === 0 || side === 1 ? 0 : 1;
  return side === 0 || side === 3 ? 0 : 1;
}

/** The half-cell (as its class) at a point. */
function classAt(map: GameMap, x: number, y: number): HalfClass {
  const i = Math.floor(x), j = Math.floor(y);
  if (!map.inside(i, j)) return { walk: false, conn: 0, tree: false };
  const fx = x - i, fy = y - j;
  const split = splitOf(map, i, j);
  const [a, b] = halfClasses(map, i, j);
  // Main: A is above the "\" diagonal (fy < fx); Anti: A is above the "/" diagonal (fx + fy < 1)
  const inA = split === Split.Main ? fy < fx : fx + fy < 1;
  return inA ? a : b;
}

const passable = (a: HalfClass, b: HalfClass) => a.walk && b.walk && (a.conn & b.conn) !== 0;

// ---------------- exact predicates (all inputs are small whole numbers) ----------------

const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

function inCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const adx = ax - dx, ady = ay - dy, bdx = bx - dx, bdy = by - dy, cdx = cx - dx, cdy = cy - dy;
  const ad = adx * adx + ady * ady, bd = bdx * bdx + bdy * bdy, cd = cdx * cdx + cdy * cdy;
  return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

// ---------------- building ----------------

const cache = new WeakMap<GameMap, { version: number; mesh: NavMesh }>();

/** The map's navigation mesh (built on first use, and again after the map's walkable ground changes). */
export function navMeshOf(map: GameMap): NavMesh {
  const c = cache.get(map);
  if (c && c.version === map.navVersion) return c.mesh;
  const mesh = buildNavMesh(map);
  cache.set(map, { version: map.navVersion, mesh });
  return mesh;
}

export function buildNavMesh(map: GameMap): NavMesh {
  const n = map.n;
  // ---- constraint segments between half-cells (unit tile sides and cut diagonals) ----
  const vid = new Map<number, number>(); // corner key → vertex index
  const vx: number[] = [], vy: number[] = [];
  const solid: number[] = [];
  const V = (x: number, y: number) => {
    const k = y * (n + 1) + x;
    let v = vid.get(k);
    if (v === undefined) { v = vx.length; vid.set(k, v); vx.push(x); vy.push(y); solid.push(0); }
    return v;
  };
  const segs: number[] = []; // a, b, type (1 wall, 2 forest)
  const addSeg = (x0: number, y0: number, x1: number, y1: number, a: HalfClass, b: HalfClass) => {
    if (!a.walk && !b.walk) return;
    const wall = !passable(a, b);
    if (!wall && a.tree === b.tree) return;
    const p = V(x0, y0), q = V(x1, y1);
    segs.push(p, q, wall ? 1 : 2);
    if (wall) { solid[p] = 1; solid[q] = 1; }
  };
  const halfAcross = (i: number, j: number, side: number): HalfClass => {
    if (!map.inside(i, j)) return { walk: false, conn: 0, tree: false };
    return halfClasses(map, i, j)[halfOnSide(splitOf(map, i, j), side)];
  };
  for (let j = -1; j < n; j++)
    for (let i = -1; i < n; i++) {
      const inT = map.inside(i, j);
      const split = inT ? splitOf(map, i, j) : Split.Main;
      const halves = inT ? halfClasses(map, i, j) : [{ walk: false, conn: 0, tree: false }, { walk: false, conn: 0, tree: false }] as [HalfClass, HalfClass];
      // the tile's own diagonal
      if (inT) {
        if (split === Split.Main) addSeg(i, j, i + 1, j + 1, halves[0], halves[1]);
        else addSeg(i + 1, j, i, j + 1, halves[0], halves[1]);
      }
      // its right side (x = i + 1) against the tile to the right, and its bottom side (y = j + 1) against the tile below
      if (j >= 0) addSeg(i + 1, j, i + 1, j + 1, inT ? halves[halfOnSide(split, 1)] : halves[0], halfAcross(i + 1, j, 3));
      if (i >= 0) addSeg(i, j + 1, i + 1, j + 1, inT ? halves[halfOnSide(split, 2)] : halves[0], halfAcross(i, j + 1, 0));
    }

  // ---- Delaunay triangulation (Bowyer–Watson) with a super triangle ----
  const nv = vx.length;
  const S = n + 1;
  const px = [...vx, -2 * S, 5 * S, -2 * S], py = [...vy, -2 * S, -2 * S, 5 * S];
  const tv: number[] = [nv, nv + 1, nv + 2];
  const tn: number[] = [-1, -1, -1];
  const alive: number[] = [1];
  const order = Array.from({ length: nv }, (_, k) => k);
  // rows in a snake, so each point is found near the last one
  order.sort((a, b) => (py[a] - py[b]) || ((py[a] & 1 ? -1 : 1) * (px[a] - px[b])));
  let last = 0;
  const locate = (x: number, y: number) => {
    let t = last;
    for (let guard = 0; guard < 4 * tv.length; guard++) {
      let moved = false;
      for (let k = 0; k < 3; k++) {
        const a = tv[3 * t + k], b = tv[3 * t + (k + 1) % 3];
        if (orient(px[a], py[a], px[b], py[b], x, y) < 0) { t = tn[3 * t + k]; moved = true; break; }
      }
      if (!moved) return t;
    }
    for (let t2 = 0; t2 < alive.length; t2++) if (alive[t2]) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) { const a = tv[3 * t2 + k], b = tv[3 * t2 + (k + 1) % 3]; ok = orient(px[a], py[a], px[b], py[b], x, y) >= 0; }
      if (ok) return t2;
    }
    throw new Error('navmesh: point outside the triangulation');
  };
  const inCav = new Map<number, boolean>();
  for (const p of order) {
    const x = px[p], y = py[p];
    const t0 = locate(x, y);
    // the cavity: triangles whose circumcircle holds the point (strictly), grown from the one containing it
    inCav.clear();
    const cav: number[] = [t0];
    inCav.set(t0, true);
    for (let s = 0; s < cav.length; s++) {
      const t = cav[s];
      for (let k = 0; k < 3; k++) {
        const u = tn[3 * t + k];
        if (u < 0 || inCav.has(u)) continue;
        const a = tv[3 * u], b = tv[3 * u + 1], c = tv[3 * u + 2];
        const inside = inCircle(px[a], py[a], px[b], py[b], px[c], py[c], x, y) > 0;
        inCav.set(u, inside);
        if (inside) cav.push(u);
      }
    }
    // the cavity's outline, fanned to the new point
    const fromStart = new Map<number, number>(), fromEnd = new Map<number, number>();
    const made: number[] = [];
    for (const t of cav) {
      if (!inCav.get(t)) continue;
      for (let k = 0; k < 3; k++) {
        const u = tn[3 * t + k];
        if (u >= 0 && inCav.get(u)) continue;
        const a = tv[3 * t + k], b = tv[3 * t + (k + 1) % 3];
        const nt = alive.length;
        tv.push(a, b, p); tn.push(u, -1, -1); alive.push(1);
        if (u >= 0) for (let kk = 0; kk < 3; kk++) if (tn[3 * u + kk] === t) tn[3 * u + kk] = nt;
        fromStart.set(a, nt); fromEnd.set(b, nt);
        made.push(nt);
      }
    }
    for (const t of cav) alive[t] = 0;
    for (const nt of made) {
      const a = tv[3 * nt], b = tv[3 * nt + 1];
      // edge (b, p) meets the new triangle that starts at b; edge (p, a) meets the one that ends at a
      tn[3 * nt + 1] = fromStart.get(b) ?? -1;
      tn[3 * nt + 2] = fromEnd.get(a) ?? -1;
    }
    last = made[0];
  }

  // ---- restore missing constraints by edge flips ----
  const ek = (a: number, b: number) => a * (nv + 3) + b;
  const edgeTri = new Map<number, number>(); // directed edge → triangle
  for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) edgeTri.set(ek(tv[3 * t + k], tv[3 * t + (k + 1) % 3]), t);
  const crosses = (a: number, b: number, u: number, v: number) => {
    if (u === a || u === b || v === a || v === b) return false;
    const o1 = orient(px[a], py[a], px[b], py[b], px[u], py[u]), o2 = orient(px[a], py[a], px[b], py[b], px[v], py[v]);
    const o3 = orient(px[u], py[u], px[v], py[v], px[a], py[a]), o4 = orient(px[u], py[u], px[v], py[v], px[b], py[b]);
    return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
  };
  const setTri = (t: number, a: number, b: number, c: number) => {
    tv[3 * t] = a; tv[3 * t + 1] = b; tv[3 * t + 2] = c;
    edgeTri.set(ek(a, b), t); edgeTri.set(ek(b, c), t); edgeTri.set(ek(c, a), t);
  };
  const third = (t: number, a: number, b: number) => { for (let k = 0; k < 3; k++) { const v = tv[3 * t + k]; if (v !== a && v !== b) return v; } return -1; };
  for (let s = 0; s < segs.length; s += 3) {
    const a = segs[s], b = segs[s + 1];
    if (edgeTri.has(ek(a, b)) || edgeTri.has(ek(b, a))) continue;
    // every edge the segment crosses
    const queue: [number, number][] = [];
    for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) {
      const u = tv[3 * t + k], v = tv[3 * t + (k + 1) % 3];
      if (u < v && crosses(a, b, u, v)) queue.push([u, v]);
    }
    let guard = 0;
    while (queue.length && guard++ < 100000) {
      const [u, v] = queue.shift()!;
      const t1 = edgeTri.get(ek(u, v)), t2 = edgeTri.get(ek(v, u));
      if (t1 === undefined || t2 === undefined) continue;
      const p1 = third(t1, u, v), q1 = third(t2, u, v); // t1 = (u, v, p1), t2 = (v, u, q1)
      // the quad (u, q1, v, p1) must be strictly convex to flip
      if (orient(px[p1], py[p1], px[u], py[u], px[q1], py[q1]) > 0 && orient(px[q1], py[q1], px[v], py[v], px[p1], py[p1]) > 0) {
        for (const t of [t1, t2]) for (let k = 0; k < 3; k++) edgeTri.delete(ek(tv[3 * t + k], tv[3 * t + (k + 1) % 3]));
        setTri(t1, p1, u, q1);
        setTri(t2, q1, v, p1);
        if (crosses(a, b, p1, q1)) queue.push([p1, q1]);
      } else queue.push([u, v]);
    }
  }

  // ---- keep the walkable triangles ----
  const isWall = new Set<number>();
  for (let s = 0; s < segs.length; s += 3) {
    const a = segs[s], b = segs[s + 1];
    if (segs[s + 2] === 1) { isWall.add(ek(a, b)); isWall.add(ek(b, a)); }
  }
  const keep: number[] = [];
  const treeOf: number[] = [];
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    const a = tv[3 * t], b = tv[3 * t + 1], c = tv[3 * t + 2];
    if (a >= nv || b >= nv || c >= nv) continue;
    const hc = classAt(map, (px[a] + px[b] + px[c]) / 3, (py[a] + py[b] + py[c]) / 3);
    if (!hc.walk) continue;
    keep.push(t);
    treeOf.push(hc.tree ? 1 : 0);
  }
  const T = keep.length;
  const newIdx = new Map<number, number>();
  keep.forEach((t, k) => newIdx.set(t, k));
  const otv = new Int32Array(3 * T), otn = new Int32Array(3 * T), otw = new Uint8Array(3 * T);
  keep.forEach((t, k) => {
    for (let e = 0; e < 3; e++) {
      const u = tv[3 * t + e], v = tv[3 * t + (e + 1) % 3];
      otv[3 * k + e] = u;
      const other = edgeTri.get(ek(v, u));
      const o = other === undefined ? undefined : newIdx.get(other);
      const wall = isWall.has(ek(u, v));
      otn[3 * k + e] = o === undefined || wall ? -1 : o;
      otw[3 * k + e] = wall || o === undefined ? 1 : 0;
    }
  });

  // ---- point location grid ----
  const cell = 4, gw = Math.ceil(n / cell);
  const lists: number[][] = Array.from({ length: gw * gw }, () => []);
  for (let k = 0; k < T; k++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let e = 0; e < 3; e++) { const v = otv[3 * k + e]; x0 = Math.min(x0, vx[v]); x1 = Math.max(x1, vx[v]); y0 = Math.min(y0, vy[v]); y1 = Math.max(y1, vy[v]); }
    for (let cy = Math.max(0, Math.floor(y0 / cell)); cy <= Math.min(gw - 1, Math.floor(y1 / cell)); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / cell)); cx <= Math.min(gw - 1, Math.floor(x1 / cell)); cx++) lists[cy * gw + cx].push(k);
  }
  const gStart = new Int32Array(gw * gw + 1);
  for (let c = 0; c < gw * gw; c++) gStart[c + 1] = gStart[c] + lists[c].length;
  const gList = new Int32Array(gStart[gw * gw]);
  for (let c = 0; c < gw * gw; c++) gList.set(lists[c], gStart[c]);
  return { n, vx: Float64Array.from(vx), vy: Float64Array.from(vy), solid: Uint8Array.from(solid), tv: otv, tn: otn, tw: otw, tree: Uint8Array.from(treeOf), cell, gw, gStart, gList };
}

// ---------------- queries ----------------

/** A point of a portal or path: x, y, and the wall corner it belongs to (-1: none). */
type Pt = [number, number, number];

/** The triangle holding a point, or the nearest one in its grid cell (a point on a wall or a hair outside), or -1. */
export function locate(m: NavMesh, x: number, y: number): number {
  const cx = Math.floor(x / m.cell), cy = Math.floor(y / m.cell);
  if (cx < 0 || cy < 0 || cx >= m.gw || cy >= m.gw) return -1;
  const c = cy * m.gw + cx;
  let best = -1, bestD = Infinity;
  for (let s = m.gStart[c]; s < m.gStart[c + 1]; s++) {
    const t = m.gList[s];
    let inside = true;
    for (let e = 0; e < 3 && inside; e++) {
      const a = m.tv[3 * t + e], b = m.tv[3 * t + (e + 1) % 3];
      inside = (m.vx[b] - m.vx[a]) * (y - m.vy[a]) - (m.vy[b] - m.vy[a]) * (x - m.vx[a]) >= 0;
    }
    if (inside) return t;
    // outside: the distance to its nearest edge (as a segment)
    let d = Infinity;
    for (let e = 0; e < 3; e++) {
      const a = m.tv[3 * t + e], b = m.tv[3 * t + (e + 1) % 3];
      const ax = m.vx[a], ay = m.vy[a], dx = m.vx[b] - ax, dy = m.vy[b] - ay;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const ex = x - ax - u * dx, ey = y - ay - u * dy;
      d = Math.min(d, Math.sqrt(ex * ex + ey * ey));
    }
    if (d < bestD) { bestD = d; best = t; }
  }
  return bestD < 0.05 ? best : -1;
}


/** Can a body of `radius` pass through edge e of triangle t? Only a gap between two wall corners can be too
 *  narrow (forest border corners aren't obstacles). */
function fits(m: NavMesh, t: number, e: number, radius: number): boolean {
  const a = m.tv[3 * t + e], b = m.tv[3 * t + (e + 1) % 3];
  if (!m.solid[a] || !m.solid[b]) return true;
  const dx = m.vx[b] - m.vx[a], dy = m.vy[b] - m.vy[a];
  return dx * dx + dy * dy >= 4 * radius * radius - 1e-9;
}

/**
 * A path for a body of `radius` from (x0, y0) to (x1, y1): A* over the triangles (corridors too narrow for the body
 * are skipped; forest triangles cost `treeCost` times more), then the funnel algorithm through the corridor with
 * every wall corner kept `radius` away. Returns the corner points after the start, ending at the goal, or null when
 * the goal can't be reached. The goal must be on the mesh.
 */
export function navPath(m: NavMesh, x0: number, y0: number, x1: number, y1: number, radius: number, treeCost = 1): { x: number; y: number }[] | null {
  const s = locate(m, x0, y0), g = locate(m, x1, y1);
  if (s < 0 || g < 0) return null;
  if (s === g) return [{ x: x1, y: y1 }];
  const T = m.tv.length / 3;
  const gs = new Float64Array(T).fill(Infinity);
  const from = new Int32Array(T).fill(-1), fromE = new Int8Array(T).fill(-1);
  const closed = new Uint8Array(T);
  const heap = new Heap();
  // costs run between the middles of the edges crossed (triangle centres mislead on long thin triangles)
  const ptx = new Float64Array(T), pty = new Float64Array(T);
  const h = (x: number, y: number) => { const dx = x - x1, dy = y - y1; return Math.sqrt(dx * dx + dy * dy); };
  gs[s] = 0; ptx[s] = x0; pty[s] = y0;
  heap.push(s, h(x0, y0));
  while (heap.size) {
    const t = heap.pop();
    if (t === g) break;
    if (closed[t]) continue;
    closed[t] = 1;
    for (let e = 0; e < 3; e++) {
      const u = m.tn[3 * t + e];
      if (u < 0 || closed[u] || m.tw[3 * t + e] || !fits(m, t, e, radius)) continue;
      const a = m.tv[3 * t + e], b = m.tv[3 * t + (e + 1) % 3];
      const mx = (m.vx[a] + m.vx[b]) / 2, my = (m.vy[a] + m.vy[b]) / 2;
      const dx = mx - ptx[t], dy = my - pty[t];
      const cost = gs[t] + Math.sqrt(dx * dx + dy * dy) * (m.tree[u] ? treeCost : 1);
      if (cost < gs[u]) { gs[u] = cost; from[u] = t; fromE[u] = e; ptx[u] = mx; pty[u] = my; heap.push(u, cost + h(mx, my)); }
    }
  }
  if (from[g] < 0) return null;
  // the corridor's portals, start to goal: crossing edge e of triangle t, its end vertex is on the left
  const chain: number[] = [];
  for (let t = g; t !== s; t = from[t]) chain.push(t);
  chain.reverse();
  const L: Pt[] = [[x0, y0, -1]], R: Pt[] = [[x0, y0, -1]];
  let prev = s;
  for (const t of chain) {
    const e = fromE[t];
    const a = m.tv[3 * prev + e], b = m.tv[3 * prev + (e + 1) % 3];
    // narrow the portal by the radius at each wall corner, so the path keeps the body clear of it
    let lx = m.vx[b], ly = m.vy[b], rx = m.vx[a], ry = m.vy[a];
    const dx = lx - rx, dy = ly - ry, l = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / l, uy = dy / l;
    const c = Math.min(radius, l / 2);
    if (m.solid[a]) { rx += ux * c; ry += uy * c; }
    if (m.solid[b]) { lx -= ux * c; ly -= uy * c; }
    L.push([lx, ly, m.solid[b] ? b : -1]); R.push([rx, ry, m.solid[a] ? a : -1]);
    prev = t;
  }
  L.push([x1, y1, -1]); R.push([x1, y1, -1]);
  const raw = funnel(L, R);
  // widened corners (jdxdev's notes on the GDC talk): a bend round a wall corner is moved out along the bisector to
  // where both legs pass the corner at the body's radius (r / sin of half the bend), at most 3 radii out
  for (let pass = 0; pass < 2; pass++)
    for (let k = 0; k < raw.length - 1; k++) {
      const v = raw[k][2];
      if (v < 0) continue;
      const cx = m.vx[v], cy = m.vy[v];
      const [ax, ay] = k ? [raw[k - 1][0], raw[k - 1][1]] : [x0, y0];
      const [bx, by] = [raw[k + 1][0], raw[k + 1][1]];
      let ux = ax - cx, uy = ay - cy, wx = bx - cx, wy = by - cy;
      const lu = Math.sqrt(ux * ux + uy * uy), lw = Math.sqrt(wx * wx + wy * wy);
      if (lu < 1e-9 || lw < 1e-9) continue;
      ux /= lu; uy /= lu; wx /= lw; wy /= lw;
      // the open side: where the funnel put the point (it moved it along the portal, away from the corner)
      const ox = raw[k][0] - cx, oy = raw[k][1] - cy;
      let sx = ux + wx, sy = uy + wy;
      let ls = Math.sqrt(sx * sx + sy * sy);
      if (ls < 0.3) { sx = -(wy - uy); sy = wx - ux; ls = Math.sqrt(sx * sx + sy * sy); } // nearly straight: across the path
      if (ls < 1e-9) continue;
      sx /= ls; sy /= ls;
      if (sx * ox + sy * oy < 0) { sx = -sx; sy = -sy; }
      const halfSin = Math.sqrt(Math.max(0, (1 - (ux * wx + uy * wy)) / 2)); // sin of half the angle between the legs
      const d = Math.min(3 * radius, radius / Math.max(halfSin, 1e-6));
      raw[k] = [cx + sx * d, cy + sy * d, v];
    }
  // round a wall corner the funnel gives a few tiny steps (one per portal fanning from it): keep one
  const out: { x: number; y: number }[] = [];
  let lx = x0, ly = y0;
  for (let k = 0; k < raw.length; k++) {
    const p = raw[k];
    const dx = p[0] - lx, dy = p[1] - ly;
    if (k < raw.length - 1 && dx * dx + dy * dy < 0.04) continue;
    out.push({ x: p[0], y: p[1] }); lx = p[0]; ly = p[1];
  }
  return out;
}

/** The simple stupid funnel algorithm (Mikko Mononen): the shortest line through the portals. Our y axis points
 *  down the screen, so "left" is measured with the cross product's sign as used here. */
function funnel(L: Pt[], R: Pt[]): Pt[] {
  const out: Pt[] = [];
  const area = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const same = (a: Pt, b: Pt) => { const dx = a[0] - b[0], dy = a[1] - b[1]; return dx * dx + dy * dy < 1e-12; };
  let apex = L[0], left = L[0], right = R[0];
  let apexI = 0, leftI = 0, rightI = 0;
  for (let i = 1; i < L.length; i++) {
    const pl = L[i], pr = R[i];
    // the right side: tighten if the new right point is inside the funnel
    if (area(apex, right, pr) >= 0) {
      if (same(apex, right) || area(apex, left, pr) < 0) { right = pr; rightI = i; }
      else {
        // the right crosses over the left: the left point is a corner
        out.push(left);
        apex = left; apexI = leftI; left = apex; right = apex; leftI = apexI; rightI = apexI;
        i = apexI;
        continue;
      }
    }
    if (area(apex, left, pl) <= 0) {
      if (same(apex, left) || area(apex, right, pl) > 0) { left = pl; leftI = i; }
      else {
        out.push(right);
        apex = right; apexI = rightI; left = apex; right = apex; leftI = apexI; rightI = apexI;
        i = apexI;
        continue;
      }
    }
  }
  const end = L[L.length - 1];
  const lastOut = out[out.length - 1];
  if (!lastOut || !same(lastOut, end)) out.push(end);
  return out;
}
