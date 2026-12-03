// Art pack registry, plus palette variants of the packs that offer them (see palettes.ts).
import gen3 from './gen3';
import lush, { LUSH_C, LUSH_LISTS, LUSH_RAMPS, makeLush } from './lush';
import painted from './painted';
import painterly, { makePainterly, PAINTERLY_C, PAINTERLY_LISTS, PAINTERLY_RAMPS } from './painterly';
import { makeFit, remapColours, resample } from './paletteMap';
import { M } from '../render/materials';
import type { Ramps } from './materials';
import { KITS, paletteOption, PALETTES, type PaletteId } from './palettes';
import type { PackId, PixelPack } from './types';

const PACKS: Partial<Record<PackId, PixelPack>> = { gen3, lush, painterly, painted };

export const PACK_IDS: PackId[] = ['gen3', 'lush', 'painterly', 'painted', 'storybook'];

/** Packs drawn live by the GPU renderer (src/gpu) instead of the pixel bake. */
export const GPU_PACKS = new Set<PackId>(['storybook']);

export { palettesFor, type PaletteId } from './palettes';

const variants = new Map<string, PixelPack>();

/** The pack for an art setting; `palette` recolours packs that offer palette options. */
export function getPixelPack(id: PackId, palette: PaletteId = 'original'): PixelPack {
  const base = PACKS[id] ?? gen3;
  const opt = paletteOption(id, palette);
  if (!opt || opt.id === 'original') return base;
  const key = `${id}:${palette}`;
  let p = variants.get(key);
  if (!p) {
    p = makeVariant(id, opt.id as Exclude<PaletteId, 'original'>, opt.chroma, opt.lift, opt.grade) ?? base;
    variants.set(key, p);
  }
  return p;
}

/** Colour sets of a palette variant (also used by the dev check). */
export function variantColours(id: PackId, palette: Exclude<PaletteId, 'original'>, chroma: number, lift: number) {
  const fit = makeFit(PALETTES[palette].colors, chroma, lift);
  const k = KITS[palette];
  const rs = (h: string[], n: number, shift = 0) => resample(h, n, fit, shift);
  // automatic fit for everything, then the hand-picked ramps for the big surfaces
  const stoneRamps = (R: Ramps, n: number) => {
    for (const m of [M.Rock, M.Ruin, M.StoneBlock, M.StoneBrick]) R.set(m, rs(k.stone, R.get(m)?.length ?? n));
    R.set(M.Leaves, rs(k.leaves, R.get(M.Leaves)?.length ?? 6));
    R.set(M.LeavesPine, rs(k.pine, R.get(M.LeavesPine)?.length ?? 6));
    R.set(M.RuinMoss, rs(k.moss, R.get(M.RuinMoss)?.length ?? 5));
    return R;
  };
  if (id === 'lush') {
    const C = remapColours(LUSH_C, fit, LUSH_LISTS);
    Object.assign(C, {
      grass: rs(k.greens, 6), grassHigh: rs(k.greens, 6, 0.3), grassTop: rs(k.greens, 6, 0.6),
      tallBase: rs(k.greens.slice(0, 4), 3), tallSprite: rs(k.greens, 5),
      dirt: rs(k.dirt, 5), sand: rs(k.sand, 5), bank: rs(k.dirt.slice(0, 3), 3),
      water: rs(k.water, 6), shallow: rs(k.water.slice(1), 4), moss: rs(k.moss, 4),
      cliff: rs(k.stone, 5), paved: rs(k.stone, 5), stairs: rs(k.stone, 5, 0.5), decorStone: rs(k.stone.slice(1), 3),
    });
    return { fit, C, R: stoneRamps(remapColours(LUSH_RAMPS, fit, LUSH_LISTS), 6) };
  }
  if (id === 'painterly') {
    const C = remapColours(PAINTERLY_C, fit, PAINTERLY_LISTS);
    Object.assign(C, {
      grass: rs(k.greens, 7), grassHigh: rs(k.greens, 7, 0.3), grassTop: rs(k.greens, 7, 0.6),
      tall: rs(k.greens.slice(0, 4), 3), tallSprite: rs(k.greens, 5),
      dirt: rs(k.dirt, 6), sand: rs(k.sand, 6), bank: rs(k.dirt.slice(0, 3), 3),
      water: rs(k.water, 7), cliff: rs(k.stone, 6), paved: rs(k.stone, 6), decorStone: rs(k.stone.slice(1), 3),
    });
    return { fit, C, R: stoneRamps(remapColours(PAINTERLY_RAMPS, fit, PAINTERLY_LISTS), 6) };
  }
  return null;
}

function makeVariant(id: PackId, palette: Exclude<PaletteId, 'original'>, chroma: number, lift: number, grade: PixelPack['grade'] | undefined): PixelPack | null {
  const v = variantColours(id, palette, chroma, lift);
  if (!v) return null;
  const opt = { grade, palette: v.fit.rgb };
  if (id === 'lush') return makeLush(v.C as typeof LUSH_C, v.R, opt);
  return makePainterly(v.C as typeof PAINTERLY_C, v.R, opt);
}

export function hasPack(id: PackId): boolean {
  return !!PACKS[id] || GPU_PACKS.has(id);
}
