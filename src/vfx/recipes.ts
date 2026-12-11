// What each effect is, described once as a short timeline of shapes; the painter draws it in the chosen style.
// Melee moves copy the original moves (owner's list, 2026-12-08); Porygon's beam copies Texture (Conversion).
// Numbers are in tuning.ts. Times are seconds since the effect started (the hit frame).
import type { AttackFx } from '../data';
import type { Painter } from './painter';
import { TUNE as T } from './tuning';

/** Ranged looks: Porygon's beam after the move Texture (owner, 2026-12-11; two versions in Dev Mode: separate
 *  tiles streaming along the line, or a band of tiles), and a digital bolt kept as the projectile look for later
 *  ranged Pokémon that shoot projectiles. */
export type PorygonFx = 'digitalBolt' | 'textureStream' | 'textureRibbon';
const isTexture = (m: Fx['move']) => m === 'textureStream' || m === 'textureRibbon';

/** One live effect. Positions are world px; `x, y` is where it lands, `ax, ay` the attacker (if any). */
export interface Fx {
  kind: 'hit' | 'swipe' | 'charge' | 'beam' | 'blast';
  start: number;
  x: number; y: number;
  ax: number; ay: number;
  /** Ground point under the target (for rings and dust). */
  gy: number;
  crit: boolean;
  move: AttackFx | PorygonFx | null;
  seed: number;
  /** Area blast radius in px (along the ground's x). */
  r: number;
  /** Skip the secondary layers (many effects, or zoomed out). */
  lite: boolean;
}

const TAU = Math.PI * 2;
/** A repeatable 0..1 number per effect and index (debris directions, beam noise). */
const rnd = (seed: number, k: number) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
/** Fast in, slow out: the impact peaks early (front-loaded) and then fades. */
const out3 = (f: number) => 1 - (1 - f) * (1 - f) * (1 - f);
const fade = (f: number, from = 0.3) => (f < from ? 1 : Math.max(0, 1 - (f - from) / (1 - from)));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** How long an effect lasts, so the pool can drop it. */
export function fxLife(fx: Fx): number {
  switch (fx.kind) {
    case 'swipe': return T.swipe.sec;
    case 'charge': return T.charge.sec;
    case 'beam': return T.beam.sec;
    case 'blast': return T.blast.sec;
    default: return moveLife(fx.move);
  }
}

function moveLife(m: Fx['move']): number {
  switch (m) {
    case 'tackle': return T.tackle.sec;
    case 'headbutt': return T.headbutt.sec;
    case 'bite': return T.bite.sec;
    case 'cometPunch': return T.cometPunch.sec;
    case 'bodySlam': return T.bodySlam.sec;
    case 'textureStream': case 'textureRibbon': return T.texture.impactSec;
    default: return T.impact.sec;
  }
}

/** Draws one effect `t` seconds after it started. */
export function drawFx(p: Painter, fx: Fx, t: number) {
  switch (fx.kind) {
    case 'swipe': return swipe(p, fx, t);
    case 'charge': return charge(p, fx, t);
    case 'beam': return beam(p, fx, t);
    case 'blast': return blast(p, fx, t);
    default: return hit(p, fx, t);
  }
}

// ---------------------------------------------------------------- shared impact

