// Art pack registry.
import gen3 from './gen3';
import lush from './lush';
import type { PackId, PixelPack } from './types';

const PACKS: Partial<Record<PackId, PixelPack>> = { gen3, lush };

export const PACK_IDS: PackId[] = ['gen3', 'lush', 'painterly', 'painted'];

export function getPixelPack(id: PackId): PixelPack {
  return PACKS[id] ?? gen3;
}

export function hasPack(id: PackId): boolean {
  return !!PACKS[id];
}
