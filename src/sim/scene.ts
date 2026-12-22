// The hand-made 64×64 test map, the flat gallery scene for reviewing building and prop designs, and the Movement lab
// map (Dev Mode, owner 2026-12-13).
import { CONFIG } from '../config';
import { DATA } from '../data';
import { Decor, GameMap, Ground, Prop, TreeKind, type Building, type BuildingKind } from './map';
import { embedInBoundary } from './boundary';
import { placeDecor } from './groundDetail';
import { mulberry32 } from './rng';
import { sin, sq } from './fmath';

export const PLAYER = 0;
export const ENEMY = 1;

export interface SquadSpawn {
  species: string;
  team: number;
  x: number;
  y: number;
}

/** Which scene: the hand-made test map, the building gallery, the Movement lab (Dev Mode), or a generated test map
 *  (gen96 … gen256). */
export type SceneId = 'map' | 'gallery' | 'lab' | `gen${number}`;

export interface SceneDef {
  name: SceneId;
  map: GameMap;
  squads: SquadSpawn[];
  /** Where the camera starts (tile coords). */
  start: { x: number; y: number };
  /** Where the stress test puts each side's squads (play-area tile coords). */
  stress?: { player: { x: number; y: number }; enemy: { x: number; y: number } };
}

/** Footprint (tiles) of every building kind (src/data/buildings.json). */
export const FOOTPRINT = DATA.buildings.footprint as Record<BuildingKind, [number, number]>;

type Rect = [number, number, number, number]; // x0, y0, x1, y1 inclusive

function fill(m: GameMap, [x0, y0, x1, y1]: Rect, f: (k: number, i: number, j: number) => void) {
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (m.inside(i, j)) f(m.idx(i, j), i, j);
}

function setLevel(m: GameMap, rects: Rect[], level: number, holes: [number, number][] = []) {
  for (const r of rects) fill(m, r, (k) => { m.level[k] = level; });
  for (const [i, j] of holes) m.level[m.idx(i, j)] = level - 1;
}

