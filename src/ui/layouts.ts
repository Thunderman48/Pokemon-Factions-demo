// Whole-screen HUD layouts, picked in the lobby or Settings → Display. Each one places the same HUD parts
// where a real RTS puts them (references in README → "Layouts and menus"); the look still comes from the
// UI style. Layout CSS lives in src/ui/layouts/<id>.css, scoped under body[data-layout="<id>"]; StarCraft is
// the default in style.css. Remembered per browser; ?layout=<id> in the link sets it.
import './layouts/wc3.css';
import './layouts/sc2.css';
import './layouts/aoe2.css';
import './layouts/pokewar.css';

export const LAYOUTS = ['sc1', 'wc3', 'sc2', 'aoe2', 'pokewar'] as const;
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
  wc3: [[0, 0, 100, 12, 'strip'], [0, 70, 100, 30, 'strip'], [2, 2, 14, 8, 'bar'], [40, 2, 20, 8, 'bar'], [70, 2, 28, 8, 'bar'], [2, 17, 8, 9, 'icon'], [2, 29, 8, 9, 'icon'],
    [2, 72, 18, 25, 'map'], [24, 80, 50, 16, 'panel'], [78, 72, 20, 25, 'card']],
  sc2: [[2, 70, 20, 27, 'map'], [30, 76, 40, 21, 'panel'], [76, 70, 22, 27, 'card'], [2, 59, 7, 8, 'icon'], [2, 3, 16, 8, 'bar'], [68, 3, 30, 8, 'bar']],
  aoe2: [[0, 0, 100, 12, 'strip'], [0, 70, 100, 30, 'strip'], [2, 2, 30, 8, 'bar'], [40, 2, 20, 8, 'bar'], [82, 2, 16, 8, 'bar'],
    [2, 74, 20, 23, 'card'], [26, 76, 48, 19, 'panel'], [78, 74, 20, 23, 'map']],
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
