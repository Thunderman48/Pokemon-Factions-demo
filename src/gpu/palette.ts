// GPU style colour palettes (Painted and Toon). Each material has 4 tones: deep shadow, shadow, lit,
// highlight. Toon uses only shadow / lit / highlight as flat colours.
// Summer follows the owner's sunny ruins-and-pond reference; Autumn follows the autumn ruins
// reference (olive grass, golden and red trees, cool blue-grey stone, teal water).
// Palettes become a small texture the shaders read, so switching season needs no rebuild.
import { BASE_RAMPS } from '../packs/materials';
import { M } from '../render/materials';
import { hex, type RGB } from '../render/util';

export type Season = 'summer' | 'autumn';
export type GpuStyle = 'painted' | 'toon';

/** GPU-only material ids (beyond the shared M enum). */
export const BLADE = 120;
export const LEAF_PILE = 121;
/** Toon ink outlines. */
export const INK = 122;
export const ROWS = 128;

type Tones = [string, string, string, string];

const SUMMER: Partial<Record<number, Tones>> = {
  [M.Grass]: ['#2c5448', '#4a7c48', '#86ac4c', '#c2d270'],
  [M.Flowers]: ['#2a5c56', '#3f8a60', '#7cb84e', '#b6da72'],
  [M.TallGrass]: ['#244a40', '#386a44', '#62904a', '#98b85c'],
  [BLADE]: ['#24524c', '#3a7652', '#6aa64c', '#a8d468'],
  [M.Dirt]: ['#6a5a5e', '#9a8270', '#c8ac88', '#e8d4ac'],
  [M.Sand]: ['#8a7a72', '#bba68a', '#e0cca2', '#f6e8c8'],
  [M.Paved]: ['#6e6270', '#9a8a8a', '#c8b6a4', '#e8dac6'],
  [M.Stairs]: ['#6a5e6c', '#968888', '#c8b8a6', '#ece0cc'],
  [M.Cliff]: ['#5c5466', '#86787e', '#b29f94', '#d8c8b2'],
  [M.RockCliff]: ['#4a3e48', '#7a6660', '#a8927c', '#d0bea0'],
  [M.Bank]: ['#5a4e58', '#7e6a64', '#a08a76', '#c4ae92'],
  [M.Bridge]: ['#4e3a3a', '#7a5a48', '#a8825e', '#ccaa80'],
  [M.BridgeSide]: ['#3a2c30', '#5a4240', '#7a5a4c', '#9a7660'],
  [M.Water]: ['#4a8ec6', '#72b2de', '#a4d6f0', '#e6f7fc'],
  [M.Shallow]: ['#6aaedc', '#90c8e8', '#bce2f2', '#eefafd'],
  [M.Leaves]: ['#1e4648', '#357058', '#6aa852', '#a6cc62'],
  [M.LeavesPine]: ['#1a3c44', '#285c50', '#468656', '#76aa62'],
  [M.LeavesAutumn]: ['#7a3a2a', '#bc5a2a', '#e8963a', '#f8cc66'],
  [M.Bark]: ['#3e2e2e', '#5e4438', '#86624a', '#aa8664'],
  [M.BerryBare]: ['#3e2e2e', '#5e4438', '#86624a', '#aa8664'],
  [M.Rock]: ['#5c5868', '#86808a', '#b0aaa6', '#d6d0c4'],
  [M.Ruin]: ['#6e6270', '#9a8a8a', '#c8b6a4', '#e8dac6'],
  [M.RuinMoss]: ['#2e5a44', '#4a7e4a', '#7aac52', '#aacc6c'],
  [M.StoneBlock]: ['#6a6070', '#968a8c', '#c4b6a8', '#e6dac8'],
  [M.StoneBrick]: ['#666070', '#928a8c', '#c0b4a8', '#e2d8c8'],
  [M.Sod]: ['#2a5c56', '#3f8a60', '#7cb84e', '#b4d870'],
  [M.Field]: ['#2e6650', '#428a58', '#76b452', '#a8d270'],
  [LEAF_PILE]: ['#a0441e', '#d87a2a', '#eeb040', '#fadc7a'],
};

