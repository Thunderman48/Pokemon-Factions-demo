// Building models in a rustic fantasy village style: stone and timber, round towers, domes, thatch,
// slate and wooden shingle roofs (like a Warcraft III human town mixed with old Pokémon towns). The
// Pokémon Center follows the games' look so it is easy to spot.
// Each building has its own silhouette. The Mega Stone Mine keeps its medieval timber design, now as
// a tunnel going down into the ground. The two altars copy the game shrines: Arceus's is the Temple
// of Sinnoh / Spear Pillar, Regigigas's is the Snowpoint Temple. Command Center tiers 1–6 and a
// generated under-construction stage. Shared by all art styles (each style colours the materials).
//
// Footprint is [0, w] × [0, h] tiles, z up. The camera sees the +x side (screen lower right) and
// the +y side (screen lower left), so doors, windows and signs go on those faces.
import { CONFIG } from '../config';
import { M } from '../render/materials';
import type { Prim } from '../render/trace';
import type { BuildingSpec } from '../packs/types';
import {
  beam, box, coneRoof, crate, crenels, cyl, cone, discY, dome, doorY, ell, fence, gable, gambrel, hip, ironLamp, move, sack, shed,
  stretchUp, thinGable, topOf, vRing, windowX, windowY,
} from './parts';

type Parts = Prim[];

// ---------------------------------------------------------------- building blocks

/** Walls with gable-end triangles under a thin two-slope roof and a plain ridge board. */
function house(
  x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number,
  o: { wall?: M; gableWall?: M; roof?: M; axis?: 'x' | 'y'; ov?: number; ovEnd?: number; th?: number; base?: number; baseMat?: M } = {},
): Parts {
  const wall = o.wall ?? M.PlasterCream, roof = o.roof ?? M.Shingle, axis = o.axis ?? 'x';
  const out: Parts = [];
  const base = o.base ?? 0;
  if (base > 0) out.push(box(x0 - 0.05, y0 - 0.05, 0, x1 + 0.05, y1 + 0.05, base, o.baseMat ?? M.StoneBrick));
  out.push(box(x0, y0, base, x1, y1, wallH, wall), gable(x0, y0, x1, y1, wallH, rise, o.gableWall ?? wall, axis));
  const r = thinGable(x0, y0, x1, y1, wallH, rise, roof, axis, o.ov ?? 0.18, o.ovEnd ?? 0.12, o.th ?? 0.07);
  out.push(...r.parts);
  const t = 0.05, e = o.ovEnd ?? 0.12;
  if (axis === 'x') out.push(box(x0 - e, (y0 + y1) / 2 - t, r.top - 0.06, x1 + e, (y0 + y1) / 2 + t, r.top + 0.03, roof === M.Thatch ? M.Thatch : M.Timber));
  else out.push(box((x0 + x1) / 2 - t, y0 - e, r.top - 0.06, (x0 + x1) / 2 + t, y1 + e, r.top + 0.03, roof === M.Thatch ? M.Thatch : M.Timber));
  return out;
}

/** Half-timber framing on the two visible faces (+y and +x) of a wall box, with diagonal braces. */
function timber(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, braces = true): Parts {
  const out: Parts = [];
  const t = 0.05, p = 0.022;
  const posts = (a0: number, a1: number) => {
    const n = Math.max(1, Math.round((a1 - a0) / 0.75));
    return Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);
  };
  const px = posts(x0, x1), py = posts(y0, y1);
  for (const x of px) out.push(box(x - t / 2, y1 - p, z0, x + t / 2, y1 + p, z1, M.Timber));
  for (const y of py) out.push(box(x1 - p, y - t / 2, z0, x1 + p, y + t / 2, z1, M.Timber));
  for (const z of [z0 + 0.02, z1 - 0.03]) {
    out.push(box(x0, y1 - p, z - t / 2, x1, y1 + p, z + t / 2, M.Timber));
    out.push(box(x1 - p, y0, z - t / 2, x1 + p, y1, z + t / 2, M.Timber));
  }
  if (braces) {
    out.push(beam([px[0], y1 + p, z0 + 0.05], [px[1], y1 + p, z1 - 0.05], 0.02, M.Timber));
    out.push(beam([px[px.length - 1], y1 + p, z0 + 0.05], [px[px.length - 2], y1 + p, z1 - 0.05], 0.02, M.Timber));
    out.push(beam([x1 + p, py[0], z0 + 0.05], [x1 + p, py[1], z1 - 0.05], 0.02, M.Timber));
  }
  return out;
}

function windowsY(x0: number, x1: number, y: number, z: number, ww: number, wh: number, n: number, glass = M.Glass, frame = M.Timber): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) out.push(...windowY(x0 + ((x1 - x0) * (i + 0.5)) / n - ww / 2, y, z, ww, wh, glass, frame));
  return out;
}
function windowsX(y0: number, y1: number, x: number, z: number, ww: number, wh: number, n: number, glass = M.Glass, frame = M.Timber): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) out.push(...windowX(x, y0 + ((y1 - y0) * (i + 0.5)) / n - ww / 2, z, ww, wh, glass, frame));
  return out;
}

function chimney(x: number, y: number, z0: number, z1: number, mat = M.StoneBrick): Parts {
  return [box(x, y, z0, x + 0.2, y + 0.2, z1, mat), { ...box(x - 0.02, y - 0.02, z1, x + 0.22, y + 0.22, z1 + 0.05, M.StoneDark), emit: 'smoke' }];
}

/** An arched doorway on the +y face at y: a dark opening with a round top and a stone surround. */
function archDoorY(c: number, y: number, w: number, h: number, frame = M.StoneBlock, door = M.DoorWood, z0 = 0): Parts {
  const r = w / 2;
  return [
    box(c - r - 0.07, y - 0.02, z0, c + r + 0.07, y + 0.03, z0 + h - r, frame), discY(c, z0 + h - r, r + 0.07, y - 0.02, y + 0.03, frame),
    box(c - r, y, z0, c + r, y + 0.05, z0 + h - r, door), discY(c, z0 + h - r, r, y, y + 0.05, door),
  ];
}

/** A round tower: stone shaft, a timber ring, a cone roof, slit windows and an optional flag. */
function roundTower(x: number, y: number, r: number, h: number, roofH: number, o: { roof?: M; flag?: boolean; wall?: M } = {}): Parts {
  const out: Parts = [cyl(x, y, r + 0.05, 0, 0.22, M.StoneBlock), cyl(x, y, r, 0.22, h, o.wall ?? M.StoneBrick), cyl(x, y, r + 0.04, h - 0.08, h, M.Timber)];
  out.push(coneRoof(x, y, r + 0.16, h, roofH, o.roof ?? M.RoofSlate));
  for (const a of [Math.PI / 4, Math.PI / 4 + 0.9]) {
    const wx = x + Math.cos(a) * (r - 0.01), wy = y + Math.sin(a) * (r - 0.01);
    out.push(box(wx - 0.05, wy - 0.05, h * 0.55, wx + 0.05, wy + 0.05, h * 0.55 + 0.22, M.GlassLit));
  }
  if (o.flag) out.push(cyl(x, y, 0.02, h + roofH - 0.05, h + roofH + 0.45, M.Timber), { ...box(x - 0.01, y + 0.02, h + roofH + 0.18, x + 0.015, y + 0.36, h + roofH + 0.42, M.ClothBlue), wave: [y, y + 0.36] });
  return out;
}

/** A tall pole with a cloth flag facing +x, optionally with a Poké Ball crest. */
function flag(x: number, y: number, h: number, cloth: M, crest = true): Parts {
  const out: Parts = [cyl(x, y, 0.035, 0, h, M.Timber), ell(x, y, h + 0.03, 0.05, 0.05, 0.05, M.Gold)];
  const z0 = h - 0.62, z1 = h - 0.06, ya = y + 0.04, yb = y + 0.62;
  out.push({ ...box(x - 0.012, ya, z0, x + 0.018, yb, z1, cloth), wave: [y, yb] });
  if (crest) out.push({ ...emblemX(x + 0.018, (ya + yb) / 2, (z0 + z1) / 2, 0.3), wave: [y, yb] });
  return out;
}

/** A banner hanging flat on a +y wall at y, from zTop down, with a Poké Ball crest. */
function wallBanner(x: number, y: number, zTop: number, w: number, hgt: number): Parts {
  return [box(x - w / 2, y, zTop - hgt, x + w / 2, y + 0.025, zTop, M.ClothBlue), emblemY(x, y + 0.03, zTop - hgt * 0.62, w * 0.62)];
}

/** A canvas A-frame tent, ridge along `axis`; its door faces +y (axis 'y') or +x (axis 'x'). */
function tent(x0: number, y0: number, x1: number, y1: number, h: number, axis: 'x' | 'y', mat = M.Canvas): Parts {
  const out: Parts = [gable(x0, y0, x1, y1, 0, h, mat, axis)];
  if (axis === 'y') {
    const c = (x0 + x1) / 2;
    out.push(box(c - 0.1, y1 - 0.01, 0, c + 0.1, y1 + 0.012, h * 0.55, M.StoneDark), cyl(c, y1 + 0.02, 0.02, h - 0.05, h + 0.15, M.Timber));
  } else {
    const c = (y0 + y1) / 2;
    out.push(box(x1 - 0.01, c - 0.1, 0, x1 + 0.012, c + 0.1, h * 0.55, M.StoneDark), cyl(x1 + 0.02, c, 0.02, h - 0.05, h + 0.15, M.Timber));
  }
  return out;
}

/** Poké Ball emblem decals on the +y or +x face. */
const emblemY = (x: number, y: number, z: number, s: number): Prim => box(x - s / 2, y - 0.01, z, x + s / 2, y + 0.03, z + s, M.PokeBall);
const emblemX = (x: number, y: number, z: number, s: number): Prim => box(x - 0.01, y - s / 2, z - s / 2, x + 0.03, y + s / 2, z + s / 2, M.PokeBall);

