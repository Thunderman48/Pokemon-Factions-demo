// Combat effects, remade from scratch (owner, 2026-12-08), in the VFX style picked in Dev Mode → DEV.
// Takes the simulation's events (hits, shots, beams, blasts, send-outs) and draws: the move effects and
// Porygon's attacks (recipes.ts), the hurt flash, the hit nudge, damage numbers and the Poké Ball recall
// and send-out (a 3D-shaded ball beside the Pokémon with a drain in or out). Pixel-grid styles are drawn
// into an off-screen texture on the sprites' pixel grid, given their pass (styles.ts) and shown scaled up.
import { BlurFilter, Container, Matrix, RenderTexture, Sprite, Text, type Renderer } from 'pixi.js';
import { DATA } from '../data';
import { devChoice } from '../dev/devChoices';
import type { Projection } from '../geo/projection';
import type { Projectile, SimEvent } from '../sim/world';
import { ballAnchor, ballTexture } from './ball';
import { Painter } from './painter';
import { drawFx, drawProjectile, fxLife, type Fx, type PorygonFx } from './recipes';
import { dmgSize, vfxStyleId } from './settings';
import { STYLES, VfxPostFilter, type VfxStyle, type VfxStyleId } from './styles';
import { TUNE as T } from './tuning';

export type DmgMode = 'off' | 'merged' | 'perHit';

/** What the view hands over each frame. */
export interface FxFrame {
  renderer: Renderer;
  proj: Projection;
  projectiles: Projectile[];
  /** 0..1 between the last two ticks. */
  alpha: number;
  zoom: number;
  /** The world-px rectangle on screen. */
  rect: { x: number; y: number; w: number; h: number };
  /** World px → screen px (for the damage numbers). */
  screenOf: (x: number, y: number) => [number, number];
  /** Can the local player see this tile point? */
  visible: (x: number, y: number) => boolean;
}

/** What the view tells about the world when an event comes in. */
export interface FxHelpers {
  at: (x: number, y: number, z: number) => [number, number];
  /** How high above its feet a member's body centre is, in px. */
  lift: (memberId: number, species?: string) => number;
  visible: (x: number, y: number) => boolean;
  /** Width of a tile in px (the Area blast's radius is in tiles). */
  tilePx: number;
}

interface Num { text: Text; squadId: number; value: number; crit: boolean; start: number; wx: number; wy: number; style: string }
interface Nudge { start: number; ux: number; uy: number; px: number; squash: boolean }
/** A Poké Ball sequence: a recall (into the ball) or a send-out (out of it). */
interface BallSeq { kind: 'recall' | 'send'; start: number; x: number; y: number; lift: number; side: number; sprite: Sprite; seed: number; placed: boolean }
interface Trail { x: number; y: number; t: number }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const out3 = (f: number) => 1 - (1 - f) * (1 - f) * (1 - f);
const in2 = (f: number) => f * f;

/** The VFX style picked in Settings → Display (PMD by default; owner, 2026-12-08). */
export function vfxStyle(): VfxStyle { return STYLES[vfxStyleId() as VfxStyleId] ?? STYLES.pmd; }

export class CombatFx {
  /** World-space effects, drawn above the units. */
  readonly layer = new Container();
  /** Screen-space damage numbers, above the fog. */
  readonly screen = new Container();
  private painter = new Painter();
  private direct = new Container();
  private display = new Sprite();
  private glowSprite = new Sprite();
  private balls = new Container();
  private post = new VfxPostFilter();
  private postHolder = new Container();
  private postSprite = new Sprite();
  private blur = new BlurFilter({ strength: 3, quality: 2 });
  private rtA: RenderTexture | null = null;
  private rtB: RenderTexture | null = null;
  private fx: Fx[] = [];
  private nums: Num[] = [];
  private flashes = new Map<number, number>();
  private nudges = new Map<number, Nudge>();
  private sends = new Map<number, BallSeq>();
  private recalls = new Map<number, BallSeq>();
  private trails = new Map<number, Trail[]>();
  private seed = 1;
  private zoom = 1;

