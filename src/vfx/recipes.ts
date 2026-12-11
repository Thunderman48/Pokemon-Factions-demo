// What each effect is, described once as a short timeline of shapes; the painter draws it in the chosen style.
// Melee moves copy the original moves (owner's list, 2026-12-08); Porygon's beam is white with squares in the colours
// of the move Texture (Conversion).
// Numbers are in tuning.ts. Times are seconds since the effect started (the hit frame).
import type { AttackFx } from '../data';
import type { Painter } from './painter';
import { TUNE as T } from './tuning';

/** Ranged looks: Porygon's white beam (owner, 2026-12-11), and a digital bolt kept as the projectile look for later
 *  ranged Pokémon that shoot projectiles. */
export type PorygonFx = 'digitalBolt' | 'whiteBeam';
/** Versions of the white beam's squares and of its hit (Dev Mode → Porygon beam / Porygon hit). */
export type BeamLook = 'shed' | 'sparks' | 'dissolve' | 'shatter';
export type HitLook = 'grid' | 'burst' | 'ring' | 'glitch';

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
  /** White beam only: the beam's version (beam, charge) or the hit's version (hit). */
  look?: BeamLook | HitLook;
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
    case 'beam': return T.whiteBeam.sec + (fx.look === 'dissolve' || fx.look === 'shatter' ? T.whiteBeam.tailSec : 0);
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
    case 'whiteBeam': return T.texHit.sec;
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
    case 'whiteBeam': return texHit(p, fx, t);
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
  if (fx.move === 'whiteBeam') {
    const X = T.whiteBeam, f = clamp01(t / X.startSec);
    if (f >= 1) return;
    const fr = flick(t);
    for (let k = 0; k < X.startTiles; k++) {
      if (rnd(fx.seed + fr, k + 30) > X.on) continue;
      const r = X.startSpread * (0.3 + 0.7 * out3(f));
      const x = fx.ax + (rnd(fx.seed, k + 10) - 0.5) * 2 * r, y = fx.ay + (rnd(fx.seed, k + 20) - 0.5) * 2 * r;
      p.tile(x, y, X.shed.sizes[k % X.shed.sizes.length], tileColour(fx.seed + fr, k), X.alpha * (1 - f));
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
const flick = (t: number) => Math.floor(t * T.whiteBeam.flickerHz);
/** One of Texture's four colours (white, pink, cyan, lavender), picked per tile and flicker frame. */
const tileColour = (seed: number, k: number) => { const c = T.whiteBeam.colors; return c[Math.floor(rnd(seed, k) * c.length) % c.length]; };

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

/** Porygon's hit, by version (owner, 2026-12-11: Dev Mode → Porygon hit). */
function texHit(p: Painter, fx: Fx, t: number) {
  const H = T.texHit, f = clamp01(t / H.sec);
  if (f >= 1) return;
  const X = T.whiteBeam, fr = flick(t), big = fx.crit ? T.crit.scale : 1;
  switch (fx.look) {
    case 'burst': {
      // a white flash, then squares flying outward and fading
      const B = H.burst;
      if (t < H.flashSec * 2) p.tile(fx.x, fx.y, B.flash * big * (1 - t / (H.flashSec * 2) * 0.5), 0xffffff, 1);
      for (let k = 0; k < B.count * (fx.crit ? 1.5 : 1); k++) {
        if (rnd(fx.seed + fr, k + 900) > X.on) continue;
        const ang = (k / B.count) * TAU + rnd(fx.seed, k + 910) * 0.6, d = B.fly * big * out3(f) * (0.6 + 0.4 * rnd(fx.seed, k + 920));
        p.tile(fx.x + Math.cos(ang) * d, fx.y + Math.sin(ang) * d * 0.75, B.sizes[k % B.sizes.length] * (1 - f * 0.5), tileColour(fx.seed + fr, k + 930), X.alpha * (1 - f));
      }
      return;
    }
    case 'ring': {
      // a ring of squares spreading out on the ground under the target, and a small flash on the body
      const R = H.ring;
      if (t < H.flashSec) p.tile(fx.x, fx.y, 6 * big, 0xffffff, 1);
      const r = R.radius * big * (0.2 + 0.8 * out3(f));
      for (let k = 0; k < R.count; k++) {
        if (rnd(fx.seed + fr, k + 950) > X.on) continue;
        const ang = (k / R.count) * TAU;
        p.tile(fx.x + Math.cos(ang) * r, fx.gy + Math.sin(ang) * r * R.squash, R.size, tileColour(fx.seed + fr, k + 960), X.alpha * (1 - f));
      }
      return;
    }
    case 'glitch': {
      // bars of squares flickering across the target, shifting sideways each flicker, then a white flash
      const G = H.glitch, end = G.endFlash;
      const cols = Math.round(G.width * big / G.cell);
      for (let r = 0; r < G.rows && f < end; r++) {
        if (rnd(fx.seed + fr, r + 980) > X.on) continue;
        const shift = (rnd(fx.seed + fr, r + 990) - 0.5) * G.cell * 4;
        const y = fx.y + (r - (G.rows - 1) / 2) * G.cell;
        const n = Math.max(2, Math.round(cols * (0.4 + 0.6 * rnd(fx.seed + fr, r + 1000))));
        for (let c = 0; c < n; c++) {
          if (rnd(fx.seed + fr, r * 31 + c + 1010) > 0.85) continue;
          p.tile(fx.x + shift + (c - (n - 1) / 2) * G.cell, y, G.cell, tileColour(fx.seed + fr, r * 7 + c + 1020), X.alpha);
        }
      }
      if (f >= end) p.tile(fx.x, fx.y, 8 * big * (1 - (f - end) / (1 - end)), 0xffffff, 1 - (f - end) / (1 - end));
      return;
    }
    default: {
      // Texture's grid over the target's body: the cells pop in from the middle, flicker, then break apart
      const Gd = H.grid, n = Gd.grid + (fx.crit ? 1 : 0), cell = Gd.cell;
      const appear = clamp01(f / 0.15), brk = clamp01((f - Gd.breakAt) / (1 - Gd.breakAt));
      const half = (n - 1) / 2;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = j * n + i, ci = i - half, cj = j - half;
          if (Math.max(Math.abs(ci), Math.abs(cj)) > appear * (half + 0.5)) continue;
          if (rnd(fx.seed + fr, k + 200) > X.on * (1 - brk * 0.6)) continue;
          const d = 1 + (brk * Gd.breakPx) / Math.max(1, half);
          p.tile(fx.x + ci * cell * d, fx.y + cj * cell * d, cell - 1 - (brk > 0.5 ? 1 : 0), tileColour(fx.seed + fr, k + 300), X.alpha * (1 - brk), k % 3 === 0 ? 0xffffff : 0);
        }
      if (t < H.flashSec) p.tile(fx.x, fx.y, cell * 1.5, 0xffffff, 1);
    }
  }
}

/** Porygon's white beam (owner, 2026-12-11): a white glowing line from the face tip to the target, with squares by
 *  version: shed off its sides or sparking along it while it fires, or breaking it up as it ends. */
function beam(p: Painter, fx: Fx, t: number) {
  const X = T.whiteBeam;
  const dx = fx.x - fx.ax, dy = fx.y - fx.ay, len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const fb = clamp01(t / X.sec);
  const reach = out3(clamp01(t / X.shootSec));
  const ex = fx.ax + dx * reach, ey = fx.ay + dy * reach;
  const thin = 1 - clamp01((fb - 0.4) / 0.6);
  const big = fx.crit ? T.crit.scale : 1, fr = flick(t);
  const ending = fx.look === 'dissolve' || fx.look === 'shatter';
  // the beam itself (the break-up versions hand over to their squares as it thins)
  if (fb < 1) {
    const a = ending ? 1 - clamp01((fb - 0.45) / 0.25) : thin;
    if (a > 0) {
      p.line(fx.ax, fx.ay, ex, ey, X.glowW * big * (0.6 + 0.4 * thin), X.glow, a * X.glowAlpha);
      p.line(fx.ax, fx.ay, ex, ey, X.coreW * big, 0xffffff, a);
      if (t < X.shootSec * 3) p.glow(ex, ey, 5 * big, 0xffffff, 1 - t / (X.shootSec * 3));
    }
  }
  const at = (s0: number, o: number): [number, number] => [fx.ax + dx * s0 + nx * o, fx.ay + dy * s0 + ny * o];
  switch (fx.look) {
    case 'sparks': {
      // squares burst from the face and run along the beam, scattering as they go
      const S = X.sparks;
      if (fb >= 1) return;
      for (let k = 0; k < S.count; k++) {
        const born = rnd(fx.seed, k + 1100) * 0.5 * X.sec, age = t - born;
        if (age < 0) continue;
        const s0 = Math.min(1, age * S.speed);
        if (s0 >= 1 || rnd(fx.seed + fr, k + 1110) > X.on) continue;
        const side = rnd(fx.seed, k + 1120) < 0.5 ? -1 : 1;
        const o = side * S.scatter * s0 * (0.3 + rnd(fx.seed, k + 1130));
        const [x, y] = at(s0 * reach, o);
        p.tile(x, y, S.sizes[k % S.sizes.length] * big, tileColour(fx.seed + fr, k + 1140), X.alpha * (1 - s0 * 0.6) * thin);
      }
      return;
    }
    case 'dissolve': {
      // the beam turns into squares from its tail to its tip, and they blink out
      const D = X.dissolve, cells = Math.max(1, Math.floor(len / D.cell));
      const go = clamp01((t - X.sec * 0.45) / (X.sec * 0.55 + X.tailSec * 0.6));
      if (go <= 0) return;
      for (let c = 0; c < cells; c++) {
        const s0 = (c + 0.5) / cells;
        if (s0 > go) break;
        const life = clamp01((go - s0) / 0.35);
        if (life >= 1 || rnd(fx.seed + fr, c + 1200) > X.on) continue;
        const [x, y] = at(s0, (rnd(fx.seed, c + 1210) - 0.5) * 2);
        p.tile(x, y, D.cell * big, tileColour(fx.seed + fr, c + 1220), X.alpha * (1 - life));
      }
      return;
    }
    case 'shatter': {
      // the beam breaks into squares that fly outward and drop
      const Sh = X.shatter, cells = Math.max(1, Math.floor(len / Sh.cell));
      const go = clamp01((t - X.sec * 0.5) / (X.sec * 0.5 + X.tailSec));
      if (go <= 0) return;
      for (let c = 0; c < cells; c++) {
        if (rnd(fx.seed + fr, c + 1300) > X.on) continue;
        const s0 = (c + 0.5) / cells, side = rnd(fx.seed, c + 1310) < 0.5 ? -1 : 1;
        const o = side * Sh.fly * out3(go) * (0.3 + 0.7 * rnd(fx.seed, c + 1320));
        const [x, y] = at(s0, o);
        p.tile(x, y + Sh.drop * go * go, Sh.cell * big * (1 - go * 0.4), tileColour(fx.seed + fr, c + 1330), X.alpha * (1 - go));
      }
      return;
    }
    default: {
      // shed: squares peel off both sides along the beam and drift outward while it fires
      const S = X.shed, n = Math.max(3, Math.round((len / 10) * S.count));
      if (fb >= 1) return;
      for (let k = 0; k < n; k++) {
        const born = rnd(fx.seed, k + 1400) * 0.7 * X.sec, age = (t - born) / (X.sec * 0.5);
        if (age < 0 || age >= 1) continue;
        const s0 = ((k + rnd(fx.seed, k + 1410)) / n) * reach;
        if (rnd(fx.seed + fr, k + 1420) > X.on) continue;
        const side = k % 2 ? 1 : -1;
        const [x, y] = at(s0, side * (2 + S.drift * out3(age)));
        p.tile(x, y, S.sizes[k % S.sizes.length] * big * (1 - age * 0.4), tileColour(fx.seed + fr, k + 1430), X.alpha * (1 - age));
      }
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
