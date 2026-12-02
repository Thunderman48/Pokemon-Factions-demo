// The tile map: ground, height levels, the ramp, props and building footprints.
// Pure data + rules; no rendering.

export enum Ground { Grass = 0, Flowers = 1, Path = 2, Water = 3 }
export enum Prop { None = 0, Tree = 1, Rock = 2, Bush = 3 }
/** Ramp part of a tile: none, the low half (joins low ground) or the high half (joins the plateau). */
export enum RampPart { None = 0, Low = 1, High = 2 }

export type BuildingKind = 'main' | 'small';

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number; // top-left tile
  y: number;
  w: number;
  h: number;
  team: number;
}

/** A ramp going down from the plateau toward +y (south). */
export interface Ramp {
  x0: number;
  x1: number; // inclusive
  y0: number; // first ramp row (high end)
  y1: number; // last ramp row (low end), inclusive
}

// Connection groups used for movement between neighbouring tiles.
const LOW = 1;
const HIGH = 2;
const RAMP = 4;

export class GameMap {
  readonly n: number;
  readonly ground: Uint8Array;
  readonly level: Uint8Array; // 0 low ground, 1 plateau
  readonly ramp: Uint8Array; // RampPart
  readonly prop: Uint8Array; // Prop
  readonly variant: Uint8Array; // art variation
  readonly building: Int16Array; // building id or -1
  readonly buildings: Building[] = [];
  readonly ramps: Ramp[] = [];

  constructor(n: number) {
    this.n = n;
    const c = n * n;
    this.ground = new Uint8Array(c);
    this.level = new Uint8Array(c);
    this.ramp = new Uint8Array(c);
    this.prop = new Uint8Array(c);
    this.variant = new Uint8Array(c);
    this.building = new Int16Array(c).fill(-1);
  }

  idx(i: number, j: number): number {
    return j * this.n + i;
  }

  inside(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.n && j < this.n;
  }

  /** Can a unit stand on this tile at all? */
  walkable(i: number, j: number): boolean {
    if (!this.inside(i, j)) return false;
    const k = this.idx(i, j);
    return this.ground[k] !== Ground.Water && this.prop[k] === Prop.None && this.building[k] < 0;
  }

  /** Height groups this tile connects to. */
  conn(i: number, j: number): number {
    const k = this.idx(i, j);
    const r = this.ramp[k];
    if (r === RampPart.High) return HIGH | RAMP;
    if (r === RampPart.Low) return LOW | RAMP;
    return this.level[k] ? HIGH : LOW;
  }

  /** Can a unit step directly from tile a to neighbouring tile b (8 directions, no corner cutting)? */
  canStep(ai: number, aj: number, bi: number, bj: number): boolean {
    if (!this.walkable(bi, bj)) return false;
    if ((this.conn(ai, aj) & this.conn(bi, bj)) === 0) return false;
    if (ai !== bi && aj !== bj) {
      // diagonal: both side tiles must be passable from a, and reach b
      if (!this.walkable(bi, aj) || !this.walkable(ai, bj)) return false;
      const ca = this.conn(ai, aj);
      const cb = this.conn(bi, bj);
      if ((this.conn(bi, aj) & ca & cb) === 0 || (this.conn(ai, bj) & ca & cb) === 0) return false;
    }
    return true;
  }

  rampAt(i: number, j: number): Ramp | undefined {
    for (const r of this.ramps) if (i >= r.x0 && i <= r.x1 && j >= r.y0 && j <= r.y1) return r;
    return undefined;
  }

  /** Ground height (in levels) at a world point. Ramps slope smoothly. */
  heightAt(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (!this.inside(i, j)) return 0;
    const k = this.idx(i, j);
    if (this.ramp[k] !== RampPart.None) {
      const r = this.rampAt(i, j)!;
      const t = (y - r.y0) / (r.y1 + 1 - r.y0);
      return Math.max(0, Math.min(1, 1 - t));
    }
    return this.level[k];
  }

  /** Heights of a tile's 4 corners: NW, NE, SE, SW. */
  cornerHeights(i: number, j: number): [number, number, number, number] {
    const k = this.idx(i, j);
    if (this.ramp[k] !== RampPart.None) {
      const r = this.rampAt(i, j)!;
      const len = r.y1 + 1 - r.y0;
      const top = 1 - (j - r.y0) / len;
      const bot = 1 - (j + 1 - r.y0) / len;
      return [top, top, bot, bot];
    }
    const h = this.level[k];
    return [h, h, h, h];
  }

  /** Vision level of a tile: low ground and the low half of the ramp are 0, plateau and high half are 1. */
  visionLevel(i: number, j: number): number {
    const k = this.idx(i, j);
    const r = this.ramp[k];
    if (r === RampPart.High) return 1;
    if (r === RampPart.Low) return 0;
    return this.level[k];
  }

  /** Is this tile raised above low ground (plateau or ramp)? Renderers draw these as blocks. */
  raised(i: number, j: number): boolean {
    if (!this.inside(i, j)) return false;
    const k = this.idx(i, j);
    return this.level[k] === 1 || this.ramp[k] !== RampPart.None;
  }

  addBuilding(kind: BuildingKind, x: number, y: number, w: number, h: number, team: number): Building {
    const b: Building = { id: this.buildings.length, kind, x, y, w, h, team };
    this.buildings.push(b);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.building[this.idx(i, j)] = b.id;
    return b;
  }
}
