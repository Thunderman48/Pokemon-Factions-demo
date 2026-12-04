// The HUD, laid out like a real RTS (references in README):
// - bottom console (StarCraft / Warcraft III): minimap left, selection panel centre, 3×3 command card right;
// - resource bar top-right (Warcraft III top bar): Berries, Stones, Mega Stones from the wiki's economy;
// - MENU and a debug button top-left; they open the Settings window (src/ui/settings.ts).
// Skin: Pokémon menu boxes (white box, dark rounded frame with a light inner border, ▶ cursor), the
// Gen 4 battle HP bar, and a party-screen grid for several squads. Icons are pixel art drawn in code.
import type { Controls } from '../input/controls';
import type { Squad } from '../sim/world';
import type { ViewCtx } from '../views/View';
import { icon } from './icons';
import { Minimap } from './minimap';
import { el, hpBar, img, shield } from './dom';
import type { Settings } from './settings';
import { TEXT } from './strings';

interface CmdDef { id: string; key: string; wired: boolean }
/** StarCraft's command card order: Move, Stop, Attack / Patrol, Hold; the rest are locked slots (unlocks later). */
const COMMANDS: (CmdDef | null)[] = [
  { id: 'move', key: 'M', wired: true }, { id: 'stop', key: 'S', wired: true }, { id: 'attack', key: 'A', wired: true },
  { id: 'patrol', key: 'P', wired: false }, { id: 'hold', key: 'H', wired: false }, null,
  null, null, null,
];

export class Hud {
  private cmdBtns = new Map<string, HTMLButtonElement>();
  private selPanel: HTMLDivElement;
  private portraitBox: HTMLDivElement;
  private console: HTMLDivElement;
  private hint: HTMLDivElement;
  private deselect: HTMLButtonElement;
  private help: HTMLDivElement;
  private status: HTMLDivElement;
  private frames = 0;
  private fpsAcc = 0;
  private fps = 0;
  private selKey = '';
  private selAcc = 0;
  readonly minimap: Minimap;

  constructor(root: HTMLElement, private ctx: ViewCtx, private settings: Settings, private controls: Controls, getView: () => import('../views/View').View | null) {
    // ---------- MENU (Warcraft III's F10 menu) and the debug button, top-left ----------
    const topLeft = el('div', 'top-left');
    const menuBtn = el('button', 'box menu-btn', TEXT.menu);
    menuBtn.title = TEXT.menuLong;
    menuBtn.addEventListener('click', () => settings.open('display', { inGame: true }));
    const debugBtn = el('button', 'box debug-btn');
    debugBtn.title = TEXT.debugLong;
    debugBtn.appendChild(img(icon('wrench'), 'debug-icon'));
    debugBtn.addEventListener('click', () => settings.open('test', { testOnly: true, inGame: true }));
    topLeft.append(menuBtn, debugBtn);
    window.addEventListener('keydown', (e) => { if (e.key === 'F10' && document.body.dataset.screen === 'game') { e.preventDefault(); if (settings.isOpen) settings.close(); else menuBtn.click(); } });
    root.appendChild(topLeft);

    // ---------- resource bar (top-right) and help ----------
    const res = el('div', 'box resources');
    res.title = TEXT.resourcesNote;
    for (const [ic, name] of [['berry', TEXT.berries], ['stone', TEXT.stones], ['mega', TEXT.megaStones]] as const) {
      const r = el('span', 'res');
      r.title = `${name}: ${TEXT.resourcesNote}`;
      r.append(img(icon(ic), 'res-icon'), el('span', 'res-val', '0'));
      res.appendChild(r);
    }
    const helpBtn = el('button', 'box help-btn', TEXT.help);
    this.help = el('div', 'box help');
    this.help.style.display = 'none';
    helpBtn.addEventListener('click', () => { this.help.style.display = this.help.style.display === 'none' ? 'block' : 'none'; });
    const topRight = el('div', 'top-right');
    topRight.append(res, helpBtn);
    root.append(topRight, this.help);

    this.status = el('div', 'box status');
    this.status.style.display = 'none';
    root.appendChild(this.status);
    this.hint = el('div', 'box target-hint');
    this.hint.style.display = 'none';
    root.appendChild(this.hint);

    // ---------- bottom console ----------
    this.console = el('div', 'console');
    const mm = el('div', 'box minimap-box');
    this.minimap = new Minimap(ctx, getView);
    mm.appendChild(this.minimap.el);
    this.selPanel = el('div', 'box selection');
    // portrait box between the selection and the command card (StarCraft)
    this.portraitBox = el('div', 'box portrait-box');
    const card = el('div', 'box card');
    COMMANDS.forEach((c) => {
      const b = el('button', 'slot');
      if (!c) {
        b.classList.add('locked');
        b.disabled = true;
        b.title = TEXT.lockedSlot;
        b.appendChild(img(icon('lock'), 'slot-icon'));
      } else {
        b.title = c.wired ? `${TEXT.cmd[c.id]} (${c.key})` : `${TEXT.cmd[c.id]}: ${TEXT.notWired}`;
        b.append(img(icon(c.id), 'slot-icon'), el('span', 'slot-key', c.key));
        if (!c.wired) b.classList.add('unwired');
        b.addEventListener('click', () => {
          if (!c.wired) return;
          if (c.id === 'stop') controls.stopSelected();
          else controls.setTargeting(controls.targeting === c.id ? null : (c.id as 'move' | 'attack'));
        });
        this.cmdBtns.set(c.id, b);
      }
      card.appendChild(b);
    });
    this.console.append(mm, this.selPanel, this.portraitBox, card);
    root.appendChild(this.console);
    // keep the camera centred on the part of the screen above the console
    const inset = () => { ctx.viewInsetBottom = this.console.getBoundingClientRect().height; };
    new ResizeObserver(inset).observe(this.console);
    inset();

    this.deselect = el('button', 'box deselect', TEXT.deselect);
    this.deselect.addEventListener('click', () => ctx.world.selected.clear());
    root.appendChild(this.deselect);

    // stop HUD clicks and touches from reaching the game
    shield(topLeft, topRight, this.help, this.console, this.deselect);
  }

