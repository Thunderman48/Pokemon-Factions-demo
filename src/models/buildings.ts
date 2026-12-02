// Building models: every wiki building in a medieval and a Pokémon (Gen 1–3 towns) design,
// Command Center tiers 1–6, and a generated under-construction stage. Shared by all art packs
// (each pack colours the materials its own way).
//
// Footprint is [0, w] × [0, h] tiles, z up. The camera sees the +x side (screen lower right) and
// the +y side (screen lower left), so doors, windows and signs go on those faces.
import { M } from '../render/materials';
import type { Prim } from '../render/trace';
import type { BuildingSpec } from '../packs/types';
import {
  banner, box, cone, crate, crenels, cyl, doorY, ell, fence, gable, hip, move, sack, shed, topOf, windowX, windowY,
} from './parts';

type Parts = Prim[];

// ---------------------------------------------------------------- house building blocks

/** Walls + gable-end walls + roof with eaves. Ridge along `axis`. */
function gableHouse(x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number, wall: M, roof: M, axis: 'x' | 'y' = 'x', ov = 0.12): Parts {
  const out: Parts = [box(x0, y0, 0, x1, y1, wallH, wall)];
  if (axis === 'x') {
    const hw = (y1 - y0) / 2;
    out.push(gable(x0 - 0.006, y0, x1 + 0.006, y1, wallH, rise, wall, 'x'));
    const drop = (ov * rise) / hw;
    // lifted a little so the roof never shares a plane with the gable wall
    out.push(gable(x0 + 0.01, y0 - ov, x1 - 0.01, y1 + ov, wallH - drop + 0.05, rise + drop, roof, 'x'));
  } else {
    const hw = (x1 - x0) / 2;
    out.push(gable(x0, y0 - 0.006, x1, y1 + 0.006, wallH, rise, wall, 'y'));
    const drop = (ov * rise) / hw;
    out.push(gable(x0 - ov, y0 + 0.01, x1 + ov, y1 - 0.01, wallH - drop + 0.05, rise + drop, roof, 'y'));
  }
  return out;
}

function hipHouse(x0: number, y0: number, x1: number, y1: number, wallH: number, rise: number, wall: M, roof: M, ov = 0.12): Parts {
  const h = Math.min(x1 - x0, y1 - y0) / 2;
  const drop = (ov * rise) / h;
  return [box(x0, y0, 0, x1, y1, wallH, wall), hip(x0 - ov, y0 - ov, x1 + ov, y1 + ov, wallH - drop, rise + drop, roof)];
}

/** Timber framing on the two visible faces (+y and +x) of a box. */
function timber(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: M = M.Timber): Parts {
  const out: Parts = [];
  const t = 0.05, p = 0.022;
  const posts = (a0: number, a1: number) => {
    const n = Math.max(1, Math.round((a1 - a0) / 0.55));
    return Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);
  };
  for (const x of posts(x0, x1)) out.push(box(x - t / 2, y1 - p, z0, x + t / 2, y1 + p, z1, mat));
  for (const y of posts(y0, y1)) out.push(box(x1 - p, y - t / 2, z0, x1 + p, y + t / 2, z1, mat));
  for (const z of [z0 + 0.02, (z0 + z1) / 2, z1 - 0.03]) {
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

/** Round tower with a cone (or flat crenellated) top. */
function tower(cx: number, cy: number, r: number, h: number, wall: M, roof: M | null, roofH = 0.9): Parts {
  const out: Parts = [cyl(cx, cy, r, 0, h, wall, wall)];
  if (roof) out.push(cone(cx, cy, r + 0.08, 0.02, h, h + roofH, roof));
  else {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      out.push(box(cx + Math.cos(a) * r * 0.85 - 0.07, cy + Math.sin(a) * r * 0.85 - 0.07, h, cx + Math.cos(a) * r * 0.85 + 0.07, cy + Math.sin(a) * r * 0.85 + 0.07, h + 0.14, wall));
    }
  }
  return out;
}

/** A Poké Ball on a short pillar (Gym entrance statues). */
function ballStatue(x: number, y: number, h = 0.5): Parts {
  return [
    box(x - 0.14, y - 0.14, 0, x + 0.14, y + 0.14, h, M.PlasterWhite),
    ell(x, y, h + 0.13, 0.13, 0.13, 0.13, M.ClothRed),
    box(x - 0.135, y - 0.135, h + 0.11, x + 0.135, y + 0.135, h + 0.125, M.StoneDark),
  ];
}

/** Poké Ball emblem decal on the +y wall. */
const emblemY = (x: number, y: number, z: number, s: number): Prim => box(x - s / 2, y - 0.01, z, x + s / 2, y + 0.04, z + s, M.PokeBall);

// ---------------------------------------------------------------- Command Center