function crates(x: number, y: number): Parts {
  return [crate(x, y, 0.26), crate(x + 0.28, y + 0.02, 0.22), crate(x + 0.04, y + 0.03, 0.2, 0.26)];
}

/** A sharpened log stake (palisade). */
function stake(x: number, y: number, h: number): Parts {
  return [cyl(x, y, 0.065, 0, h, M.Log), cone(x, y, 0.065, 0.01, h, h + 0.14, M.Log)];
}
function palisadeX(x0: number, x1: number, y: number, h: number): Parts {
  const out: Parts = [];
  for (let x = x0; x <= x1 + 1e-6; x += 0.14) out.push(...stake(x, y, h - ((Math.round(x * 7) % 3) * 0.04)));
  return out;
}
function palisadeY(y0: number, y1: number, x: number, h: number): Parts {
  const out: Parts = [];
  for (let y = y0; y <= y1 + 1e-6; y += 0.14) out.push(...stake(x, y, h - ((Math.round(y * 7) % 3) * 0.04)));
  return out;
}

/** A round stone well with a small shingle roof on two posts. */
function well(x: number, y: number): Parts {
  return [
    cyl(x, y, 0.24, 0, 0.3, M.StoneBrick, M.WaterPool), cyl(x, y, 0.25, 0.28, 0.32, M.StoneBlock),
    box(x - 0.24, y - 0.03, 0.3, x - 0.19, y + 0.03, 0.85, M.Timber), box(x + 0.19, y - 0.03, 0.3, x + 0.24, y + 0.03, 0.85, M.Timber),
    box(x - 0.24, y - 0.015, 0.68, x + 0.24, y + 0.015, 0.72, M.Timber), ...thinGable(x - 0.32, y - 0.26, x + 0.32, y + 0.26, 0.85, 0.2, M.Shingle, 'x', 0.05, 0.06, 0.04).parts,
  ];
}

// ---------------------------------------------------------------- Command Center

/** Tier 1: a base camp: a big wall tent, two small tents, supplies, a flag. */
function baseCamp(): Parts {
  const out: Parts = [box(0.6, 2.8, 0, 4.4, 4.5, 0.015, M.Sand)];
  const x0 = 0.9, y0 = 0.5, x1 = 3.1, y1 = 2.6, c = (x0 + x1) / 2;
  out.push(box(x0, y0, 0, x1, y1, 0.55, M.Canvas));
  out.push(gable(x0 - 0.12, y0 - 0.06, x1 + 0.12, y1 + 0.08, 0.45, 0.85, M.Canvas, 'y'));
  out.push(box(x0 - 0.004, y0, 0.36, x1 + 0.004, y1 + 0.004, 0.44, M.ClothBlue));
  out.push(box(c - 0.28, y1 + 0.075, 0, c + 0.28, y1 + 0.095, 0.62, M.StoneDark));
  out.push(box(c - 0.36, y1 + 0.08, 0, c - 0.26, y1 + 0.12, 0.64, M.Canvas), box(c + 0.26, y1 + 0.08, 0, c + 0.36, y1 + 0.12, 0.64, M.Canvas));
  out.push(emblemY(c, y1 + 0.1, 0.8, 0.26));
  out.push(cyl(c, y1 + 0.12, 0.025, 1.1, 1.5, M.Timber));
  out.push(...tent(0.25, 3.0, 1.15, 4.35, 0.8, 'y'), ...tent(3.45, 3.2, 4.7, 4.1, 0.75, 'x'));
  out.push(...crates(3.4, 0.55), sack(3.55, 1.25), sack(3.8, 1.3), sack(3.66, 1.45, 0.16));
  out.push(box(1.7, 3.55, 0, 2.9, 3.75, 0.16, M.Log), box(1.9, 4.05, 0, 2.9, 4.25, 0.16, M.Log));
  out.push(...ironLamp(3.3, 2.85, 0.75));
  out.push(...flag(4.35, 0.6, 2.4, M.ClothBlue));
  return out;
}

/** Tier 2: a log longhouse under a steep thatch roof, inside a log palisade with a gate, and a well. */
function longhouse(): Parts {
  const x0 = 0.45, y0 = 0.5, x1 = 3.65, y1 = 2.2, c = (x0 + x1) / 2;
  const out: Parts = house(x0, y0, x1, y1, 0.72, 1.15, { wall: M.Log, gableWall: M.Plank, roof: M.Thatch, axis: 'x', ov: 0.22, ovEnd: 0.16, th: 0.13, base: 0.12 });
  out.push(...doorY(c - 0.26, y1, 0.52, 0.62), box(c - 0.36, y1, 0.62, c + 0.36, y1 + 0.06, 0.7, M.Timber));
  out.push(...windowsY(x0 + 0.25, c - 0.45, y1, 0.32, 0.26, 0.22, 2, M.GlassLit), ...windowsY(c + 0.45, x1 - 0.25, y1, 0.32, 0.26, 0.22, 2, M.GlassLit));
  out.push(...windowsX(y0 + 0.4, y1 - 0.4, x1, 0.32, 0.26, 0.22, 1, M.GlassLit));
  out.push(...chimney(0.9, 0.85, 1.0, 2.0));
  // palisade around the front yard with a gate of two tall posts and a crossbar
  out.push(...palisadeX(0.15, 1.75, 4.75, 0.62), ...palisadeX(3.25, 4.75, 4.75, 0.62), ...palisadeY(0.3, 4.6, 4.8, 0.62));
  for (const x of [1.95, 3.05]) out.push(cyl(x, 4.75, 0.09, 0, 1.15, M.Log));
  out.push(box(1.8, 4.68, 1.0, 3.2, 4.82, 1.12, M.Log), emblemY(2.5, 4.82, 0.72, 0.24));
  out.push(...well(3.8, 3.3), ...crates(0.5, 3.0), sack(1.3, 3.2), sack(1.5, 3.3));
  out.push(...flag(0.25, 0.3, 2.5, M.ClothBlue));
  return out;
}

/** A town hall: stone ground floor, a half-timbered upper floor, a steep slate roof. */
function townHall(x0: number, y0: number, x1: number, y1: number): Parts {
  const c = (x0 + x1) / 2, G = 0.85, H = 1.65, J = 0.08;
  const out: Parts = [box(x0, y0, 0, x1, y1, G, M.StoneBrick)];
  out.push(...house(x0 - J, y0 - J, x1 + J, y1 + J, H, 0.95, { wall: M.PlasterCream, roof: M.RoofSlate, axis: 'x', ov: 0.2, ovEnd: 0.14 }).map((p) => (p.t === 'box' && p.min[2] === 0 ? { ...p, min: [p.min[0], p.min[1], G] as [number, number, number] } : p)));
  out.push(...timber(x0 - J, y0 - J, x1 + J, y1 + J, G, H));
  out.push(...windowsY(x0 + 0.2, x1 - 0.2, y1 + J, 1.12, 0.26, 0.3, 4), ...windowsX(y0 + 0.3, y1 - 0.3, x1 + J, 1.12, 0.26, 0.3, 2));
  out.push(...archDoorY(c, y1, 0.56, 0.72), ...windowsY(x0 + 0.25, c - 0.55, y1, 0.3, 0.28, 0.3, 1, M.GlassLit, M.StoneBlock), ...windowsY(c + 0.55, x1 - 0.25, y1, 0.3, 0.28, 0.3, 1, M.GlassLit, M.StoneBlock));
  out.push(...wallBanner(c - 0.62, y1 + J + 0.02, 1.55, 0.26, 0.5), ...wallBanner(c + 0.62, y1 + J + 0.02, 1.55, 0.26, 0.5));
  out.push(...chimney(x0 + 0.3, y0 + 0.35, 1.5, 2.65));
  return out;
}

/** Tier 3: the town hall with a round corner tower. Tier 4: a second tower and a walled front with an arched gate. */
function townTier(tier: number): Parts {
  if (tier === 3) {
    const out = townHall(0.4, 0.5, 3.4, 2.5);
    out.push(...roundTower(3.95, 3.0, 0.55, 2.2, 1.0, { flag: true }));
    out.push(...crates(0.5, 3.4), ...ironLamp(1.4, 3.1, 0.75), ...ironLamp(2.6, 3.1, 0.75), ...well(1.1, 4.3));
    return out;
  }
  const out = townHall(1.0, 0.45, 3.9, 2.35);
  out.push(...roundTower(0.65, 0.75, 0.5, 2.5, 1.05, { flag: true }), ...roundTower(4.35, 2.75, 0.5, 2.0, 0.95));
  // low crenellated wall across the front with an arched gate
  const wy0 = 4.35, wy1 = 4.6;
  out.push(box(0.15, wy0, 0, 2.0, wy1, 0.62, M.StoneBlock), box(3.0, wy0, 0, 4.85, wy1, 0.62, M.StoneBlock));
  out.push(...crenels(0.15, wy0, 2.0, wy1, 0.62, M.StoneBlock, 0.12), ...crenels(3.0, wy0, 4.85, wy1, 0.62, M.StoneBlock, 0.12));
  out.push(box(1.85, wy0 - 0.05, 0, 2.15, wy1 + 0.05, 1.1, M.StoneBlock), box(2.85, wy0 - 0.05, 0, 3.15, wy1 + 0.05, 1.1, M.StoneBlock));
  out.push(box(1.85, wy0 - 0.05, 0.85, 3.15, wy1 + 0.05, 1.2, M.StoneBlock), discY(2.5, 0.68, 0.36, wy1 + 0.04, wy1 + 0.06, M.StoneDark));
  out.push(emblemY(2.5, wy1 + 0.06, 0.92, 0.22), ...crenels(1.85, wy0 - 0.05, 3.15, wy1 + 0.05, 1.2, M.StoneBlock, 0.1));
  out.push(...ironLamp(1.6, 3.9, 0.75), ...ironLamp(3.4, 3.9, 0.75));
  return out;
}

