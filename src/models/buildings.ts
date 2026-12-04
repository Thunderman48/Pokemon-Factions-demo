// Building models, in an old Hisui style (Pokémon Legends: Arceus, Jubilife Village): white plaster
// and dark timber, dark kawara roof tiles, canvas camp tents, paper lanterns. Each building has
// its own silhouette. The Mega Stone Mine keeps its timber mine-mouth design. Command Center
// tiers 1–6 and a generated under-construction stage. Shared by all art styles (each style colours
// the materials its own way).
//
// Footprint is [0, w] × [0, h] tiles, z up. The camera sees the +x side (screen lower right) and
// the +y side (screen lower left), so doors, windows and signs go on those faces.
import { M } from '../render/materials';
import type { Prim } from '../render/trace';
import type { BuildingSpec } from '../packs/types';
import {
  beam, box, crate, cyl, discY, doorY, ell, fence, gable, hip, move, onSlope, sack, shed, thinGable, topOf, windowX, windowY,
} from './parts';

type Parts = Prim[];

// ---------------------------------------------------------------- building blocks

/**
 * A Hisui house: walls, a plaster gable triangle under a thin tiled roof, a ridge cap with raised
 * end tiles, and an optional dark timber frame on the visible faces.
 */
function house(
  x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number,
  o: { wall?: M; roof?: M; axis?: 'x' | 'y'; ov?: number; ovEnd?: number; frame?: boolean; base?: number } = {},
): Parts {
  const wall = o.wall ?? M.PlasterWhite, roof = o.roof ?? M.RoofTile, axis = o.axis ?? 'x';
  const out: Parts = [];
  const base = o.base ?? 0;
  if (base > 0) out.push(box(x0 - 0.05, y0 - 0.05, 0, x1 + 0.05, y1 + 0.05, base, M.StoneBlock));
  out.push(box(x0, y0, base, x1, y1, wallH, wall), gable(x0, y0, x1, y1, wallH, rise, wall, axis));
  const r = thinGable(x0, y0, x1, y1, wallH, rise, roof, axis, o.ov ?? 0.18, o.ovEnd ?? 0.12);
  out.push(...r.parts, ...ridge(x0, y0, x1, y1, r.top, axis, o.ovEnd ?? 0.12));
  if (o.frame !== false) {
    out.push(...timber(x0, y0, x1, y1, base, wallH));
    // king post on the visible gable end
    if (axis === 'y') out.push(box((x0 + x1) / 2 - 0.03, y1 - 0.015, wallH, (x0 + x1) / 2 + 0.03, y1 + 0.02, wallH + rise * 0.78, M.Timber));
    else out.push(box(x1 - 0.015, (y0 + y1) / 2 - 0.03, wallH, x1 + 0.02, (y0 + y1) / 2 + 0.03, wallH + rise * 0.78, M.Timber));
  }
  return out;
}

/** Ridge cap along the roof top with raised end tiles (onigawara). */
function ridge(x0: number, y0: number, x1: number, y1: number, top: number, axis: 'x' | 'y', ovEnd: number): Parts {
  const t = 0.055;
  if (axis === 'x') {
    const yc = (y0 + y1) / 2, a = x0 - ovEnd, b = x1 + ovEnd;
    return [box(a, yc - t, top - 0.07, b, yc + t, top + 0.04, M.RoofTile), box(a - 0.02, yc - t - 0.01, top - 0.07, a + 0.09, yc + t + 0.01, top + 0.12, M.RoofTile), box(b - 0.09, yc - t - 0.01, top - 0.07, b + 0.02, yc + t + 0.01, top + 0.12, M.RoofTile)];
  }
  const xc = (x0 + x1) / 2, a = y0 - ovEnd, b = y1 + ovEnd;
  return [box(xc - t, a, top - 0.07, xc + t, b, top + 0.04, M.RoofTile), box(xc - t - 0.01, a - 0.02, top - 0.07, xc + t + 0.01, a + 0.09, top + 0.12, M.RoofTile), box(xc - t - 0.01, b - 0.09, top - 0.07, xc + t + 0.01, b + 0.02, top + 0.12, M.RoofTile)];
}

/** Hipped tile roof over walls, with a ridge cap on its top line. */
function hipRoof(x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number, ov = 0.2): Parts {
  const X0 = x0 - ov, Y0 = y0 - ov, X1 = x1 + ov, Y1 = y1 + ov;
  const h = Math.min(X1 - X0, Y1 - Y0) / 2;
  const k = rise / Math.min(x1 - x0, y1 - y0) * 2;
  const zb = wallH - ov * k;
  const top = zb + h * k;
  const out: Parts = [hip(X0, Y0, X1, Y1, zb, h * k, M.RoofTile)];
  const t = 0.055;
  if (X1 - X0 > Y1 - Y0 + 0.05) out.push(box(X0 + h, (Y0 + Y1) / 2 - t, top - 0.07, X1 - h, (Y0 + Y1) / 2 + t, top + 0.04, M.RoofTile));
  else if (Y1 - Y0 > X1 - X0 + 0.05) out.push(box((X0 + X1) / 2 - t, Y0 + h, top - 0.07, (X0 + X1) / 2 + t, Y1 - h, top + 0.04, M.RoofTile));
  return out;
}

/** Dark timber framing on the two visible faces (+y and +x) of a wall box. */
function timber(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: M = M.Timber): Parts {
  const out: Parts = [];
  const t = 0.05, p = 0.022;
  const posts = (a0: number, a1: number) => {
    const n = Math.max(1, Math.round((a1 - a0) / 0.7));
    return Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);
  };
  for (const x of posts(x0, x1)) out.push(box(x - t / 2, y1 - p, z0, x + t / 2, y1 + p, z1, mat));
  for (const y of posts(y0, y1)) out.push(box(x1 - p, y - t / 2, z0, x1 + p, y + t / 2, z1, mat));
  for (const z of [z0 + 0.02, z1 - 0.03]) {
    out.push(box(x0, y1 - p, z - t / 2, x1, y1 + p, z + t / 2, mat));
    out.push(box(x1 - p, y0, z - t / 2, x1 + p, y1, z + t / 2, mat));
  }
  return out;
}

