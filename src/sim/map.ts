// The tile map: ground, height levels (0–2), ramps, props, decor and building footprints.
// Pure data + rules; no rendering. Also used inside the art bake worker (see toData / fromData).
import { len, SQRT1_2 } from './fmath';

export enum Ground { Grass = 0, TallGrass = 1, Flowers = 2, Dirt = 3, Paved = 4, Sand = 5, Shallow = 6, Water = 7, Bridge = 8 }
/** Blocking objects standing on a tile. */
export enum Prop { None = 0, Tree = 1, Rock = 2, Bush = 3, Pillar = 4, RuinWall = 5, Statue = 6 }
/** Non-blocking ground decoration. */
export enum Decor { None = 0, Stones = 1, Mushrooms = 2, Stump = 3, Leaves = 4, Rubble = 5, Scree = 6, Reeds = 7, LilyPads = 8, Log = 9, Clover = 10 }
/** Tree kinds (stored in `sub` for Prop.Tree). */
export enum TreeKind { Round = 0, Pine = 1, Autumn = 2 }

export type BuildingKind =
  | 'command' | 'center' | 'storehouse' | 'training' | 'lab' | 'altar'
  | 'mine' | 'watchtower' | 'safehouse' | 'campfire' | 'converter';

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number; // top-left tile
  y: number;
  w: number;
  h: number;
  team: number;
  /** Ground level the building stands on. */
  level: number;
  /** Command Center tier 1–6 (other buildings ignore it). */
  tier: number;
  construction: boolean;
  /** Design variant, e.g. the Altar: 0 = Regigigas, 1 = Arceus. */
  variant: number;
}

export type RampDir = 'N' | 'E' | 'S' | 'W';

/** A ramp (or stone stairs) going down in direction `dir` from level `high` to level `low`. */
export interface Ramp {
  x0: number;
  x1: number; // inclusive
  y0: number;
  y1: number; // inclusive
  dir: RampDir;
  high: number;
  low: number;
  stairs: boolean;
}

/** Height of the water surface (a little below the ground, so banks show). */
export const WATER_Z = -0.14;

export interface MapData {
  n: number;
  ground: Uint8Array;
  level: Uint8Array;
  ramp: Int16Array;
  prop: Uint8Array;
  sub: Uint8Array;
  variant: Uint8Array;
  decor: Uint8Array;
  building: Int16Array;
  ramps: Ramp[];
  buildings: Building[];
  play: PlayRect;
}

/** The playable part of the map (tiles x0 ≤ i < x1, y0 ≤ j < y1). Outside it is decorative boundary. */
export interface PlayRect { x0: number; y0: number; x1: number; y1: number }

export class GameMap {
  readonly n: number;
  readonly ground: Uint8Array;
  readonly level: Uint8Array;
  /** Index into `ramps`, or -1. */
  readonly ramp: Int16Array;
  readonly prop: Uint8Array;
  /** Prop sub-type: tree kind, rock size, bush Berry colour. */
  readonly sub: Uint8Array;
  readonly variant: Uint8Array;
  readonly decor: Uint8Array;
  readonly building: Int16Array;
  readonly ramps: Ramp[] = [];
  readonly buildings: Building[] = [];
  /** Bumped whenever walkable ground changes (a building, a ramp), so the navigation mesh is rebuilt. */
  navVersion = 0;
  /** Cached cliff cuts (see freezeCuts); null while the map is still being edited. */
  private cuts: Int8Array | null = null;

