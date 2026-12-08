// Combat effects, made for this game (CLAUDE.md: a bit more modern than the sprites): hit sparks, Porygon's
// digital bolt, damage numbers, and the Poké Balls of the recall (fainting) and the send-out (reinforce and
// revive). Looks follow the owner's answers of 2026-12-07; looks not chosen yet are Dev Mode choices
// (src/dev/devChoices.ts). Every size, colour and timing is in FX below.
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { devChoice } from '../dev/devChoices';
import type { Projection } from '../geo/projection';
import type { Projectile, SimEvent } from '../sim/world';

export const FX = {
  /** Hurt flash: partial white tint (owner: 50% for 0.15 s). */
  flashAlpha: 0.5,
  flashSec: 0.15,
  /** Hit sparks (Dev Mode: star / ring / cross). Sizes in world px at zoom 1 (half a tile = 16 px). */
  spark: { star: { sec: 0.2, r0: 3, r1: 8 }, ring: { sec: 0.2, r0: 2, r1: 8 }, cross: { sec: 0.15, len0: 2, len1: 6, fly: 7 } },
  sparkWhite: 0xf8f8f8,
  sparkYellow: 0xf8e060,
  /** Digital bolt (Dev Mode: small / medium): cyan core, magenta glow. */
  boltCyan: 0x48f8f8,
  boltMagenta: 0xf048f0,
  bolt: { small: { len: 4, trail: 3, step: 3 }, medium: { len: 8, trail: 8, step: 2 } },
  /** Bolt height above the ground, in levels. */
  boltLift: 0.45,
  /** Damage numbers: red, crits 1.5× and yellow with "!"; pop, rise and fade. Size: Dev Mode small / medium. */
  dmgRed: 0xf84040,
  dmgYellow: 0xf8d830,
  dmgOutline: 0x201010,
  dmgSize: { small: 10, medium: 12 },
  dmgCritScale: 1.5,
  dmgPopSec: 0.1,
  dmgLifeSec: 0.8,
  dmgFadeSec: 0.3,
  dmgRisePx: 10,
  /** Merged numbers add up a squad's hits over this long (owner: 0.5 s). */
  dmgMergeSec: 0.5,
  /** Recall after fainting (owner: quick, about 0.6 s). */
  recallSec: 0.6,
  recallRed: 0xf83030,
  /** Send-out (owner: ball drops and pops open with a white flash, the member grows over 0.3 s; about 0.6 s). */
  sendDropSec: 0.15,
  sendFlashSec: 0.15,
  sendGrowSec: 0.3,
  sendDropPx: 12,
  /** Poké Ball diameter in px (Dev Mode: small = about a third of a tile, large = about half). */
  ballPx: { small: 10, large: 14 },
  /** Sandbox Area blast: a ring showing the area for a moment. */
  blastSec: 0.3,
};

const ballCache = new Map<string, Texture>();

/** A Poké Ball drawn in pixels: red top, white bottom, black band and a white button. `open`: the top half lifted. */
export function ballTexture(d: number, open: boolean): Texture {
  const key = `${d}:${open}`;
  let t = ballCache.get(key);
  if (t) return t;
  const lift = open ? Math.max(2, Math.round(d / 4)) : 0;
  const c = document.createElement('canvas');
  c.width = d; c.height = d + lift;
  const g = c.getContext('2d')!;
  const img = g.createImageData(d, d + lift);
  const r = d / 2;
  const put = (x: number, y: number, col: number) => {
    const o = (y * d + x) * 4;
    img.data[o] = (col >> 16) & 255; img.data[o + 1] = (col >> 8) & 255; img.data[o + 2] = col & 255; img.data[o + 3] = 255;
  };
  for (let y = 0; y < d; y++)
    for (let x = 0; x < d; x++) {
      const dx = x + 0.5 - r, dy = y + 0.5 - r, dd = Math.sqrt(dx * dx + dy * dy);
      if (dd > r) continue;
      const top = dy < 0;
      const yy = top ? y : y + lift;
      let col = dd > r - 1 ? 0x202020 : top ? 0xe83838 : 0xf8f8f8; // outline, red top, white bottom
      if (Math.abs(dy) < 0.75 && !open) col = 0x202020; // the band
      if (dd < r * 0.34) col = dd < r * 0.2 ? 0xf8f8f8 : 0x202020; // the button
      if (top && dx < -r * 0.2 && dy < -r * 0.4 && dd < r - 1.5) col = 0xf89090; // shine
      put(x, yy, col);
    }
  g.putImageData(img, 0, 0);
  t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  ballCache.set(key, t);
  return t;
}