function commandMedieval(w: number, h: number, tier: number): Parts {
  const out: Parts = [];
  if (tier <= 2) {
    const stone = tier === 2;
    const x0 = 0.4, y0 = 0.7, x1 = w - 0.4, y1 = h - 0.9;
    const wallH = stone ? 1.0 : 0.85;
    out.push(...gableHouse(x0, y0, x1, y1, wallH, 1.0, M.PlasterCream, stone ? M.RoofSlate : M.Thatch, 'x', 0.16));
    if (stone) out.push(box(x0 - 0.03, y0 - 0.03, 0, x1 + 0.03, y1 + 0.03, 0.28, M.StoneBlock));
    out.push(...timber(x0, y0, x1, y1, stone ? 0.28 : 0, wallH));
    out.push(...doorY((x0 + x1) / 2 - 0.25, y1, 0.5, 0.62));
    out.push(...windowsY(x0 + 0.2, (x0 + x1) / 2 - 0.4, y1, 0.42, 0.2, 0.24, 2), ...windowsY((x0 + x1) / 2 + 0.4, x1 - 0.2, y1, 0.42, 0.2, 0.24, 2));
    out.push(...windowsX(y0 + 0.2, y1 - 0.2, x1, 0.42, 0.2, 0.24, 2));
    out.push(...chimney(x0 + 0.5, y0 + 0.35, 1.2, 2.0));
    out.push(...banner(x1 + 0.2, y1 + 0.35, 1.3, M.ClothRed));
    if (stone) {
      // side wing (lean-to)
      out.push(box(x1 - 0.1, y0 + 0.2, 0, w - 0.1, y1 - 0.4, 0.6, M.StoneBlock), shed(x1 - 0.15, y0 + 0.1, w - 0.05, y1 - 0.3, 0.6, 1.0, M.RoofSlate, '-y'));
      out.push(...banner(x0 - 0.15, y1 + 0.35, 1.3, M.ClothRed));
    }
    out.push(crate(w - 0.7, h - 0.5), crate(w - 0.45, h - 0.6), sack(0.55, h - 0.4), sack(0.8, h - 0.35));
    return out;
  }
  // tier 3+: stone keep with a hall
  const keepH = tier >= 6 ? 3.0 : tier >= 4 ? 2.4 : 2.0;
  const k0 = w / 2 - 1.1, k1 = w / 2 + 1.1;
  const kx0 = k0, ky0 = 0.6, kx1 = k1, ky1 = 0.6 + 2.2;
  out.push(box(kx0, ky0, 0, kx1, ky1, keepH, M.StoneBlock));
  out.push(...crenels(kx0 - 0.04, ky0 - 0.04, kx1 + 0.04, ky1 + 0.04, keepH, M.StoneBlock, 0.16));
  out.push(...windowsY(kx0 + 0.3, kx1 - 0.3, ky1, keepH * 0.62, 0.14, 0.3, 3, tier >= 5 ? M.GlassLit : M.Glass, M.StoneDark));
  out.push(...windowsX(ky0 + 0.3, ky1 - 0.3, kx1, keepH * 0.62, 0.14, 0.3, 2, tier >= 5 ? M.GlassLit : M.Glass, M.StoneDark));
  // hall in front of the keep
  const hy0 = ky1 - 0.2, hy1 = h - 0.7;
  out.push(...gableHouse(k0 + 0.25, hy0, k1 - 0.25, hy1, 0.95, 0.7, M.StoneBrick, M.RoofSlate, 'y', 0.12));
  out.push(...doorY(w / 2 - 0.25, hy1, 0.5, 0.7, M.DoorWood, M.StoneDark));
  out.push(...banner(k0 + 0.1, ky1 + 0.15, keepH + 0.6, tier >= 6 ? M.ClothPurple : M.ClothRed));
  out.push(...banner(k1 - 0.1, ky1 + 0.15, keepH + 0.6, tier >= 6 ? M.ClothPurple : M.ClothBlue));
  if (tier >= 4) {
    // curtain wall around the yard with a gate on the front
    const wh = tier >= 5 ? 0.95 : 0.6, t = 0.22;
    const gx0 = w / 2 - 0.45, gx1 = w / 2 + 0.45;
    out.push(box(0.15, 0.15, 0, w - 0.15, 0.15 + t, wh, M.StoneBlock));
    out.push(box(0.15, 0.15, 0, 0.15 + t, h - 0.15, wh, M.StoneBlock));
    out.push(box(w - 0.15 - t, 0.15, 0, w - 0.15, h - 0.15, wh, M.StoneBlock));
    out.push(box(0.15, h - 0.15 - t, 0, gx0, h - 0.15, wh, M.StoneBlock), box(gx1, h - 0.15 - t, 0, w - 0.15, h - 0.15, wh, M.StoneBlock));
    out.push(box(gx0 - 0.1, h - 0.15 - t - 0.05, 0, gx1 + 0.1, h - 0.1, wh + 0.35, M.StoneBlock), box(gx0, h - 0.11, 0, gx1, h - 0.06, wh * 0.85, M.DoorWood));
    out.push(...crenels(0.15, h - 0.15 - t, gx0, h - 0.15, wh, M.StoneBlock, 0.12), ...crenels(gx1, h - 0.15 - t, w - 0.15, h - 0.15, wh, M.StoneBlock, 0.12));
    out.push(...crenels(w - 0.15 - t, 0.15, w - 0.15, h - 0.15, wh, M.StoneBlock, 0.12));
    // the hall sits inside the walls: shrink it
    const tr = tier >= 5 ? 0.45 : 0.3;
    const th = tier >= 5 ? 1.7 : 1.15;
    const roof = tier >= 5 ? M.RoofSlate : null;
    for (const [cx, cy] of [[0.35, 0.35], [w - 0.35, 0.35], [0.35, h - 0.35], [w - 0.35, h - 0.35]]) out.push(...tower(cx, cy, tr, th, M.StoneBlock, roof, 0.8));
  }
  if (tier >= 6) {
    // spires on the keep corners and a Mega Stone beacon on top
    for (const [cx, cy] of [[kx0 + 0.2, ky0 + 0.2], [kx1 - 0.2, ky0 + 0.2], [kx0 + 0.2, ky1 - 0.2], [kx1 - 0.2, ky1 - 0.2]])
      out.push(cyl(cx, cy, 0.18, keepH, keepH + 0.5, M.StoneBlock), cone(cx, cy, 0.24, 0.01, keepH + 0.5, keepH + 1.2, M.RoofSlate));
    out.push(cyl(w / 2, (ky0 + ky1) / 2, 0.32, keepH, keepH + 0.25, M.Gold));
    out.push(...move(crystalParts(0.9), w / 2, (ky0 + ky1) / 2, keepH + 0.25));
  }
  return out;
}

