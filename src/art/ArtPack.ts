// The art pack is the only place terrain, prop and building art comes from.
// Views and geometry never draw art themselves, so a different (e.g. non-pixel, painted) pack
// can replace the pixel placeholder pack without touching game logic, cameras or renderers.
//
// All textures are square-on (top-down tile tops, flat wall/roof textures, front-facing props).
// The renderers map them onto each view's geometry (square tiles, iso diamonds, 3D meshes).
import type { BuildingKind, GameMap } from '../sim/map';
import type { BuildingLook } from '../config';

export interface PropArt {
  canvas: HTMLCanvasElement;
  /** Foot point (where it touches the ground) in canvas px. */
  anchorX: number;
  anchorY: number;
}

export type RoofShape = 'hip' | 'gable' | 'dome' | 'tent';

export interface BuildingArt {
  /** Wall height in tiles. */
  wallHeight: number;
  roof: RoofShape;
  /** Roof rise above the walls, in tiles. */
  roofHeight: number;
  /** Roof overhang past the walls, in tiles. */
  overhang: number;
  /** Front (+y / south) wall texture: (w × T) by (wallHeight × T) px. */
  front: HTMLCanvasElement;
  /** Side and back wall texture, tiled horizontally. */
  side: HTMLCanvasElement;
  /** Roof texture, tiled in both directions (mapped from above). */
  roofTex: HTMLCanvasElement;
}

export type TileMode = 'flat' | 'raised';

export interface ArtPack {
  id: string;
  /** false = nearest-neighbour (pixel art); true = smooth filtering for painted/HD packs. */
  smoothTerrain: boolean;

  /**
   * The top surface of tile (i, j), T × T px.
   * 'flat' (style 1): show cliffs as flat walls and the ramp as stairs inside the tile.
   * 'raised' (styles 2–4): height is shown by geometry; just add a lip on cliff edges.
   */
  tileTop(map: GameMap, i: number, j: number, T: number, mode: TileMode): ImageData;

  /** Cliff face texture for one height level: T px wide per tile (tiled horizontally), facePx tall. */
  cliffFace(T: number, facePx: number): HTMLCanvasElement;

  /** Tree, rock or Berry bush, drawn front-on (used by every view, and as billboards in 3D). */
  prop(kind: 'tree' | 'rock' | 'bush', variant: number, T: number): PropArt;

  building(kind: BuildingKind, look: BuildingLook, w: number, h: number, T: number): BuildingArt;

  /** Colour for the minimap per tile. */
  minimapColor(map: GameMap, i: number, j: number): [number, number, number];
}