  setStatus(text: string | null) {
    this.status.style.display = text ? 'block' : 'none';
    if (text) this.status.textContent = text;
  }

  refresh() {
    this.settings.refresh();
  }

  update(dt: number) {
    this.frames++;
    this.fpsAcc += dt;
    if (this.fpsAcc >= 0.5) {
      this.fps = Math.round(this.frames / this.fpsAcc);
      this.frames = 0;
      this.fpsAcc = 0;
      const w = this.ctx.world;
      this.settings.setStats(`${TEXT.fps} ${this.fps}  ·  ${TEXT.squads} ${w.squads.length}  ·  ${TEXT.units} ${w.members.length}`);
    }
    this.minimap.update(dt);

    const sel = [...this.ctx.world.selected];
    const key = sel.map((s) => s.id).join(',');
    this.selAcc += dt;
    if (key !== this.selKey || this.selAcc > 0.25) {
      if (key !== this.selKey) this.deselect.style.display = sel.length && this.controls.touchUsed ? 'block' : 'none';
      this.selKey = key;
      this.selAcc = 0;
      this.drawSelection(sel);
    }
    const t = this.controls.targeting;
    for (const [id, b] of this.cmdBtns) {
      b.classList.toggle('active', id === t);
      b.disabled = !sel.length;
    }
    this.hint.style.display = t ? 'block' : 'none';
    if (t) this.hint.textContent = TEXT.targetHint[t];
    if (this.help.style.display !== 'none' && !this.help.dataset.filled) {
      this.help.dataset.filled = '1';
      const lines = this.controls.touchUsed ? TEXT.helpTouch : TEXT.helpPc;
      this.help.innerHTML = '';
      for (const l of lines) this.help.appendChild(el('div', '', l));
    }
  }

  private selShown = '';

  /** One squad: name, HP, order and locked skill slots, portrait in its own box. Several: a party-screen grid (12 shown, like StarCraft). */
  private drawSelection(sel: Squad[]) {
    const sig = sel.map((s) => `${s.id}:${s.order?.type ?? 'idle'}:${s.hp}:${s.members.length}`).join('|');
    if (sig === this.selShown) return;
    this.selShown = sig;
    const p = this.selPanel;
    p.innerHTML = '';
    p.classList.toggle('many', sel.length > 1);
    this.portraitBox.innerHTML = '';
    if (!sel.length) { p.appendChild(el('div', 'sel-empty', TEXT.noSelection)); return; }
    const sprites = this.ctx.sprites;
    if (sel.length === 1) {
      const s = sel[0], sp = sprites[s.species];
      const one = el('div', 'sel-one');
      if (sp.portrait) this.portraitBox.appendChild(img(sp.portrait, 'portrait'));
      const info = el('div', 'sel-info');
      info.append(el('div', 'sel-name', sp.name), el('div', 'sel-sub', TEXT.squadInfo(s.members.length)), hpBar(s.hp, true));
      info.appendChild(el('div', 'sel-order', TEXT.orders[s.order?.type ?? 'idle']));
      // room for unlocks: skill and passive slots, all locked in this test
      const slots = el('div', 'sel-slots');
      slots.appendChild(el('span', 'slots-label', TEXT.skills));
      for (let k = 0; k < 3; k++) { const l = img(icon('lock'), 'mini-lock'); l.title = TEXT.lockedSlot; slots.appendChild(l); }
      slots.appendChild(el('span', 'slots-label', TEXT.passive));
      const pl = img(icon('lock'), 'mini-lock'); pl.title = TEXT.lockedSlot; slots.appendChild(pl);
      info.appendChild(slots);
      one.append(info);
      p.appendChild(one);
      return;
    }
    const grid = el('div', 'party');
    const max = 12;
    for (const s of sel.slice(0, max)) {
      const sp = sprites[s.species];
      const cell = el('button', 'party-cell');
      cell.title = `${sp.name} (${s.members.length})`;
      if (sp.portrait) cell.appendChild(img(sp.portrait, 'party-icon'));
      cell.append(el('span', 'party-count', `${s.members.length}`), hpBar(s.hp, false));
      // StarCraft: click selects just that squad, Shift+click drops it from the selection
      cell.addEventListener('click', (e) => {
        const w = this.ctx.world.selected;
        if (e.shiftKey) w.delete(s);
        else { w.clear(); w.add(s); }
      });
      grid.appendChild(cell);
    }
    if (sel.length > max) grid.appendChild(el('div', 'party-more', TEXT.more(sel.length - max)));
    p.appendChild(grid);
  }
}