function commandPokemon(w: number, h: number, tier: number): Parts {
  const out: Parts = [];
  if (tier <= 2) {
    // town hall house (Gen 3 town house, two storeys at tier 2)
    const x0 = 0.5, y0 = 0.8, x1 = w - 0.5, y1 = h - 0.8;
    const wallH = tier === 2 ? 1.5 : 0.95;
    out.push(...gableHouse(x0, y0, x1, y1, wallH, 0.85, M.PlasterCream, tier === 2 ? M.RoofBlue : M.RoofOrange, 'x', 0.18));
    out.push(box(x0 - 0.02, y0 - 0.02, 0, x1 + 0.02, y1 + 0.02, 0.12, M.StoneBlock));
    out.push(...doorY((x0 + x1) / 2 - 0.22, y1, 0.44, 0.6, M.DoorWood, M.PlasterWhite));
    out.push(...windowsY(x0 + 0.2, (x0 + x1) / 2 - 0.35, y1, 0.36, 0.3, 0.26, 1, M.Glass, M.PlasterWhite), ...windowsY((x0 + x1) / 2 + 0.35, x1 - 0.2, y1, 0.36, 0.3, 0.26, 1, M.Glass, M.PlasterWhite));
    if (tier === 2) out.push(...windowsY(x0 + 0.2, x1 - 0.2, y1, 1.0, 0.3, 0.26, 3, M.Glass, M.PlasterWhite));
    out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.36, 0.3, 0.26, 2, M.Glass, M.PlasterWhite));
    out.push(box(w - 0.4, h - 0.45, 0, w - 0.36, h - 0.41, 0.45, M.Timber), box(w - 0.6, h - 0.45, 0.45, w - 0.16, h - 0.4, 0.68, M.Plank)); // sign post
    out.push(emblemY((x0 + x1) / 2, y1 + 0.01, 0.72, 0.22));
    return out;
  }
  if (tier <= 4) {
    // Gym: wide hall with a big roof, Poké Ball statues at the door (tier 4: domed)
    const x0 = 0.3, y0 = 0.5, x1 = w - 0.3, y1 = h - 0.8;
    out.push(box(x0, y0, 0, x1, y1, 1.15, M.PlasterWhite), box(x0 - 0.04, y0 - 0.04, 0, x1 + 0.04, y1 + 0.04, 0.18, M.StoneDark));
    out.push(box(x0 - 0.05, y0 - 0.05, 1.15, x1 + 0.05, y1 + 0.05, 1.3, M.RoofSlate));
    if (tier === 3) out.push(hip(x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2, 1.3, 0.75, M.RoofGreen));
    else out.push(ell((x0 + x1) / 2, (y0 + y1) / 2, 1.3, (x1 - x0) / 2 - 0.25, (y1 - y0) / 2 - 0.25, 1.1, M.RoofBlue), cyl((x0 + x1) / 2, (y0 + y1) / 2, 0.12, 2.3, 2.6, M.Gold));
    out.push(...doorY(w / 2 - 0.35, y1, 0.7, 0.75, M.DoorGlass, M.StoneDark));
    out.push(emblemY(w / 2, y1 + 0.01, 0.82, 0.3));
    out.push(...windowsY(x0 + 0.2, w / 2 - 0.5, y1, 0.5, 0.36, 0.3, 1, M.Glass, M.StoneDark), ...windowsY(w / 2 + 0.5, x1 - 0.2, y1, 0.5, 0.36, 0.3, 1, M.Glass, M.StoneDark));
    out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.5, 0.36, 0.3, 3, M.Glass, M.StoneDark));
    out.push(...ballStatue(w / 2 - 0.75, h - 0.35), ...ballStatue(w / 2 + 0.75, h - 0.35));
    return out;
  }
  // tier 5–6: Pokémon League hall / castle (Indigo Plateau-like)
  const x0 = 0.25, y0 = 0.4, x1 = w - 0.25, y1 = h - 0.75;
  out.push(box(x0, y0, 0, x1, y1, 1.1, M.PlasterWhite), box(x0 - 0.05, y0 - 0.05, 0, x1 + 0.05, y1 + 0.05, 0.2, M.StoneDark));
  out.push(hip(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, 1.05, 0.45, M.RoofRed));
  const ch = tier === 6 ? 2.9 : 2.3;
  out.push(box(w / 2 - 0.7, y0 + 0.4, 0, w / 2 + 0.7, y0 + 1.8, ch, M.PlasterWhite));
  out.push(...windowsY(w / 2 - 0.55, w / 2 + 0.55, y0 + 1.8, ch - 0.75, 0.22, 0.4, 3, M.GlassLit, M.Gold));
  if (tier === 6) {
    out.push(ell(w / 2, y0 + 1.1, ch, 0.72, 0.72, 0.65, M.RoofBlue), cyl(w / 2, y0 + 1.1, 0.12, ch + 0.6, ch + 0.8, M.Gold));
    out.push(...move(crystalParts(0.7), w / 2, y0 + 1.1, ch + 0.8));
    for (const cx of [x0 + 0.35, x1 - 0.35]) out.push(cyl(cx, y0 + 0.35, 0.3, 0, 1.9, M.PlasterWhite), cone(cx, y0 + 0.35, 0.36, 0.01, 1.9, 2.6, M.RoofRed), cyl(cx, y0 + 0.35, 0.05, 2.6, 2.75, M.Gold));
  } else out.push(hip(w / 2 - 0.8, y0 + 0.3, w / 2 + 0.8, y0 + 1.9, ch, 0.55, M.RoofRed));
  out.push(...doorY(w / 2 - 0.35, y1, 0.7, 0.75, M.DoorGlass, M.Gold));
  out.push(emblemY(w / 2, y1 + 0.01, 0.78, 0.3));
  out.push(...windowsY(x0 + 0.25, w / 2 - 0.5, y1, 0.45, 0.3, 0.32, 2, M.Glass, M.Gold), ...windowsY(w / 2 + 0.5, x1 - 0.25, y1, 0.45, 0.3, 0.32, 2, M.Glass, M.Gold));
  out.push(...windowsX(y0 + 0.3, y1 - 0.3, x1, 0.45, 0.3, 0.32, 3, M.Glass, M.Gold));
  out.push(...ballStatue(w / 2 - 0.8, h - 0.3, 0.55), ...ballStatue(w / 2 + 0.8, h - 0.3, 0.55));
  out.push(...banner(x0 + 0.1, h - 0.4, 1.4, M.ClothBlue), ...banner(x1 - 0.1, h - 0.4, 1.4, M.ClothRed));
  return out;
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

