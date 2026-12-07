// Runtime shaders (Pixi v8 filters): animated water and per-pack colour grading.
import { Filter, GlProgram, UniformGroup } from 'pixi.js';
import type { GradeParams } from '../packs/types';

const VERT = `in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vScreen;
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
  vScreen = aPosition * uOutputFrame.zw + uOutputFrame.xy;
}`;

const WATER_FRAG = `in vec2 vTextureCoord;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform float uTime;
uniform float uStrength;
uniform float uZoom;
uniform vec2 uOrigin;
void main(void) {
  // world-anchored waves (so they don't slide when the camera pans)
  vec2 w = (vScreen - uOrigin) / uZoom;
  float wave = sin(w.y * 0.35 + uTime * 1.6 + sin(w.x * 0.05) * 2.0) + sin(w.x * 0.11 - uTime * 1.1);
  vec2 off = vec2(wave * 0.6, 0.0) * uStrength * uInputSize.zw * uZoom;
  vec4 c = texture(uTexture, vTextureCoord + off);
  // moving glints
  float g = sin(w.x * 0.21 + w.y * 0.43 - uTime * 2.3) * sin(w.y * 0.17 - uTime * 1.3 + w.x * 0.05);
  float glint = smoothstep(0.86, 0.98, g) * uStrength;
  c.rgb += vec3(glint * 0.35) * c.a;
  finalColor = c;
}`;

const GRADE_FRAG = `in vec2 vTextureCoord;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uOutputFrame;
uniform float uSat;
uniform float uContrast;
uniform float uBright;
uniform float uWarm;
uniform float uVignette;
uniform float uHaze;
void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  vec3 rgb = c.rgb;
  float l = dot(rgb, vec3(0.299, 0.587, 0.114));
  rgb = mix(vec3(l), rgb, uSat);
  rgb = (rgb - 0.5) * uContrast + 0.5;
  rgb *= uBright;
  rgb += vec3(uWarm * 0.06, uWarm * 0.015, -uWarm * 0.05);
  // soft light lift (painterly haze), stronger toward the top of the screen
  vec2 uv = vScreen / uOutputFrame.zw;
  rgb = mix(rgb, vec3(1.0, 0.97, 0.9), uHaze * (0.15 + 0.25 * (1.0 - uv.y)) * (0.6 + 0.4 * l));
  float d = distance(uv, vec2(0.5));
  rgb *= 1.0 - uVignette * smoothstep(0.35, 0.85, d);
  finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`;

export class WaterFilter extends Filter {
  private u: UniformGroup;
  constructor() {
    const u = new UniformGroup({
      uTime: { value: 0, type: 'f32' },
      uStrength: { value: 0.7, type: 'f32' },
      uZoom: { value: 1, type: 'f32' },
      uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
    });
    super({ glProgram: GlProgram.from({ vertex: VERT, fragment: WATER_FRAG, name: 'pw-water' }), resources: { waterUniforms: u } });
    this.u = u;
  }
  update(time: number, strength: number, zoom: number, ox: number, oy: number) {
    this.u.uniforms.uTime = time;
    this.u.uniforms.uStrength = strength;
    this.u.uniforms.uZoom = zoom;
    const o = this.u.uniforms.uOrigin as Float32Array;
    o[0] = ox; o[1] = oy;
  }
}

export class GradeFilter extends Filter {
  private u: UniformGroup;
  constructor() {
    const u = new UniformGroup({
      uSat: { value: 1, type: 'f32' },
      uContrast: { value: 1, type: 'f32' },
      uBright: { value: 1, type: 'f32' },
      uWarm: { value: 0, type: 'f32' },
      uVignette: { value: 0, type: 'f32' },
      uHaze: { value: 0, type: 'f32' },
    });
    super({ glProgram: GlProgram.from({ vertex: VERT, fragment: GRADE_FRAG, name: 'pw-grade' }), resources: { gradeUniforms: u } });
    this.u = u;
  }
  set(g: GradeParams) {
    const v = this.u.uniforms;
    v.uSat = g.saturation; v.uContrast = g.contrast; v.uBright = g.brightness;
    v.uWarm = g.warmth; v.uVignette = g.vignette; v.uHaze = g.haze;
  }
  static neutral(g: GradeParams): boolean {
    return Math.abs(g.saturation - 1) < 0.08 && Math.abs(g.contrast - 1) < 0.05 && Math.abs(g.brightness - 1) < 0.03 && !g.warmth && !g.vignette && !g.haze;
  }
}

// Tilt-shift (miniature faking): a blur that grows from a sharp band across the middle of the screen
// toward the top and bottom edges, with a little extra saturation where it blurs. Two passes (across,
// then down), 9 taps each, the tap spacing scaled per pixel by its distance from the band.
const TILT_FRAG = `in vec2 vTextureCoord;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec2 uDir;
uniform float uBand;
uniform float uFalloff;
uniform float uMaxBlur;
uniform float uSat;
uniform float uVisible;
void main(void) {
  // 0..1 over the part of the screen above the bottom HUD
  float y = (vScreen.y - uOutputFrame.y) / (uOutputFrame.w * uVisible);
  float d = abs(y - 0.5) - uBand * 0.5;
  float k = smoothstep(0.0, uFalloff, d);
  if (k <= 0.001) { finalColor = texture(uTexture, vTextureCoord); return; }
  vec2 step = uDir * uInputSize.zw * uMaxBlur * k * 0.5;
  vec4 c = texture(uTexture, vTextureCoord) * 0.2270;
  c += (texture(uTexture, vTextureCoord + step) + texture(uTexture, vTextureCoord - step)) * 0.1945;
  c += (texture(uTexture, vTextureCoord + step * 2.0) + texture(uTexture, vTextureCoord - step * 2.0)) * 0.1216;
  c += (texture(uTexture, vTextureCoord + step * 3.0) + texture(uTexture, vTextureCoord - step * 3.0)) * 0.0540;
  c += (texture(uTexture, vTextureCoord + step * 4.0) + texture(uTexture, vTextureCoord - step * 4.0)) * 0.0162;
  if (uSat > 0.0) {
    float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    c.rgb = max(mix(vec3(l), c.rgb, 1.0 + uSat * k), 0.0);
  }
  finalColor = c;
}`;

export class TiltShiftFilter extends Filter {
  private u: UniformGroup;
  /** `dir` (1,0) blurs across, (0,1) down; give the saturation lift to one pass only. */
  constructor(dir: [number, number], saturate: boolean) {
    const u = new UniformGroup({
      uDir: { value: new Float32Array(dir), type: 'vec2<f32>' },
      uBand: { value: 0.5, type: 'f32' },
      uFalloff: { value: 0.3, type: 'f32' },
      uMaxBlur: { value: 3, type: 'f32' },
      uSat: { value: 0, type: 'f32' },
      uVisible: { value: 1, type: 'f32' },
    });
    super({ glProgram: GlProgram.from({ vertex: VERT, fragment: TILT_FRAG, name: 'pw-tiltshift' }), resources: { tiltUniforms: u } });
    this.u = u;
    this.saturate = saturate;
  }
  private saturate: boolean;
  /** `visible`: the fraction of the screen height above the bottom HUD (the sharp band is centred in it). */
  set(band: number, falloff: number, maxBlur: number, sat: number, visible: number) {
    const v = this.u.uniforms;
    v.uVisible = Math.max(0.2, Math.min(1, visible));
    v.uBand = band; v.uFalloff = falloff; v.uMaxBlur = maxBlur; v.uSat = this.saturate ? sat : 0;
  }
}
