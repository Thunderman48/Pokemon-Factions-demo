// UI styles for the 2.0 test: the same RTS layout in different Pokémon game skins, picked in
// TEST OPTIONS → UI. Each style is a CSS skin (src/ui/skins/<id>.css, scoped under body[data-ui]),
// plus the look data here for what is drawn outside CSS (the HP bars over units on the map).
// The choice is remembered per browser and can be set by link: ?ui=pmd
import { setMapBarLook, type MapBarLook } from '../views/hpBars';
import './skins/gen5.css';

export const UI_STYLES = ['gen4', 'gen5'] as const;
export type UiStyle = (typeof UI_STYLES)[number];

/** On-map squad HP bars per style: [light top row, main] fill colours and the frame. */
const MAP_BARS: Record<UiStyle, MapBarLook> = {
  // Gen 4 battle box: light rim, dark frame
  gen4: { rim: 0xf8f8f0, frame: 0x283038, empty: 0x485058, green: [0x88f8b0, 0x48d068], yellow: [0xf8e870, 0xe0b818], red: [0xf89078, 0xe84830] },
  // Black / White: white plate, black frame
  gen5: { rim: 0xf8f8f8, frame: 0x202020, empty: 0x404040, green: [0x80f890, 0x30c050], yellow: [0xf8e860, 0xe0b000], red: [0xf87060, 0xe02020] },
};

const KEY = 'pokemon-factions.uiStyle';
const isStyle = (s: string | null | undefined): s is UiStyle => !!s && (UI_STYLES as readonly string[]).includes(s);

/** ?ui= in the link, else the remembered choice, else Gen 4 (the 1.0 look). */
export function initialUiStyle(): UiStyle {
  const q = new URLSearchParams(location.search).get('ui');
  if (isStyle(q)) return q;
  try { const s = localStorage.getItem(KEY); if (isStyle(s)) return s; } catch { /* storage blocked */ }
  return 'gen4';
}

let current: UiStyle = 'gen4';
export const uiStyle = () => current;

export function applyUiStyle(s: UiStyle) {
  current = s;
  document.body.dataset.ui = s;
  setMapBarLook(MAP_BARS[s]);
  try { localStorage.setItem(KEY, s); } catch { /* storage blocked */ }
}