/** Tiers 5–6: a stone keep with corner turrets and a tall clock tower with a slate spire. */
function keep(tier: number): Parts {
  const out: Parts = [];
  const big = tier >= 6;
  const x0 = 0.45, y0 = 0.45, x1 = 4.25, y1 = 3.45, H = big ? 1.75 : 1.5, c = (x0 + x1) / 2;
  out.push(box(x0 - 0.06, y0 - 0.06, 0, x1 + 0.06, y1 + 0.06, 0.25, M.StoneBlock), box(x0, y0, 0.25, x1, y1, H, M.StoneBrick));
  out.push(...crenels(x0, y0, x1, y1, H, M.StoneBrick, 0.15), box(x0 + 0.1, y0 + 0.1, H, x1 - 0.1, y1 - 0.1, H + 0.04, M.Cobble));
  out.push(...windowsY(x0 + 0.3, c - 0.7, y1, 0.95, 0.2, 0.36, 2, M.GlassLit, M.StoneBlock), ...windowsY(c + 0.7, x1 - 0.3, y1, 0.95, 0.2, 0.36, 2, M.GlassLit, M.StoneBlock));
  out.push(...windowsX(y0 + 0.4, y1 - 0.4, x1, 0.95, 0.2, 0.36, 3, M.GlassLit, M.StoneBlock));
  // corner turrets on the visible corners
  const tH = H + (big ? 0.75 : 0.5);
  out.push(...roundTower(x1, y1, 0.36, tH, 0.7), ...roundTower(x0 + 0.05, y1, 0.32, tH - 0.15, 0.6), ...roundTower(x1, y0 + 0.05, 0.32, tH - 0.15, 0.6));
  if (big) out.push(...roundTower(x0 + 0.05, y0 + 0.05, 0.32, tH - 0.15, 0.6));
  // clock tower rising from the middle of the keep
  const TH = big ? 3.4 : 2.9, tx0 = c - 0.5, tx1 = c + 0.5, ty0 = 1.15, ty1 = 2.15, tc = (ty0 + ty1) / 2;
  out.push(box(tx0, ty0, H, tx1, ty1, TH, M.StoneBlock), box(tx0 - 0.06, ty0 - 0.06, TH - 0.12, tx1 + 0.06, ty1 + 0.06, TH, M.StoneBrick));
  const zc = TH - 0.5;
  out.push(box(c - 0.3, ty1 - 0.01, zc - 0.3, c + 0.3, ty1 + 0.035, zc + 0.3, M.Gold), box(c - 0.24, ty1 + 0.03, zc - 0.24, c + 0.24, ty1 + 0.05, zc + 0.24, M.PlasterWhite));
  out.push(box(c - 0.02, ty1 + 0.05, zc - 0.02, c + 0.02, ty1 + 0.065, zc + 0.18, M.StoneDark), box(c - 0.02, ty1 + 0.05, zc - 0.02, c + 0.15, ty1 + 0.065, zc + 0.02, M.StoneDark));
  out.push(...windowsX(ty0 + 0.3, ty1 - 0.3, tx1, TH - 0.85, 0.2, 0.42, 1, M.GlassLit, M.StoneBlock));
  if (big) {
    out.push({ t: 'poly', mat: M.RoofSlate, planes: [...(hip(tx0 - 0.12, ty0 - 0.12, tx1 + 0.12, ty1 + 0.12, TH, 1.5, M.RoofSlate) as Extract<Prim, { t: 'poly' }>).planes, [0, 0, 1, TH + 0.95]] });
    out.push(cyl(c, tc, 0.2, TH + 0.95, TH + 1.05, M.Gold), ...move(crystalParts(0.75), c, tc, TH + 1.05));
  } else {
    out.push(hip(tx0 - 0.12, ty0 - 0.12, tx1 + 0.12, ty1 + 0.12, TH, 1.15, M.RoofSlate), cyl(c, tc, 0.025, TH + 1.1, TH + 1.4, M.Gold), ell(c, tc, TH + 1.4, 0.05, 0.05, 0.05, M.Gold));
  }
  // grand entrance: steps, an arched door with a Poké Ball crest above, banners
  out.push(box(c - 0.6, y1, 0, c + 0.6, y1 + 0.5, 0.1, M.StoneBlock), box(c - 0.45, y1, 0.1, c + 0.45, y1 + 0.25, 0.2, M.StoneBlock));
  out.push(...archDoorY(c, y1, 0.62, 0.95, M.StoneBlock, M.DoorWood, 0.2), emblemY(c, y1 + 0.04, 1.1, 0.26));
  out.push(...wallBanner(c - 0.85, y1 + 0.01, 1.35, 0.3, 0.62), ...wallBanner(c + 0.85, y1 + 0.01, 1.35, 0.3, 0.62));
  out.push(...ironLamp(c - 0.75, y1 + 0.75, 0.8), ...ironLamp(c + 0.75, y1 + 0.75, 0.8));
  out.push(...flag(4.85, 4.6, big ? 2.6 : 2.2, M.ClothBlue), ...flag(0.2, 4.6, big ? 2.6 : 2.2, M.ClothBlue));
  return out;
}

function command(tier: number): Parts {
  if (tier <= 1) return baseCamp();
  if (tier === 2) return longhouse();
  if (tier <= 4) return townTier(tier);
  return keep(tier);
}

// ---------------------------------------------------------------- other buildings

function crystalParts(s: number): Parts {
  // Mega Stone crystal cluster (hexagonal bipyramids), local origin at the base centre
  const bip = (dx: number, dy: number, r: number, zm: number, zt: number, tint: number): Prim => {
    const planes: [number, number, number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const nx = Math.cos(a), ny = Math.sin(a);
      planes.push([nx * (zt - zm), ny * (zt - zm), r, r * zt + (nx * dx + ny * dy) * (zt - zm)]);
      planes.push([nx * zm, ny * zm, -r, (nx * dx + ny * dy) * zm]);
    }
    return { t: 'poly', planes, mat: M.Crystal, tint };
  };
  return [bip(0, 0, 0.16 * s, 0.2 * s, 0.75 * s, 0), bip(0.15 * s, 0.08 * s, 0.09 * s, 0.1 * s, 0.42 * s, 1), bip(-0.12 * s, 0.12 * s, 0.08 * s, 0.08 * s, 0.36 * s, 2)];
}

/**
 * Pokémon Center, built like the one in the games (white walls, a red roof, glass sliding doors under
 * a big Poké Ball sign, a red "P" sign) in rustic materials: a stone base, timber corners, shingles.
 */
function center(w: number): Parts {
  const x0 = 0.3, y0 = 0.35, x1 = 3.7, y1 = 2.4, H = 1.05;
  const out: Parts = [box(x0 - 0.1, y0 - 0.1, 0, x1 + 0.1, y1 + 0.1, 0.14, M.StoneBlock)];
  out.push(box(x0, y0, 0.14, x1, y1, 0.36, M.StoneBrick), box(x0 + 0.01, y0 + 0.01, 0.36, x1 - 0.01, y1 - 0.01, H, M.PlasterWhite));
  // timber corner posts and a red band under the eaves
  for (const [x, y] of [[x1, y1], [x0, y1], [x1, y0]] as const) out.push(box(x - 0.05, y - 0.05, 0.36, x + 0.05, y + 0.05, H, M.Timber));
  out.push(box(x0 - 0.02, y0 - 0.02, H - 0.12, x1 + 0.02, y1 + 0.02, H - 0.04, M.RoofRed));
  // the big red roof: a white eave board, then a hipped roof
  out.push(box(x0 - 0.14, y0 - 0.14, H - 0.04, x1 + 0.14, y1 + 0.14, H + 0.04, M.PlasterWhite), hip(x0 - 0.16, y0 - 0.16, x1 + 0.16, y1 + 0.16, H + 0.04, 0.72, M.RoofRed));
  out.push(...chimney(0.9, 0.75, H + 0.3, H + 0.95));
  // entrance block jutting out toward the camera, with its own red gable roof
  const ex0 = 1.3, ex1 = 2.7, ey1 = 2.78, EH = 1.62;
  out.push(box(ex0 - 0.05, 1.6, 0, ex1 + 0.05, ey1 + 0.05, 0.14, M.StoneBlock));
  out.push(box(ex0, 1.6, 0.14, ex1, ey1, EH, M.PlasterWhite), gable(ex0, 1.6, ex1, ey1, EH, 0.45, M.PlasterWhite, 'y'));
  out.push(box(ex0 - 0.02, ey1 - 0.02, EH - 0.1, ex1 + 0.02, ey1 + 0.02, EH - 0.03, M.RoofRed));
  out.push(...thinGable(ex0, 1.6, ex1, ey1, EH, 0.45, M.RoofRed, 'y', 0.12, 0.1).parts);
  for (const x of [ex0, ex1]) out.push(box(x - 0.05, ey1 - 0.05, 0.14, x + 0.05, ey1 + 0.05, EH, M.Timber));
  // glass sliding doors, a red awning over them, and the big Poké Ball sign above
  const dc = (ex0 + ex1) / 2;
  out.push(box(dc - 0.44, ey1 - 0.02, 0.14, dc + 0.44, ey1 + 0.03, 0.86, M.Metal));
  out.push(box(dc - 0.4, ey1, 0.14, dc - 0.01, ey1 + 0.045, 0.82, M.DoorGlass), box(dc + 0.01, ey1, 0.14, dc + 0.4, ey1 + 0.045, 0.82, M.DoorGlass));
  out.push(shed(dc - 0.55, ey1, dc + 0.55, ey1 + 0.2, 0.84, 0.95, M.RoofRed, '+y'));
  out.push(emblemY(dc, ey1 + 0.02, 1.0, 0.56));
  out.push(box(dc - 0.06, ey1 - 0.01, EH + 0.12, dc + 0.06, ey1 + 0.03, EH + 0.24, M.GlassLit));
  // windows with white frames on both visible walls
  out.push(...windowsY(x0 + 0.1, ex0 - 0.08, y1, 0.48, 0.3, 0.34, 1, M.GlassLit, M.PlasterWhite));
  out.push(...windowsY(ex1 + 0.08, x1 - 0.1, y1, 0.48, 0.3, 0.34, 1, M.GlassLit, M.PlasterWhite));
  out.push(...windowsX(y0 + 0.1, y1 - 0.1, x1, 0.48, 0.3, 0.34, 3, M.GlassLit, M.PlasterWhite));
  out.push(...windowsX(1.75, ey1 - 0.1, ex1, 0.5, 0.3, 0.36, 1, M.GlassLit, M.PlasterWhite));
  // flower boxes under the front windows
  for (const c of [(x0 + ex0) / 2, (ex1 + x1) / 2]) out.push(box(c - 0.22, y1, 0.38, c + 0.22, y1 + 0.1, 0.46, M.Plank), ell(c, y1 + 0.05, 0.5, 0.2, 0.06, 0.06, M.Berry, 1));
  // the red "P" sign on a post by the path, lamps by the door
  const sx = w - 0.32, sy = 2.82;
  out.push(box(sx - 0.03, sy - 0.03, 0, sx + 0.03, sy + 0.03, 0.62, M.Timber), box(sx - 0.2, sy, 0.55, sx + 0.2, sy + 0.05, 0.95, M.SignP));
  out.push(...ironLamp(ex0 - 0.2, ey1 + 0.1, 0.7), ...ironLamp(ex1 + 0.2, ey1 + 0.1, 0.7));
  return out;
}

