// Placeholder pixel art pack, drawn in code in a PMD / Gen 3 Pokémon-like palette.
// Swap this file for another ArtPack to try a different (e.g. non-pixel) art style.
import type { BuildingLook } from '../config';
import { Ground, Prop, RampPart, type BuildingKind, type GameMap } from '../sim/map';
import { hash2 } from '../sim/rng';
import type { ArtPack, BuildingArt, PropArt } from './ArtPack';
import { Pix, mix, shade, type RGB } from './pixel';

const GRASS = { base: [112, 196, 88] as RGB, dark: [80, 164, 72] as RGB, light: [152, 220, 112] as RGB, deep: [56, 132, 56] as RGB };
const HIGH = { base: [164, 200, 100] as RGB, dark: [132, 168, 76] as RGB, light: [200, 224, 132] as RGB, deep: [104, 140, 60] as RGB };
const PATH = { base: [224, 192, 136] as RGB, dark: [196, 160, 108] as RGB, light: [240, 216, 168] as RGB, pebble: [168, 136, 96] as RGB };
const WATER = { base: [72, 148, 232] as RGB, dark: [56, 120, 208] as RGB, light: [136, 196, 248] as RGB, foam: [228, 244, 255] as RGB, shallow: [112, 180, 244] as RGB };
const ROCKWALL = { base: [176, 136, 96] as RGB, dark: [128, 96, 64] as RGB, light: [212, 176, 128] as RGB, line: [96, 68, 48] as RGB };
const STEP = { top: [220, 204, 172] as RGB, mid: [188, 168, 136] as RGB, dark: [132, 112, 88] as RGB };

const cache = new Map<string, unknown>();
function memo<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

export const pixelPack: ArtPack = {
  id: 'pixel-placeholder',
  smoothTerrain: false,

  tileTop(map, i, j, T, mode) {
    const p = new Pix(T, T);
    const k = map.idx(i, j);
    const g = map.ground[k];
    const raised = map.raised(i, j);
    const isRamp = map.ramp[k] !== RampPart.None;
    const gx = i * T, gy = j * T; // global pixel origin, so noise continues across tiles

    if (g === Ground.Water) drawWater(p, map, i, j, T, gx, gy);
    else if (g === Ground.Path && !isRamp) drawPath(p, map, i, j, T, gx, gy);
    else drawGrass(p, T, gx, gy, map.level[k] ? HIGH : GRASS, g === Ground.Flowers);

    if (isRamp) drawStairs(p, T, gy);

    // cliff edges: which neighbours are lower?
    if (raised && !isRamp) {
      const lower = (di: number, dj: number) => {
        const ni = i + di, nj = j + dj;
        if (!map.inside(ni, nj)) return false;
        return !map.raised(ni, nj) || (map.ramp[map.idx(ni, nj)] !== RampPart.None && dj !== -1);
      };
      const edges = { n: lower(0, -1), s: lower(0, 1), w: lower(-1, 0), e: lower(1, 0) };
      if (mode === 'flat') drawFlatWalls(p, T, gx, gy, edges);
      else drawLip(p, T, edges);
    }
    return p.img;
  },

  cliffFace(T, facePx) {
    return memo(`face:${T}:${facePx}`, () => drawCliffFace(T, facePx));
  },

  prop(kind, variant, T) {
    return memo(`prop:${kind}:${variant % 4}:${T}`, () =>
      kind === 'tree' ? drawTree(T, variant % 4) : kind === 'rock' ? drawRock(T, variant % 4) : drawBush(T, variant % 4));
  },

  building(kind, look, w, h, T) {
    return memo(`bld:${kind}:${look}:${w}:${h}:${T}`, () => drawBuilding(kind, look, w, h, T));
  },

  minimapColor(map, i, j) {
    const k = map.idx(i, j);
    if (map.building[k] >= 0) return [240, 232, 200];
    if (map.prop[k] === Prop.Tree) return [40, 112, 56];
    if (map.prop[k] === Prop.Rock) return [150, 150, 160];
    if (map.prop[k] === Prop.Bush) return [200, 80, 120];
    if (map.ground[k] === Ground.Water) return WATER.base;
    if (map.ramp[k]) return STEP.mid;
    if (map.ground[k] === Ground.Path) return PATH.base;
    return map.level[k] ? HIGH.dark : GRASS.dark;
  },
};

