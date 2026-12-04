// The 3D Pixel style's final pass, after the common "3D pixel art" pipelines (t3ssel8r-style; the
// leopeltola Godot shader; Kyriota's Unity URP write-up; palette + ordered dither shaders). It reads
// the colour, normal and depth of the low-res scene and, per pixel:
//  1. copies "raw" pixels (depth 0: the Pokémon sprites) untouched;
//  2. outline: where a 4-neighbour is farther away, the nearer pixel gets a darker copy of its colour;
//  3. highlight: on convex edges at about the same depth, the pixel facing the sun gets lighter;
//  4. snaps every pixel to the palette: a 64³ lookup table, built on the GPU, of the nearest colour
//     among the base style's own material colours. (The dither between light bands happens in the
//     colour pass, inside each material's own colour ramp; see tone() in src/gpu/shaders.ts.)
// All numbers come from PIXEL3D in src/gpu/styles.ts.
import { BufferImageSource, Geometry, GlProgram, Mesh, RenderTexture, Shader, Texture, UniformGroup, type Renderer, type TextureSource } from 'pixi.js';
import { SUN } from '../render/materials';
import { paletteData, type Season } from './palette';
import { PIXEL3D, type Grade } from './styles';

const VERT = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main(void) {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uColor;
uniform sampler2D uNormal;
uniform sampler2D uDepth;
uniform sampler2D uLut;
uniform vec2 uSize;
uniform vec2 uOrigin;
uniform vec4 uOutline;  // from, to, strength, -
uniform vec4 uHigh;     // from, to, strength, max depth step
uniform vec3 uViewR;
uniform vec3 uViewU;
uniform vec3 uSun;

// camera depth in tiles (larger = nearer); bg = off the map, raw = drawn black on purpose
float depthAt(vec2 uv, out bool raw, out bool bg) {
  vec4 d = texture(uDepth, uv);
  bg = d.a < 0.5;
  float v = dot(floor(d.rgb * 255.0 + 0.5), vec3(65536.0, 256.0, 1.0));
  raw = !bg && v < 0.5;
  return v / 16777215.0 * 256.0 - 8.0;
}

void main(void) {
  vec4 c = texture(uColor, vUV);
  bool raw, bg;
  float d = depthAt(vUV, raw, bg);
  if (bg || raw) { finalColor = c; return; }
  vec3 n = texture(uNormal, vUV).rgb * 2.0 - 1.0;
  vec2 vc = vec2(dot(n, uViewR), dot(n, uViewU));
  vec2 px = 1.0 / uSize;
  float far = 0.0, behind = 0.0, crease = 0.0;
  for (int i = 0; i < 4; i++) {
    // neighbours in texture space; o is the same offset with screen up = +y
    vec2 t = i == 0 ? vec2(0.0, -1.0) : i == 1 ? vec2(1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(-1.0, 0.0);
    vec2 uv2 = vUV + t * px;
    bool r2, b2;
    float dn = depthAt(uv2, r2, b2);
    if (r2) continue;
    if (b2) { far += 9.0; continue; }
    float dd = d - dn; // > 0: the neighbour is farther away
    far += max(dd, 0.0);
    behind += max(-dd, 0.0);
    if (abs(dd) < uHigh.w) {
      vec3 nn = texture(uNormal, uv2).rgb * 2.0 - 1.0;
      vec2 vn = vec2(dot(nn, uViewR), dot(nn, uViewU));
      vec2 o = vec2(t.x, -t.y);
      // convex: the normals open away from each other; light only the side that faces the sun
      float convex = step(0.02, dot(vc - vn, -o)) * step(0.0, dot(n - nn, uSun));
      crease += (1.0 - dot(n, nn)) * convex;
    }
  }
  float outline = smoothstep(uOutline.x, uOutline.y, far);
  float high = smoothstep(uHigh.x, uHigh.y, crease) * (1.0 - outline) * (1.0 - step(uOutline.x, behind));
  vec3 col = c.rgb;
  col = mix(col, col * (1.0 - uOutline.z), outline);
  col = mix(col, mix(col, vec3(1.0), uHigh.z), high);
  // the palette: 64³ cells laid out as 8 × 8 tiles of 64 × 64 in a 512² texture
  ivec3 q = ivec3(clamp(floor(col * 64.0), 0.0, 63.0));
  vec2 cell = vec2(float((q.b % 8) * 64 + q.r), float((q.b / 8) * 64 + q.g));
  finalColor = vec4(texture(uLut, (cell + 0.5) / 512.0).rgb, 1.0);
}`;

type RGBf = [number, number, number];

/** The colour grade of src/views/filters.ts (GRADE_FRAG) without its screen-position parts. */
function grade(c: RGBf, g: Grade): RGBf {
  const l = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
  return c.map((v, k) => {
    let x = l + (v - l) * g.saturation;
    x = (x - 0.5) * g.contrast + 0.5;
    x *= g.brightness;
    x += [g.warmth * 0.06, g.warmth * 0.015, -g.warmth * 0.05][k];
    return Math.max(0, Math.min(1, x));
  }) as RGBf;
}

/** Fixed colours the Painted shaders use outside the material palette (flowers, decals, berries, foam). */
const EXTRAS: RGBf[] = [
  [0.98, 0.96, 0.88], [0.98, 0.82, 0.38], [0.95, 0.55, 0.55],
  [0.14, 0.14, 0.17], [0.98, 0.98, 0.98], [0.88, 0.22, 0.22], [0.85, 0.24, 0.2], [0.2, 0.4, 0.85], [0.16, 0.16, 0.16],
  [0.28, 0.42, 0.9], [0.95, 0.45, 0.65], [0.98, 0.82, 0.3], [0.88, 0.25, 0.25], [0.96, 0.99, 1.0],
];

const LUT_FRAG = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uPal;
uniform float uCount;
void main(void) {
  ivec2 p = ivec2(floor(vUV * 512.0));
  vec3 c = (vec3(float(p.x % 64), float(p.y % 64), float((p.y / 64) * 8 + p.x / 64)) + 0.5) / 64.0;
  float bd = 1e9; vec3 best = vec3(0.0);
  int n = int(uCount);
  for (int i = 0; i < 1024; i++) {
    if (i >= n) break;
    vec3 q = texelFetch(uPal, ivec2(i, 0), 0).rgb;
    vec3 d = c - q;
    // "redmean"-style weights: closer to how far apart colours look than plain RGB distance
    float dist = dot(d * d, vec3(2.0, 4.0, 3.0));
    if (dist < bd) { bd = dist; best = q; }
  }
  finalColor = vec4(best, 1.0);
}`;

const lutCache = new Map<Season, RenderTexture>();

/** The palette (graded material tones + fixed decal colours) → a 512² nearest-colour lookup on the GPU. */
function paletteLut(renderer: Renderer, season: Season): RenderTexture {
  let rt = lutCache.get(season);
  if (rt) return rt;
  const g = PIXEL3D.grade[season];
  const seen = new Set<number>();
  const pal: number[] = [];
  const add = (c: RGBf) => {
    const r = Math.round(c[0] * 255), gg = Math.round(c[1] * 255), b = Math.round(c[2] * 255);
    const k = (r << 16) | (gg << 8) | b;
    if (!seen.has(k) && pal.length < 1024 * 4) { seen.add(k); pal.push(r, gg, b, 255); }
  };
  const pd = paletteData(season, PIXEL3D.base);
  for (let o = 0; o < pd.length; o += 4) add(grade([pd[o] / 255, pd[o + 1] / 255, pd[o + 2] / 255], g));
  for (const e of EXTRAS) for (const f of [1, 0.78]) add(grade([e[0] * f, e[1] * f, e[2] * f], g));
  const count = pal.length / 4;
  const palTex = new Texture({ source: new BufferImageSource({ resource: new Uint8Array(pal), width: count, height: 1, scaleMode: 'nearest', alphaMode: 'no-premultiply-alpha' }) });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERT, fragment: LUT_FRAG, name: 'pixel3d-lut' }),
    resources: { lutUniforms: new UniformGroup({ uCount: { value: count, type: 'f32' } }), uPal: palTex.source },
  });
  const mesh = new Mesh({ geometry: quadGeometry(512, 512), shader } as never) as unknown as Mesh;
  rt = RenderTexture.create({ width: 512, height: 512, resolution: 1, scaleMode: 'nearest', antialias: false });
  renderer.render({ container: mesh, target: rt, clear: true });
  mesh.destroy();
  shader.destroy();
  palTex.destroy(true);
  lutCache.set(season, rt);
  return rt;
}

