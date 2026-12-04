// GLSL for the Storybook style. Everything is painted per screen pixel at full resolution:
// soft light bands, world-space noise for grass swaths and brush strokes, stylised stone, water
// and procedural decals. Colours come from a small palette texture (one row of 4 tones per material).
import { M, SUN } from '../render/materials';
import { BLADE, LEAF_PILE } from './palette';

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
#define M_ROOFTILE ${M.RoofTile}
#define M_CANVAS ${M.Canvas}
#define M_PLANTERN ${M.PaperLantern}
#define M_BLADE ${BLADE}
#define M_LEAFPILE ${LEAF_PILE}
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
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(p, 1.0)).xy, 0.0, 1.0);
  vWorld = aWorld;
  vNormal = aNormal;
  vMat = m;
  vUV = aUV;
  vHz = aHz;
}
`;

const COMMON = `
${DEFS}
uniform sampler2D uPalette;
uniform highp float uTime;
uniform float uSeason;
uniform float uMapN;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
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

bool soft(int m) { return m == M_GRASS || m == M_FLOWERS || m == M_TALL || m == M_DIRT || m == M_SAND; }

void main(void) {
  vec3 w = vWorld;
  int mat = vMat;
  int face = int(vUV.x + 0.5);
  ivec2 tc = clamp(ivec2(floor(w.xy)), ivec2(0), ivec2(int(uMapN) - 1));
  vec4 tile = texelFetch(uTileTex, tc, 0) * 255.0;
  int lower = int(tile.g + 0.5), higher = int(tile.b + 0.5);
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
    float lit = face == 2 ? 0.6 : 0.3;
    if (mat == M_BANK) { col = tone(M_BANK, lit + 0.2 * smoothstep(0.0, 0.15, fromBot) - 0.15); }
    else if (mat == M_BRIDGESIDE) { col = tone(M_BRIDGESIDE, lit + (fract(along * 4.0) < 0.1 ? -0.2 : 0.0)); }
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
  float light = clamp(ndl / 0.82, 0.0, 1.0) * (1.0 - shadow * 0.75) - ao * 0.4;

  // organic borders between soft grounds (grass, dirt, sand): look up the material a little off
  if (soft(mat)) {
    vec2 jitter = (vec2(noise(w.xy * 2.3), noise(w.xy * 2.3 + 9.1)) - 0.5) * 0.55;
    ivec2 tj = clamp(ivec2(floor(w.xy + jitter)), ivec2(0), ivec2(int(uMapN) - 1));
    vec4 t2 = texelFetch(uTileTex, tj, 0) * 255.0;
    int m2 = int(t2.r + 0.5);
    if (floor(t2.a / 64.0) == level && soft(m2)) mat = m2;
  }

  float sw = fbm(w.xy * 0.22) - 0.5;                                        // big light swaths
  float stroke = noise(vec2((w.x - w.y) * 2.6, (w.x + w.y) * 11.0)) - 0.5;  // brush strokes along screen x
  float shore = texture(uShore, w.xy / uMapN).r * 3.2;

  if (mat == M_GRASS || mat == M_FLOWERS || mat == M_TALL) {
    int gm = mat == M_TALL ? M_TALL : M_GRASS;
    float mottle = fbm(w.xy * 0.9 + 4.0) - 0.5;                            // painted clumps
    float t = 0.12 + 0.62 * light + sw * 0.4 + mottle * 0.22 + stroke * 0.08 + level * 0.04;
    col = tone(gm, t);
    float blade = noise(vec2((w.x - w.y) * 15.0, (w.x + w.y) * 34.0));
    if (blade > 0.8) col = mix(col, tone(gm, t + 0.3), 0.55);
    if (edge < 0.07) col = mix(col, tone(gm, 0.95), 0.6);                  // sunlit lip of a cliff
    if (shore < 0.25) col = mix(col, tone(M_SAND, 0.6), (1.0 - shore / 0.25) * 0.35);
    // flowers (dense in flower fields) and autumn leaves
    float density = mat == M_FLOWERS ? 0.85 : 0.05;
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
  // organic shoreline: wet sand eats into the square water tiles
  float wetSand = 1.0 - smoothstep(bank - 0.03, bank, d);
  col = mix(col, tone(M_SAND, 0.42 - sh * 0.2), wetSand);
  finalColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------- objects (props, buildings, grass)

export const OBJECT_FRAG = `
in vec3 vWorld;
in vec3 vNormal;
flat in int vMat;
in vec2 vUV;
in float vHz;
out vec4 finalColor;
${COMMON}

bool glyph(int which, vec2 uv) {
  // 5×7 letters for the Center (P) and Mart (M) signs; bit 4 = leftmost column
  int P[7] = int[7](30, 17, 17, 30, 16, 16, 16);
  int Mm[7] = int[7](17, 27, 21, 21, 17, 17, 17);
  int gx = int(floor((uv.x - 0.2) / 0.6 * 5.0)), gy = int(floor((uv.y - 0.15) / 0.7 * 7.0));
  if (gx < 0 || gy < 0 || gx > 4 || gy > 6) return false;
  int row = which == 0 ? P[gy] : Mm[gy];
  return ((row >> (4 - gx)) & 1) == 1;
}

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
    float clump = noise(w.xy * 5.0 + w.z * 3.0) - 0.5;
    float fine = noise(w.xy * 13.0 - w.z * 7.0) - 0.5;
    t = clamp(ndl * 0.75 + 0.3, 0.0, 1.0) + clump * 0.45 + fine * 0.12;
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
  } else if (m == M_FIRE || m == M_CRYSTAL || m == M_LAMP || m == M_GLASSLIT || m == M_PLANTERN) {
    float flick = 0.85 + 0.15 * sin(uTime * 6.0 + w.x * 9.0);
    t = m == M_CRYSTAL ? 0.35 + clamp(ndl, 0.0, 1.0) * 0.55 + 0.15 * sin(uTime * 2.0 + w.z * 8.0) : 0.6 + 0.4 * flick;
    col = tone(m, t) * (m == M_CRYSTAL ? 1.15 : 1.05);
  } else {
    // building materials: soft patterns
    vec2 uv = vUV;
    float px = 0.0;
    if (m == M_STONEBLOCK || m == M_STONEBRICK || m == M_STONEDARK || m == M_COBBLE) {
      vec2 sz = m == M_STONEBRICK ? vec2(0.26, 0.12) : vec2(0.42, 0.2);
      float row = floor(uv.y / sz.y);
      vec2 g = vec2(uv.x / sz.x + mod(row, 2.0) * 0.5, uv.y / sz.y);
      vec2 q = fract(g);
      float gap = min(min(q.x, 1.0 - q.x) * sz.x, min(q.y, 1.0 - q.y) * sz.y);
      px = -(1.0 - smoothstep(0.004, 0.018, gap)) * 0.3 + (hash(floor(g)) - 0.5) * 0.12 + (q.y - 0.5) * 0.12;
    } else if (m == M_ROOFRED || m == M_ROOFBLUE || m == M_ROOFSLATE || m == M_ROOFGREEN || m == M_ROOFORANGE || m == M_THATCH) {
      float rh = 0.12;
      float q = fract(uv.y / rh);
      px = (q - 0.5) * 0.28 - (1.0 - smoothstep(0.0, 0.14, q)) * 0.25;
      if (m != M_THATCH) px -= (1.0 - smoothstep(0.0, 0.05, fract(uv.x / 0.22 + floor(uv.y / rh) * 0.5))) * 0.12;
      else px += (noise(vec2(uv.x * 30.0, uv.y * 4.0)) - 0.5) * 0.3;
    } else if (m == M_ROOFTILE) {
      // kawara: rounded channels down the slope, a soft shadow under each course
      float fu = fract(uv.x / 0.12), fv = fract(uv.y / 0.16);
      px = (0.5 - abs(fu - 0.5)) * 0.5 - 0.12 - (1.0 - smoothstep(0.0, 0.18, fv)) * 0.22;
    } else if (m == M_CANVAS) {
      px = (noise(uv * 14.0) - 0.5) * 0.08 - (1.0 - smoothstep(0.0, 0.04, fract(uv.x / 0.45))) * 0.1;
    } else if (m == M_PLANK || m == M_DOORWOOD || m == M_CRATE || m == M_LOG) {
      float q = fract((m == M_LOG ? uv.y : uv.x) / 0.14);
      px = -(1.0 - smoothstep(0.0, 0.1, min(q, 1.0 - q))) * 0.25 + (hash(vec2(floor(uv.x / 0.14), 3.0)) - 0.5) * 0.12;
      if (m == M_LOG) px += (q - 0.5) * 0.3;
    } else if (m == M_GLASS || m == M_DOORGLASS) {
      px = fract((uv.x * 0.7 + uv.y) * 2.2) < 0.2 ? 0.35 : -0.05;
    } else if (m == M_PLASTERW || m == M_PLASTERC) {
      px = (noise(uv * 10.0) - 0.5) * 0.06 - (1.0 - smoothstep(0.0, 0.14, vHz)) * 0.12 * step(abs(n.z), 0.5);
    } else if (m == M_FIELD) {
      px = mod(floor((uv.x + uv.y) / 0.5), 2.0) * 0.08 - 0.04;
    } else if (m == M_UNOWN) {
      vec2 g = uv / 0.12; vec2 q = fract(g) - 0.5;
      px = (hash(floor(g)) < 0.45 && dot(q, q) < 0.07) ? 0.35 : 0.0;
    }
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