function center(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  const x0 = 0.25, y0 = 0.35, x1 = w - 0.25, y1 = h - 0.45;
  if (poke) {
    // classic red-roofed Pokémon Center
    out.push(box(x0, y0, 0, x1, y1, 1.05, M.PlasterWhite), box(x0 - 0.03, y0 - 0.03, 0, x1 + 0.03, y1 + 0.03, 0.14, M.StoneDark));
    out.push(hip(x0 - 0.12, y0 - 0.12, x1 + 0.12, y1 + 0.12, 0.98, 0.62, M.RoofRed));
    out.push(box(x0 - 0.12, y1 + 0.02, 0.98, x1 + 0.12, y1 + 0.14, 1.06, M.PlasterWhite)); // white eave band
    out.push(...doorY(w / 2 - 0.36, y1, 0.72, 0.7, M.DoorGlass, M.PlasterWhite));
    out.push(emblemY(w / 2, y1 + 0.03, 0.72, 0.3));
    out.push(...windowsY(x0 + 0.2, w / 2 - 0.5, y1, 0.42, 0.36, 0.3, 1, M.Glass, M.PlasterWhite), ...windowsY(w / 2 + 0.5, x1 - 0.2, y1, 0.42, 0.36, 0.3, 1, M.Glass, M.PlasterWhite));
    out.push(...windowsX(y0 + 0.25, y1 - 0.25, x1, 0.42, 0.36, 0.3, 2, M.Glass, M.PlasterWhite));
    // P sign standing on the roof above the entrance
    out.push(box(w / 2 - 0.03, y1 - 0.1, 1.0, w / 2 + 0.03, y1 - 0.04, 1.2, M.Metal), box(w / 2 - 0.22, y1 - 0.06, 1.12, w / 2 + 0.22, y1 - 0.0, 1.52, M.SignP));
    return out;
  }
  // healer's abbey: stone hall, red tile roof, bell tower, herb garden
  out.push(...gableHouse(x0, y0, x1 - 0.8, y1, 0.9, 0.8, M.StoneBrick, M.RoofRed, 'x', 0.12));
  out.push(box(x1 - 0.85, y0 + 0.1, 0, x1, y0 + 1.0, 1.7, M.StoneBrick), hip(x1 - 0.92, y0 + 0.03, x1 + 0.07, y0 + 1.07, 1.7, 0.6, M.RoofRed));
  out.push(box(x1 - 0.01, y0 + 0.35, 1.25, x1 + 0.03, y0 + 0.75, 1.55, M.StoneDark)); // belfry opening
  out.push(...doorY((x0 + x1 - 0.8) / 2 - 0.22, y1, 0.44, 0.62, M.DoorWood, M.StoneDark));
  out.push(...windowsY(x0 + 0.2, x1 - 1.0, y1, 0.45, 0.16, 0.3, 3, M.Glass, M.StoneDark));
  out.push(box(x0 + 0.4, y1 + 0.06, 0.74, x0 + 0.62, y1 + 0.09, 0.96, M.ClothWhite), box(x0 + 0.48, y1 + 0.085, 0.77, x0 + 0.54, y1 + 0.1, 0.93, M.ClothRed), box(x0 + 0.43, y1 + 0.085, 0.83, x0 + 0.59, y1 + 0.1, 0.87, M.ClothRed));
  // herb garden beds
  out.push(box(x1 - 0.75, y1 - 0.25, 0, x1 - 0.1, y1 + 0.3, 0.1, M.Sod), box(x1 - 0.75, y1 + 0.32, 0, x1 - 0.1, y1 + 0.42, 0.08, M.Sod));
  out.push(...fence(x1 - 0.8, h - 0.08, x1, h - 0.08, M.Plank, 0.2));
  return out;
}

function storehouse(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  const x0 = 0.25, y0 = 0.3, x1 = w - 0.3, y1 = h - 0.6;
  if (poke) {
    // Poké Mart style: blue roof, white walls, glass door, M sign
    out.push(box(x0, y0, 0, x1, y1, 0.95, M.PlasterWhite), box(x0 - 0.03, y0 - 0.03, 0, x1 + 0.03, y1 + 0.03, 0.12, M.StoneDark));
    out.push(hip(x0 - 0.12, y0 - 0.12, x1 + 0.12, y1 + 0.12, 0.9, 0.5, M.RoofBlue));
    out.push(box(x0 - 0.12, y1 + 0.02, 0.9, x1 + 0.12, y1 + 0.14, 0.97, M.ClothBlue));
    out.push(...doorY(w / 2 - 0.28, y1, 0.56, 0.62, M.DoorGlass, M.PlasterWhite));
    out.push(box(w / 2 + 0.36, y1 - 0.01, 0.3, w / 2 + 0.76, y1 + 0.05, 0.75, M.SignM));
    out.push(...windowX(x1, (y0 + y1) / 2 - 0.2, 0.36, 0.4, 0.3, M.Glass, M.PlasterWhite));
    out.push(...windowsY(x0 + 0.15, w / 2 - 0.4, y1, 0.36, 0.26, 0.26, 1, M.Glass, M.PlasterWhite));
    out.push(crate(w - 0.35, h - 0.35, 0.2), crate(w - 0.55, h - 0.3, 0.18));
    return out;
  }
  // granary / barn
  out.push(...gableHouse(x0, y0, x1, y1, 0.85, 0.9, M.Plank, M.Thatch, 'y', 0.12));
  out.push(box(x0 - 0.02, y0 - 0.02, 0, x1 + 0.02, y1 + 0.02, 0.16, M.StoneBlock));
  out.push(...doorY((x0 + x1) / 2 - 0.32, y1, 0.64, 0.72, M.DoorWood, M.Timber));
  out.push(box((x0 + x1) / 2 - 0.3, y1 + 0.05, 0.33, (x0 + x1) / 2 + 0.3, y1 + 0.07, 0.39, M.Timber));
  out.push(...windowX(x1, (y0 + y1) / 2 - 0.12, 0.95, 0.24, 0.22, M.StoneDark, M.Timber));
  out.push(crate(w - 0.35, h - 0.45), crate(w - 0.35, h - 0.45, 0.2, 0.22), sack(0.4, h - 0.3), sack(0.62, h - 0.25), sack(0.5, h - 0.32, 0.18));
  return out;
}