/** Storehouse: a big barn with a gambrel roof and double doors, a round grain silo, goods stacked outside. */
function storehouse(): Parts {
  const x0 = 0.3, y0 = 0.35, x1 = 1.95, y1 = 2.45, c = (x0 + x1) / 2, H = 0.95;
  const out: Parts = [box(x0 - 0.05, y0 - 0.05, 0, x1 + 0.05, y1 + 0.05, 0.12, M.StoneBlock), box(x0, y0, 0.12, x1, y1, H, M.Plank)];
  // gambrel gable end (front, +y) filled with planks, roof in two pitches
  const hw = (x1 - x0) / 2, inset = hw * 0.32, h1 = 0.55, h2 = 0.32;
  out.push({ t: 'poly', mat: M.Plank, planes: [[0, 0, -1, -H], [0, -1, 0, -y0], [0, 1, 0, y1], [h1 / inset, 0, 1, (h1 / inset) * x1 + H], [-h1 / inset, 0, 1, -(h1 / inset) * x0 + H], [0, 0, 1, H + h1]] });
  out.push(gable(x0 + inset, y0, x1 - inset, y1, H + h1, h2, M.Plank, 'y'));
  out.push(...move(gambrel(x0 - 0.1, y0 - 0.12, x1 + 0.1, y1 + 0.12, H - 0.04, h1 + 0.06, h2 + 0.02, M.Shingle, 'y'), 0, 0, 0.06));
  // big double doors with X braces, and a hay loft door above
  out.push(box(c - 0.42, y1 - 0.01, 0.12, c + 0.42, y1 + 0.04, 0.85, M.DoorWood), box(c - 0.015, y1 + 0.03, 0.12, c + 0.015, y1 + 0.05, 0.85, M.Timber));
  for (const s of [-1, 1]) out.push(beam([c + s * 0.4, y1 + 0.05, 0.16], [c + s * 0.03, y1 + 0.05, 0.8], 0.02, M.Timber), beam([c + s * 0.03, y1 + 0.05, 0.16], [c + s * 0.4, y1 + 0.05, 0.8], 0.02, M.Timber));
  out.push(box(c - 0.45, y1 - 0.01, 0.85, c + 0.45, y1 + 0.05, 0.92, M.Timber));
  out.push(box(c - 0.16, y1 - 0.01, 1.15, c + 0.16, y1 + 0.04, 1.45, M.DoorWood), box(c - 0.04, y1 + 0.02, 1.47, c + 0.04, y1 + 0.3, 1.52, M.Timber));
  out.push(...windowsX(y0 + 0.4, y1 - 0.4, x1, 0.45, 0.22, 0.22, 2, M.StoneDark, M.Timber));
  // grain silo
  const sx = 2.45, sy = 0.8;
  out.push(cyl(sx, sy, 0.44, 0, 0.18, M.StoneBlock), cyl(sx, sy, 0.4, 0.18, 1.75, M.StoneBrick), cyl(sx, sy, 0.42, 0.9, 0.96, M.Metal), cyl(sx, sy, 0.42, 1.55, 1.61, M.Metal));
  out.push(coneRoof(sx, sy, 0.5, 1.75, 0.55, M.Shingle), ell(sx, sy, 2.32, 0.04, 0.04, 0.04, M.Metal));
  // goods: crates, sacks, berry baskets
  out.push(...crates(2.25, 1.65), crate(2.6, 2.15, 0.22));
  out.push(cyl(2.3, 2.75, 0.15, 0, 0.22, M.Hay), cyl(2.7, 2.7, 0.13, 0, 0.2, M.Hay), ell(2.3, 2.75, 0.22, 0.12, 0.12, 0.05, M.Berry, 0), ell(2.7, 2.7, 0.2, 0.1, 0.1, 0.05, M.Berry, 2));
  out.push(sack(0.5, 2.75), sack(0.75, 2.8), sack(0.62, 2.72, 0.17), sack(1.7, 2.8));
  return out;
}

/** Training Ground: a fenced dirt arena with straw dummies, targets, an open thatch lean-to and a gate. */
function training(w: number, h: number): Parts {
  const out: Parts = [box(0.2, 0.2, 0, w - 0.2, h - 0.2, 0.025, M.Sand)];
  const gx0 = w / 2 - 0.5, gx1 = w / 2 + 0.5;
  out.push(...fence(0.15, 0.15, w - 0.15, 0.15), ...fence(0.15, 0.15, 0.15, h - 0.15), ...fence(w - 0.15, 0.15, w - 0.15, h - 0.15));
  out.push(...fence(0.15, h - 0.15, gx0, h - 0.15), ...fence(gx1, h - 0.15, w - 0.15, h - 0.15));
  // gate: two log posts, a cross log, a Poké Ball plaque
  for (const x of [gx0, gx1]) out.push(cyl(x, h - 0.15, 0.07, 0, 1.15, M.Log));
  out.push(box(gx0 - 0.18, h - 0.21, 1.02, gx1 + 0.18, h - 0.09, 1.14, M.Log));
  out.push(box(w / 2 - 0.17, h - 0.12, 0.78, w / 2 + 0.17, h - 0.1, 1.0, M.Plank), emblemY(w / 2, h - 0.09, 0.81, 0.17));
  // open lean-to at the back left, thatched, with a weapon rack of training staves
  for (const [x, y] of [[0.45, 0.4], [1.75, 0.4], [0.45, 1.25], [1.75, 1.25]]) out.push(cyl(x, y, 0.045, 0, y > 1 ? 0.72 : 1.0, M.Log));
  out.push(shed(0.3, 0.25, 1.9, 1.45, 0.66, 1.02, M.Thatch, '+y'));
  out.push(box(0.6, 0.5, 0, 1.6, 0.7, 0.24, M.Plank), ...crates(0.6, 0.85));
  out.push(box(2.0, 0.3, 0.45, 2.7, 0.36, 0.5, M.Timber), box(2.05, 0.3, 0, 2.1, 0.36, 0.55, M.Timber), box(2.6, 0.3, 0, 2.65, 0.36, 0.55, M.Timber));
  for (let i = 0; i < 4; i++) out.push(beam([2.18 + i * 0.13, 0.42, 0], [2.14 + i * 0.13, 0.33, 0.78], 0.018, M.Plank));
  // straw dummies
  for (const [x, y] of [[2.9, 1.1], [3.7, 1.3], [4.4, 1.0]]) {
    out.push(cyl(x, y, 0.04, 0, 0.55, M.Timber), ell(x, y, 0.5, 0.13, 0.11, 0.19, M.Hay), ell(x, y, 0.76, 0.09, 0.09, 0.09, M.Sack), box(x - 0.2, y - 0.025, 0.54, x + 0.2, y + 0.025, 0.59, M.Timber));
  }
  // targets
  for (const [x, y] of [[1.2, 2.6], [3.9, 2.7]]) {
    out.push(box(x - 0.03, y - 0.03, 0, x + 0.03, y + 0.03, 0.75, M.Log), box(x - 0.22, y + 0.03, 0.42, x + 0.22, y + 0.07, 0.86, M.Plank));
    out.push(box(x - 0.15, y + 0.065, 0.5, x + 0.15, y + 0.08, 0.78, M.ClothWhite), box(x - 0.07, y + 0.075, 0.58, x + 0.07, y + 0.09, 0.7, M.ClothRed));
  }
  out.push(ell(2.4, 2.4, 0.08, 0.22, 0.18, 0.18, M.Rock, 1), ell(2.7, 2.6, 0.06, 0.15, 0.13, 0.12, M.Rock, 2));
  return out;
}