// ---------------- ground ----------------

function drawGrass(p: Pix, T: number, gx: number, gy: number, pal: typeof GRASS, flowers: boolean) {
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const r = hash2(gx + x, gy + y, 1);
      p.set(x, y, r < 0.06 ? pal.dark : r > 0.965 ? pal.light : pal.base);
    }
  // grass tufts, like the marks on Gen 3 grass tiles
  const count = Math.max(1, Math.round((T * T) / 170));
  for (let t = 0; t < count; t++) {
    const tx = Math.floor(hash2(gx, gy, 10 + t) * (T - 4)) + 1;
    const ty = Math.floor(hash2(gx, gy, 20 + t) * (T - 4)) + 2;
    p.set(tx, ty, pal.dark); p.set(tx + 1, ty + 1, pal.dark); p.set(tx + 2, ty, pal.dark);
    p.set(tx + 3, ty + 1, pal.dark); p.set(tx + 4, ty, pal.dark);
    p.set(tx + 1, ty, pal.light); p.set(tx + 3, ty, pal.light);
  }
  if (flowers) {
    const cols: RGB[] = [[248, 248, 248], [248, 112, 112], [248, 200, 72]];
    const fc = Math.max(2, Math.round(T / 10));
    for (let f = 0; f < fc; f++) {
      const fx = 1 + Math.floor(hash2(gx, gy, 40 + f) * (T - 3));
      const fy = 1 + Math.floor(hash2(gx, gy, 50 + f) * (T - 3));
      const petal = cols[f % cols.length];
      p.set(fx, fy - 1, petal); p.set(fx - 1, fy, petal); p.set(fx + 1, fy, petal); p.set(fx, fy + 1, petal);
      p.set(fx, fy, [248, 216, 72]);
      p.set(fx, fy + 2, pal.deep);
    }
  }
}

function drawPath(p: Pix, map: GameMap, i: number, j: number, T: number, gx: number, gy: number) {
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const r = hash2(gx + x, gy + y, 2);
      p.set(x, y, r < 0.08 ? PATH.dark : r > 0.97 ? PATH.light : PATH.base);
    }
  const pc = Math.max(1, Math.round(T / 12));
  for (let f = 0; f < pc; f++) {
    const fx = 1 + Math.floor(hash2(gx, gy, 60 + f) * (T - 3));
    const fy = 1 + Math.floor(hash2(gx, gy, 70 + f) * (T - 3));
    p.set(fx, fy, PATH.pebble); p.set(fx + 1, fy, PATH.pebble); p.set(fx, fy - 1, PATH.light);
  }
  // ragged grass border toward non-path neighbours
  const isPath = (di: number, dj: number) => {
    const ni = i + di, nj = j + dj;
    if (!map.inside(ni, nj)) return true;
    const g = map.ground[map.idx(ni, nj)];
    return g === Ground.Path || g === Ground.Water;
  };
  const edge = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
  for (const [di, dj] of edge) {
    if (isPath(di, dj)) continue;
    for (let s = 0; s < T; s++) {
      const depth = 1 + Math.floor(hash2(gx + s * (di ? 0 : 1), gy + s * (dj ? 0 : 1), 3 + di * 3 + dj) * 2);
      for (let d = 0; d < depth; d++) {
        const x = di === 0 ? s : di < 0 ? d : T - 1 - d;
        const y = dj === 0 ? s : dj < 0 ? d : T - 1 - d;
        p.set(x, y, d === depth - 1 ? GRASS.dark : GRASS.base);
      }
    }
  }
}

