// Colour palettes from Lospec (lospec.com), credited in CREDITS.md. The colour lists were taken
// from the MIT-licensed npm package `image-to-pixel`, which bundles these Lospec palettes.
// A palette option recolours an art pack so it only uses that palette's colours (see paletteMap.ts).
import type { GradeParams, PackId } from './types';

export type PaletteId = 'original' | 'resurrect64' | 'sweetcanyon64' | 'endesga32' | 'lospec500' | 'apollo' | 'journey';

export interface PaletteSource {
  name: string;
  author: string;
  url: string;
  colors: string[];
}

export const PALETTES: Record<Exclude<PaletteId, 'original'>, PaletteSource> = {
  apollo: {
    name: 'Apollo',
    author: 'AdamCYounis',
    url: 'https://lospec.com/palette-list/apollo',
    colors: [
      '172038', '253a5e', '3c5e8b', '4f8fba', '73bed3', 'a4dddb', '19332d', '25562e', '468232', '75a743', 'a8ca58', 'd0da91', '4d2b32', '7a4841', 'ad7757', 'c09473',
      'd7b594', 'e7d5b3', '341c27', '602c2c', '884b2b', 'be772b', 'de9e41', 'e8c170', '241527', '411d31', '752438', 'a53030', 'cf573c', 'da863e', '1e1d39', '402751',
      '7a367b', 'a23e8c', 'c65197', 'df84a5', '090a14', '10141f', '151d28', '202e37', '394a50', '577277', '819796', 'a8b5b2', 'c7cfcc', 'ebede9',
    ],
  },
  endesga32: {
    name: 'Endesga 32',
    author: 'ENDESGA',
    url: 'https://lospec.com/palette-list/endesga-32',
    colors: [
      'be4a2f', 'd77643', 'ead4aa', 'e4a672', 'b86f50', '733e39', '3e2731', 'a22633', 'e43b44', 'f77622', 'feae34', 'fee761', '63c74d', '3e8948', '265c42', '193c3e',
      '124e89', '0099db', '2ce8f5', 'ffffff', 'c0cbdc', '8b9bb4', '5a6988', '3a4466', '262b44', '181425', 'ff0044', '68386c', 'b55088', 'f6757a', 'e8b796', 'c28569',
    ],
  },
  journey: {
    name: 'Journey',
    author: 'PineappleOnPizza',
    url: 'https://lospec.com/palette-list/journey',
    colors: [
      '050914', '110524', '3b063a', '691749', '9c3247', 'd46453', 'f5a15d', 'ffcf8e', 'ff7a7d', 'ff417d', 'd61a88', '94007a', '42004e', '220029', '100726', '25082c',
      '3d1132', '73263d', 'bd4035', 'ed7b39', 'ffb84a', 'fff540', 'c6d831', '77b02a', '429058', '2c645e', '153c4a', '052137', '0e0421', '0c0b42', '032769', '144491',
      '488bd4', '78d7ff', 'b0fff1', 'faffff', 'c7d4e1', '928fb8', '5b537d', '392946', '24142c', '0e0f2c', '132243', '1a466b', '10908e', '28c074', '3dff6e', 'f8ffb8',
      'f0c297', 'cf968c', '8f5765', '52294b', '0f022e', '35003b', '64004c', '9b0e3e', 'd41e3c', 'ed4c40', 'ff9757', 'd4662f', '9c341a', '691b22', '450c28', '2d002e',
    ],
  },
  lospec500: {
    name: 'Lospec 500',
    author: 'Lospec community',
    url: 'https://lospec.com/palette-list/lospec500',
    colors: [
      '10121c', '2c1e31', '6b2643', 'ac2847', 'ec273f', '94493a', 'de5d3a', 'e98537', 'f3a833', '4d3533', '6e4c30', 'a26d3f', 'ce9248', 'dab163', 'e8d282', 'f7f3b7',
      '1e4044', '006554', '26854c', '5ab552', '9de64e', '008b8b', '62a477', 'a6cb96', 'd3eed3', '3e3b65', '3859b3', '3388de', '36c5f4', '6dead6', '5e5b8c', '8c78a5',
      'b0a7b8', 'deceed', '9a4d76', 'c878af', 'cc99ff', 'fa6e79', 'ffa2ac', 'ffd1d5', 'f6e8e0', 'ffffff',
    ],
  },
  resurrect64: {
    name: 'Resurrect 64',
    author: 'Kerrie Lake',
    url: 'https://lospec.com/palette-list/resurrect-64',
    colors: [
      '2e222f', '3e3546', '625565', '966c6c', 'ab947a', '694f62', '7f708a', '9babb2', 'c7dcd0', 'ffffff', '6e2727', 'b33831', 'ea4f36', 'f57d4a', 'ae2334', 'e83b3b',
      'fb6b1d', 'f79617', 'f9c22b', '7a3045', '9e4539', 'cd683d', 'e6904e', 'fbb954', '4c3e24', '676633', 'a2a947', 'd5e04b', 'fbff86', '165a4c', '239063', '1ebc73',
      '91db69', 'cddf6c', '313638', '374e4a', '547e64', '92a984', 'b2ba90', '0b5e65', '0b8a8f', '0eaf9b', '30e1b9', '8ff8e2', '323353', '484a77', '4d65b4', '4d9be6',
      '8fd3ff', '45293f', '6b3e75', '905ea9', 'a884f3', 'eaaded', '753c54', 'a24b6f', 'cf657f', 'ed8099', '831c5d', 'c32454', 'f04f78', 'f68181', 'fca790', 'fdcbb0',
    ],
  },
  sweetcanyon64: {
    name: 'Sweet Canyon Extended 64',
    author: 'Mr Slime',
    url: 'https://lospec.com/palette-list/sweet-canyon-extended-64',
    colors: [
      '0f0e11', '2d2c33', '40404a', '51545c', '6b7179', '7c8389', 'a8b2b6', 'd5d5d5', 'eeebe0', 'f1dbb1', 'eec99f', 'e1a17e', 'cc9562', 'ab7b49', '9a643a', '86482f',
      '783a29', '6a3328', '541d29', '42192c', '512240', '782349', '8b2e5d', 'a93e89', 'd062c8', 'ec94ea', 'f2bdfc', 'eaebff', 'a2fafa', '64e7e7', '54cfd8', '2fb6c3',
      '2c89af', '25739d', '2a5684', '214574', '1f2966', '101445', '3c0d3b', '66164c', '901f3d', 'bb3030', 'dc473c', 'ec6a45', 'fb9b41', 'f0c04c', 'f4d66e', 'fffb76',
      'ccf17a', '97d948', '6fba3b', '229443', '1d7e45', '116548', '0c4f3f', '0a3639', '251746', '48246d', '69189c', '9f20c0', 'e527d2', 'ff51cf', 'ff7ada', 'ff9edb',
    ],
  },
};

