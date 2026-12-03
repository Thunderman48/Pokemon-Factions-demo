// What a view provides. The input, HUD and minimap only talk to the view through this,
// so a different renderer (e.g. a future 3D one) could be swapped in.
import type { BuildingLook, PackId } from '../packs/types';
import type { PaletteId } from '../packs/palettes';
import type { Fog } from '../sim/fog';
import type { Squad, World } from '../sim/world';
import type { SpeciesSprites } from '../sprites/pmd';

/** A short-lived move/attack marker on the ground. */
export interface Marker { x: number; y: number; age: number; color: number }

/** Shared state handed to the view. */
export interface ViewCtx {
  world: World;
  fog: Fog;
  sprites: Record<string, SpeciesSprites>;
  /** Which test scene is shown: the 64×64 map or the building gallery. */
  scene: 'map' | 'gallery';
  packId: PackId;
  look: BuildingLook;
  /** Command Center tier shown on the map (1–6). */
  tier: number;
  /** Show map buildings under construction. */
  construction: boolean;
  tileSize: number;
  markers: Marker[];
  /** Season for the Storybook style. */
  season: 'summer' | 'autumn';
  /** Chosen palette per art pack (packs without palette options ignore it). */
  palettes: Partial<Record<PackId, PaletteId>>;
  /** Per-tile minimap colours from the last art bake. */
  minimap: Uint8ClampedArray | null;
}

export interface View {
  readonly canvas: HTMLCanvasElement;
  /** Show the view (rebuilds art if the tile size or building look changed). */
  activate(progress?: (fraction: number, label: string) => void): Promise<void>;
  deactivate(): void;
  /** Rebuild static art after any art setting changes (resolves when the new art is shown). */
  rebuild(progress?: (fraction: number, label: string) => void): Promise<void>;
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
