// Whole-screen HUD layouts, picked in the lobby or Settings → Display. Each one places the same HUD parts
// where a real RTS puts them (references in README → "Layouts and menus"); the look still comes from the
// UI style. Layout CSS lives in src/ui/layouts/<id>.css, scoped under body[data-layout="<id>"]; StarCraft is
// the default in style.css. Remembered per browser; ?layout=<id> in the link sets it.
import './layouts/sc2.css';
import './layouts/coh.css';
import './layouts/tw.css';
import './layouts/cnc.css';
import './layouts/northgard.css';
import './layouts/halo.css';
import './layouts/unite.css';
import './layouts/party.css';
import './layouts/pokewar.css';

export const LAYOUTS = ['sc1', 'sc2', 'coh', 'tw', 'cnc', 'northgard', 'halo', 'unite', 'party', 'pokewar'] as const;
export type Layout = (typeof LAYOUTS)[number];

const KEY = 'pokewar.layout';
const isLayout = (s: string | null | undefined): s is Layout => !!s && (LAYOUTS as readonly string[]).includes(s);

export function initialLayout(): Layout {
  const q = new URLSearchParams(location.search).get('layout');
  if (isLayout(q)) return q;
  try { const s = localStorage.getItem(KEY); if (isLayout(s)) return s; } catch { /* storage blocked */ }
  return 'sc1';
}

let current: Layout = 'sc1';
export const layout = () => current;

export function applyLayout(l: Layout) {
  current = l;
  document.body.dataset.layout = l;
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  window.dispatchEvent(new Event('layoutchange'));
}

// Schematic thumbnails for the picker: where each layout puts its parts (x, y, w, h in % of the screen).
type Part = 'strip' | 'map' | 'card' | 'panel' | 'bar' | 'icon';
const THUMBS: Record<Layout, [number, number, number, number, Part][]> = {
  sc1: [[0, 70, 100, 30, 'strip'], [2, 74, 18, 23, 'map'], [24, 76, 50, 19, 'panel'], [78, 74, 20, 23, 'card'], [2, 3, 16, 8, 'bar'], [68, 3, 30, 8, 'bar']],
  sc2: [[2, 70, 20, 27, 'map'], [30, 76, 40, 21, 'panel'], [76, 70, 22, 27, 'card'], [2, 59, 7, 8, 'icon'], [2, 3, 16, 8, 'bar'], [68, 3, 30, 8, 'bar']],
  coh: [[2, 70, 18, 27, 'map'], [21, 76, 6, 21, 'bar'], [30, 56, 9, 15, 'icon'], [40, 56, 9, 15, 'icon'], [50, 56, 9, 15, 'icon'], [60, 56, 9, 15, 'icon'], [30, 76, 36, 21, 'panel'], [70, 66, 28, 31, 'card'], [2, 3, 16, 8, 'bar']],
  tw: [[24, 76, 12, 21, 'icon'], [37, 76, 12, 21, 'icon'], [50, 76, 12, 21, 'icon'], [63, 76, 12, 21, 'icon'], [26, 64, 48, 9, 'card'], [2, 74, 16, 23, 'map'], [2, 3, 16, 8, 'bar'], [68, 3, 30, 8, 'bar']],
  cnc: [[74, 0, 26, 100, 'strip'], [76, 3, 22, 8, 'bar'], [76, 13, 22, 25, 'map'], [76, 41, 22, 18, 'card'], [76, 62, 22, 35, 'panel'], [2, 3, 16, 8, 'bar']],
  northgard: [[0, 0, 100, 9, 'strip'], [30, 1, 40, 7, 'bar'], [2, 1, 12, 7, 'bar'], [80, 76, 18, 21, 'map'], [30, 80, 40, 17, 'panel']],
  halo: [[2, 3, 16, 8, 'bar'], [68, 3, 30, 8, 'bar'], [2, 76, 30, 21, 'panel'], [82, 74, 16, 23, 'map'], [44, 30, 8, 9, 'icon'], [56, 36, 8, 9, 'icon'], [56, 50, 8, 9, 'icon'], [44, 56, 8, 9, 'icon'], [32, 50, 8, 9, 'icon'], [32, 36, 8, 9, 'icon']],
  unite: [[2, 3, 16, 22, 'map'], [36, 3, 30, 8, 'bar'], [2, 80, 30, 17, 'panel'], [86, 78, 12, 19, 'icon'], [72, 82, 10, 15, 'icon'], [80, 62, 10, 14, 'icon'], [90, 52, 9, 13, 'icon']],
  party: [[0, 0, 20, 100, 'strip'], [2, 4, 16, 8, 'icon'], [2, 14, 16, 8, 'icon'], [2, 24, 16, 8, 'icon'], [2, 34, 16, 8, 'icon'], [2, 44, 16, 8, 'icon'], [80, 15, 18, 22, 'map'], [68, 3, 30, 8, 'bar'], [30, 76, 36, 21, 'panel'], [70, 72, 28, 25, 'card']],
  pokewar: [[2, 3, 14, 8, 'bar'], [19, 3, 42, 9, 'icon'], [72, 3, 26, 8, 'bar'], [80, 15, 18, 22, 'map'], [2, 72, 42, 25, 'panel'], [60, 72, 38, 25, 'card']],
};

/** The layout picker for the lobby and Settings → Display: one button per layout with a schematic. */
export function layoutPicker(names: Record<string, string>, longNames: Record<string, string>): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'layout-picker';
  const btns = new Map<Layout, HTMLButtonElement>();
  for (const l of LAYOUTS) {
    const b = document.createElement('button');
    b.className = 'lay-btn';
    b.title = longNames[l] ?? l;
    const t = document.createElement('div');
    t.className = 'lay-thumb';
    for (const [x, y, w, h, part] of THUMBS[l]) {
      const p = document.createElement('span');
      p.className = `lt lt-${part}`;
      p.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
      t.appendChild(p);
    }
    const n = document.createElement('span');
    n.className = 'lay-name';
    n.textContent = names[l] ?? l;
    b.append(t, n);
    b.addEventListener('click', () => applyLayout(l));
    btns.set(l, b);
    wrap.appendChild(b);
  }
  const sync = () => { for (const [l, b] of btns) b.classList.toggle('active', l === current); };
  window.addEventListener('layoutchange', sync);
  sync();
  return wrap;
}
