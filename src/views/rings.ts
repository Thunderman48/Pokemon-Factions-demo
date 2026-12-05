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

/** Supersampling of the Miniature figure base (drawn smooth, not as pixel art). */
export const BASE_SS = 4;

/**
 * Miniature style: a round clay figure base (like a tabletop miniature's base) that replaces the
 * shadow and ring. A lit clay top, a team-coloured side band for thickness and a team rim on the top
 * edge (green and thicker when selected), on a soft contact shadow. Drawn at BASE_SS× and shown
 * scaled down with smooth filtering. `ax`, `ay` (in sprite px) is the ground point under the centre.
 */
export function baseCanvas(shadow: number, team: number, selected: boolean): { canvas: HTMLCanvasElement; ax: number; ay: number } {
  const m = CONFIG.art.miniature;
  const S = BASE_SS;
  const rx = (m.baseSizes[Math.max(0, Math.min(2, shadow))] + (selected ? 0.5 : 0)) * S;
  const ry = rx * 0.5;
  const t = m.baseThickness * S;
  const pad = 3 * S;
  const w = Math.ceil(rx * 2 + pad * 2), h = Math.ceil(ry * 2 + t + pad * 2);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const cx = w / 2, cy = pad + ry; // top face centre; the ground is t lower
  const shade = (n: number, k: number) => {
    const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
    const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1))));
    return `rgb(${f(r)},${f(gg)},${f(b)})`;
  };
  const rim = selected ? SELECTED_COLOR : TEAM_COLORS[team] ?? TEAM_COLORS[0];
  // soft contact shadow on the ground, a little toward the lower right (away from the sun)
  const sh = g.createRadialGradient(cx + S, cy + t + S * 0.5, ry * 0.4, cx + S, cy + t + S * 0.5, rx * 1.15);
  sh.addColorStop(0, 'rgba(20,24,40,0.45)');
  sh.addColorStop(1, 'rgba(20,24,40,0)');
  g.save(); g.translate(cx + S, cy + t + S * 0.5); g.scale(1, 0.5); g.translate(-(cx + S), -(cy + t + S * 0.5));
  g.fillStyle = sh; g.beginPath(); g.arc(cx + S, cy + t + S * 0.5, rx * 1.15, 0, Math.PI * 2); g.fill(); g.restore();
  // side band: the lower half of the bottom ellipse joined to the top ellipse, lit from the left
  const side = g.createLinearGradient(cx - rx, 0, cx + rx, 0);
  side.addColorStop(0, shade(rim, 0.95));
  side.addColorStop(0.55, shade(rim, 0.7));
  side.addColorStop(1, shade(rim, 0.45));
  g.fillStyle = side;
  g.beginPath();
  g.ellipse(cx, cy + t, rx, ry, 0, 0, Math.PI);
  g.lineTo(cx - rx, cy);
  g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true);
  g.closePath(); g.fill();
  // top: rim colour, then the clay face inset by the rim width
  g.fillStyle = shade(rim, 1.12);
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
  const rw = (selected ? 1.6 : 1) * S;
  const top = g.createLinearGradient(cx - rx, cy - ry, cx + rx * 0.6, cy + ry);
  top.addColorStop(0, '#efe6d2');
  top.addColorStop(0.6, '#d6c9ae');
  top.addColorStop(1, '#b9a98c');
  g.fillStyle = top;
  g.beginPath(); g.ellipse(cx, cy, rx - rw, ry - rw * 0.5, 0, 0, Math.PI * 2); g.fill();
  // a soft sheen on the upper left of the rim, like a glazed edge
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = S * 0.6;
  g.beginPath(); g.ellipse(cx, cy, rx - rw * 0.5, ry - rw * 0.25, 0, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
  return { canvas: c, ax: cx / S, ay: (cy + t) / S };
}