/** The shared hit: a 1–2 frame flash, an impact star, a shockwave ring and a few bits of debris. */
function impact(p: Painter, fx: Fx, t: number, size = 1, dirStretch = 1, core = T.hitCore, mid = T.hitMid, sec = T.impact.sec) {
  const I = T.impact, f = clamp01(t / sec);
  if (f >= 1) return;
  const s = I.size * size * (fx.crit ? T.crit.scale : 1);
  const dir = Math.atan2(fx.y - fx.ay, fx.x - fx.ax);
  if (t < I.flashSec) p.disc(fx.x, fx.y, s * 0.75, core, 1, true);
  const g = out3(clamp01(f / 0.25));
  p.burst(fx.x, fx.y, s * (0.55 + 0.45 * g), s * I.innerRatio * (0.6 + 0.4 * g), mid, fade(f, 0.2), rnd(fx.seed, 1) * TAU, dir, dirStretch);
  p.burst(fx.x, fx.y, s * 0.5 * (0.55 + 0.45 * g), s * 0.22, core, fade(f, 0.15), rnd(fx.seed, 1) * TAU + 0.2, dir, dirStretch, false);
  if (!fx.lite) p.ring(fx.x, fx.y, s * (I.ringFrom + (I.ringTo - I.ringFrom) * out3(f)), 2 * (1 - f) + 0.5, core, (1 - f) * 0.9);
  if (fx.crit) {
    // crits: a second, larger ring and a rotating accent star
    p.ring(fx.x, fx.y, s * (0.5 + T.crit.ringTo * out3(f)), 2 * (1 - f) + 0.5, T.critAccent, (1 - f) * 0.85);
    const cs = T.crit.starSize * (0.6 + 0.4 * g);
    p.burst(fx.x, fx.y - s * 0.2, cs, cs * 0.25, T.critAccent, fade(f, 0.35), f * 2, 0, 1, false);
  }
  if (!fx.lite) {
    const n = fx.crit ? T.crit.debris : I.debris;
    for (let k = 0; k < n; k++) {
      const ang = dir + (rnd(fx.seed, 10 + k) - 0.5) * 2.4;
      const v = I.debrisSpeed * (0.5 + rnd(fx.seed, 30 + k) * 0.7) * size;
      const tt = t;
      const dx = Math.cos(ang) * v * tt, dy = Math.sin(ang) * v * tt * 0.7 - 30 * tt + I.debrisGravity * tt * tt * 0.5;
      p.dot(fx.x + dx, fx.y + dy, I.debrisPx + (k % 3 === 0 ? 1 : 0), k % 2 ? mid : core, 1 - f);
    }
  }
}

// ---------------------------------------------------------------- melee

function hit(p: Painter, fx: Fx, t: number) {
  switch (fx.move) {
    case 'headbutt': return impact(p, fx, t, T.headbutt.size, T.headbutt.stretch, T.hitCore, T.hitMid, T.headbutt.sec);
    case 'bite': return bite(p, fx, t);
    case 'cometPunch': return cometPunch(p, fx, t);
    case 'bodySlam': return bodySlam(p, fx, t);
    case 'digitalBolt': return digitalImpact(p, fx, t);
    case 'textureStream': case 'textureRibbon': return textureImpact(p, fx, t);
    default: return impact(p, fx, t, T.tackle.size, 1, T.hitCore, T.hitMid, T.tackle.sec);
  }
}

/** The swipe arc at the attacker, facing the target. */
function swipe(p: Painter, fx: Fx, t: number) {
  const S = T.swipe, f = clamp01(t / S.sec);
  if (f >= 1) return;
  const dir = Math.atan2(fx.y - fx.ay, fx.x - fx.ax);
  const half = (S.sweepDeg * Math.PI) / 360;
  // the arc sweeps across in the first half, then fades
  const sweep = out3(clamp01(f / 0.5));
  const a0 = dir - half, a1 = dir - half + 2 * half * sweep;
  p.arc(fx.ax, fx.ay, S.radius, a0, a1, S.width * (fx.crit ? 1.4 : 1), T.hitCore, fade(f, 0.4));
}

/** Bite: the upper and lower fangs slide in and snap shut over the target, then a small burst. */
function bite(p: Painter, fx: Fx, t: number) {
  const B = T.bite, f = clamp01(t / B.sec);
  if (f >= 1) return;
  const close = out3(clamp01(t / B.closeSec));
  const gap = B.from + (B.to - B.from) * close;
  const a = Math.min(1, t / (B.closeSec * 0.6)) * fade(f, 0.55);
  const w = B.width * (fx.crit ? 1.25 : 1);
  // one jaw (as the games' Bite): a curved gum, with separate fangs pointing at the target, longest at the corners
  const jaw = (dirY: number) => {
    const y0 = fx.y + dirY * gap;
    const curve = (u: number) => y0 + dirY * 3 * (1 - 4 * (u - 0.5) * (u - 0.5)); // the gum bows away from the bite
    const gum: number[] = [];
    for (let k = 0; k <= 6; k++) { const u = k / 6; gum.push(fx.x - w / 2 + u * w, curve(u)); }
    for (let k = 6; k >= 0; k--) { const u = k / 6; gum.push(fx.x - w / 2 + u * w, curve(u) + dirY * 2); }
    p.poly(gum, T.fang, a);
    const n = B.teeth + 2;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n, cx = fx.x - w / 2 + u * w, cy = curve(u);
      const big = k === 0 || k === n - 1, tw = (w / n) * (big ? 0.7 : 0.5), th = big ? B.toothH : B.toothH * 0.5;
      p.poly([cx - tw / 2, cy, cx + tw / 2, cy, cx, cy - dirY * th], T.fang, a);
    }
  };
  jaw(-1);
  jaw(1);
  if (t >= B.closeSec) impact(p, { ...fx, start: fx.start + B.closeSec }, t - B.closeSec, 0.75, 1, T.hitCore, T.hitMid, B.sec - B.closeSec);
}

