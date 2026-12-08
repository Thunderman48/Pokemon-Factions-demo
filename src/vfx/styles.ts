// The eight VFX styles the owner asked to compare (2026-12-08). Every effect is described once (recipes.ts);
// a style only decides how it's drawn:
// - grid: draw into an off-screen texture at this many texels per world px (1 = the PMD sprites' pixel grid,
//   1/3 = big blocks), then show it scaled up without smoothing; 0 = draw straight to the screen;
// - post: a pass over that texture (alpha in steps, a 4-shade Game Boy palette, outlines, Bayer dithering);
// - soft: soft round particles and additive light instead of flat shapes;
// - glow: a blurred, additive copy of the pixel layer on top (HD-2D bloom);
// - outline: shapes get a dark outline (toon / anime);
// - blink: effects blink on and off instead of fading (Game Boy).
import { Filter, GlProgram, UniformGroup } from 'pixi.js';

export type VfxStyleId = 'pixel' | 'hd2d' | 'smooth' | 'toon' | 'gameboy' | 'pmd' | 'lowres' | 'dither';
export const VFX_STYLES: VfxStyleId[] = ['pixel', 'hd2d', 'smooth', 'toon', 'gameboy', 'pmd', 'lowres', 'dither'];

export type PostMode = 'none' | 'steps' | 'gameboy' | 'pmd' | 'dither';

export interface VfxStyle {
  id: VfxStyleId;
  grid: number;
  post: PostMode;
  soft: boolean;
  glow: boolean;
  outline: boolean;
  blink: boolean;
  /** Spikes on an impact star (toon bursts are spikier). */
  spikes: number;
  /** Damage-number look. */
  numbers: 'pixel' | 'smooth' | 'toon';
  /** The Poké Ball's shading: plain steps, dithered, or the Game Boy's 4 shades. */
  ball: 'steps' | 'dither' | 'gameboy';
}

export const STYLES: Record<VfxStyleId, VfxStyle> = {
  // Gen 4/5 battle-effect look: flat colours, hard edges, on the sprites' pixel grid, alpha in steps
  pixel: { id: 'pixel', grid: 1, post: 'steps', soft: false, glow: false, outline: false, blink: false, spikes: 8, numbers: 'pixel', ball: 'steps' },
  // HD-2D (Octopath Traveler, Sea of Stars): the pixel layer plus soft additive bloom
  hd2d: { id: 'hd2d', grid: 1, post: 'steps', soft: false, glow: true, outline: false, blink: false, spikes: 8, numbers: 'pixel', ball: 'steps' },
  // modern (StarCraft II, League of Legends): soft glowing particles, additive light, smooth rings, no grid
  smooth: { id: 'smooth', grid: 0, post: 'none', soft: true, glow: false, outline: false, blink: false, spikes: 10, numbers: 'smooth', ball: 'steps' },
  // toon / anime (Pokémon Unite, the anime's hit bursts): flat cel shapes, dark outlines, spiky bursts
  toon: { id: 'toon', grid: 0, post: 'none', soft: false, glow: false, outline: true, blink: false, spikes: 12, numbers: 'toon', ball: 'steps' },
  // Game Boy (Gen 1–2): 4 shades, 1-px lines, blinking instead of fading
  gameboy: { id: 'gameboy', grid: 1, post: 'gameboy', soft: false, glow: false, outline: false, blink: true, spikes: 8, numbers: 'pixel', ball: 'gameboy' },
  // Mystery Dungeon: chunky, bright, outlined pixel effects that match the PMD sprites
  pmd: { id: 'pmd', grid: 1, post: 'pmd', soft: false, glow: false, outline: false, blink: false, spikes: 6, numbers: 'pixel', ball: 'steps' },
  // the modern effects drawn at a third of the resolution: big blocky pixels
  lowres: { id: 'lowres', grid: 1 / 3, post: 'none', soft: true, glow: false, outline: false, blink: false, spikes: 10, numbers: 'pixel', ball: 'steps' },
  // SNES-like: a 16-colour palette, fades and soft edges as Bayer dither patterns
  dither: { id: 'dither', grid: 1, post: 'dither', soft: true, glow: false, outline: false, blink: false, spikes: 8, numbers: 'pixel', ball: 'dither' },
};