function training(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  if (poke) {
    // battle field: white lines, centre circle with a Poké Ball, small stands at the back
    out.push(box(0.2, 0.9, 0, w - 0.2, h - 0.2, 0.04, M.Field));
    const L = (x0: number, y0: number, x1: number, y1: number) => out.push(box(x0, y0, 0.04, x1, y1, 0.05, M.FieldLine));
    L(0.3, 1.0, w - 0.3, 1.05); L(0.3, h - 0.35, w - 0.3, h - 0.3); L(0.3, 1.0, 0.35, h - 0.3); L(w - 0.35, 1.0, w - 0.3, h - 0.3);
    L(w / 2 - 0.025, 1.0, w / 2 + 0.025, h - 0.3);
    out.push(cyl(w / 2, (1.0 + h - 0.3) / 2, 0.55, 0.04, 0.05, M.FieldLine), cyl(w / 2, (1.0 + h - 0.3) / 2, 0.5, 0.04, 0.055, M.Field));
    out.push(box(w / 2 - 0.25, (1.0 + h - 0.3) / 2 - 0.25, 0.04, w / 2 + 0.25, (1.0 + h - 0.3) / 2 + 0.25, 0.06, M.Field, M.PokeBall));
    // stands
    for (let s = 0; s < 3; s++) out.push(box(0.4, 0.15 + s * 0.2, 0, w - 0.4, 0.35 + s * 0.2, 0.42 - s * 0.13, s === 0 ? M.ClothBlue : M.PlasterWhite));
    out.push(...banner(0.25, 0.4, 1.0, M.ClothRed), ...banner(w - 0.25, 0.4, 1.0, M.ClothBlue));
    return out;
  }
  // fenced yard with training dummies and a barracks hut
  out.push(box(0.2, 0.2, 0, w - 0.2, h - 0.2, 0.03, M.Sand));
  out.push(...fence(0.15, h - 0.15, w / 2 - 0.4, h - 0.15), ...fence(w / 2 + 0.4, h - 0.15, w - 0.15, h - 0.15), ...fence(w - 0.15, 1.4, w - 0.15, h - 0.15));
  out.push(...gableHouse(0.3, 0.25, 2.6, 1.3, 0.75, 0.6, M.Plank, M.RoofSlate, 'x', 0.1));
  out.push(...doorY(1.2, 1.3, 0.4, 0.55), ...windowY(0.6, 1.3, 0.4, 0.22, 0.2, M.Glass, M.Timber));
  for (const [x, y] of [[2.0, 2.4], [3.0, 2.6], [3.9, 2.2], [2.6, 3.3]]) {
    out.push(cyl(x, y, 0.04, 0, 0.55, M.Timber), ell(x, y, 0.48, 0.12, 0.1, 0.17, M.Hay), ell(x, y, 0.72, 0.08, 0.08, 0.08, M.Sack), box(x - 0.18, y - 0.025, 0.5, x + 0.18, y + 0.025, 0.55, M.Timber));
  }
  // weapon rack
  out.push(box(3.2, 0.5, 0, 4.4, 0.6, 0.5, M.Timber));
  for (let i = 0; i < 4; i++) out.push(box(3.35 + i * 0.28, 0.6, 0.05, 3.38 + i * 0.28, 0.64, 0.62, M.Metal));
  return out;
}

