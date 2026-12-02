// Building models (temporary simple versions; the full designs come in the next step).
import { M } from '../render/materials';
import type { Prim } from '../render/trace';
import type { BuildingSpec } from '../packs/types';
import { box, gable, topOf } from './parts';

export function buildingModel(b: BuildingSpec): Prim[] {
  const w = b.w, h = b.h;
  const wallH = 0.9;
  const poke = b.look === 'pokemon';
  return [
    box(0.15, 0.15, 0, w - 0.15, h - 0.15, wallH, poke ? M.PlasterWhite : M.StoneBlock),
    gable(0.05, 0.05, w - 0.05, h - 0.05, wallH, 0.7, poke ? M.RoofRed : M.RoofSlate, 'x'),
  ];
}

export function buildingHeight(b: BuildingSpec): number {
  return Math.min(3, topOf(buildingModel(b)));
}
