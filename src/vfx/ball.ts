// The Poké Ball (owner, 2026-12-08: a small ball that looks round and 3D, a sphere with pixel shading,
// not a flat front view). Each pixel casts a ray at a real sphere seen from the game's camera angle. The
// bottom half is white with the black band and the button; the red top half is hinged at the back and
// opens by an angle. Light comes from the upper left and is rounded to a few shades (pixel shading;
// dithered between shades for the Dithered 16-bit style, 4 shades for Game Boy), with a 1-px dark outline.
// Frames are cached per size, lid angle step and shading.
import { Texture } from 'pixi.js';

export type BallShade = 'steps' | 'dither' | 'gameboy';

const cache = new Map<string, Texture>();
/** The camera looks down at the ball at this angle (like the map). */
const TILT = 0.5;
/** Light direction (from the upper left, in front). */
const L = norm([-0.55, 0.65, 0.55]);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const GB = [0x0f380f, 0x306230, 0x8bac0f, 0x9bbc0f];

function norm(v: number[]) { const l = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / l); }

/** Rotate a view-space point into ball space: undo the camera tilt (around x). */
function toBall(p: number[], tilt: number): [number, number, number] {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return [p[0], p[1] * c + p[2] * s, -p[1] * s + p[2] * c];
}

/** Ball-space point into the lid's own space (the lid turns about the hinge at the back, around x). */
function toLid(p: number[], open: number): [number, number, number] {
  // hinge axis: the line y = 0, z = -1 (the back of the equator)
  const c = Math.cos(open), s = Math.sin(open);
  const y = p[1], z = p[2] + 1;
  return [p[0], y * c - z * s, y * s + z * c - 1];
}

interface Mat { base: number; lit: number; dark: number }
const RED: Mat = { base: 0xe03030, lit: 0xf87870, dark: 0x981820 };
const WHITE: Mat = { base: 0xe8e8e8, lit: 0xffffff, dark: 0xa0a0b0 };
const BLACK: Mat = { base: 0x282830, lit: 0x484858, dark: 0x101018 };
/** The light inside an open ball: the glow colour, brighter where lit. */
function glowMat(c: number): Mat {
  const mix = (k: number) => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; return (Math.round(r + (255 - r) * k) << 16) | (Math.round(g + (255 - g) * k) << 8) | Math.round(b + (255 - b) * k); };
  return { base: mix(0.35), lit: mix(0.6), dark: c };
}
const INNER: Mat = { base: 0xf8f0f0, lit: 0xffffff, dark: 0xd8c8c8 };

