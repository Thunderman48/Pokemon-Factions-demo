// What each effect is, described once as a short timeline of shapes; the painter draws it in the chosen style.
// Melee moves copy the original moves (owner's list, 2026-12-08), Porygon has three projectiles and three beams.
// Numbers are in tuning.ts. Times are seconds since the effect started (the hit frame).
import type { AttackFx } from '../data';
import type { Painter } from './painter';
import { TUNE as T } from './tuning';

export type PorygonFx = 'digitalBolt' | 'triAttack' | 'psybeam' | 'digitalBeam' | 'psybeamBeam' | 'triAttackBeam';
export const PORYGON_FX: PorygonFx[] = ['digitalBolt', 'triAttack', 'psybeam', 'digitalBeam', 'psybeamBeam', 'triAttackBeam'];
export const isBeam = (f: PorygonFx) => f.endsWith('Beam');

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
    default: return T.impact.sec * (m === 'triAttack' || m === 'triAttackBeam' ? 1.4 : 1);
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
    case 'digitalBolt': case 'digitalBeam': return digitalImpact(p, fx, t);
    case 'triAttack': case 'triAttackBeam': return triImpact(p, fx, t);
    case 'psybeam': case 'psybeamBeam': return psyImpact(p, fx, t);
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

/** The charge flash at Porygon when it fires (the muzzle). */
function charge(p: Painter, fx: Fx, t: number) {
  const C = T.charge, f = clamp01(t / C.sec);
  if (f >= 1) return;
  const [c1, c2] = porygonColours(fx.move as PorygonFx);
  const s = C.size * (0.5 + 0.5 * out3(clamp01(f / 0.3)));
  p.glow(fx.ax, fx.ay, s * 2, c2, 1 - f);
  p.burst(fx.ax, fx.ay, s, s * 0.3, c1, fade(f, 0.3), f * 3, 0, 1);
  p.disc(fx.ax, fx.ay, s * 0.35, 0xffffff, 1 - f, true);
}

function porygonColours(m: PorygonFx): [number, number] {
  if (m === 'triAttack' || m === 'triAttackBeam') return [T.electric, T.fire];
  if (m === 'psybeam' || m === 'psybeamBeam') return [T.psyPink, T.psyPurple];
  return [T.cyan, T.magenta];
}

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

/** Tri Attack: three bursts at once, fire, electric and ice (as the move's three elements). */
function triImpact(p: Painter, fx: Fx, t: number) {
  const sec = T.impact.sec * 1.4, f = clamp01(t / sec);
  if (f >= 1) return;
  const offs: [number, number, number][] = [[-5, 1, T.fire], [5, 1, T.electric], [0, -5, T.ice]];
  offs.forEach(([dx, dy, c], k) => {
    const tt = t - k * 0.04;
    if (tt < 0) return;
    const ff = clamp01(tt / (sec - 0.08));
    const x = fx.x + dx, y = fx.y + dy;
    const s = 6 * (fx.crit ? 1.4 : 1) * (0.5 + 0.5 * out3(clamp01(ff / 0.3)));
    if (k === 0) {
      // flame tongues rising
      for (let j = 0; j < 3; j++) p.poly([x - 2 + j * 2 - 1.5, y, x - 2 + j * 2 + 1.5, y, x - 2 + j * 2, y - s * (0.8 + 0.4 * rnd(fx.seed, j)) * (1 - ff * 0.5)], c, fade(ff, 0.3));
    } else if (k === 1) {
      // a zigzag spark
      const pts = [x - s, y - s * 0.6, x - s * 0.2, y - s * 0.2, x - s * 0.4, y + s * 0.2, x + s, y + s * 0.6];
      for (let j = 0; j + 3 < pts.length; j += 2) p.line(pts[j], pts[j + 1], pts[j + 2], pts[j + 3], 1.5, c, fade(ff, 0.3));
    } else {
      // an ice shard (a diamond)
      p.poly([x, y - s, x + s * 0.4, y, x, y + s * 0.6, x - s * 0.4, y], c, fade(ff, 0.3));
    }
    p.glow(x, y, s * 1.6, c, (1 - ff) * 0.6);
  });
  if (fx.crit) impact(p, fx, t, 0.9, 1, T.hitCore, T.critAccent);
}

function psyImpact(p: Painter, fx: Fx, t: number) {
  const f = clamp01(t / T.impact.sec);
  if (f >= 1) return;
  for (let k = 0; k < 3; k++) {
    const ff = clamp01((t - k * 0.03) / T.impact.sec);
    if (ff <= 0 || ff >= 1) continue;
    p.ring(fx.x, fx.y, 2 + 10 * out3(ff), 2 * (1 - ff) + 0.5, k % 2 ? T.psyPurple : T.psyPink, 1 - ff, 0.8);
  }
  p.disc(fx.x, fx.y, 4 * (1 - f), T.psyPink, 1 - f, true);
  if (fx.crit) impact(p, fx, t, 0.9, 1, T.hitCore, T.critAccent);
}