const solidCache = new Map<string, Texture>();

/** A frame of a sprite as a solid white shape (for the hurt flash and the recall's red light, tinted). */
export function solidTex(key: string, img: HTMLImageElement, fx: number, fy: number, w: number, h: number): Texture {
  let t = solidCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, fx, fy, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  for (let k = 0; k < d.data.length; k += 4) if (d.data[k + 3]) { d.data[k] = d.data[k + 1] = d.data[k + 2] = 255; }
  g.putImageData(d, 0, 0);
  t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  solidCache.set(key, t);
  return t;
}

interface Spark { x: number; y: number; style: string; start: number }
interface Num { text: Text; squadId: number; value: number; crit: boolean; start: number; wx: number; wy: number }
interface Ball { s: Sprite; x: number; y: number; start: number; kind: 'recall' | 'send'; open: boolean }

export type DmgMode = 'off' | 'merged' | 'perHit';

export class CombatVfx {
  /** World-space effects (sparks, bolts, balls, blast rings), drawn above the units. */
  readonly layer = new Container();
  /** Screen-space damage numbers, above the fog. */
  readonly screen = new Container();
  private g = new Graphics();
  private sparks: Spark[] = [];
  private nums: Num[] = [];
  private balls: Ball[] = [];
  private blasts: { x: number; y: number; r: number; start: number }[] = [];
  private flashes = new Map<number, number>();
  private sendOuts = new Map<number, number>();
  private trails = new Map<number, { x: number; y: number }[]>();

  constructor() {
    this.layer.addChild(this.g);
  }

  /** Reacts to what happened in the simulation. `at` turns sim coordinates into world px. */
  handle(e: SimEvent, time: number, at: (x: number, y: number, z: number) => [number, number], mode: DmgMode) {
    if (e.t === 'hit') {
      const [x, y] = at(e.x, e.y, e.z);
      this.sparks.push({ x, y: y - 8, style: devChoice('hitSpark'), start: time });
      if (e.memberId) this.flashes.set(e.memberId, time + FX.flashSec);
      if (mode !== 'off') this.addNumber(e.squadId, e.damage, e.crit, x, y - 22, time, mode);
    } else if (e.t === 'sendOut') {
      this.sendOuts.set(e.memberId, time);
    } else if (e.t === 'blast' && devChoice('blastRing') === 'ring') {
      const [x, y] = at(e.x, e.y, e.z);
      this.blasts.push({ x, y, r: e.radius, start: time });
    }
  }

  private addNumber(squadId: number, dmg: number, crit: boolean, wx: number, wy: number, time: number, mode: DmgMode) {
    if (mode === 'merged') {
      const cur = this.nums.find((n) => n.squadId === squadId && time - n.start < FX.dmgMergeSec);
      if (cur) {
        cur.value += dmg;
        cur.crit = cur.crit || crit;
        cur.start = time;
        cur.wx = wx; cur.wy = wy;
        this.styleNumber(cur);
        return;
      }
    }
    const n: Num = { text: new Text({ text: '' }), squadId, value: dmg, crit, start: time, wx, wy };
    n.text.anchor.set(0.5, 1);
    this.styleNumber(n);
    this.screen.addChild(n.text);
    this.nums.push(n);
  }

  private styleNumber(n: Num) {
    const size = FX.dmgSize[devChoice('dmgSize') as 'small' | 'medium'] ?? FX.dmgSize.small;
    n.text.text = `${Math.round(n.value)}${n.crit ? '!' : ''}`;
    n.text.style = {
      fontFamily: 'Pixelify Sans, monospace', fontSize: n.crit ? size * FX.dmgCritScale : size, fontWeight: '600',
      fill: n.crit ? FX.dmgYellow : FX.dmgRed, stroke: { color: FX.dmgOutline, width: 3 },
    };
  }

  /** A Poké Ball for a fainted member's recall, at its feet (world px). */
  recallBall(x: number, y: number, time: number) {
    this.addBall(x, y, time, 'recall');
  }

