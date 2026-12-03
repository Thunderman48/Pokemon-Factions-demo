// Storybook colour palettes. Each material has 4 tones: deep shadow, shadow, lit, highlight.
// Summer follows the owner's sunny ruins-and-pond reference; Autumn follows the autumn ruins
// reference (olive grass, golden and red trees, cool blue-grey stone, teal water).
// Palettes become a small texture the shaders read, so switching season needs no rebuild.
import { BASE_RAMPS } from '../packs/materials';
import { M } from '../render/materials';
import { hex, type RGB } from '../render/util';

export type Season = 'summer' | 'autumn';

/** GPU-only material ids (beyond the shared M enum). */
export const BLADE = 120;
export const LEAF_PILE = 121;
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
  [M.Bank]: ['#5a4e58', '#7e6a64', '#a08a76', '#c4ae92'],
  [M.Bridge]: ['#4e3a3a', '#7a5a48', '#a8825e', '#ccaa80'],
  [M.BridgeSide]: ['#3a2c30', '#5a4240', '#7a5a4c', '#9a7660'],
  [M.Water]: ['#3e7cb0', '#5f9fcc', '#97c9e0', '#dbf0f6'],
  [M.Shallow]: ['#5a98c4', '#7cb6d8', '#acd6e6', '#e2f4f6'],
  [M.Leaves]: ['#24504a', '#3c7852', '#76ae4c', '#b4d86c'],
  [M.LeavesPine]: ['#1e4444', '#2c624e', '#4c8856', '#7aae66'],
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

/** 4 × ROWS RGBA palette (one row per material id). */
export function paletteData(season: Season): Uint8Array {
  const set = season === 'autumn' ? { ...SUMMER, ...AUTUMN } : SUMMER;
  const out = new Uint8Array(4 * ROWS * 4);
  for (let m = 0; m < ROWS; m++) {
    const tones = toneOf(set, m);
    for (let t = 0; t < 4; t++) {
      const o = (m * 4 + t) * 4;
      out[o] = tones[t][0]; out[o + 1] = tones[t][1]; out[o + 2] = tones[t][2]; out[o + 3] = 255;
    }
  }
  return out;
}

/** Lit tone of a material, for the minimap. */
export function litColor(season: Season, m: number): RGB {
  const set = season === 'autumn' ? { ...SUMMER, ...AUTUMN } : SUMMER;
  return toneOf(set, m)[2];
}