/** Pokémon Lab: a tall stone observatory tower with a metal dome and telescope, and a glass greenhouse. */
function lab(): Parts {
  const out: Parts = [];
  const tx = 0.9, ty = 0.9, tr = 0.6, th = 2.05;
  out.push(cyl(tx, ty, tr + 0.05, 0, 0.25, M.StoneBlock), cyl(tx, ty, tr, 0.25, th, M.StoneBrick), cyl(tx, ty, tr + 0.06, th - 0.1, th, M.StoneBlock));
  out.push(cyl(tx, ty, tr + 0.04, 1.1, 1.16, M.StoneBlock));
  out.push(...dome(tx, ty, tr * 0.95, th, 0.55, M.Metal, 4));
  // dome slit and telescope pointing up and away (+x, -y)
  out.push(beam([tx + 0.05, ty - 0.05, th + 0.2], [tx + 0.62, ty - 0.45, th + 0.72], 0.065, M.Gold), beam([tx + 0.52, ty - 0.38, th + 0.64], [tx + 0.64, ty - 0.47, th + 0.74], 0.085, M.Metal));
  for (const a of [0.25, 1.3]) {
    const x = tx + Math.cos(a) * (tr - 0.02), y = ty + Math.sin(a) * (tr - 0.02);
    out.push(box(x - 0.07, y - 0.07, 0.5, x + 0.07, y + 0.07, 0.82, M.GlassLit), box(x - 0.07, y - 0.07, 1.4, x + 0.07, y + 0.07, 1.7, M.GlassLit));
  }
  out.push(...archDoorY(tx, ty + tr - 0.08, 0.36, 0.62, M.StoneBlock, M.DoorWood, 0.25), box(tx - 0.3, ty + tr - 0.1, 0, tx + 0.3, ty + tr + 0.2, 0.25, M.StoneBlock));
  // greenhouse: a low stone base, glass walls with iron frames, a two-pitch curved glass roof
  const x0 = 1.45, y0 = 1.25, x1 = 2.85, y1 = 2.8, H = 0.75;
  out.push(box(x0, y0, 0, x1, y1, 0.22, M.StoneBlock), box(x0 + 0.02, y0 + 0.02, 0.22, x1 - 0.02, y1 - 0.02, H, M.Glass));
  out.push(...gambrel(x0, y0, x1, y1, H, 0.28, 0.22, M.Glass, 'y'));
  for (let i = 0; i <= 4; i++) {
    const y = y0 + ((y1 - y0) * i) / 4;
    out.push(box(x1 - 0.02, y - 0.02, 0.22, x1 + 0.02, y + 0.02, H, M.Metal));
  }
  for (let i = 0; i <= 3; i++) {
    const x = x0 + ((x1 - x0) * i) / 3;
    out.push(box(x - 0.02, y1 - 0.02, 0.22, x + 0.02, y1 + 0.02, H, M.Metal));
  }
  out.push(box(x0, y1 - 0.02, H - 0.03, x1, y1 + 0.02, H + 0.02, M.Metal), box(x1 - 0.02, y0, H - 0.03, x1 + 0.02, y1, H + 0.02, M.Metal));
  for (const [x, y, t] of [[1.8, 1.6, 1], [2.4, 1.7, 2], [2.0, 2.3, 3], [2.5, 2.4, 1]] as const) out.push(ell(x, y, 0.42, 0.16, 0.16, 0.18, M.Leaves, t));
  out.push(...chimney(1.55, 0.35, 0, 1.35));
  out.push(...crates(0.25, 2.25), box(0.29, 2.3, 0.26, 0.43, 2.48, 0.32, M.ClothBlue), box(0.29, 2.3, 0.32, 0.41, 2.46, 0.37, M.ClothRed));
  return out;
}

// ---------------------------------------------------------------- altars (8 × 8)

/** A convex tetrahedron from four points (sharp, faceted stone shards). */
function tetra(p: [number, number, number][], mat: M): Prim {
  const cen = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k] + p[3][k]) / 4);
  const planes: [number, number, number, number][] = [];
  for (const [i, j, k] of [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]) {
    const u = [0, 1, 2].map((q) => p[j][q] - p[i][q]), v = [0, 1, 2].map((q) => p[k][q] - p[i][q]);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    n = n.map((c) => c / l);
    let d = n[0] * p[i][0] + n[1] * p[i][1] + n[2] * p[i][2];
    if (n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] > d) { n = n.map((c) => -c); d = -d; }
    planes.push([n[0], n[1], n[2], d]);
  }
  return { t: 'poly', mat, planes };
}

/** A round shaft piece as a 16-sided prism whose top is cut on a slant (a clean break, high side toward `dir`). */
function slantPrism(x: number, y: number, r: number, zb: number, zLow: number, zHigh: number, dir: number, mat: M): Prim {
  const planes: [number, number, number, number][] = [[0, 0, -1, -zb]];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    planes.push([Math.cos(a), Math.sin(a), 0, Math.cos(a) * x + Math.sin(a) * y + r]);
  }
  const dx = Math.cos(dir), dy = Math.sin(dir), k = (zHigh - zLow) / (2 * r), zm = (zLow + zHigh) / 2;
  planes.push([-k * dx, -k * dy, 1, zm - k * (dx * x + dy * y)]);
  return { t: 'poly', mat, planes };
}

/** A broken column top: a slanted break with two jagged shards standing on its high side. */
function brokenTop(x: number, y: number, zb: number, r: number, drop: number, seed: number): Parts {
  const dir = seed * 2.1 + 0.6, dx = Math.cos(dir), dy = Math.sin(dir);
  const zHigh = zb + drop, zLow = zb + 0.06;
  const out: Parts = [slantPrism(x, y, r, zb, zLow, zHigh, dir, M.Marble)];
  for (const [off, hgt, w] of [[-0.55, 0.3 + (seed % 2) * 0.14, 0.4], [0.6, 0.18 + ((seed + 1) % 3) * 0.07, 0.32]] as const) {
    const a = dir + off;
    const bx = x + Math.cos(a) * r * 0.6, by = y + Math.sin(a) * r * 0.6;
    // stand the shard on the slanted face, a little sunk into it
    const zs = (zLow + zHigh) / 2 + ((zHigh - zLow) / (2 * r)) * (dx * (bx - x) + dy * (by - y)) - 0.05;
    const pts: [number, number, number][] = [0, 1, 2].map((q) => {
      const b = a + (q / 3) * Math.PI * 2;
      return [bx + Math.cos(b) * r * w, by + Math.sin(b) * r * w, zs] as [number, number, number];
    });
    pts.push([bx + dx * 0.04, by + dy * 0.04, zs + hgt]);
    out.push(tetra(pts, M.Marble));
  }
  return out;
}

/**
 * A Temple of Sinnoh column: a square plinth and moulded base, a slightly tapering white marble shaft
 * in drums with grooved joints, a blue band with gold rings low down, and either a capital (whole) or
 * a slanted break. Built as stacked pieces that never overlap, so every style draws them in order.
 */
function column(x: number, y: number, z: number, r: number, h: number, broken: boolean, seed: number): Parts {
  const p = r + 0.13;
  const out: Parts = [box(x - p, y - p, z, x + p, y + p, z + 0.12, M.Ruin)];
  out.push(cyl(x, y, r + 0.09, z + 0.12, z + 0.17, M.Marble), cyl(x, y, r + 0.05, z + 0.17, z + 0.25, M.Marble), cyl(x, y, r + 0.02, z + 0.25, z + 0.28, M.Gold));
  const rTop = r * 0.88, zs = z + 0.28;
  const rAt = (zz: number) => r + (rTop - r) * ((zz - zs) / (z + h - zs));
  const seg = (z0: number, z1: number, mat: M, dr = 0) => cone(x, y, rAt(z0) + dr, rAt(z1) + dr, z0, z1, mat);
  const drop = 0.4 + (seed % 3) * 0.12;
  const shaftTop = broken ? z + h - drop : z + h - 0.2;
  // the blue band with gold rings
  const b0 = z + 0.5, b1 = z + 0.86;
  out.push(seg(zs, b0 - 0.05, M.Marble), seg(b0 - 0.05, b0, M.Gold, 0.03), seg(b0, b1, M.RoofBlue, 0.015), seg(b1, b1 + 0.05, M.Gold, 0.03));
  // drums with a recessed joint between them
  let zz = b1 + 0.05;
  while (zz < shaftTop - 0.02) {
    const top = Math.min(shaftTop, zz + 0.55);
    if (top - zz > 0.08) out.push(seg(zz, top - (top < shaftTop ? 0.025 : 0), M.Marble));
    if (top < shaftTop) out.push(seg(top - 0.025, top, M.Marble, -0.025));
    zz = top;
  }
  if (broken) {
    out.push(...brokenTop(x, y, shaftTop, rAt(shaftTop), drop, seed));
    const a = seed * 1.3 + 2.0;
    out.push(ell(x + Math.cos(a) * (p + 0.2), y + Math.sin(a) * (p + 0.2), z + 0.07, 0.13, 0.1, 0.08, M.Marble, seed % 4));
  } else {
    // capital: a gold ring, a short neck, a flaring echinus and a square abacus
    const t = z + h;
    out.push(seg(shaftTop, shaftTop + 0.05, M.Gold, 0.03), seg(shaftTop + 0.05, t, M.Marble), cone(x, y, rTop, rTop + 0.15, t, t + 0.14, M.Marble));
    out.push(box(x - rTop - 0.2, y - rTop - 0.2, t + 0.14, x + rTop + 0.2, y + rTop + 0.2, t + 0.26, M.Marble), box(x - rTop - 0.22, y - rTop - 0.22, t + 0.26, x + rTop + 0.22, y + rTop + 0.22, t + 0.3, M.Ruin));
  }
  return out;
}

/**
 * Arceus's altar: the Temple of Sinnoh / Spear Pillar. A two-level pale stone platform with a wide
 * stair, a ring of white marble columns with blue bands (most broken off on a slant, one
 * whole), a square stone gate at the back, and Arceus's golden cross-wheel over a crystal in the middle.
 */
