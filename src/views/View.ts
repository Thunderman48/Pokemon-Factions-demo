// What a view provides. The input, HUD and minimap only talk to the view through this,
// so a different renderer (e.g. a future 3D one) could be swapped in.
import type { Alerts } from '../ui/alerts';
import type { PackId } from '../packs/types';
import type { DebugView } from './debugOverlay';
import type { Fog } from '../sim/fog';
import type { Squad, World } from '../sim/world';
import type { Cmd } from '../sim/commands';
import type { Selection } from '../client/selection';
import type { Building } from '../sim/map';
import type { SceneId } from '../sim/scene';
import type { SpeciesSprites } from '../sprites/pmd';

/** A short-lived move/attack marker on the ground. */
export interface Marker { x: number; y: number; age: number; color: number }

/** Shared state handed to the view. */
export interface ViewCtx {
  /** The running simulation (read only: change it with `issue`). */
  world: World;
  /** Fog of war seen by the local player (view state, not game state). */
  fog: Fog;
  /** The local player's selection (client state). */
  sel: Selection;
  /** The local player's team. */
  localTeam: number;
  /** Give an order: it becomes a command applied on a coming tick. */
  issue: (c: Cmd) => void;
  /** 0..1: how far between the previous and the current tick to draw. */
  alpha: number;
  sprites: Record<string, SpeciesSprites>;
  /** Which scene is shown: the 64×64 test map, the building gallery, or a generated test map. */
  scene: SceneId;
  packId: PackId;
  /** Command Center tier shown on the map (1–6). */
  tier: number;
  /** Show map buildings under construction. */
  construction: boolean;
  /** Screen px hidden by the bottom HUD console: the camera centre sits in the middle of the area above it. */
  viewInsetBottom: number;
  /** Show finished buildings burning (test toggle for the damage VFX). */
  damaged: boolean;
  tileSize: number;
  markers: Marker[];
  /** Season for the GPU styles (Toon, Painted). */
  season: 'summer' | 'autumn';
  /** Miniature style: tilt-shift blur at the top and bottom of the screen (Settings → Display). */
  tiltShift: boolean;
  /** Per-tile minimap colours from the last art bake. */
  minimap: Uint8ClampedArray | null;
  /** Squad under the mouse (shows its HP bar), and whether Alt is held (shows every HP bar). */
  hover: Squad | null;
  showAllBars: boolean;
  /** Shift is held: the selected squads' queued orders show as lines (owner, 2026-12-23, StarCraft II). */
  shiftHeld: boolean;
  /** Alerts (owner, 2026-12-23): fed by the view from the simulation's events; pinged on the minimap; Space jumps. */
  alerts?: Alerts;
  /** Damage numbers (Settings): off, merged per squad, or one per hit. */
  dmgNumbers: 'off' | 'merged' | 'perHit';
  /** 'dev' in Dev Mode (the sandbox plus the DEV tab), 'sandbox', 'solo' or 'multi'. */
  mode: 'solo' | 'multi' | 'sandbox' | 'dev';
  /** Movement lab overlay (Dev Mode): on/off and its layers. View only. */
  debug?: DebugView;
}

export interface View {
  readonly canvas: HTMLCanvasElement;
  /** Show the view (rebuilds art if the tile size or style changed). */
  activate(progress?: (fraction: number, label: string) => void): Promise<void>;
  deactivate(): void;
  /** Rebuild static art after any art setting changes (resolves when the new art is shown). */
  /** `target` (tiles): where the camera will be, so the art there is ready first. */
  rebuild(progress?: (fraction: number, label: string) => void, target?: { x: number; y: number }): Promise<void>;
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
  /** The building drawn under a screen point (front-most), if any. */
  pickBuilding(sx: number, sy: number): Building | null;
  /** A picture of a building in the current art style (data URL), for the HUD portrait. */
  buildingPortrait(id: number): string | null;
  squadsInRect(x0: number, y0: number, x1: number, y1: number, team: number): Squad[];
  /** Ground points (tiles) under the 4 screen corners, for the minimap. */
  viewCorners(): { x: number; y: number }[];
}