function windowsY(x0: number, x1: number, y: number, z: number, ww: number, wh: number, n: number, glass = M.Glass, frame = M.Timber): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) {
    const c = x0 + ((x1 - x0) * (i + 0.5)) / n;
    out.push(...windowY(c - ww / 2, y, z, ww, wh, glass, frame));
  }
  return out;
}
function windowsX(y0: number, y1: number, x: number, z: number, ww: number, wh: number, n: number, glass = M.Glass, frame = M.Timber): Parts {
  const out: Parts = [];
  for (let i = 0; i < n; i++) {
    const c = y0 + ((y1 - y0) * (i + 0.5)) / n;
    out.push(...windowX(x, c - ww / 2, z, ww, wh, glass, frame));
  }
  return out;
}

function chimney(x: number, y: number, z0: number, z1: number, mat = M.StoneBrick): Parts {
  return [box(x, y, z0, x + 0.2, y + 0.2, z1, mat), box(x - 0.02, y - 0.02, z1, x + 0.22, y + 0.22, z1 + 0.05, M.StoneDark)];
}

/** Paper lantern (glows) with dark caps, hanging with its centre at z. */
function lantern(x: number, y: number, z: number, s = 1): Parts {
  return [
    box(x - 0.05 * s, y - 0.05 * s, z + 0.1 * s, x + 0.05 * s, y + 0.05 * s, z + 0.13 * s, M.Timber),
    ell(x, y, z, 0.075 * s, 0.075 * s, 0.11 * s, M.PaperLantern),
    box(x - 0.045 * s, y - 0.045 * s, z - 0.13 * s, x + 0.045 * s, y + 0.045 * s, z - 0.1 * s, M.Timber),
  ];
}
/** A lantern on a post. */
function lampPost(x: number, y: number, h: number): Parts {
  return [box(x - 0.03, y - 0.03, 0, x + 0.03, y + 0.03, h, M.Timber), box(x - 0.06, y - 0.06, h, x + 0.06, y + 0.06, h + 0.03, M.Timber), ...lantern(x, y, h + 0.15)];
}
/** Stone lantern (tōrō). */
function stoneLantern(x: number, y: number): Parts {
  return [
    box(x - 0.1, y - 0.1, 0, x + 0.1, y + 0.1, 0.08, M.StoneBlock), box(x - 0.04, y - 0.04, 0.08, x + 0.04, y + 0.04, 0.36, M.StoneBlock),
    box(x - 0.09, y - 0.09, 0.36, x + 0.09, y + 0.09, 0.5, M.StoneBlock, M.StoneBlock), box(x - 0.05, y - 0.05, 0.38, x + 0.05, y + 0.095, 0.48, M.PaperLantern),
    hip(x - 0.14, y - 0.14, x + 0.14, y + 0.14, 0.5, 0.14, M.StoneBlock),
  ];
}

/** Doorway curtain (noren) in strips, hanging from zTop on the +y wall at y. */
function noren(x0: number, x1: number, y: number, zTop: number, drop: number, mat: M, n = 3): Parts {
  const out: Parts = [];
  const sw = (x1 - x0) / n;
  for (let i = 0; i < n; i++) out.push(box(x0 + i * sw + 0.008, y, zTop - drop, x0 + (i + 1) * sw - 0.008, y + 0.025, zTop, mat));
  return out;
}

/** A tall pole with a cloth flag facing +x, optionally with a Poké Ball crest. */
function flag(x: number, y: number, h: number, cloth: M, crest = true): Parts {
  const out: Parts = [cyl(x, y, 0.035, 0, h, M.Timber), ell(x, y, h + 0.03, 0.05, 0.05, 0.05, M.Gold)];
  const z0 = h - 0.62, z1 = h - 0.06, ya = y + 0.04, yb = y + 0.62;
  out.push(box(x - 0.012, ya, z0, x + 0.018, yb, z1, cloth));
  if (crest) out.push(emblemX(x + 0.018, (ya + yb) / 2, (z0 + z1) / 2, 0.3));
  return out;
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

// ---------------------------------------------------------------- Command Center

/** Tier 1: a Galaxy-style base camp: a big wall tent, two small tents, supplies, a flag. */
function baseCamp(): Parts {
  const out: Parts = [box(0.6, 2.8, 0, 4.4, 4.5, 0.015, M.Sand)];
  // command tent (wall tent), its gable end with the door faces the camera
  const x0 = 0.9, y0 = 0.5, x1 = 3.1, y1 = 2.6, c = (x0 + x1) / 2;
  out.push(box(x0, y0, 0, x1, y1, 0.55, M.Canvas));
  out.push(gable(x0 - 0.12, y0 - 0.06, x1 + 0.12, y1 + 0.08, 0.45, 0.85, M.Canvas, 'y'));
  out.push(box(x0 - 0.004, y0, 0.36, x1 + 0.004, y1 + 0.004, 0.44, M.ClothBlue));
  out.push(box(c - 0.28, y1 + 0.075, 0, c + 0.28, y1 + 0.095, 0.62, M.StoneDark));
  out.push(box(c - 0.36, y1 + 0.08, 0, c - 0.26, y1 + 0.12, 0.64, M.Canvas), box(c + 0.26, y1 + 0.08, 0, c + 0.36, y1 + 0.12, 0.64, M.Canvas));
  out.push(emblemY(c, y1 + 0.1, 0.8, 0.26));
  out.push(cyl(c, y1 + 0.12, 0.025, 1.1, 1.5, M.Timber));
  // small tents
  out.push(...tent(0.25, 3.0, 1.15, 4.35, 0.8, 'y'), ...tent(3.45, 3.2, 4.7, 4.1, 0.75, 'x'));
  // supplies, bench, lantern, flag
  out.push(...crates(3.4, 0.55), sack(3.55, 1.25), sack(3.8, 1.3), sack(3.66, 1.45, 0.16));
  out.push(box(1.7, 3.55, 0, 2.9, 3.75, 0.16, M.Log), box(1.9, 4.05, 0, 2.9, 4.25, 0.16, M.Log));
  out.push(...lampPost(3.3, 2.85, 0.75));
  out.push(...flag(4.35, 0.6, 2.4, M.ClothBlue));
  return out;
}

/** Tier 2: a timber hall with a tiled gable roof, a lean-to woodshed and a fenced yard. */
function timberHall(): Parts {
  const x0 = 0.4, y0 = 0.4, x1 = 3.6, y1 = 2.4, c = (x0 + x1) / 2;
  const out: Parts = house(x0, y0, x1, y1, 1.0, 0.8, { axis: 'x', ov: 0.2, base: 0.2 });
  out.push(...doorY(c - 0.3, y1, 0.6, 0.72));
  out.push(...noren(c - 0.3, c + 0.3, y1 + 0.04, 0.72, 0.24, M.ClothBlue));
  out.push(...windowsY(x0 + 0.2, c - 0.45, y1, 0.42, 0.3, 0.28, 2), ...windowsY(c + 0.45, x1 - 0.2, y1, 0.42, 0.3, 0.28, 2));
  out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.42, 0.3, 0.28, 2));
  // woodshed lean-to on the right
  for (const [x, y] of [[4.5, 0.6], [4.5, 2.2]]) out.push(box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, 0.6, M.Timber));
  out.push(shed(x1 + 0.02, 0.5, 4.65, 2.3, 0.58, 0.82, M.RoofTile, '+x'));
  for (let i = 0; i < 3; i++) out.push(box(3.75, 0.8 + i * 0.12, 0, 4.4, 0.9 + i * 0.12, 0.1 + (i % 2) * 0.1, M.Log), box(3.75, 1.4 + i * 0.12, 0, 4.4, 1.5 + i * 0.12, 0.12, M.Log));
  // yard fence with a gate gap, water trough, crates, flag
  out.push(...fence(0.2, 4.75, 2.0, 4.75), ...fence(3.0, 4.75, 4.8, 4.75), ...fence(4.8, 2.75, 4.8, 4.75), ...fence(0.2, 2.75, 0.2, 4.75));
  out.push(box(1.93, 4.68, 0, 2.07, 4.82, 0.6, M.Log), box(2.93, 4.68, 0, 3.07, 4.82, 0.6, M.Log));
  out.push(box(3.6, 3.2, 0, 4.4, 3.5, 0.24, M.Plank, M.WaterPool));
  out.push(...crates(0.6, 3.0), sack(1.3, 3.2), sack(1.5, 3.3));
  out.push(...lampPost(1.75, 2.85, 0.8), ...lampPost(3.25, 2.85, 0.8));
  out.push(...flag(0.25, 0.3, 2.5, M.ClothBlue));
  return out;
}