function lab(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  if (poke) {
    // professor's lab: white walls, grey roof, big windows, observatory dome and antenna
    const x0 = 0.2, y0 = 0.3, x1 = w - 0.2, y1 = h - 0.45;
    out.push(...gableHouse(x0, y0, x1, y1, 1.0, 0.55, M.PlasterWhite, M.RoofSlate, 'x', 0.14));
    out.push(box(x0 - 0.02, y0 - 0.02, 0, x1 + 0.02, y1 + 0.02, 0.12, M.StoneDark));
    out.push(...doorY(w / 2 - 0.22, y1, 0.44, 0.62, M.DoorGlass, M.Metal));
    out.push(...windowsY(x0 + 0.15, w / 2 - 0.32, y1, 0.36, 0.42, 0.42, 1, M.Glass, M.Metal), ...windowsY(w / 2 + 0.32, x1 - 0.15, y1, 0.36, 0.42, 0.42, 1, M.Glass, M.Metal));
    out.push(...windowsX(y0 + 0.2, y1 - 0.2, x1, 0.4, 0.5, 0.36, 2, M.Glass, M.Metal));
    out.push(cyl(x0 + 0.6, y0 + 0.6, 0.34, 1.0, 1.45, M.PlasterWhite), ell(x0 + 0.6, y0 + 0.6, 1.45, 0.34, 0.34, 0.3, M.Metal));
    out.push(cyl(x1 - 0.4, y0 + 0.4, 0.03, 1.2, 2.0, M.Metal), ell(x1 - 0.4, y0 + 0.4, 2.0, 0.05, 0.05, 0.05, M.ClothRed));
    return out;
  }
  // alchemist's round tower with an annex
  out.push(...tower(w - 1.05, 1.05, 0.85, 2.2, M.StoneBrick, M.RoofSlate, 1.3));
  for (const a of [0.55, 1.1]) {
    const x = w - 1.05 + Math.cos(a) * 0.84, y = 1.05 + Math.sin(a) * 0.84;
    out.push(box(x - 0.09, y - 0.09, 1.25, x + 0.09, y + 0.09, 1.6, M.GlassLit));
  }
  out.push(box(w - 1.05 + 0.84 - 0.08, 0.95, 0.4, w - 1.05 + 0.88, 1.15, 0.7, M.GlassLit));
  out.push(...gableHouse(0.25, 1.4, 1.7, h - 0.4, 0.7, 0.55, M.PlasterCream, M.RoofSlate, 'x', 0.1), ...timber(0.25, 1.4, 1.7, h - 0.4, 0, 0.7));
  out.push(...doorY(0.75, h - 0.4, 0.36, 0.5), ...chimney(0.45, 1.6, 0.8, 1.55));
  out.push(cyl(1.95, h - 0.3, 0.12, 0, 0.18, M.Metal), ell(1.95, h - 0.3, 0.2, 0.1, 0.1, 0.06, M.Crystal));
  return out;
}

function altar(w: number, h: number, poke: boolean, variant: number): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2;
  const arceus = variant === 1;
  if (poke) {
    // ancient shrine dais
    out.push(box(0.25, 0.25, 0, w - 0.25, h - 0.25, 0.14, M.StoneBlock), box(0.55, 0.55, 0.14, w - 0.55, h - 0.55, 0.28, M.StoneBlock));
    if (arceus) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        out.push(cyl(cx + Math.cos(a) * 1.05, cy + Math.sin(a) * 1.05, 0.1, 0.14, 1.1, M.PlasterWhite), box(cx + Math.cos(a) * 1.05 - 0.13, cy + Math.sin(a) * 1.05 - 0.13, 1.1, cx + Math.cos(a) * 1.05 + 0.13, cy + Math.sin(a) * 1.05 + 0.13, 1.18, M.Gold));
      }
      out.push(cyl(cx, cy, 0.5, 0.28, 0.34, M.Gold), cyl(cx, cy, 0.42, 0.28, 0.35, M.PlasterWhite), cyl(cx, cy, 0.16, 0.34, 0.5, M.Gold));
      out.push(...move(crystalParts(0.6), cx, cy, 0.5));
    } else {
      out.push(box(cx - 0.32, cy - 0.12, 0.28, cx + 0.32, cy + 0.12, 1.35, M.Unown));
      for (const [i, m] of [[0, M.Rock], [1, M.Glass], [2, M.Metal]] as const) {
        const a = Math.PI * 0.35 + i * 0.6;
        out.push(cyl(cx + Math.cos(a) * 0.9, cy + Math.sin(a) * 0.9, 0.14, 0.28, 0.42, M.StoneBlock), ell(cx + Math.cos(a) * 0.9, cy + Math.sin(a) * 0.9, 0.55, 0.13, 0.13, 0.13, m));
      }
    }
    return out;
  }
  // stone circle with a central altar and brazier
  out.push(cyl(cx, cy, 1.3, 0, 0.12, M.Cobble, M.Cobble));
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2;
    const x = cx + Math.cos(a) * 1.1, y = cy + Math.sin(a) * 1.1;
    const tall = 0.75 + ((i * 37) % 5) * 0.08;
    out.push(box(x - 0.12, y - 0.12, 0.05, x + 0.12, y + 0.12, tall, arceus ? M.StoneBlock : M.Unown));
  }
  if (arceus) out.push(cyl(cx, cy, 1.18, 0.12, 0.15, M.Gold));
  out.push(box(cx - 0.35, cy - 0.25, 0.1, cx + 0.35, cy + 0.25, 0.5, M.StoneBlock), cyl(cx, cy, 0.18, 0.5, 0.62, M.Metal), ell(cx, cy, 0.66, 0.13, 0.13, 0.08, M.Fire));
  return out;
}

function mine(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  if (poke) {
    out.push(cyl(w / 2 + 0.2, h / 2 - 0.1, 0.55, 0, 0.3, M.StoneBlock, M.StoneBlock), cyl(w / 2 + 0.2, h / 2 - 0.1, 0.35, 0.3, 0.42, M.Gold));
    out.push(...move(crystalParts(1.5), w / 2 + 0.2, h / 2 - 0.1, 0.42));
    out.push(...hipHouse(0.2, h - 1.15, 1.25, h - 0.2, 0.6, 0.35, M.PlasterWhite, M.RoofBlue, 0.08), ...doorY(0.55, h - 0.2, 0.34, 0.45, M.DoorGlass, M.PlasterWhite));
    out.push(box(1.5, h - 0.45, 0, 2.7, h - 0.38, 0.03, M.Metal), box(1.5, h - 0.25, 0, 2.7, h - 0.18, 0.03, M.Metal));
    return out;
  }
  // rock mound with a timber-framed entrance, mine cart and crystals
  out.push(ell(w / 2 - 0.1, h / 2 - 0.2, 0.25, 1.35, 1.2, 1.05, M.Rock, 0), ell(w - 0.8, 0.8, 0.2, 0.7, 0.6, 0.75, M.Rock, 1), ell(0.7, 1.0, 0.1, 0.6, 0.6, 0.55, M.Rock, 2));
  const ex = w / 2 - 0.35, ey = h - 0.55;
  out.push(box(ex, ey - 0.3, 0, ex + 0.7, ey + 0.08, 0.72, M.StoneDark));
  out.push(box(ex - 0.07, ey, 0, ex + 0.02, ey + 0.1, 0.8, M.Log), box(ex + 0.68, ey, 0, ex + 0.77, ey + 0.1, 0.8, M.Log), box(ex - 0.12, ey, 0.76, ex + 0.82, ey + 0.11, 0.88, M.Log));
  out.push(box(ex + 0.05, ey + 0.1, 0, ex + 0.12, h, 0.03, M.Metal), box(ex + 0.58, ey + 0.1, 0, ex + 0.65, h, 0.03, M.Metal));
  out.push(box(ex + 0.6, h - 0.35, 0.06, ex + 1.05, h - 0.05, 0.3, M.Plank), ell(ex + 0.82, h - 0.2, 0.32, 0.16, 0.1, 0.06, M.Crystal));
  out.push(...move(crystalParts(0.9), w - 0.55, h - 0.5, 0), ...move(crystalParts(0.6), 0.45, h - 0.4, 0));
  return out;
}