function drawWater(p: Pix, map: GameMap, i: number, j: number, T: number, gx: number, gy: number) {
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) p.set(x, y, hash2(gx + x, gy + y, 4) < 0.05 ? WATER.dark : WATER.base);
  const waves = Math.max(1, Math.round(T / 9));
  for (let w = 0; w < waves; w++) {
    const wx = Math.floor(hash2(gx, gy, 80 + w) * (T - 5));
    const wy = 2 + Math.floor(hash2(gx, gy, 90 + w) * (T - 4));
    for (let s = 0; s < 4; s++) p.set(wx + s, wy, WATER.light);
    p.set(wx + 1, wy + 1, WATER.dark); p.set(wx + 2, wy + 1, WATER.dark);
  }
  const land = (di: number, dj: number) => {
    const ni = i + di, nj = j + dj;
    return map.inside(ni, nj) && map.ground[map.idx(ni, nj)] !== Ground.Water;
  };
  const sides = { n: land(0, -1), s: land(0, 1), w: land(-1, 0), e: land(1, 0) };
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      let d = 99;
      if (sides.n) d = Math.min(d, y);
      if (sides.s) d = Math.min(d, T - 1 - y);
      if (sides.w) d = Math.min(d, x);
      if (sides.e) d = Math.min(d, T - 1 - x);
      if (d === 0) p.set(x, y, WATER.foam);
      else if (d === 1) p.set(x, y, WATER.light);
      else if (d === 2 || (d === 3 && T >= 24)) p.set(x, y, WATER.shallow);
    }
}

function drawStairs(p: Pix, T: number, gy: number) {
  const step = Math.max(3, Math.round(T / 4));
  for (let y = 0; y < T; y++) {
    const s = (gy + y) % step;
    const c = s === 0 ? STEP.top : s === step - 1 ? STEP.dark : STEP.mid;
    for (let x = 0; x < T; x++) p.set(x, y, hash2(x, gy + y, 5) < 0.05 ? STEP.dark : c);
  }
}

function drawLip(p: Pix, T: number, e: { n: boolean; s: boolean; w: boolean; e: boolean }) {
  for (let s = 0; s < T; s++) {
    if (e.s) { p.set(s, T - 1, HIGH.light); }
    if (e.n) { p.set(s, 0, HIGH.deep); }
    if (e.w) { p.set(0, s, HIGH.deep); }
    if (e.e) { p.set(T - 1, s, HIGH.light); }
  }
}

/** Style 1: cliffs drawn flat, like the rock walls of Mystery Dungeon. */
function drawFlatWalls(p: Pix, T: number, gx: number, gy: number, e: { n: boolean; s: boolean; w: boolean; e: boolean }) {
  const thin = Math.max(2, Math.round(T * 0.3));
  const thick = Math.max(4, Math.round(T * 0.6));
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      let d = 99, band = 0;
      if (e.s && T - 1 - y < thick) { d = T - 1 - y; band = thick; }
      if (e.n && y < thin && y < d) { d = y; band = thin; }
      if (e.w && x < thin && x < d) { d = x; band = thin; }
      if (e.e && T - 1 - x < thin && T - 1 - x < d) { d = T - 1 - x; band = thin; }
      if (d === 99) continue;
      const crack = hash2(gx + x, 7, 6) < 0.12;
      let c = ROCKWALL.base;
      if (d === band - 1) c = ROCKWALL.light; // rim at the top of the wall
      else if (d === 0) c = ROCKWALL.line;
      else if (crack) c = ROCKWALL.dark;
      else if (hash2(gx + x, gy + y, 8) < 0.08) c = ROCKWALL.dark;
      p.set(x, y, c);
    }
}