/** A fist seen from the side, knuckles forward (right, or left when flipped), used by Comet Punch. */
function fist(p: Painter, x: number, y: number, s: number, flip: boolean, a: number) {
  const k = flip ? -1 : 1;
  const P = (dx: number, dy: number) => [x + dx * s * k, y + dy * s];
  // the hand: a rounded block, the front edge bumpy with knuckles, the wrist narrower at the back
  const pts = [
    ...P(-1.0, -0.35), ...P(-0.4, -0.75), ...P(0.2, -0.8), ...P(0.55, -0.75), ...P(0.75, -0.5),
    ...P(0.7, -0.25), ...P(0.8, 0.0), ...P(0.72, 0.25), ...P(0.75, 0.45), ...P(0.5, 0.7),
    ...P(-0.3, 0.7), ...P(-0.6, 0.45), ...P(-1.0, 0.35),
  ];
  p.poly(pts, T.fist, a);
  // finger lines and the thumb
  for (const dy of [-0.25, 0.25]) { const [x1, y1] = P(0.2, dy), [x2, y2] = P(0.7, dy); p.line(x1, y1, x2, y2, 1, T.hitDark, a * 0.8, false); }
  const [tx1, ty1] = P(-0.35, 0.05), [tx2, ty2] = P(0.25, 0.4);
  p.line(tx1, ty1, tx2, ty2, 1, T.hitDark, a * 0.8, false);
}

/** Comet Punch: quick punch impacts, each a fist that grows and fades with a puff behind it. */
function cometPunch(p: Painter, fx: Fx, t: number) {
  const C = T.cometPunch;
  const flip = fx.x < fx.ax;
  for (let k = 0; k < C.hits; k++) {
    const tt = t - k * C.gapSec;
    if (tt < 0) continue;
    const life = C.sec - (C.hits - 1) * C.gapSec;
    const f = tt / life;
    if (f >= 1) continue;
    const ox = (rnd(fx.seed, 50 + k) - 0.5) * 2 * C.spread, oy = (rnd(fx.seed, 60 + k) - 0.5) * 2 * C.spread;
    const x = fx.x + ox, y = fx.y + oy;
    p.disc(x, y, C.puffPx * (0.3 + C.puffGrow * out3(f)), T.hitCore, (1 - f) * C.puffAlpha, true);
    fist(p, x, y, C.fistPx * (1 + (C.fistGrow - 1) * out3(f)) * (fx.crit ? 1.2 : 1), flip, fade(f, 0.35));
    if (tt < T.impact.flashSec) p.disc(x, y, C.fistPx * 0.6, T.hitCore, 1, true);
  }
  if (fx.crit) impact(p, fx, t, 0.8, 1, T.hitCore, T.hitMid, C.sec);
}

/** Body Slam: a heavy impact, a ring on the ground and dust spreading out sideways. */
function bodySlam(p: Painter, fx: Fx, t: number) {
  const B = T.bodySlam, f = clamp01(t / B.sec);
  if (f >= 1) return;
  impact(p, fx, t, B.size, 1, T.hitCore, T.hitMid, B.sec * 0.6);
  if (!fx.lite) p.ring(fx.x, fx.gy, B.groundRing * (0.3 + 0.7 * out3(f)), 2.5 * (1 - f) + 0.5, T.dust, 1 - f, 0.45);
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const d = B.dustSpread * out3(f) * (0.6 + k * 0.25);
      p.disc(fx.x + side * d, fx.gy - 2 - k * 1.5 - f * 3, B.dustPx * (0.5 + 0.5 * f) * (1 - k * 0.2), T.dust, (1 - f) * 0.7);
    }
  }
}

// ---------------------------------------------------------------- Porygon

/** The flash at the shooter's face when it fires: Texture tiles flickering round the face tip, or (the digital
 *  bolt) a cyan and magenta burst. */