/** How a palette is applied to one pack: colour push before matching, and the runtime grade. */
export interface PaletteOption {
  id: PaletteId;
  /** Chroma multiplier applied to the pack's own colours before they are matched (cleaner, less grey). */
  chroma: number;
  /** Lifts the darkest tones before matching (less muddy shadows), 0..1. */
  lift: number;
  /** Runtime colour grade with this palette (replaces the pack's own). */
  grade?: GradeParams;
}

const LUSH_GRADE: GradeParams = { saturation: 1.04, contrast: 1.03, brightness: 1.03, warmth: 0.12, vignette: 0.12, haze: 0 };
const PAINTERLY_GRADE: GradeParams = { saturation: 1.05, contrast: 1.0, brightness: 1.02, warmth: 0.1, vignette: 0.08, haze: 0.14 };

/** Palette choices per pack (first = default). Packs not listed have no palette choice. */
export const PACK_PALETTES: Partial<Record<PackId, PaletteOption[]>> = {
  lush: [
    { id: 'original', chroma: 1, lift: 0 },
    { id: 'resurrect64', chroma: 1.3, lift: 0.08, grade: LUSH_GRADE },
    { id: 'sweetcanyon64', chroma: 1.3, lift: 0.08, grade: LUSH_GRADE },
    { id: 'endesga32', chroma: 1.3, lift: 0.08, grade: LUSH_GRADE },
    { id: 'lospec500', chroma: 1.3, lift: 0.08, grade: LUSH_GRADE },
  ],
  painterly: [
    { id: 'original', chroma: 1, lift: 0 },
    { id: 'apollo', chroma: 1.4, lift: 0.05, grade: PAINTERLY_GRADE },
    { id: 'lospec500', chroma: 1.4, lift: 0.05, grade: PAINTERLY_GRADE },
    { id: 'resurrect64', chroma: 1.4, lift: 0.05, grade: PAINTERLY_GRADE },
    { id: 'journey', chroma: 1.25, lift: 0.05, grade: PAINTERLY_GRADE },
  ],
};

export function palettesFor(pack: PackId): PaletteOption[] {
  return PACK_PALETTES[pack] ?? [];
}

export function paletteOption(pack: PackId, id: PaletteId): PaletteOption | null {
  return palettesFor(pack).find((p) => p.id === id) ?? null;
}

/**
 * Hand-picked ramps per palette (dark → light, palette colours only) for the surfaces that
 * dominate the view from afar. Every pack's key ramps are resampled from these.
 */
export interface PaletteKit {
  greens: string[];
  leaves: string[];
  pine: string[];
  water: string[];
  dirt: string[];
  sand: string[];
  stone: string[];
  moss: string[];
}

