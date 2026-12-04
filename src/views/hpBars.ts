// Squad HP bars in the look of the Pokémon battle HP bar: dark frame, green fill that turns yellow
// below half and red below a fifth, with a light top edge. Drawn in screen space above the fog, for
// the hovered squad, selected squads, and every squad while Alt is held (like Warcraft III).
import { Graphics } from 'pixi.js';
import { CONFIG } from '../config';

// fill colours: [light top row, main]
const GREEN = [0x88f8b0, 0x48d068];
const YELLOW = [0xf8e870, 0xe0b818];
const RED = [0xf89078, 0xe84830];
const FRAME = 0x283038;
const EMPTY = 0x485058;
const BACK = 0xf8f8f0;

/** Draws one bar centred at (x, y) (screen px, y = bar bottom). */
export function drawHpBar(g: Graphics, x: number, y: number, zoom: number, hp: number) {
  const U = CONFIG.unitUi;
  const w = Math.round(Math.max(U.barMinPx, Math.min(U.barMaxPx, U.barMinPx * zoom * 0.6)));
  const h = U.barHeightPx;
  const x0 = Math.round(x - w / 2), y0 = Math.round(y - h);
  // light outer rim and dark frame, like the battle box
  g.rect(x0 - 2, y0 - 2, w + 4, h + 4).fill(BACK);
  g.rect(x0 - 1, y0 - 1, w + 2, h + 2).fill(FRAME);
  g.rect(x0, y0, w, h).fill(EMPTY);
  const f = Math.max(0, Math.min(1, hp));
  const fw = Math.round(w * f);
  if (fw > 0) {
    const c = f <= U.barRed ? RED : f <= U.barYellow ? YELLOW : GREEN;
    g.rect(x0, y0, fw, h).fill(c[1]);
    g.rect(x0, y0, fw, 1).fill(c[0]);
  }
}
