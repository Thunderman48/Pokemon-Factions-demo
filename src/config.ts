// Every tunable number for the view test lives here.
// Distances are in tiles unless the name says px. Times are in seconds unless the name says ms.

export const CONFIG = {
  map: {
    size: 64, // tiles per side
  },

  /** Tile size in screen px at zoom 1 (the owner picked 16). */
  tileSize: 16,

  /** How tall one height level (the plateau's cliffs) is on screen, in tile heights (× tile size px). */
  cliffHeightTiles: 1.0,

  camera: {
    startZoom: 2,
    /** Title and menu screens: how fast the camera circles the base behind them (radians per second). */
    titleDrift: 0.06,
    zoomMin: 0.5,
    zoomMax: 5,
    zoomStep: 1.15, // per wheel notch
    panSpeedPx: 900, // screen px per second for arrow keys and edge pan
    edgeMarginPx: 14, // mouse within this many px of the window edge pans
    edgePanEnabled: true,
  },

  units: {
    /** How much of a PMD attack's forward lunge is kept (0 = attack in place, 1 = full lunge; Snorlax's
     *  body slam moves 21 px, more than a tile, so the full lunge slides through the target). */
    attackLunge: 0.3,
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

  /** Look-only numbers for the art polish pass (no gameplay effect). */
  art: {
    fog: {
      /** Fog canvas samples per tile (soft edges are drawn at this resolution). */
      res: 4,
      /** How far (tiles) noise bends the fog edge, and the noise scale (tiles per wiggle). */
      warp: 0.45,
      warpScale: 2.6,
      /** Blur passes over the fog canvas (each a 3×3 box at fog resolution). */
      blur: 2,
    },
    /** Organic ground borders (src/render/edges.ts). */
    edges: {
      /** Field samples per tile. */
      res: 8,
      /** Slow bend of every border (tiles) and its scale (tiles per bend). */
      warp: 0.3,
      warpScale: 1.9,
      /** Fine wiggle on top of the bend (tiles). */
      wiggle: 0.14,
      /** 0 = borders follow the tiles closely (Catmull-Rom), 1 = very round (B-spline). */
      smooth: 0.55,
    },
    /** Building models (src/models/buildings.ts). */
    buildings: {
      /** Height multiplier: a building's top ends up this many times higher (RTS buildings tower over units). */
      height: 1.6,
      /** Nothing below this height (tiles) is stretched, so doors, crates and fences keep their size. */
      keepBelow: 0.7,
      /** Cap for the solid block that casts a building's ground shadow (tiles). */
      maxShadowHeight: 7,
    },
    /** Damaged-building smoke and fire (src/views/vfx.ts). Rates are particles per second per roof spot. */
    vfx: {
      smokeRate: 9,
      smokeLife: 3.2,
      /** Rise speed (tiles/s), sideways wind drift (tiles/s), start and end size (tiles) of a smoke puff. */
      smokeRise: 0.8,
      smokeDrift: 0.3,
      smokeSize: 0.7,
      smokeGrow: 2.6,
      smokeAlpha: 0.8,
      fireRate: 26,
      fireLife: 0.6,
      fireRise: 0.9,
      fireSize: 0.55,
      /** Warm glow under each fire: size (tiles) and strength. */
      glowSize: 1.5,
      glowAlpha: 0.45,
    },
    /** Ambient life (src/views/ambient.ts). Look only. */
    ambient: {
      /** Chimney smoke: puffs per second per chimney, life (s), rise and drift (tiles/s), start size (tiles), alpha. */
      smokeRate: 2.2,
      smokeLife: 4.5,
      smokeRise: 0.45,
      smokeDrift: 0.2,
      smokeSize: 0.35,
      smokeAlpha: 0.45,
      /** Water sparkles: new sparkles per open-water tile per second, life (s), size (tiles), alpha. */
      sparklesPerTile: 0.12,
      sparkleLife: 0.7,
      sparkleSize: 0.3,
      sparkleAlpha: 0.85,
      /** Butterflies per flower tile, and the most on the map. */
      butterfliesPerFlower: 0.3,
      butterfliesMax: 24,
      /** A flock of birds crosses about this often (s), at this height (levels) and speed (tiles/s). */
      flockEvery: 25,
      birdHeight: 6,
      birdSpeed: 2.4,
      birdShadowAlpha: 0.3,
    },
    /** WC3-style decorative boundary around the playable map (src/sim/boundary.ts). */
    boundary: {
      /** Ring width in tiles. */
      width: 8,
      /** The ring fades to black from this far out (tiles) to its outer edge. */
      fadeFrom: 2.5,
      /** Hills: how fast they rise outward (levels per tile), noise strength and noise scale (tiles). */
      rise: 0.36,
      hillNoise: 2.4,
      hillScale: 7,
      /** Tree chance on open ring tiles (near the play edge → far out). */
      treesNear: 0.45,
      treesFar: 0.8,
      /** Boulder chance per ring tile. */
      rocks: 0.03,
      /** No trees, rocks or decor this close to the outer edge (it is black there anyway). */
      emptyEdge: 1.6,
      /** Mesh detail of boundary trees in the GPU styles (1 = full, like playable-map trees at 0.85). */
      treeDetail: 0.5,
    },
    /** Ground variety (src/sim/groundDetail.ts): look only, placed by natural rules. */
    ground: {
      /** Trees within this many tiles darken the grass (forest floor); this much tree weight = full shade. */
      forestRadius: 2.6,
      forestFull: 2.2,
      /** Grass is worn to dirt within this many tiles of a building, and of a path (at `pathWear` strength). */
      buildingWear: 1.4,
      pathWear: 1.1,
      pathWearAmount: 0.55,
      /** Chance per suitable tile. */
      decor: {
        scree: 0.5, // at the foot of a cliff
        reeds: 0.3, // land next to water
        lilyPads: 0.14, // water next to land
        logs: 0.05, // in forest
        leaves: 0.35, // next to an autumn tree
        mushrooms: 0.1, // next to a tree
        stumps: 0.06, // next to a tree
        clover: 0.035, // open grass
        stones: 0.02, // open grass or dirt
      },
    },
    /** Miniature art style: clay modelling, the tilt-shift pass and the figure bases. */
    miniature: {
      /** Rounded edges on boxes and cylinder rims (tiles), capped at `bevelMaxFrac` of the part's smallest side. */
      bevel: 0.07,
      bevelMaxFrac: 0.3,
      /** Parts thinner than this (tiles) stay sharp (frames, planks, signs). */
      bevelMinSize: 0.05,
      /** Tilt-shift: the middle `band` of the screen height is sharp; the blur grows over `falloff`
       *  (fractions of the screen height) up to `maxBlur` screen px (CSS px) at the top and bottom edges. */
      tiltBand: 0.5,
      tiltFalloff: 0.3,
      maxBlur: 3,
      /** Extra saturation where the picture is blurred (miniature faking boosts colour). */
      tiltSaturation: 0.08,
      /** Round figure bases under Pokémon (sprite px): disc half-width per PMD shadow size, thickness. */
      baseSizes: [7, 9, 13],
      baseThickness: 2,
    },
  },

  /** Unit readability (src/views/rings.ts, src/views/hpBars.ts): look only. */
  unitUi: {
    /** Team ring opacity when not selected (selected rings are bright green and opaque). */
    ringAlpha: 0.6,
    /** Ground shadow darkness at its centre (0..255). */
    shadowAlpha: 110,
    /** HP bar size in screen px (scaled a little with zoom between these), and its height. */
    barMinPx: 18,
    barMaxPx: 34,
    barHeightPx: 5,
    /** Bar colour thresholds, like the Pokémon battle HP bar: yellow below this, red below that. */
    barYellow: 0.5,
    barRed: 0.2,
    /** Units hidden behind a building: team-coloured outline over the building (like StarCraft II),
     *  with this faint fill inside the body (0..1), a dark edge around the line at xrayEdge,
     *  and the whole outline drawn at xrayAlpha. */
    xrayFill: 0.35,
    xrayEdge: 0.55,
    xrayAlpha: 0.9,
  },

  /**
   * TEST VALUES ONLY: there is no damage yet, so squads are always at full HP. Enemy squads cycle
   * through these HP fractions so every HP bar colour can be seen. Remove when combat exists.
   */
  testEnemyHp: [1, 0.45, 0.15],

  /** PMD frame durations are in 1/60 s game frames. */
  pmdFrameSeconds: 1 / 60,
};

