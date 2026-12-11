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
import { drawFx, drawProjectile, fxLife, type BeamLook, type Fx, type HitLook, type PorygonFx } from './recipes';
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
  /** The screen direction a Pokémon's sprite is drawn facing (one of its 8 directions), as a unit vector. */
  facing: (fx: number, fy: number) => [number, number];
  /** Where a shot leaves a Pokémon facing (fx, fy), in px from its feet on screen: the face tip of its sprite at
   *  the fire frame (anim.json muzzle), or null when its data has none. */
  muzzle: (species: string, fx: number, fy: number) => [number, number] | null;
}

interface Num { text: Text; squadId: number; value: number; crit: boolean; start: number; wx: number; wy: number; style: string }
interface Nudge { start: number; ux: number; uy: number; px: number; squash: boolean }
/** A Poké Ball sequence: a recall (into the ball) or a send-out (out of it). */
interface BallSeq { kind: 'recall' | 'send'; start: number; x: number; y: number; lift: number; side: number; sprite: Sprite; seed: number; placed: boolean }
interface Trail { x: number; y: number; t: number }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const out3 = (f: number) => 1 - (1 - f) * (1 - f) * (1 - f);
const in2 = (f: number) => f * f;

/** Porygon's beam and hit versions: Dev Mode choices (owner, 2026-12-11: a white glowing beam with squares). */
const beamLook = () => (devChoice('porygonBeam') || 'shed') as BeamLook;
const hitLook = () => (devChoice('porygonHit') || 'grid') as HitLook;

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
      const beamHit = e.ranged && sp?.rangedKind === 'beam';
      const move = e.ranged ? (beamHit ? 'whiteBeam' : 'digitalBolt') : sp?.attackFx ?? null;
      const look = beamHit ? hitLook() : undefined;
      if (seen) {
        this.add({ kind: 'hit', start: time, x, y: y - ly, ax, ay: e.ranged ? ay0 - aly : ay, gy: y, crit: e.crit, move, look, seed: this.seed++, r: 0, lite });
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
      // the shot leaves from the tip of the face at the bottom of the lean (owner, 2026-12-11), measured on the
      // sprite for each direction; without that data, a little in front of the body
      const [bx, by] = h.at(e.x, e.y, e.z);
      const tip = h.muzzle(e.species, e.fx, e.fy);
      let x: number, y: number;
      if (tip) { x = Math.round(bx) + tip[0]; y = Math.round(by) + tip[1]; }
      else {
        const [ux, uy] = h.facing(e.fx, e.fy);
        x = bx + ux * T.muzzle.forward; y = by - h.lift(e.memberId, e.species) - T.muzzle.up + uy * T.muzzle.forward * 0.6;
      }
      const move: PorygonFx = e.t === 'beam' ? 'whiteBeam' : 'digitalBolt';
      const look = e.t === 'beam' ? beamLook() : undefined;
      this.add({ kind: 'charge', start: time, x, y, ax: x, ay: y, gy: y, crit: false, move, look, seed: this.seed++, r: 0, lite });
      if (e.t === 'beam') {
        const [tx, ty] = h.at(e.tx, e.ty, e.tz);
        this.add({ kind: 'beam', start: time, x: tx, y: ty - h.lift(e.targetId, ''), ax: x, ay: y, gy: ty, crit: false, move, look, seed: this.seed++, r: 0, lite });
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

  private ballPx() { return T.ballPx; }

  private newBall(kind: BallSeq['kind'], time: number, x: number, y: number, lift: number): BallSeq {
    const s = new Sprite();
    this.balls.addChild(s);
    return { kind, start: time, x, y, lift, side: 1, sprite: s, seed: this.seed++, placed: kind === 'recall' };
  }

  /** A member being sent out (reinforce, revive): how it's drawn now. `feet` is its spot in world px.
   *  As in the games (owner, 2026-12-09): an orb of energy arcs out of the ball, grows into the Pokémon's shape
   *  as pale blue light, and then its colours come back. */
  sendState(memberId: number, time: number, fx: number, fy: number, lift: number): { scale: number; white: number; tint: number; ox: number; oy: number } | null {
    const b = this.sends.get(memberId);
    if (!b) return null;
    b.x = fx; b.y = fy; b.lift = lift; b.placed = true;
    const f = (time - b.start) / T.ballSec;
    if (f >= 1) { b.sprite.destroy(); this.sends.delete(memberId); return null; }
    const B = T.ballSeq;
    const grow = out3(clamp01((f - B.orbTo) / (B.formTo - B.orbTo)));
    return {
      scale: f < B.orbTo ? 0 : 0.12 + 0.88 * grow,
      white: f < B.formTo ? 1 : 1 - clamp01((f - B.formTo) / (B.fadeTo - B.formTo)),
      tint: T.sendEnergy,
      ox: 0, oy: 0,
    };
  }

  /** Starts a fainted member's recall (after its Faint / Hurt animation). `key` names the corpse. */
  startRecall(key: number, time: number, x: number, y: number, lift: number) {
    this.recalls.set(key, this.newBall('recall', time, x, y, lift));
  }

  /** A recalled member now (owner, 2026-12-09: like the games): the beam hits it, it turns into flickering red
   *  energy, then shrinks and flies along an arc into the ball's opening; done when it's in. */
  recallState(key: number, time: number): { scale: number; red: number; ox: number; oy: number; done: boolean } {
    const b = this.recalls.get(key);
    if (!b) return { scale: 1, red: 0, ox: 0, oy: 0, done: false };
    const f = (time - b.start) / T.ballSec;
    if (f >= 1) { b.sprite.destroy(); this.recalls.delete(key); return { scale: 0, red: 1, ox: 0, oy: 0, done: true }; }
    const B = T.ballSeq;
    const u = clamp01((f - B.pullFrom) / (B.pullTo - B.pullFrom));
    const [x, y] = this.arc(b, in2(u), false);
    const flicker = 0.85 + 0.15 * Math.sin(time * 60);
    return {
      scale: 1 - in2(u),
      red: Math.min(1, clamp01((f - B.beamFrom) / (B.energyFrom - B.beamFrom + 0.1))) * flicker,
      ox: x - b.x, oy: y - (b.y - b.lift),
      done: false,
    };
  }

  /** A point on the arc between the Pokémon's body and the ball's opening (0 = body, 1 = opening), in world px. */
  private arc(b: BallSeq, t: number, outward: boolean): [number, number] {
    const [mx, my] = this.mouth(b);
    const cx = b.x, cy = b.y - b.lift;
    const [ax, ay, zx, zy] = outward ? [mx, my, cx, cy] : [cx, cy, mx, my];
    const kx = (ax + zx) / 2, ky = Math.min(ay, zy) - T.ballSeq.arcLift;
    const a0 = (1 - t) * (1 - t), a1 = 2 * t * (1 - t), a2 = t * t;
    return [a0 * ax + a1 * kx + a2 * zx, a0 * ay + a1 * ky + a2 * zy];
  }

  /** Where the ball sits (its centre), in world px: on the ground beside the Pokémon. */
  private ballAt(b: BallSeq): [number, number] {
    const d = this.ballPx();
    return [b.x + b.side * T.ballSide, b.y - d / 2];
  }

  /** The ball's opening, in world px: it faces the Pokémon (owner, 2026-12-09). */
  private mouth(b: BallSeq): [number, number] {
    const d = this.ballPx(), [bx, by] = this.ballAt(b);
    return [bx - b.side * d * 0.3, by - d * 0.6];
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

  /** The ball beside the Pokémon and its whole sequence (owner, 2026-12-09: ball motion, a pop-open burst, a beam
   *  from the ball, and the Pokémon dissolving into light): it drops in with a bounce, pops open with a flash and a
   *  ring of sparkles, shoots a beam from its button at the Pokémon, the Pokémon breaks into light that swirls into
   *  the opening (recall, red) or swirls out of it and forms the Pokémon (send-out, blue), the lid snaps shut with a
   *  click flash, the ball wobbles and shrinks away with a glint. */
  private drawBall(p: Painter, b: BallSeq, time: number) {
    const f = (time - b.start) / T.ballSec;
    if (f < 0 || f >= 1 || !b.placed) { b.sprite.visible = false; return; }
    const B = T.ballSeq, d = this.ballPx();
    const recall = b.kind === 'recall';
    const glow = recall ? T.recallRed : T.sendBlue;
    // ---- the ball: drop with a bounce, open, close, wobble, shrink away
    const closeAt = recall ? B.closeRecall : B.closeSend;
    const openK = clamp01((f - B.openAt) / B.openFor) * (1 - clamp01((f - closeAt) / B.closeFor));
    const s = b.sprite;
    s.visible = true;
    s.texture = ballTexture(d, openK * T.lidDeg, vfxStyle().ball, b.side > 0 ? 'left' : 'right');
    const [axr, ayr] = ballAnchor(d);
    s.anchor.set(axr, ayr);
    const [bx, by] = this.ballAt(b);
    let dropY = 0;
    if (f < B.landAt) dropY = -B.dropPx * (1 - (f / B.landAt) * (f / B.landAt));
    else if (f < B.landAt + B.bounceFor) dropY = -B.bouncePx * Math.sin(((f - B.landAt) / B.bounceFor) * Math.PI);
    s.position.set(Math.round(bx), Math.round(by + dropY));
    const away = clamp01((f - B.awayAt) / (1 - B.awayAt));
    s.scale.set(1 - away);
    const wob = recall ? B.wobbleRecall : B.wobbleSend;
    s.rotation = f > wob && f < wob + B.wobbleFor ? Math.sin(((f - wob) / B.wobbleFor) * Math.PI * 2) * 0.3 : 0;
    s.alpha = 1;
    const [mx, my] = this.mouth(b);
    const btnX = bx - b.side * d * 0.5, btnY = by;
    const cx = b.x, cy = b.y - b.lift;
    // ---- pop-open burst: a flash and a ring of sparkles flying out
    const pf = (f - B.openAt) / B.burstFor;
    if (pf >= 0 && pf < 1) {
      p.disc(mx, my, B.burstFlash * (1 - pf), 0xffffff, 1 - pf, true);
      for (let k = 0; k < B.sparkles; k++) {
        const a = (k / B.sparkles) * Math.PI * 2 + 0.3;
        const r = B.burstRing * out3(pf);
        p.dot(mx + Math.cos(a) * r, my + Math.sin(a) * r * 0.7, k % 2 ? 2 : 1, k % 2 ? glow : 0xffffff, 1 - pf);
      }
      p.ring(mx, my, B.burstRing * out3(pf), 1, glow, (1 - pf) * 0.8, 0.7);
    }
    // ---- the beam from the button to the Pokémon (anime recall beam), or to its spot (send-out)
    const beamTo = recall ? B.beamToRecall : B.beamToSend;
    if (f >= B.beamFrom && f < beamTo) {
      const bf = (f - B.beamFrom) / (beamTo - B.beamFrom);
      const reach = out3(clamp01(bf / 0.2));
      const fade = bf > 0.75 ? 1 - (bf - 0.75) / 0.25 : 1;
      const ex = btnX + (cx - btnX) * reach, ey = btnY + (cy - btnY) * reach;
      p.line(btnX, btnY, ex, ey, B.beamWidth * 2.2, glow, 0.45 * fade);
      p.line(btnX, btnY, ex, ey, B.beamWidth, glow, 0.95 * fade);
      p.line(btnX, btnY, ex, ey, 1, 0xffffff, 0.9 * fade);
      if (reach > 0.95) p.glow(cx, cy, b.lift * 1.3, glow, 0.5 * fade);
    }
    // ---- the energy orb: on a recall the shrinking red energy becomes an orb that flies into the opening; on a
    // send-out an orb flies out of the opening along an arc to the spot, where it grows into the Pokémon
    const oA = recall ? B.orbFromRecall : B.orbFrom, oB = recall ? B.pullTo : B.orbTo;
    if (f >= oA && f < oB) {
      const u = (f - oA) / (oB - oA);
      const tt = recall ? in2(u) : out3(u);
      const [x, y] = this.arc(b, tt, !recall);
      const r = B.orbPx * (recall ? 0.6 + 0.4 * (1 - u) : 0.6 + 0.4 * u);
      p.glow(x, y, r * 2.4, glow, 0.8);
      p.disc(x, y, r, glow, 1, true);
      p.disc(x, y, r * 0.5, 0xffffff, 1);
      for (let k = 1; k <= 3; k++) {
        // a short trail behind it along the arc
        const [qx, qy] = this.arc(b, Math.max(0, tt - k * 0.07), !recall);
        p.dot(qx + Math.sin(time * 30 + k) * 1.2, qy, k === 1 ? 2 : 1, k % 2 ? 0xffffff : glow, 0.9 - k * 0.22);
      }
    }
    // the light gathering at the opening while energy goes in or out
    if (f >= B.beamFrom && f < (recall ? B.pullTo : B.orbTo) + 0.05) p.glow(mx, my, d * 1.6, glow, 0.55);
    // ---- the lid snaps shut: a click flash
    const cf = (f - (closeAt + B.closeFor)) / B.clickFor;
    if (cf >= 0 && cf < 1) {
      p.disc(bx, by - d * 0.4, 2.5 * (1 - cf), 0xffffff, 1 - cf, true);
      p.burst(bx, by - d * 0.4, 4 * (0.6 + 0.4 * cf), 1, 0xffffff, 1 - cf, 0.4, 0, 1, false);
    }
    // ---- a glint as it shrinks away
    if (away > 0 && away < 1) {
      const g = Math.sin(away * Math.PI);
      p.burst(bx + 1, by - d * 0.6, B.glint * g, 0.6, 0xffffff, g, Math.PI / 4, 0, 1, false);
    }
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
      // numbers pop up with a bounce (owner, 2026-12-09): start tiny, overshoot, settle, then rise
      const P = T.dmgBounce, over = n.style === 'toon' ? P.over * 1.15 : P.over;
      const scale = t < P.upSec ? P.from + (over - P.from) * (t / P.upSec)
        : t < P.upSec + P.settleSec ? over - (over - 1) * ((t - P.upSec) / P.settleSec) : 1;
      const rise = T.dmgRisePx * (t / T.dmgLifeSec);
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
