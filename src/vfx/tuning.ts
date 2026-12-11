// Every visual number of the combat effects, in one place (CLAUDE.md: numbers are easy to tune after playtests).
// Sizes are world px at zoom 1 (1 px = 1 pixel of the PMD sprites; a tile is about 32 px wide), times are seconds.
// Values the owner chose are marked; the rest are proposals waiting for the owner's look in Dev Mode.
// Research behind the shapes and timing (owner asked for research first, 2026-12-08):
// - three stages: a short anticipation, a front-loaded impact (peak in the first quarter), a short fade;
// - bright, sharp primary shapes over dimmer, softer secondary ones; size follows importance (crits, Body Slam);
// - projectiles in three parts: muzzle (charge flash), head + trail, impact;
// - the original move animations as recreated in Pokémon Showdown's client (Bite's closing fangs, Comet Punch's
//   fists and puffs, Body Slam's sideways dust and squash, Tri Attack's three elements, Psybeam's alternating orbs).

export const TUNE = {
  /** The point on a Pokémon where hits land: this share of its sprite frame's height above its feet. */
  bodyLift: 0.22,
  bodyLiftMin: 6,
  bodyLiftMax: 16,

  // ---------- hurt flash and hit nudge ----------
  /** Hurt flash (owner, 2026-12-08: stronger, not longer, 75% white for 0.15 s). */
  flashSec: 0.15,
  flashAlpha: 0.75,
  /** Game Boy style: the flash blinks on and off (the Gen 1 blink) at this rate. */
  blinkHz: 30,
  /** Hit nudge (owner, 2026-12-08: small): pushed away from the attacker, then back. */
  nudgePx: 1,
  nudgeOutSec: 0.05,
  nudgeBackSec: 0.15,
  /** Headbutt pushes harder; Body Slam squashes the target (Showdown: half height for 200 ms). */
  headbuttNudge: 1.5,
  squashY: 0.6,
  squashSec: 0.18,

  // ---------- shared impact ----------
  impact: {
    sec: 0.24,
    /** The 1–2 frame high-contrast flash at the start. */
    flashSec: 0.035,
    size: 9,
    spikes: 8,
    innerRatio: 0.42,
    ringFrom: 0.4, ringTo: 1.25,
    debris: 5, debrisSpeed: 70, debrisGravity: 160, debrisPx: 1,
  },
  /** Crits (owner: bigger and different): a second, larger ring, an accent star and more debris. */
  crit: { scale: 1.3, ringTo: 1.6, debris: 10, starSize: 10 },

  // ---------- melee moves (owner's list, 2026-12-08) ----------
  /** The swipe arc at the attacker (owner chose to have it). */
  swipe: { sec: 0.16, radius: 8, width: 3, sweepDeg: 110 },
  tackle: { sec: 0.26, size: 1 },
  headbutt: { sec: 0.3, size: 1.15, stretch: 1.7 },
  /** Bite: the fangs slide in and snap shut (Showdown: ±50 → ±10 px over 370–500 ms, scaled to our pace). */
  bite: { sec: 0.32, from: 14, to: 6, closeSec: 0.09, width: 16, teeth: 2, toothH: 6 },
  /** Comet Punch: quick punch impacts, each a fist that grows and fades with a puff (Showdown: fist 1→2, puff 0→3). */
  cometPunch: { sec: 0.42, hits: 3, gapSec: 0.08, fistPx: 5, fistGrow: 1.5, puffPx: 4, puffGrow: 1.6, puffAlpha: 0.3, spread: 4 },
  /** Body Slam: a heavy impact, a ring on the ground, dust spreading sideways (Showdown: ±70 px over 800 ms). */
  bodySlam: { sec: 0.48, size: 1.2, groundRing: 18, dustPx: 6, dustSpread: 16 },

  // ---------- Porygon ----------
  /** Charge flash at Porygon when it fires (the muzzle; owner chose to have it). */
  charge: { sec: 0.12, size: 6 },
  /** Height above the ground that projectiles and beams fly at, in levels. */
  lift: 0.45,
  /** Where a shot leaves a shooter with no measured face tip (anim.json muzzle): px forward along the way its
   *  sprite faces, and px above its body centre. */
  muzzle: { forward: 6, up: 0 },
  digitalBolt: { trail: 6, step: 2, head: 2 },
  /** Porygon's beam (owner, 2026-12-11, second try): a white glowing beam with square effects in the colours of the
   *  move Texture (Conversion, 텍스처). Squares flicker `flickerHz` times a second; `on` is the share shown per flicker.
   *  `sec`: how long the beam shows; `tailSec`: extra time for squares that outlive it (Dissolve, Shatter).
   *  Glow: `glowW` px wide at `glowAlpha` round a `coreW` px white core. Versions (Dev Mode → Porygon beam):
   *  shed: `count` squares per 10 px peel off the sides, drifting `drift` px; sparks: `count` squares burst from the
   *  face and run along the beam at `speed` beam lengths a second, scattering `scatter` px; dissolve: the beam turns
   *  into `cell` px squares from tail to tip; shatter: it breaks into squares that fly `fly` px out and drop `drop` px. */
  whiteBeam: {
    colors: [0xffffff, 0xf870c0, 0x70e0f8, 0xb8a8f8],
    flickerHz: 24, on: 0.75, alpha: 0.85,
    sec: 0.26, tailSec: 0.26, shootSec: 0.04,
    coreW: 2, glowW: 7, glow: 0xe0d8ff, glowAlpha: 0.45,
    shed: { count: 1.6, sizes: [2, 3, 4], drift: 10 },
    sparks: { count: 10, sizes: [2, 3, 4], speed: 2.2, scatter: 6 },
    dissolve: { cell: 3 },
    shatter: { cell: 3, fly: 9, drop: 6 },
    startTiles: 5, startSec: 0.14, startSpread: 4,
  },
  /** Porygon's hit (owner, 2026-12-11: versions in Dev Mode → Porygon hit). grid: Texture's grid of `cell` px tiles,
   *  `grid` across, popping in, flickering and breaking `breakPx` apart after `breakAt` of its life; burst: `count`
   *  squares flying `fly` px out of a white flash; ring: `count` squares in a ring spreading to `radius` px on the
   *  ground; glitch: `rows` bars of squares `cell` px flickering across the target, `width` px wide, then a flash. */
  texHit: {
    sec: 0.38, flashSec: 0.05,
    grid: { grid: 4, cell: 4, breakAt: 0.55, breakPx: 9 },
    burst: { count: 12, sizes: [2, 3, 4], fly: 16, flash: 7 },
    ring: { count: 14, size: 3, radius: 16, squash: 0.5 },
    glitch: { rows: 5, cell: 3, width: 22, endFlash: 0.8 },
  },

  // ---------- colours ----------
  /** Normal-type hits: white core, warm yellow mid, orange accent (one dominant hue, small accents). */
  hitCore: 0xfff8e8, hitMid: 0xf8d860, hitAccent: 0xf89038, hitDark: 0x302820,
  critAccent: 0xf8b020,
  fang: 0xf8f8f0, fist: 0xf8f0e0,
  dust: 0xc8b898,
  cyan: 0x48f8f8, magenta: 0xf048f0,
  fire: 0xf86830, ice: 0x88d8f8, electric: 0xf8e040,
  psyPink: 0xf878c8, psyPurple: 0xa060f0,
  outline: 0x281c24,

  // ---------- area blast (sandbox) ----------
  blast: { sec: 0.5, dust: 10 },

  // ---------- damage numbers (owner: red, crits 1.5× and yellow with "!"; size is a Dev Mode choice) ----------
  dmgRed: 0xf84040,
  dmgYellow: 0xf8d830,
  dmgOutline: 0x201010,
  dmgSize: { small: 10, medium: 12 } as Record<string, number>,
  dmgCritScale: 1.5,
  /** Pop up with a bounce (owner, 2026-12-09): from a tiny size to an overshoot, then settles. */
  dmgBounce: { from: 0.2, over: 1.4, upSec: 0.08, settleSec: 0.1 },
  dmgLifeSec: 0.8,
  dmgFadeSec: 0.3,
  dmgRisePx: 10,
  /** Merged numbers add up a squad's hits over this long (owner: 0.5 s). */
  dmgMergeSec: 0.5,

  // ---------- Poké Balls (owner: a small 3D-looking ball beside the Pokémon, a drain in and out) ----------
  /** Ball diameter in px (owner, 2026-12-09: 5 px). */
  ballPx: 5,
  /** Where the ball sits: this far to the side of the Pokémon's feet. */
  ballSide: 8,
  /** Recall and send-out both take about 0.6 s (owner, 2026-12-07). */
  ballSec: 0.6,
  /** How far the lid opens. */
  lidDeg: 60,
  /** The recall / send-out sequence, as fractions of ballSec (owner, 2026-12-09: ball motion, a pop-open burst,
   *  a beam from the ball, the Pokémon dissolving into light). Sizes in px. */
  ballSeq: {
    landAt: 0.09, dropPx: 8, bounceFor: 0.04, bouncePx: 1.5,
    openAt: 0.13, openFor: 0.07, burstFor: 0.18, burstFlash: 4, burstRing: 9, sparkles: 8,
    beamFrom: 0.16, beamToRecall: 0.5, beamToSend: 0.4, beamWidth: 1.5,
    /** Recall: red energy by energyFrom, then it shrinks along the arc into the ball (pullFrom → pullTo); the orb
     *  shows from orbFromRecall. Send-out: the orb flies out (orbFrom → orbTo), grows into the Pokémon by formTo,
     *  and the colours are back by fadeTo. */
    energyFrom: 0.28, pullFrom: 0.3, pullTo: 0.68, orbFromRecall: 0.52,
    orbFrom: 0.2, orbTo: 0.36, formTo: 0.58, fadeTo: 0.78,
    orbPx: 2.5, arcLift: 10,
    closeRecall: 0.72, closeSend: 0.62, closeFor: 0.05, clickFor: 0.06,
    wobbleRecall: 0.8, wobbleSend: 0.7, wobbleFor: 0.1,
    awayAt: 0.9, glint: 4,
  },
  recallRed: 0xf83030,
  /** The send-out light is blue (owner, 2026-12-08); the recall stays red. */
  sendBlue: 0x58b8f8,
  /** The colour of the Pokémon's energy shape while it forms on a send-out. */
  sendEnergy: 0xc8e8ff,

  // ---------- limits (many units fight at once) ----------
  /** Most effects alive at once; past it, only the core of new hits is drawn. */
  maxFx: 120,
  /** Below this zoom, debris and swipe arcs are skipped. */
  lodZoom: 0.75,
};