function drawCliffFace(T: number, facePx: number): HTMLCanvasElement {
  const W = T * 4;
  const p = new Pix(W, facePx);
  const cracks: number[] = [];
  for (let x = 0; x < W; x += Math.max(3, Math.round(T / 3))) cracks.push(x + Math.floor(hash2(x, 0, 11) * 3));
  for (let y = 0; y < facePx; y++)
    for (let x = 0; x < W; x++) {
      const t = y / facePx;
      let c = mix(ROCKWALL.light, ROCKWALL.base, Math.min(1, t * 1.6));
      if (t > 0.8) c = ROCKWALL.dark;
      if (hash2(x, y, 12) < 0.06) c = shade(c, 0.82);
      p.set(x, y, c);
    }
  for (const cx of cracks) {
    let x = cx;
    for (let y = 2; y < facePx - 1; y++) {
      if (hash2(cx, y, 13) < 0.25) x += hash2(cx, y, 14) < 0.5 ? -1 : 1;
      const wx = ((x % W) + W) % W;
      p.set(wx, y, ROCKWALL.line);
      p.set((wx + 1) % W, y, shade(ROCKWALL.light, 1.05));
    }
  }
  // strata lines
  for (const f of [0.4, 0.7]) {
    const sy = Math.round(facePx * f);
    for (let x = 0; x < W; x++) if (hash2(x >> 2, sy, 15) < 0.6) p.set(x, sy, ROCKWALL.dark);
  }
  // grass overhang along the top
  for (let x = 0; x < W; x++) {
    const drip = 1 + Math.floor(hash2(x, 0, 16) * (hash2(x >> 1, 0, 17) < 0.3 ? 3 : 1.6));
    for (let y = 0; y < drip; y++) p.set(x, y, y === drip - 1 ? HIGH.deep : HIGH.dark);
  }
  for (let x = 0; x < W; x++) p.set(x, facePx - 1, ROCKWALL.line);
  return p.done();
}

// ---------------- props ----------------

function drawTree(T: number, v: number): PropArt {
  const sc = [1, 0.92, 1.06, 0.97][v];
  const w = Math.round(T * 1.45 * sc), h = Math.round(T * 2.15 * sc);
  const p = new Pix(w + 2, h + 2);
  const cx = (w + 2) / 2;
  const leaf: RGB[] = [[64, 156, 72], [56, 148, 88], [72, 160, 64], [60, 150, 80]];
  const base = leaf[v];
  const dark = shade(base, 0.68), light = mix(base, [168, 224, 120], 0.55), deep = shade(base, 0.5);
  // trunk
  const tw = Math.max(3, Math.round(T * 0.26));
  const trunkTop = h * 0.62, trunkBot = h - 1;
  for (let y = Math.floor(trunkTop); y <= trunkBot; y++)
    for (let x = Math.floor(cx - tw / 2); x < cx + tw / 2; x++) {
      const edge = x < cx - tw / 2 + 1 ? 0.7 : x >= cx + tw / 2 - 1 ? 0.8 : 1;
      p.set(x, y, shade([150, 100, 60], edge));
    }
  // canopy: one big blob with lobes
  const ccy = h * 0.4, rx = T * 0.66 * sc, ry = T * 0.6 * sc;
  const col = (_x: number, _y: number, nx: number, ny: number): RGB => {
    const l = -nx * 0.55 - ny * 0.75;
    if (l > 0.55) return light;
    if (l < -0.45) return deep;
    if (l < -0.05) return dark;
    return base;
  };
  p.ellipse(cx, ccy + ry * 0.15, rx, ry * 0.85, col);
  p.ellipse(cx - rx * 0.45, ccy - ry * 0.2, rx * 0.55, ry * 0.55, col);
  p.ellipse(cx + rx * 0.42, ccy - ry * 0.15, rx * 0.58, ry * 0.58, col);
  p.ellipse(cx, ccy - ry * 0.55, rx * 0.55, ry * 0.5, col);
  // leaf texture
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++)
      if (p.alpha(x, y) && y < trunkTop + 2 && hash2(x, y, 30 + v) < 0.08) p.set(x, y, dark);
  p.outline(0.4);
  return { canvas: p.done(), anchorX: cx, anchorY: h };
}