function quadGeometry(w: number, h: number): Geometry {
  return new Geometry({
    attributes: {
      aPosition: { buffer: new Float32Array([0, 0, w, 0, w, h, 0, h]), format: 'float32x2' },
      aUV: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' },
    },
    indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
}

/** A quad that runs the final pass; draw it into the low-res target. */
export class PixelPass {
  readonly mesh: Mesh;
  private u: UniformGroup;
  private shader: Shader;
  private w = 0;
  private h = 0;

  constructor(kz: number) {
    const tl = Math.hypot(kz, kz, 1), toCam = [kz / tl, kz / tl, 1 / tl];
    const up = [-toCam[2] * toCam[0], -toCam[2] * toCam[1], 1 - toCam[2] * toCam[2]];
    const ul = Math.hypot(up[0], up[1], up[2]);
    const o = PIXEL3D.outline, hi = PIXEL3D.highlight;
    this.u = new UniformGroup({
      uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uOutline: { value: new Float32Array([o.from, o.to, o.strength, 0]), type: 'vec4<f32>' },
      uHigh: { value: new Float32Array([hi.from, hi.to, hi.strength, hi.maxDepthStep]), type: 'vec4<f32>' },
      uViewR: { value: new Float32Array([Math.SQRT1_2, -Math.SQRT1_2, 0]), type: 'vec3<f32>' },
      uViewU: { value: new Float32Array([up[0] / ul, up[1] / ul, up[2] / ul]), type: 'vec3<f32>' },
      uSun: { value: new Float32Array(SUN), type: 'vec3<f32>' },
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERT, fragment: FRAG, name: 'pixel3d-final' }),
      resources: { pixUniforms: this.u, uColor: Texture.WHITE.source, uNormal: Texture.WHITE.source, uDepth: Texture.WHITE.source, uLut: Texture.WHITE.source },
    });
    this.mesh = new Mesh({ geometry: quadGeometry(1, 1), shader: this.shader } as never) as unknown as Mesh;
  }

  /** Point the pass at the three scene textures (all w × h) and set the world origin for the dither. */
  set(renderer: Renderer, color: TextureSource, normal: TextureSource, depth: TextureSource, w: number, h: number, ox: number, oy: number, season: Season) {
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      const old = this.mesh.geometry;
      this.mesh.geometry = quadGeometry(w, h) as never;
      old.destroy();
      (this.u.uniforms.uSize as Float32Array).set([w, h]);
    }
    (this.u.uniforms.uOrigin as Float32Array).set([ox, oy]);
    const r = this.shader.resources;
    r.uColor = color; r.uNormal = normal; r.uDepth = depth; r.uLut = paletteLut(renderer, season).source;
  }
}