const AUTUMN: Partial<Record<number, Tones>> = {
  [M.Grass]: ['#2a4642', '#466a48', '#869a4a', '#c2ba64'],
  [M.Flowers]: ['#2a4642', '#466a48', '#869a4a', '#c2ba64'],
  [M.TallGrass]: ['#263e3a', '#3c5a42', '#647e40', '#94a252'],
  [BLADE]: ['#283e38', '#405e40', '#76883e', '#b8b056'],
  [M.Dirt]: ['#54464a', '#7c6456', '#a68868', '#cab08a'],
  [M.Paved]: ['#44465c', '#6c7086', '#9c9ea8', '#cac8c2'],
  [M.Stairs]: ['#40425a', '#6a6e84', '#9c9ea8', '#d0cec6'],
  [M.Cliff]: ['#363852', '#565a72', '#868a9c', '#bab9be'],
  [M.RockCliff]: ['#34364e', '#5a5a6e', '#8a8a96', '#bab8bc'],
  [M.Bank]: ['#3e3c4a', '#5c5658', '#7c7266', '#a09280'],
  [M.Water]: ['#2c6464', '#438c84', '#76b49e', '#c0e2cc'],
  [M.Shallow]: ['#3e7c78', '#5c9e8e', '#8cc2a8', '#cce8d4'],
  [M.Leaves]: ['#6a2c22', '#b0502a', '#e0a034', '#f8d866'],
  [M.LeavesAutumn]: ['#5a1e22', '#9a3022', '#d0582a', '#f08a3a'],
  [M.Rock]: ['#4c4e64', '#767a8e', '#a8aab4', '#d8d8dc'],
  [M.Ruin]: ['#44465c', '#6c7086', '#9c9ea8', '#cac8c2'],
  [M.RuinMoss]: ['#2c4a3e', '#466a44', '#78904a', '#a8b25c'],
  [M.StoneBlock]: ['#44465c', '#6c7086', '#9c9ea8', '#cac8c2'],
  [M.StoneBrick]: ['#42445a', '#6a6e84', '#9a9ca6', '#c8c6c0'],
  [M.Sod]: ['#2a4642', '#466a48', '#869a4a', '#c2ba64'],
  [M.Field]: ['#2c5444', '#40704a', '#6e9450', '#a2b866'],
  [LEAF_PILE]: ['#8a2e1e', '#c8522a', '#e8903a', '#f6cc5a'],
};

// ---------------------------------------------------------------- Toon (flat cartoon)
// Bright, flat, saturated lit colours and one cooler shadow tone per material.
const TOON_SUMMER: Partial<Record<number, Tones>> = {
  [M.Grass]: ['#2a6a52', '#3f9a5a', '#7cc850', '#b4e672'],
  [M.Flowers]: ['#2a6a52', '#3f9a5a', '#7cc850', '#b4e672'],
  [M.TallGrass]: ['#20584a', '#2f8050', '#58ae48', '#8ed060'],
  [BLADE]: ['#20584a', '#2f8050', '#58ae48', '#8ed060'],
  [M.Dirt]: ['#7a5a62', '#b0806c', '#e2b67c', '#f4d8a0'],
  [M.Sand]: ['#8a7480', '#c6a684', '#f2d89c', '#fff0c8'],
  [M.Paved]: ['#6a6280', '#9a92a8', '#dcd0c2', '#f2eade'],
  [M.Stairs]: ['#6a6280', '#9a92a8', '#dcd0c2', '#f2eade'],
  [M.Cliff]: ['#4e4670', '#7c6c90', '#cca888', '#e8cca6'],
  [M.RockCliff]: ['#4a3a5a', '#7a6474', '#c09a7c', '#e6c8a0'],
  [M.Bank]: ['#4e4462', '#76627a', '#b08c6c', '#d0ae8a'],
  [M.Bridge]: ['#4e3448', '#86584a', '#cc8c56', '#e8b078'],
  [M.BridgeSide]: ['#3a2a40', '#664452', '#9a6450', '#c08a66'],
  [M.Water]: ['#1e5aa8', '#2f7ccc', '#4aa8ec', '#c4ecff'],
  [M.Shallow]: ['#2f7ccc', '#4ea4e0', '#78d0f2', '#d4f4ff'],
  [M.Leaves]: ['#1c5a52', '#2a7c5a', '#5cbc52', '#9ade6a'],
  [M.LeavesPine]: ['#163e4a', '#1e5e52', '#3e9a5a', '#72c06a'],
  [M.LeavesAutumn]: ['#6a2a3a', '#b04a3a', '#f0943a', '#ffcc60'],
  [M.Bark]: ['#3a2834', '#5e3e3e', '#9a6a48', '#c08c60'],
  [M.BerryBare]: ['#3a2834', '#5e3e3e', '#9a6a48', '#c08c60'],
  [M.Rock]: ['#46446a', '#6e6c90', '#b8b4c4', '#e0dce6'],
  [M.Ruin]: ['#5a5070', '#988aa4', '#e2d2bc', '#f6ecdc'],
  [M.RuinMoss]: ['#1e5a50', '#3a7a50', '#78b84c', '#a6da66'],
  [M.Sod]: ['#2a6a52', '#3f9a5a', '#7cc850', '#b4e672'],
  [M.Field]: ['#2a6a52', '#3f9a5a', '#7cc850', '#b4e672'],
  [M.Shingle]: ['#3e2a2e', '#6e4634', '#ac7448', '#d8a46c'],
  [M.TempleStone]: ['#1a3446', '#2a5662', '#4e8a8a', '#90c0b8'],
  [M.RoofRed]: ['#6a1a2a', '#b02e36', '#ee5040', '#ff8a6a'],
  [M.PlasterWhite]: ['#8a88a8', '#bcbcd4', '#fbf8f0', '#ffffff'],
  [M.Canvas]: ['#8a7c84', '#bfb0a4', '#f4e8c8', '#fff8e4'],
  [INK]: ['#1c1830', '#1c1830', '#1c1830', '#1c1830'],
  [LEAF_PILE]: ['#8a2e2a', '#cc5a2a', '#f4a03a', '#ffd870'],
};
const TOON_AUTUMN: Partial<Record<number, Tones>> = {
  [M.Grass]: ['#3a5a40', '#6a7a46', '#b4b450', '#dcd46c'],
  [M.Flowers]: ['#3a5a40', '#6a7a46', '#b4b450', '#dcd46c'],
  [M.TallGrass]: ['#34503a', '#5a6a40', '#94984a', '#c0bc5c'],
  [BLADE]: ['#34503a', '#5a6a40', '#94984a', '#c0bc5c'],
  [M.Sod]: ['#3a5a40', '#6a7a46', '#b4b450', '#dcd46c'],
  [M.Leaves]: ['#6a2a3a', '#b84a32', '#f4a03a', '#ffd466'],
  [M.LeavesAutumn]: ['#5a1e34', '#a0302e', '#e0602e', '#ff9a4a'],
  [M.Water]: ['#1e5a7a', '#2f7c94', '#48a6b4', '#c4ecee'],
  [M.Shallow]: ['#2f7c94', '#4a9eaa', '#74c4c4', '#d4f2ee'],
};