/** Beams (owner, 2026-12-08: instant hit): drawn from Porygon to its target as the hit lands, then fading. */
function beam(p: Painter, fx: Fx, t: number) {
  const B = T.beam, f = clamp01(t / B.sec);
  if (f >= 1) return;
  const dx = fx.x - fx.ax, dy = fx.y - fx.ay, len = Math.sqrt(dx * dx + dy * dy) || 1;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  // the beam shoots out in the first 15% of its life, holds, then thins away
  const reach = out3(clamp01(f / 0.15));
  const ex = fx.ax + dx * reach, ey = fx.ay + dy * reach;
  const thin = 1 - clamp01((f - 0.4) / 0.6);
  const w = B.width * (fx.crit ? 1.5 : 1) * thin;
  const a = thin;
  if (fx.move === 'digitalBeam') {
    p.line(fx.ax, fx.ay, ex, ey, w * 2.2, T.magenta, a * 0.7);
    p.line(fx.ax, fx.ay, ex, ey, w, T.cyan, a);
    p.line(fx.ax, fx.ay, ex, ey, Math.max(1, w * 0.4), 0xffffff, a);
    // pixel noise along the beam, a new pattern every 1/20 s
    const frame = Math.floor(t * 20);
    for (let k = 0; k < 6; k++) {
      const s = rnd(fx.seed + frame, k) * reach;
      const o = (rnd(fx.seed + frame, k + 9) - 0.5) * 6;
      p.dot(fx.ax + dx * s + nx * o, fx.ay + dy * s + ny * o, 1.5, k % 2 ? T.cyan : T.magenta, a);
    }
  } else if (fx.move === 'psybeamBeam') {
    p.line(fx.ax, fx.ay, ex, ey, w * 1.6, T.psyPurple, a * 0.6);
    p.line(fx.ax, fx.ay, ex, ey, Math.max(1, w * 0.6), T.psyPink, a);
    // rings rippling along the beam toward the target, pink and purple in turn
    const n = Math.floor((len * reach) / B.ringSpacing);
    const phase = (t * 60) % B.ringSpacing;
    for (let k = 0; k < n; k++) {
      const s = (k * B.ringSpacing + phase) / len;
      if (s > reach) break;
      const r = 2.5 + 1.2 * Math.sin(k + t * 30);
      p.ring(fx.ax + dx * s, fx.ay + dy * s, r * thin + 0.5, 1, k % 2 ? T.psyPurple : T.psyPink, a, 1);
    }
  } else {
    // Tri Attack: three thin beams twisting around one another
    const cols = [T.fire, T.ice, T.electric];
    for (let c = 0; c < 3; c++) {
      let px = fx.ax, py = fx.ay;
      const steps = Math.max(4, Math.floor((len * reach) / 3));
      for (let k = 1; k <= steps; k++) {
        const s = (k / steps) * reach;
        const o = Math.sin(s * len * B.twistFreq - t * 25 + (c * TAU) / 3) * B.twist * thin;
        const x = fx.ax + dx * s + nx * o, y = fx.ay + dy * s + ny * o;
        p.line(px, py, x, y, Math.max(1, w * 0.6), cols[c], a);
        px = x; py = y;
      }
    }
  }
}

/** Draws a flying projectile: its head and trail (`trail` = recent head positions, newest first). */
export function drawProjectile(p: Painter, move: PorygonFx, x: number, y: number, trail: { x: number; y: number; t: number }[], time: number, crit: boolean) {
  const s = crit ? 1.4 : 1;
  if (move === 'triAttack') {
    // three orbs, fire, ice and electric, spinning in a triangle around the flight path
    const O = T.triAttack, cols = [T.fire, T.ice, T.electric];
    for (let k = 0; k < 3; k++) {
      const ang = time * O.spin + (k * TAU) / 3;
      const ox = Math.cos(ang) * O.orbit, oy = Math.sin(ang) * O.orbit * 0.7;
      for (let j = 1; j < Math.min(4, trail.length); j++) {
        const q = trail[j], aj = time * O.spin - j * 0.5 + (k * TAU) / 3;
        p.dot(q.x + Math.cos(aj) * O.orbit, q.y + Math.sin(aj) * O.orbit * 0.7, 1, cols[k], 0.6 * (1 - j / 4));
      }
      p.disc(x + ox, y + oy, O.orbPx * s, cols[k], 1, true);
    }
    return;
  }
  if (move === 'psybeam') {
    // rings left behind the head, pink and purple in turn, each spreading and fading
    const P = T.psybeam;
    for (const q of trail) {
      const age = time - q.t;
      if (age > P.ringLife) continue;
      const f = age / P.ringLife;
      const k = Math.round(q.t / P.ringEverySec);
      p.ring(q.x, q.y, P.ringPx * (0.4 + 0.8 * f), 1, k % 2 ? T.psyPurple : T.psyPink, 1 - f, 1);
    }
    p.disc(x, y, 2.5 * s, T.psyPink, 1, true);
    p.disc(x, y, 1.2 * s, 0xffffff, 1);
    return;
  }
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