/** A two-storey lodge: plaster and timber, a hipped tile roof, a front veranda and a pent roof. */
function lodge(x0: number, y0: number, x1: number, y1: number): Parts {
  const H = 1.85, c = (x0 + x1) / 2;
  const out: Parts = [box(x0 - 0.05, y0 - 0.05, 0, x1 + 0.05, y1 + 0.05, 0.2, M.StoneBlock), box(x0, y0, 0.2, x1, y1, H, M.PlasterWhite)];
  out.push(...timber(x0, y0, x1, y1, 0.2, H), box(x0, y1 - 0.022, 1.05, x1, y1 + 0.022, 1.1, M.Timber), box(x1 - 0.022, y0, 1.05, x1 + 0.022, y1, 1.1, M.Timber));
  out.push(...hipRoof(x0, y0, x1, y1, H, 0.75, 0.24));
  // upper floor windows
  out.push(...windowsY(x0 + 0.25, x1 - 0.25, y1, 1.28, 0.3, 0.34, 4), ...windowsX(y0 + 0.25, y1 - 0.25, x1, 1.28, 0.3, 0.34, 3));
  // pent roof on the +x side between the storeys
  out.push(shed(x1 + 0.005, y0 - 0.12, x1 + 0.42, y1 - 0.005, 0.96, 1.16, M.RoofTile, '+x'));
  // ground floor: door, windows, veranda with a deck, posts and a pent roof
  out.push(...doorY(c - 0.3, y1, 0.6, 0.75), ...noren(c - 0.3, c + 0.3, y1 + 0.04, 0.75, 0.24, M.ClothBlue));
  out.push(...windowsY(x0 + 0.2, c - 0.5, y1, 0.42, 0.34, 0.3, 1), ...windowsY(c + 0.5, x1 - 0.2, y1, 0.42, 0.34, 0.3, 1));
  out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.42, 0.3, 0.3, 2));
  out.push(box(x0, y1, 0, x1 + 0.42, y1 + 0.6, 0.14, M.Plank));
  const n = Math.max(2, Math.round((x1 - x0) / 0.85));
  for (let i = 0; i <= n; i++) {
    const x = x0 + 0.06 + ((x1 - x0 - 0.12) * i) / n;
    out.push(box(x - 0.035, y1 + 0.5, 0.14, x + 0.035, y1 + 0.57, 0.92, M.Timber));
  }
  out.push(shed(x0 - 0.12, y1 + 0.005, x1 + 0.42, y1 + 0.7, 0.9, 1.14, M.RoofTile, '+y'));
  out.push(...lantern(x0 + 0.5, y1 + 0.53, 0.7), ...lantern(x1 - 0.5, y1 + 0.53, 0.7));
  return out;
}

/** A plaster wall with a small tile cap, from (x0, y0) to (x1, y1) (axis-aligned). */
function capWall(x0: number, y0: number, x1: number, y1: number, h: number): Parts {
  const alongX = x1 - x0 > y1 - y0;
  return [
    box(x0, y0, 0, x1, y1, 0.18, M.StoneBlock), box(x0, y0, 0.18, x1, y1, h, M.PlasterWhite),
    gable(x0 - (alongX ? 0 : 0.06), y0 - (alongX ? 0.06 : 0), x1 + (alongX ? 0 : 0.06), y1 + (alongX ? 0.06 : 0), h, 0.12, M.RoofTile, alongX ? 'x' : 'y'),
  ];
}

/** Roofed gatehouse (yakuimon) between x0 and x1 at the front edge y. */
function gatehouse(x0: number, x1: number, y: number, crest: boolean): Parts {
  const c = (x0 + x1) / 2;
  const out: Parts = [];
  for (const x of [x0, x1]) out.push(box(x - 0.09, y - 0.09, 0, x + 0.09, y + 0.09, 1.15, M.Timber));
  out.push(box(x0 - 0.12, y - 0.07, 1.0, x1 + 0.12, y + 0.07, 1.12, M.Timber));
  const r = thinGable(x0 - 0.05, y - 0.12, x1 + 0.05, y + 0.12, 1.15, 0.12, M.RoofTile, 'x', 0.22, 0.16, 0.06);
  out.push(...r.parts, ...ridge(x0 - 0.05, y - 0.12, x1 + 0.05, y + 0.12, r.top, 'x', 0.16));
  if (crest) out.push(emblemY(c, y + 0.08, 0.78, 0.22));
  return out;
}