function watchtower(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2;
  if (poke) {
    // pagoda tower (Sprout Tower-like)
    let z = 0;
    const tiers = [[0.75, 0.75], [0.6, 0.6], [0.45, 0.55]];
    for (const [r, th] of tiers) {
      out.push(box(cx - r, cy - r, z, cx + r, cy + r, z + th, M.Plank));
      out.push(hip(cx - r - 0.2, cy - r - 0.2, cx + r + 0.2, cy + r + 0.2, z + th, 0.3, M.RoofGreen));
      out.push(...windowY(cx - 0.1, cy + r, z + th * 0.35, 0.2, th * 0.35, M.GlassLit, M.Timber));
      z += th + 0.22;
    }
    out.push(cyl(cx, cy, 0.04, z - 0.1, z + 0.5, M.Gold), ell(cx, cy, z + 0.55, 0.07, 0.07, 0.07, M.Gold));
    return out;
  }
  // wooden lookout tower on a stone base
  out.push(box(cx - 0.6, cy - 0.6, 0, cx + 0.6, cy + 0.6, 0.35, M.StoneBlock));
  for (const [dx, dy] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) out.push(box(cx + dx - 0.06, cy + dy - 0.06, 0.35, cx + dx + 0.06, cy + dy + 0.06, 2.0, M.Log));
  out.push(box(cx - 0.62, cy - 0.62, 1.95, cx + 0.62, cy + 0.62, 2.05, M.Plank));
  out.push(box(cx - 0.55, cy + 0.5, 2.05, cx + 0.55, cy + 0.56, 2.35, M.Plank), box(cx + 0.5, cy - 0.55, 2.05, cx + 0.56, cy + 0.55, 2.35, M.Plank));
  for (const [dx, dy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) out.push(box(cx + dx - 0.04, cy + dy - 0.04, 2.05, cx + dx + 0.04, cy + dy + 0.04, 2.6, M.Log));
  out.push(hip(cx - 0.72, cy - 0.72, cx + 0.72, cy + 0.72, 2.6, 0.55, M.Thatch));
  out.push(box(cx + 0.05, cy + 0.62, 0.35, cx + 0.3, cy + 0.66, 1.95, M.Plank)); // ladder
  out.push(...banner(cx + 0.5, cy + 0.5, 3.3, M.ClothRed));
  return out;
}

function safehouse(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  if (poke) {
    // Secret Base: a big bush mound with a door
    out.push(ell(w / 2, h / 2 - 0.1, 0.35, 1.25, 0.85, 0.85, M.Leaves, 0), ell(w / 2 - 0.7, h / 2, 0.3, 0.6, 0.5, 0.55, M.Leaves, 1), ell(w / 2 + 0.75, h / 2 - 0.15, 0.3, 0.55, 0.5, 0.6, M.Leaves, 2));
    out.push(box(w / 2 - 0.22, h - 0.55, 0, w / 2 + 0.22, h - 0.25, 0.48, M.StoneDark));
    out.push(cyl(w / 2 + 0.7, h - 0.4, 0.025, 0, 0.9, M.Timber), box(w / 2 + 0.71, h - 0.4, 0.6, w / 2 + 0.73, h - 0.12, 0.85, M.ClothRed));
    return out;
  }
  // earth-sheltered bunker: low stone walls, sod roof, heavy door
  out.push(box(0.2, 0.2, 0, w - 0.2, h - 0.25, 0.5, M.StoneBlock));
  out.push(hip(0.1, 0.1, w - 0.1, h - 0.15, 0.45, 0.45, M.Sod));
  out.push(...doorY(w / 2 - 0.25, h - 0.25, 0.5, 0.45, M.DoorWood, M.StoneDark), box(w / 2 - 0.3, h - 0.26, 0.42, w / 2 + 0.3, h - 0.18, 0.5, M.StoneDark));
  out.push(...windowY(0.5, h - 0.25, 0.2, 0.2, 0.12, M.StoneDark, M.StoneBlock), ...windowY(w - 0.7, h - 0.25, 0.2, 0.2, 0.12, M.StoneDark, M.StoneBlock));
  return out;
}

function campfire(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  const cx = w / 2, cy = h / 2;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    out.push(ell(cx + Math.cos(a) * 0.3, cy + Math.sin(a) * 0.3, 0.05, 0.08, 0.08, 0.07, M.Rock, i));
  }
  out.push(cyl(cx, cy, 0.24, 0, 0.03, M.Ash));
  out.push(box(cx - 0.2, cy - 0.04, 0.03, cx + 0.2, cy + 0.04, 0.1, M.Log), box(cx - 0.04, cy - 0.2, 0.06, cx + 0.04, cy + 0.2, 0.13, M.Log));
  if (poke) {
    // camp tent with a Poké Ball on the front
    out.push(gable(0.1, 0.1, 1.0, 0.9, 0, 0.7, M.ClothRed, 'y'), box(0.48, 0.905, 0.12, 0.62, 0.92, 0.26, M.PokeBall));
    out.push(box(cx + 0.45, cy + 0.35, 0, cx + 0.85, cy + 0.5, 0.18, M.Log));
  } else {
    // log seats and a cooking pot on a tripod
    out.push(box(cx - 0.85, cy - 0.1, 0, cx - 0.55, cy + 0.35, 0.16, M.Log), box(cx + 0.3, cy + 0.5, 0, cx + 0.75, cy + 0.78, 0.16, M.Log));
    for (const [dx, dy] of [[-0.25, -0.15], [0.25, -0.15], [0, 0.27]]) out.push(box(cx + dx * 0.9 - 0.02, cy + dy * 0.9 - 0.02, 0, cx + dx * 0.9 + 0.02, cy + dy * 0.9 + 0.02, 0.62, M.Timber));
    out.push(ell(cx, cy, 0.45, 0.13, 0.13, 0.1, M.Metal));
  }
  return out;
}