function charge(p: Painter, fx: Fx, t: number) {
  if (isTexture(fx.move)) {
    const X = T.texture, f = clamp01(t / X.startSec);
    if (f >= 1) return;
    const fr = flick(t);
    for (let k = 0; k < X.startTiles; k++) {
      if (rnd(fx.seed + fr, k + 30) > X.on) continue;
      const r = X.startSpread * (0.3 + 0.7 * out3(f));
      const x = fx.ax + (rnd(fx.seed, k + 10) - 0.5) * 2 * r, y = fx.ay + (rnd(fx.seed, k + 20) - 0.5) * 2 * r;
      p.tile(x, y, X.stream.sizes[k % X.stream.sizes.length], tileColour(fx.seed + fr, k), X.alpha * (1 - f));
    }
    if (f < 0.4) p.tile(fx.ax, fx.ay, 3, 0xffffff, 1 - f / 0.4);
    return;
  }
  const C = T.charge, f = clamp01(t / C.sec);
  if (f >= 1) return;
  const s = C.size * (0.5 + 0.5 * out3(clamp01(f / 0.3)));
  p.glow(fx.ax, fx.ay, s * 2, T.magenta, 1 - f);
  p.burst(fx.ax, fx.ay, s, s * 0.3, T.cyan, fade(f, 0.3), f * 3, 0, 1);
  p.disc(fx.ax, fx.ay, s * 0.35, 0xffffff, 1 - f, true);
}

/** Texture's flicker: the frame number (tiles re-pick their colour and blink each frame). */
const flick = (t: number) => Math.floor(t * T.texture.flickerHz);
/** One of Texture's four colours (white, pink, cyan, lavender), picked per tile and flicker frame. */
const tileColour = (seed: number, k: number) => { const c = T.texture.colors; return c[Math.floor(rnd(seed, k) * c.length) % c.length]; };

function digitalImpact(p: Painter, fx: Fx, t: number) {
  impact(p, fx, t, 0.9, 1, 0xe8ffff, T.cyan);
  if (fx.lite) return;
  const f = t / T.impact.sec;
  // square "digital" pixels scattering out
  for (let k = 0; k < 6; k++) {
    const ang = rnd(fx.seed, 70 + k) * TAU, d = 4 + 12 * out3(f);
    p.dot(fx.x + Math.cos(ang) * d, fx.y + Math.sin(ang) * d * 0.7, 2, k % 2 ? T.magenta : T.cyan, 1 - f);
  }
}

/** Texture's hit (owner, 2026-12-11): a grid of see-through square tiles over the target's body, like the move's
 *  tiles covering the Pokémon. The cells pop in from the middle, flicker through the colours, then break apart
 *  and fade. */
function textureImpact(p: Painter, fx: Fx, t: number) {
  const X = T.texture, f = clamp01(t / X.impactSec);
  if (f >= 1) return;
  const n = X.grid + (fx.crit ? 1 : 0), cell = X.gridCell, fr = flick(t);
  const appear = clamp01(f / 0.15), brk = clamp01((f - X.breakAt) / (1 - X.breakAt));
  const half = (n - 1) / 2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i, ci = i - half, cj = j - half;
      // pop in from the middle outward
      if (Math.max(Math.abs(ci), Math.abs(cj)) > appear * (half + 0.5)) continue;
      if (rnd(fx.seed + fr, k + 200) > X.on * (1 - brk * 0.6)) continue;
      const d = 1 + brk * X.breakPx / Math.max(1, half);
      const x = fx.x + ci * cell * d, y = fx.y + cj * cell * d;
      p.tile(x, y, cell - 1 - (brk > 0.5 ? 1 : 0), tileColour(fx.seed + fr, k + 300), X.alpha * (1 - brk), k % 3 === 0 ? X.rim : 0);
    }
  if (t < T.impact.flashSec) p.tile(fx.x, fx.y, cell * 1.5, 0xffffff, 1);
}

