// UI styles for the 2.0 test: the same RTS layout in different Pokémon game skins, picked in
// TEST OPTIONS → UI. Each style is a CSS skin (src/ui/skins/<id>.css, scoped under body[data-ui]),
// plus the look data here for what is drawn outside CSS (the HP bars over units on the map).
// The choice is remembered per browser and can be set by link: ?ui=pmd
import { setMapBarLook, type MapBarLook } from '../views/hpBars';
import './skins/pmd.css';
import './skins/gen3.css';
import './skins/gen5.css';
import './skins/conquest.css';
import './skins/ruins.css';

export const UI_STYLES = ['gen4', 'pmd', 'gen3', 'gen5', 'conquest', 'ruins'] as const;
export type UiStyle = (typeof UI_STYLES)[number];

/** On-map squad HP bars per style: [light top row, main] fill colours and the frame. */
const MAP_BARS: Record<UiStyle, MapBarLook> = {
  // Gen 4 battle box: light rim, dark frame
  gen4: { rim: 0xf8f8f0, frame: 0x283038, empty: 0x485058, green: [0x88f8b0, 0x48d068], yellow: [0xf8e870, 0xe0b818], red: [0xf89078, 0xe84830] },
  // Explorers of Sky: dark bar, blue-white rim
  pmd: { rim: 0xa8d0f8, frame: 0x182030, empty: 0x303848, green: [0x90f8a8, 0x40d068], yellow: [0xf8f080, 0xe8c020], red: [0xf89880, 0xe84830] },
  // FireRed: cream box, dark olive frame, orange-tagged bar
  gen3: { rim: 0xf8f8d8, frame: 0x405040, empty: 0x506858, green: [0x70f8a8, 0x58d080], yellow: [0xf8e038, 0xc8a808], red: [0xf85838, 0xa84048] },
  // Black / White: white plate, black frame
  gen5: { rim: 0xf8f8f8, frame: 0x202020, empty: 0x404040, green: [0x80f890, 0x30c050], yellow: [0xf8e860, 0xe0b000], red: [0xf87060, 0xe02020] },
  // Conquest: navy frame, parchment rim
  conquest: { rim: 0xf4ecd8, frame: 0x283868, empty: 0x48506c, green: [0x98f0a0, 0x40c070], yellow: [0xf8e070, 0xe0a820], red: [0xf89070, 0xd83828] },
  // Ruins: pale stone rim, dark teal frame
  ruins: { rim: 0xe8e0cc, frame: 0x1c3c40, empty: 0x38585c, green: [0x98f0b8, 0x48c888], yellow: [0xf8e890, 0xe0b830], red: [0xf8a088, 0xd84838] },
};

const KEY = 'pokewar.uiStyle';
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
