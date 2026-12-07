// GLSL for the GPU styles (Painted, then Toon and Miniature below). Everything is painted per screen pixel at full resolution:
// soft light bands, world-space noise for grass swaths and brush strokes, stylised stone, water
// and procedural decals. Colours come from a small palette texture (one row of 4 tones per material).
import { CONFIG } from '../config';
import { M, SUN } from '../render/materials';
import { BLADE, INK, LEAF_PILE } from './palette';

const f = (v: number) => v.toFixed(5);

const DEFS = `
#define M_GRASS ${M.Grass}
#define M_TALL ${M.TallGrass}
#define M_FLOWERS ${M.Flowers}
#define M_DIRT ${M.Dirt}
#define M_PAVED ${M.Paved}
#define M_SAND ${M.Sand}
#define M_SHALLOW ${M.Shallow}
#define M_WATER ${M.Water}
#define M_BRIDGE ${M.Bridge}
#define M_STAIRS ${M.Stairs}
#define M_CLIFF ${M.Cliff}
#define M_ROCKCLIFF ${M.RockCliff}
#define M_BANK ${M.Bank}
#define M_BRIDGESIDE ${M.BridgeSide}
#define M_LEAVES ${M.Leaves}
#define M_PINE ${M.LeavesPine}
#define M_AUTUMN ${M.LeavesAutumn}
#define M_BARK ${M.Bark}
#define M_BERRY ${M.Berry}
#define M_ROCK ${M.Rock}
#define M_RUIN ${M.Ruin}
#define M_RUINMOSS ${M.RuinMoss}
#define M_STONEBRICK ${M.StoneBrick}
#define M_STONEBLOCK ${M.StoneBlock}
#define M_STONEDARK ${M.StoneDark}
#define M_COBBLE ${M.Cobble}
#define M_PLASTERW ${M.PlasterWhite}
#define M_PLASTERC ${M.PlasterCream}
#define M_TIMBER ${M.Timber}
#define M_PLANK ${M.Plank}
#define M_LOG ${M.Log}
#define M_THATCH ${M.Thatch}
#define M_ROOFRED ${M.RoofRed}
#define M_ROOFBLUE ${M.RoofBlue}
#define M_ROOFSLATE ${M.RoofSlate}
#define M_ROOFGREEN ${M.RoofGreen}
#define M_ROOFORANGE ${M.RoofOrange}
#define M_GLASS ${M.Glass}
#define M_GLASSLIT ${M.GlassLit}
#define M_DOORWOOD ${M.DoorWood}
#define M_DOORGLASS ${M.DoorGlass}
#define M_METAL ${M.Metal}
#define M_GOLD ${M.Gold}
#define M_FIRE ${M.Fire}
#define M_CRYSTAL ${M.Crystal}
#define M_FIELD ${M.Field}
#define M_FIELDLINE ${M.FieldLine}
#define M_POKEBALL ${M.PokeBall}
#define M_SIGNP ${M.SignP}
#define M_SIGNM ${M.SignM}
#define M_LAMP ${M.Lamp}
#define M_CRATE ${M.Crate}
#define M_UNOWN ${M.Unown}
#define M_SHINGLE ${M.Shingle}
#define M_CANVAS ${M.Canvas}
#define M_TEMPLE ${M.TempleStone}
#define M_MARBLE ${M.Marble}
#define M_BLADE ${BLADE}
#define M_LEAFPILE ${LEAF_PILE}
#define M_INK ${INK}
const vec3 SUN = normalize(vec3(${f(SUN[0])}, ${f(SUN[1])}, ${f(SUN[2])}));
`;

export const VERTEX = `
in vec2 aPosition;
in vec3 aWorld;
in vec3 aNormal;
in float aMat;
in vec2 aUV;
in float aHz;
out vec3 vWorld;
out vec3 vNormal;
flat out int vMat;
out vec2 vUV;
out float vHz;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform highp float uTime;
uniform highp float uWind;
uniform highp float uTile;
${DEFS}
void main(void) {
  vec2 p = aPosition;
  int m = int(aMat + 0.5);
  // wind: tall grass blades bend at the tip, tree canopies sway a little
  if (m == M_BLADE) p.x += sin(uTime * 1.8 + aWorld.x * 1.3 + aWorld.y * 0.9) * aHz * uTile * 0.28 * uWind;
  else if ((m == M_LEAVES || m == M_AUTUMN || m == M_PINE) && aHz > 0.5)
    p.x += sin(uTime * 1.1 + aWorld.x * 0.7 + aWorld.y * 0.5) * (aHz - 0.5) * uTile * 0.05 * uWind;
  // flags: a ripple runs from the pole to the free end (hz = 100 + distance from the pole)
  float hz = aHz;
  if (aHz > 99.5) {
    float f = aHz - 100.0;
    p.y += sin(uTime * 6.5 - f * 5.0 + aWorld.x * 2.0) * f * uTile * 0.07 * uWind;
    p.x += sin(uTime * 4.3 - f * 4.0 + aWorld.x * 2.0) * f * uTile * 0.03 * uWind;
    hz = 1.0;
  }
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(p, 1.0)).xy, 0.0, 1.0);
  vWorld = aWorld;
  vNormal = aNormal;
  vMat = m;
  vUV = aUV;
  vHz = hz;
}
`;

const COMMON = `
precision highp float;
precision highp int;
${DEFS}
uniform sampler2D uPalette;
uniform highp float uTime;
uniform float uSeason;
uniform float uMapN;
// integer hash: the old fract(sin)-style hash lost precision far from the map origin, which showed up
// as vertical stripes in the grass (its result stopped depending on one axis)
uint hu(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
  return v.x ^ v.y;
}
float hash(vec2 p) { return float(hu(uvec2(ivec2(floor(p * 64.0)))) >> 8u) * (1.0 / 16777216.0); }
float noise(vec2 p) {
  vec2 i = floor(p), q = fract(p);
  vec2 u = q * q * (3.0 - 2.0 * q);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.9375;
}
// soft banded ramp through the material's 4 tones (painterly, never hard pixel bands)
vec3 tone(int m, float t) {
  float x = clamp(t, 0.0, 1.0) * 3.0;
  float i = min(floor(x), 2.0);
  float r = smoothstep(0.22, 0.78, x - i);
  vec3 a = texelFetch(uPalette, ivec2(int(i), m), 0).rgb;
  vec3 b = texelFetch(uPalette, ivec2(int(i) + 1, m), 0).rgb;
  return mix(a, b, r);
}
// voronoi: distance to nearest and second-nearest cell centre, plus the nearest cell's offset and id
vec4 cells(vec2 p) {
  vec2 i = floor(p);
  float f1 = 9.0, f2 = 9.0; vec2 off = vec2(0.0); float id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = i + vec2(float(x), float(y));
    vec2 c = g + 0.2 + 0.6 * vec2(hash(g), hash(g + 31.7));
    float d = length(p - c);
    if (d < f1) { f2 = f1; f1 = d; off = p - c; id = hash(g + 7.3); } else if (d < f2) f2 = d;
  }
  return vec4(f1, f2 - f1, off.y, id);
}
`;

// ---------------------------------------------------------------- terrain

export const TERRAIN_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uTileTex;
uniform sampler2D uShadow;
uniform sampler2D uShore;
${COMMON}


uniform sampler2D uEdgeA;
uniform sampler2D uEdgeB;
uniform sampler2D uGround; // R forest floor, G wear (src/sim/groundDetail.ts)
// organic ground borders: the smooth nested material fields from src/render/edges.ts
int edgeMat(vec2 p) {
  vec2 uv = p / uMapN;
  vec4 b = texture(uEdgeB, uv);
  if (b.b >= 0.5) return M_WATER;
  if (b.g >= 0.5) return M_SHALLOW;
  if (b.r >= 0.5) return M_PAVED;
  vec4 a = texture(uEdgeA, uv);
  if (a.a >= 0.5) return M_SAND;
  if (a.b >= 0.5) return M_DIRT;
  if (a.g >= 0.5) return M_TALL;
  if (a.r >= 0.5) return M_FLOWERS;
  return M_GRASS;
}

