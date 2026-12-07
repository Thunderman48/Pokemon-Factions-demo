// Small math/colour helpers shared by the art bake (runs in a Web Worker: no DOM here).

export type RGB = [number, number, number];

export function hex(h: string): RGB {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function ramp(...hs: string[]): RGB[] {
  return hs.map(hex);
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scale(c: RGB, f: number): RGB {
  return [c[0] * f, c[1] * f, c[2] * f];
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Integer hash → [0, 1). */
export function hash2(x: number, y: number, s = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash3(x: number, y: number, z: number, s = 0): number {
  return hash2(x + Math.imul(z | 0, 1013), y - Math.imul(z | 0, 7919), s);
}

/** Smooth value noise in [0, 1]. */
export function noise2(x: number, y: number, s = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise, 0..1. */
export function fbm(x: number, y: number, oct = 3, s = 0): number {
  let sum = 0, amp = 0.5, tot = 0, f = 1;
  for (let o = 0; o < oct; o++) {
    sum += noise2(x * f, y * f, s + o * 17) * amp;
    tot += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / tot;
}

/** 4×4 Bayer matrix, values 0..15 / 16 + 1/32. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x: number, y: number): number {
  return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

/**
 * Pick a colour from a dark→light ramp for a brightness value v in 0..1.
 * dither > 0 blends neighbouring steps with an ordered pattern (painterly packs).
 */
export function pick(r: RGB[], v: number, sx = 0, sy = 0, dither = 0): RGB {
  const n = r.length;
  let f = clamp01(v) * (n - 1);
  if (dither > 0) f += (bayer(sx, sy) - 0.5) * dither;
  const i = Math.max(0, Math.min(n - 1, Math.round(f)));
  return r[i];
}

/**
 * Pick with a grainy random dither instead of an ordered pattern: the look of a 3D render reduced to
 * a small palette (StarCraft-era pre-rendered sprites). Stable per screen pixel.
 */
export function grainPick(r: RGB[], v: number, sx: number, sy: number, grain: number): RGB {
  const n = r.length;
  const f = clamp01(v) * (n - 1) + (hash2(sx, sy, 977) - 0.5) * grain;
  return r[Math.max(0, Math.min(n - 1, Math.round(f)))];
}

export function put(out: Uint8ClampedArray, o: number, c: RGB, a = 255) {
  out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = a;
}

export function vnorm(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
