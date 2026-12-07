// Unit readability: a soft ground shadow under every Pokémon and a thin team ring (bright green and
// thicker when selected, like StarCraft). Both are white/black canvases tinted at draw time.
import { Pix } from '../art/pixel';
import { CONFIG } from '../config';

const SIZES = [6, 8, 12]; // ring half-width in sprite px for PMD shadow sizes 0, 1, 2

/** Thin ring (white, tinted per team). */
export function ringCanvas(shadow: number, selected: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const rx = SIZES[Math.max(0, Math.min(2, shadow))] + (selected ? 1 : 0);
  const ry = Math.max(3, Math.round(rx * 0.5));
  const p = new Pix(rx * 2 + 2, ry * 2 + 2);
  const cx = rx + 1, cy = ry + 1;
  const thick = selected ? 1.6 : 1;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      if (nx * nx + ny * ny > 1) continue;
      const inner = ((x + 0.5 - cx) / (rx - thick)) ** 2 + ((y + 0.5 - cy) / (ry - thick)) ** 2;
      if (inner > 1) p.set(x, y, [255, 255, 255], 255);
    }
  return { canvas: p.done(), ax: cx, ay: cy };
}

/** Soft oval ground shadow in three crisp alpha steps (pixel style, no blur). */
export function shadowCanvas(shadow: number): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const rx = Math.round(SIZES[Math.max(0, Math.min(2, shadow))] * 0.85);
  const ry = Math.max(2, Math.round(rx * 0.45));
  const p = new Pix(rx * 2 + 2, ry * 2 + 2);
  const cx = rx + 1, cy = ry + 1;
  const a = CONFIG.unitUi.shadowAlpha;
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      p.set(x, y, [0, 0, 0], d < 0.35 ? a : d < 0.7 ? Math.round(a * 0.72) : Math.round(a * 0.42));
    }
  return { canvas: p.done(), ax: cx, ay: cy };
}

export const TEAM_COLORS = [0x4890f8, 0xf04848];
export const SELECTED_COLOR = 0x78f858;
