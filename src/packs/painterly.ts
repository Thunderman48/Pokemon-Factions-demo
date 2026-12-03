// Painterly Light: modelled on the owner's references 6 and 8 (soft iso pixel paintings) and the
// grass tutorial palette. No outlines; light and shadow are painted with ordered dithering between
// a few tones; long cool cast shadows; brush-stroke grass with big light and shadow swaths; warm
// layered stone; calm reflective water. Runtime: soft haze grade, gentle water and wind.
import { M } from '../render/materials';
import { bayer, clamp01, fbm, hash2, hex, noise2, pick, put, ramp, type RGB } from '../render/util';
import { brightness, makeProps, stamp } from './common';
import { decorSprite, flameSprite, minimapColor, stones, tallGrassSprite } from './gen3';
import { BASE_RAMPS, makeRamps, shadeObjectGeneric, type Ramps, type Style } from './materials';
import type { GradeParams, PixelPack, Surface } from './types';

/** Original Painterly colours (palette options recolour this set, see palettes.ts). */
export const PAINTERLY_C = {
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
  tallSprite: ramp('#24564e', '#336e52', '#4a8a54', '#6aa656', '#94c25c'),
  tallOutline: hex('#22484a'),
  decorStone: ramp('#56505e', '#8a7a74', '#bca88e'),
  decorMush: [hex('#d0604a'), hex('#f8f0dc'), hex('#e0ccaa')],
  decorWood: ramp('#40302e', '#62483a', '#8e6c50', '#b89272'),
  decorLeaves: [hex('#dc8a40'), hex('#f0b850'), hex('#c45a36')],
  decorOutline: hex('#3a3644'),
  mmTree: hex('#2e6a50'), mmRock: hex('#8a7670'), mmBush: hex('#b06070'), mmRuin: hex('#bca68e'),
};
export type PainterlyColours = typeof PAINTERLY_C;
/** Colour lists that are not dark → light ramps. */
export const PAINTERLY_LISTS = new Set(['flowers', 'decorMush', 'decorLeaves']);

const STYLE: Style = { amb: 0.1, diff: 0.78, shadowK: 0.7, aoK: 0.45, dither: 1.1, pattern: 0.7 };