  constructor() {
    this.glowSprite.blendMode = 'add';
    this.glowSprite.filters = [this.blur];
    this.glowSprite.alpha = 0.75;
    this.postHolder.addChild(this.postSprite);
    this.postSprite.filters = [this.post];
    this.layer.addChild(this.direct, this.display, this.glowSprite, this.balls);
  }

  // ---------------------------------------------------------------- events

  handle(e: SimEvent, time: number, h: FxHelpers, mode: DmgMode) {
    const lite = this.zoom < T.lodZoom || this.fx.length >= T.maxFx;
    if (e.t === 'hit') {
      const seen = h.visible(e.x, e.y);
      const [x, y] = h.at(e.x, e.y, e.z);
      const ly = h.lift(e.memberId, '');
      const [ax0, ay0] = e.attackerId ? h.at(e.ax, e.ay, e.az) : [x, y];
      const aly = e.attackerId ? h.lift(e.attackerId, e.attackerSpecies) : ly;
      const ax = ax0, ay = ay0 - (e.ranged ? 0 : aly);
      const sp = DATA.species[e.attackerSpecies];
      const move = e.ranged ? (sp?.rangedKind === 'beam' ? 'digitalBeam' : 'digitalBolt') : sp?.attackFx ?? null;
      if (seen) {
        this.add({ kind: 'hit', start: time, x, y: y - ly, ax, ay: e.ranged ? ay0 - aly : ay, gy: y, crit: e.crit, move, seed: this.seed++, r: 0, lite });
        if (e.memberId) {
          this.flashes.set(e.memberId, time);
          const dx = x - ax0, dy = y - ay0, d = Math.sqrt(dx * dx + dy * dy) || 1;
          const size = T.nudgePx;
          this.nudges.set(e.memberId, { start: time, ux: dx / d, uy: dy / d, px: size * (move === 'headbutt' ? T.headbuttNudge : 1), squash: move === 'bodySlam' });
        }
        if (mode !== 'off') this.addNumber(e.squadId, e.damage, e.crit, x, y - ly - 14, time, mode);
      }
      // the swipe arc at a melee attacker the player can see
      if (!e.ranged && e.attackerId && !lite && h.visible(e.ax, e.ay))
        this.add({ kind: 'swipe', start: time, x, y: y - ly, ax, ay, gy: y, crit: e.crit, move, seed: this.seed++, r: 0, lite });
    } else if (e.t === 'fire' || e.t === 'beam') {
      if (!h.visible(e.x, e.y)) return;
      const [x, y] = h.at(e.x, e.y, e.z + T.lift);
      const move: PorygonFx = e.t === 'beam' ? 'digitalBeam' : 'digitalBolt';
      this.add({ kind: 'charge', start: time, x, y, ax: x, ay: y, gy: y, crit: false, move, seed: this.seed++, r: 0, lite });
      if (e.t === 'beam') {
        const [tx, ty] = h.at(e.tx, e.ty, e.tz);
        this.add({ kind: 'beam', start: time, x: tx, y: ty - h.lift(e.targetId, ''), ax: x, ay: y, gy: ty, crit: false, move, seed: this.seed++, r: 0, lite });
      }
    } else if (e.t === 'blast') {
      const [x, y] = h.at(e.x, e.y, e.z);
      this.add({ kind: 'blast', start: time, x, y, ax: x, ay: y, gy: y, crit: false, move: null, seed: this.seed++, r: e.radius * h.tilePx * Math.SQRT2, lite: false });
    } else if (e.t === 'sendOut') this.sendOut(e.memberId, time);
  }

  private add(f: Fx) {
    if (this.fx.length >= T.maxFx * 1.5) this.fx.shift(); // never let a huge fight pile up effects
    this.fx.push(f);
  }

