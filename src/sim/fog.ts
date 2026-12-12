// Fog of war, StarCraft style: unexplored (black), explored (dark, no enemy units), visible.
// Squads see what they could walk to, high ground sees down, and they see 2 tiles up a cliff (the same sight
// the simulation fights by: World.sightOf, src/sim/sight.ts; owner, 2026-12-11). Buildings: a straight circle
// that doesn't see up a cliff.
// This is what one player sees (view state): each player has their own, and it never changes the simulation.
import { CONFIG } from '../config';
import { DATA } from '../data';
import { DT, type World } from './world';

export const UNEXPLORED = 0;
export const EXPLORED = 1;
export const VISIBLE = 2;

export class Fog {
  readonly n: number;
  readonly state: Uint8Array;
  enabled = CONFIG.fog.enabledAtStart;
  /** Incremented every recalculation so views know when to refresh fog textures. */
  version = 0;
  private ticks = 0;

  constructor(private world: World, readonly team: number) {
    this.n = world.map.n;
    this.state = new Uint8Array(this.n * this.n);
    // the decorative boundary ring is always shown as explored ground
    const map = world.map;
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) if (!map.inPlay(i, j)) this.state[j * this.n + i] = EXPLORED;
    this.recalc();
  }

  /** Called after every simulation tick; recalculates every few ticks (engine.fogRecalcMs). */
  onTick() {
    if (++this.ticks * DT * 1000 >= DATA.engine.fogRecalcMs) { this.ticks = 0; this.recalc(); }
  }

  /** Is this tile visible right now (always true with fog off)? */
  visibleAt(x: number, y: number): boolean {
    if (!this.enabled) return true;
    // the tile the point is on as the rules see it (a raised tile's cut-off corner is low ground)
    const [i, j] = this.world.map.tileAt(x, y);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return false;
    return this.state[j * this.n + i] === VISIBLE;
  }

  /** Fog state for drawing (VISIBLE everywhere with fog off). */
  drawState(i: number, j: number): number {
    if (!this.enabled) return VISIBLE;
    return this.state[j * this.n + i];
  }

  recalc() {
    const { map } = this.world;
    const n = this.n;
    const s = this.state;
    for (let k = 0; k < s.length; k++) if (s[k] === VISIBLE) s[k] = EXPLORED;
    const reveal = (x: number, y: number, r: number) => {
      const [vi, vj] = map.tileAt(x, y);
      if (!map.inside(vi, vj)) return;
      const level = map.visionLevel(vi, vj);
      const r2 = r * r;
      for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(n - 1, Math.floor(y + r)); j++)
        for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(n - 1, Math.floor(x + r)); i++) {
          const dx = i + 0.5 - x, dy = j + 0.5 - y;
          if (dx * dx + dy * dy > r2) continue;
          if (map.visionLevel(i, j) > level) continue; // can't see up a cliff
          if (map.isTree(i, j)) continue; // nor into a forest (owner, 2026-12-12)
          s[j * n + i] = VISIBLE;
        }
    };
    for (const sq of this.world.squads) {
      if (sq.team !== this.team) continue;
      const f = this.world.sightOf(sq);
      for (let j = Math.max(0, f.cj - f.r); j <= Math.min(n - 1, f.cj + f.r); j++)
        for (let i = Math.max(0, f.ci - f.r); i <= Math.min(n - 1, f.ci + f.r); i++) if (f.sees(i, j)) s[j * n + i] = VISIBLE;
    }
    for (const b of map.buildings) if (b.team === this.team) reveal(b.x + b.w / 2, b.y + b.h / 2, DATA.engine.buildingVisionTiles);
    this.version++;
  }
}
