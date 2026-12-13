// Movement lab scenes (Dev Mode → LAB, owner 2026-12-13): one button each, on the Lab map (src/sim/scene.ts
// buildLab), so the owner can judge each movement step on the same ground every time. Positions are Lab-map tiles.
// A scene places its squads and gives its orders through normal commands, on a fresh match with a fixed seed, so
// it plays the same way every time it runs or restarts.

export type LabSceneId = 'walk' | 'gap' | 'army' | 'push' | 'v4' | 'v4v2' | 'v20' | 'ranged' | 'corner' | 'forest' | 'sizes' | 'charge' | 'late';

export interface LabSquad { sp: string; team: number; x: number; y: number }
export interface LabOrder {
  team: number;
  /** Indices into the scene's squads; all of that team's when left out. */
  who?: number[];
  t: 'move' | 'moveOnly' | 'attackMove' | 'hold';
  /** Where to (not used by Hold). */
  x: number;
  y: number;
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
];

export const labScene = (id: string) => LAB_SCENES.find((s) => s.id === id);