  private addNumber(squadId: number, dmg: number, crit: boolean, wx: number, wy: number, time: number, mode: DmgMode) {
    const look = vfxStyle().numbers;
    if (mode === 'merged') {
      const cur = this.nums.find((n) => n.squadId === squadId && time - n.start < T.dmgMergeSec);
      if (cur) { cur.value += dmg; cur.crit = cur.crit || crit; cur.start = time; cur.wx = wx; cur.wy = wy; this.styleNumber(cur, look); return; }
    }
    const n: Num = { text: new Text({ text: '' }), squadId, value: dmg, crit, start: time, wx, wy, style: '' };
    n.text.anchor.set(0.5, 1);
    this.styleNumber(n, look);
    this.screen.addChild(n.text);
    this.nums.push(n);
  }

  private styleNumber(n: Num, look: VfxStyle['numbers']) {
    const size = (T.dmgSize[dmgSize()] ?? T.dmgSize.medium) * (n.crit ? T.dmgCritScale : 1);
    n.text.text = `${Math.round(n.value)}${n.crit ? '!' : ''}`;
    n.style = look;
    const fill = n.crit ? T.dmgYellow : T.dmgRed;
    if (look === 'smooth')
      n.text.style = { fontFamily: 'system-ui, sans-serif', fontSize: size + 1, fontWeight: '800', fill, stroke: { color: T.dmgOutline, width: 2 }, dropShadow: { color: fill, blur: 6, distance: 0, alpha: 0.8 } };
    else if (look === 'toon')
      n.text.style = { fontFamily: 'system-ui, sans-serif', fontSize: size + 2, fontWeight: '900', fontStyle: 'italic', fill, stroke: { color: 0x000000, width: 4, join: 'round' } };
    else n.text.style = { fontFamily: 'Pixelify Sans, monospace', fontSize: size, fontWeight: '600', fill, stroke: { color: T.dmgOutline, width: 3 } };
  }

  // ---------------------------------------------------------------- per-member queries for the view

  /** Hurt flash strength for a member now (0 = none). Stronger, not longer (owner, 2026-12-08). */
  flashAlpha(memberId: number, time: number): number {
    const start = this.flashes.get(memberId);
    if (start === undefined) return 0;
    const t = time - start;
    if (t >= T.flashSec) { this.flashes.delete(memberId); return 0; }
    const a = T.flashAlpha;
    if (vfxStyle().blink) return Math.floor(t * T.blinkHz) % 2 === 0 ? 1 : 0;
    return a;
  }

  /** The hit nudge: a small push away from the attacker and back, or Body Slam's squash. */
  nudge(memberId: number, time: number): { dx: number; dy: number; sy: number } {
    const n = this.nudges.get(memberId);
    if (!n) return { dx: 0, dy: 0, sy: 1 };
    const t = time - n.start, end = T.nudgeOutSec + T.nudgeBackSec;
    if (t >= Math.max(end, n.squash ? T.squashSec : 0)) { this.nudges.delete(memberId); return { dx: 0, dy: 0, sy: 1 }; }
    const k = t < T.nudgeOutSec ? t / T.nudgeOutSec : Math.max(0, 1 - (t - T.nudgeOutSec) / T.nudgeBackSec);
    const sy = n.squash && t < T.squashSec ? 1 - (1 - T.squashY) * Math.sin((t / T.squashSec) * Math.PI) : 1;
    return { dx: Math.round(n.ux * n.px * k), dy: Math.round(n.uy * n.px * k * 0.6), sy };
  }

  private ballPx() { return T.ballPx[devChoice('ballSize') || '7'] ?? 7; }

  private newBall(kind: BallSeq['kind'], time: number, x: number, y: number, lift: number): BallSeq {
    const s = new Sprite();
    this.balls.addChild(s);
    return { kind, start: time, x, y, lift, side: 1, sprite: s, seed: this.seed++, placed: kind === 'recall' };
  }