  /** Renderers call this once the map is final: cliff cuts are then looked up instead of recomputed. */
  freezeCuts() {
    this.navVersion++;
    this.cuts = null;
    const c = new Int8Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) c[this.idx(i, j)] = this.cliffCut(i, j);
    this.cuts = c;
  }

  /** The playable area; the rest is a decorative, unwalkable boundary (WC3 style). */
  play: PlayRect;

  constructor(n: number, data?: MapData) {
    this.n = n;
    this.play = data?.play ?? { x0: 0, y0: 0, x1: n, y1: n };
    const c = n * n;
    this.ground = data?.ground ?? new Uint8Array(c);
    this.level = data?.level ?? new Uint8Array(c);
    this.ramp = data?.ramp ?? new Int16Array(c).fill(-1);
    this.prop = data?.prop ?? new Uint8Array(c);
    this.sub = data?.sub ?? new Uint8Array(c);
    this.variant = data?.variant ?? new Uint8Array(c);
    this.decor = data?.decor ?? new Uint8Array(c);
    this.building = data?.building ?? new Int16Array(c).fill(-1);
    if (data) { this.ramps.push(...data.ramps); this.buildings.push(...data.buildings); }
  }

  static fromData(d: MapData): GameMap {
    return new GameMap(d.n, d);
  }

  toData(): MapData {
    return {
      n: this.n, ground: this.ground, level: this.level, ramp: this.ramp, prop: this.prop, sub: this.sub,
      variant: this.variant, decor: this.decor, building: this.building, ramps: this.ramps, buildings: this.buildings,
      play: this.play,
    };
  }

  idx(i: number, j: number): number {
    return j * this.n + i;
  }

  inside(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.n && j < this.n;
  }

  /** Is this tile inside the playable area? */
  inPlay(i: number, j: number): boolean {
    const p = this.play;
    return i >= p.x0 && j >= p.y0 && i < p.x1 && j < p.y1;
  }

  /** Does the map have a decorative boundary around the playable area? */
  get hasBoundary(): boolean {
    const p = this.play;
    return p.x0 > 0 || p.y0 > 0 || p.x1 < this.n || p.y1 < this.n;
  }

  /** How far (tiles) a point is outside the playable area (0 inside). */
  outside(x: number, y: number): number {
    const p = this.play;
    return len(Math.max(p.x0 - x, 0, x - p.x1), Math.max(p.y0 - y, 0, y - p.y1));
  }

  isWater(i: number, j: number): boolean {
    const g = this.ground[this.idx(i, j)];
    return g === Ground.Water || g === Ground.Shallow;
  }

  /** Can a unit stand on this tile at all? (Shallows and the bridge are walkable; deep water is not.) Trees don't
   *  block (owner, 2026-12-12): units walk between the trunks, slowly (see isTree). */
  walkable(i: number, j: number): boolean {
    if (!this.inside(i, j) || !this.inPlay(i, j)) return false;
    const k = this.idx(i, j);
    const p = this.prop[k];
    return this.ground[k] !== Ground.Water && (p === Prop.None || p === Prop.Tree) && this.building[k] < 0;
  }

  /** A tree stands on this tile: walkable but slow, with a trunk in the middle, and it hides what is in the forest. */
  isTree(i: number, j: number): boolean {
    return this.inside(i, j) && this.prop[this.idx(i, j)] === Prop.Tree;
  }

  /** Height groups this tile connects to: one bit per level, plus one bit per ramp. */
  conn(i: number, j: number): number {
    const k = this.idx(i, j);
    const ri = this.ramp[k];
    if (ri < 0) return 1 << this.level[k];
    const r = this.ramps[ri];
    const bit = 1 << (8 + ri);
    const pos = this.rampRow(r, i, j);
    const len = this.rampLen(r);
    let c = bit;
    if (pos === 0) c |= 1 << r.high;
    if (pos === len - 1) c |= 1 << r.low;
    return c;
  }

  private rampLen(r: Ramp): number {
    return r.dir === 'N' || r.dir === 'S' ? r.y1 - r.y0 + 1 : r.x1 - r.x0 + 1;
  }

  /** 0 at the high end of the ramp, len-1 at the low end. */
  private rampRow(r: Ramp, i: number, j: number): number {
    switch (r.dir) {
      case 'S': return j - r.y0;
      case 'N': return r.y1 - j;
      case 'E': return i - r.x0;
      case 'W': return r.x1 - i;
    }
  }

  /** Can a unit step directly from tile a to neighbouring tile b (8 directions, no corner cutting)? */
  canStep(ai: number, aj: number, bi: number, bj: number): boolean {
    if (!this.walkable(bi, bj)) return false;
    if ((this.conn(ai, aj) & this.conn(bi, bj)) === 0) return false;
    if (ai !== bi && aj !== bj) {
      const ca = this.conn(ai, aj);
      const cb = this.conn(bi, bj);
      // the two tiles beside the step; a raised tile whose cut-off corner is the step's corner counts as the low
      // ground drawn there (owner, 2026-12-12: only half the tile is high)
      const both = ca & cb;
      if (!this.cornerPasses(bi, aj, ai - bi, bj - aj, both) || !this.cornerPasses(ai, bj, bi - ai, aj - bj, both)) return false;
    }
    return true;
  }

  /** Can a diagonal step on height groups `mask` pass tile (i, j)'s corner toward (sx, sy)? A raised tile whose corner
   *  there is cut off is the low ground of its diagonal neighbour at that corner. */
  private cornerPasses(i: number, j: number, sx: number, sy: number, mask: number): boolean {
    if (!this.walkable(i, j)) return false;
    if (this.conn(i, j) & mask) return true;
    const cut = this.cliffCut(i, j);
    if (!cut || CUT_DIR[cut][0] !== sx || CUT_DIR[cut][1] !== sy) return false;
    const di = i + sx, dj = j + sy;
    return this.walkable(di, dj) && (this.conn(di, dj) & mask) !== 0;
  }

  /** Height of ramp r at world point (x, y). */
  private rampHeight(r: Ramp, x: number, y: number): number {
    let t: number;
    switch (r.dir) {
      case 'S': t = (y - r.y0) / (r.y1 + 1 - r.y0); break;
      case 'N': t = (r.y1 + 1 - y) / (r.y1 + 1 - r.y0); break;
      case 'E': t = (x - r.x0) / (r.x1 + 1 - r.x0); break;
      case 'W': t = (r.x1 + 1 - x) / (r.x1 + 1 - r.x0); break;
    }
    t = Math.max(0, Math.min(1, t));
    return r.high - (r.high - r.low) * t;
  }

  /** Ground height (in levels) at a world point. Ramps slope smoothly; water sits a little lower. */
  /** The tile whose movement rules a point follows. A raised tile's cut-off corner is drawn as low ground, so a
   *  point there belongs to the low tile diagonal to it (owner, 2026-12-08: Pokémon seemed to walk through cliff
   *  corners when the drawing and the rules disagreed). */
  tileAt(x: number, y: number): [number, number] {
    const i = Math.floor(x), j = Math.floor(y);
    if (!this.inside(i, j)) return [i, j];
    const cut = this.cliffCut(i, j);
    if (cut && cutSide(cut, x - i, y - j) < 0) return CUT_DIAG[cut](i, j);
    return [i, j];
  }

  heightAt(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (!this.inside(i, j)) return 0;
    const cut = this.cliffCut(i, j);
    if (cut && cutSide(cut, x - i, y - j) < 0) return this.flatHeight(...CUT_DIAG[cut](i, j));
    return this.flatHeight(i, j, x, y);
  }

  private flatHeight(i: number, j: number, x = i + 0.5, y = j + 0.5): number {
    const k = this.idx(i, j);
    const ri = this.ramp[k];
    if (ri >= 0) return this.rampHeight(this.ramps[ri], x, y);
    const g = this.ground[k];
    if (g === Ground.Water || g === Ground.Shallow) return this.level[k] + WATER_Z;
    return this.level[k];
  }

  /**
   * Drawing only: a raised tile whose one corner sticks out into lower ground has that corner cut off
   * diagonally (like StarCraft's diagonal cliffs), so cliff lines run straight instead of in tile steps.
   * 0 none, 1 NW, 2 NE, 3 SE, 4 SW (the corner that is cut away).
   */
  cliffCut(i: number, j: number): number {
    if (!this.inside(i, j)) return 0;
    const k = this.idx(i, j);
    if (this.cuts) return this.cuts[k];
    if (this.ramp[k] >= 0 || this.prop[k] !== Prop.None || this.building[k] >= 0 || this.ground[k] === Ground.Bridge || this.isWater(i, j)) return 0;
    const h = this.level[k];
    const low = (a: number, b: number) => {
      if (!this.inside(a, b)) return -1;
      const kk = this.idx(a, b);
      if (this.ramp[kk] >= 0) return -1;
      const z = this.flatHeight(a, b);
      return z <= h - 0.5 ? z : -1;
    };
    let found = 0;
    for (let c = 1; c <= 4; c++) {
      const [dx, dy] = CUT_DIR[c];
      const za = low(i + dx, j), zb = low(i, j + dy), zd = low(i + dx, j + dy);
      if (za < 0 || zb < 0 || zd < 0 || Math.abs(za - zb) > 0.2 || Math.abs(za - zd) > 0.2) continue;
      if (found) return 0; // a peninsula: leave it square
      found = c;
    }
    if (!found) return 0;
    // the two other sides must stay high, or the tile is a thin spur
    const [dx, dy] = CUT_DIR[found];
    if (low(i - dx, j) >= 0 || low(i, j - dy) >= 0) return 0;
    return found;
  }

  /** Heights of a tile's 4 corners: NW, NE, SE, SW. */
  cornerHeights(i: number, j: number): [number, number, number, number] {
    const k = this.idx(i, j);
    const ri = this.ramp[k];
    if (ri >= 0) {
      const r = this.ramps[ri];
      return [this.rampHeight(r, i, j), this.rampHeight(r, i + 1, j), this.rampHeight(r, i + 1, j + 1), this.rampHeight(r, i, j + 1)];
    }
    const h = this.flatHeight(i, j);
    return [h, h, h, h];
  }

  /** Vision level: each level sees its own level and below, never up. */
  visionLevel(i: number, j: number): number {
    const k = this.idx(i, j);
    if (this.ramp[k] >= 0) return Math.round(this.heightAt(i + 0.5, j + 0.5) - 0.01);
    return this.level[k];
  }

  /** Is this tile raised above low ground (level ≥ 1 or a ramp)? */
  raised(i: number, j: number): boolean {
    if (!this.inside(i, j)) return false;
    const k = this.idx(i, j);
    return this.level[k] > 0 || this.ramp[k] >= 0;
  }

  /** Highest corner of a tile. */
  topHeight(i: number, j: number): number {
    return Math.max(...this.cornerHeights(i, j));
  }

  addBuilding(b: Omit<Building, 'id'>): Building {
    this.navVersion++;
    const nb: Building = { ...b, id: this.buildings.length };
    for (let j = b.y; j < b.y + b.h; j++)
      for (let i = b.x; i < b.x + b.w; i++) {
        const k = this.idx(i, j);
        if (this.building[k] >= 0 || this.prop[k] !== Prop.None || this.isWater(i, j) || this.ramp[k] >= 0 || this.level[k] !== b.level)
          throw new Error(`Building ${b.kind} at ${b.x},${b.y} overlaps something at ${i},${j}`);
        this.building[k] = nb.id;
      }
    this.buildings.push(nb);
    return nb;
  }

  addRamp(r: Ramp) {
    this.navVersion++;
    const ri = this.ramps.length;
    this.ramps.push(r);
    for (let j = r.y0; j <= r.y1; j++) for (let i = r.x0; i <= r.x1; i++) {
      const k = this.idx(i, j);
      this.ramp[k] = ri;
      this.level[k] = r.low;
      this.prop[k] = Prop.None;
      if (r.stairs) this.ground[k] = Ground.Paved;
    }
  }
}

/** Per cut corner: the direction of the cut-off corner (dx, dy). */
const CUT_DIR: [number, number][] = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]];
/** The diagonal neighbour whose height the cut-off triangle takes. */
const CUT_DIAG: ((i: number, j: number) => [number, number])[] = [
  (i, j) => [i, j], (i, j) => [i - 1, j - 1], (i, j) => [i + 1, j - 1], (i, j) => [i + 1, j + 1], (i, j) => [i - 1, j + 1],
];

/** Signed distance (tiles) of a point (fx, fy within the tile) from the cut diagonal; > 0 on the high side. */
export function cutSide(cut: number, fx: number, fy: number): number {
  const r = SQRT1_2;
  switch (cut) {
    case 1: return (fx + fy - 1) * r;
    case 2: return (fy - fx) * r;
    case 3: return (1 - fx - fy) * r;
    case 4: return (fx - fy) * r;
    default: return 9;
  }
}