/** Tier 3: the lodge. Tier 4: a smaller lodge, a side wing and a walled front yard with a gatehouse. */
function lodgeTier(tier: number): Parts {
  if (tier === 3) {
    const out = lodge(0.4, 0.4, 3.6, 2.9);
    out.push(...crates(4.2, 0.5), ...flag(4.55, 1.6, 2.7, M.ClothBlue));
    out.push(...stoneLantern(0.5, 4.3), ...stoneLantern(3.5, 4.3));
    return out;
  }
  const out = lodge(0.35, 0.3, 2.85, 2.35);
  // side wing (ridge along y, gable end facing the yard)
  out.push(...house(3.45, 0.35, 4.65, 3.1, 0.95, 0.6, { axis: 'y', ov: 0.16, base: 0.15 }));
  out.push(...windowsX(0.6, 2.9, 4.65, 0.4, 0.28, 0.3, 3), ...doorY(3.85, 3.1, 0.4, 0.62));
  // walled yard and gatehouse
  out.push(...capWall(0.15, 4.5, 1.7, 4.68, 0.6), ...capWall(3.3, 4.5, 4.85, 4.68, 0.6), ...capWall(4.67, 3.35, 4.85, 4.5, 0.6));
  out.push(...gatehouse(1.75, 3.25, 4.59, true));
  out.push(...stoneLantern(1.4, 3.9), ...stoneLantern(3.6, 3.9));
  out.push(...flag(0.2, 2.9, 2.9, M.ClothBlue));
  return out;
}

/** Tiers 5–6: Galaxy-HQ-style hall with a clock tower (tier 6: taller, with a Mega Stone beacon). */
function headquarters(tier: number): Parts {
  const out: Parts = [];
  const x0 = 0.3, y0 = 0.35, x1 = 4.7, y1 = 3.4, H = 1.25, c = (x0 + x1) / 2;
  out.push(box(x0 - 0.06, y0 - 0.06, 0, x1 + 0.06, y1 + 0.06, 0.24, M.StoneBlock), box(x0, y0, 0.24, x1, y1, H, M.PlasterWhite));
  out.push(...timber(x0, y0, x1, y1, 0.24, H));
  out.push(...hipRoof(x0, y0, x1, y1, H, 0.5, 0.22));
  out.push(...windowsY(x0 + 0.2, c - 0.75, y1, 0.55, 0.3, 0.38, 3), ...windowsY(c + 0.75, x1 - 0.2, y1, 0.55, 0.3, 0.38, 3));
  out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.55, 0.3, 0.38, 4));
  // clock tower at the back
  const TH = tier >= 6 ? 3.35 : 2.85;
  const tx0 = c - 0.65, tx1 = c + 0.65, ty0 = 0.6, ty1 = 1.9;
  out.push(box(tx0, ty0, H, tx1, ty1, TH, M.PlasterWhite), ...timber(tx0, ty0, tx1, ty1, H + 0.35, TH));
  const ringAt = (z: number, ov: number) => [
    shed(tx0 - ov, ty1 + 0.005, tx1 + ov, ty1 + ov, z, z + 0.2, M.RoofTile, '+y'),
    shed(tx1 + 0.005, ty0 - ov, tx1 + ov, ty1 + 0.004, z, z + 0.2, M.RoofTile, '+x'),
    shed(tx0 - ov, ty0 - ov, tx1 + ov, ty0 - 0.005, z, z + 0.2, M.RoofTile, '-y'),
    shed(tx0 - ov, ty0 - 0.004, tx0 - 0.005, ty1 + 0.004, z, z + 0.2, M.RoofTile, '-x'),
  ];
  out.push(...ringAt(TH - 1.05, 0.28));
  if (tier >= 6) out.push(...ringAt(TH - 1.95, 0.3));
  // clock face on the front
  const zc = TH - 0.45;
  out.push(box(c - 0.3, ty1 - 0.01, zc - 0.3, c + 0.3, ty1 + 0.035, zc + 0.3, M.Gold), box(c - 0.24, ty1 + 0.03, zc - 0.24, c + 0.24, ty1 + 0.05, zc + 0.24, M.PlasterWhite));
  out.push(box(c - 0.02, ty1 + 0.05, zc - 0.02, c + 0.02, ty1 + 0.065, zc + 0.18, M.StoneDark), box(c - 0.02, ty1 + 0.05, zc - 0.02, c + 0.15, ty1 + 0.065, zc + 0.02, M.StoneDark));
  out.push(...windowsX(ty0 + 0.35, ty1 - 0.35, tx1, TH - 0.65, 0.22, 0.38, 1, M.GlassLit));
  // tower roof
  if (tier >= 6) {
    const R = 0.22;
    out.push({ t: 'poly', mat: M.RoofTile, planes: [...(hip(tx0 - R, ty0 - R, tx1 + R, ty1 + R, TH, 0.75, M.RoofTile) as Extract<Prim, { t: 'poly' }>).planes, [0, 0, 1, TH + 0.5]] });
    out.push(cyl(c, (ty0 + ty1) / 2, 0.3, TH + 0.5, TH + 0.62, M.Gold), ...move(crystalParts(0.95), c, (ty0 + ty1) / 2, TH + 0.62));
  } else {
    out.push(hip(tx0 - 0.22, ty0 - 0.22, tx1 + 0.22, ty1 + 0.22, TH, 0.75, M.RoofTile), cyl(c, (ty0 + ty1) / 2, 0.03, TH + 0.6, TH + 1.0, M.Gold), ell(c, (ty0 + ty1) / 2, TH + 1.0, 0.06, 0.06, 0.06, M.Gold));
  }
  // entrance porch with a crest on its gable
  const px0 = c - 0.62, px1 = c + 0.62, py1 = y1 + 0.72;
  for (const x of [px0 + 0.06, px1 - 0.06]) out.push(box(x - 0.05, py1 - 0.12, 0, x + 0.05, py1 - 0.02, 0.98, M.Timber));
  out.push(box(px0, y1, 0, px1, py1, 0.1, M.StoneBlock));
  out.push(gable(px0 + 0.04, y1 + 0.004, px1 - 0.04, py1 - 0.06, 0.98, 0.42, M.PlasterWhite, 'y'));
  const pr = thinGable(px0 + 0.04, y1 + 0.004, px1 - 0.04, py1 - 0.06, 0.98, 0.42, M.RoofTile, 'y', 0.14, 0.08);
  out.push(...pr.parts, ...ridge(px0 + 0.04, y1, px1 - 0.04, py1 - 0.06, pr.top, 'y', 0.08));
  out.push(emblemY(c, py1 - 0.06, 1.04, 0.24));
  out.push(...doorY(c - 0.3, y1, 0.6, 0.78, M.DoorWood), ...noren(c - 0.3, c + 0.3, y1 + 0.04, 0.78, 0.22, M.ClothBlue));
  out.push(...lantern(px0 + 0.06, py1 - 0.07, 0.78), ...lantern(px1 - 0.06, py1 - 0.07, 0.78));
  out.push(...flag(0.15, 4.65, tier >= 6 ? 2.6 : 2.2, M.ClothBlue), ...flag(4.85, 3.7, tier >= 6 ? 2.6 : 2.2, M.ClothBlue));
  if (tier >= 6) out.push(...stoneLantern(1.1, 4.4), ...stoneLantern(3.9, 4.4), ...flag(4.85, 0.25, 2.6, M.ClothBlue), ...flag(0.15, 2.9, 2.6, M.ClothBlue));
  return out;
}