const VERT = `in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}
vec2 filterTextureCoord(void) { return aPosition * (uOutputFrame.zw * uInputSize.zw); }
void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}`;

// One pass for the pixel-grid styles. The texture is premultiplied; colours are un-premultiplied first.
// uMode: 1 steps, 2 Game Boy, 3 PMD (hard alpha + 1-px dark outline + a little more saturation), 4 dither.
const POST_FRAG = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform float uMode;
uniform vec2 uOrigin;
// 4×4 Bayer threshold without arrays (works on WebGL 1 too)
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
// a fixed 16-colour palette (SNES-like): the nearest entry
#define PAL(r, g, b) d = c - vec3(r, g, b); dd = dot(d, d); if (dd < bd) { bd = dd; best = vec3(r, g, b); }
vec3 pal16(vec3 c) {
  vec3 best = vec3(0.0); vec3 d; float dd; float bd = 9.0;
  PAL(0.08,0.07,0.10) PAL(0.24,0.20,0.27) PAL(0.47,0.44,0.50) PAL(0.97,0.97,0.94)
  PAL(0.97,0.85,0.38) PAL(0.97,0.56,0.22) PAL(0.85,0.25,0.18) PAL(0.55,0.13,0.18)
  PAL(0.97,0.47,0.78) PAL(0.63,0.38,0.94) PAL(0.28,0.97,0.97) PAL(0.53,0.85,0.97)
  PAL(0.22,0.50,0.85) PAL(0.47,0.78,0.31) PAL(0.78,0.72,0.60) PAL(0.97,0.88,0.25)
  return best;
}
void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  vec2 px = floor(vTextureCoord * uInputSize.xy) + uOrigin;
  vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  float a = c.a;
  if (uMode < 1.5) {
    a = floor(a * 3.0 + 0.35) / 3.0;
  } else if (uMode < 2.5) {
    float l = dot(rgb, vec3(0.299, 0.587, 0.114));
    // the Game Boy's 4 greens
    rgb = l < 0.25 ? vec3(0.06,0.22,0.06) : l < 0.5 ? vec3(0.19,0.38,0.19) : l < 0.75 ? vec3(0.55,0.67,0.06) : vec3(0.61,0.74,0.06);
    a = a > 0.3 ? 1.0 : 0.0;
  } else if (uMode < 3.5) {
    float l = dot(rgb, vec3(0.299, 0.587, 0.114));
    rgb = clamp(mix(vec3(l), rgb, 1.25), 0.0, 1.0);
    a = a > 0.25 ? 1.0 : 0.0;
    if (a == 0.0) {
      vec2 s = uInputSize.zw;
      float n = max(max(texture(uTexture, vTextureCoord + vec2(s.x, 0.0)).a, texture(uTexture, vTextureCoord - vec2(s.x, 0.0)).a),
                    max(texture(uTexture, vTextureCoord + vec2(0.0, s.y)).a, texture(uTexture, vTextureCoord - vec2(0.0, s.y)).a));
      if (n > 0.25) { rgb = vec3(0.16, 0.11, 0.14); a = 1.0; }
    }
  } else {
    float t = bayer4(px);
    a = a > t ? 1.0 : 0.0;
    rgb = pal16(rgb);
  }
  finalColor = vec4(rgb * a, a);
}`;

const MODES: Record<PostMode, number> = { none: 0, steps: 1, gameboy: 2, pmd: 3, dither: 4 };

export class VfxPostFilter extends Filter {
  private u: UniformGroup;
  constructor() {
    const u = new UniformGroup({
      uMode: { value: 1, type: 'f32' },
      uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
    });
    super({ glProgram: GlProgram.from({ vertex: VERT, fragment: POST_FRAG, name: 'pf-vfx-post' }), resources: { vfxPost: u } });
    this.u = u;
  }
  /** `ox, oy`: the texture's world-pixel origin, so dither patterns stay put when the camera moves. */
  set(mode: PostMode, ox: number, oy: number) {
    this.u.uniforms.uMode = MODES[mode];
    const o = this.u.uniforms.uOrigin as Float32Array;
    o[0] = ox; o[1] = oy;
  }
}
