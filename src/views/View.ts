// What a view provides. The input, HUD and minimap only talk to the view through this,
// so a different renderer (e.g. a future 3D one) could be swapped in.
import type { ArtPack } from '../art/ArtPack';
import type { BuildingLook } from '../config';
import type { Fog } from '../sim/fog';
import type { Squad, World } from '../sim/world';
import type { SpeciesSprites } from '../sprites/pmd';

/** A short-lived move/attack marker on the ground. */
export interface Marker { x: number; y: number; age: number; color: number }

/** Shared state handed to every view. */
export interface ViewCtx {
  world: World;
  fog: Fog;
  sprites: Record<string, SpeciesSprites>;
  pack: ArtPack;
  tileSize: number;
  look: BuildingLook;
  markers: Marker[];
}

export interface View {
  readonly canvas: HTMLCanvasElement;
  /** Show the view (rebuilds art if the tile size or building look changed). */
  activate(): Promise<void>;
  deactivate(): void;
  /** Rebuild static art after a tile size or building look change. */
  rebuild(): void;
  render(dt: number): void;

  // camera
  readonly zoom: number;
  getCenter(): { x: number; y: number };
  setCenter(x: number, y: number): void;
  setZoom(z: number): void;
  panBy(dxPx: number, dyPx: number): void;
  zoomAt(factor: number, sx: number, sy: number): void;

  // picking (screen px in CSS pixels)
  screenToGround(sx: number, sy: number): { x: number; y: number } | null;
  pickSquad(sx: number, sy: number): Squad | null;
  squadsInRect(x0: number, y0: number, x1: number, y1: number, team: number): Squad[];
  /** Ground points (tiles) under the 4 screen corners, for the minimap. */
  viewCorners(): { x: number; y: number }[];
}
