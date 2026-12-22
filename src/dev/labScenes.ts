// Movement lab scenes (Dev Mode → LAB, owner 2026-12-13): one button each, on the Lab map (src/sim/scene.ts
// buildLab), so the owner can judge each movement step on the same ground every time. Positions are Lab-map tiles.
// A scene places its squads and gives its orders through normal commands, on a fresh match with a fixed seed, so
// it plays the same way every time it runs or restarts.

export type LabSceneId = 'walk' | 'gap' | 'army' | 'push' | 'v4' | 'v4v2' | 'v20' | 'ranged' | 'corner' | 'forest' | 'sizes' | 'charge' | 'late'
  | 'retreat' | 'shove' | 'ambush' | 'crowd' | 'v40' | 'choke' | 'cross' | 'surround' | 'order'
  | 'headon' | 'gaps' | 'past' | 'behind' | 'turn' | 'line' | 'lineA';

export interface LabSquad { sp: string; team: number; x: number; y: number }
export interface LabOrder {
  team: number;
  /** Indices into the scene's squads; all of that team's when left out. */
  who?: number[];
  t: 'move' | 'moveOnly' | 'attackMove' | 'hold' | 'attack' | 'attackList';
  /** For 'attack': the index of the scene squad to attack. */
  target?: number;
  /** For 'attackList' (a box attack): the indices of the scene squads boxed; every squad of the other teams when left
   *  out. */
  targets?: number[];
  /** Where to (not used by Hold). */
  x: number;
  y: number;
  /** The tick it is given on (default 1, right after the squads are placed). */
  at?: number;
}
export interface LabScene {
  id: LabSceneId;
  squads: LabSquad[];
  /** Fights that should last: every squad gets a very large HP pool. */
  tough?: boolean;
  orders: LabOrder[];
  /** Camera: centre (tiles) and zoom. */
  cam: { x: number; y: number; zoom: number };
}

const KINDS = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'porygon'];
const MELEE = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan'];
/** Pokémon small enough for the wall's one-tile gap. */
const SMALL = ['eevee', 'zigzagoon', 'rattata'];

