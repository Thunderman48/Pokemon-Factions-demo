// StarCraft II-style navigation mesh (src/sim/navmesh.ts; owner 2026-12-13): it covers exactly the walkable ground,
// paths never cross walls or cliffs and keep the body's radius from wall corners, too-narrow gaps are refused, and
// the same map always gives the same mesh.
import { describe, expect, test } from 'vitest';
import { buildNavMesh, locate, navPath, type NavMesh } from '../src/sim/navmesh';
import { buildLab, buildScene } from '../src/sim/scene';
import { buildTestMap } from '../src/sim/testMapGen';
import type { GameMap } from '../src/sim/map';

const lab = buildLab().map;
lab.freezeCuts();
const mesh = buildNavMesh(lab);

/** Distance from a point to the nearest wall edge of the mesh. */
function wallDist(m: NavMesh, x: number, y: number) {
  let best = Infinity;
  for (let t = 0; t < m.tv.length / 3; t++)
    for (let e = 0; e < 3; e++) {
      if (!m.tw[3 * t + e]) continue;
      const a = m.tv[3 * t + e], b = m.tv[3 * t + (e + 1) % 3];
      const ax = m.vx[a], ay = m.vy[a], dx = m.vx[b] - ax, dy = m.vy[b] - ay;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - ax - u * dx, y - ay - u * dy));
    }
  return best;
}

/** Every point along the path is on walkable ground of a connected height group, on the mesh, and (optionally)
 *  keeps `clear` from walls. */
function checkPath(map: GameMap, m: NavMesh, x0: number, y0: number, path: { x: number; y: number }[], clear: number) {
  let px = x0, py = y0;
  let [pi, pj] = map.tileAt(px, py);
  for (const p of path) {
    const steps = Math.ceil(Math.hypot(p.x - px, p.y - py) / 0.05);
    for (let k = 1; k <= steps; k++) {
      const x = px + ((p.x - px) * k) / steps, y = py + ((p.y - py) * k) / steps;
      const [i, j] = map.tileAt(x, y);
      expect(map.walkable(i, j), `walkable at ${x.toFixed(2)},${y.toFixed(2)}`).toBe(true);
      if (i !== pi || j !== pj) expect((map.conn(i, j) & map.conn(pi, pj)) !== 0 || Math.abs(i - pi) + Math.abs(j - pj) > 1 ? true : false, `cliff at ${x},${y}`).toBe(true);
      expect(locate(m, x, y)).toBeGreaterThanOrEqual(0);
      if (clear > 0) expect(wallDist(m, x, y), `clearance at ${x.toFixed(2)},${y.toFixed(2)}`).toBeGreaterThan(clear - 0.06);
      [pi, pj] = [i, j];
    }
    px = p.x; py = p.y;
  }
}

describe('navigation mesh', () => {
  test('covers the walkable ground only', () => {
    const T = mesh.tv.length / 3;
    for (let t = 0; t < T; t++) {
      const [a, b, c] = [mesh.tv[3 * t], mesh.tv[3 * t + 1], mesh.tv[3 * t + 2]];
      const cx = (mesh.vx[a] + mesh.vx[b] + mesh.vx[c]) / 3, cy = (mesh.vy[a] + mesh.vy[b] + mesh.vy[c]) / 3;
      const [i, j] = lab.tileAt(cx, cy);
      expect(lab.walkable(i, j)).toBe(true);
    }
    // every walkable tile centre is on the mesh, every unwalkable one is not
    for (let j = 0; j < lab.n; j++) for (let i = 0; i < lab.n; i++) {
      if (lab.cliffCut(i, j)) continue;
      expect(locate(mesh, i + 0.5, j + 0.5) >= 0, `tile ${i},${j}`).toBe(lab.walkable(i, j));
    }
  });

  test('paths through the gap, round the corner and up the ramp, and through the forest stay on the ground', () => {
    for (const [x0, y0, x1, y1] of [[33, 8, 47, 16], [40, 58, 52, 47], [40, 30, 56, 30], [8, 10, 22, 10], [6, 30, 28, 46]]) {
      const p = navPath(mesh, x0, y0, x1, y1, 0.4, 1 / 0.65);
      expect(p, `${x0},${y0} → ${x1},${y1}`).not.toBeNull();
      checkPath(lab, mesh, x0, y0, p!, 0.4);
      expect(p![p!.length - 1]).toEqual({ x: x1, y: y1 });
    }
  });

  test('a body too wide for the one-tile gap goes round the wall', () => {
    const p = navPath(mesh, 33, 8, 47, 16, 0.6)!;
    checkPath(lab, mesh, 33, 8, p, 0.6);
    // it never passes the gap (x 40–41 at y 12–13)
    expect(p.some((q) => q.y < 4 || q.y > 21)).toBe(true);
  });

  test('no path onto the plateau except by the ramp; none into rock', () => {
    const p = navPath(mesh, 30, 50, 50, 50, 0.4)!;
    checkPath(lab, mesh, 30, 50, p, 0);
    expect(p.some((q) => q.x >= 43.5 && q.x <= 46.5 && q.y >= 47.5 && q.y <= 50.5)).toBe(true); // by the ramp
    expect(navPath(mesh, 33, 8, 40.5, 6.5, 0.4)).toBeNull(); // a rock tile
  });

  test('the test map: same mesh every time, paths valid, and fast to build', () => {
    for (const def of [buildScene(), buildTestMap(128)]) {
      def.map.freezeCuts();
      const t0 = performance.now();
      const a = buildNavMesh(def.map);
      const ms = performance.now() - t0;
      const b = buildNavMesh(def.map);
      expect(Array.from(a.tv)).toEqual(Array.from(b.tv));
      expect(ms).toBeLessThan(3000);
      console.log(`navmesh ${def.map.n}²: ${a.vx.length} corners, ${a.tv.length / 3} triangles, ${ms.toFixed(0)} ms`);
    }
  });
});
