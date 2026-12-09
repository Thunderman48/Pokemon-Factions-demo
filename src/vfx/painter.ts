// Draws the effects' basic shapes in the current style. Recipes (recipes.ts) only say what to draw;
// the painter decides how: flat or soft, outlined or not, additive light or plain paint, blinking or fading.
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { TUNE } from './tuning';
import type { VfxStyle } from './styles';

let softTex: Texture | null = null;
/** A soft round dot (white; tinted per use) for glows and soft particles. */
function soft(): Texture {
  if (softTex) return softTex;
  const n = 32;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, n, n);
  softTex = Texture.from(c);
  return softTex;
}

const TAU = Math.PI * 2;

export class Painter {
  /** Everything the effects draw this frame (the caller shows it directly or through the pixel pass). */
  readonly root = new Container();
  private g = new Graphics();
  private ga = new Graphics();
  private sprites: Sprite[] = [];
  private used = 0;
  style!: VfxStyle;
  /** Seconds since start (for blinking). */
  time = 0;

  constructor() {
    this.ga.blendMode = 'add';
    this.root.addChild(this.g, this.ga);
  }

  begin(style: VfxStyle, time: number) {
    this.style = style;
    this.time = time;
    this.g.clear();
    this.ga.clear();
    this.used = 0;
  }

  end() {
    for (let k = this.used; k < this.sprites.length; k++) this.sprites[k].visible = false;
  }

  /** Effect opacity in this style: blinking (Game Boy) or a plain fade. `a` is 0..1. */
  alpha(a: number): number {
    if (a <= 0) return 0;
    if (this.style.blink) return a > 0.66 || Math.floor(this.time * TUNE.blinkHz) % 2 === 0 ? 1 : 0;
    return Math.min(1, a);
  }

  private snap(v: number) { return this.style.grid ? Math.round(v) : v; }

  /** Lights add up in the soft styles; flat styles paint. */
  private gl(light: boolean) { return light && this.style.soft ? this.ga : this.g; }

  /** The toon outline, as see-through as the shape it edges (so fading dust doesn't leave dark rings). */
  private outline(g: Graphics, w = 1.5, a = 1) {
    if (this.style.outline) g.stroke({ color: TUNE.outline, width: w, alpha: a, join: 'round' });
  }

  /** A soft glow (light). In flat styles a small solid disc instead, so pixel styles stay crisp. */
  glow(x: number, y: number, r: number, color: number, a: number) {
    a = this.alpha(a);
    if (!a || r <= 0) return;
    if (!this.style.soft && !this.style.glow) { this.g.circle(this.snap(x), this.snap(y), r * 0.45).fill({ color, alpha: a * 0.5 }); return; }
    let s = this.sprites[this.used];
    if (!s) { s = new Sprite(soft()); s.anchor.set(0.5); s.blendMode = 'add'; this.root.addChild(s); this.sprites.push(s); }
    this.used++;
    s.visible = true;
    s.position.set(x, y);
    s.width = s.height = r * 2;
    s.tint = color;
    s.alpha = a;
  }

  /** A filled disc (a flash, a puff, an orb). */
  disc(x: number, y: number, r: number, color: number, a: number, light = false) {
    a = this.alpha(a);
    if (!a || r <= 0) return;
    // additive light adds up fast: soft styles keep it gentle so hits don't blow out to white
    if (this.style.soft && light) { this.glow(x, y, r * 1.4, color, a * 0.55); return; }
    const g = this.gl(light);
    g.circle(this.snap(x), this.snap(y), r).fill({ color, alpha: a });
    if (r >= 3) this.outline(g, 1.2, a);
  }

  /** An impact star: `spikes` points between radii `rIn` and `rOut`; `sx` stretches it along `dir`.
   *  `edge`: outline it in the toon style (only the main shape is, so small stars don't turn black). */
  burst(x: number, y: number, rOut: number, rIn: number, color: number, a: number, rot = 0, dir = 0, sx = 1, edge = true) {
    a = this.alpha(a);
    if (!a || rOut <= 0) return;
    const n = this.style.spikes;
    if (this.style.soft) {
      // soft styles: light streaks out from the centre instead of a flat star
      for (let k = 0; k < n; k++) {
        const ang = rot + (k / n) * TAU;
        const len = rOut * (k % 2 ? 0.65 : 1) * (1 + (sx - 1) * Math.abs(Math.cos(ang - dir)));
        const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len * 0.8;
        this.ga.moveTo(x, y).lineTo(ex, ey).stroke({ color, width: Math.max(1, rIn * 0.4), alpha: a * 0.6, cap: 'round' });
      }
      this.glow(x, y, rOut * 1.1, color, a * 0.4);
      return;
    }
    const pts: number[] = [];
    const spk = this.style.outline ? n : n * 2;
    for (let k = 0; k < spk; k++) {
      const ang = rot + (k / spk) * TAU;
      const r = k % 2 ? rIn : rOut * (this.style.outline && k % 4 === 0 ? 1.25 : 1);
      const st = 1 + (sx - 1) * Math.abs(Math.cos(ang - dir));
      pts.push(this.snap(x + Math.cos(ang) * r * st), this.snap(y + Math.sin(ang) * r * st * 0.8));
    }
    this.g.poly(pts).fill({ color, alpha: a });
    if (edge) this.outline(this.g, 1.2, a);
  }