function command(tier: number): Parts {
  if (tier <= 1) return baseCamp();
  if (tier === 2) return timberHall();
  if (tier <= 4) return lodgeTier(tier);
  return headquarters(tier);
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

/** Pokémon Center: a low, wide wooden healing lodge under a big red-tiled roof, with a deck. */
function center(w: number): Parts {
  const x0 = 0.3, y0 = 0.3, x1 = w - 0.3, y1 = 1.85, c = (x0 + x1) / 2;
  const out: Parts = house(x0, y0, x1, y1, 1.1, 0.62, { wall: M.Plank, roof: M.RoofRed, axis: 'x', ov: 0.5, ovEnd: 0.25, base: 0.14 });
  // deck (engawa) under the front eave, with posts
  out.push(box(x0 - 0.1, y1, 0, x1 + 0.1, y1 + 0.42, 0.14, M.Plank));
  for (const x of [x0 + 0.05, c - 0.55, c + 0.55, x1 - 0.05]) out.push(box(x - 0.035, y1 + 0.36, 0.14, x + 0.035, y1 + 0.42, 0.84, M.Timber));
  // doorway with a red noren carrying a Poké Ball, lanterns either side
  out.push(box(c - 0.34, y1 - 0.01, 0.14, c + 0.34, y1 + 0.02, 0.82, M.StoneDark));
  out.push(...noren(c - 0.34, c + 0.34, y1 + 0.025, 0.82, 0.34, M.ClothRed, 3), emblemY(c, y1 + 0.055, 0.5, 0.22));
  out.push(...lantern(c - 0.55, y1 + 0.39, 0.66), ...lantern(c + 0.55, y1 + 0.39, 0.66));
  out.push(...windowsY(x0 + 0.25, c - 0.6, y1, 0.42, 0.36, 0.3, 2, M.GlassLit), ...windowsY(c + 0.6, x1 - 0.25, y1, 0.42, 0.36, 0.3, 2, M.GlassLit));
  out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.42, 0.36, 0.3, 2, M.GlassLit));
  // bench, water barrel and herb planter outside
  out.push(box(x1 - 1.0, 2.5, 0, x1 - 0.35, 2.68, 0.2, M.Plank));
  out.push(cyl(w - 0.17, 2.55, 0.14, 0, 0.32, M.Plank, M.WaterPool), cyl(w - 0.17, 2.55, 0.145, 0.06, 0.09, M.Metal), cyl(w - 0.17, 2.55, 0.145, 0.23, 0.26, M.Metal));
  out.push(box(x0 + 0.1, 2.45, 0, x0 + 0.8, 2.75, 0.16, M.Plank, M.Sod), ell(x0 + 0.3, 2.6, 0.2, 0.12, 0.1, 0.1, M.Leaves, 1), ell(x0 + 0.6, 2.6, 0.19, 0.11, 0.1, 0.09, M.Leaves, 2));
  return out;
}

/** Storehouse: a kura with thick white walls on a stone base, a heavy tile roof, crest on the gable. */
function storehouse(): Parts {
  const x0 = 0.45, y0 = 0.35, x1 = 2.25, y1 = 2.3, c = (x0 + x1) / 2;
  const out: Parts = [box(x0 - 0.08, y0 - 0.08, 0, x1 + 0.08, y1 + 0.08, 0.32, M.StoneBlock)];
  out.push(box(x0 - 0.015, y0 - 0.015, 0.32, x1 + 0.015, y1 + 0.015, 0.7, M.StoneDark));
  out.push(...house(x0, y0, x1, y1, 1.6, 0.62, { axis: 'y', ov: 0.22, ovEnd: 0.18, frame: false }));
  // a thin eave skirt between the dark lower band and the plaster
  out.push(box(x0 - 0.04, y0 - 0.04, 0.7, x1 + 0.04, y1 + 0.04, 0.76, M.RoofTile));
  out.push(emblemY(c, y1 + 0.012, 1.72, 0.3));
  // heavy door with a thick frame, small barred windows
  out.push(box(c - 0.32, y1 - 0.01, 0.32, c + 0.32, y1 + 0.06, 1.15, M.PlasterWhite), box(c - 0.22, y1 + 0.05, 0.32, c + 0.22, y1 + 0.08, 1.02, M.DoorWood));
  out.push(...windowX(x1, (y0 + y1) / 2 - 0.12, 1.15, 0.24, 0.2, M.StoneDark, M.PlasterWhite));
  // stacked goods beside it
  out.push(...crates(2.5, 0.45), crate(2.55, 1.0, 0.22), crate(2.52, 1.02, 0.18, 0.22));
  out.push(cyl(2.65, 1.65, 0.15, 0, 0.22, M.Hay), cyl(2.65, 2.05, 0.13, 0, 0.2, M.Hay), ell(2.65, 1.65, 0.22, 0.12, 0.12, 0.05, M.Berry, 0), ell(2.65, 2.05, 0.2, 0.1, 0.1, 0.05, M.Berry, 2));
  out.push(sack(0.55, 2.65), sack(0.8, 2.7), sack(0.67, 2.62, 0.17), sack(1.75, 2.7));
  return out;
}