export const KITS: Record<Exclude<PaletteId, 'original'>, PaletteKit> = {
  resurrect64: {
    greens: ['165a4c', '239063', '1ebc73', '91db69', 'cddf6c', 'fbff86'],
    leaves: ['313638', '165a4c', '239063', '1ebc73', '91db69', 'cddf6c'],
    pine: ['2e222f', '374e4a', '165a4c', '547e64', '239063', '1ebc73'],
    water: ['0b5e65', '0b8a8f', '0eaf9b', '30e1b9', '8ff8e2', 'ffffff'],
    dirt: ['4c3e24', '9e4539', 'ab947a', 'e6904e', 'fdcbb0'],
    sand: ['966c6c', 'ab947a', 'fbb954', 'fdcbb0', 'ffffff'],
    stone: ['2e222f', '3e3546', '625565', '7f708a', '9babb2', 'c7dcd0'],
    moss: ['165a4c', '239063', '1ebc73', '91db69'],
  },
  sweetcanyon64: {
    greens: ['0c4f3f', '116548', '1d7e45', '229443', '6fba3b', '97d948', 'ccf17a'],
    leaves: ['0c4f3f', '116548', '1d7e45', '229443', '6fba3b', '97d948'],
    pine: ['0a3639', '0c4f3f', '116548', '1d7e45', '229443'],
    water: ['214574', '2a5684', '25739d', '2c89af', '2fb6c3', '54cfd8', 'a2fafa'],
    dirt: ['6a3328', '86482f', '9a643a', 'ab7b49', 'cc9562', 'eec99f'],
    sand: ['ab7b49', 'cc9562', 'e1a17e', 'eec99f', 'f1dbb1', 'eeebe0'],
    stone: ['2d2c33', '40404a', '51545c', '6b7179', '7c8389', 'a8b2b6', 'd5d5d5'],
    moss: ['116548', '1d7e45', '229443', '6fba3b'],
  },
  endesga32: {
    greens: ['193c3e', '265c42', '3e8948', '63c74d', '63c74d', '63c74d'],
    leaves: ['181425', '193c3e', '265c42', '3e8948', '63c74d'],
    pine: ['181425', '193c3e', '265c42', '3e8948'],
    water: ['262b44', '124e89', '0099db', '2ce8f5', 'ffffff'],
    dirt: ['3e2731', '733e39', 'b86f50', 'c28569', 'e4a672', 'ead4aa'],
    sand: ['c28569', 'e4a672', 'e8b796', 'ead4aa', 'ffffff'],
    stone: ['181425', '262b44', '3a4466', '5a6988', '8b9bb4', 'c0cbdc'],
    moss: ['193c3e', '265c42', '3e8948', '63c74d'],
  },
  lospec500: {
    greens: ['1e4044', '006554', '26854c', '5ab552', '9de64e', 'f7f3b7'],
    leaves: ['10121c', '1e4044', '006554', '26854c', '5ab552', '9de64e'],
    pine: ['10121c', '1e4044', '006554', '26854c', '62a477'],
    water: ['3e3b65', '3859b3', '3388de', '36c5f4', '6dead6', 'ffffff'],
    dirt: ['4d3533', '6e4c30', 'a26d3f', 'ce9248', 'dab163', 'e8d282'],
    sand: ['a26d3f', 'ce9248', 'dab163', 'e8d282', 'f7f3b7'],
    stone: ['2c1e31', '3e3b65', '5e5b8c', '8c78a5', 'b0a7b8', 'deceed'],
    moss: ['006554', '26854c', '5ab552', '9de64e'],
  },
  apollo: {
    greens: ['19332d', '25562e', '468232', '75a743', 'a8ca58', 'd0da91'],
    leaves: ['10141f', '19332d', '25562e', '468232', '75a743', 'a8ca58'],
    pine: ['090a14', '151d28', '19332d', '25562e', '468232'],
    water: ['172038', '253a5e', '3c5e8b', '4f8fba', '73bed3', 'a4dddb', 'ebede9'],
    dirt: ['4d2b32', '7a4841', 'ad7757', 'c09473', 'd7b594', 'e7d5b3'],
    sand: ['ad7757', 'c09473', 'd7b594', 'e7d5b3', 'ebede9'],
    stone: ['202e37', '394a50', '577277', '819796', 'a8b5b2', 'c7cfcc'],
    moss: ['19332d', '25562e', '468232', '75a743'],
  },
  journey: {
    greens: ['153c4a', '2c645e', '429058', '77b02a', 'c6d831', 'f8ffb8'],
    leaves: ['052137', '153c4a', '2c645e', '429058', '77b02a', 'c6d831'],
    pine: ['050914', '052137', '153c4a', '2c645e', '429058'],
    water: ['132243', '1a466b', '144491', '488bd4', '78d7ff', 'b0fff1'],
    dirt: ['73263d', '9c341a', 'cf968c', 'f0c297', 'ffcf8e'],
    sand: ['cf968c', 'f5a15d', 'f0c297', 'ffcf8e', 'f8ffb8'],
    stone: ['24142c', '392946', '5b537d', '928fb8', 'c7d4e1', 'faffff'],
    moss: ['2c645e', '429058', '77b02a', 'c6d831'],
  },
};