/** Beams (owner, 2026-12-08: instant hit): drawn from Porygon to its target as the hit lands, then fading. */
function beam(p: Painter, fx: Fx, t: number) {
  const B = T.beam, f = clamp01(t / B.sec);
  if (f >= 1) return;
  const dx = fx.x - fx.ax, dy = fx.y - fx.ay, len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / len, ny = dx / len;
  // the beam shoots out in the first 15% of its life, holds, then thins away
  const reach = out3(clamp01(f / 0.15));
  const ex = fx.ax + dx * reach, ey = fx.ay + dy * reach;
  const thin = 1 - clamp01((f - 0.4) / 0.6);
  const big = fx.crit ? T.crit.scale : 1;
  const a = thin;
  const X = T.texture, fr = flick(t);
  // a thin core line under the tiles, so the beam reads as one line
  p.line(fx.ax, fx.ay, ex, ey, 1, X.core, a * X.coreAlpha, false);
  const along = len * reach;
  if (fx.move === 'textureRibbon') {
    // a band of tiles, `rows` across, scrolling toward the target; cells blink and change colour
    const R = X.ribbon, cells = Math.max(1, Math.floor(along / R.cell)), shift = Math.floor(t * R.scroll);
    for (let c = 0; c < cells; c++)
      for (let r = 0; r < R.rows; r++) {
        const id = (c - shift) * R.rows + r;
        if (rnd(fx.seed + fr, id + 500) > X.on) continue;
        const s0 = ((c + 0.5) * R.cell) / len, o = (r - (R.rows - 1) / 2) * R.cell;
        p.tile(fx.ax + dx * s0 + nx * o, fx.ay + dy * s0 + ny * o, R.cell * thin * big, tileColour(fx.seed + fr, id + 600), X.alpha * a);
      }
  } else {
    // separate tiles of a few sizes flying along the line toward the target
    const S = X.stream, n = Math.max(3, Math.round((len / 10) * S.count));
    for (let k = 0; k < n; k++) {
      const s0 = (((k + rnd(fx.seed, k + 400) * 0.6) / n + t * S.speed) % 1) * reach;
      if (rnd(fx.seed + fr, k + 700) > X.on) continue;
      const o = (rnd(fx.seed, k + 410) - 0.5) * 2 * S.spread;
      const size = S.sizes[Math.floor(rnd(fx.seed, k + 420) * S.sizes.length) % S.sizes.length] * (0.5 + 0.5 * thin) * big;
      p.tile(fx.ax + dx * s0 + nx * o, fx.ay + dy * s0 + ny * o, size, tileColour(fx.seed + fr, k + 800), X.alpha * a, size >= 4 ? X.rim : 0);
    }
  }
}

/** Draws a flying projectile: its head and trail (`trail` = recent head positions, newest first). */
export function drawProjectile(p: Painter, _move: PorygonFx, x: number, y: number, trail: { x: number; y: number; t: number }[], time: number, crit: boolean) {
  const s = crit ? 1.4 : 1;
  // the digital bolt: a bright head with a pixel trail, cyan core and magenta edge
  const D = T.digitalBolt;
  for (let j = 1; j < trail.length && j <= D.trail; j++) {
    const q = trail[j], a = 0.8 * (1 - j / (D.trail + 1));
    p.dot(q.x, q.y, 2, j % 2 ? T.magenta : T.cyan, a);
  }
  const prev = trail[1] ?? { x: x - 1, y };
  const dx = x - prev.x, dy = y - prev.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
  p.glow(x, y, 5 * s, T.magenta, 0.5);
  p.line(x - (dx / dl) * 5 * s, y - (dy / dl) * 5 * s, x, y, 2 * s, T.cyan, 1);
  p.dot(x, y, D.head * s, 0xffffff, 1);
}

/** The sandbox Area blast: a flash, a shockwave the size of the area, and dust. */
function blast(p: Painter, fx: Fx, t: number) {
  const B = T.blast, f = clamp01(t / B.sec);
  if (f >= 1) return;
  if (t < 0.05) p.disc(fx.x, fx.gy, fx.r * 0.5, T.hitCore, 1, true);
  p.glow(fx.x, fx.gy, fx.r * 0.9, T.hitAccent, (1 - f) * 0.6);
  p.ring(fx.x, fx.gy, fx.r * (0.2 + 0.8 * out3(f)), 3 * (1 - f) + 1, T.hitCore, 1 - f, 0.5);
  p.ring(fx.x, fx.gy, fx.r * 0.6 * out3(f), 2 * (1 - f) + 0.5, T.hitMid, (1 - f) * 0.8, 0.5);
  p.burst(fx.x, fx.gy - 4, 10 * (0.6 + 0.4 * out3(clamp01(f / 0.25))), 4, T.hitMid, fade(f, 0.2), 0, 0, 1);
  for (let k = 0; k < B.dust; k++) {
    const ang = (k / B.dust) * TAU + rnd(fx.seed, k) * 0.4;
    const d = fx.r * (0.3 + 0.75 * out3(f));
    p.disc(fx.x + Math.cos(ang) * d, fx.gy + Math.sin(ang) * d * 0.5 - f * 4, 3 + 3 * f, T.dust, (1 - f) * 0.6);
  }
}
