// The hand-made 40×40 test scene, the same in every view style.
import { CONFIG } from '../config';
import { GameMap, Ground, Prop, RampPart } from './map';
import { mulberry32 } from './rng';

export const PLAYER = 0;
export const ENEMY = 1;

export interface SquadSpawn {
  species: string;
  team: number;
  x: number;
  y: number;
}

export interface SceneDef {
  map: GameMap;
  squads: SquadSpawn[];
  /** Where the camera starts (tile coords). */
  start: { x: number; y: number };
}

export function buildScene(): SceneDef {
  const n = CONFIG.map.size;
  const m = new GameMap(n);
  const rnd = mulberry32(1234);

  for (let k = 0; k < n * n; k++) m.variant[k] = Math.floor(rnd() * 256);

  // --- Plateau: cliffs on every side, one ramp on the south side ---
  const px0 = 24, px1 = 36, py0 = 4, py1 = 15;
  const notch = new Set(['24,4', '25,4', '36,4', '36,5', '24,15', '36,15', '36,14', '35,4']);
  for (let j = py0; j <= py1; j++)
    for (let i = px0; i <= px1; i++) if (!notch.has(`${i},${j}`)) m.level[m.idx(i, j)] = 1;
  const ramp = { x0: 29, x1: 30, y0: 16, y1: 17 };
  m.ramps.push(ramp);
  for (let i = ramp.x0; i <= ramp.x1; i++) {
    m.ramp[m.idx(i, 16)] = RampPart.High;
    m.ramp[m.idx(i, 17)] = RampPart.Low;
  }

  // --- Strip of water (a stream) running in from the west edge ---
  for (let i = 0; i <= 17; i++) {
    const wob = i > 12 ? 1 : 0;
    for (let j = 19 + wob; j <= 20 + wob; j++) m.ground[m.idx(i, j)] = Ground.Water;
  }
  m.ground[m.idx(18, 21)] = Ground.Water;

  // --- Dirt path from the base toward the ramp ---
  for (let i = 9; i <= 30; i++) m.ground[m.idx(i, 31)] = Ground.Path;
  for (let j = 18; j <= 31; j++) for (let i = 29; i <= 30; i++) m.ground[m.idx(i, j)] = Ground.Path;

  // --- Flower patches (decoration only) ---
  for (const [i, j] of [[15, 26], [16, 26], [15, 27], [33, 33], [34, 33], [34, 34], [2, 37], [3, 37], [21, 36], [27, 10], [28, 10]])
    m.ground[m.idx(i, j)] = Ground.Flowers;

  // --- Buildings ---
  m.addBuilding('main', 2, 29, 5, 4, PLAYER);
  m.addBuilding('small', 10, 33, 2, 2, PLAYER);

  const free = (i: number, j: number) =>
    m.inside(i, j) &&
    m.ground[m.idx(i, j)] !== Ground.Water &&
    m.ground[m.idx(i, j)] !== Ground.Path &&
    m.prop[m.idx(i, j)] === Prop.None &&
    m.building[m.idx(i, j)] < 0 &&
    m.ramp[m.idx(i, j)] === RampPart.None;

  // --- Forest of single trees (north-west) ---
  for (let j = 1; j <= 15; j++)
    for (let i = 0; i <= 16; i++) {
      const edge = i > 13 || j > 13 ? 0.18 : 0.36;
      if (free(i, j) && rnd() < edge) m.prop[m.idx(i, j)] = Prop.Tree;
    }
  // keep a clearing in the forest for the enemy Bidoof squad
  for (let j = 8; j <= 11; j++) for (let i = 6; i <= 10; i++) m.prop[m.idx(i, j)] = Prop.None;
  // a few trees elsewhere, including on the plateau
  for (const [i, j] of [[33, 7], [34, 11], [26, 13], [22, 26], [38, 31], [1, 26], [0, 33], [17, 37], [37, 19], [38, 20]])
    if (free(i, j)) m.prop[m.idx(i, j)] = Prop.Tree;

  // --- Rock outcrops ---
  for (const [i, j] of [[19, 24], [20, 24], [20, 25], [37, 23], [38, 23], [37, 24], [21, 9], [22, 10], [33, 5], [13, 36], [26, 37], [27, 37]])
    if (free(i, j)) m.prop[m.idx(i, j)] = Prop.Rock;

  // --- Grove of Berry bushes near the water ---
  for (const [i, j] of [[4, 23], [6, 22], [8, 23], [10, 22], [6, 24], [9, 25]])
    if (free(i, j)) m.prop[m.idx(i, j)] = Prop.Bush;

  const squads: SquadSpawn[] = [
    { species: 'eevee', team: PLAYER, x: 14.5, y: 28.5 },
    { species: 'zigzagoon', team: PLAYER, x: 17.5, y: 32.5 },
    { species: 'snorlax', team: PLAYER, x: 11.5, y: 29.5 },
    // enemy dummies: two on the plateau (to test high-ground vision), one in the forest, one in the east
    { species: 'kangaskhan', team: ENEMY, x: 31.5, y: 9.5 },
    { species: 'rattata', team: ENEMY, x: 27.5, y: 7.5 },
    { species: 'bidoof', team: ENEMY, x: 8.5, y: 9.5 },
    { species: 'rattata', team: ENEMY, x: 34.5, y: 28.5 },
  ];

  return { map: m, squads, start: { x: 15, y: 27 } };
}
