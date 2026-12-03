// Recolours an art pack with a fixed palette (palette colours only).
// Colours are compared in OKLab (a perceptual colour space). Each ramp is first pushed toward the
// wanted look (more chroma, lifted darks), then every step is matched to a palette colour with a
// small dynamic program that keeps the ramp going from dark to light and avoids repeated steps.
// After the bake, every pixel is snapped to the palette as well (quantize), so blended pixels
// (outlines, drop shadows) never leave it.
import type { RGB } from '../render/util';

type Lab = [number, number, number];

function lin(c: number): number {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function gam(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

export function toLab(c: RGB): Lab {
  const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromLab(p: Lab): RGB {
  const l = (p[0] + 0.3963377774 * p[1] + 0.2158037573 * p[2]) ** 3;
  const m = (p[0] - 0.1055613458 * p[1] - 0.0638541728 * p[2]) ** 3;
  const s = (p[0] - 0.0894841775 * p[1] - 1.291485548 * p[2]) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Colour distance; chroma differences weigh a little more so greens stay green. */
function dist(a: Lab, b: Lab): number {
  const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt(dl * dl + 1.4 * (da * da + db * db));
}

export interface PaletteFit {
  rgb: RGB[];
  lab: Lab[];
  /** Push applied to source colours before matching. */
  chroma: number;
  lift: number;
}

export function makeFit(hexes: string[], chroma: number, lift: number): PaletteFit {
  const rgb = hexes.map((h): RGB => {
    const v = parseInt(h.replace('#', ''), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  });
  return { rgb, lab: rgb.map(toLab), chroma, lift };
}

function pushed(c: RGB, f: PaletteFit): Lab {
  const [L, a, b] = toLab(c);
  return [L + f.lift * (1 - L) * (1 - L) * (L < 0.6 ? 1 : 0.3), a * f.chroma, b * f.chroma];
}

/** Nearest palette colour (after the push). */
export function fitColour(c: RGB, f: PaletteFit): RGB {
  const t = pushed(c, f);
  let best = 0, bd = Infinity;
  for (let k = 0; k < f.lab.length; k++) {
    const d = dist(t, f.lab[k]);
    if (d < bd) { bd = d; best = k; }
  }
  return [...f.rgb[best]] as RGB;
}

/** Match a dark → light ramp to palette colours, keeping it ordered by lightness. */
export function fitRamp(r: RGB[], f: PaletteFit): RGB[] {
  const n = r.length, P = f.lab.length;
  if (n === 0) return [];
  const t = r.map((c) => pushed(c, f));
  const REPEAT = 0.025, SLACK = 0.01;
  // cost[k][p]: best total for steps 0..k with step k = palette colour p
  const cost: number[][] = [], from: number[][] = [];
  for (let k = 0; k < n; k++) {
    cost.push(new Array(P).fill(Infinity));
    from.push(new Array(P).fill(-1));
    for (let p = 0; p < P; p++) {
      const own = dist(t[k], f.lab[p]);
      if (k === 0) { cost[k][p] = own; continue; }
      for (let q = 0; q < P; q++) {
        if (cost[k - 1][q] === Infinity) continue;
        if (f.lab[p][0] < f.lab[q][0] - SLACK) continue; // keep dark → light
        const c = cost[k - 1][q] + own + (p === q ? REPEAT : 0);
        if (c < cost[k][p]) { cost[k][p] = c; from[k][p] = q; }
      }
    }
  }
  let p = 0;
  for (let q = 1; q < P; q++) if (cost[n - 1][q] < cost[n - 1][p]) p = q;
  const out: RGB[] = new Array(n);
  for (let k = n - 1; k >= 0; k--) {
    out[k] = [...f.rgb[p]] as RGB;
    p = from[k][p];
  }
  return out;
}

/** Resample a hand-picked ramp to n steps; `shift` moves the whole ramp lighter (in source steps). */
export function resample(hexes: string[], n: number, f: PaletteFit, shift = 0): RGB[] {
  const src = pickRamp(hexes, f), L = src.length;
  return Array.from({ length: n }, (_, k) => {
    const pos = (n === 1 ? 0 : (k * (L - 1)) / (n - 1)) + shift;
    return [...src[Math.max(0, Math.min(L - 1, Math.round(pos)))]] as RGB;
  });
}

/** Hand-picked ramp (hex list); every colour must be in the palette. */
export function pickRamp(hexes: string[], f: PaletteFit): RGB[] {
  return hexes.map((h) => {
    const v = parseInt(h.replace('#', ''), 16);
    const c: RGB = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    if (!f.rgb.some((p) => p[0] === c[0] && p[1] === c[1] && p[2] === c[2])) throw new Error(`colour ${h} is not in the palette`);
    return c;
  });
}

const isRGB = (v: unknown): v is RGB => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number');
const isRampLike = (v: unknown): v is RGB[] => Array.isArray(v) && v.length > 0 && v.every(isRGB);

/**
 * Recolour a pack colour set: RGB values snap to the nearest palette colour, ramps are fitted.
 * Keys listed in `lists` hold unordered colour lists (flowers etc.) and are snapped colour by colour.
 */
export function remapColours<T>(obj: T, f: PaletteFit, lists: Set<string>, key = ''): T {
  if (isRGB(obj)) return fitColour(obj, f) as T;
  if (isRampLike(obj)) return (lists.has(key) ? obj.map((c) => fitColour(c, f)) : fitRamp(obj, f)) as T;
  if (obj instanceof Map) {
    const m = new Map();
    for (const [k, v] of obj) m.set(k, remapColours(v, f, lists, String(k)));
    return m as T;
  }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) o[k] = remapColours(v, f, lists, k);
    return o as T;
  }
  return obj;
}

/** Snap every opaque pixel of an RGBA buffer to the palette (nearest in OKLab). */
export function quantize(data: Uint8ClampedArray, f: PaletteFit, cache: Map<number, number>) {
  for (let o = 0; o < data.length; o += 4) {
    if (data[o + 3] === 0) continue;
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    let best = cache.get(key);
    if (best === undefined) {
      const lab = toLab([data[o], data[o + 1], data[o + 2]]);
      let bd = Infinity;
      best = 0;
      for (let k = 0; k < f.lab.length; k++) {
        const d = dist(lab, f.lab[k]);
        if (d < bd) { bd = d; best = k; }
      }
      cache.set(key, best);
    }
    const c = f.rgb[best];
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2];
  }
}

/** Every colour in a colour set is a palette colour (dev check). */
export function checkPaletteOnly(obj: unknown, f: PaletteFit, path = ''): string[] {
  const bad: string[] = [];
  const inPal = (c: RGB) => f.rgb.some((p) => p[0] === c[0] && p[1] === c[1] && p[2] === c[2]);
  if (isRGB(obj)) { if (!inPal(obj)) bad.push(path); return bad; }
  if (Array.isArray(obj)) { obj.forEach((v, i) => bad.push(...checkPaletteOnly(v, f, `${path}[${i}]`))); return bad; }
  if (obj instanceof Map) { for (const [k, v] of obj) bad.push(...checkPaletteOnly(v, f, `${path}.${String(k)}`)); return bad; }
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) bad.push(...checkPaletteOnly(v, f, `${path}.${k}`));
  return bad;
}