export function buildScene(): SceneDef {
  const n = CONFIG.map.size;
  const m = new GameMap(n);
  const rnd = mulberry32(2024);
  for (let k = 0; k < n * n; k++) m.variant[k] = Math.floor(rnd() * 256);

  // ---------------- heights ----------------
  // North-west hill: level 1 with a level 2 top (ruins up there).
  setLevel(m, [[4, 5, 21, 20], [7, 3, 18, 4], [3, 8, 3, 16], [22, 7, 22, 9]], 1,
    [[4, 5], [21, 5], [4, 20], [21, 20], [3, 8], [3, 16], [5, 20], [20, 20]]);
  setLevel(m, [[8, 6, 16, 13], [10, 5, 14, 5]], 2, [[8, 6], [16, 6], [8, 13], [16, 13]]);
  // Middle plateau east of the river (the captured point with the Mega Stone Mine).
  setLevel(m, [[42, 20, 55, 36], [44, 18, 53, 19], [56, 24, 56, 32]], 1,
    [[42, 20], [55, 20], [42, 36], [55, 36], [44, 18], [53, 18], [56, 24], [56, 32]]);

  // Ramps (stairs = stone steps).
  m.addRamp({ x0: 11, x1: 12, y0: 14, y1: 15, dir: 'S', high: 2, low: 1, stairs: true }); // hill top → hill
  m.addRamp({ x0: 11, x1: 12, y0: 21, y1: 22, dir: 'S', high: 1, low: 0, stairs: true }); // hill → base
  m.addRamp({ x0: 22, x1: 23, y0: 11, y1: 12, dir: 'E', high: 1, low: 0, stairs: false }); // hill east side
  m.addRamp({ x0: 40, x1: 41, y0: 27, y1: 28, dir: 'W', high: 1, low: 0, stairs: false }); // plateau west
  m.addRamp({ x0: 48, x1: 49, y0: 37, y1: 38, dir: 'S', high: 1, low: 0, stairs: true }); // plateau south

  // ---------------- river ----------------
  const cx = (y: number) => 33 + 2.6 * sin(y / 8.5) + 0.8 * sin(y / 3.1);
  for (let j = 0; j < n; j++)
    for (let i = 26; i < 42; i++) {
      const k = m.idx(i, j);
      if (m.level[k] !== 0 || m.ramp[k] >= 0) continue;
      const d = Math.abs(i + 0.5 - cx(j + 0.5));
      const ford = j >= 54 && j <= 57;
      if (d < 1.7) m.ground[k] = ford ? Ground.Shallow : Ground.Water;
      else if (d < 2.7) m.ground[k] = Ground.Shallow;
      else if (d < 3.6 + (m.variant[k] % 3) * 0.3) m.ground[k] = Ground.Sand;
    }
  // Bridge across the river (2 tiles wide).
  for (let j = 28; j <= 29; j++)
    for (let i = 26; i < 42; i++) {
      const k = m.idx(i, j);
      if (m.ground[k] === Ground.Water || m.ground[k] === Ground.Shallow) m.ground[k] = Ground.Bridge;
    }

  // ---------------- paths ----------------
  const paint = (rects: Rect[], g: Ground, onlyLand = true) =>
    rects.forEach((r) => fill(m, r, (k, i, j) => { if (!onlyLand || (!m.isWater(i, j) && m.ground[k] !== Ground.Bridge)) m.ground[k] = g; }));
  // Paved road: base → bridge → plateau.
  paint([[14, 44, 27, 45], [26, 28, 27, 43], [26, 28, 29, 29], [36, 28, 39, 29]], Ground.Paved);
  // Dirt paths: base → hill stairs, base → south ford, east side.
  paint([[11, 23, 12, 43], [18, 50, 19, 60], [20, 59, 27, 60], [26, 55, 28, 58], [40, 40, 41, 58], [42, 39, 49, 40]], Ground.Dirt);
  // Sand beach patch at the ford's east bank.
  paint([[39, 52, 41, 54]], Ground.Sand);

  // ---------------- ruins on the hilltop ----------------
  fill(m, [9, 7, 15, 12], (k) => { if (m.level[k] === 2 && m.ramp[k] < 0 && rnd() < 0.82) m.ground[k] = Ground.Paved; });
  const place = (i: number, j: number, p: Prop, sub = 0) => {
    const k = m.idx(i, j);
    if (m.ramp[k] >= 0 || m.isWater(i, j) || m.ground[k] === Ground.Bridge) return;
    m.prop[k] = p; m.sub[k] = sub;
  };
  for (const [i, j] of [[9, 7], [15, 7], [9, 12], [15, 12], [12, 6]]) place(i, j, Prop.Pillar, rnd() < 0.5 ? 0 : 1);
  place(12, 9, Prop.Statue);
  for (const [i, j] of [[10, 6], [14, 6], [16, 9], [16, 10]]) place(i, j, Prop.RuinWall, Math.floor(rnd() * 3));
  for (const [i, j] of [[10, 11], [14, 8], [13, 12]]) m.decor[m.idx(i, j)] = Decor.Rubble;
  // A few old pillars by the ford.
  paint([[37, 57, 40, 60]], Ground.Paved);
  for (const [i, j] of [[37, 57], [40, 57], [40, 60]]) place(i, j, Prop.Pillar, 1);
  place(38, 60, Prop.RuinWall, 1);

  // ---------------- buildings (player base on low ground) ----------------
  const B = (kind: BuildingKind, x: number, y: number, variant = 0, level = 0) => {
    const [w, h] = FOOTPRINT[kind];
    return m.addBuilding({ kind, x, y, w, h, team: PLAYER, level, tier: 1, construction: false, variant });
  };
  B('command', 6, 44);
  B('center', 15, 38);
  B('storehouse', 13, 50);
  B('training', 2, 51);
  B('lab', 8, 56);
  B('altar', 20, 46, 0);
  B('altar', 14, 28, 1); // north of the Pokémon Center, its stair facing the base
  B('watchtower', 24, 35);
  B('safehouse', 2, 39);
  B('campfire', 14, 47);
  B('converter', 14, 56);
  B('mine', 47, 26, 0, 1);

  // ---------------- tall grass and flowers ----------------
  const blob = (x: number, y: number, rx: number, ry: number, g: Ground) =>
    fill(m, [Math.floor(x - rx - 1), Math.floor(y - ry - 1), Math.ceil(x + rx + 1), Math.ceil(y + ry + 1)], (k, i, j) => {
      const d = sq((i + 0.5 - x) / rx) + sq((j + 0.5 - y) / ry);
      if (d < 1 - (m.variant[k] % 5) * 0.06 && m.ground[k] === Ground.Grass && m.building[k] < 0 && m.ramp[k] < 0) m.ground[k] = g;
    });
  blob(22, 26, 3.6, 3, Ground.TallGrass);
  blob(19, 31, 2.2, 1.8, Ground.TallGrass);
  blob(48, 51, 4, 3, Ground.TallGrass);
  blob(57, 43, 2.5, 3.5, Ground.TallGrass);
  blob(50, 24, 2.5, 2, Ground.TallGrass);
  blob(5, 35, 2.5, 1.6, Ground.Flowers);
  blob(18, 17, 2.2, 2, Ground.Flowers);
  blob(28, 52, 2.5, 2, Ground.Flowers);
  blob(53, 57, 2.6, 2.2, Ground.Flowers);
  blob(45, 33, 2, 1.6, Ground.Flowers);

  // ---------------- forests ----------------
  const freeForTree = (i: number, j: number) => {
    if (!m.inside(i, j)) return false;
    const k = m.idx(i, j);
    return m.ground[k] === Ground.Grass && m.prop[k] === Prop.None && m.building[k] < 0 && m.ramp[k] < 0;
  };
  const forest = (r: Rect, density: number, kinds: TreeKind[]) =>
    fill(m, r, (k, i, j) => {
      if (freeForTree(i, j) && rnd() < density) { m.prop[k] = Prop.Tree; m.sub[k] = kinds[Math.floor(rnd() * kinds.length)]; }
    });
  forest([23, 0, 29, 9], 0.45, [TreeKind.Round, TreeKind.Autumn, TreeKind.Autumn]); // autumn grove north of the bridge
  forest([0, 0, 22, 2], 0.5, [TreeKind.Pine, TreeKind.Round]);
  forest([0, 21, 3, 33], 0.4, [TreeKind.Pine]);
  forest([40, 0, 63, 16], 0.42, [TreeKind.Pine, TreeKind.Pine, TreeKind.Round]);
  forest([57, 17, 63, 40], 0.38, [TreeKind.Pine, TreeKind.Round]);
  forest([56, 47, 63, 63], 0.3, [TreeKind.Round, TreeKind.Autumn]);
  forest([0, 61, 12, 63], 0.35, [TreeKind.Round]);
  forest([4, 5, 7, 19], 0.3, [TreeKind.Pine, TreeKind.Round]); // on the hill
  forest([17, 4, 21, 13], 0.3, [TreeKind.Pine, TreeKind.Autumn]);
  forest([43, 30, 55, 35], 0.12, [TreeKind.Round]);
  for (const [i, j, t] of [[20, 47, 0], [25, 41, 2], [12, 36, 0], [7, 33, 0], [27, 54, 2], [44, 44, 0], [52, 45, 1], [38, 45, 0]] as const)
    if (freeForTree(i, j)) { const k = m.idx(i, j); m.prop[k] = Prop.Tree; m.sub[k] = t; }

  // ---------------- resources: Berry groves and rock outcrops ----------------
  const bushes = (pts: [number, number][], color: number) =>
    pts.forEach(([i, j]) => { if (freeForTree(i, j) || m.ground[m.idx(i, j)] === Ground.Flowers) place(i, j, Prop.Bush, color); });
  bushes([[3, 45], [4, 47], [2, 46], [4, 43], [2, 44]], 0); // grove 1 (Oran) by the Command Center
  bushes([[19, 42], [21, 41], [20, 44], [22, 43]], 1); // grove 2 (Pecha)
  bushes([[50, 58], [52, 59], [51, 61], [49, 60]], 2);
  bushes([[45, 22], [46, 23]], 3);
  place(21, 44, Prop.Bush, 4); // a picked-empty bush
  const rocks = (pts: [number, number, number][]) => pts.forEach(([i, j, s]) => { if (freeForTree(i, j) || m.ground[m.idx(i, j)] === Ground.Dirt) place(i, j, Prop.Rock, s); });
  rocks([[2, 42, 2], [3, 41, 1], [13, 42, 2], [14, 41, 0]]); // starting outcrops
  rocks([[52, 22, 2], [53, 23, 1], [44, 34, 1], [6, 6, 2], [19, 6, 1], [58, 44, 2], [60, 50, 1], [36, 50, 0], [28, 18, 2], [29, 19, 1]]);

  // ---------------- decor (natural rules, src/sim/groundDetail.ts) ----------------
  placeDecor(m, rnd);
  fill(m, [23, 0, 30, 11], (k) => { if (m.prop[k] === Prop.None && m.ground[k] === Ground.Grass && rnd() < 0.5) m.decor[k] = Decor.Leaves; });

  const squads: SquadSpawn[] = [
    { species: 'eevee', team: PLAYER, x: 19.5, y: 47.5 },
    { species: 'zigzagoon', team: PLAYER, x: 17.5, y: 50.5 },
    { species: 'munchlax', team: PLAYER, x: 17.5, y: 45.5 },
    // the party's worker (wiki Workers: Bidoof), so the worker card, Build menu and idle-worker button can be seen
    { species: 'bidoof', team: PLAYER, x: 18.5, y: 52.5 },
    { species: 'kangaskhan', team: ENEMY, x: 51.5, y: 29.5 },
    { species: 'rattata', team: ENEMY, x: 12.5, y: 10.5 },
    { species: 'bidoof', team: ENEMY, x: 48.5, y: 47.5 },
    { species: 'rattata', team: ENEMY, x: 55.5, y: 55.5 },
    { species: 'bidoof', team: ENEMY, x: 45.5, y: 9.5 },
  ];
  // ---------------- a small enemy camp in the east (hidden by fog until scouted) ----------------
  const spawns = squads.map((q) => [q.x, q.y]);
  const free = (kind: BuildingKind, x: number, y: number) => {
    const [w, h] = FOOTPRINT[kind];
    for (let j = y - 1; j <= y + h; j++)
      for (let i = x - 1; i <= x + w; i++) {
        if (!m.inside(i, j)) return false;
        const k = m.idx(i, j), g = m.ground[k];
        if (m.level[k] !== 0 || m.ramp[k] >= 0 || m.building[k] >= 0 || m.prop[k] !== Prop.None) return false;
        if (g !== Ground.Grass && g !== Ground.Dirt && g !== Ground.Flowers) return false;
      }
    return !spawns.some(([sx, sy]) => sx > x - 2 && sx < x + w + 2 && sy > y - 2 && sy < y + h + 2);
  };
  const enemy = (kind: BuildingKind, tx: number, ty: number, tier = 1) => {
    for (let r = 0; r <= 12; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !free(kind, tx + dx, ty + dy)) continue;
          const [w, h] = FOOTPRINT[kind];
          fill(m, [tx + dx, ty + dy, tx + dx + w - 1, ty + dy + h - 1], (k) => { m.decor[k] = Decor.None; });
          m.addBuilding({ kind, x: tx + dx, y: ty + dy, w, h, team: ENEMY, level: 0, tier, construction: false, variant: 0 });
          return;
        }
  };
  enemy('command', 49, 50, 2);
  enemy('storehouse', 55, 48);
  enemy('watchtower', 47, 56);

  for (const s of squads) {
    // keep the spawn area clear
    fill(m, [Math.floor(s.x) - 1, Math.floor(s.y) - 1, Math.floor(s.x) + 1, Math.floor(s.y) + 1], (k) => { if (m.prop[k] === Prop.Tree) m.prop[k] = Prop.None; });
    const k = m.idx(Math.floor(s.x), Math.floor(s.y));
    if (!m.walkable(Math.floor(s.x), Math.floor(s.y))) throw new Error(`Squad ${s.species} placed on a blocked tile ${s.x},${s.y} (${m.ground[k]})`);
  }
  // the WC3-style boundary ring around the playable map (shifts every coordinate by the ring width)
  const world = embedInBoundary(m, rnd);
  const R = world.play.x0;
  return {
    name: 'map', map: world, squads: squads.map((q) => ({ ...q, x: q.x + R, y: q.y + R })), start: { x: 16 + R, y: 44 + R },
    stress: { player: { x: 20, y: 48 }, enemy: { x: 50, y: 50 } },
  };
}