export const LAB_SCENES: LabScene[] = [
  // one squad walking 14 tiles across open ground
  { id: 'walk', squads: [{ sp: 'zigzagoon', team: 0, x: 8, y: 10 }], orders: [{ team: 0, t: 'move', x: 22, y: 10 }], cam: { x: 15, y: 10, zoom: 2.2 } },
  // one squad through the one-tile gap in the rock wall (x 40, gap at y 12)
  { id: 'gap', squads: [{ sp: 'eevee', team: 0, x: 33, y: 8 }], orders: [{ team: 0, t: 'move', x: 47, y: 16 }], cam: { x: 40, y: 12, zoom: 2 } },
  // 40 squads moved together
  {
    id: 'army',
    // 2.4 tiles apart: room for squads with sprite-sized bodies (StarCraft II model), which never start overlapping
    squads: Array.from({ length: 40 }, (_, k) => ({ sp: KINDS[k % 5], team: 0, x: 4 + (k % 8) * 2.4, y: 26 + Math.floor(k / 8) * 2.4 })),
    orders: [{ team: 0, t: 'move', x: 28, y: 46 }],
    cam: { x: 25, y: 43.5, zoom: 0.85 },
  },
  // a squad walking through a line of five idle allied squads
  {
    id: 'push',
    squads: [...[0, 1, 2, 3, 4].map((k) => ({ sp: 'snorlax', team: 0, x: 22, y: 40 + k * 2 })), { sp: 'eevee', team: 0, x: 14, y: 44 }],
    orders: [{ team: 0, who: [5], t: 'move', x: 30, y: 44 }],
    cam: { x: 22, y: 44, zoom: 1.8 },
  },
  // melee 4 v 4: they find each other on their own
  { id: 'v4', squads: [{ sp: 'eevee', team: 0, x: 16, y: 50 }, { sp: 'rattata', team: 1, x: 16, y: 55 }], tough: true, orders: [], cam: { x: 16, y: 52.5, zoom: 2.6 } },
  // melee 4 v Kangaskhan's 2
  { id: 'v4v2', squads: [{ sp: 'eevee', team: 0, x: 16, y: 50 }, { sp: 'kangaskhan', team: 1, x: 16, y: 55 }], tough: true, orders: [], cam: { x: 16, y: 52.5, zoom: 2.6 } },
  // 20 melee squads a side, attack-moving into each other
  {
    id: 'v20',
    squads: [
      ...Array.from({ length: 20 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 6 + (k % 10) * 3, y: 22 + Math.floor(k / 10) * 3 })),
      ...Array.from({ length: 20 }, (_, k) => ({ sp: MELEE[(k + 1) % 4], team: 1, x: 6 + (k % 10) * 3, y: 38 + Math.floor(k / 10) * 3 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 19.5, y: 42 }, { team: 1, t: 'attackMove', x: 19.5, y: 22 }],
    cam: { x: 19.5, y: 31, zoom: 1.3 },
  },
  // Porygon (ranged) against melee
  {
    id: 'ranged',
    squads: [{ sp: 'porygon', team: 0, x: 14, y: 50 }, { sp: 'porygon', team: 0, x: 18, y: 50 }, { sp: 'zigzagoon', team: 1, x: 14, y: 56 }, { sp: 'zigzagoon', team: 1, x: 18, y: 56 }],
    tough: true,
    orders: [],
    cam: { x: 16, y: 53, zoom: 2.2 },
  },
  // round the plateau's cut corner and up its ramp
  { id: 'corner', squads: [{ sp: 'zigzagoon', team: 0, x: 40, y: 58 }], orders: [{ team: 0, t: 'move', x: 52, y: 47 }], cam: { x: 46, y: 52, zoom: 2 } },
  // through the forest patch
  { id: 'forest', squads: [{ sp: 'eevee', team: 0, x: 40, y: 30 }], orders: [{ team: 0, t: 'move', x: 56, y: 30 }], cam: { x: 48, y: 30, zoom: 2 } },
  // one standing squad of every Pokémon with a sprite, to compare body sizes (collision step, owner 2026-12-13)
  {
    id: 'sizes',
    squads: ['eevee', 'zigzagoon', 'rattata', 'munchlax', 'porygon', 'bidoof', 'snorlax', 'kangaskhan'].map((sp, k) => ({ sp, team: 0, x: 6 + k * 3, y: 12 })),
    orders: [],
    cam: { x: 16.5, y: 12, zoom: 1.8 },
  },
  // the Game Development Stack Exchange picture (owner, 2026-12-13): two melee lines already fighting, and a squad
  // arriving behind its own line, which should go round the line to reach the enemy rather than shove into it
  {
    id: 'late',
    squads: [
      ...[10, 13, 16].map((x) => ({ sp: 'eevee', team: 0, x, y: 50 })),
      ...[10, 13, 16].map((x) => ({ sp: 'rattata', team: 1, x, y: 53 })),
      { sp: 'zigzagoon', team: 0, x: 13, y: 44 },
    ],
    tough: true,
    orders: [{ team: 0, who: [6], t: 'attackMove', x: 13, y: 58 }],
    cam: { x: 13, y: 51, zoom: 1.8 },
  },
  // a squad told to Move only walks into a held enemy line with no gaps to slip through (enemy pushing)
  {
    id: 'charge',
    squads: [{ sp: 'eevee', team: 0, x: 16, y: 58 }, ...[0, 1, 2, 3, 4, 5].map((k) => ({ sp: 'rattata', team: 1, x: 24, y: 54.9 + k * 1.25 }))],
    tough: true,
    orders: [{ team: 1, t: 'hold', x: 0, y: 0 }, { team: 0, t: 'moveOnly', x: 32, y: 58 }],
    cam: { x: 24, y: 58, zoom: 1.8 },
  },
  // two melee lines fighting; then one side is told to Move only back the way it came: it should get out of the
  // fight (owner, 2026-12-14)
  {
    id: 'retreat',
    squads: [
      ...Array.from({ length: 8 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 7 + k * 3.4, y: 22 })),
      ...Array.from({ length: 8 }, (_, k) => ({ sp: MELEE[(k + 1) % 4], team: 1, x: 7 + k * 3.4, y: 30 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 19, y: 34 }, { team: 1, t: 'attackMove', x: 19, y: 18 }, { team: 0, t: 'moveOnly', x: 19, y: 8, at: 140 }],
    cam: { x: 19, y: 20, zoom: 1.1 },
  },
  // a fight against a deeper enemy (two rows, no gaps to slip through); then one side is told to Move only straight
  // through the enemies fighting it: nobody may shove through them (owner, 2026-12-14)
  {
    id: 'shove',
    squads: [
      ...Array.from({ length: 8 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 7 + k * 3.4, y: 22 })),
      ...Array.from({ length: 16 }, (_, k) => ({ sp: MELEE[(k + 1) % 4], team: 1, x: 7 + (k % 8) * 3.4, y: 30 + Math.floor(k / 8) * 2.6 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 19, y: 34 }, { team: 1, t: 'attackMove', x: 19, y: 18 }, { team: 0, t: 'moveOnly', x: 19, y: 44, at: 140 }],
    cam: { x: 19, y: 28, zoom: 1.1 },
  },
  // idle squads with no orders are attacked: by a melee squad (left) and by a ranged one (right); they should fight back
  {
    id: 'ambush',
    squads: [{ sp: 'eevee', team: 0, x: 10, y: 56 }, { sp: 'zigzagoon', team: 0, x: 24, y: 56 }, { sp: 'rattata', team: 1, x: 10, y: 45 }, { sp: 'porygon', team: 1, x: 24, y: 45 }],
    tough: true,
    orders: [{ team: 1, who: [2], t: 'attackMove', x: 10, y: 56 }, { team: 1, who: [3], t: 'attackMove', x: 24, y: 56 }],
    cam: { x: 17, y: 51, zoom: 1.6 },
  },
  // the Army, settled, moved again: the ones inside should start as soon as the ones outside (owner, 2026-12-14)
  {
    id: 'crowd',
    squads: Array.from({ length: 40 }, (_, k) => ({ sp: KINDS[k % 5], team: 0, x: 4 + (k % 8) * 2.4, y: 26 + Math.floor(k / 8) * 2.4 })),
    orders: [{ team: 0, t: 'move', x: 28, y: 46 }, { team: 0, t: 'move', x: 12, y: 54, at: 240 }],
    cam: { x: 20, y: 48, zoom: 0.85 },
  },
  // 40 melee squads a side (the owner's zergling picture, 2026-12-14): targets should spread and wrap round
  {
    id: 'v40',
    squads: [
      ...Array.from({ length: 40 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 4 + (k % 10) * 3.3, y: 16 + Math.floor(k / 10) * 2.6 })),
      ...Array.from({ length: 40 }, (_, k) => ({ sp: MELEE[(k + 1) % 4], team: 1, x: 4 + (k % 10) * 3.3, y: 38 + Math.floor(k / 10) * 2.6 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 19, y: 46 }, { team: 1, t: 'attackMove', x: 19, y: 16 }],
    cam: { x: 19, y: 31, zoom: 0.9 },
  },
  // LAB2 (owner, 2026-12-16): an army squeezing through the wall's one-tile gap: does it flow through, or jam?
  {
    id: 'choke',
    squads: Array.from({ length: 16 }, (_, k) => ({ sp: SMALL[k % 3], team: 0, x: 27 + (k % 4) * 2.6, y: 7 + Math.floor(k / 4) * 2.6 })),
    orders: [{ team: 0, t: 'move', x: 49, y: 12 }],
    cam: { x: 40, y: 12, zoom: 1.2 },
  },
  // two groups crossing at right angles: do they pass through each other, or block?
  {
    id: 'cross',
    squads: [
      ...Array.from({ length: 12 }, (_, k) => ({ sp: SMALL[k % 3], team: 0, x: 4 + (k % 4) * 2.4, y: 34 + Math.floor(k / 4) * 2.4 })),
      ...Array.from({ length: 12 }, (_, k) => ({ sp: SMALL[(k + 1) % 3], team: 0, x: 18 + (k % 4) * 2.4, y: 22 + Math.floor(k / 4) * 2.4 })),
    ],
    orders: [{ team: 0, who: Array.from({ length: 12 }, (_, k) => k), t: 'move', x: 34, y: 36.4 }, { team: 0, who: Array.from({ length: 12 }, (_, k) => 12 + k), t: 'move', x: 21.6, y: 52 }],
    cam: { x: 20, y: 37, zoom: 1 },
  },
  // a swarm of small melee against a few big ones (the owner's zergling picture): it should wrap round them
  {
    id: 'surround',
    squads: [
      ...Array.from({ length: 16 }, (_, k) => ({ sp: SMALL[k % 3], team: 0, x: 8 + (k % 8) * 3, y: 20 + Math.floor(k / 8) * 3 })),
      ...[14, 19, 24].map((x) => ({ sp: 'kangaskhan', team: 1, x, y: 38 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 19, y: 44 }],
    cam: { x: 19, y: 32, zoom: 1.1 },
  },
  // Pathfinding version 2 (owner, 2026-12-16): a direct attack order on an enemy far away, behind the rock wall: the
  // squads should find their way round through the gap, however far, and go for that squad only
  {
    id: 'order',
    squads: [
      ...[24, 27, 30].map((x) => ({ sp: SMALL[x % 3], team: 0, x, y: 22 })),
      { sp: 'rattata', team: 1, x: 47, y: 6 },
      { sp: 'zigzagoon', team: 1, x: 44, y: 24 },
    ],
    tough: true,
    orders: [{ team: 0, t: 'attack', target: 3, x: 0, y: 0 }],
    cam: { x: 37, y: 14, zoom: 1.2 },
  },
  // Pathfinding version 3 (owner, 2026-12-22: "a pathfinding system that doesn't interrupt each other"):
  // two groups meeting head-on in a corridor three tiles wide: do they take lanes, or shove and jam?
  {
    id: 'headon',
    squads: [
      ...[57.5, 60, 62.5].map((x, k) => ({ sp: SMALL[k], team: 0, x, y: 2.5 })),
      ...[57.5, 60, 62.5].map((x, k) => ({ sp: SMALL[(k + 1) % 3], team: 0, x, y: 22.5 })),
    ],
    orders: [{ team: 0, who: [0, 1, 2], t: 'move', x: 60, y: 23 }, { team: 0, who: [3, 4, 5], t: 'move', x: 60, y: 2 }],
    cam: { x: 60, y: 12.5, zoom: 1.6 },
  },
  // a crowd through a wall with five one-tile gaps (ZeroSpace's pylon choke, where a third of SC2's marines gave up):
  // does it spread over the gaps, or queue at the middle one?
  {
    id: 'gaps',
    squads: Array.from({ length: 12 }, (_, k) => ({ sp: SMALL[k % 3], team: 0, x: 53.5 + (k % 4) * 2.6, y: 26 + Math.floor(k / 4) * 2.6 })),
    orders: [{ team: 0, t: 'move', x: 60.5, y: 42 }],
    cam: { x: 58.5, y: 36, zoom: 1.2 },
  },
  // small Pokémon walking past big idle allies (ZeroSpace's hydras round an ultralisk): do the big ones stay put?
  {
    id: 'past',
    squads: [
      ...[[15, 11], [18, 13], [21, 11], [18, 9.6]].map(([x, y], k) => ({ sp: k % 2 ? 'kangaskhan' : 'snorlax', team: 0, x, y })),
      ...Array.from({ length: 6 }, (_, k) => ({ sp: SMALL[k % 3], team: 0, x: 5 + (k % 2) * 2.6, y: 9.8 + Math.floor(k / 2) * 2 })),
    ],
    orders: [{ team: 0, who: [4, 5, 6, 7, 8, 9], t: 'move', x: 31, y: 11.5 }],
    cam: { x: 18, y: 12, zoom: 1.5 },
  },
  // ranged Porygon already shooting a held enemy line, and melee squads arriving behind them (SC2: the melee go round
  // the ranged; AoE4: they push the front ones forward, into the enemy)
  {
    id: 'behind',
    squads: [
      ...[12, 16, 20].map((x) => ({ sp: 'porygon', team: 0, x, y: 50 })),
      ...[11, 14, 17, 20, 23].map((x) => ({ sp: 'rattata', team: 1, x, y: 56 })),
      ...[13, 16, 19].map((x, k) => ({ sp: SMALL[k], team: 0, x, y: 42 })),
    ],
    tough: true,
    orders: [{ team: 1, t: 'hold', x: 0, y: 0 }, { team: 0, who: [0, 1, 2], t: 'attackMove', x: 16, y: 58 }, { team: 0, who: [8, 9, 10], t: 'attackMove', x: 16, y: 58, at: 80 }],
    cam: { x: 16, y: 50, zoom: 1.6 },
  },
  // a big group round the end of the rock wall to the far side (jdxdev: a flow-field crowd round a corner becomes "a
  // line of ants"): does it turn as one?
  {
    id: 'turn',
    squads: Array.from({ length: 12 }, (_, k) => ({ sp: KINDS[k % 5], team: 0, x: 29 + (k % 4) * 2.6, y: 22 + Math.floor(k / 4) * 2.6 })),
    orders: [{ team: 0, t: 'move', x: 47, y: 15 }],
    cam: { x: 40, y: 20, zoom: 1.1 },
  },
  // owner, 2026-12-22: two long straight rows told to fight should feel like a zergling rush, everyone running at the
  // enemy across from it and fighting whatever it meets, not drifting left and right or walking past an enemy beside it.
  // Box attack (a box dragged over every enemy squad), the order the owner uses most
  {
    id: 'line',
    squads: [
      ...Array.from({ length: 16 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 4 + k * 2.3, y: 27 })),
      ...Array.from({ length: 16 }, (_, k) => ({ sp: MELEE[(k + 2) % 4], team: 1, x: 4 + k * 2.3, y: 41 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackList', x: 0, y: 0 }, { team: 1, t: 'attackList', x: 0, y: 0 }],
    cam: { x: 21.25, y: 34, zoom: 0.9 },
  },
  // the same rows with attack-move across to the other row, to compare
  {
    id: 'lineA',
    squads: [
      ...Array.from({ length: 16 }, (_, k) => ({ sp: MELEE[k % 4], team: 0, x: 4 + k * 2.3, y: 27 })),
      ...Array.from({ length: 16 }, (_, k) => ({ sp: MELEE[(k + 2) % 4], team: 1, x: 4 + k * 2.3, y: 41 })),
    ],
    tough: true,
    orders: [{ team: 0, t: 'attackMove', x: 21.25, y: 41 }, { team: 1, t: 'attackMove', x: 21.25, y: 27 }],
    cam: { x: 21.25, y: 34, zoom: 0.9 },
  },
];

export const labScene = (id: string) => LAB_SCENES.find((s) => s.id === id);