  /** A member being sent out (reinforce, revive): how it's drawn now. `feet` is its spot in world px. */
  sendState(memberId: number, time: number, fx: number, fy: number, lift: number): { scale: number; white: number; ox: number; oy: number } | null {
    const b = this.sends.get(memberId);
    if (!b) return null;
    b.x = fx; b.y = fy; b.lift = lift; b.placed = true;
    const f = (time - b.start) / T.ballSec;
    if (f >= 1) { b.sprite.destroy(); this.sends.delete(memberId); return null; }
    // the light streams out of the ball (0.2–0.55) and forms the Pokémon as a white shape, which then takes its colours
    const grow = out3(clamp01((f - 0.22) / 0.33));
    const [mx, my] = this.mouth(b);
    const k = 1 - grow;
    return {
      scale: f < 0.22 ? 0 : 0.15 + 0.85 * grow,
      white: f < 0.55 ? 1 : 1 - clamp01((f - 0.55) / 0.2),
      ox: (mx - fx) * k, oy: (my - (fy - lift)) * k,
    };
  }

  /** Starts a fainted member's recall (after its Faint / Hurt animation). `key` names the corpse. */
  startRecall(key: number, time: number, x: number, y: number, lift: number) {
    this.recalls.set(key, this.newBall('recall', time, x, y, lift));
  }

  /** A recalled member now: red light, shrinking and drained toward the ball's opening; done when gone. */
  recallState(key: number, time: number): { scale: number; red: number; ox: number; oy: number; done: boolean } {
    const b = this.recalls.get(key);
    if (!b) return { scale: 1, red: 0, ox: 0, oy: 0, done: false };
    const f = (time - b.start) / T.ballSec;
    if (f >= 1) { b.sprite.destroy(); this.recalls.delete(key); return { scale: 0, red: 1, ox: 0, oy: 0, done: true }; }
    const shrink = in2(clamp01((f - 0.25) / 0.45));
    const [mx, my] = this.mouth(b);
    return {
      scale: 1 - shrink,
      red: Math.min(0.9, clamp01((f - 0.12) / 0.18) * 0.9),
      ox: (mx - b.x) * shrink, oy: (my - (b.y - b.lift)) * shrink,
      done: false,
    };
  }

  /** The ball's opening, in world px. */
  private mouth(b: BallSeq): [number, number] {
    const d = this.ballPx();
    return [b.x + b.side * T.ballSide, b.y - d * 0.75];
  }

  // ---------------------------------------------------------------- drawing

  draw(time: number, fr: FxFrame) {
    this.zoom = fr.zoom;
    const style = vfxStyle();
    const p = this.painter;
    p.begin(style, time);
    // move and attack effects
    this.fx = this.fx.filter((f) => {
      const t = time - f.start;
      if (t >= fxLife(f)) return false;
      if (t >= 0) drawFx(p, f, t);
      return true;
    });
    this.drawProjectiles(p, time, fr);
    for (const b of this.recalls.values()) this.drawBall(p, b, time);
    for (const b of this.sends.values()) this.drawBall(p, b, time);
    p.end();
    this.present(style, fr);
    this.drawNumbers(time, fr);
  }

  private drawProjectiles(p: Painter, time: number, fr: FxFrame) {
    const alive = new Set<number>();
    // projectiles (later ranged Pokémon) use the digital bolt look; Porygon's attack is a beam
    const look: PorygonFx = 'digitalBolt';
    const proj = fr.proj, a = fr.alpha;
    for (const q of fr.projectiles) {
      alive.add(q.id);
      const tx = q.px + (q.x - q.px) * a, ty = q.py + (q.y - q.py) * a;
      if (!fr.visible(tx, ty)) continue;
      const [x, y] = proj.p(tx, ty, q.pz + (q.z - q.pz) * a + T.lift);
      let tr = this.trails.get(q.id);
      if (!tr) this.trails.set(q.id, (tr = []));
      const last = tr[0];
      if (!last || Math.abs(last.x - x) + Math.abs(last.y - y) >= T.digitalBolt.step) tr.unshift({ x, y, t: time });
      if (tr.length > 12) tr.length = 12;
      drawProjectile(p, look, x, y, tr, time, q.crit);
    }
    for (const id of [...this.trails.keys()]) if (!alive.has(id)) this.trails.delete(id);
  }