/** Toon tones for materials without an explicit entry: the painted tones, a bit more saturated. */
function toonFrom(t: RGB[]): RGB[] {
  const sat = (c: RGB, k: number): RGB => {
    const g = (c[0] + c[1] + c[2]) / 3;
    return [0, 1, 2].map((i) => Math.max(0, Math.min(255, Math.round(g + (c[i] - g) * k)))) as RGB;
  };
  return [sat(t[0], 1.2), sat(t[1], 1.25), sat(t[2], 1.25), sat(t[3], 1.15)];
}

function toneOf(set: Partial<Record<number, Tones>>, m: number): RGB[] {
  const t = set[m] ?? SUMMER[m];
  if (t) return t.map(hex);
  const r = BASE_RAMPS.get(m as M);
  if (r) {
    // spread a longer ramp onto 4 tones
    const at = (f: number) => r[Math.round(f * (r.length - 1))];
    return [at(0), at(0.33), at(0.72), at(1)];
  }
  return [hex('#808080'), hex('#a0a0a0'), hex('#c0c0c0'), hex('#e0e0e0')];
}

function tonesFor(season: Season, style: GpuStyle, m: number): RGB[] {
  const set = season === 'autumn' ? { ...SUMMER, ...AUTUMN } : SUMMER;
  if (style === 'toon') {
    const toon = season === 'autumn' ? { ...TOON_SUMMER, ...TOON_AUTUMN } : TOON_SUMMER;
    const t = toon[m];
    return t ? t.map(hex) : toonFrom(toneOf(set, m));
  }
  return toneOf(set, m);
}

/** 4 × ROWS RGBA palette (one row per material id). */
export function paletteData(season: Season, style: GpuStyle = 'painted'): Uint8Array {
  const out = new Uint8Array(4 * ROWS * 4);
  for (let m = 0; m < ROWS; m++) {
    const tones = tonesFor(season, style, m);
    for (let t = 0; t < 4; t++) {
      const o = (m * 4 + t) * 4;
      out[o] = tones[t][0]; out[o + 1] = tones[t][1]; out[o + 2] = tones[t][2]; out[o + 3] = 255;
    }
  }
  return out;
}

/** Lit tone of a material, for the minimap. */
export function litColor(season: Season, m: number, style: GpuStyle = 'painted'): RGB {
  return tonesFor(season, style, m)[2];
}