function drawRock(T: number, v: number): PropArt {
  const w = Math.round(T * 1.15), h = Math.round(T * 0.95);
  const p = new Pix(w + 2, h + 2);
  const tint: RGB[] = [[168, 164, 172], [176, 164, 148], [160, 160, 176], [172, 168, 160]];
  const base = tint[v], dark = shade(base, 0.68), light = mix(base, [240, 240, 240], 0.5);
  const col = (_x: number, _y: number, nx: number, ny: number): RGB => {
    const l = -nx * 0.5 - ny * 0.8;
    return l > 0.5 ? light : l < -0.3 ? dark : base;
  };
  const cx = (w + 2) / 2;
  p.ellipse(cx + T * 0.18, h * 0.66, T * 0.3, T * 0.24, col);
  p.ellipse(cx - T * 0.08, h * 0.55, T * 0.42, T * 0.36, col);
  for (let k = 0; k < 3; k++) {
    const x0 = Math.round(cx - T * 0.25 + hash2(v, k, 31) * T * 0.4), y0 = Math.round(h * 0.45 + hash2(v, k, 32) * T * 0.2);
    p.set(x0, y0, dark); p.set(x0 + 1, y0 + 1, dark);
  }
  p.outline(0.38);
  return { canvas: p.done(), anchorX: cx, anchorY: h * 0.85 };
}

function drawBush(T: number, v: number): PropArt {
  const w = Math.round(T * 1.1), h = Math.round(T * 1.0);
  const p = new Pix(w + 2, h + 2);
  const base: RGB = [72, 168, 80], dark = shade(base, 0.68), light = mix(base, [176, 232, 128], 0.5);
  const col = (_x: number, _y: number, nx: number, ny: number): RGB => {
    const l = -nx * 0.5 - ny * 0.8;
    return l > 0.5 ? light : l < -0.35 ? dark : base;
  };
  const cx = (w + 2) / 2;
  p.ellipse(cx, h * 0.58, T * 0.5, T * 0.38, col);
  p.ellipse(cx - T * 0.22, h * 0.45, T * 0.26, T * 0.24, col);
  p.ellipse(cx + T * 0.2, h * 0.42, T * 0.28, T * 0.25, col);
  const berry: RGB = [[72, 104, 232], [232, 88, 120], [248, 152, 64], [160, 96, 216]][v] as RGB;
  const n = Math.max(4, Math.round(T / 4));
  const bs = T >= 24 ? 2 : 1;
  for (let k = 0; k < n; k++) {
    const bx = Math.round(cx - T * 0.38 + hash2(v, k, 33) * T * 0.72);
    const by = Math.round(h * 0.3 + hash2(v, k, 34) * T * 0.5);
    if (!p.alpha(bx, by)) continue;
    p.rect(bx, by, bs, bs, berry);
    p.set(bx, by, mix(berry, [255, 255, 255], 0.6));
  }
  p.outline(0.38);
  return { canvas: p.done(), anchorX: cx, anchorY: h * 0.88 };
}

// ---------------- buildings ----------------

function drawBuilding(kind: BuildingKind, look: BuildingLook, w: number, h: number, T: number): BuildingArt {
  if (look === 'town') return kind === 'main' ? townMain(w, h, T) : townSmall(w, h, T);
  return kind === 'main' ? pmdMain(w, h, T) : pmdSmall(w, h, T);
}

function wallBase(p: Pix, wall: RGB, trim: RGB, T: number) {
  const base = Math.max(2, Math.round(p.h * 0.16));
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      let c = y >= p.h - base ? trim : wall;
      if (y === p.h - base) c = shade(trim, 0.8);
      if (hash2(x, y, 40) < 0.03) c = shade(c, 0.94);
      p.set(x, y, c);
    }
  void T;
}

function windowAt(p: Pix, x: number, y: number, w: number, h: number) {
  const frame: RGB = [88, 88, 104];
  p.rect(x, y, w, h, frame);
  p.rect(x + 1, y + 1, w - 2, h - 2, [152, 200, 240]);
  for (let k = 0; k < Math.min(w, h) - 2; k++) p.set(x + 1 + k, y + h - 2 - k, [216, 240, 255]);
  p.rect(x + Math.floor(w / 2), y + 1, 1, h - 2, frame);
}

function roofShingles(T: number, base: RGB): HTMLCanvasElement {
  const p = new Pix(T, T);
  const row = Math.max(3, Math.round(T / 6));
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const r = Math.floor(y / row);
      const inRow = y % row;
      const off = (r % 2) * Math.round(T / 8);
      let c = base;
      if (inRow === row - 1) c = shade(base, 0.7);
      else if (inRow === 0) c = mix(base, [255, 255, 255], 0.25);
      if ((x + off) % Math.max(4, Math.round(T / 4)) === 0 && inRow !== 0) c = shade(base, 0.78);
      p.set(x, y, c);
    }
  return p.done();
}