function arceusAltar(): Parts {
  const out: Parts = [];
  const P1 = 0.42, P2 = 0.88;
  out.push(box(0.1, 0.1, 0, 7.9, 7.15, P1, M.StoneBlock, M.Ruin), box(0.5, 0.45, P1, 7.5, 6.7, P2, M.StoneBlock, M.Ruin));
  // a wide stair up the front, in two flights, with low side walls
  const sx0 = 3.0, sx1 = 5.0;
  for (let i = 0; i < 4; i++) out.push(box(sx0, 7.15 + (3 - i) * 0.2, 0, sx1, 7.15 + (4 - i) * 0.2, ((i + 1) * P1) / 4, M.StoneBlock, M.Ruin));
  for (let i = 0; i < 3; i++) out.push(box(sx0, 6.7 + (2 - i) * 0.15, P1, sx1, 6.7 + (3 - i) * 0.15, P1 + ((i + 1) * (P2 - P1)) / 3, M.StoneBlock, M.Ruin));
  for (const x of [sx0 - 0.12, sx1 + 0.12]) out.push(box(x - 0.12, 6.7, 0, x + 0.12, 7.95, P1 + 0.12, M.StoneBlock, M.Ruin));
  // square gate frame at the back with a carved lintel
  out.push(box(3.1, 0.6, P2, 3.55, 1.05, P2 + 2.75, M.Ruin), box(4.45, 0.6, P2, 4.9, 1.05, P2 + 2.75, M.Ruin));
  out.push(box(2.9, 0.55, P2 + 2.75, 5.1, 1.1, P2 + 3.15, M.Ruin), box(2.9, 1.1, P2 + 2.84, 5.1, 1.13, P2 + 3.04, M.RoofBlue));
  // twelve columns: back row of four (by the gate), four down each side, two low stumps by the stair;
  // one whole, the rest broken at different heights
  const cols: [number, number, number, boolean][] = [
    [1.0, 1.0, 3.15, false], [7.0, 1.0, 2.55, true], [2.3, 0.95, 2.4, true], [5.7, 0.95, 1.7, true],
    [1.0, 2.7, 2.05, true], [7.0, 2.7, 2.85, true], [1.0, 4.4, 2.6, true], [7.0, 4.4, 1.8, true],
    [1.0, 6.1, 1.45, true], [7.0, 6.1, 1.95, true], [2.3, 6.1, 0.95, true], [5.7, 6.1, 1.25, true],
  ];
  cols.forEach(([x, y, h, broken], i) => out.push(...column(x, y, P2, 0.34, h, broken, i + 1)));
  // fallen drums and rubble
  out.push(cyl(4.6, 4.95, 0.36, P2, P2 + 0.24, M.Marble), cyl(2.3, 4.95, 0.3, P2, P2 + 0.2, M.Marble));
  out.push(ell(2.85, 4.4, P2 + 0.16, 0.42, 0.26, 0.22, M.Marble, 1), ell(5.35, 4.3, P2 + 0.08, 0.2, 0.18, 0.12, M.Ruin, 2), ell(6.1, 5.4, P2 + 0.1, 0.3, 0.22, 0.16, M.Marble, 4));
  out.push(ell(0.45, 7.55, 0.1, 0.22, 0.18, 0.14, M.Ruin, 3), ell(7.7, 3.2, P1 + 0.08, 0.16, 0.14, 0.1, M.Ruin, 5), ell(6.6, 7.6, 0.08, 0.2, 0.16, 0.12, M.Marble, 6));
  // central dais with Arceus's golden cross-wheel around a floating crystal
  const cx = 4.0, cy = 3.55, zc = P2 + 1.85;
  out.push(cyl(cx, cy, 1.0, P2, P2 + 0.16, M.Marble), cyl(cx, cy, 0.72, P2 + 0.16, P2 + 0.32, M.Marble), cyl(cx, cy, 0.45, P2 + 0.32, P2 + 0.42, M.Gold));
  const dx = Math.SQRT1_2, dy = -Math.SQRT1_2;
  out.push(...vRing(cx, cy, zc, 0.78, dx, dy, 0.06, M.Gold, 18));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const p = (rr: number): [number, number, number] => [cx + dx * Math.cos(a) * rr, cy + dy * Math.cos(a) * rr, zc + Math.sin(a) * rr];
    out.push(beam(p(0.78), p(1.15), 0.065, M.Gold), ell(...p(0.78), 0.09, 0.09, 0.09, M.Crystal, 3));
  }
  out.push(...move(crystalParts(1.1), cx, cy, zc - 0.42));
  return out;
}

/** A blocky Regi guardian statue on a plinth (Regirock / Regice / Registeel), dotted face toward `face`. */
function regiStatue(x: number, y: number, z: number, mat: M, face: 1 | -1, s = 1.55): Parts {
  const out: Parts = [box(x - 0.3 * s, y - 0.3 * s, z, x + 0.3 * s, y + 0.3 * s, z + 0.14, M.TempleStone)];
  const b = z + 0.14;
  out.push(box(x - 0.2 * s, y - 0.17 * s, b + 0.16 * s, x + 0.2 * s, y + 0.17 * s, b + 0.66 * s, mat));
  out.push(box(x - 0.17 * s, y - 0.12 * s, b, x - 0.06 * s, y + 0.12 * s, b + 0.2 * s, mat), box(x + 0.06 * s, y - 0.12 * s, b, x + 0.17 * s, y + 0.12 * s, b + 0.2 * s, mat));
  out.push(box(x - 0.3 * s, y - 0.1 * s, b + 0.18 * s, x - 0.2 * s, y + 0.1 * s, b + 0.62 * s, mat), box(x + 0.2 * s, y - 0.1 * s, b + 0.18 * s, x + 0.3 * s, y + 0.1 * s, b + 0.62 * s, mat));
  out.push(ell(x, y, b + 0.76 * s, 0.15 * s, 0.13 * s, 0.12 * s, mat));
  // braille-like dots on the face side
  const fx = x + face * 0.15 * s, d = 0.022 * s;
  for (const [dy, dz] of [[-0.06, 0.04], [0, 0.04], [0.06, 0.04], [0, -0.03], [0, 0.11]]) out.push(box(fx - d, y + dy * s - d, b + (0.76 + dz) * s - d, fx + d, y + dy * s + d, b + (0.76 + dz) * s + d, M.StoneDark));
  return out;
}

/** Icicles hanging under an eave along the +y edge at y, from x0 to x1, at height z. */
function iciclesY(x0: number, x1: number, y: number, z: number): Parts {
  const out: Parts = [];
  for (let x = x0, i = 0; x < x1; x += 0.22, i++) out.push(cone(x, y, 0.01, 0.045, z - 0.14 - (i % 3) * 0.08, z, M.Glass));
  return out;
}
function iciclesX(y0: number, y1: number, x: number, z: number): Parts {
  const out: Parts = [];
  for (let y = y0, i = 0; y < y1; y += 0.22, i++) out.push(cone(x, y, 0.01, 0.045, z - 0.14 - ((i + 1) % 3) * 0.08, z, M.Glass));
  return out;
}

/** A wall torch on the +y face: an iron bracket and a burning head. */
function torchY(x: number, y: number, z: number): Parts {
  return [box(x - 0.03, y, z - 0.2, x + 0.03, y + 0.12, z - 0.14, M.Metal), cyl(x, y + 0.12, 0.05, z - 0.18, z, M.Metal), cone(x, y + 0.12, 0.06, 0.01, z, z + 0.22, M.Fire)];
}

/**
 * Regigigas's altar: the Snowpoint Temple. A heavy teal stone-block temple in two receding storeys
 * with grooved square pillars, a dark doorway with steps going down, wall torches, braille dots on the
 * lintel and icicles on the eaves; an avenue of Regi guardian statues leads to the door.
 */
function regigigasAltar(): Parts {
  const out: Parts = [box(0.15, 0.15, 0, 7.85, 7.85, 0.14, M.TempleStone, M.TempleStone)];
  const z = 0.14;
  // storey 1, storey 2, top block, with projecting cornices
  const L1 = 1.95, L2 = 3.15, L3 = 3.85;
  const F1 = 4.4, F2 = 4.0, F3 = 3.55; // front faces of the three storeys
  out.push(box(0.55, 0.45, z, 7.45, F1, L1, M.TempleStone), box(0.45, 0.35, L1, 7.55, F1 + 0.1, L1 + 0.2, M.StoneBlock));
  out.push(box(1.1, 0.75, L1 + 0.2, 6.9, F2, L2, M.TempleStone), box(1.0, 0.65, L2, 7.0, F2 + 0.1, L2 + 0.18, M.StoneBlock));
  out.push(box(1.7, 1.1, L2 + 0.18, 6.3, F3, L3, M.TempleStone), box(1.6, 1.0, L3, 6.4, F3 + 0.1, L3 + 0.14, M.StoneBlock));
  // grooved square pillars on the front and right faces (about 1.1 apart, two flanking the door)
  for (const x of [0.55, 1.65, 2.75, 5.25, 6.35, 7.45]) out.push(box(x - 0.18, F1 - 0.05, z, x + 0.18, F1 + 0.23, L1, M.TempleStone), box(x - 0.03, F1 + 0.22, z + 0.12, x + 0.03, F1 + 0.24, L1 - 0.1, M.StoneDark));
  for (const y of [0.55, 1.85, 3.15, F1 - 0.05]) out.push(box(7.4, y - 0.18, z, 7.63, y + 0.18, L1, M.TempleStone), box(7.62, y - 0.03, z + 0.12, 7.64, y + 0.03, L1 - 0.1, M.StoneDark));
  // doorway: a deep dark opening with steps going down, a thick frame and a dotted lintel
  const c = 4.0;
  out.push(box(c - 0.78, F1 - 0.01, z, c + 0.78, F1 + 0.02, 1.55, M.StoneDark));
  for (let i = 0; i < 4; i++) out.push(box(c - 0.7, F1 + 0.02 - i * 0.1, z + 0.02, c + 0.7, F1 + 0.02 - i * 0.1 + 0.02, z + 0.42 - i * 0.11, M.TempleStone));
  out.push(box(c - 1.05, F1 - 0.03, z, c - 0.78, F1 + 0.3, 1.7, M.StoneBlock), box(c + 0.78, F1 - 0.03, z, c + 1.05, F1 + 0.3, 1.7, M.StoneBlock));
  out.push(box(c - 1.15, F1 - 0.05, 1.55, c + 1.15, F1 + 0.33, 1.9, M.Unown));
  // wall torches on the two pillars beside the door
  out.push(...torchY(2.75, F1 + 0.23, 1.25), ...torchY(5.25, F1 + 0.23, 1.25));
  // upper storey: five slit windows and a big dotted panel (the sleeping giant's mark)
  for (const x of [2.4, 3.2, 4.0, 4.8, 5.6]) out.push(box(x - 0.09, F2 - 0.01, 2.4, x + 0.09, F2 + 0.02, 2.95, M.StoneDark));
  out.push(box(3.2, F3 - 0.01, 3.35, 4.8, F3 + 0.02, 3.7, M.Unown));
  // icicles on the eaves
  out.push(...iciclesY(0.6, 7.4, F1 + 0.1, L1), ...iciclesX(0.5, F1, 7.55, L1), ...iciclesY(1.1, 6.9, F2 + 0.1, L2), ...iciclesX(0.8, F2, 7.0, L2));
  // the avenue: a paved path and four Regi statues each side facing it
  out.push(box(3.25, F1 + 0.2, z, 4.75, 7.85, z + 0.02, M.StoneBlock, M.Paved));
  const mats = [M.Rock, M.Glass, M.Metal, M.Rock];
  for (let i = 0; i < 4; i++) {
    const y = 5.1 + i * 0.7;
    out.push(...regiStatue(2.35, y, z, mats[i], 1), ...regiStatue(5.65, y, z, mats[3 - i], -1));
  }
  return out;
}

