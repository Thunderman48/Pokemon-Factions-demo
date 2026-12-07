// Art pack registry.
import classic from './classic';
import pixel from './pixel';
import type { PackId, PixelPack } from './types';

/** Pixel packs, baked to sprites by the worker (src/render/bake.ts). */
const PACKS: Partial<Record<PackId, PixelPack>> = { classic, pixel };

export const PACK_IDS: PackId[] = ['classic', 'pixel', 'retro', 'toon', 'painted', 'miniature'];

/** Packs drawn live by the GPU renderer (src/gpu) instead of the pixel bake. */
export const GPU_PACKS = new Set<PackId>(['retro', 'toon', 'painted', 'miniature']);

export function getPixelPack(id: PackId): PixelPack {
  return PACKS[id] ?? classic;
}

export function hasPack(id: PackId): boolean {
  return !!PACKS[id] || GPU_PACKS.has(id);
}