/** Training Ground: a fenced dirt arena with straw dummies, targets, an open shed and a gate. */
function training(w: number, h: number): Parts {
  const out: Parts = [box(0.2, 0.2, 0, w - 0.2, h - 0.2, 0.025, M.Sand)];
  const gx0 = w / 2 - 0.5, gx1 = w / 2 + 0.5;
  out.push(...fence(0.15, 0.15, w - 0.15, 0.15), ...fence(0.15, 0.15, 0.15, h - 0.15), ...fence(w - 0.15, 0.15, w - 0.15, h - 0.15));
  out.push(...fence(0.15, h - 0.15, gx0, h - 0.15), ...fence(gx1, h - 0.15, w - 0.15, h - 0.15));
  // gate: two log posts, two cross beams, a Poké Ball plaque
  for (const x of [gx0, gx1]) out.push(cyl(x, h - 0.15, 0.07, 0, 1.15, M.Log));
  out.push(box(gx0 - 0.22, h - 0.21, 1.08, gx1 + 0.22, h - 0.09, 1.2, M.Timber), box(gx0, h - 0.19, 0.86, gx1, h - 0.11, 0.93, M.Timber));
  out.push(box(w / 2 - 0.17, h - 0.12, 0.9, w / 2 + 0.17, h - 0.1, 1.1, M.Plank), emblemY(w / 2, h - 0.09, 0.92, 0.17));
  // open shed at the back left
  for (const [x, y] of [[0.45, 0.4], [1.75, 0.4], [0.45, 1.25], [1.75, 1.25]]) out.push(box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, y > 1 ? 0.75 : 0.95, M.Timber));
  out.push(shed(0.3, 0.3, 1.9, 1.4, 0.73, 0.97, M.RoofTile, '+y'));
  out.push(box(0.6, 0.5, 0, 1.6, 0.7, 0.24, M.Plank), ...crates(0.6, 0.85));
  // straw dummies
  for (const [x, y] of [[2.6, 1.0], [3.5, 1.2], [4.3, 1.0]]) {
    out.push(cyl(x, y, 0.04, 0, 0.55, M.Timber), ell(x, y, 0.5, 0.13, 0.11, 0.19, M.Hay), ell(x, y, 0.76, 0.09, 0.09, 0.09, M.Sack), box(x - 0.2, y - 0.025, 0.54, x + 0.2, y + 0.025, 0.59, M.Timber));
  }
  // targets
  for (const [x, y] of [[1.2, 2.6], [3.9, 2.7]]) {
    out.push(box(x - 0.03, y - 0.03, 0, x + 0.03, y + 0.03, 0.75, M.Log), box(x - 0.22, y + 0.03, 0.42, x + 0.22, y + 0.07, 0.86, M.Plank));
    out.push(box(x - 0.15, y + 0.065, 0.5, x + 0.15, y + 0.08, 0.78, M.ClothWhite), box(x - 0.07, y + 0.075, 0.58, x + 0.07, y + 0.09, 0.7, M.ClothRed));
  }
  // practice boulders
  out.push(ell(2.4, 2.4, 0.08, 0.22, 0.18, 0.18, M.Rock, 1), ell(2.7, 2.6, 0.06, 0.15, 0.13, 0.12, M.Rock, 2));
  return out;
}

/** Pokémon Lab: a research house with a round observatory tower, telescope, chimney and skylight. */
function lab(): Parts {
  const out: Parts = [];
  // observatory tower at the back
  const tx = 0.8, ty = 0.62, tr = 0.48, th = 1.95;
  out.push(cyl(tx, ty, tr + 0.04, 0, 0.25, M.StoneBlock), cyl(tx, ty, tr, 0.25, th, M.StoneBrick), cyl(tx, ty, tr + 0.03, th - 0.1, th, M.Timber));
  out.push(ell(tx, ty, th, tr * 0.97, tr * 0.97, 0.42, M.Metal));
  for (const a of [0.35, 1.2]) {
    const x = tx + Math.cos(a) * (tr - 0.02), y = ty + Math.sin(a) * (tr - 0.02);
    out.push(box(x - 0.07, y - 0.07, 1.05, x + 0.07, y + 0.07, 1.38, M.GlassLit));
  }
  out.push(beam([tx - 0.05, ty + 0.05, th + 0.2], [tx + 0.5, ty - 0.3, th + 0.62], 0.055, M.Gold), beam([tx + 0.42, ty - 0.25, th + 0.56], [tx + 0.52, ty - 0.32, th + 0.64], 0.075, M.Metal));
  // research house in front
  const x0 = 0.25, y0 = 1.3, x1 = 2.55, y1 = 2.65, c = (x0 + x1) / 2;
  const wallH = 0.88, rise = 0.55, ov = 0.16;
  out.push(...house(x0, y0, x1, y1, wallH, rise, { axis: 'x', ov, base: 0.14 }));
  out.push(...doorY(c - 0.22, y1, 0.44, 0.66), ...noren(c - 0.22, c + 0.22, y1 + 0.04, 0.66, 0.2, M.ClothWhite, 2));
  out.push(...windowsY(x0 + 0.15, c - 0.35, y1, 0.36, 0.34, 0.36, 1), ...windowsY(c + 0.35, x1 - 0.15, y1, 0.36, 0.34, 0.36, 1));
  out.push(...windowsX(y0 + 0.2, y1 - 0.2, x1, 0.38, 0.4, 0.34, 1, M.GlassLit));
  out.push(...chimney(0.55, 1.55, 0.8, 1.75));
  // skylight on the front slope (same plane as the thin roof's outer face)
  const hw = (y1 - y0) / 2, k = rise / hw, zb = wallH - ov * k + 0.07 * Math.hypot(k, 1) + 0.01;
  out.push(onSlope([0, k, 1, k * (y1 + ov) + zb], 0.005, 0.03, [[-1, 0, 0, -1.55], [1, 0, 0, 2.15], [0, -1, 0, -(y0 + hw + 0.12)], [0, 1, 0, y1 - 0.08]], M.Glass));
  // book crates
  out.push(...crates(2.62, 1.75), box(2.66, 1.8, 0.26, 2.8, 1.98, 0.32, M.ClothBlue), box(2.66, 1.8, 0.32, 2.78, 1.96, 0.37, M.ClothRed), crate(2.65, 2.3, 0.24));
  return out;
}