function altar(variant: number): Parts {
  return variant === 1 ? arceusAltar() : regigigasAltar();
}

// ---------------------------------------------------------------- Mega Stone Mine

/**
 * Mega Stone Mine: a timber-framed shaft going down into the ground. The hole shows its stone inner
 * walls and darkness at the bottom; timber frames sink into it and rails run down into the dark. A
 * headframe with a winch wheel stands over it, with an ore bin, a small spoil heap, a cart and crystals.
 */
function mine(w: number, h: number): Parts {
  const out: Parts = [];
  const x0 = 0.75, x1 = 2.15, y0 = 0.45, y1 = 2.2, c = (x0 + x1) / 2;
  // the hole: stone inner walls (far and left sides, seen from the camera), then darkness
  out.push(box(x0, y0, 0, x1, y1, 0.01, M.StoneDark));
  out.push(box(x0, y0, 0.01, x1, y0 + 0.42, 0.02, M.StoneBlock), box(x0, y0, 0.01, x0 + 0.3, y1, 0.02, M.StoneBlock));
  out.push(box(x0 + 0.3, y0 + 0.42, 0.012, x1, y1, 0.022, M.StoneDark), box(x0 + 0.42, y0 + 0.5, 0.022, x1 - 0.08, y1 - 0.45, 0.03, M.Ash));
  // a low stone curb around the back and sides of the hole; the front is open where the rails go in
  out.push(box(x0 - 0.18, y0 - 0.18, 0, x1 + 0.18, y0, 0.14, M.StoneBlock), box(x0 - 0.18, y0, 0, x0, y1, 0.14, M.StoneBlock), box(x1, y0, 0, x1 + 0.18, y1, 0.14, M.StoneBlock));
  // timber frames sinking into the shaft: tall at the mouth, shorter and narrower going down
  const frames: [number, number, number][] = [[y1 - 0.05, 0.85, 0.55], [y1 - 0.55, 0.5, 0.46], [y1 - 1.0, 0.26, 0.38]];
  for (const [y, fh, hwid] of frames) {
    out.push(box(c - hwid - 0.06, y - 0.05, 0, c - hwid, y + 0.05, fh, M.Log), box(c + hwid, y - 0.05, 0, c + hwid + 0.06, y + 0.05, fh, M.Log));
    out.push(box(c - hwid - 0.1, y - 0.06, fh, c + hwid + 0.1, y + 0.06, fh + 0.08, M.Log));
  }
  // rails: on the ground in front, then down into the dark
  for (let y = y1 - 0.9; y < h - 0.1; y += 0.2) out.push(box(c - 0.26, y, 0.012, c + 0.26, y + 0.07, 0.035, y < y1 ? M.Timber : M.Plank));
  out.push(box(c - 0.2, y1 - 0.95, 0.035, c - 0.15, h - 0.1, 0.06, M.Metal), box(c + 0.15, y1 - 0.95, 0.035, c + 0.2, h - 0.1, 0.06, M.Metal));
  // headframe with a winch wheel over the shaft
  const hy = 1.3;
  out.push(beam([x0 - 0.1, hy - 0.35, 0], [c, hy, 2.0], 0.05, M.Timber), beam([x1 + 0.1, hy - 0.35, 0], [c, hy, 2.0], 0.05, M.Timber));
  out.push(beam([x0 - 0.1, hy + 0.35, 0], [c, hy, 2.0], 0.05, M.Timber), beam([x1 + 0.1, hy + 0.35, 0], [c, hy, 2.0], 0.05, M.Timber));
  out.push(discY(c, 1.78, 0.34, hy - 0.04, hy + 0.04, M.Plank, 16), discY(c, 1.78, 0.08, hy - 0.06, hy + 0.06, M.Metal), box(c - 0.006, hy - 0.006, 0.4, c + 0.006, hy + 0.006, 1.5, M.Rope));
  out.push(box(c - 0.1, hy - 0.1, 0.3, c + 0.1, hy + 0.1, 0.45, M.Metal));
  // ore bin, a small spoil heap, the cart with Mega Stones, crystals, a lamp
  out.push(box(2.45, 0.2, 0, 2.9, 0.75, 0.4, M.Plank), ...move(crystalParts(0.4), 2.68, 0.48, 0.4));
  out.push(ell(0.3, 0.45, 0, 0.32, 0.3, 0.26, M.Rock, 0), ell(0.45, 0.8, 0, 0.2, 0.2, 0.16, M.Rock, 2));
  out.push(box(c + 0.4, h - 0.55, 0.06, c + 0.9, h - 0.2, 0.32, M.Plank), cyl(c + 0.47, h - 0.17, 0.06, 0.0, 0.12, M.Metal), cyl(c + 0.83, h - 0.17, 0.06, 0.0, 0.12, M.Metal));
  out.push(...move(crystalParts(0.5), c + 0.65, h - 0.38, 0.32));
  out.push(...move(crystalParts(0.8), w - 0.35, 1.6, 0), ...move(crystalParts(0.55), 0.35, h - 0.45, 0));
  out.push(...ironLamp(x0 - 0.3, h - 0.35, 0.7));
  return out;
}

// ---------------------------------------------------------------- small buildings

/** Watchtower: a tall, thin lookout on four braced stilts, with a ladder, a cone shingle roof and a pennant. */
function watchtower(w: number, h: number): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2, r = 0.42, P = 2.3;
  const corners: [number, number][] = [[-r, -r], [r, -r], [-r, r], [r, r]];
  for (const [dx, dy] of corners) out.push(box(cx + dx - 0.05, cy + dy - 0.05, 0, cx + dx + 0.05, cy + dy + 0.05, P + 0.6, M.Log));
  out.push(beam([cx - r, cy + r + 0.06, 0.25], [cx + r, cy + r + 0.06, 1.25], 0.025, M.Timber), beam([cx + r + 0.06, cy - r, 0.25], [cx + r + 0.06, cy + r, 1.25], 0.025, M.Timber));
  out.push(beam([cx - r, cy + r + 0.06, 1.25], [cx + r, cy + r + 0.06, 2.2], 0.025, M.Timber), beam([cx + r + 0.06, cy - r, 1.25], [cx + r + 0.06, cy + r, 2.2], 0.025, M.Timber));
  out.push(box(cx - 0.58, cy - 0.58, P - 0.1, cx + 0.58, cy + 0.58, P, M.Plank));
  out.push(box(cx - 0.56, cy + 0.52, P, cx + 0.56, cy + 0.56, P + 0.3, M.Plank), box(cx + 0.52, cy - 0.56, P, cx + 0.56, cy + 0.56, P + 0.3, M.Plank));
  out.push(coneRoof(cx, cy, 0.82, P + 0.58, 0.95, M.Shingle), cyl(cx, cy, 0.02, P + 1.45, P + 1.85, M.Timber), { ...box(cx - 0.01, cy + 0.02, P + 1.6, cx + 0.015, cy + 0.36, P + 1.82, M.ClothRed), wave: [cy, cy + 0.36] });
  out.push(box(cx + 0.38, cy + 0.38, P + 0.3, cx + 0.5, cy + 0.5, P + 0.33, M.Metal), box(cx + 0.395, cy + 0.395, P + 0.33, cx + 0.485, cy + 0.485, P + 0.46, M.GlassLit), hip(cx + 0.37, cy + 0.37, cx + 0.51, cy + 0.51, P + 0.46, 0.07, M.Metal));
  const lx0 = cx - 0.15, lx1 = cx + 0.15, ly = cy + r + 0.14;
  out.push(box(lx0 - 0.025, ly - 0.02, 0, lx0 + 0.025, ly + 0.02, P, M.Timber), box(lx1 - 0.025, ly - 0.02, 0, lx1 + 0.025, ly + 0.02, P, M.Timber));
  for (let z = 0.2; z < P; z += 0.25) out.push(box(lx0, ly - 0.015, z, lx1, ly + 0.015, z + 0.03, M.Timber));
  return out;
}

/** Safe House: a shelter dug into a grass mound, with a round door, retaining wall and air vent. */
function safehouse(w: number, h: number): Parts {
  void h;
  const out: Parts = [];
  const c = w / 2;
  out.push(ell(c, 0.85, 0, 1.35, 0.85, 0.95, M.Sod, 0), ell(c - 0.95, 0.75, 0, 0.5, 0.5, 0.5, M.Sod, 1), ell(c + 0.95, 0.65, 0, 0.45, 0.45, 0.55, M.Sod, 2));
  out.push(box(c - 1.0, 1.42, 0, c + 1.0, 1.62, 0.62, M.StoneBlock));
  out.push(discY(c, 0.3, 0.33, 1.6, 1.65, M.StoneDark), discY(c, 0.29, 0.27, 1.64, 1.68, M.DoorWood), ell(c + 0.14, 1.69, 0.29, 0.025, 0.02, 0.025, M.Gold));
  out.push(discY(c + 0.68, 0.38, 0.12, 1.6, 1.66, M.Timber), discY(c + 0.68, 0.38, 0.085, 1.63, 1.675, M.GlassLit));
  out.push(cyl(c, 1.82, 0.13, 0, 0.03, M.StoneBlock, M.StoneBlock));
  out.push(cyl(c - 0.4, 0.55, 0.06, 0.7, 1.15, M.Metal), cyl(c - 0.4, 0.55, 0.1, 1.15, 1.2, M.Metal));
  out.push(...ironLamp(c - 0.75, 1.8, 0.6));
  return out;
}

