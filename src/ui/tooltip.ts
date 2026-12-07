// Command-card tooltip, like Warcraft III's: a box above the card with the button's name and hotkey,
// what it costs (resource types only: the wiki has no final numbers), the wiki description, and why it
// is locked or not built yet. Shown on hover with a mouse; on touch, a tap shows it for a few seconds.
import type { Cmd } from './commandCards';
import { el, img } from './dom';
import { icon } from './icons';
import { TEXT } from './strings';

const COST_ICON: Record<string, string> = { berries: 'berry', stones: 'stone', mega: 'mega' };

export class Tooltip {
  readonly el: HTMLDivElement;
  private timer = 0;

  constructor() {
    this.el = el('div', 'box tooltip');
    this.el.style.display = 'none';
  }

  show(c: Cmd, notInTest: boolean, autoHide = false) {
    const t = this.el;
    t.innerHTML = '';
    const head = el('div', 'tip-head');
    head.appendChild(el('span', 'tip-name', c.name));
    if (c.key) head.appendChild(el('span', 'tip-key', `(${c.key})`));
    t.appendChild(head);
    if (c.cost?.length) {
      const cost = el('div', 'tip-cost');
      cost.appendChild(el('span', 'tip-cost-label', TEXT.costLine));
      for (const r of c.cost) {
        const s = el('span', 'tip-res');
        s.append(img(icon(COST_ICON[r]), 'tip-res-icon'), el('span', '', TEXT.costs[r]));
        cost.appendChild(s);
      }
      t.appendChild(cost);
    }
    if (c.tip) t.appendChild(el('div', 'tip-text', c.tip));
    if (c.lock) t.appendChild(el('div', 'tip-lock', c.lock));
    else if (notInTest) t.appendChild(el('div', 'tip-soon', TEXT.soonTip));
    t.style.display = 'block';
    clearTimeout(this.timer);
    if (autoHide) this.timer = window.setTimeout(() => this.hide(), 3500);
  }

  hide() {
    clearTimeout(this.timer);
    this.el.style.display = 'none';
  }
}