  /** A shockwave ring, flattened to lie on the ground (`squash` = height / width). */
  ring(x: number, y: number, r: number, width: number, color: number, a: number, squash = 0.6) {
    a = this.alpha(a);
    if (!a || r <= 0) return;
    const g = this.gl(true);
    if (this.style.outline) g.ellipse(x, y, r, r * squash).stroke({ color: TUNE.outline, width: width + 1.5, alpha: a });
    g.ellipse(this.snap(x), this.snap(y), r, r * squash).stroke({ color, width: Math.max(1, width), alpha: a });
  }

  /** A straight stroke (bolts, beams, sparks). */
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, a: number, light = true) {
    a = this.alpha(a);
    if (!a) return;
    const g = this.gl(light);
    if (this.style.outline) g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: TUNE.outline, width: width + 2, alpha: a, cap: 'round' });
    g.moveTo(this.snap(x1), this.snap(y1)).lineTo(this.snap(x2), this.snap(y2)).stroke({ color, width: Math.max(1, width), alpha: a, cap: this.style.grid ? 'butt' : 'round' });
  }

  /** A crescent (the swipe arc): from angle a0 to a1 around (cx, cy), thickest in the middle. */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, width: number, color: number, a: number) {
    a = this.alpha(a);
    if (!a || r <= 0) return;
    const n = 10, out: number[] = [], inn: number[] = [];
    for (let k = 0; k <= n; k++) {
      const f = k / n, ang = a0 + (a1 - a0) * f;
      const w = width * Math.sin(f * Math.PI);
      out.push(this.snap(cx + Math.cos(ang) * r), this.snap(cy + Math.sin(ang) * r * 0.75));
      inn.unshift(this.snap(cy + Math.sin(ang) * (r - w) * 0.75));
      inn.unshift(this.snap(cx + Math.cos(ang) * (r - w)));
    }
    const g = this.gl(true);
    g.poly([...out, ...inn]).fill({ color, alpha: a });
    this.outline(g, 1.5, a);
    if (this.style.soft) this.glow(cx + Math.cos((a0 + a1) / 2) * r, cy + Math.sin((a0 + a1) / 2) * r * 0.75, r * 0.6, color, a * 0.5);
  }

  /** Any closed shape (fangs, fists), points as [x0, y0, x1, y1, ...]. */
  poly(pts: number[], color: number, a: number, edge = true) {
    a = this.alpha(a);
    if (!a) return;
    this.g.poly(pts.map((v) => this.snap(v))).fill({ color, alpha: a });
    if (!edge) return;
    // drawn shapes (fangs, fists) keep a dark edge in every flat style so they read on any ground
    if (!this.style.soft || this.style.outline) this.g.stroke({ color: TUNE.outline, width: this.style.outline ? 1.5 : 1, alpha: a });
  }

  /** A small 3D cube (iso view), turned by `rot`: a light top, a mid left side and a dark right side. */
  cube(x: number, y: number, s: number, rot: number, top: number, left: number, right: number, a: number) {
    a = this.alpha(a);
    if (!a || s <= 0) return;
    const P = (k: number, r: number, dy = 0): [number, number] => [x + Math.cos(rot + (k * Math.PI) / 3) * r, y + Math.sin(rot + (k * Math.PI) / 3) * r * 0.9 + dy];
    // the hexagon's corners and its centre; the three faces meet in the centre
    const c: [number, number] = [x, y];
    const h = [0, 1, 2, 3, 4, 5].map((k) => P(k, s));
    // faces without the dark outline (it muddies something this small), and one thin light edge on top
    const face = (i: number, col: number) => this.poly([...c, ...h[i], ...h[(i + 1) % 6], ...h[(i + 2) % 6]], col, a, false);
    face(4, top); face(0, right); face(2, left);
  }

  /** A small particle (debris, sparks, digital pixels): a square in pixel styles, soft light in soft ones. */
  dot(x: number, y: number, size: number, color: number, a: number) {
    a = this.alpha(a);
    if (!a) return;
    if (this.style.soft) { this.glow(x, y, size * 2.2, color, a); return; }
    const s = Math.max(1, Math.round(size));
    this.g.rect(Math.round(x - s / 2), Math.round(y - s / 2), s, s).fill({ color, alpha: a });
    if (this.style.outline) this.g.stroke({ color: TUNE.outline, width: 1, alpha: a });
  }
}