/** A flat showcase: every building (all Command Center tiers, finished and under construction) and every prop. */
export function buildGallery(): SceneDef {
  const n = CONFIG.map.size;
  const m = new GameMap(n);
  const rnd = mulberry32(7);
  for (let k = 0; k < n * n; k++) m.variant[k] = Math.floor(rnd() * 256);
  const add = (kind: BuildingKind, x: number, y: number, extra: Partial<Building> = {}) => {
    const [w, h] = FOOTPRINT[kind];
    m.addBuilding({ kind, x, y, w, h, team: PLAYER, level: 0, tier: 1, construction: false, variant: 0, ...extra });
    return w;
  };
  // Rows are spaced for the tall buildings (CONFIG.art.buildings.height) so none hides the row behind it.
  // Row 1: Command Center tiers 1–6.
  for (let t = 1; t <= 6; t++) add('command', 3 + (t - 1) * 8, 3, { tier: t });
  // Row 2: the other buildings; row 3: the same under construction.
  const kinds: [BuildingKind, number][] = [
    ['center', 0], ['storehouse', 0], ['training', 0], ['lab', 0],
    ['mine', 0], ['watchtower', 0], ['safehouse', 0], ['campfire', 0], ['converter', 0],
  ];
  let x = 3;
  for (const [kind, variant] of kinds) x += add(kind, x, 16, { variant }) + 2;
  x = 3;
  for (const [kind, variant] of kinds) x += add(kind, x, 27, { variant, construction: true }) + 2;
  add('command', 3, 34, { tier: 3, construction: true });
  // Row 6: the two 8 × 8 altars, finished and under construction.
  add('altar', 2, 54, { variant: 0 }); add('altar', 12, 54, { variant: 1 });
  add('altar', 22, 54, { variant: 0, construction: true }); add('altar', 32, 54, { variant: 1, construction: true });
  // Red team row: the same models in the enemy's colours.
  x = 41;
  for (const [kind, tier] of [['command', 3], ['center', 1], ['storehouse', 1], ['watchtower', 1], ['training', 1]] as [BuildingKind, number][])
    x += add(kind, x, kind === 'training' ? 59 : 54, { team: ENEMY, tier }) + 1;
  // Row 4: props.
  const prop = (i: number, j: number, p: Prop, sub: number, v: number) => {
    const k = m.idx(i, j);
    m.prop[k] = p; m.sub[k] = sub; m.variant[k] = v;
  };
  let px = 11;
  for (const kind of [TreeKind.Round, TreeKind.Pine, TreeKind.Autumn]) for (let v = 0; v < 4; v++) { prop(px, 35, Prop.Tree, kind, v); px += 2; }
  px = 11;
  for (let s = 0; s < 3; s++) for (let v = 0; v < 2; v++) { prop(px, 38, Prop.Rock, s, v); px += 2; }
  for (let c = 0; c < 5; c++) { prop(px, 38, Prop.Bush, c, c); px += 2; }
  prop(px, 38, Prop.Pillar, 0, 0); prop(px + 2, 38, Prop.Pillar, 1, 0);
  prop(px + 4, 38, Prop.RuinWall, 0, 0); prop(px + 6, 38, Prop.RuinWall, 1, 0); prop(px + 8, 38, Prop.Statue, 0, 0);
  // Row 5: terrain samples.
  fill(m, [3, 43, 8, 46], (k) => { m.ground[k] = Ground.TallGrass; });
  fill(m, [10, 43, 14, 46], (k) => { m.ground[k] = Ground.Flowers; });
  fill(m, [16, 43, 19, 46], (k) => { m.ground[k] = Ground.Dirt; });
  fill(m, [21, 43, 24, 46], (k) => { m.ground[k] = Ground.Paved; });
  fill(m, [26, 43, 29, 46], (k) => { m.ground[k] = Ground.Sand; });
  fill(m, [31, 42, 40, 47], (k, i, j) => { m.ground[k] = i === 31 || i === 40 || j === 42 || j === 47 ? Ground.Shallow : Ground.Water; });
  fill(m, [31, 44, 40, 45], (k) => { m.ground[k] = Ground.Bridge; });
  setLevel(m, [[44, 41, 54, 48]], 1);
  setLevel(m, [[47, 42, 52, 45]], 2);
  m.addRamp({ x0: 49, x1: 50, y0: 46, y1: 47, dir: 'S', high: 2, low: 1, stairs: true });
  m.addRamp({ x0: 49, x1: 50, y0: 49, y1: 50, dir: 'S', high: 1, low: 0, stairs: false });
  m.addRamp({ x0: 42, x1: 43, y0: 44, y1: 45, dir: 'W', high: 1, low: 0, stairs: true });
  for (const [i, j, d] of [[4, 62, Decor.Stones], [6, 62, Decor.Mushrooms], [8, 62, Decor.Stump], [10, 62, Decor.Leaves], [12, 62, Decor.Rubble],
    [14, 62, Decor.Scree], [16, 62, Decor.Reeds], [18, 62, Decor.Log], [20, 62, Decor.Clover], [33, 43, Decor.LilyPads], [37, 46, Decor.LilyPads]] as const)
    m.decor[m.idx(i, j)] = d;
  return {
    name: 'gallery', map: m,
    squads: [
      { species: 'eevee', team: PLAYER, x: 9.5, y: 10.5 },
      { species: 'munchlax', team: PLAYER, x: 25.5, y: 10.5 },
      { species: 'zigzagoon', team: PLAYER, x: 6.5, y: 44.5 },
    ],
    start: { x: 18, y: 12 },
  };
}