/** Altars: ancient stone monuments. Regigigas: a dotted trilithon. Arceus: a pillar ring on steps. */
function altar(w: number, h: number, variant: number): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2;
  if (variant === 1) {
    out.push(cyl(cx, cy, 1.38, 0, 0.12, M.Ruin, M.Ruin), cyl(cx, cy, 1.05, 0.12, 0.24, M.Ruin, M.Ruin), cyl(cx, cy, 0.72, 0.24, 0.36, M.Ruin, M.Ruin));
    const tall = [1.5, 1.5, 0.75, 1.5, 1.5, 1.1, 1.5, 0.55];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const x = cx + Math.cos(a) * 1.2, y = cy + Math.sin(a) * 1.2, t = tall[i];
      out.push(cyl(x, y, 0.1, 0.12, 0.12 + t, M.PlasterWhite));
      if (t >= 1.5) out.push(box(x - 0.14, y - 0.14, 0.12 + t, x + 0.14, y + 0.14, 0.22 + t, M.Ruin));
    }
    out.push(ell(cx + 1.3, cy + 0.95, 0.06, 0.18, 0.12, 0.08, M.Ruin, 2)); // fallen drum
    out.push(cyl(cx, cy, 0.3, 0.36, 0.5, M.Gold), cyl(cx, cy, 0.2, 0.5, 0.56, M.PlasterWhite), ...move(crystalParts(0.75), cx, cy, 0.56));
    return out;
  }
  // Regigigas: stepped base, two dotted standing stones and a heavy lintel, three Regi orbs
  out.push(box(0.2, 0.3, 0, w - 0.2, h - 0.5, 0.14, M.Ruin), box(0.45, 0.55, 0.14, w - 0.45, h - 0.85, 0.28, M.Ruin));
  out.push(box(0.6, 0.85, 0.28, 1.05, 1.4, 1.45, M.Unown), box(w - 1.05, 0.85, 0.28, w - 0.6, 1.4, 1.45, M.Unown));
  out.push(box(0.45, 0.78, 1.45, w - 0.45, 1.47, 1.8, M.Unown));
  out.push(box(cx - 0.3, 0.9, 0.28, cx + 0.3, 1.3, 0.62, M.StoneBlock));
  for (const [i, m] of [[0, M.Rock], [1, M.Glass], [2, M.Metal]] as const) {
    const x = 0.65 + i * 0.85, y = h - 0.3;
    out.push(box(x - 0.15, y - 0.15, 0, x + 0.15, y + 0.15, 0.26, M.Ruin), ell(x, y, 0.4, 0.13, 0.13, 0.13, m));
  }
  return out;
}

/** Mega Stone Mine: a rock mound with a timber-framed entrance, rails, a cart and crystals. */
function mine(w: number, h: number): Parts {
  const out: Parts = [];
  out.push(ell(w / 2 - 0.1, h / 2 - 0.2, 0.25, 1.35, 1.2, 1.05, M.Rock, 0), ell(w - 0.8, 0.8, 0.2, 0.7, 0.6, 0.75, M.Rock, 1), ell(0.7, 1.0, 0.1, 0.6, 0.6, 0.55, M.Rock, 2));
  const ex = w / 2 - 0.35, ey = h - 0.55;
  out.push(box(ex, ey - 0.3, 0, ex + 0.7, ey + 0.08, 0.72, M.StoneDark));
  out.push(box(ex - 0.07, ey, 0, ex + 0.02, ey + 0.1, 0.8, M.Log), box(ex + 0.68, ey, 0, ex + 0.77, ey + 0.1, 0.8, M.Log), box(ex - 0.12, ey, 0.76, ex + 0.82, ey + 0.11, 0.88, M.Log));
  out.push(box(ex + 0.05, ey + 0.1, 0, ex + 0.12, h, 0.03, M.Metal), box(ex + 0.58, ey + 0.1, 0, ex + 0.65, h, 0.03, M.Metal));
  out.push(box(ex + 0.6, h - 0.35, 0.06, ex + 1.05, h - 0.05, 0.3, M.Plank), ell(ex + 0.82, h - 0.2, 0.32, 0.16, 0.1, 0.06, M.Crystal));
  out.push(...move(crystalParts(0.9), w - 0.55, h - 0.5, 0), ...move(crystalParts(0.6), 0.45, h - 0.4, 0));
  return out;
}

/** Watchtower: a tall, thin lookout on four braced stilts, with a ladder, pointed roof and lantern. */
function watchtower(w: number, h: number): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2, r = 0.42, P = 2.3;
  const corners: [number, number][] = [[-r, -r], [r, -r], [-r, r], [r, r]];
  for (const [dx, dy] of corners) out.push(box(cx + dx - 0.05, cy + dy - 0.05, 0, cx + dx + 0.05, cy + dy + 0.05, P + 0.6, M.Log));
  // cross braces on the two visible sides
  out.push(beam([cx - r, cy + r + 0.06, 0.25], [cx + r, cy + r + 0.06, 1.25], 0.025, M.Timber), beam([cx + r + 0.06, cy - r, 0.25], [cx + r + 0.06, cy + r, 1.25], 0.025, M.Timber));
  out.push(beam([cx - r, cy + r + 0.06, 1.25], [cx + r, cy + r + 0.06, 2.2], 0.025, M.Timber), beam([cx + r + 0.06, cy - r, 1.25], [cx + r + 0.06, cy + r, 2.2], 0.025, M.Timber));
  // platform and railing
  out.push(box(cx - 0.58, cy - 0.58, P - 0.1, cx + 0.58, cy + 0.58, P, M.Plank));
  out.push(box(cx - 0.56, cy + 0.52, P, cx + 0.56, cy + 0.56, P + 0.3, M.Plank), box(cx + 0.52, cy - 0.56, P, cx + 0.56, cy + 0.56, P + 0.3, M.Plank));
  // pointed roof and lantern
  out.push(hip(cx - 0.68, cy - 0.68, cx + 0.68, cy + 0.68, P + 0.58, 0.85, M.RoofTile), cyl(cx, cy, 0.025, P + 1.4, P + 1.65, M.Timber));
  out.push(...lantern(cx + 0.45, cy + 0.45, P + 0.42, 0.9));
  // ladder on the front
  const lx0 = cx - 0.15, lx1 = cx + 0.15, ly = cy + r + 0.14;
  out.push(box(lx0 - 0.025, ly - 0.02, 0, lx0 + 0.025, ly + 0.02, P, M.Timber), box(lx1 - 0.025, ly - 0.02, 0, lx1 + 0.025, ly + 0.02, P, M.Timber));
  for (let z = 0.2; z < P; z += 0.25) out.push(box(lx0, ly - 0.015, z, lx1, ly + 0.015, z + 0.03, M.Timber));
  return out;
}

