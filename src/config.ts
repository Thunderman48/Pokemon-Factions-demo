// Every tunable number for the view-style test lives here.
// Distances are in tiles unless the name says px. Times are in seconds unless the name says ms.

export const CONFIG = {
  map: {
    size: 40, // tiles per side
  },

  /** Tile size in screen px at zoom 1. The page has buttons for each. */
  tileSizes: [16, 24, 32] as const,
  defaultTileSize: 24,

  /** How tall one height level (the plateau) is, in tiles of screen height. */
  heightLevelTiles: {
    topDown: 1.0, // style 2: cliff face is one tile tall
    iso: 1.0, // style 3: cliff face height = this × tile size px
    objectsInFlatStyle: 1.0, // style 1 has flat terrain, but buildings still show their front wall
    world3d: 1.0, // style 4: plateau height in tile units
  },

  camera: {
    startZoom: 2,
    zoomMin: 0.5,
    zoomMax: 5,
    zoomStep: 1.15, // per wheel notch
    panSpeedPx: 900, // screen px per second for arrow keys and edge pan
    edgeMarginPx: 14, // mouse within this many px of the window edge pans
    edgePanEnabled: true,
  },

  view3d: {
    fovDeg: 24,
    pitchDeg: 52, // camera tilt down from horizontal
    /** Camera distance (tiles) at zoom 1; divided by zoom. */
    distanceAtZoom1: 88,
    /**
     * 'camera': sprites always face the camera and stay straight on screen (Octopath-like, no lean).
     * 'upright': sprites stand vertical in the world (they lean near screen edges) and are stretched
     * to keep their 2D proportions under the tilted camera.
     */
    spriteFacing: 'camera' as 'camera' | 'upright',
  },

  units: {
    /** Tiles per second. */
    speed: {
      eevee: 3.2,
      zigzagoon: 3.4,
      snorlax: 1.8,
      rattata: 3.4,
      bidoof: 2.6,
      kangaskhan: 2.4,
    } as Record<string, number>,
    squadSize: {
      eevee: 3,
      zigzagoon: 3,
      snorlax: 1,
      rattata: 3,
      bidoof: 3,
      kangaskhan: 1,
    } as Record<string, number>,
    /** Members stand within this radius of the squad centre. */
    clusterRadius: 0.6,
    /** Members push apart below this distance. */
    separation: 0.42,
    /** Members can go this much faster than the squad centre to catch up. */
    catchUpFactor: 1.35,
    /** Melee reach between an attacker member and its target member. */
    attackRange: 0.85,
    /** Distance between squads when several squads get one move order. */
    groupSpacing: 1.6,
    /** Walk animation plays this much faster per tile/s of speed. */
    walkAnimRate: 0.35,
  },

  vision: {
    unit: 7, // tiles
    building: 6,
    tickMs: 150, // fog recalculation interval
  },

  fog: {
    enabledAtStart: true,
    /** Grey levels the fog multiplies the scene by: 1 = no fog, 0 = black. */
    visible: 1.0,
    explored: 0.42,
    unexplored: 0.0,
  },

  input: {
    dragThresholdPx: 6, // mouse moves more than this = box select instead of click
    longPressMs: 450, // touch: hold this long, then drag = box select
    touchMoveTolerancePx: 12, // finger can wobble this much and still count as a tap / long press
    tapMaxMs: 350,
    pickPaddingPx: 3, // extra hit area around sprites
  },

  spawn: {
    count: 100, // squads added per button press
  },

  minimap: {
    sizePx: 168,
  },

  /** PMD frame durations are in 1/60 s game frames. */
  pmdFrameSeconds: 1 / 60,
};

export type ViewStyleId = 1 | 2 | 3 | 4;
export type BuildingLook = 'town' | 'pmd';