/** Campfire: two small canvas tents, a stone and log ring, a pot on a tripod over the fire. */
function campfire(w: number, h: number): Parts {
  const out: Parts = [];
  const cx = w / 2 + 0.1, cy = h / 2 + 0.15;
  out.push(...tent(0.05, 0.05, 0.8, 0.95, 0.62, 'y'), ...tent(1.0, 0.08, 1.95, 0.72, 0.55, 'x'));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    out.push(ell(cx + Math.cos(a) * 0.28, cy + Math.sin(a) * 0.28, 0.04, 0.07, 0.07, 0.06, M.Rock, i));
  }
  out.push(cyl(cx, cy, 0.22, 0, 0.03, M.Ash));
  out.push(box(cx - 0.18, cy - 0.035, 0.03, cx + 0.18, cy + 0.035, 0.09, M.Log), box(cx - 0.035, cy - 0.18, 0.05, cx + 0.035, cy + 0.18, 0.11, M.Log));
  out.push(box(cx - 0.9, cy - 0.12, 0, cx - 0.55, cy + 0.32, 0.15, M.Log), box(cx - 0.25, cy + 0.5, 0, cx + 0.3, cy + 0.72, 0.15, M.Log));
  const top: [number, number, number] = [cx, cy, 0.78];
  for (const [dx, dy] of [[-0.3, -0.18], [0.3, -0.18], [0, 0.34]]) out.push(beam([cx + dx, cy + dy, 0], top, 0.02, M.Timber));
  out.push(box(cx - 0.006, cy - 0.006, 0.52, cx + 0.006, cy + 0.006, 0.78, M.Rope), ell(cx, cy, 0.44, 0.12, 0.12, 0.09, M.Metal));
  return out;
}

/** Stone converter: a beehive dome kiln with a glowing mouth and a tall chimney, bellows, and an open thatch lean-to with the anvil. */
function converter(): Parts {
  const out: Parts = [];
  const kx = 0.95, ky = 1.05;
  out.push(cyl(kx, ky, 0.8, 0, 0.32, M.StoneBlock), ...dome(kx, ky, 0.74, 0.32, 0.85, M.StoneBrick, 4));
  // glowing mouth on the +y side and a vent on the top
  out.push(box(kx - 0.24, ky + 0.62, 0.1, kx + 0.24, ky + 0.82, 0.42, M.StoneBlock), box(kx - 0.16, ky + 0.8, 0.12, kx + 0.16, ky + 0.83, 0.36, M.Fire));
  out.push(discY(kx, 0.42, 0.24, ky + 0.62, ky + 0.82, M.StoneBlock));
  out.push(cyl(kx, ky, 0.14, 1.12, 1.22, M.StoneDark));
  out.push(...chimney(0.25, 0.2, 0, 2.45));
  // bellows beside the kiln
  out.push(box(1.62, 1.55, 0, 1.78, 1.95, 0.22, M.Plank), ell(1.7, 1.75, 0.3, 0.1, 0.18, 0.08, M.Sack), beam([1.7, 1.55, 0.28], [1.5, 1.45, 0.3], 0.02, M.Metal));
  // lean-to on the right: posts, a thatch roof sloping to +x, anvil, barrel, crystal cart
  for (const [x, y] of [[1.95, 0.3], [1.95, 2.7], [2.85, 0.3], [2.85, 2.7]]) out.push(cyl(x, y, 0.045, 0, x < 2 ? 1.3 : 1.0, M.Log));
  out.push(shed(1.85, 0.2, 2.98, 2.8, 0.95, 1.33, M.Thatch, '+x'));
  out.push(cyl(2.4, 1.7, 0.16, 0, 0.3, M.Bark, M.Log), box(2.25, 1.63, 0.3, 2.55, 1.77, 0.36, M.Metal), box(2.2, 1.61, 0.36, 2.65, 1.79, 0.44, M.Metal));
  out.push(cyl(2.5, 0.85, 0.15, 0, 0.32, M.Plank, M.WaterPool));
  out.push(box(1.0, 2.35, 0.08, 1.6, 2.75, 0.3, M.Plank), cyl(1.1, 2.75, 0.08, 0, 0.16, M.Log), ...move(crystalParts(0.45), 1.3, 2.55, 0.3));
  out.push(ell(0.35, 2.55, 0.08, 0.2, 0.16, 0.14, M.Rock, 1), ell(0.6, 2.75, 0.06, 0.15, 0.13, 0.11, M.Rock, 2));
  return out;
}

// ---------------------------------------------------------------- construction stage

/** Cut the model at about 40 % of its height and add scaffolding, a foundation and materials. */
function underConstruction(parts: Parts, w: number, h: number): Parts {
  const top = topOf(parts);
  const cut = Math.max(0.35, Math.min(0.9, top * 0.4));
  const out: Parts = [box(0.15, 0.15, 0, w - 0.15, h - 0.15, 0.06, M.Cobble)];
  for (const p of parts) {
    switch (p.t) {
      case 'box':
        if (p.min[2] >= cut) break;
        out.push({ ...p, max: [p.max[0], p.max[1], Math.min(p.max[2], cut)], top: p.max[2] > cut ? M.Cobble : p.top });
        break;
      case 'cyl':
        if (p.z0 >= cut) break;
        out.push({ ...p, z1: Math.min(p.z1, cut) });
        break;
      case 'cone': {
        if (p.z0 >= cut) break;
        const z1 = Math.min(p.z1, cut);
        const r1 = p.r0 + ((p.r1 - p.r0) * (z1 - p.z0)) / (p.z1 - p.z0);
        out.push({ ...p, z1, r1 });
        break;
      }
      case 'ell':
        if (p.c[2] - p.r[2] * 0.5 < cut && p.mat !== M.Crystal) out.push(p);
        break;
      default:
        break; // roofs and other polyhedra come later
    }
  }
  // scaffolding around the front and right sides
  const sh = cut + 0.75;
  const posts: [number, number][] = [];
  for (let i = 0; i <= Math.max(2, Math.round(w / 0.9)); i++) posts.push([0.1 + ((w - 0.2) * i) / Math.max(2, Math.round(w / 0.9)), h - 0.08]);
  for (let i = 0; i < Math.max(2, Math.round(h / 0.9)); i++) posts.push([w - 0.08, 0.1 + ((h - 0.2) * i) / Math.max(2, Math.round(h / 0.9))]);
  for (const [x, y] of posts) out.push(box(x - 0.025, y - 0.025, 0, x + 0.025, y + 0.025, sh, M.Scaffold));
  for (const z of [cut * 0.5 + 0.05, sh - 0.05]) {
    out.push(box(0.1, h - 0.13, z - 0.03, w - 0.05, h - 0.03, z, M.Scaffold));
    out.push(box(w - 0.13, 0.1, z - 0.03, w - 0.03, h - 0.05, z, M.Scaffold));
  }
  // materials: a pile of stone blocks, logs, roof tiles and a crate
  out.push(box(0.25, h - 0.55, 0, 0.55, h - 0.3, 0.14, M.StoneBlock), box(0.3, h - 0.5, 0.14, 0.5, h - 0.33, 0.26, M.StoneBlock));
  out.push(box(w - 0.7, 0.25, 0, w - 0.3, 0.33, 0.08, M.Log), box(w - 0.7, 0.35, 0, w - 0.3, 0.43, 0.08, M.Log), box(w - 0.68, 0.3, 0.08, w - 0.32, 0.38, 0.16, M.Log));
  out.push(box(0.65, h - 0.5, 0, 0.95, h - 0.3, 0.12, M.Shingle), crate(1.0, h - 0.48, 0.18));
  return out;
}

// ---------------------------------------------------------------- entry points

export function buildingModel(b: BuildingSpec): Prim[] {
  const { w, h } = b;
  let parts: Parts;
  switch (b.kind) {
    case 'command': parts = command(b.tier); break;
    case 'center': parts = center(w); break;
    case 'storehouse': parts = storehouse(); break;
    case 'training': parts = training(w, h); break;
    case 'lab': parts = lab(); break;
    case 'altar': parts = altar(b.variant); break;
    case 'mine': parts = mine(w, h); break;
    case 'watchtower': parts = watchtower(w, h); break;
    case 'safehouse': parts = safehouse(w, h); break;
    case 'campfire': parts = campfire(w, h); break;
    case 'converter': parts = converter(); break;
  }
  let full = b.construction ? underConstruction(parts, w, h) : parts;
  // team colour: the models are made with blue cloth (the player's colour)
  const cloth = TEAM_CLOTH[b.team] ?? M.ClothBlue;
  if (cloth !== M.ClothBlue) full = full.map((p) => (p.mat === M.ClothBlue ? { ...p, mat: cloth } : p));
  const A = CONFIG.art.buildings;
  return stretchUp(full, A.height, A.keepBelow, RIGID);
}

/** Cloth material per team (flags, banners, awnings, tents). */
const TEAM_CLOTH = [M.ClothBlue, M.ClothRed];

/** Decals, lamps, crystals and trims: moved up with the building but never stretched. */
const RIGID = new Set<M>([M.PokeBall, M.SignP, M.SignM, M.Unown, M.Lamp, M.Crystal, M.Gold, M.Fire, M.GlassLit]);

/** Height of the solid block used for the building's ground shadow. */
export function buildingHeight(b: BuildingSpec): number {
  // the altars are mostly open: shadow the Arceus platform and the Snowpoint Temple's lower mass only
  if (b.kind === 'altar' && !b.construction) return (b.variant === 1 ? 0.8 : 1.7) * CONFIG.art.buildings.height;
  return Math.min(CONFIG.art.buildings.maxShadowHeight, topOf(buildingModel(b)));
}