  /** The ball beside the Pokémon, its lid, and the drain stream between the Pokémon and the opening. */
  private drawBall(p: Painter, b: BallSeq, time: number) {
    const f = (time - b.start) / T.ballSec;
    if (f < 0 || f >= 1 || !b.placed) { b.sprite.visible = false; return; }
    const d = this.ballPx();
    const recall = b.kind === 'recall';
    // timeline (fractions of the 0.6 s): pop in, open, stream, close, wobble (recall), fade
    const pop = out3(clamp01(f / 0.12));
    const openK = recall ? clamp01((f - 0.08) / 0.14) * (1 - clamp01((f - 0.72) / 0.1)) : clamp01((f - 0.08) / 0.14) * (1 - clamp01((f - 0.6) / 0.12));
    // the drain light: red going in (recall), blue coming out (send-out; owner, 2026-12-08)
    const glow = recall ? T.recallRed : T.sendBlue;
    const s = b.sprite;
    s.visible = true;
    s.texture = ballTexture(d, openK * T.lidDeg, vfxStyle().ball);
    const [axr, ayr] = ballAnchor(d);
    s.anchor.set(axr, ayr);
    const bx = b.x + b.side * T.ballSide, by = b.y - d / 2;
    s.position.set(Math.round(bx), Math.round(by));
    s.scale.set(pop);
    s.rotation = recall && f > 0.82 && f < 0.94 ? Math.sin(((f - 0.82) / 0.12) * Math.PI * 2) * 0.25 : 0;
    s.alpha = 1 - clamp01((f - 0.88) / 0.12);
    // the drain: particles and a ribbon between the body and the opening (into it on a recall, out on a send-out)
    const s0 = recall ? 0.18 : 0.16, s1 = recall ? 0.74 : 0.56;
    if (f < s0 || f > s1) return;
    const [mx, my] = [bx, by - d * 0.25];
    const cx = b.x, cy = b.y - b.lift;
    const ctrlX = (cx + mx) / 2, ctrlY = Math.min(cy, my) - 10;
    const curve = (u: number): [number, number] => {
      const a0 = (1 - u) * (1 - u), a1 = 2 * u * (1 - u), a2 = u * u;
      return [a0 * cx + a1 * ctrlX + a2 * mx, a0 * cy + a1 * ctrlY + a2 * my];
    };
    const sf = (f - s0) / (s1 - s0);
    const strength = Math.sin(sf * Math.PI);
    // ribbon
    let [px, py] = curve(0);
    for (let k = 1; k <= 8; k++) {
      const [x, y] = curve(k / 8);
      p.line(px, py, x, y, Math.max(1, 3 * strength * (recall ? 1 - k / 10 : k / 10 + 0.2)), glow, 0.75 * strength);
      px = x; py = y;
    }
    // particles riding along the curve (from the body into the ball, or the reverse)
    for (let k = 0; k < T.drainParticles; k++) {
      const ph = (k / T.drainParticles + sf * 1.6) % 1;
      const u = recall ? ph : 1 - ph;
      const [x, y] = curve(u);
      const wob = Math.sin(k * 2.3 + time * 20) * 2 * (1 - Math.abs(u - 0.5) * 2);
      p.dot(x + wob, y + wob * 0.5, k % 3 === 0 ? 2 : 1, k % 2 ? glow : 0xffffff, strength);
    }
    p.glow(mx, my, d * 0.9, glow, 0.6 * strength);
  }

