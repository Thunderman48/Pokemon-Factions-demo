// Squad HP bars in the look of the Pokémon battle HP bar: dark frame, green fill that turns yellow
// below half and red below a fifth, with a light top edge. Drawn in screen space above the fog, for
// the hovered squad, selected squads, and every squad while Alt is held (like Warcraft III).
import { Graphics } from 'pixi.js';
import { CONFIG } from '../config';

/** Colours of the on-map bar; set by the UI style (src/ui/uiStyles.ts). Fill colours are [light top row, main]. */
export interface MapBarLook { rim: number; frame: number; empty: number; green: [number, number]; yellow: [number, number]; red: [number, number] }
let LOOK: MapBarLook = {
  rim: 0xf8f8f0, frame: 0x283038, empty: 0x485058, green: [0x88f8b0, 0x48d068], yellow: [0xf8e870, 0xe0b818], red: [0xf89078, 0xe84830],
};
export function setMapBarLook(l: MapBarLook) { LOOK = l; }

/** Draws one bar centred at (x, y) (screen px, y = bar bottom). */
export function drawHpBar(g: Graphics, x: number, y: number, zoom: number, hp: number) {
  const U = CONFIG.unitUi;
  const w = Math.round(Math.max(U.barMinPx, Math.min(U.barMaxPx, U.barMinPx * zoom * 0.6)));
  const h = U.barHeightPx;
  const x0 = Math.round(x - w / 2), y0 = Math.round(y - h);
  // light outer rim and dark frame, like the battle box
  g.rect(x0 - 2, y0 - 2, w + 4, h + 4).fill(LOOK.rim);
  g.rect(x0 - 1, y0 - 1, w + 2, h + 2).fill(LOOK.frame);
  g.rect(x0, y0, w, h).fill(LOOK.empty);
  const f = Math.max(0, Math.min(1, hp));
  const fw = Math.round(w * f);
  if (fw > 0) {
    const c = f <= U.barRed ? LOOK.red : f <= U.barYellow ? LOOK.yellow : LOOK.green;
    g.rect(x0, y0, fw, h).fill(c[1]);
    g.rect(x0, y0, fw, 1).fill(c[0]);
  }
}