function converter(w: number, h: number, poke: boolean): Parts {
  const out: Parts = [];
  if (poke) {
    // Mega machine: metal housing, glass tank with a glowing Mega Stone, pipes, screen
    out.push(box(0.3, 0.3, 0, w - 0.3, h - 0.6, 0.85, M.Metal), box(0.25, 0.25, 0.85, w - 0.25, h - 0.55, 0.95, M.PlasterWhite));
    out.push(cyl(w / 2 + 0.3, h / 2 - 0.2, 0.42, 0.95, 1.7, M.Glass), cyl(w / 2 + 0.3, h / 2 - 0.2, 0.46, 1.7, 1.82, M.Metal));
    out.push(...move(crystalParts(0.9), w / 2 + 0.3, h / 2 - 0.2, 1.0));
    out.push(cyl(0.6, h - 0.7, 0.1, 0.95, 1.5, M.Metal), cyl(1.0, h - 0.7, 0.07, 0.95, 1.3, M.Metal));
    out.push(box(0.6, h - 0.61, 0.35, 1.4, h - 0.56, 0.7, M.GlassLit), ...doorY(w - 1.0, h - 0.6, 0.45, 0.6, M.DoorGlass, M.Metal));
    out.push(box(w - 0.3, 0.6, 0.4, w - 0.25, 1.2, 0.75, M.Crystal));
    return out;
  }
  // stone kiln with a chimney and glowing furnace mouth
  out.push(box(0.4, 0.4, 0, w - 0.5, h - 0.7, 0.8, M.StoneBrick), ell(w / 2 - 0.05, h / 2 - 0.15, 0.8, 1.0, 0.85, 0.55, M.StoneBrick));
  out.push(box(w - 1.1, 0.5, 0.6, w - 0.7, 0.9, 2.3, M.StoneBrick), box(w - 1.14, 0.46, 2.3, w - 0.66, 0.94, 2.42, M.StoneDark));
  out.push(box(w / 2 - 0.3, h - 0.71, 0.08, w / 2 + 0.25, h - 0.66, 0.5, M.Fire), box(w / 2 - 0.38, h - 0.7, 0.5, w / 2 + 0.33, h - 0.62, 0.58, M.StoneDark));
  out.push(ell(0.55, h - 0.35, 0.1, 0.25, 0.2, 0.18, M.Rock, 1), ell(0.85, h - 0.25, 0.08, 0.18, 0.15, 0.13, M.Rock, 2));
  out.push(...move(crystalParts(0.5), w - 0.45, h - 0.35, 0));
  out.push(crate(w - 0.85, h - 0.45, 0.22));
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
  // materials: a pile of stone blocks, logs and a crate
  out.push(box(0.25, h - 0.55, 0, 0.55, h - 0.3, 0.14, M.StoneBlock), box(0.3, h - 0.5, 0.14, 0.5, h - 0.33, 0.26, M.StoneBlock));
  out.push(box(w - 0.7, 0.25, 0, w - 0.3, 0.33, 0.08, M.Log), box(w - 0.7, 0.35, 0, w - 0.3, 0.43, 0.08, M.Log), box(w - 0.68, 0.3, 0.08, w - 0.32, 0.38, 0.16, M.Log));
  out.push(crate(0.6, h - 0.45, 0.18));
  return out;
}

// ---------------------------------------------------------------- entry points

export function buildingModel(b: BuildingSpec): Prim[] {
  const poke = b.look === 'pokemon';
  const { w, h } = b;
  let parts: Parts;
  switch (b.kind) {
    case 'command': parts = poke ? commandPokemon(w, h, b.tier) : commandMedieval(w, h, b.tier); break;
    case 'center': parts = center(w, h, poke); break;
    case 'storehouse': parts = storehouse(w, h, poke); break;
    case 'training': parts = training(w, h, poke); break;
    case 'lab': parts = lab(w, h, poke); break;
    case 'altar': parts = altar(w, h, poke, b.variant); break;
    case 'mine': parts = mine(w, h, poke); break;
    case 'watchtower': parts = watchtower(w, h, poke); break;
    case 'safehouse': parts = safehouse(w, h, poke); break;
    case 'campfire': parts = campfire(w, h, poke); break;
    case 'converter': parts = converter(w, h, poke); break;
  }
  return b.construction ? underConstruction(parts, w, h) : parts;
}

export function buildingHeight(b: BuildingSpec): number {
  return Math.min(3.5, topOf(buildingModel(b)));
}