/** A ball `d` px wide; `openDeg` 0 = closed. `glow` tints the inside (red for a recall, white for a send-out). */
export function ballTexture(d: number, openDeg: number, shade: BallShade, glow: number | null = null): Texture {
  const step = Math.round(openDeg / 10) * 10;
  const key = `${d}:${step}:${shade}:${glow ?? '-'}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const open = (step * Math.PI) / 180;
  const pad = Math.ceil(d * 0.9); // room for the open lid above
  const W = d + 2, H = d + pad + 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const r = d / 2;
  const cx = W / 2, cy = pad + 1 + r;
  const alpha = new Uint8Array(W * H);
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const ox = (px + 0.5 - cx) / r, oy = -(py + 0.5 - cy) / r;
      const col = shadeAt(ox, oy, open, glow);
      if (col === null) continue;
      const [mat, n] = col;
      let l = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      // spec highlight
      const spec = l > 0.93 && mat !== BLACK;
      let v: number;
      if (shade === 'dither') {
        const t = (BAYER[(px % 4) + (py % 4) * 4] + 0.5) / 16;
        v = l * 2 + (t - 0.5) * 0.9 > 1 ? (l > 0.7 ? 2 : 1) : 0;
      } else v = l > 0.72 ? 2 : l > 0.3 ? 1 : 0;
      let rgb = spec ? 0xffffff : v === 2 ? mat.lit : v === 1 ? mat.base : mat.dark;
      if (shade === 'gameboy') {
        const lum = (((rgb >> 16) & 255) * 0.3 + ((rgb >> 8) & 255) * 0.59 + (rgb & 255) * 0.11) / 255;
        rgb = GB[Math.min(3, Math.floor(lum * 4))];
      }
      const o = (py * W + px) * 4;
      img.data[o] = (rgb >> 16) & 255; img.data[o + 1] = (rgb >> 8) & 255; img.data[o + 2] = rgb & 255; img.data[o + 3] = 255;
      alpha[py * W + px] = 1;
    }
  // 1-px dark outline around the silhouette
  const out = shade === 'gameboy' ? GB[0] : 0x181018;
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      if (alpha[py * W + px]) continue;
      const n = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && alpha[y * W + x] === 1;
      if (n(px - 1, py) || n(px + 1, py) || n(px, py - 1) || n(px, py + 1)) {
        const o = (py * W + px) * 4;
        img.data[o] = (out >> 16) & 255; img.data[o + 1] = (out >> 8) & 255; img.data[o + 2] = out & 255; img.data[o + 3] = 255;
      }
    }
  g.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  cache.set(key, t);
  return t;
}

/** Where the ball's centre sits in its texture (anchor), as fractions. */
export function ballAnchor(d: number): [number, number] {
  const pad = Math.ceil(d * 0.9), H = d + pad + 2;
  return [0.5, (pad + 1 + d / 2) / H];
}

/** What a view ray at (ox, oy) (sphere radius 1) hits: material and normal (view space), or null. */
function shadeAt(ox: number, oy: number, open: number, glow: number | null): [Mat, number[]] | null {
  let best: [Mat, number[]] | null = null, bestZ = -Infinity;
  // the camera ray in ball space: origin (ox, oy, 10) along -z, both tilted
  const o = toBall([ox, oy, 10], TILT), dir = toBall([0, 0, -1], TILT);
  const consider = (z: number, mat: Mat, nView: number[]) => { if (z > bestZ) { bestZ = z; best = [mat, nView]; } };
  // a ray-sphere hit in a frame given by `to` (ball space → that frame) for the half `upper`
  const halfHit = (frame: (p: number[]) => number[], upper: boolean) => {
    const fo = frame(o), fd = sub(frame(add(o, dir)), fo);
    const b = dot(fo, fd), cc = dot(fo, fo) - 1, disc = b * b - cc;
    if (disc < 0) return;
    for (const tt of [-b - Math.sqrt(disc), -b + Math.sqrt(disc)]) {
      const p = add(fo, mul(fd, tt));
      if (upper ? p[1] < 0 : p[1] > 0) continue;
      const outside = tt === -b - Math.sqrt(disc);
      const viewZ = 10 - tt; // larger is nearer the camera
      let mat: Mat;
      if (!outside) mat = upper ? WHITE : (glow !== null ? glowMat(glow) : INNER); // inside of the shell
      else if (!upper && p[2] > 0.72 && Math.hypot(p[0], p[1]) < 0.36) mat = Math.hypot(p[0], p[1]) < 0.2 ? WHITE : BLACK; // the button
      else if (Math.abs(p[1]) < 0.11) mat = BLACK; // the band
      else mat = upper ? RED : WHITE;
      // the normal in view space (for lighting)
      const nBall = upper ? fromLid(p, open) : p;
      const nView = toView(outside ? nBall : mul(nBall, -1));
      consider(viewZ, mat, nView);
      return;
    }
  };
  halfHit((p) => p, false);
  halfHit((p) => toLid(p, open), true);
  // the open top of the bottom half (the plane y = 0 inside the sphere): the light inside
  if (open > 0 && dir[1] !== 0) {
    const tt = -o[1] / dir[1];
    const p = add(o, mul(dir, tt));
    if (p[0] * p[0] + p[2] * p[2] < 0.86) consider(10 - tt, glow !== null ? glowMat(glow) : INNER, toView([0, 1, 0]));
  }
  return best;
}

function fromLid(p: number[], open: number): number[] {
  // the inverse of toLid for a direction: turn back by -open
  const c = Math.cos(-open), s = Math.sin(-open);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
}
function toView(n: number[]): number[] {
  const c = Math.cos(TILT), s = Math.sin(TILT);
  return [n[0], n[1] * c - n[2] * s, n[1] * s + n[2] * c];
}
const add = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: number[], k: number) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