/** Safe House: a shelter dug into a grass mound, with a round door, retaining wall and air vent. */
function safehouse(w: number, h: number): Parts {
  const out: Parts = [];
  const c = w / 2;
  out.push(ell(c, 0.85, 0, 1.35, 0.85, 0.95, M.Sod, 0), ell(c - 0.95, 0.75, 0, 0.5, 0.5, 0.5, M.Sod, 1), ell(c + 0.95, 0.65, 0, 0.45, 0.45, 0.55, M.Sod, 2));
  // stone retaining wall at the front, with a round door and a round window
  out.push(box(c - 1.0, 1.42, 0, c + 1.0, 1.62, 0.62, M.StoneBlock));
  out.push(discY(c, 0.3, 0.33, 1.6, 1.65, M.StoneDark), discY(c, 0.29, 0.27, 1.64, 1.68, M.DoorWood), ell(c + 0.14, 1.69, 0.29, 0.025, 0.02, 0.025, M.Gold));
  out.push(discY(c + 0.68, 0.38, 0.12, 1.6, 1.66, M.Timber), discY(c + 0.68, 0.38, 0.085, 1.63, 1.675, M.GlassLit));
  // stepping stones, air vent, lantern post
  out.push(cyl(c, 1.82, 0.13, 0, 0.03, M.StoneBlock, M.StoneBlock));
  out.push(cyl(c - 0.4, 0.55, 0.06, 0.7, 1.15, M.Metal), cyl(c - 0.4, 0.55, 0.1, 1.15, 1.2, M.Metal));
  out.push(...lampPost(c - 0.75, 1.8, 0.6));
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
  // log seats
  out.push(box(cx - 0.9, cy - 0.12, 0, cx - 0.55, cy + 0.32, 0.15, M.Log), box(cx - 0.25, cy + 0.5, 0, cx + 0.3, cy + 0.72, 0.15, M.Log));
  // tripod and pot
  const top: [number, number, number] = [cx, cy, 0.78];
  for (const [dx, dy] of [[-0.3, -0.18], [0.3, -0.18], [0, 0.34]]) out.push(beam([cx + dx, cy + dy, 0], top, 0.02, M.Timber));
  out.push(box(cx - 0.006, cy - 0.006, 0.52, cx + 0.006, cy + 0.006, 0.78, M.Rope), ell(cx, cy, 0.44, 0.12, 0.12, 0.09, M.Metal));
  return out;
}

/** Stone converter: a Craftworks forge: an open timber pavilion over a kiln, chimney and anvil. */
function converter(): Parts {
  const out: Parts = [];
  // kiln with a chimney through the roof
  out.push(box(0.45, 0.45, 0, 1.6, 1.55, 0.7, M.StoneBrick), ell(1.02, 1.0, 0.7, 0.55, 0.5, 0.35, M.StoneBrick));
  out.push(box(1.0, 1.54, 0.08, 1.38, 1.57, 0.46, M.Fire), box(0.94, 1.53, 0.46, 1.44, 1.6, 0.54, M.StoneDark));
  out.push(...chimney(0.62, 0.62, 0.8, 2.55));
  // pavilion: four posts and a tile gable roof
  for (const [x, y] of [[0.25, 0.25], [2.75, 0.25], [0.25, 2.45], [2.75, 2.45]]) out.push(box(x - 0.05, y - 0.05, 0, x + 0.05, y + 0.05, 1.35, M.Timber));
  out.push(box(0.2, 2.4, 1.28, 2.8, 2.5, 1.38, M.Timber), box(2.7, 0.2, 1.28, 2.8, 2.5, 1.38, M.Timber));
  const r = thinGable(0.25, 0.25, 2.75, 2.45, 1.38, 0.6, M.RoofTile, 'x', 0.16, 0.14);
  out.push(...r.parts, ...ridge(0.25, 0.25, 2.75, 2.45, r.top, 'x', 0.14));
  // anvil on a stump, quench barrel, glowing stones in a cart
  out.push(cyl(2.1, 1.85, 0.16, 0, 0.3, M.Bark, M.Log), box(1.95, 1.78, 0.3, 2.25, 1.92, 0.36, M.Metal), box(1.9, 1.76, 0.36, 2.35, 1.94, 0.44, M.Metal));
  out.push(cyl(2.45, 1.1, 0.15, 0, 0.32, M.Plank, M.WaterPool));
  out.push(box(1.85, 2.55, 0.08, 2.45, 2.9, 0.3, M.Plank), cyl(1.95, 2.9, 0.08, 0, 0.16, M.Log), ...move(crystalParts(0.45), 2.15, 2.72, 0.3));
  out.push(ell(0.5, 2.55, 0.08, 0.2, 0.16, 0.14, M.Rock, 1), ell(0.78, 2.7, 0.06, 0.15, 0.13, 0.11, M.Rock, 2));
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
        if (p.c[2] - p.r[2] * 0.5 < cut && p.mat !== M.Crystal && p.mat !== M.PaperLantern) out.push(p);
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
  out.push(box(0.65, h - 0.5, 0, 0.95, h - 0.3, 0.12, M.RoofTile), crate(1.0, h - 0.48, 0.18));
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
    case 'altar': parts = altar(w, h, b.variant); break;
    case 'mine': parts = mine(w, h); break;
    case 'watchtower': parts = watchtower(w, h); break;
    case 'safehouse': parts = safehouse(w, h); break;
    case 'campfire': parts = campfire(w, h); break;
    case 'converter': parts = converter(); break;
  }
  return b.construction ? underConstruction(parts, w, h) : parts;
}

export function buildingHeight(b: BuildingSpec): number {
  return Math.min(3.5, topOf(buildingModel(b)));
}
