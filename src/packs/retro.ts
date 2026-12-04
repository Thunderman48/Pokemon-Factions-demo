// Retro: rendered like the original StarCraft (1998), keeping this style's own colours. StarCraft's
// sprites are 3D renders reduced to a small palette, so: per-pixel 3D light with crisp shadows and
// specular highlights, grainy (random, not ordered) dithering between tones, and dense, gritty
// texture detail on the ground (grass blades, pebbles, chiselled slabs, cracked rock strata).
// No outlines. Runtime: a clear, bright grade with gentle water and wind.
import { M } from '../render/materials';
import { bayer, clamp01, fbm, grainPick, hash2, hex, noise2, put, ramp, type RGB } from '../render/util';
import { brightness, makeProps, stamp } from './common';
import { decorSprite, flameSprite, minimapColor, stones, tallGrassSprite } from './classic';
import { BASE_RAMPS, makeRamps, shadeObjectGeneric, specular, type Style } from './materials';
import type { PixelPack, Surface } from './types';

const C = {
  grass: ramp('#21484c', '#2a6058', '#3a7e5c', '#559c58', '#76b854', '#9cd05e', '#c4e676'),
  grassHigh: ramp('#264c4c', '#326656', '#46865a', '#62a456', '#86c058', '#acd866', '#d2ec84'),
  grassTop: ramp('#2e5050', '#3c6c58', '#52905a', '#72aa58', '#94c45c', '#bcdc70', '#e0f094'),
  tall: ramp('#1e4648', '#285e54', '#367a58'),
  dirt: ramp('#4a3a3c', '#6c5448', '#907058', '#b48e6c', '#d0ac84', '#e8cca2'),
  sand: ramp('#6a5c58', '#8e7a68', '#b09a7c', '#ceb994', '#e6d4ae', '#f6ead0'),
  paved: ramp('#3e3c4a', '#5c5862', '#827a7c', '#a69a90', '#c6b8a6', '#e0d4c0'),
  cliff: ramp('#2c2e40', '#463f52', '#665a64', '#8a7670', '#ac967e', '#cab490'),
  bank: ramp('#3a3440', '#5a4a4a', '#7c6656'),
  water: ramp('#1e4466', '#265a7a', '#33718c', '#4a8a9e', '#68a6b0', '#92c4c2', '#c8e4d8'),
  bridge: ramp('#3a2a2a', '#5a4034', '#7c5a42', '#a07a56', '#c09a6c'),
  bridgeSide: ramp('#2a2028', '#3e2e30', '#563e3a'),
  foam: hex('#eef6ee'),
  flowers: [hex('#f8f0d0'), hex('#f8d070'), hex('#f0b0a0')],
};

const STYLE: Style = { amb: 0.16, diff: 0.84, shadowK: 0.72, aoK: 0.4, dither: 0, pattern: 0.75, grain: 0.6, spec: 0.75 };

/** Grain amount for terrain picks (StarCraft-like rendered texture). */
const GRAIN = 0.55;