/** The Movement lab map (Dev Mode, owner 2026-12-13): known ground for the LAB scenes (src/dev/labScenes.ts).
 *  Open grass in the west and middle; a rock wall with a one-tile gap (x 40, y 4–20, gap at y 12); a forest patch
 *  (x 44–51, y 26–33); and a raised plateau (x 46–57, y 42–55) with a ramp on its west side (x 44–45, y 48–49), whose
 *  corners are cut diagonally like every convex cliff corner. */
export function buildLab(): SceneDef {
  const n = CONFIG.map.size;
  const m = new GameMap(n);
  const rnd = mulberry32(13);
  for (let k = 0; k < n * n; k++) m.variant[k] = Math.floor(rnd() * 256);
  // the wall with its gap
  for (let j = 4; j <= 20; j++) if (j !== 12) { const k = m.idx(40, j); m.prop[k] = Prop.Rock; m.sub[k] = 1; m.variant[k] = j; }
  // the forest
  const kinds = [TreeKind.Round, TreeKind.Pine, TreeKind.Autumn];
  fill(m, [44, 26, 51, 33], (k, i, j) => { m.prop[k] = Prop.Tree; m.sub[k] = kinds[(i * 7 + j * 3) % 3]; });
  // the plateau and its ramp
  setLevel(m, [[46, 42, 57, 55]], 1);
  m.addRamp({ x0: 44, x1: 45, y0: 48, y1: 49, dir: 'W', high: 1, low: 0, stairs: false });
  // Pathfinding version 3's scenes (owner, 2026-12-22), in a corner the other scenes don't walk through: a corridor
  // three tiles wide (Head-on), and a wall with five one-tile gaps (Five gaps, after ZeroSpace's pylon choke)
  const rock = (i: number, j: number) => { const k = m.idx(i, j); m.prop[k] = Prop.Rock; m.sub[k] = 1; m.variant[k] = i + j; };
  for (let j = 5; j <= 19; j++) { rock(58, j); rock(62, j); }
  for (let i = 46; i <= 63; i++) if (![48, 51, 54, 57, 60].includes(i)) rock(i, 36);
  return { name: 'lab', map: m, squads: [], start: { x: 24, y: 32 } };
}
