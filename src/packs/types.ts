// The art pack interface: the single place the look of terrain, props and buildings comes from.
// Geometry (map, props, building models) is shared; a pack decides colours, patterns, outlines,
// shadows and runtime shaders. Swap or add packs here without touching game logic or cameras.
import type { BuildingKind, GameMap } from '../sim/map';
import type { M } from '../render/materials';
import type { Prim } from '../render/trace';
import type { RGB } from '../render/util';

export type PackId = 'gen3' | 'lush' | 'painterly' | 'painted' | 'storybook';
export type BuildingLook = 'medieval' | 'pokemon';

/** One surface sample handed to a pack's shader (reused object; read it, don't keep it). */
export interface Surface {
  mat: M;
  /** 0 top, 1 +x face, 2 +y face, 3 -x face, 4 -y face, 5 curved / sloped other. */
  face: number;
  wx: number; wy: number; wz: number;
  nx: number; ny: number; nz: number;
  /** Surface pattern coordinates in tiles (tops: world x/y; walls: along / up). */
  u: number; v: number;
  /** Global pixel coordinates (for dithering and stamps). */
  sx: number; sy: number;
  /** Pixels per tile (tile size × render scale). */
  T: number;
  /** Raw N·L. */
  ndl: number;
  /** Cast shadow amount 0..1 (1 = fully shadowed). */
  shadow: number;
  /** Ambient occlusion 0..1. */
  ao: number;
  /** Tops: distance to an edge with lower ground (tiles, 9 = none). Faces: height above the face bottom (tiles). */
  edge: number;
  /** Land: distance to water; water: distance to land (tiles, approx, 9 = far). */
  shore: number;
  /** Tops: distance to a neighbouring tile with a different ground material (tiles, 9 = none). */
  border: number;
  /** That neighbouring material. */
  borderMat: M;
  /** Variant / tint 0..255 (tile variant or part tint). */
  tint: number;
  /** Primitive / part index (objects) or tile index (terrain). */
  part: number;
  /** Height above the object's base (objects only). */
  hz: number;
  /** Height of the face (faces only; tiles). */
  faceH: number;
  /** Position across the hit box face, 0..1 (boxes only; for decals like signs and emblems). */
  pu: number; pv: number;
}

/** A small 2D sprite made by a pack (tall grass, decor, flames). */
export interface Sprite2D {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** Anchor in px (the ground point). */
  ax: number;
  ay: number;
}

export interface PropStyle {
  tree(kind: number, variant: number): Prim[];
  rock(size: number, variant: number): Prim[];
  bush(color: number, variant: number): Prim[];
  pillar(broken: number): Prim[];
  ruinWall(variant: number): Prim[];
  statue(): Prim[];
  crystal(): Prim[];
  bridgeRail(along: 'x' | 'y'): Prim[];
}

export interface GradeParams {
  saturation: number;
  contrast: number;
  brightness: number;
  warmth: number; // -1..1
  vignette: number; // 0..1
  haze: number; // 0..1 (soft light lift)
}

/** Terrain drawn as smooth vector shapes (the non-pixel pack). Colours are 0xRRGGBB. */
export interface VectorStyle {
  /** Props and buildings are rendered at this multiple of the tile size, then shown smoothly scaled down. */
  scale: number;
  grass: number[]; grassHigh: number[]; grassTop: number[];
  tall: number; dirt: number; sand: number; paved: number; pavedLine: number;
  stairs: number; stairLine: number; bridge: number; bridgeLine: number;
  water: number; shallow: number; foam: number;
  cliffLit: number; cliffDark: number; cliffBand: number; bank: number;
  flowers: number[];
  shadow: number; shadowAlpha: number;
}

export interface PixelPack {
  id: PackId;
  name: string;
  kind: 'pixel';
  /** Sprite outer outline colour (null = none) and how much inner depth edges darken (0..1). */
  outline: RGB | null;
  innerOutline: number;
  /** Terrain silhouette outline colour (null = none). */
  terrainOutline: RGB | null;
  /** Object drop shadows on the ground. */
  shadow: { strength: number; soft: number; length: number };
  /** Returns true when the pixel is open water (drawn on the animated water layer instead). */
  shadeTerrain(s: Surface, out: Uint8ClampedArray, o: number): boolean;
  shadeWater(s: Surface, out: Uint8ClampedArray, o: number): void;
  shadeObject(s: Surface, out: Uint8ClampedArray, o: number): void;
  props: PropStyle;
  tallGrass(T: number, variant: number, front: boolean): Sprite2D;
  decor(kind: number, T: number, variant: number): Sprite2D | null;
  flame(T: number, frame: number): Sprite2D;
  grade: GradeParams;
  /** Water animation strength 0..1 and wind sway strength 0..1. */
  waterAnim: number;
  wind: number;
  minimap(map: GameMap, i: number, j: number): RGB;
  /** Present for the non-pixel pack: terrain is drawn as vector shapes instead of baked pixels. */
  vector?: VectorStyle;
  /** When set, the bake snaps every pixel to these colours (palette options). */
  palette?: RGB[];
  /** Sprite outline thickness in render pixels (default 1). */
  outlineWidth?: number;
}

/** Building model request (models are shared by all packs). */
export interface BuildingSpec {
  kind: BuildingKind;
  look: BuildingLook;
  w: number;
  h: number;
  tier: number;
  construction: boolean;
  variant: number;
}