export const PAINTERLY_RAMPS = makeRamps({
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

/** Pick from a ramp with ordered dithering (the painterly look). */
function dpick(r: RGB[], v: number, s: Surface, d = 1): RGB {
  return pick(r, v, s.sx, s.sy, d);
}

function lightOf(s: Surface): number {
  // 1.0 on flat sunlit ground; less on slopes facing away, in shadow and in corners
  const sun = clamp01(s.ndl / 0.82);
  return clamp01(sun * (1 - s.shadow * 0.78) - s.ao * 0.4);
}

/** Build the Painterly pack from a colour set (the original one or a palette's). */
export function makePainterly(C: PainterlyColours, RAMPS: Ramps, opt: { grade?: GradeParams; palette?: RGB[] } = {}): PixelPack {
function shadeGrass(s: Surface, out: Uint8ClampedArray, o: number) {
  const lv = Math.round(s.wz);
  const G = lv >= 2 ? C.grassTop : lv === 1 ? C.grassHigh : C.grass;
  const swath = fbm(s.wx * 0.2, s.wy * 0.2, 3, 21) - 0.5;
  const mottled = fbm(s.wx * 0.9, s.wy * 0.9, 2, 33) - 0.5;
  let b = 0.22 + 0.48 * lightOf(s) + swath * 0.38 + mottled * 0.12;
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
  id: 'painterly',
  name: 'Painterly Light',
  kind: 'pixel',
  outline: null,
  innerOutline: 0.12,
  terrainOutline: null,
  shadow: { strength: 0.65, soft: 0.22, length: 1.25 },
  waterAnim: 0.55,
  wind: 0.55,
  grade: opt.grade ?? { saturation: 0.96, contrast: 0.97, brightness: 1.02, warmth: 0.18, vignette: 0.14, haze: 0.55 },
  palette: opt.palette,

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
      const lit = s.face === 2 ? 0.62 : 0.26;
      const strata = noise2(s.u * 1.5, s.v * 9, 41) - 0.5;
      const top = s.faceH - s.edge;
      let b = lit + strata * 0.3 - (1 - clamp01(s.edge / 0.4)) * 0.22;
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
        put(out, o, dpick(C.tall, 0.3 + 0.5 * lightOf(s), s));
        return false;
      case M.Dirt: case M.Sand: {
        const r = s.mat === M.Dirt ? C.dirt : C.sand;
        let b = 0.25 + 0.5 * lightOf(s) + (fbm(s.wx * 0.7, s.wy * 0.7, 2, 9) - 0.5) * 0.25;
        if (s.shore < 0.2) b -= (0.2 - s.shore) * 1.2; // damp sand
        if (s.border * s.T < 2.5 && (s.borderMat === M.Grass || s.borderMat === M.Flowers)) b -= 0.1;
        put(out, o, dpick(r, b, s));
        return false;
      }
      case M.Paved: case M.Stairs: {
        let b = 0.28 + 0.48 * lightOf(s);
        if (s.mat === M.Stairs) {
          const f = frac(s.wz * 4 + 0.02);
          b += f < 0.22 ? -0.32 : f > 0.8 ? 0.12 : 0;
        } else {
          const st = stones(s.u, s.v, 0.42, 0.42, 13);
          if ((st.f2 - st.f1) * s.T < 1.2) b -= 0.2;
          b += (st.rnd - 0.5) * 0.14 - st.dv * 0.1;
        }
        put(out, o, dpick(C.paved, b, s));
        return false;
      }
      case M.Bridge: {
        const gap = frac(s.wx * 4) * 0.25 * s.T < 1;
        put(out, o, dpick(C.bridge, (gap ? 0.1 : 0.35) + 0.45 * lightOf(s), s));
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
    let b = 0.78 - depth * 0.5 - s.shadow * 0.25;
    const refl = noise2(s.wx * 0.8 + s.wy * 1.6, s.wy * 6, 81);
    if (refl > 0.66) b += 0.18;
    put(out, o, dpick(C.water, b, s));
  },

  shadeObject(s, out, o) {
    if (s.mat === M.Leaves || s.mat === M.LeavesAutumn || s.mat === M.LeavesPine) {
      const r = RAMPS.get(s.mat)!;
      let b = brightness(s, 0.08, 0.85, 0.75, 0.45);
      b += (noise2(s.wx * 4 + s.wz * 3, s.wy * 4 - s.wz * 2, 7) - 0.5) * 0.3;
      if (s.mat === M.LeavesPine) b += frac(s.wz * 3.4) < 0.2 ? -0.15 : 0;
      put(out, o, pick(r, b, s.sx, s.sy, 1.0));
      return;
    }
    shadeObjectGeneric(s, out, o, RAMPS, STYLE);
  },

  props: makeProps({ lobes: 6, canopy: 1.08, trunk: 1.1, pineTiers: 4 }),

  tallGrass(T, variant, front) {
    return tallGrassSprite(T, variant, front, C.tallSprite, C.tallOutline, 4);
  },

  decor(kind, T, v) {
    return decorSprite(kind, T, v, {
      stone: C.decorStone,
      mush: C.decorMush,
      wood: C.decorWood,
      leaves: C.decorLeaves,
      outline: C.decorOutline,
    });
  },

  flame(T, f) {
    return flameSprite(T, f);
  },

  minimap(map, i, j) {
    return minimapColor(map, i, j, {
      grass: C.grass[4], tall: C.tall[1], dirt: C.dirt[3], sand: C.sand[3], paved: C.paved[3],
      water: C.water[3], shallow: C.water[5], bridge: C.bridge[3], tree: C.mmTree, rock: C.mmRock,
      bush: C.mmBush, ruin: C.mmRuin, high: C.grassHigh[4], higher: C.grassTop[4],
    });
  },
};
return pack;
}

export default makePainterly(PAINTERLY_C, PAINTERLY_RAMPS);
