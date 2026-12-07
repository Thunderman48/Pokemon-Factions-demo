// Small DOM helpers shared by the HUD, the Settings window and the start screens.
import { CONFIG } from '../config';
import { TEXT } from './strings';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function img(src: string, cls: string): HTMLImageElement {
  const i = el('img', cls);
  i.src = src;
  i.alt = '';
  i.draggable = false;
  return i;
}

/** Pokémon battle HP bar: green, yellow below half, red below a fifth (same thresholds as the map bars). */
export function hpBar(hp: number, withLabel: boolean, label: string = TEXT.hp, cls = ''): HTMLDivElement {
  const bar = el('div', `hpbar ${cls}`.trim());
  if (withLabel) bar.appendChild(el('span', 'hp-label', label));
  const track = el('div', 'hp-track');
  const fill = el('div', 'hp-fill');
  const U = CONFIG.unitUi;
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, hp)) * 100)}%`;
  fill.classList.add(hp <= U.barRed ? 'red' : hp <= U.barYellow ? 'yellow' : 'green');
  track.appendChild(fill);
  bar.appendChild(track);
  return bar;
}

/** Keep clicks and touches on a HUD element from reaching the map. */
export function shield(...els: HTMLElement[]) {
  for (const e of els) e.addEventListener('pointerdown', (ev) => ev.stopPropagation());
}
