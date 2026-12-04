// Tunable settings for the two GPU-drawn styles (Painted, Toon): outlines and the colour grade.
// Numbers only; the shaders and the scene builder read them from here.
import type { GpuStyle, Season } from './palette';

export interface Grade { saturation: number; contrast: number; brightness: number; warmth: number; vignette: number; haze: number }

export interface GpuStyleSettings {
  /** Ink outlines around model parts (null = none). Sizes are in tiles (scaled by the tile size). */
  ink: { width: number; fullSize: number; minScale: number; minSize: number; thin: number } | null;
  /** Ground drop shadows: edge softness and length (tiles per tile of height). */
  shadow: { soft: number; length: number };
  /** Terrain ink lines (cliff edges, shore) in tiles (0 = none). */
  terrainInk: number;
  grade: Record<Season, Grade>;
}

/**
 * Retro = a pixelization shader over another GPU style: the scene is drawn at the art resolution
 * (1 px per tile/16 at zoom 1), `supersample`× finer and averaged down, then blown up with hard
 * square pixels. Below zoom 1 the art pixels are smaller than screen pixels, so it draws normally.
 */
export const RETRO: { base: GpuStyle; supersample: number } = { base: 'painted', supersample: 2 };

/**
 * 3D Pixel: a pixel-art shader like the t3ssel8r / Godot / Unity "3D pixel art" pipelines. The scene
 * is drawn at the art resolution with no anti-aliasing and hard light bands, then a final pass adds
 * 1 px outlines (depth edges) and highlights (convex normal edges) and snaps every pixel to a palette
 * built from the base style's own colours, with a world-locked ordered dither. Numbers are first-pass.
 */
export const PIXEL3D = {
  base: 'painted' as GpuStyle,
  /** Outline: summed depth step to the 4 neighbours (tiles of camera depth), smoothstep edges. */
  outline: { from: 0.35, to: 0.5, strength: 0.55 },
  /** Highlight on convex edges: normal crease amount (1 - n·n'), smoothstep edges. */
  highlight: { from: 0.12, to: 0.3, strength: 0.28, maxDepthStep: 0.3 },
  /** Ordered dither (4×4 Bayer) only where two light bands meet: half-width of that strip, in bands. */
  bandDither: 0.14,
  /** Colour grade applied before the palette snap (no screen-position effects: vignette, haze). */
  grade: {
    summer: { saturation: 1.08, contrast: 1.05, brightness: 1.03, warmth: 0.14, vignette: 0, haze: 0 },
    autumn: { saturation: 1.08, contrast: 1.05, brightness: 1.03, warmth: 0.3, vignette: 0, haze: 0 },
  } as Record<Season, Grade>,
};

/** Which GPU style draws a pack. */
export function gpuStyleOf(pack: string): GpuStyle {
  return pack === 'toon' ? 'toon' : pack === 'retro' ? RETRO.base : pack === 'pixel3d' ? PIXEL3D.base : 'painted';
}

export const GPU_STYLES: Record<GpuStyle, GpuStyleSettings> = {
  painted: {
    ink: null,
    shadow: { soft: 0.22, length: 1.05 },
    terrainInk: 0,
    grade: {
      summer: { saturation: 1.06, contrast: 1.03, brightness: 1.02, warmth: 0.14, vignette: 0.14, haze: 0.22 },
      autumn: { saturation: 1.06, contrast: 1.03, brightness: 1.02, warmth: 0.3, vignette: 0.2, haze: 0.12 },
    },
  },
  toon: {
    ink: { width: 0.085, fullSize: 0.9, minScale: 0.5, minSize: 0.1, thin: 0.06 },
    shadow: { soft: 0.1, length: 1.2 },
    terrainInk: 0.075,
    grade: {
      summer: { saturation: 1.04, contrast: 1.02, brightness: 1.0, warmth: 0.04, vignette: 0.0, haze: 0.0 },
      autumn: { saturation: 1.04, contrast: 1.02, brightness: 1.0, warmth: 0.12, vignette: 0.0, haze: 0.0 },
    },
  },
};