void main(void) {
  vec3 w = vWorld;
  int mat = vMat;
  int face = int(vUV.x + 0.5);
  ivec2 tc = clamp(ivec2(floor(w.xy)), ivec2(0), ivec2(int(uMapN) - 1));
  vec4 tile = texelFetch(uTileTex, tc, 0) * 255.0;
  int gch = int(tile.g + 0.5);
  int lower = gch & 15, cut = gch >> 4, higher = int(tile.b + 0.5);
  float level = floor(tile.a / 64.0);
  vec2 fr = w.xy - vec2(tc);
  vec4 sh = texture(uShadow, w.xy / uMapN);
  float lv = clamp(floor(w.z + 0.5), 0.0, 2.0);
  float objSh = lv < 0.5 ? sh.r : lv < 1.5 ? sh.g : sh.b;
  float ndl = dot(normalize(vNormal), SUN);
  vec3 col;

  if (face != 0) {
    // ---------- cliff faces: big soft stylised stones, warm in light, cool in shade ----------
    float along = face == 1 ? w.y : w.x;
    float topZ = vHz, botZ = vUV.y;
    float fromTop = topZ - w.z, fromBot = w.z - botZ;
    float lit = face == 2 ? 0.6 : face == 3 ? 0.45 : 0.3;
    if (mat == M_BANK) { col = tone(M_BANK, lit + 0.2 * smoothstep(0.0, 0.15, fromBot) - 0.15); }
    else if (mat == M_BRIDGESIDE) { col = tone(M_BRIDGESIDE, lit + (fract(along * 4.0) < 0.1 ? -0.2 : 0.0)); }
    else if (mat == M_ROCKCLIFF) {
      // natural rock: rough boulders in uneven strata, warm lit tops, cracks, shade at the foot
      vec4 c = cells(vec2(along * 1.7, w.z * 3.0 + noise(vec2(along * 1.3, 5.7)) * 0.8));
      float t = lit + c.z * 0.55 + (c.w - 0.5) * 0.22;
      t -= (1.0 - smoothstep(0.0, 0.05, c.y)) * 0.38;              // dark crevices
      t -= (1.0 - smoothstep(0.0, 0.3, fromBot)) * 0.25;           // shade at the foot
      float crack = smoothstep(0.025, 0.0, abs(noise(vec2(along * 6.0, w.z * 2.0)) - 0.5)) * step(0.55, c.w);
      t -= crack * 0.3;
      col = tone(M_ROCKCLIFF, t);
      float hang = 0.05 + noise(vec2(along * 7.0, 1.3)) * 0.1;      // grass over the lip
      if (fromTop < hang) col = tone(M_GRASS, 0.55 + lit * 0.3 - fromTop * 3.0);
      else if (fromTop < hang + 0.03) col *= 0.72;
    }
    else {
      vec4 c = cells(vec2(along * 2.4, w.z * 3.6));
      float t = lit + c.z * 0.35 + (c.w - 0.5) * 0.18;
      t -= (1.0 - smoothstep(0.0, 0.06, c.y)) * 0.28;            // soft gaps between stones
      t -= (1.0 - smoothstep(0.0, 0.35, fromBot)) * 0.22;        // shade at the base
      float crack = smoothstep(0.03, 0.0, abs(noise(vec2(along * 7.0, w.z * 3.0)) - 0.5)) * step(0.62, c.w);
      t -= crack * 0.25;
      col = tone(M_CLIFF, t);
      // grass hanging over the lip
      float hang = 0.04 + noise(vec2(along * 9.0, 3.0)) * 0.08;
      if (fromTop < hang) col = tone(M_GRASS, 0.55 + lit * 0.3 - fromTop * 3.0);
      else if (fromTop < hang + 0.02) col *= 0.82;
    }
    finalColor = vec4(col, 1.0);
    return;
  }

  // ---------- tops ----------
  // light: sun, cast shadows, occlusion at the foot of cliffs
  float shadow = max(objSh, sh.a);
  float ao = 0.0;
  if (higher > 0) {
    float d = 9.0;
    if ((higher & 1) != 0) d = min(d, fr.y);
    if ((higher & 2) != 0) d = min(d, 1.0 - fr.x);
    if ((higher & 4) != 0) d = min(d, 1.0 - fr.y);
    if ((higher & 8) != 0) d = min(d, fr.x);
    ao = pow(max(0.0, 1.0 - d / 0.8), 2.0);
  }
  float edge = 9.0;
  if (lower > 0) {
    if ((lower & 1) != 0) edge = min(edge, fr.y);
    if ((lower & 2) != 0) edge = min(edge, 1.0 - fr.x);
    if ((lower & 4) != 0) edge = min(edge, 1.0 - fr.y);
    if ((lower & 8) != 0) edge = min(edge, fr.x);
  }
  // a cut corner (diagonal cliff): the lip follows the diagonal; the cut-off triangle is the cliff's foot
  if (cut > 0) {
    float dd = 0.7071 * (cut == 1 ? fr.x + fr.y - 1.0 : cut == 2 ? fr.y - fr.x : cut == 3 ? 1.0 - fr.x - fr.y : fr.x - fr.y);
    if (w.z < level - 0.25) { edge = 9.0; ao = max(ao, pow(max(0.0, 1.0 - abs(dd) / 0.7), 2.0)); }
    else edge = min(edge, dd);
  }
  float light = clamp(ndl / 0.82, 0.0, 1.0) * (1.0 - shadow * 0.75) - ao * 0.4;

  // organic borders: the ground comes from the smooth fields; water shows through from the layer below
  if (mat != M_BRIDGE && mat != M_STAIRS) {
    mat = edgeMat(w.xy);
    if (mat == M_WATER || mat == M_SHALLOW) discard;
  }

  float sw = fbm(w.xy * 0.22) - 0.5;                                        // big light swaths
  float stroke = noise(vec2((w.x - w.y) * 2.6, (w.x + w.y) * 11.0)) - 0.5;  // brush strokes along screen x
  float shore = texture(uShore, w.xy / uMapN).r * 3.2;

  if (mat == M_GRASS || mat == M_FLOWERS || mat == M_TALL) {
    int gm = mat == M_TALL ? M_TALL : M_GRASS;
    float mottle = fbm(w.xy * 0.9 + 4.0) - 0.5;                            // painted clumps
    float t = 0.12 + 0.62 * light + sw * 0.4 + mottle * 0.22 + stroke * 0.08 + level * 0.04;
    // ground variety: darker forest floor, trampled grass worn to earth near buildings and paths
    vec2 gd = texture(uGround, w.xy / uMapN).rg;
    float fd = gd.r - noise(w.xy * 0.7 + 9.0) * 0.5;
    float wd = gd.g - noise(w.xy * 2.1 + 13.0) * 0.72;
    t -= smoothstep(0.18, 0.6, fd) * 0.3 + smoothstep(0.2, 0.38, wd) * 0.1;
    col = tone(gm, t);
    float blade = noise(vec2((w.x - w.y) * 15.0, (w.x + w.y) * 34.0));
    if (blade > 0.8) col = mix(col, tone(gm, t + 0.3), 0.55);
    if (edge < 0.07) col = mix(col, tone(gm, 0.95), 0.6);                  // sunlit lip of a cliff
    if (shore < 0.25) col = mix(col, tone(M_SAND, 0.6), (1.0 - shore / 0.25) * 0.35);
    vec4 lc = cells(w.xy * 7.0 + 5.0);                                       // fallen needles in the forest
    if (lc.w < (fd - 0.3) * 0.5 && lc.x < 0.1) col = mix(tone(M_DIRT, 0.15 + light * 0.3), col, smoothstep(0.06, 0.1, lc.x));
    float worn = mat == M_GRASS ? smoothstep(0.38, 0.46, wd) : 0.0;
    if (worn > 0.0) {
      vec3 earth = tone(M_DIRT, 0.2 + 0.55 * light + sw * 0.2 + stroke * 0.1 - (1.0 - smoothstep(0.4, 0.5, wd)) * 0.2);
      col = mix(col, earth, worn);
    }
    // flowers (dense in flower fields) and autumn leaves
    float density = (mat == M_FLOWERS ? 0.85 : 0.05) * (1.0 - worn);
    vec2 cp = w.xy * 4.2;
    vec4 c = cells(cp);
    if (c.w < density && c.x < 0.16) {
      vec3 fc = c.w < density * 0.33 ? vec3(0.98, 0.96, 0.88) : c.w < density * 0.66 ? vec3(0.98, 0.82, 0.38) : vec3(0.95, 0.55, 0.55);
      col = mix(fc * (0.75 + 0.25 * light), col, smoothstep(0.1, 0.16, c.x));
    }
    if (uSeason > 0.5) {
      vec4 l = cells(w.xy * 6.0 + 3.0);
      float pile = fbm(w.xy * 0.6 + 4.0);
      if (l.w < 0.25 + pile * 0.5 && l.x < 0.14) col = mix(tone(M_LEAFPILE, 0.3 + l.w * 2.0 + light * 0.3), col, smoothstep(0.09, 0.14, l.x));
    }
  } else if (mat == M_DIRT || mat == M_SAND) {
    float t = 0.2 + 0.58 * light + sw * 0.22 + stroke * 0.08;
    if (shore < 0.3) t -= (0.3 - shore) * 0.9; // damp near the water
    col = tone(mat, t);
    vec4 c = cells(w.xy * 5.0);
    if (c.w < 0.3 && c.x < 0.09) col = mix(tone(mat, t - 0.25), col, smoothstep(0.05, 0.09, c.x));
  } else if (mat == M_PAVED) {
    // old stone slabs with grass in the gaps
    vec4 c = cells(w.xy * 2.6);
    float t = 0.18 + 0.58 * light + (c.w - 0.5) * 0.2 - c.z * 0.25;
    col = tone(M_PAVED, t);
    float gap = 1.0 - smoothstep(0.02, 0.07, c.y);
    vec3 moss = tone(M_GRASS, 0.3 + light * 0.4);
    col = mix(col, noise(w.xy * 5.0) > 0.45 ? moss : tone(M_PAVED, 0.05), gap);
    if (c.w > 0.8 && noise(w.xy * 3.0) > 0.6) col = mix(col, moss, 0.6);
  } else if (mat == M_STAIRS) {
    float s = fract(w.z * 4.0 + 0.02);
    float t = 0.25 + 0.55 * light + (s > 0.8 ? 0.15 : 0.0) - (1.0 - smoothstep(0.0, 0.22, s)) * 0.4;
    col = tone(M_STAIRS, t + (hash(floor(w.xy * 3.0)) - 0.5) * 0.08);
  } else if (mat == M_BRIDGE) {
    float plank = fract(w.x * 4.0);
    float t = 0.25 + 0.55 * light + (hash(vec2(floor(w.x * 4.0), 1.0)) - 0.5) * 0.15 - (1.0 - smoothstep(0.0, 0.08, plank)) * 0.4;
    col = tone(M_BRIDGE, t);
  } else {
    col = tone(M_GRASS, 0.5);
  }
  finalColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- water

export const WATER_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uShore;
uniform sampler2D uShadow;
${COMMON}
void main(void) {
  vec3 w = vWorld;
  vec4 sd = texture(uShore, w.xy / uMapN);
  float d = sd.g * 3.2; // distance to land, tiles
  float shallow = smoothstep(0.25, 0.75, sd.b);
  float t = 0.16 + (1.0 - smoothstep(0.0, 1.6, d)) * 0.42 + shallow * 0.22;
  // slow moving ripples and sky reflections
  float r1 = noise(vec2((w.x - w.y) * 1.6 + uTime * 0.25, (w.x + w.y) * 5.0 - uTime * 0.4));
  float r2 = noise(vec2((w.x - w.y) * 3.1 - uTime * 0.35, (w.x + w.y) * 9.0 + uTime * 0.3));
  t += (r1 - 0.5) * 0.18;
  float sh = texture(uShadow, w.xy / uMapN).a;
  t -= sh * 0.25;
  vec3 col = mix(tone(M_WATER, t), tone(M_SHALLOW, t), shallow);
  // pebbles showing through the ford
  vec4 pc = cells(w.xy * 3.0);
  col = mix(col, tone(M_SHALLOW, t - 0.25), shallow * (1.0 - smoothstep(0.18, 0.3, pc.x)) * 0.35);
  float glint = smoothstep(0.78, 0.92, r2 * r1 * 1.6);
  col = mix(col, tone(M_WATER, 1.0), glint * 0.6);
  // foam at the shore
  float bank = 0.05 + fbm(w.xy * 1.7) * 0.32;
  float foamEdge = bank + 0.05 + noise(w.xy * 6.0 + uTime * 0.3) * 0.06;
  float foam = 1.0 - smoothstep(foamEdge, foamEdge + 0.05, d);
  col = mix(col, vec3(0.96, 0.99, 1.0), foam * 0.85);
  // organic shoreline: a rim of rounded stones and wet sand eats into the square water tiles
  float wetSand = 1.0 - smoothstep(bank - 0.03, bank, d);
  vec4 st = cells(w.xy * 4.5);
  vec3 rim = st.w > 0.35 ? tone(M_RUIN, 0.35 + st.z * 0.9 + (st.w - 0.5) * 0.2 - sh * 0.25) : tone(M_SAND, 0.42 - sh * 0.2);
  if (st.w > 0.35 && st.y < 0.05) rim = tone(M_RUIN, 0.08);
  col = mix(col, rim, wetSand);
  finalColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- objects (props, buildings, grass)

const GLYPH = `
bool glyph(int which, vec2 uv) {
  // 5×7 letters for the Center (P) and Mart (M) signs; bit 4 = leftmost column
  int P[7] = int[7](30, 17, 17, 30, 16, 16, 16);
  int Mm[7] = int[7](17, 27, 21, 21, 17, 17, 17);
  int gx = int(floor((uv.x - 0.2) / 0.6 * 5.0)), gy = int(floor((uv.y - 0.15) / 0.7 * 7.0));
  if (gx < 0 || gy < 0 || gx > 4 || gy > 6) return false;
  int row = which == 0 ? P[gy] : Mm[gy];
  return ((row >> (4 - gx)) & 1) == 1;
}
`;

const PATTERN = `
// soft surface patterns of building materials (stone courses, roof tiles, planks, plaster), as a tone offset
float matPattern(int m, vec2 uv, vec3 n, float hz) {
  float px = 0.0;
  if (m == M_STONEBLOCK || m == M_STONEBRICK || m == M_STONEDARK || m == M_COBBLE || m == M_TEMPLE) {
    vec2 sz = m == M_STONEBRICK ? vec2(0.26, 0.12) : vec2(0.42, 0.2);
    float row = floor(uv.y / sz.y);
    vec2 g = vec2(uv.x / sz.x + mod(row, 2.0) * 0.5, uv.y / sz.y);
    vec2 q = fract(g);
    float gap = min(min(q.x, 1.0 - q.x) * sz.x, min(q.y, 1.0 - q.y) * sz.y);
    px = -(1.0 - smoothstep(0.004, 0.018, gap)) * 0.3 + (hash(floor(g)) - 0.5) * 0.12 + (q.y - 0.5) * 0.12;
  } else if (m == M_ROOFRED || m == M_ROOFBLUE || m == M_ROOFSLATE || m == M_ROOFGREEN || m == M_ROOFORANGE || m == M_SHINGLE || m == M_THATCH) {
    float rh = 0.12;
    float q = fract(uv.y / rh);
    px = (q - 0.5) * 0.28 - (1.0 - smoothstep(0.0, 0.14, q)) * 0.25;
    if (m != M_THATCH) px -= (1.0 - smoothstep(0.0, 0.05, fract(uv.x / 0.22 + floor(uv.y / rh) * 0.5))) * 0.12;
    else px += (noise(vec2(uv.x * 30.0, uv.y * 4.0)) - 0.5) * 0.3;
  } else if (m == M_CANVAS) {
    px = (noise(uv * 14.0) - 0.5) * 0.08 - (1.0 - smoothstep(0.0, 0.04, fract(uv.x / 0.45))) * 0.1;
  } else if (m == M_PLANK || m == M_DOORWOOD || m == M_CRATE || m == M_LOG) {
    float q = fract((m == M_LOG ? uv.y : uv.x) / 0.14);
    px = -(1.0 - smoothstep(0.0, 0.1, min(q, 1.0 - q))) * 0.25 + (hash(vec2(floor(uv.x / 0.14), 3.0)) - 0.5) * 0.12;
    if (m == M_LOG) px += (q - 0.5) * 0.3;
  } else if (m == M_GLASS || m == M_DOORGLASS) {
    px = fract((uv.x * 0.7 + uv.y) * 2.2) < 0.2 ? 0.35 : -0.05;
  } else if (m == M_PLASTERW || m == M_PLASTERC || m == M_MARBLE) {
    px = (noise(uv * 10.0) - 0.5) * 0.06 - (1.0 - smoothstep(0.0, 0.14, hz)) * 0.12 * step(abs(n.z), 0.5);
  } else if (m == M_FIELD) {
    px = mod(floor((uv.x + uv.y) / 0.5), 2.0) * 0.08 - 0.04;
  } else if (m == M_UNOWN) {
    vec2 g = uv / 0.12; vec2 q = fract(g) - 0.5;
    px = (hash(floor(g)) < 0.45 && dot(q, q) < 0.07) ? 0.35 : 0.0;
  }
  return px;
}
`;

export const OBJECT_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
${COMMON}

${GLYPH}
${PATTERN}

void main(void) {
  vec3 n = normalize(vNormal);
  vec3 w = vWorld;
  int m = vMat;
  float ndl = dot(n, SUN);
  // soft wrap light with a hint of occlusion near the ground and a warm rim on the sun side
  float light = clamp(ndl * 0.62 + 0.42, 0.0, 1.0) * mix(0.72, 1.0, smoothstep(0.0, 0.35, vHz));
  vec3 col;
  float t = light;

  if (m == M_LEAVES || m == M_AUTUMN || m == M_PINE) {
    // layered leaf clumps: dark teal on the shade side, a light crown on top
    float clump = noise(w.xy * 5.0 + w.z * 3.0) - 0.5;
    float fine = noise(w.xy * 13.0 - w.z * 7.0) - 0.5;
    t = clamp(ndl * 0.85 + 0.2, 0.0, 1.0) + clump * 0.5 + fine * 0.12 + smoothstep(0.55, 0.9, n.z) * 0.12;
    if (m == M_PINE) t -= fract(w.z * 3.4) < 0.2 ? 0.18 : 0.0;
    col = tone(m, t);
  } else if (m == M_BLADE) {
    col = tone(M_BLADE, 0.15 + vHz * 1.6 + (hash(floor(w.xy * 9.0)) - 0.5) * 0.2);
  } else if (m == M_ROCK || m == M_RUIN || m == M_RUINMOSS) {
    // stylised stones: bright tops, soft facets, a few cracks, moss on top
    t = clamp(ndl * 0.72 + 0.26, 0.0, 1.0) + (noise(w.xy * 3.0 + w.z) - 0.5) * 0.12;
    float crack = smoothstep(0.025, 0.0, abs(noise(vec2(w.x * 6.0 + w.z * 4.0, w.y * 6.0)) - 0.5));
    t -= crack * 0.3 * step(0.3, abs(n.z - 0.5));
    col = tone(m == M_RUINMOSS ? M_RUINMOSS : m, t);
    if (n.z > 0.55 && noise(w.xy * 4.0) > (m == M_RUIN ? 0.62 : 0.72)) col = tone(M_RUINMOSS, t);
  } else if (m == M_BERRY) {
    int c = int(vUV.x + 0.5);
    vec3 b = c == 0 ? vec3(0.28, 0.42, 0.9) : c == 1 ? vec3(0.95, 0.45, 0.65) : c == 2 ? vec3(0.98, 0.82, 0.3) : vec3(0.88, 0.25, 0.25);
    col = b * (0.55 + 0.6 * clamp(ndl, 0.0, 1.0));
    if (ndl > 0.82) col = mix(col, vec3(1.0), 0.45);
  } else if (m == M_POKEBALL) {
    vec2 d = vUV - 0.5; float r = length(d);
    if (r > 0.47) col = tone(M_PLASTERW, light);
    else if (r > 0.42 || abs(d.y) < 0.05 || (r > 0.11 && r < 0.17)) col = vec3(0.14, 0.14, 0.17);
    else if (r < 0.11) col = vec3(0.98);
    else col = d.y < 0.0 ? vec3(0.88, 0.22, 0.22) : vec3(0.97);
    col *= 0.7 + 0.35 * light;
  } else if (m == M_SIGNP || m == M_SIGNM) {
    bool edgeB = vUV.x < 0.06 || vUV.x > 0.94 || vUV.y < 0.08 || vUV.y > 0.92;
    vec3 board = m == M_SIGNP ? vec3(0.85, 0.24, 0.2) : vec3(0.2, 0.4, 0.85);
    col = edgeB ? vec3(0.16) : glyph(m == M_SIGNP ? 0 : 1, vUV) ? vec3(0.99) : board;
    col *= 0.7 + 0.35 * light;
  } else if (m == M_FIRE || m == M_CRYSTAL || m == M_LAMP || m == M_GLASSLIT) {
    float flick = 0.85 + 0.15 * sin(uTime * 6.0 + w.x * 9.0);
    t = m == M_CRYSTAL ? 0.35 + clamp(ndl, 0.0, 1.0) * 0.55 + 0.15 * sin(uTime * 2.0 + w.z * 8.0) : 0.6 + 0.4 * flick;
    col = tone(m, t) * (m == M_CRYSTAL ? 1.15 : 1.05);
  } else {
    // building materials: soft patterns
    float px = matPattern(m, vUV, n, vHz);
    t = light + px;
    col = tone(m, t);
  }
  // gentle warm rim light on edges facing the sun
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0) * clamp(dot(n.xy, SUN.xy) * 2.0, 0.0, 1.0);
  col += vec3(1.0, 0.92, 0.75) * rim * 0.12;
  finalColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- campfire flame (a quad)

export const FLAME_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
${COMMON}
void main(void) {
  vec2 uv = vUV; // x: -1..1 across, y: 0 bottom .. 1 top
  float sway = sin(uTime * 7.0 + uv.y * 4.0) * 0.12 * uv.y;
  float wid = (1.0 - uv.y) * (0.55 + 0.25 * sin(uTime * 9.0 + uv.y * 6.0)) * smoothstep(0.0, 0.15, uv.y + 0.05);
  float d = abs(uv.x - sway) / max(wid, 0.001);
  float flame = 1.0 - smoothstep(0.7, 1.0, d);
  flame *= 1.0 - smoothstep(0.75, 1.0, uv.y + noise(vec2(uv.x * 3.0, uv.y * 4.0 - uTime * 4.0)) * 0.25);
  if (flame < 0.02) discard;
  float heat = (1.0 - d) * (1.0 - uv.y);
  vec3 col = mix(vec3(0.85, 0.2, 0.08), vec3(1.0, 0.75, 0.25), smoothstep(0.1, 0.5, heat));
  col = mix(col, vec3(1.0, 0.97, 0.8), smoothstep(0.5, 0.85, heat));
  finalColor = vec4(col * flame, flame);
}
`;

// ================================================================ Toon (flat cartoon)
// Flat colours: one lit tone and one hard shadow tone per material (palette columns 2 and 1),
// a highlight (column 3) used sparingly, and dark ink lines. Objects get their ink outlines as
// geometry (see Builder outlines); terrain draws its ink lines here.

const TOON_COMMON = `
${COMMON}
const vec3 INKC = vec3(0.11, 0.094, 0.19);
vec3 lit(int m) { return texelFetch(uPalette, ivec2(2, m), 0).rgb; }
vec3 shd(int m) { return texelFetch(uPalette, ivec2(1, m), 0).rgb; }
vec3 hil(int m) { return texelFetch(uPalette, ivec2(3, m), 0).rgb; }
vec3 flat2(int m, bool l) { return l ? lit(m) : shd(m); }
`;

export const TOON_TERRAIN_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uTileTex;
uniform sampler2D uShadow;
uniform sampler2D uShore;
uniform float uInk;
${TOON_COMMON}


uniform sampler2D uEdgeA;
uniform sampler2D uEdgeB;
uniform sampler2D uGround; // R forest floor, G wear (src/sim/groundDetail.ts)
// organic ground borders: the smooth nested material fields from src/render/edges.ts
int edgeMat(vec2 p) {
  vec2 uv = p / uMapN;
  vec4 b = texture(uEdgeB, uv);
  if (b.b >= 0.5) return M_WATER;
  if (b.g >= 0.5) return M_SHALLOW;
  if (b.r >= 0.5) return M_PAVED;
  vec4 a = texture(uEdgeA, uv);
  if (a.a >= 0.5) return M_SAND;
  if (a.b >= 0.5) return M_DIRT;
  if (a.g >= 0.5) return M_TALL;
  if (a.r >= 0.5) return M_FLOWERS;
  return M_GRASS;
}

void main(void) {
  vec3 w = vWorld;
  int mat = vMat;
  int face = int(vUV.x + 0.5);
  ivec2 tc = clamp(ivec2(floor(w.xy)), ivec2(0), ivec2(int(uMapN) - 1));
  vec4 tile = texelFetch(uTileTex, tc, 0) * 255.0;
  int gch = int(tile.g + 0.5);
  int lower = gch & 15, cut = gch >> 4, higher = int(tile.b + 0.5);
  float level = floor(tile.a / 64.0);
  vec2 fr = w.xy - vec2(tc);
  vec4 sh = texture(uShadow, w.xy / uMapN);
  float lv = clamp(floor(w.z + 0.5), 0.0, 2.0);
  float objSh = lv < 0.5 ? sh.r : lv < 1.5 ? sh.g : sh.b;
  vec3 col;

  if (face != 0) {
    // ---------- cliff faces: big simple stones, lit face / shadow face, ink at top and bottom ----------
    float along = face == 1 ? w.y : w.x;
    float topZ = vHz, botZ = vUV.y;
    float fromTop = topZ - w.z, fromBot = w.z - botZ;
    bool sunny = face != 1;
    if (mat == M_BANK || mat == M_BRIDGESIDE) {
      col = flat2(mat, sunny);
    } else if (mat == M_ROCKCLIFF) {
      // natural rock: big boulders in strata, ink cracks between them
      vec4 c = cells(vec2(along * 1.3, w.z * 2.2 + noise(vec2(along, 5.7)) * 0.6));
      col = flat2(M_ROCKCLIFF, sunny);
      if (c.y < 0.06) col = mix(shd(M_ROCKCLIFF), INKC, sunny ? 0.3 : 0.6);
      else if (c.z > 0.18) col = sunny ? hil(M_ROCKCLIFF) : lit(M_ROCKCLIFF);
      float hang = 0.06 + noise(vec2(along * 6.0, 3.0)) * 0.07;
      if (fromTop < hang) col = flat2(M_GRASS, sunny);
      else if (fromTop < hang + uInk * 0.8) col = INKC;
    } else {
      vec4 c = cells(vec2(along * 1.6, w.z * 2.4));
      col = flat2(M_CLIFF, sunny);
      if (c.y < 0.05) col = sunny ? shd(M_CLIFF) : mix(shd(M_CLIFF), INKC, 0.45);   // stone joints
      else if (sunny && c.z > 0.22) col = hil(M_CLIFF);                              // lit stone tops
      // grass hanging over the lip, wavy edge
      float hang = 0.06 + noise(vec2(along * 6.0, 3.0)) * 0.07;
      if (fromTop < hang) col = flat2(M_GRASS, sunny);
      else if (fromTop < hang + uInk * 0.8) col = INKC;
    }
    if (fromTop < uInk * 0.7 || fromBot < uInk * 0.8) col = INKC;
    finalColor = vec4(col, 1.0);
    return;
  }

  // ---------- tops ----------
  float shadow = max(objSh, sh.a);
  float ao = 0.0;
  if (higher > 0) {
    float d = 9.0;
    if ((higher & 1) != 0) d = min(d, fr.y);
    if ((higher & 2) != 0) d = min(d, 1.0 - fr.x);
    if ((higher & 4) != 0) d = min(d, 1.0 - fr.y);
    if ((higher & 8) != 0) d = min(d, fr.x);
    ao = 1.0 - smoothstep(0.0, 0.45, d);
  }
  float edge = 9.0;
  if (lower > 0) {
    if ((lower & 1) != 0) edge = min(edge, fr.y);
    if ((lower & 2) != 0) edge = min(edge, 1.0 - fr.x);
    if ((lower & 4) != 0) edge = min(edge, 1.0 - fr.y);
    if ((lower & 8) != 0) edge = min(edge, fr.x);
  }
  // a cut corner (diagonal cliff): the lip follows the diagonal; the cut-off triangle is the cliff's foot
  if (cut > 0) {
    float dd = 0.7071 * (cut == 1 ? fr.x + fr.y - 1.0 : cut == 2 ? fr.y - fr.x : cut == 3 ? 1.0 - fr.x - fr.y : fr.x - fr.y);
    if (w.z < level - 0.25) { edge = 9.0; ao = max(ao, pow(max(0.0, 1.0 - abs(dd) / 0.7), 2.0)); }
    else edge = min(edge, dd);
  }
  // one hard shadow edge, slightly wobbly so it reads drawn rather than computed
  float wob = (noise(w.xy * 3.0) - 0.5) * 0.12;
  bool inShade = shadow + wob > 0.42 || ao + wob > 0.55;

  // organic borders: the ground comes from the smooth fields; water shows through from the layer below
  if (mat != M_BRIDGE && mat != M_STAIRS) {
    mat = edgeMat(w.xy);
    if (mat == M_WATER || mat == M_SHALLOW) discard;
  }
  float shore = texture(uShore, w.xy / uMapN).r * 3.2;

  if (mat == M_GRASS || mat == M_FLOWERS || mat == M_TALL) {
    int gm = mat == M_TALL ? M_TALL : M_GRASS;
    col = flat2(gm, !inShade);
    // ground variety: a darker forest floor tone, and bare earth patches near buildings and paths
    vec2 gd = texture(uGround, w.xy / uMapN).rg;
    float fd = gd.r - noise(w.xy * 0.7 + 9.0) * 0.5;
    float wd = gd.g - noise(w.xy * 2.1 + 13.0) * 0.72;
    if (fd > 0.3 && !inShade) col = mix(col, shd(gm), 0.5);
    if (mat == M_GRASS && wd > 0.4) {
      col = wd < 0.43 ? mix(shd(M_DIRT), INKC, 0.2) : flat2(M_DIRT, !inShade);
      finalColor = vec4(col, 1.0);
      return;
    }
    // sparse tufts: little two-stroke marks in the shadow tone
    vec4 c = cells(w.xy * 2.2);
    if (c.w < 0.16) {
      vec2 q = c.zz; q.x = (w.x - w.y) * 2.2;
      float tuft = abs(fract((w.x - w.y) * 6.0) - 0.5);
      if (c.x < 0.13 && tuft < 0.14 && c.z > -0.02) col = inShade ? mix(shd(gm), INKC, 0.25) : shd(gm);
    }
    // flowers: flat dots (dense in flower fields)
    float density = mat == M_FLOWERS ? 0.8 : 0.03;
    vec4 f = cells(w.xy * 3.6 + 1.7);
    if (f.w < density && f.x < 0.13) {
      vec3 fc = f.w < density * 0.33 ? vec3(1.0, 0.98, 0.92) : f.w < density * 0.66 ? vec3(1.0, 0.84, 0.3) : vec3(1.0, 0.5, 0.56);
      col = f.x < 0.045 ? vec3(1.0, 0.82, 0.25) : (inShade ? fc * 0.78 : fc);
    }
    if (uSeason > 0.5) {
      vec4 l = cells(w.xy * 4.5 + 3.0);
      if (l.w < 0.3 && l.x < 0.12) col = flat2(M_LEAFPILE, !inShade);
    }
    if (edge < uInk * 1.2) col = hil(gm);
  } else if (mat == M_DIRT || mat == M_SAND) {
    col = flat2(mat, !inShade && shore > 0.18);
    vec4 c = cells(w.xy * 3.0);
    if (c.w < 0.12 && c.x < 0.09) col = shd(mat);
  } else if (mat == M_PAVED) {
    vec4 c = cells(w.xy * 2.2);
    col = flat2(M_PAVED, !inShade);
    if (c.y < 0.045) col = c.w > 0.7 ? flat2(M_GRASS, !inShade) : shd(M_PAVED);
    else if (!inShade && c.z > 0.2) col = hil(M_PAVED);
  } else if (mat == M_STAIRS) {
    float s = fract(w.z * 4.0 + 0.02);
    col = flat2(M_STAIRS, !inShade && s > 0.25);
    if (s < 0.07) col = INKC;
  } else if (mat == M_BRIDGE) {
    float plank = fract(w.x * 4.0);
    col = flat2(M_BRIDGE, !inShade);
    if (plank < 0.07) col = shd(M_BRIDGE);
  } else {
    col = lit(M_GRASS);
  }
  finalColor = vec4(col, 1.0);
}
`;

export const TOON_WATER_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uShore;
uniform sampler2D uShadow;
uniform float uInk;
${TOON_COMMON}
void main(void) {
  vec3 w = vWorld;
  vec4 sd = texture(uShore, w.xy / uMapN);
  float d = sd.g * 3.2; // distance to land, tiles
  float ford = smoothstep(0.4, 0.6, sd.b);
  float sh = texture(uShadow, w.xy / uMapN).a;
  bool shade = sh > 0.45;
  vec3 col = d < 0.75 || ford > 0.5 ? lit(M_SHALLOW) : lit(M_WATER);
  if (shade) col = d < 0.75 || ford > 0.5 ? shd(M_SHALLOW) : shd(M_WATER);
  // drawn wave marks: short white curls drifting slowly
  float a = (w.x - w.y) * 1.3 + uTime * 0.12;
  float b = (w.x + w.y) * 2.6 + sin(a * 2.0) * 0.6 - uTime * 0.18;
  float lineB = abs(fract(b) - 0.5);
  float mask = noise(vec2(a * 1.4, floor(b) * 3.7));
  if (lineB < 0.045 && mask > 0.62 && d > 0.5) col = hil(M_WATER);
  // shore: sand rim, ink line, white foam band
  float bank = 0.06 + fbm(w.xy * 1.2) * 0.22;
  float foamW = 0.12 + noise(w.xy * 2.0 + uTime * 0.2) * 0.06;
  if (d < bank + uInk * 1.6 + foamW) col = vec3(0.97, 0.99, 1.0);
  if (d < bank + uInk * 1.6) col = INKC;
  if (d < bank) col = flat2(M_SAND, !shade);
  finalColor = vec4(col, 1.0);
}
`;

export const TOON_OBJECT_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
${TOON_COMMON}
${GLYPH}
void main(void) {
  int m = vMat;
  if (m == M_INK) { finalColor = vec4(INKC, 1.0); return; }
  vec3 n = normalize(vNormal);
  vec3 w = vWorld;
  float ndl = dot(n, SUN);
  bool l = ndl > 0.12;
  vec3 col;
  vec2 uv = vUV;
  if (m == M_LEAVES || m == M_PINE || m == M_AUTUMN) {
    float wob = (noise(w.xy * 5.0 + w.z * 3.0) - 0.5) * 0.35;
    col = flat2(m, ndl + wob > 0.05);
    if (ndl + wob > 0.72 && n.z > 0.45) col = hil(m);
  } else if (m == M_BLADE) {
    col = flat2(M_BLADE, vHz > 0.16);
  } else if (m == M_BERRY) {
    int c = int(vUV.x + 0.5);
    vec3 b = c == 0 ? vec3(0.3, 0.45, 0.95) : c == 1 ? vec3(1.0, 0.5, 0.7) : c == 2 ? vec3(1.0, 0.85, 0.3) : vec3(0.95, 0.28, 0.28);
    col = l ? b : b * 0.7;
  } else if (m == M_POKEBALL) {
    vec2 d = vUV - 0.5; float r = length(d);
    if (r > 0.47) col = lit(M_PLASTERW);
    else if (r > 0.41 || abs(d.y) < 0.055 || (r > 0.11 && r < 0.18)) col = INKC;
    else if (r < 0.11) col = vec3(1.0);
    else col = d.y < 0.0 ? vec3(0.95, 0.24, 0.24) : vec3(1.0);
  } else if (m == M_SIGNP || m == M_SIGNM) {
    bool edgeB = vUV.x < 0.07 || vUV.x > 0.93 || vUV.y < 0.09 || vUV.y > 0.91;
    vec3 board = m == M_SIGNP ? vec3(0.92, 0.26, 0.22) : vec3(0.22, 0.44, 0.92);
    col = edgeB ? INKC : glyph(m == M_SIGNP ? 0 : 1, vUV) ? vec3(1.0) : board;
  } else if (m == M_FIRE || m == M_CRYSTAL || m == M_LAMP || m == M_GLASSLIT) {
    col = m == M_CRYSTAL ? flat2(m, ndl > -0.1) : hil(m);
    if (m == M_CRYSTAL && ndl > 0.55) col = hil(m);
  } else if (m == M_GLASS || m == M_DOORGLASS) {
    col = shd(m);
    if (fract((uv.x * 0.7 + uv.y) * 2.2) < 0.18) col = hil(m);
  } else {
    col = flat2(m, l);
    // a few flat drawn details, always in the material's shadow tone
    bool line = false;
    if (m == M_ROOFRED || m == M_ROOFBLUE || m == M_ROOFSLATE || m == M_ROOFGREEN || m == M_ROOFORANGE || m == M_SHINGLE || m == M_THATCH) {
      line = fract(uv.y / 0.16) < 0.12;
    } else if (m == M_STONEBLOCK || m == M_STONEBRICK || m == M_STONEDARK || m == M_COBBLE || m == M_TEMPLE) {
      vec2 sz = m == M_STONEBRICK ? vec2(0.3, 0.15) : vec2(0.45, 0.22);
      float row = floor(uv.y / sz.y);
      vec2 q = fract(vec2(uv.x / sz.x + mod(row, 2.0) * 0.5, uv.y / sz.y));
      line = abs(n.z) < 0.5 && (q.y < 0.08 || q.x < 0.05);
    } else if (m == M_PLANK || m == M_DOORWOOD || m == M_CRATE) {
      line = fract(uv.x / 0.18) < 0.08;
    } else if (m == M_LOG) {
      line = fract(uv.y / 0.16) < 0.1;
    } else if (m == M_UNOWN) {
      vec2 g = uv / 0.12; vec2 q = fract(g) - 0.5;
      if (hash(floor(g)) < 0.45 && dot(q, q) < 0.06) col = hil(M_STONEBLOCK);
    } else if (m == M_FIELD) {
      line = mod(floor((uv.x + uv.y) / 0.5), 2.0) > 0.5;
    }
    if (line) col = l ? shd(m) : mix(shd(m), INKC, 0.3);
    if (l && n.z > 0.9 && (m == M_ROCK || m == M_RUIN)) col = hil(m);
  }
  finalColor = vec4(col, 1.0);
}
`;

// ================================================================ Miniature (clay toy diorama)
// Research (README → Miniature): clay is matte with a soft sheen; light wraps past the terminator and
// scatters warm (more red) inside it; a hemisphere ambient (cool sky above, warm bounce below); a soft
// backlit rim; hand-pressed lumps flatten the normals in patches. Scenery follows model-railway work:
// static-grass flock, foam-clump trees, plaster rock and paths, glossy poured-resin water.

const VIEW_K = f(CONFIG.cliffHeightTiles);
const MINI_COMMON = `
${COMMON}
const vec3 VIEW = normalize(vec3(${VIEW_K}, ${VIEW_K}, 1.0));
// wrap diffuse: light spills past the terminator (soft, like subsurface scattering)
float wrapL(vec3 n) { return clamp((dot(n, SUN) + 0.55) / 1.55, 0.0, 1.0); }
// clay finish: warm scattering at the terminator, hemisphere ambient, soft sheen (gloss 0 clay .. 1 plastic), backlit rim
vec3 clayFinish(vec3 col, vec3 n, float sheen, float gloss) {
  float ndl = dot(n, SUN);
  float term = exp(-pow((ndl + 0.08) / 0.32, 2.0));
  col += vec3(0.15, 0.05, 0.0) * term * (0.35 + 0.65 * dot(col, vec3(0.333)));
  col *= mix(vec3(1.02, 0.95, 0.88) * 0.9, vec3(0.99, 1.01, 1.05), n.z * 0.5 + 0.5);
  vec3 h = normalize(SUN + VIEW);
  float spec = pow(max(dot(n, h), 0.0), mix(9.0, 48.0, gloss)) * mix(0.1, 0.34, gloss) * sheen;
  col += vec3(1.0, 0.97, 0.9) * spec;
  float rim = pow(1.0 - clamp(dot(n, VIEW), 0.0, 1.0), 3.0) * clamp(0.3 + ndl, 0.0, 1.0);
  col += vec3(1.0, 0.94, 0.84) * rim * 0.12;
  return col;
}
// hand-pressed clay: patches with slightly tilted flat normals plus a low wobble
vec3 lumpy(vec3 n, vec3 w, float amt) {
  vec2 p = abs(n.z) > 0.6 ? w.xy : abs(n.x) > abs(n.y) ? vec2(w.y, w.z) : vec2(w.x, w.z);
  vec4 c = cells(p * 3.5 + 11.0);
  vec3 tilt = vec3(fract(c.w * 7.13) - 0.5, fract(c.w * 13.7) - 0.5, fract(c.w * 3.1) - 0.5);
  vec3 lo = vec3(noise(p * 1.6) - 0.5, noise(p * 1.6 + 5.2) - 0.5, 0.0);
  return normalize(n + (tilt * 0.2 + lo * 0.3) * amt);
}
`;

export const MINI_OBJECT_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
${MINI_COMMON}
${GLYPH}
${PATTERN}
void main(void) {
  vec3 n0 = normalize(vNormal);
  vec3 w = vWorld;
  int m = vMat;
  vec3 col;
  vec3 n = n0;
  float sheen = 1.0, gloss = 0.0;
  float foot = mix(0.74, 1.0, smoothstep(0.0, 0.28, vHz)); // contact shadow where a model meets the board

  if (m == M_LEAVES || m == M_AUTUMN || m == M_PINE) {
    // foam-clump trees: round lumps of flock with a fine grain, lit like a soft ball
    vec2 q = w.xy * 4.0 + w.z * 2.6;
    n = normalize(n0 + vec3(noise(q + 3.0) - 0.5, noise(q + 7.0) - 0.5, (noise(q + 1.0) - 0.5) * 0.5) * 0.9);
    float clump = noise(q) - 0.5;
    float grain = hash(floor(w.xy * 24.0 + w.z * 15.0)) - 0.5;
    float t = 0.04 + wrapL(n) * 0.88 + clump * 0.22 + grain * 0.12 + smoothstep(0.5, 0.95, n0.z) * 0.08;
    if (m == M_PINE) t -= fract(w.z * 3.4) < 0.2 ? 0.14 : 0.0;
    col = tone(m, t);
    sheen = 0.25;
  } else if (m == M_BLADE) {
    col = tone(M_BLADE, 0.2 + vHz * 1.5 + (hash(floor(w.xy * 9.0)) - 0.5) * 0.18);
    sheen = 0.0;
  } else if (m == M_ROCK || m == M_RUIN || m == M_RUINMOSS) {
    // chunky clay pebbles and plaster ruins: soft lumps, moss flock on top
    n = lumpy(n0, w, 1.0);
    float t = 0.1 + wrapL(n) * 0.82 + (noise(w.xy * 3.0 + w.z) - 0.5) * 0.1;
    col = tone(m == M_RUINMOSS ? M_RUINMOSS : m, t);
    if (n0.z > 0.55 && noise(w.xy * 4.0) > (m == M_RUIN ? 0.62 : 0.72)) col = tone(M_RUINMOSS, t + (hash(floor(w.xy * 24.0)) - 0.5) * 0.12);
    sheen = 0.6;
  } else if (m == M_BERRY) {
    int c = int(vUV.x + 0.5);
    vec3 b = c == 0 ? vec3(0.28, 0.42, 0.9) : c == 1 ? vec3(0.95, 0.45, 0.65) : c == 2 ? vec3(0.98, 0.82, 0.3) : vec3(0.88, 0.25, 0.25);
    col = b * (0.55 + 0.55 * wrapL(n));
    gloss = 1.0;
  } else if (m == M_POKEBALL) {
    vec2 d = vUV - 0.5; float r = length(d);
    if (r > 0.47) col = tone(M_PLASTERW, wrapL(n));
    else if (r > 0.42 || abs(d.y) < 0.05 || (r > 0.11 && r < 0.17)) col = vec3(0.16, 0.15, 0.18);
    else if (r < 0.11) col = vec3(0.98);
    else col = d.y < 0.0 ? vec3(0.9, 0.24, 0.22) : vec3(0.97);
    col *= 0.72 + 0.32 * wrapL(n);
    gloss = 1.0;
  } else if (m == M_SIGNP || m == M_SIGNM) {
    bool edgeB = vUV.x < 0.06 || vUV.x > 0.94 || vUV.y < 0.08 || vUV.y > 0.92;
    vec3 board = m == M_SIGNP ? vec3(0.88, 0.26, 0.22) : vec3(0.22, 0.42, 0.86);
    col = edgeB ? vec3(0.2) : glyph(m == M_SIGNP ? 0 : 1, vUV) ? vec3(0.99) : board;
    col *= 0.72 + 0.32 * wrapL(n);
    gloss = 0.8;
  } else if (m == M_FIRE || m == M_CRYSTAL || m == M_LAMP || m == M_GLASSLIT) {
    float flick = 0.85 + 0.15 * sin(uTime * 6.0 + w.x * 9.0);
    float t = m == M_CRYSTAL ? 0.35 + clamp(dot(n, SUN), 0.0, 1.0) * 0.55 + 0.15 * sin(uTime * 2.0 + w.z * 8.0) : 0.6 + 0.4 * flick;
    col = tone(m, t) * (m == M_CRYSTAL ? 1.15 : 1.05);
    finalColor = vec4(col, 1.0);
    return;
  } else if (m == M_GLASS || m == M_DOORGLASS) {
    // painted-on windows with a glossy varnish streak
    float t = 0.28 + wrapL(n) * 0.3 + (fract((vUV.x * 0.7 + vUV.y) * 2.2) < 0.2 ? 0.4 : 0.0);
    col = tone(m, t);
    gloss = 1.0;
  } else {
    // building parts: sculpted clay with the pattern pressed in softly
    n = lumpy(n0, w, 0.55);
    float px = matPattern(m, vUV, n0, vHz) * 0.75;
    float t = 0.08 + wrapL(n) * 0.84 + px;
    col = tone(m, t);
    bool roof = m == M_ROOFRED || m == M_ROOFBLUE || m == M_ROOFSLATE || m == M_ROOFGREEN || m == M_ROOFORANGE || m == M_SHINGLE;
    gloss = roof ? 0.45 : m == M_METAL || m == M_GOLD ? 0.9 : 0.0;
    sheen = m == M_THATCH || m == M_CANVAS ? 0.3 : 1.0;
  }
  col = clayFinish(col, n, sheen, gloss) * foot;
  finalColor = vec4(col, 1.0);
}
`;

export const MINI_TERRAIN_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uTileTex;
uniform sampler2D uShadow;
uniform sampler2D uShore;
${MINI_COMMON}
uniform sampler2D uEdgeA;
uniform sampler2D uEdgeB;
uniform sampler2D uGround; // R forest floor, G wear (src/sim/groundDetail.ts)
int edgeMat(vec2 p) {
  vec2 uv = p / uMapN;
  vec4 b = texture(uEdgeB, uv);
  if (b.b >= 0.5) return M_WATER;
  if (b.g >= 0.5) return M_SHALLOW;
  if (b.r >= 0.5) return M_PAVED;
  vec4 a = texture(uEdgeA, uv);
  if (a.a >= 0.5) return M_SAND;
  if (a.b >= 0.5) return M_DIRT;
  if (a.g >= 0.5) return M_TALL;
  if (a.r >= 0.5) return M_FLOWERS;
  return M_GRASS;
}

void main(void) {
  vec3 w = vWorld;
  int mat = vMat;
  int face = int(vUV.x + 0.5);
  ivec2 tc = clamp(ivec2(floor(w.xy)), ivec2(0), ivec2(int(uMapN) - 1));
  vec4 tile = texelFetch(uTileTex, tc, 0) * 255.0;
  int gch = int(tile.g + 0.5);
  int lower = gch & 15, cut = gch >> 4, higher = int(tile.b + 0.5);
  float level = floor(tile.a / 64.0);
  vec2 fr = w.xy - vec2(tc);
  vec4 sh = texture(uShadow, w.xy / uMapN);
  float lv = clamp(floor(w.z + 0.5), 0.0, 2.0);
  float objSh = lv < 0.5 ? sh.r : lv < 1.5 ? sh.g : sh.b;
  vec3 col;

  if (face != 0) {
    // ---------- sculpted plaster rock (model scenery): soft strata, rounded lip, shade at the foot ----------
    float along = face == 1 ? w.y : w.x;
    float topZ = vHz, botZ = vUV.y;
    float fromTop = topZ - w.z, fromBot = w.z - botZ;
    float lit = face == 2 ? 0.62 : face == 3 ? 0.48 : 0.34;
    float t;
    int m = mat == M_BANK ? M_BANK : mat == M_BRIDGESIDE ? M_BRIDGESIDE : mat == M_ROCKCLIFF ? M_ROCKCLIFF : M_CLIFF;
    if (m == M_BRIDGESIDE) t = lit + (fract(along * 4.0) < 0.1 ? -0.18 : 0.0);
    else {
      vec4 c = cells(vec2(along * 1.4, w.z * 2.4 + noise(vec2(along * 1.1, 5.7)) * 0.9));
      t = lit + c.z * 0.4 + (c.w - 0.5) * 0.14;
      t -= (1.0 - smoothstep(0.0, 0.09, c.y)) * 0.16;             // soft sculpted seams, no hard cracks
      t += (noise(vec2(along * 3.0, w.z * 6.0)) - 0.5) * 0.08;
    }
    t -= (1.0 - smoothstep(0.0, 0.32, fromBot)) * 0.24;           // contact shade at the foot
    t += (1.0 - smoothstep(0.0, 0.09, fromTop)) * 0.22;           // the lip rolls over: a rounded highlight
    col = tone(m, t);
    if (m != M_BRIDGESIDE) {
      float hang = 0.05 + noise(vec2(along * 7.0, 1.3)) * 0.09;   // flock grass over the lip
      if (fromTop < hang) col = tone(M_GRASS, 0.6 + lit * 0.3 - fromTop * 2.5 + (hash(floor(vec2(along * 24.0, w.z * 24.0))) - 0.5) * 0.12);
    }
    col *= mix(vec3(1.02, 0.95, 0.88) * 0.94, vec3(1.0), lit);
    finalColor = vec4(col, 1.0);
    return;
  }

  // ---------- tops ----------
  float shadow = max(objSh, sh.a);
  float ao = 0.0;
  if (higher > 0) {
    float d = 9.0;
    if ((higher & 1) != 0) d = min(d, fr.y);
    if ((higher & 2) != 0) d = min(d, 1.0 - fr.x);
    if ((higher & 4) != 0) d = min(d, 1.0 - fr.y);
    if ((higher & 8) != 0) d = min(d, fr.x);
    ao = pow(max(0.0, 1.0 - d / 0.9), 2.0);
  }
  float edge = 9.0;
  if (lower > 0) {
    if ((lower & 1) != 0) edge = min(edge, fr.y);
    if ((lower & 2) != 0) edge = min(edge, 1.0 - fr.x);
    if ((lower & 4) != 0) edge = min(edge, 1.0 - fr.y);
    if ((lower & 8) != 0) edge = min(edge, fr.x);
  }
  if (cut > 0) {
    float dd = 0.7071 * (cut == 1 ? fr.x + fr.y - 1.0 : cut == 2 ? fr.y - fr.x : cut == 3 ? 1.0 - fr.x - fr.y : fr.x - fr.y);
    if (w.z < level - 0.25) { edge = 9.0; ao = max(ao, pow(max(0.0, 1.0 - abs(dd) / 0.7), 2.0)); }
    else edge = min(edge, dd);
  }
  // soft studio light: shadows are lighter and coloured, not black
  float light = 0.84 * (1.0 - shadow * 0.72) - ao * 0.36 + 0.1;

  if (mat != M_BRIDGE && mat != M_STAIRS) {
    mat = edgeMat(w.xy);
    if (mat == M_WATER || mat == M_SHALLOW) discard;
  }
  float sw = fbm(w.xy * 0.2) - 0.5;
  float shore = texture(uShore, w.xy / uMapN).r * 3.2;
  float grain = hash(floor(w.xy * 26.0)) - 0.5;                  // fine flock / plaster grain
  // a rounded lip where the board drops to a lower level
  float lip = 1.0 - smoothstep(0.0, 0.12, edge);

  if (mat == M_GRASS || mat == M_FLOWERS || mat == M_TALL) {
    // static-grass flock: fine grain, soft lighter tufts, darker under trees, worn near paths
    int gm = mat == M_TALL ? M_TALL : M_GRASS;
    float t = 0.02 + 0.62 * light + sw * 0.2 + grain * 0.12 + level * 0.03;
    // tufts: little soft mounds of longer fibres, lit on the sun side and shaded on the other
    vec4 tuft = cells(w.xy * 2.6 + 2.0);
    float tm = (1.0 - smoothstep(0.1, 0.34, tuft.x)) * step(0.4, tuft.w);
    t += tm * (0.08 - tuft.z * 0.5);
    t += (noise(w.xy * 1.3 + 3.0) - 0.5) * 0.16;
    vec2 gd = texture(uGround, w.xy / uMapN).rg;
    float fd = gd.r - noise(w.xy * 0.7 + 9.0) * 0.5;
    float wd = gd.g - noise(w.xy * 2.1 + 13.0) * 0.72;
    t -= smoothstep(0.18, 0.6, fd) * 0.26 + smoothstep(0.2, 0.38, wd) * 0.08;
    t += lip * 0.25;
    col = tone(gm, t);
    if (shore < 0.25) col = mix(col, tone(M_SAND, 0.6), (1.0 - shore / 0.25) * 0.4);
    float worn = mat == M_GRASS ? smoothstep(0.38, 0.46, wd) : 0.0;
    if (worn > 0.0) col = mix(col, tone(M_DIRT, 0.24 + 0.6 * light + grain * 0.06), worn);
    // flowers: little round dots of paint, like scenery flowers
    float density = (mat == M_FLOWERS ? 0.85 : 0.07) * (1.0 - worn);
    vec4 c = cells(w.xy * 4.6);
    if (c.w < density && c.x < 0.15) {
      vec3 fc = c.w < density * 0.33 ? vec3(1.0, 0.97, 0.9) : c.w < density * 0.66 ? vec3(1.0, 0.8, 0.3) : vec3(0.98, 0.45, 0.5);
      fc *= 0.8 + 0.25 * light + (0.15 - c.x) * 1.2;
      col = mix(fc, col, smoothstep(0.1, 0.15, c.x));
    }
    if (uSeason > 0.5) {
      vec4 l = cells(w.xy * 6.0 + 3.0);
      float pile = fbm(w.xy * 0.6 + 4.0);
      if (l.w < 0.25 + pile * 0.5 && l.x < 0.14) col = mix(tone(M_LEAFPILE, 0.35 + l.w * 2.0 + light * 0.3), col, smoothstep(0.09, 0.14, l.x));
    }
  } else if (mat == M_DIRT || mat == M_SAND) {
    // smooth painted plaster, a little darker where it's damp
    float t = 0.16 + 0.66 * light + sw * 0.12 + grain * 0.05 + lip * 0.2;
    if (shore < 0.3) t -= (0.3 - shore) * 0.7;
    col = tone(mat, t);
  } else if (mat == M_PAVED) {
    // pale modelled road: soft slabs, barely-there seams
    vec4 c = cells(w.xy * 2.2);
    float t = 0.2 + 0.64 * light + (c.w - 0.5) * 0.08 - c.z * 0.08 + grain * 0.04 + lip * 0.2;
    t -= (1.0 - smoothstep(0.02, 0.06, c.y)) * 0.12;
    col = tone(M_PAVED, t);
  } else if (mat == M_STAIRS) {
    float s = fract(w.z * 4.0 + 0.02);
    float t = 0.28 + 0.55 * light + (s > 0.8 ? 0.16 : 0.0) - (1.0 - smoothstep(0.0, 0.22, s)) * 0.3;
    col = tone(M_STAIRS, t);
  } else if (mat == M_BRIDGE) {
    float plank = fract(w.x * 4.0);
    float t = 0.28 + 0.55 * light + (hash(vec2(floor(w.x * 4.0), 1.0)) - 0.5) * 0.12 - (1.0 - smoothstep(0.0, 0.1, plank)) * 0.3;
    col = tone(M_BRIDGE, t);
  } else {
    col = tone(M_GRASS, 0.55);
  }
  // shade is tinted cool-violet (studio fill light) instead of only darker
  col = mix(col, col * vec3(0.86, 0.88, 1.04), shadow * 0.55);
  finalColor = vec4(col, 1.0);
}
`;

export const MINI_WATER_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
uniform sampler2D uShore;
uniform sampler2D uShadow;
${MINI_COMMON}
void main(void) {
  // poured resin water: deep clear colour, lighter at the edge, a slow glossy surface with a bright streak
  vec3 w = vWorld;
  vec4 sd = texture(uShore, w.xy / uMapN);
  float d = sd.g * 3.2; // distance to land, tiles
  float shallow = smoothstep(0.25, 0.75, sd.b);
  float t = 0.22 + (1.0 - smoothstep(0.0, 1.4, d)) * 0.36 + shallow * 0.22;
  float r1 = noise(vec2((w.x - w.y) * 0.9 + uTime * 0.08, (w.x + w.y) * 2.4 - uTime * 0.12));
  float r2 = noise(vec2((w.x - w.y) * 2.3 - uTime * 0.1, (w.x + w.y) * 5.0 + uTime * 0.09));
  t += (r1 - 0.5) * 0.1;
  float sh = texture(uShadow, w.xy / uMapN).a;
  t -= sh * 0.2;
  vec3 col = mix(tone(M_WATER, t), tone(M_SHALLOW, t), shallow);
  // varnish gloss: a broad soft sheen band and small sharp glints
  vec3 n = normalize(vec3((r1 - 0.5) * 0.25, (r2 - 0.5) * 0.25, 1.0));
  vec3 h = normalize(SUN + VIEW);
  float spec = pow(max(dot(n, h), 0.0), 60.0);
  float band = smoothstep(0.55, 0.85, fbm(vec2((w.x - w.y) * 0.25 + uTime * 0.02, (w.x + w.y) * 0.6)));
  col += vec3(1.0) * (spec * 0.35 + band * 0.1) * (1.0 - sh);
  col = mix(col, vec3(1.0), smoothstep(0.82, 0.95, r2 * r1 * 1.7) * 0.5);
  // the resin climbs the bank a little (meniscus): a thin light line, then a rim of clay pebbles
  float bank = 0.06 + fbm(w.xy * 1.5) * 0.26;
  float men = 1.0 - smoothstep(bank, bank + 0.06, d);
  col = mix(col, tone(M_SHALLOW, 0.95), men * 0.7);
  float rimM = 1.0 - smoothstep(bank - 0.03, bank, d);
  vec4 st = cells(w.xy * 4.0);
  vec3 pebble = tone(M_ROCK, 0.42 + st.z * 0.8 + (st.w - 0.5) * 0.2 - sh * 0.2);
  vec3 rim = st.w > 0.3 ? pebble : tone(M_SAND, 0.5 - sh * 0.2);
  if (st.w > 0.3 && st.y < 0.06) rim = tone(M_ROCK, 0.15);
  col = mix(col, rim, rimM);
  finalColor = vec4(col, 1.0);
}
`;