  /** Shows the frame's effects: straight on screen (smooth, toon) or through the pixel-grid texture. */
  private present(style: VfxStyle, fr: FxFrame) {
    const root = this.painter.root;
    if (!style.grid) {
      if (root.parent !== this.direct) this.direct.addChild(root);
      this.display.visible = this.glowSprite.visible = false;
      return;
    }
    if (root.parent) root.parent.removeChild(root);
    const { x, y, w, h } = fr.rect;
    // texels per world px; zoomed far out the texture is capped (effects are tiny there anyway)
    let k = style.grid;
    if (Math.max(w, h) * k > 2048) k = 2048 / Math.max(w, h);
    const x0 = Math.floor(x * k) / k, y0 = Math.floor(y * k) / k;
    const W = Math.max(1, Math.ceil(w * k) + 2), H = Math.max(1, Math.ceil(h * k) + 2);
    if (!this.rtA || this.rtA.width !== W || this.rtA.height !== H) {
      this.rtA?.destroy(true); this.rtB?.destroy(true);
      this.rtA = RenderTexture.create({ width: W, height: H, resolution: 1, scaleMode: 'nearest', antialias: false });
      this.rtB = RenderTexture.create({ width: W, height: H, resolution: 1, scaleMode: 'nearest', antialias: false });
    }
    const r = fr.renderer;
    r.render({ container: root, target: this.rtA, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix().translate(-x0, -y0).scale(k, k) });
    let out = this.rtA;
    if (style.post !== 'none') {
      this.post.set(style.post, Math.round(x0 * k), Math.round(y0 * k));
      this.postSprite.texture = this.rtA;
      r.render({ container: this.postHolder, target: this.rtB!, clear: true, clearColor: [0, 0, 0, 0] });
      out = this.rtB!;
    }
    this.display.visible = true;
    this.display.texture = out;
    this.display.position.set(x0, y0);
    this.display.scale.set(1 / k);
    this.glowSprite.visible = style.glow;
    if (style.glow) {
      this.glowSprite.texture = out;
      this.glowSprite.position.set(x0, y0);
      this.glowSprite.scale.set(1 / k);
    }
  }

  private drawNumbers(time: number, fr: FxFrame) {
    this.nums = this.nums.filter((n) => {
      const t = time - n.start;
      if (t >= T.dmgLifeSec) { n.text.destroy(); return false; }
      const [sx, sy] = fr.screenOf(n.wx, n.wy);
      // numbers pop up (owner, 2026-12-08; two ways to try in Dev Mode)
      let scale = 1, rise = 0;
      if (devChoice('dmgPop') === 'jump') {
        // hops up out of the Pokémon in an arc, falls back a little, then fades
        const P = T.dmgJump;
        rise = P.up * t - 0.5 * P.gravity * t * t;
        scale = t < P.growSec ? P.from + (1 - P.from) * (t / P.growSec) : 1;
      } else {
        // starts tiny, overshoots, settles, then rises
        const P = T.dmgBounce, over = n.style === 'toon' ? P.over * 1.15 : P.over;
        scale = t < P.upSec ? P.from + (over - P.from) * (t / P.upSec)
          : t < P.upSec + P.settleSec ? over - (over - 1) * ((t - P.upSec) / P.settleSec) : 1;
        rise = T.dmgRisePx * (t / T.dmgLifeSec);
      }
      n.text.scale.set(scale);
      n.text.position.set(Math.round(sx), Math.round(sy - rise));
      n.text.alpha = vfxStyle().blink ? (t > T.dmgLifeSec - T.dmgFadeSec && Math.floor(t * T.blinkHz) % 2 ? 0 : 1)
        : t > T.dmgLifeSec - T.dmgFadeSec ? (T.dmgLifeSec - t) / T.dmgFadeSec : 1;
      return true;
    });
  }

  /** Starts the send-out for a member the simulation just brought back (reinforce or revive). */
  sendOut(memberId: number, time: number) {
    if (!this.sends.has(memberId)) this.sends.set(memberId, this.newBall('send', time, 0, 0, 0));
  }

  clear() {
    for (const n of this.nums) n.text.destroy();
    for (const b of [...this.sends.values(), ...this.recalls.values()]) b.sprite.destroy();
    this.nums = []; this.fx = [];
    this.flashes.clear(); this.nudges.clear(); this.sends.clear(); this.recalls.clear(); this.trails.clear();
  }
}
