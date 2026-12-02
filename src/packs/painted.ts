// Hand-painted (non-pixel): modelled on the owner's references 9 (hand-painted iso buildings with
// dark outlines) and 11 (low-poly iso tiles). Terrain is drawn as smooth vector facets with slight
// per-tile colour variation; shadows are soft and blurred; props and buildings are rendered at
// double resolution with smooth gradients and thick cartoon outlines, then scaled down smoothly.
// Only the PMD Pokémon sprites stay pixel art.
import { M } from '../render/materials';
import { hex, noise2, put, ramp, type RGB } from '../render/util';
import { brightness, makeProps } from './common';
import { decorSprite, flameSprite, minimapColor, tallGrassSprite } from './gen3';
import { BASE_RAMPS, lerpRamp, makeRamps, shadeObjectGeneric, type Style } from './materials';
import type { PixelPack } from './types';

const STYLE: Style = { amb: 0.2, diff: 0.7, shadowK: 0.55, aoK: 0.35, dither: 0, pattern: 0.6, smooth: true };

const RAMPS = makeRamps({
  [M.Leaves]: ['#2e5a2a', '#3f7a32', '#58993c', '#78b648', '#a4d264', '#d0ec90'],
  [M.LeavesPine]: ['#1e4a3a', '#2a6446', '#3a8050', '#549c5a', '#7cba6e'],
  [M.LeavesAutumn]: ['#7a3420', '#b04e24', '#dc7428', '#f4a03a', '#fccc62', '#fff0a8'],
  [M.Bark]: ['#4a2c1c', '#6e4428', '#946038', '#b8804e'],
  [M.Rock]: ['#5a5a66', '#7a7a86', '#9c9ca6', '#bebec6', '#e0e0e6'],
  [M.Ruin]: ['#6a6058', '#8a8072', '#aaa08e', '#c8c0aa', '#e6dec8'],
  [M.StoneBlock]: ['#5e5a58', '#7e7a74', '#a09a90', '#c2bcae', '#e2dccc'],
  [M.StoneBrick]: ['#5a5658', '#7a7672', '#9c968e', '#beb8ac', '#ded8ca'],
  [M.PlasterWhite]: ['#9a96a0', '#c0bcc0', '#e0dcda', '#f6f2ea', '#ffffff'],
  [M.PlasterCream]: ['#a08a6a', '#c4ac84', '#e2cc9e', '#f6e6bc', '#fff8dc'],
  [M.RoofRed]: ['#6a1a1a', '#9c2a24', '#cc4030', '#ec6448', '#fc9474'],
  [M.RoofBlue]: ['#1c2a6a', '#2a40a0', '#3c5ccc', '#5c82e6', '#90b0f6'],
  [M.RoofSlate]: ['#2a3040', '#3c4458', '#545e74', '#707a90', '#949eb0'],
  [M.Thatch]: ['#7a5a26', '#a47c34', '#cca246', '#e8c464', '#f8e098'],
}, BASE_RAMPS);

const V = {
  scale: 2,
  grass: [0x8cc456, 0x96cc5c, 0x9fd264],
  grassHigh: [0xa2d062, 0xaad66a, 0xb4dc72],
  grassTop: [0xb6d870, 0xbedc78, 0xc8e282],
  tall: 0x6aa646, dirt: 0xc89c64, sand: 0xeed49a, paved: 0xd0c8b6, pavedLine: 0xa89c88,
  stairs: 0xdad2c2, stairLine: 0x9a907e, bridge: 0xba8650, bridgeLine: 0x7a5230,
  water: 0x36b4cc, shallow: 0x6cd0de, foam: 0xeafcff,
  cliffLit: 0xae8a5e, cliffDark: 0x7e5e40, cliffBand: 0x664a32, bank: 0xb08a5a,
  flowers: [0xfff6e0, 0xf6c84a, 0xf07a7a, 0xc8a8f0],
  shadow: 0x123a2a, shadowAlpha: 0.3,
};

const OUTLINE = hex('#3a2a28');

const pack: PixelPack = {
  id: 'painted',
  name: 'Hand-painted',
  kind: 'pixel',
  outline: OUTLINE,
  outlineWidth: 2,
  innerOutline: 0.35,
  terrainOutline: null,
  shadow: { strength: 0.6, soft: 0.2, length: 0.9 },
  waterAnim: 0.8,
  wind: 0.6,
  grade: { saturation: 1.08, contrast: 1.04, brightness: 1.0, warmth: 0.12, vignette: 0.16, haze: 0.1 },
  vector: V,

  // terrain is vector-drawn for this pack (see views/vectorTerrain.ts); these are not used
  shadeTerrain() { return false; },
  shadeWater() {},

  shadeObject(s, out, o) {
    if (s.mat === M.Leaves || s.mat === M.LeavesAutumn || s.mat === M.LeavesPine) {
      const r = RAMPS.get(s.mat)!;
      let b = brightness(s, 0.12, 0.85, 0.6, 0.35);
      b += (noise2(s.wx * 5 + s.wz * 3, s.wy * 5 - s.wz * 2, 7) - 0.5) * 0.32;
      // painted rim light on the sun side
      if (s.ndl > 0.75) b += 0.08;
      put(out, o, lerpRamp(r, b));
      return;
    }
    if (s.mat === M.BerryBare) {
      put(out, o, lerpRamp(RAMPS.get(M.Bark)!, brightness(s, 0.2, 0.7, 0.5, 0.3)));
      return;
    }
    shadeObjectGeneric(s, out, o, RAMPS, STYLE);
  },

  props: makeProps({ lobes: 6, canopy: 1.1, trunk: 1.0, pineTiers: 4 }),

  tallGrass(T, variant, front) {
    return tallGrassSprite(T, variant, front, ramp('#3e7e34', '#529840', '#6cb24c', '#90cc5e', '#b8e27a'), OUTLINE, 5);
  },

  decor(kind, T, v) {
    return decorSprite(kind, T, v, {
      stone: ramp('#6e6e7a', '#a0a0aa', '#d2d2da'),
      mush: [hex('#e0483c'), hex('#fff6e4'), hex('#f0dcc0')],
      wood: ramp('#5a3a24', '#8a5c38', '#b88a5a', '#dcb282'),
      leaves: [hex('#f08a30'), hex('#f8c040'), hex('#d85030')],
      outline: OUTLINE,
    });
  },

  flame(T, f) {
    return flameSprite(T, f);
  },

  minimap(map, i, j) {
    const c = (n: number): RGB => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return minimapColor(map, i, j, {
      grass: c(V.grass[1]), tall: c(V.tall), dirt: c(V.dirt), sand: c(V.sand), paved: c(V.paved),
      water: c(V.water), shallow: c(V.shallow), bridge: c(V.bridge), tree: hex('#3f7a32'), rock: hex('#9c9ca6'),
      bush: hex('#c05080'), ruin: hex('#c8c0aa'), high: c(V.grassHigh[1]), higher: c(V.grassTop[1]),
    });
  },
};

export default pack;