  /** A Poké Ball dropping at the squad centre for a send-out (world px). */
  sendBall(x: number, y: number, time: number) {
    this.addBall(x, y, time, 'send');
  }

  private addBall(x: number, y: number, time: number, kind: 'recall' | 'send') {
    const s = new Sprite(ballTexture(this.ballPx(), false));
    s.anchor.set(0.5, 1);
    this.layer.addChild(s);
    this.balls.push({ s, x, y, start: time, kind, open: false });
  }

  private ballPx() { return FX.ballPx[devChoice('ballSize') as 'small' | 'large'] ?? FX.ballPx.small; }

  /** Hurt flash strength for a member now (0 = none). */
  flashAlpha(memberId: number, time: number): number {
    const until = this.flashes.get(memberId);
    if (until === undefined) return 0;
    if (time >= until) { this.flashes.delete(memberId); return 0; }
    return FX.flashAlpha;
  }

  /** Send-out: how big a returning member is drawn now (0..1); also starts its ball. */
  growScale(memberId: number, time: number, feet: () => [number, number]): number {
    const start = this.sendOuts.get(memberId);
    if (start === undefined) return 1;
    const t = time - start;
    if (!this.balls.some((b) => b.kind === 'send' && b.start === start)) { const [x, y] = feet(); this.sendBall(x, y, start); }
    const wait = FX.sendDropSec + FX.sendFlashSec;
    if (t < wait) return 0;
    const k = (t - wait) / FX.sendGrowSec;
    if (k >= 1) { this.sendOuts.delete(memberId); return 1; }
    return 0.2 + 0.8 * k;
  }