function townMain(w: number, h: number, T: number): BuildingArt {
  const wallH = 1.6;
  const fw = w * T, fh = Math.round(wallH * T);
  const cream: RGB = [248, 236, 208], trim: RGB = [216, 200, 168], red: RGB = [216, 72, 64];
  const front = new Pix(fw, fh);
  wallBase(front, cream, trim, T);
  const band = Math.max(3, Math.round(fh * 0.2));
  front.rect(0, 0, fw, band, red);
  front.rect(0, 0, fw, 1, mix(red, [255, 255, 255], 0.4));
  front.rect(0, band - 1, fw, 1, shade(red, 0.7));
  // emblem on the band: white disc with a green leaf dot
  const er = Math.max(2, band * 0.4);
  front.ellipse(fw / 2, band / 2, er, er, [248, 248, 248]);
  front.ellipse(fw / 2, band / 2, er * 0.45, er * 0.45, [96, 184, 96]);
  // glass double door
  const dw = Math.round(T * 1.1), dh = Math.round(fh * 0.55);
  const dx = Math.round(fw / 2 - dw / 2), dy = fh - dh;
  front.rect(dx - 1, dy - 1, dw + 2, dh + 1, [96, 96, 112]);
  front.rect(dx, dy, dw, dh, [160, 208, 248]);
  front.rect(dx + Math.floor(dw / 2), dy, 1, dh, [96, 96, 112]);
  for (let k = 0; k < Math.min(dw, dh) / 2; k++) front.set(dx + 2 + k, dy + dh - 3 - k, [224, 244, 255]);
  // windows
  const ww = Math.round(T * 0.7), wh = Math.round(T * 0.45);
  windowAt(front, Math.round(T * 0.35), band + Math.round(T * 0.25), ww, wh);
  windowAt(front, fw - Math.round(T * 0.35) - ww, band + Math.round(T * 0.25), ww, wh);

  const side = new Pix(h * T, fh);
  wallBase(side, cream, trim, T);
  side.rect(0, 0, h * T, band, red);
  side.rect(0, band - 1, h * T, 1, shade(red, 0.7));
  windowAt(side, Math.round(h * T / 2 - ww / 2), band + Math.round(T * 0.25), ww, wh);

  return { wallHeight: wallH, roof: 'hip', roofHeight: 1.0, overhang: 0.15, front: front.done(), side: side.done(), roofTex: roofShingles(T, red) };
}

function townSmall(w: number, h: number, T: number): BuildingArt {
  const wallH = 1.1;
  const fw = w * T, fh = Math.round(wallH * T);
  const wall: RGB = [240, 224, 184], trim: RGB = [184, 136, 96];
  const front = new Pix(fw, fh);
  wallBase(front, wall, trim, T);
  const dw = Math.max(4, Math.round(T * 0.55)), dh = Math.round(fh * 0.65);
  const dx = Math.round(T * 0.25);
  front.rect(dx - 1, fh - dh - 1, dw + 2, dh + 1, [96, 64, 40]);
  front.rect(dx, fh - dh, dw, dh, [168, 112, 64]);
  front.set(dx + dw - 2, fh - dh / 2, [248, 216, 72]);
  windowAt(front, fw - Math.round(T * 0.95), Math.round(fh * 0.22), Math.round(T * 0.6), Math.round(T * 0.42));
  const side = new Pix(h * T, fh);
  wallBase(side, wall, trim, T);
  windowAt(side, Math.round(h * T / 2 - T * 0.3), Math.round(fh * 0.22), Math.round(T * 0.6), Math.round(T * 0.42));
  return { wallHeight: wallH, roof: 'gable', roofHeight: 0.75, overhang: 0.12, front: front.done(), side: side.done(), roofTex: roofShingles(T, [88, 128, 208]) };
}