const RAMPS = makeRamps({
  [M.Leaves]: ['#1c3a44', '#22504c', '#2e6a50', '#448650', '#62a250', '#88be56', '#b4d86a'],
  [M.LeavesPine]: ['#17323c', '#1e4646', '#285c4c', '#367450', '#4a8c54', '#66a65c'],
  [M.LeavesAutumn]: ['#4a2a3a', '#7a3a30', '#ac5630', '#d27c38', '#eaa448', '#f6cc68', '#fbe69a'],
  [M.Bark]: ['#2a2230', '#40302e', '#5a4236', '#765844'],
  [M.BerryBare]: ['#2a2230', '#40302e', '#5a4236', '#765844'],
  [M.Rock]: ['#2c2e40', '#463f52', '#665a64', '#8a7670', '#ac967e', '#cab490'],
  [M.Ruin]: ['#36344a', '#55505e', '#786c70', '#9c8a7e', '#bca68e', '#d8c4a4'],
  [M.RuinMoss]: ['#22483e', '#2e6048', '#447c4c', '#609a50', '#84b658'],
  [M.StoneBlock]: ['#36344a', '#55505e', '#786c70', '#9c8a7e', '#bca68e', '#d8c4a4'],
  [M.StoneBrick]: ['#34344a', '#52505e', '#746c72', '#968a82', '#b6a892', '#d2c4a8'],
  [M.PlasterWhite]: ['#5c5c6e', '#84828c', '#aaa6a8', '#cec8c0', '#ece4d6', '#fbf6ea'],
  [M.PlasterCream]: ['#5e5458', '#86766e', '#ac9a84', '#ceba9c', '#e8d6b4', '#f8ecd0'],
  [M.RoofRed]: ['#3e1c2c', '#682834', '#94383a', '#bc5444', '#da7656', '#ee9c76'],
  [M.RoofBlue]: ['#1c2244', '#283466', '#344c88', '#4a6aa6', '#6a8cbe', '#94b0d4'],
  [M.RoofSlate]: ['#1e2236', '#2c3248', '#3e465c', '#565e72', '#727a8a', '#9298a4'],
  [M.Thatch]: ['#463a30', '#6a5638', '#907640', '#b49650', '#d0b468', '#e6d08c'],
}, BASE_RAMPS);

const frac = (v: number) => v - Math.floor(v);

/** Pick from a ramp with grainy dithering (the rendered-and-reduced look). */
function dpick(r: RGB[], v: number, s: Surface, d = GRAIN): RGB {
  return grainPick(r, v, s.sx, s.sy, d);
}

function lightOf(s: Surface): number {
  // 1.0 on flat sunlit ground; less on slopes facing away, in crisp shadow and in corners
  const sun = clamp01(s.ndl / 0.82);
  return clamp01(sun * (1 - s.shadow * 0.7) - s.ao * 0.3);
}

/** Dense world-anchored texture detail (-0.5..0.5): fine clumps plus per-texel grit. */
function grit(s: Surface, scale: number, seed: number): number {
  const fine = noise2(s.wx * scale, s.wy * scale, seed) - 0.5;
  const px = hash2(Math.floor(s.wx * s.T * 1.4), Math.floor(s.wy * s.T * 1.4), seed + 1) - 0.5;
  return fine * 0.75 + px * 0.25;
}

function shadeGrass(s: Surface, out: Uint8ClampedArray, o: number) {
  const lv = Math.round(s.wz);
  const G = lv >= 2 ? C.grassTop : lv === 1 ? C.grassHigh : C.grass;
  const swath = fbm(s.wx * 0.2, s.wy * 0.2, 3, 21) - 0.5;
  const mottled = fbm(s.wx * 0.9, s.wy * 0.9, 2, 33) - 0.5;
  let b = 0.3 + 0.52 * lightOf(s) + swath * 0.22 + mottled * 0.1 + grit(s, 6, 37) * 0.34;
  // rendered grass blades: dark specks between them, bright tips catching the sun
  const bl = hash2(Math.floor(s.wx * s.T * 1.4), Math.floor(s.wy * s.T * 0.7), 91);
  if (bl > 0.94) b -= 0.26;
  else if (bl < 0.05 && s.shadow < 0.5) b += 0.2;
  // horizontal brush strokes, lighter on the light side, darker on the shadow side
  const st = stamp(s, 0.28, 0.85, 71, 3, (dx, dy, r) => (dy === 0 && dx >= -1 - Math.floor(r * 2) && dx <= 1 ? 1 : -1));
  if (st === 1) b += b > 0.5 ? 0.1 : -0.08;
  if (s.edge * s.T < 1.5) b += 0.18; // sunlit lip of a cliff
  if (s.border * s.T < 2 && (s.borderMat === M.Dirt || s.borderMat === M.Sand || s.borderMat === M.Paved)) b -= 0.08;
  if (s.mat === M.Flowers) {
    const f = stamp(s, 0.24, 0.7, 63, 1, (dx, dy, r) => (dx === 0 && dy === 0 ? Math.floor(r * 3) : dx === 1 && dy === 0 && r > 0.6 ? Math.floor(r * 3) : -1));
    if (f >= 0) { put(out, o, C.flowers[f]); return; }
  } else if (hash2(Math.floor(s.wx * 3), Math.floor(s.wy * 3), 5) < 0.02) {
    const f = stamp(s, 0.33, 0.5, 65, 1, (dx, dy) => (dx === 0 && dy === 0 ? 1 : -1));
    if (f >= 0) { put(out, o, C.flowers[1]); return; }
  }
  put(out, o, dpick(G, b, s));
}