  /** Draws everything for this frame. `screenOf` turns world px into screen px for the numbers. */
  draw(time: number, proj: Projection, projectiles: Projectile[], alpha: number, screenOf: (x: number, y: number) => [number, number]) {
    const g = this.g;
    g.clear();
    // ---- hit sparks ----
    this.sparks = this.sparks.filter((s) => {
      const p = (time - s.start) / (s.style === 'cross' ? FX.spark.cross.sec : FX.spark.star.sec);
      if (p >= 1) return false;
      const a = 1 - p;
      if (s.style === 'ring') {
        const S = FX.spark.ring, r = S.r0 + (S.r1 - S.r0) * p;
        g.ellipse(s.x, s.y, r, r * 0.6).stroke({ color: FX.sparkWhite, width: 2 * (1 - p) + 0.5, alpha: a });
      } else if (s.style === 'cross') {
        const S = FX.spark.cross, l = S.len0 + (S.len1 - S.len0) * p;
        g.rect(s.x - l, s.y - 0.5, l * 2, 1).rect(s.x - 0.5, s.y - l, 1, l * 2).fill({ color: FX.sparkWhite, alpha: a });
        const f = S.fly * p;
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) g.rect(Math.round(s.x + dx * f), Math.round(s.y + dy * f * 0.6), 1, 1).fill({ color: FX.sparkYellow, alpha: a });
      } else {
        const S = FX.spark.star, r = S.r0 + (S.r1 - S.r0) * p, pts: number[] = [];
        for (let k = 0; k < 16; k++) { const ang = (k / 16) * Math.PI * 2, rr = k % 2 ? r * 0.4 : r; pts.push(s.x + Math.cos(ang) * rr, s.y + Math.sin(ang) * rr * 0.75); }
        g.poly(pts).fill({ color: FX.sparkWhite, alpha: a });
        g.circle(s.x, s.y, r * 0.35).fill({ color: FX.sparkYellow, alpha: a });
      }
      return true;
    });
    // ---- Porygon's digital bolts ----
    const style = FX.bolt[devChoice('bolt') as 'small' | 'medium'] ?? FX.bolt.small;
    const alive = new Set<number>();
    for (const p of projectiles) {
      alive.add(p.id);
      const [x, y] = proj.p(p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha, p.pz + (p.z - p.pz) * alpha + FX.boltLift);
      let tr = this.trails.get(p.id);
      if (!tr) this.trails.set(p.id, (tr = []));
      const last = tr[0];
      if (!last || Math.abs(last.x - x) + Math.abs(last.y - y) >= style.step) tr.unshift({ x, y });
      if (tr.length > style.trail + 1) tr.length = style.trail + 1;
      tr.forEach((q, k) => {
        if (!k) return;
        const a = 0.7 * (1 - k / (style.trail + 1));
        g.rect(Math.round(q.x) - 1, Math.round(q.y) - 1, 2, 2).fill({ color: FX.boltMagenta, alpha: a });
      });
      const prev = tr[1] ?? { x: x - 1, y };
      const dx = x - prev.x, dy = y - prev.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
      const ux = dx / dl, uy = dy / dl;
      g.circle(x, y, style.len * 0.6).fill({ color: FX.boltMagenta, alpha: 0.35 });
      g.moveTo(x - ux * style.len, y - uy * style.len).lineTo(x, y).stroke({ color: FX.boltCyan, width: 2, alpha: 1 });
      g.rect(Math.round(x) - 1, Math.round(y) - 1, 2, 2).fill({ color: 0xffffff });
    }
    for (const id of [...this.trails.keys()]) if (!alive.has(id)) this.trails.delete(id);
    // ---- area blast rings (sandbox) ----
    this.blasts = this.blasts.filter((b) => {
      const p = (time - b.start) / FX.blastSec;
      if (p >= 1) return false;
      const R = b.r * proj.T;
      g.ellipse(b.x, b.y, R * Math.SQRT2, R * Math.SQRT2 * 0.5).stroke({ color: FX.sparkWhite, width: 2, alpha: 1 - p });
      return true;
    });
    // ---- Poké Balls ----
    const d = this.ballPx();
    this.balls = this.balls.filter((b) => {
      const t = time - b.start;
      if (b.kind === 'recall') {
        // appears beside the member, open while the red light pulls it in, then closes and fades
        if (t >= FX.recallSec) { b.s.destroy(); return false; }
        const open = t < FX.recallSec * 0.7;
        if (open !== b.open || b.s.texture.width !== d) { b.open = open; b.s.texture = ballTexture(d, open); }
        b.s.position.set(Math.round(b.x + 8), Math.round(b.y));
        b.s.alpha = t > FX.recallSec * 0.8 ? 1 - (t - FX.recallSec * 0.8) / (FX.recallSec * 0.2) : 1;
        return true;
      }
      // send-out: drops in, pops open with a white flash, then fades as the member grows
      const end = FX.sendDropSec + FX.sendFlashSec + FX.sendGrowSec;
      if (t >= end) { b.s.destroy(); return false; }
      const drop = Math.min(1, t / FX.sendDropSec);
      const open = t >= FX.sendDropSec;
      if (open !== b.open || b.s.texture.width !== d) { b.open = open; b.s.texture = ballTexture(d, open); }
      b.s.position.set(Math.round(b.x), Math.round(b.y - FX.sendDropPx * (1 - drop)));
      b.s.alpha = t > FX.sendDropSec + FX.sendFlashSec ? 1 - (t - FX.sendDropSec - FX.sendFlashSec) / FX.sendGrowSec : 1;
      const f = (t - FX.sendDropSec) / FX.sendFlashSec;
      if (f >= 0 && f < 1) g.circle(b.x, b.y - d / 2, 2 + 10 * f).fill({ color: 0xffffff, alpha: 0.9 * (1 - f) });
      return true;
    });
    // ---- damage numbers (screen space, so they stay readable at any zoom) ----
    this.nums = this.nums.filter((n) => {
      const t = time - n.start;
      if (t >= FX.dmgLifeSec) { n.text.destroy(); return false; }
      const [sx, sy] = screenOf(n.wx, n.wy);
      const pop = t < FX.dmgPopSec ? 1.4 - 0.4 * (t / FX.dmgPopSec) : 1;
      n.text.scale.set(pop);
      n.text.position.set(Math.round(sx), Math.round(sy - FX.dmgRisePx * (t / FX.dmgLifeSec)));
      n.text.alpha = t > FX.dmgLifeSec - FX.dmgFadeSec ? (FX.dmgLifeSec - t) / FX.dmgFadeSec : 1;
      return true;
    });
  }

  clear() {
    for (const b of this.balls) b.s.destroy();
    for (const n of this.nums) n.text.destroy();
    this.balls = []; this.nums = []; this.sparks = []; this.blasts = [];
    this.flashes.clear(); this.sendOuts.clear(); this.trails.clear();
    this.g.clear();
  }
}
