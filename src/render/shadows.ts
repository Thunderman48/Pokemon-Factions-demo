// Ground shadow maps: terrain shadows (cliffs blocking the sun) and soft drop shadows of trees,
// rocks, ruins and buildings, stored per height level on a sub-tile grid.
import type { GameMap } from '../sim/map';
import { SUN } from './materials';
import { smoothstep } from './util';

export type Caster =
  | { kind: 'blob'; x: number; y: number; base: number; height: number; r: number; trunk: number }
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number; base: number; height: number };

const R = 6; // cells per tile

export class ShadowGrids {
  private n: number;
  private size: number;
  private terrain: Float32Array;
  private obj: Float32Array[];

  constructor(private map: GameMap, casters: Caster[], opts: { soft: number; length: number }) {
    this.n = map.n;
    this.size = this.n * R;
    const sz = this.size;
    this.terrain = new Float32Array(sz * sz);
    this.obj = [0, 1, 2].map(() => new Float32Array(sz * sz));
    this.bakeTerrain();
    const sdx = (-SUN[0] / SUN[2]) * opts.length, sdy = (-SUN[1] / SUN[2]) * opts.length;
    for (const c of casters) this.stamp(c, sdx, sdy, Math.max(0.04, opts.soft));
  }

  private bakeTerrain() {
    const sz = this.size, map = this.map;
    const lx = SUN[0], ly = SUN[1];
    const hl = Math.hypot(lx, ly);
    const dx = lx / hl, dy = ly / hl, slope = SUN[2] / hl;
    const raw = new Float32Array(sz * sz);
    // Speed-up with the same result: the highest the ground can be anywhere the ray can reach from a tile.
    // Ground is never above a tile's level or ramp top, or a neighbour's (cliff cuts borrow a diagonal
    // neighbour's height), so where nothing ahead is higher than the first test point, there's no shadow.
    const n = this.n, RAY = 5;
    const top = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) top[k] = map.ramp[k] >= 0 ? map.ramps[map.ramp[k]].high : map.level[k];
    const ub = new Float32Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) m = Math.max(m, top[b * n + a]);
        ub[j * n + i] = m;
      }
    const ahead = new Float32Array(n * n);
    const ex0 = Math.floor(Math.min(0, dx * RAY)), ex1 = Math.ceil(Math.max(0, dx * RAY)) + 1;
    const ey0 = Math.floor(Math.min(0, dy * RAY)), ey1 = Math.ceil(Math.max(0, dy * RAY)) + 1;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let m = 0;
        for (let b = Math.max(0, j + ey0); b <= Math.min(n - 1, j + ey1); b++)
          for (let a = Math.max(0, i + ex0); a <= Math.min(n - 1, i + ex1); a++) m = Math.max(m, ub[b * n + a]);
        ahead[j * n + i] = m;
      }
    for (let cy = 0; cy < sz; cy++)
      for (let cx = 0; cx < sz; cx++) {
        const x = (cx + 0.5) / R, y = (cy + 0.5) / R;
        const z = map.heightAt(x, y);
        let sh = 0;
        if (ahead[Math.floor(y) * n + Math.floor(x)] <= z + 0.12 * slope + 0.02) { raw[cy * sz + cx] = 0; continue; }
        for (let s = 0.12; s < 5; s += 0.12) {
          const h = map.heightAt(x + dx * s, y + dy * s);
          if (h > z + s * slope + 0.02) { sh = 1; break; }
        }
        raw[cy * sz + cx] = sh;
      }
    // soften
    for (let cy = 0; cy < sz; cy++)
      for (let cx = 0; cx < sz; cx++) {
        let sum = 0, cnt = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const x = cx + ox, y = cy + oy;
          if (x < 0 || y < 0 || x >= sz || y >= sz) continue;
          sum += raw[y * sz + x]; cnt++;
        }
        this.terrain[cy * sz + cx] = sum / cnt;
      }
  }

  private stamp(c: Caster, sdx: number, sdy: number, soft: number) {
    const sz = this.size;
    const level = Math.max(0, Math.min(2, Math.round(c.base)));
    const g = this.obj[level];
    const reach = c.height * Math.hypot(sdx, sdy) + 2;
    const [bx0, by0, bx1, by1] = c.kind === 'blob' ? [c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r] : [c.x0, c.y0, c.x1, c.y1];
    const x0 = Math.max(0, Math.floor((bx0 - reach) * R)), x1 = Math.min(sz - 1, Math.ceil((bx1 + reach) * R));
    const y0 = Math.max(0, Math.floor((by0 - reach) * R)), y1 = Math.min(sz - 1, Math.ceil((by1 + reach) * R));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const px = (cx + 0.5) / R, py = (cy + 0.5) / R;
        let cov = 0;
        if (c.kind === 'blob') {
          // canopy shadow
          const ex = c.x + sdx * c.height, ey = c.y + sdy * c.height;
          const d = Math.hypot(px - ex, py - ey);
          cov = 1 - smoothstep(c.r - soft, c.r + soft, d);
          // trunk shadow: a thin line from the foot toward the canopy shadow
          if (c.trunk > 0) {
            const vx = ex - c.x, vy = ey - c.y;
            const l2 = vx * vx + vy * vy || 1;
            const t = Math.max(0, Math.min(1, ((px - c.x) * vx + (py - c.y) * vy) / l2));
            const qd = Math.hypot(px - (c.x + vx * t), py - (c.y + vy * t));
            cov = Math.max(cov, (1 - smoothstep(c.trunk - 0.03, c.trunk + 0.03, qd)) * 0.9);
          }
        } else {
          // swept footprint along the shadow direction
          let best = Infinity;
          const steps = Math.max(8, Math.ceil(c.height * 6)); // dense enough for tall buildings
          for (let s = 0; s <= steps; s++) {
            const t = (s / steps) * c.height;
            const qx = px - sdx * t, qy = py - sdy * t;
            const ddx = qx < c.x0 ? c.x0 - qx : qx > c.x1 ? qx - c.x1 : 0;
            const ddy = qy < c.y0 ? c.y0 - qy : qy > c.y1 ? qy - c.y1 : 0;
            best = Math.min(best, Math.hypot(ddx, ddy));
          }
          cov = 1 - smoothstep(0, soft * 2, best);
        }
        const k = cy * sz + cx;
        if (cov > g[k]) g[k] = cov;
      }
  }

  private at(grid: Float32Array, x: number, y: number): number {
    const sz = this.size;
    const cx = Math.floor(x * R), cy = Math.floor(y * R);
    if (cx < 0 || cy < 0 || cx >= sz || cy >= sz) return 0;
    return grid[cy * sz + cx];
  }

  /** Object shadow only, for the ground level nearest z. */
  sampleObj(x: number, y: number, z: number): number {
    const level = Math.max(0, Math.min(2, Math.round(z)));
    return this.at(this.obj[level], x, y);
  }

  /** Grid size in cells per side (map size × cells per tile). */
  get cells(): number { return this.size; }

  /** RGBA bytes for a GPU texture: R/G/B = object shadows on levels 0/1/2, A = terrain shadow. */
  rgba(): Uint8Array {
    const sz = this.size;
    const out = new Uint8Array(sz * sz * 4);
    for (let k = 0; k < sz * sz; k++) {
      out[k * 4] = this.obj[0][k] * 255;
      out[k * 4 + 1] = this.obj[1][k] * 255;
      out[k * 4 + 2] = this.obj[2][k] * 255;
      out[k * 4 + 3] = this.terrain[k] * 255;
    }
    return out;
  }

  /** Terrain + object shadow on a ground point. */
  sample(x: number, y: number, z: number): number {
    return Math.max(this.at(this.terrain, x, y), this.sampleObj(x, y, z));
  }
}