function logs(p: Pix, base: RGB, T: number) {
  const row = Math.max(3, Math.round(T / 5));
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const r = y % row;
      let c = r === 0 ? mix(base, [255, 255, 255], 0.2) : r === row - 1 ? shade(base, 0.7) : base;
      if (hash2(x >> 2, Math.floor(y / row), 41) < 0.15 && r !== 0) c = shade(c, 0.88);
      p.set(x, y, c);
    }
}

function thatch(T: number, base: RGB, leaves: boolean): HTMLCanvasElement {
  const p = new Pix(T, T);
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const streak = hash2(x, Math.floor(y / 3), 42);
      let c = streak < 0.2 ? shade(base, 0.8) : streak > 0.85 ? mix(base, [255, 240, 200], 0.4) : base;
      if (leaves && hash2(x >> 2, y >> 2, 43) < 0.12) c = [96, 168, 72];
      p.set(x, y, c);
    }
  return p.done();
}

function pmdMain(w: number, h: number, T: number): BuildingArt {
  const wallH = 0.9;
  const fw = w * T, fh = Math.round(wallH * T);
  const wood: RGB = [184, 128, 80];
  const front = new Pix(fw, fh);
  logs(front, wood, T);
  // arched doorway
  const dw = Math.round(T * 1.1), dh = fh - 1;
  const dcx = fw / 2;
  for (let y = fh - dh; y < fh; y++)
    for (let x = Math.floor(dcx - dw / 2) - 1; x <= Math.ceil(dcx + dw / 2); x++) {
      const nx = (x + 0.5 - dcx) / (dw / 2), ny = (y - (fh - dh + dw / 2)) / (dw / 2);
      const inArch = y > fh - dh + dw / 2 ? Math.abs(nx) <= 1 : nx * nx + ny * ny <= 1;
      const inRim = y > fh - dh + dw / 2 - 1 ? Math.abs(nx) <= 1.2 : nx * nx + ny * ny <= 1.35;
      if (inArch) front.set(x, y, [56, 36, 28]);
      else if (inRim) front.set(x, y, [120, 80, 48]);
    }
  // little round windows
  front.ellipse(T * 0.7, fh * 0.45, T * 0.2, T * 0.2, [96, 64, 40]);
  front.ellipse(T * 0.7, fh * 0.45, T * 0.13, T * 0.13, [248, 216, 120]);
  front.ellipse(fw - T * 0.7, fh * 0.45, T * 0.2, T * 0.2, [96, 64, 40]);
  front.ellipse(fw - T * 0.7, fh * 0.45, T * 0.13, T * 0.13, [248, 216, 120]);
  const side = new Pix(h * T, fh);
  logs(side, wood, T);
  return { wallHeight: wallH, roof: 'dome', roofHeight: 1.6, overhang: 0.25, front: front.done(), side: side.done(), roofTex: thatch(T, [216, 168, 88], true) };
}

function pmdSmall(w: number, h: number, T: number): BuildingArt {
  const wallH = 0.35;
  const fw = w * T, fh = Math.max(3, Math.round(wallH * T));
  const cloth: RGB = [240, 224, 192];
  const front = new Pix(fw, fh);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) front.set(x, y, y === 0 ? shade(cloth, 0.8) : cloth);
  front.rect(Math.round(fw / 2 - T * 0.3), 0, Math.round(T * 0.6), fh, [72, 48, 40]);
  const side = new Pix(h * T, fh);
  for (let y = 0; y < fh; y++) for (let x = 0; x < h * T; x++) side.set(x, y, y === 0 ? shade(cloth, 0.8) : cloth);
  // striped tent cloth
  const roof = new Pix(T, T);
  const stripe = Math.max(2, Math.round(T / 4));
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const red = Math.floor(x / stripe) % 2 === 0;
      let c: RGB = red ? [224, 88, 72] : [248, 236, 208];
      if (hash2(x, y, 44) < 0.04) c = shade(c, 0.9);
      roof.set(x, y, c);
    }
  return { wallHeight: wallH, roof: 'tent', roofHeight: 1.35, overhang: 0.08, front: front.done(), side: side.done(), roofTex: roof.done() };
}