const pack: PixelPack = {
  id: 'retro',
  name: 'Retro',
  kind: 'pixel',
  outline: null,
  innerOutline: 0.06,
  terrainOutline: null,
  shadow: { strength: 0.7, soft: 0.06, length: 1.25 },
  waterAnim: 0.55,
  wind: 0.55,
  grade: { saturation: 1.02, contrast: 1.08, brightness: 1.04, warmth: 0.06, vignette: 0.04, haze: 0.08 },

  shadeTerrain(s, out, o) {
    if (s.face !== 0) {
      if (s.mat === M.Bank) {
        put(out, o, dpick(C.bank, 0.2 + 0.6 * clamp01(s.edge / Math.max(0.01, s.faceH)), s));
        return false;
      }
      if (s.mat === M.BridgeSide) {
        put(out, o, dpick(C.bridgeSide, s.face === 2 ? 0.6 : 0.25, s));
        return false;
      }
      // layered warm stone: lit faces warm, shadow faces cool; strata and soft occlusion at the base
      const lit = s.face === 2 ? 0.66 : 0.3;
      const strata = noise2(s.u * 1.5, s.v * 9, 41) - 0.5;
      const top = s.faceH - s.edge;
      let b = lit + strata * 0.36 - (1 - clamp01(s.edge / 0.4)) * 0.22 + grit(s, 9, 47) * 0.22;
      // rendered rock: bright ledges and dark vertical crevices
      const crack = noise2(s.u * 4.5, s.v * 0.9, 49);
      if (Math.abs(crack - 0.5) < 0.035) b -= 0.38;
      else if (Math.abs(crack - 0.5) < 0.07) b += 0.12;
      if (frac(s.v * 3 + strata * 0.6) < 0.08) b += 0.18;
      if (top * s.T < 2) b += 0.25;
      // grass hanging over the edge
      if (top < 0.05 + noise2(s.u * 8, 2) * 0.07) { put(out, o, dpick(C.grassHigh, 0.35 + lit * 0.4, s)); return false; }
      put(out, o, dpick(C.cliff, b, s));
      return false;
    }
    switch (s.mat) {
      case M.Grass: case M.Flowers:
        shadeGrass(s, out, o);
        return false;
      case M.TallGrass:
        put(out, o, dpick(C.tall, 0.38 + 0.5 * lightOf(s) + grit(s, 7, 43) * 0.4, s));
        return false;
      case M.Dirt: case M.Sand: {
        const r = s.mat === M.Dirt ? C.dirt : C.sand;
        let b = 0.32 + 0.5 * lightOf(s) + (fbm(s.wx * 0.7, s.wy * 0.7, 2, 9) - 0.5) * 0.2 + grit(s, 8, 51) * 0.3;
        // pebbles: a lit top and a dark underside
        const pb = noise2(s.wx * 9, s.wy * 9, 57);
        if (pb > 0.74) b += noise2(s.wx * 9, s.wy * 9 - 0.12, 57) > 0.74 ? 0.22 : -0.22;
        if (s.shore < 0.2) b -= (0.2 - s.shore) * 1.2; // damp sand
        if (s.border * s.T < 2.5 && (s.borderMat === M.Grass || s.borderMat === M.Flowers)) b -= 0.1;
        put(out, o, dpick(r, b, s));
        return false;
      }
      case M.Paved: case M.Stairs: {
        let b = 0.34 + 0.5 * lightOf(s) + grit(s, 10, 61) * 0.22;
        if (s.mat === M.Stairs) {
          const f = frac(s.wz * 4 + 0.02);
          b += f < 0.22 ? -0.32 : f > 0.8 ? 0.12 : 0;
        } else {
          const st = stones(s.u, s.v, 0.42, 0.42, 13);
          const gap = (st.f2 - st.f1) * s.T;
          if (gap < 1.2) b -= 0.32;
          else if (gap < 2.4) b += st.dv < 0 ? 0.16 : -0.1; // chiselled bevel: lit far edge, dark near edge
          b += (st.rnd - 0.5) * 0.16 - st.dv * 0.1;
        }
        put(out, o, dpick(C.paved, b, s));
        return false;
      }
      case M.Bridge: {
        const gap = frac(s.wx * 4) * 0.25 * s.T < 1;
        put(out, o, dpick(C.bridge, (gap ? 0.1 : 0.4) + 0.48 * lightOf(s) + grit(s, 12, 67) * 0.2, s));
        return false;
      }
      case M.Water: case M.Shallow: {
        const px = s.shore * s.T;
        if (px < 1.2 + bayer(s.sx, s.sy) * 1.5) { put(out, o, C.foam); return false; }
        return true;
      }
      default:
        put(out, o, dpick(C.grass, 0.5, s));
        return false;
    }
  },

  shadeWater(s, out, o) {
    // deeper water darker; shallows show the bottom; slow reflections of the sky
    const depth = s.mat === M.Water ? clamp01(s.shore / 1.4) : clamp01(s.shore / 3) * 0.4;
    let b = 0.84 - depth * 0.48 - s.shadow * 0.25;
    const refl = noise2(s.wx * 0.8 + s.wy * 1.6, s.wy * 6, 81);
    if (refl > 0.66) b += 0.18;
    put(out, o, dpick(C.water, b, s));
  },

  shadeObject(s, out, o) {
    if (s.mat === M.Leaves || s.mat === M.LeavesAutumn || s.mat === M.LeavesPine) {
      const r = RAMPS.get(s.mat)!;
      let b = brightness(s, 0.14, 0.88, 0.75, 0.4) + specular(s, 0.5);
      b += (noise2(s.wx * 4 + s.wz * 3, s.wy * 4 - s.wz * 2, 7) - 0.5) * 0.3 + (noise2(s.wx * 14, s.wy * 14 + s.wz * 9, 8) - 0.5) * 0.22;
      if (s.mat === M.LeavesPine) b += frac(s.wz * 3.4) < 0.2 ? -0.15 : 0;
      put(out, o, grainPick(r, b, s.sx, s.sy, 0.6));
      return;
    }
    shadeObjectGeneric(s, out, o, RAMPS, STYLE);
  },

  props: makeProps({ lobes: 6, canopy: 1.08, trunk: 1.1, pineTiers: 4 }),

  tallGrass(T, variant, front) {
    return tallGrassSprite(T, variant, front, ramp('#24564e', '#336e52', '#4a8a54', '#6aa656', '#94c25c'), hex('#22484a'), 4);
  },

  decor(kind, T, v) {
    return decorSprite(kind, T, v, {
      stone: ramp('#56505e', '#8a7a74', '#bca88e'),
      mush: [hex('#d0604a'), hex('#f8f0dc'), hex('#e0ccaa')],
      wood: ramp('#40302e', '#62483a', '#8e6c50', '#b89272'),
      leaves: [hex('#dc8a40'), hex('#f0b850'), hex('#c45a36')],
      outline: hex('#3a3644'),
    });
  },

  flame(T, f) {
    return flameSprite(T, f);
  },

  minimap(map, i, j) {
    return minimapColor(map, i, j, {
      grass: C.grass[4], tall: C.tall[1], dirt: C.dirt[3], sand: C.sand[3], paved: C.paved[3],
      water: C.water[3], shallow: C.water[5], bridge: C.bridge[3], tree: hex('#2e6a50'), rock: hex('#8a7670'),
      bush: hex('#b06070'), ruin: hex('#bca68e'), high: C.grassHigh[4], higher: C.grassTop[4],
    });
  },
};

export default pack;
