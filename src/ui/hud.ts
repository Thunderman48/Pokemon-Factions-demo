// The HUD, laid out like a real RTS (references in README):
// - bottom console (StarCraft / Warcraft III): minimap left, selection panel centre, 3×3 command card right;
// - resource bar top-right (Warcraft III top bar): Berries, Stones, Mega Stones from the wiki's economy;
// - the art-test options in a collapsible window top-left (not game UI).
// Skin: Pokémon menu boxes (white box, dark rounded frame with a light inner border, ▶ cursor), the
// Gen 4 battle HP bar, and a party-screen grid for several squads. Icons are pixel art drawn in code.
import { CONFIG } from '../config';
import { GPU_PACKS, hasPack, PACK_IDS } from '../packs';
import type { PackId } from '../packs/types';
import type { Controls } from '../input/controls';
import type { Squad } from '../sim/world';
import type { ViewCtx } from '../views/View';
import { icon } from './icons';
import { Minimap } from './minimap';
import { TEXT } from './strings';
import { applyUiStyle, UI_STYLES, uiStyle, type UiStyle } from './uiStyles';

export interface HudActions {
  setPack(p: PackId): void;
  setTier(t: number): void;
  setConstruction(c: boolean): void;
  setDamaged(d: boolean): void;
  setScene(s: 'map' | 'gallery'): void;
  setSeason(s: 'summer' | 'autumn'): void;
  toggleFog(): void;
  spawn(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function img(src: string, cls: string): HTMLImageElement {
  const i = el('img', cls);
  i.src = src;
  i.alt = '';
  i.draggable = false;
  return i;
}

/** Gen 4 style HP bar: green, yellow below half, red below a fifth (same thresholds as the map bars). */
function hpBar(hp: number, withLabel: boolean): HTMLDivElement {
  const bar = el('div', 'hpbar');
  if (withLabel) bar.appendChild(el('span', 'hp-label', TEXT.hp));
  const track = el('div', 'hp-track');
  const fill = el('div', 'hp-fill');
  const U = CONFIG.unitUi;
  fill.style.width = `${Math.round(Math.max(0, Math.min(1, hp)) * 100)}%`;
  fill.classList.add(hp <= U.barRed ? 'red' : hp <= U.barYellow ? 'yellow' : 'green');
  track.appendChild(fill);
  bar.appendChild(track);
  return bar;
}

interface CmdDef { id: string; key: string; wired: boolean }
/** StarCraft's command card order: Move, Stop, Attack / Patrol, Hold; the rest are locked slots (unlocks later). */
const COMMANDS: (CmdDef | null)[] = [
  { id: 'move', key: 'M', wired: true }, { id: 'stop', key: 'S', wired: true }, { id: 'attack', key: 'A', wired: true },
  { id: 'patrol', key: 'P', wired: false }, { id: 'hold', key: 'H', wired: false }, null,
  null, null, null,
];

export class Hud {
  private packBtns = new Map<string, HTMLButtonElement>();
  private tierBtns = new Map<number, HTMLButtonElement>();
  private buildBtns = new Map<string, HTMLButtonElement>();
  private sceneBtns = new Map<string, HTMLButtonElement>();
  private seasonBtns = new Map<string, HTMLButtonElement>();
  private uiBtns = new Map<UiStyle, HTMLButtonElement>();
  private cmdBtns = new Map<string, HTMLButtonElement>();
  private fogBtn: HTMLButtonElement;
  private stats: HTMLDivElement;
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

  constructor(root: HTMLElement, private ctx: ViewCtx, actions: HudActions, private controls: Controls, getView: () => import('../views/View').View | null) {
    // ---------- test options window (top-left, collapsible) ----------
    const panel = el('div', 'box panel');
    const toggle = el('button', 'menu-toggle', TEXT.testOptions);
    toggle.addEventListener('click', () => panel.classList.toggle('collapsed'));
    panel.appendChild(toggle);
    const body = el('div', 'panel-body');
    panel.appendChild(body);
    if (window.matchMedia('(max-width: 700px), (max-height: 500px)').matches) panel.classList.add('collapsed');

    const row = (label: string) => {
      const r = el('div', 'row');
      r.appendChild(el('span', 'label', label));
      body.appendChild(r);
      return r;
    };
    const opt = (r: HTMLElement, text: string, on: () => void, title?: string) => {
      const b = el('button', 'opt', text);
      if (title) b.title = title;
      b.addEventListener('click', on);
      r.appendChild(b);
      return b;
    };

    // 2.0: the UI style under test (look only; the layout is the same in every style)
    const rui = row(TEXT.ui);
    for (const u of UI_STYLES) this.uiBtns.set(u, opt(rui, TEXT.uiStyles[u], () => { applyUiStyle(u); this.refresh(); }, TEXT.uiStylesLong[u]));
    const ra = row(TEXT.art);
    for (const p of PACK_IDS) {
      const b = opt(ra, TEXT.packs[p], () => actions.setPack(p), TEXT.packLong[p]);
      if (!hasPack(p)) { b.disabled = true; b.title += ' (coming next)'; b.classList.add('soon'); }
      this.packBtns.set(p, b);
    }
    const rsea = row(TEXT.season);
    for (const s of ['summer', 'autumn'] as const) this.seasonBtns.set(s, opt(rsea, TEXT.seasons[s], () => actions.setSeason(s), 'Toon and Painted styles only'));
    const rtier = row(TEXT.tier);
    for (let t = 1; t <= 6; t++) this.tierBtns.set(t, opt(rtier, `${t}`, () => actions.setTier(t)));
    const rbuild = row(TEXT.build);
    this.buildBtns.set('f', opt(rbuild, TEXT.finished, () => { actions.setConstruction(false); actions.setDamaged(false); }));
    this.buildBtns.set('d', opt(rbuild, TEXT.damaged, () => actions.setDamaged(true), TEXT.damagedLong));
    this.buildBtns.set('c', opt(rbuild, TEXT.construction, () => actions.setConstruction(true)));
    const rs = row(TEXT.scene);
    this.sceneBtns.set('map', opt(rs, TEXT.sceneMap, () => actions.setScene('map')));
    this.sceneBtns.set('gallery', opt(rs, TEXT.sceneGallery, () => actions.setScene('gallery')));
    const rf = row(TEXT.fog);
    this.fogBtn = opt(rf, '', () => actions.toggleFog());
    const spawn = el('button', 'opt spawn', TEXT.spawn);
    spawn.addEventListener('click', () => actions.spawn());
    rf.appendChild(spawn);
    const rv = row(TEXT.version);
    rv.appendChild(el('span', 'opt', TEXT.versionNow));
    const v1 = el('a', 'version-link', TEXT.open10);
    v1.href = './1.0/';
    v1.target = '_blank';
    rv.appendChild(v1);
    this.stats = el('div', 'stats');
    body.appendChild(this.stats);
    root.appendChild(panel);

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
    for (const e of [panel, topRight, this.help, this.console, this.deselect])
      e.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }

  setStatus(text: string | null) {
    this.status.style.display = text ? 'block' : 'none';
    if (text) this.status.textContent = text;
  }

  refresh() {
    // seasons only apply to the GPU styles (Toon, Painted)
    const story = GPU_PACKS.has(this.ctx.packId);
    for (const [s, b] of this.seasonBtns) {
      b.classList.toggle('active', story && s === this.ctx.season);
      b.disabled = !story;
      b.classList.toggle('soon', !story);
    }
    for (const [u, b] of this.uiBtns) b.classList.toggle('active', u === uiStyle());
    for (const [p, b] of this.packBtns) b.classList.toggle('active', p === this.ctx.packId);
    for (const [t, b] of this.tierBtns) b.classList.toggle('active', t === this.ctx.tier);
    this.buildBtns.get('f')!.classList.toggle('active', !this.ctx.construction && !this.ctx.damaged);
    this.buildBtns.get('d')!.classList.toggle('active', this.ctx.damaged);
    this.buildBtns.get('c')!.classList.toggle('active', this.ctx.construction);
    for (const [sc, b] of this.sceneBtns) b.classList.toggle('active', sc === this.ctx.scene);
    this.fogBtn.textContent = this.ctx.fog.enabled ? TEXT.on : TEXT.off;
    this.fogBtn.classList.toggle('active', this.ctx.fog.enabled);
  }

  update(dt: number) {
    this.frames++;
    this.fpsAcc += dt;
    if (this.fpsAcc >= 0.5) {
      this.fps = Math.round(this.frames / this.fpsAcc);
      this.frames = 0;
      this.fpsAcc = 0;
      const w = this.ctx.world;
      this.stats.textContent = `${TEXT.fps} ${this.fps}  ·  ${TEXT.squads} ${w.squads.length}  ·  ${TEXT.units} ${w.members.length}`;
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
