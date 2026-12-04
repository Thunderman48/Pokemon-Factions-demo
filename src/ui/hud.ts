// The in-game HUD. Every part is built once here; the layout (src/ui/layouts.ts and layouts/*.css) only
// places, shows or hides the parts, the way each reference RTS arranges them (README → "Layouts and menus"):
// - menu bar: MENU (Warcraft III's F10 menu) and the debug button, which open the Settings window;
// - resources: Berries, Stones, Mega Stones, upkeep and captured points (wiki Economy);
// - tier badge and match clock; hero icons (Warcraft III); party strip (own layout); idle-worker button (StarCraft II);
// - console: minimap, selection panel, portrait, held item and passive, and the 4 × 3 command card.
// Skin: Pokémon menu boxes and the battle HP bar (src/style.css, src/ui/skins/). Icons are pixel art drawn in code.
import { KITS, TEST_PARTY } from '../data/kits';
import { CONFIG } from '../config';
import type { Controls } from '../input/controls';
import type { Building } from '../sim/map';
import { PLAYER } from '../sim/scene';
import type { Squad } from '../sim/world';
import type { View, ViewCtx } from '../views/View';
import { arcRole, CARD_SLOTS, cardFor, PROD_TABS, productionTab, type Card, type Cmd, type ProdTab, type Selection } from './commandCards';
import { layout } from './layouts';
import { el, hpBar, img, shield } from './dom';
import { icon } from './icons';
import { Minimap } from './minimap';
import type { Settings } from './settings';
import { TEXT } from './strings';
import { Tooltip } from './tooltip';

/** Offsets for the Halo Wars ring (around the click) and the Pokémon Unite thumb arc (around the bottom-right
 *  corner): the main button in the corner, skills and Evolve on the inner arc, the rest on outer arcs. */
function arcPositions(card: Card) {
  const shown = card.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  const out: ({ rx: number; ry: number; ux: number; uy: number; us: number; role: string } | null)[] = card.map(() => null);
  const n = shown.length;
  const R = n <= 8 ? 92 : 118;
  shown.forEach((i, k) => {
    const a = (-90 + (k * 360) / n) * (Math.PI / 180);
    out[i] = { rx: Math.cos(a) * R, ry: Math.sin(a) * R, ux: 0, uy: 0, us: 46, role: 'outer' };
  });
  let main = shown.find((i) => arcRole(card[i]!) === 'main');
  if (main === undefined) main = shown[0];
  if (main !== undefined) Object.assign(out[main]!, { ux: 0, uy: 0, us: 84, role: 'main' });
  // the rest fill quarter-circle arcs around the main button, skills / Evolve / Mega first (bigger buttons),
  // then the other orders; each arc holds as many as fit without touching, then the next arc starts further out
  const rest = shown.filter((i) => i !== main);
  rest.sort((a, b) => (arcRole(card[a]!) === 'inner' ? 0 : 1) - (arcRole(card[b]!) === 'inner' ? 0 : 1));
  const sizeOf = (i: number) => (arcRole(card[i]!) === 'inner' ? 58 : 46);
  for (let k = 0, r = rest.length ? 50 + sizeOf(rest[0]) / 2 + 22 : 0; k < rest.length;) {
    const size = sizeOf(rest[k]);
    const cap = Math.max(1, Math.floor(((Math.PI / 2) * r) / (size + 8)));
    const arc = rest.slice(k, k + cap);
    arc.forEach((i, j) => {
      const a = (180 + ((j + 0.5) * 90) / arc.length) * (Math.PI / 180);
      Object.assign(out[i]!, { ux: Math.cos(a) * r, uy: Math.sin(a) * r, us: sizeOf(i), role: arcRole(card[i]!) === 'inner' ? 'inner' : 'outer' });
    });
    k += arc.length;
    r += Math.max(...arc.map(sizeOf)) + 10;
  }
  return out;
}

const buildingKey = (b: Building) => (b.kind === 'altar' ? `altar${b.variant}` : b.kind);

export class Hud {
  readonly minimap: Minimap;
  /** Set by main: a picture of a building in the current art style, or null if it can't be drawn. */
  buildingPortrait: (b: Building) => string | null = () => null;

  private console: HTMLDivElement;
  private selPanel: HTMLDivElement;
  private portraitBox: HTMLDivElement;
  private itemsBox: HTMLDivElement;
  private cardEl: HTMLDivElement;
  private slots: HTMLButtonElement[] = [];
  private tooltip = new Tooltip();
  private hint: HTMLDivElement;
  private deselect: HTMLButtonElement;
  private help: HTMLDivElement;
  private status: HTMLDivElement;
  private tierEl: HTMLSpanElement;
  private clockEl: HTMLSpanElement;
  private heroBtns: { btn: HTMLButtonElement; tier: number; name: string }[] = [];
  private partyCells: { btn: HTMLButtonElement; species: string | null; tier: number; count: HTMLSpanElement }[] = [];
  private idleBtn: HTMLButtonElement;
  private idleCount: HTMLSpanElement;
  private idleNext = 0;
  // squad cards (Company of Heroes / Total War): one card per player squad
  private squadCards: HTMLDivElement;
  private cardsSig = '';
  // Command & Conquer side bar: production tabs
  private prodTabs = new Map<ProdTab, HTMLButtonElement>();
  private prodGrid: HTMLDivElement;
  private prodTab: ProdTab = 'pokemon';
  private prodSig = '';
  // Halo Wars radial menu
  private radialAt: { x: number; y: number; t: number } | null = null;
  private ctxHint: HTMLDivElement;

  private card: Card = [];
  private subs: string[] = [];
  private selSig = '';
  private cardSig = '';
  private panelSig = '';
  private clock = 0;
  private frames = 0;
  private fpsAcc = 0;
  private slowAcc = 1;

  constructor(root: HTMLElement, private ctx: ViewCtx, private settings: Settings, private controls: Controls, private getView: () => View | null) {
    // decorative strip behind the top parts (Warcraft III and Age of Empires II top bars)
    root.appendChild(el('div', 'topbar'));

    // ---------- menu bar ----------
    const topLeft = el('div', 'top-left');
    const menuBtn = el('button', 'box menu-btn', TEXT.menu);
    menuBtn.title = TEXT.menuLong;
    menuBtn.addEventListener('click', () => settings.open('display', { inGame: true }));
    const debugBtn = el('button', 'box debug-btn');
    debugBtn.title = TEXT.debugLong;
    debugBtn.appendChild(img(icon('wrench'), 'debug-icon'));
    debugBtn.addEventListener('click', () => settings.open('test', { testOnly: true, inGame: true }));
    topLeft.append(menuBtn, debugBtn);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F10' && document.body.dataset.screen === 'game') { e.preventDefault(); if (settings.isOpen) settings.close(); else menuBtn.click(); }
    });

    // ---------- tier and clock ----------
    const topCenter = el('div', 'box top-center');
    this.tierEl = el('span', 'tier-badge');
    this.tierEl.title = TEXT.tierLong;
    const clock = el('span', 'clock');
    clock.title = TEXT.clockLong;
    this.clockEl = el('span', 'clock-val', '00:00');
    clock.append(img(icon('clock'), 'res-icon'), this.clockEl);
    topCenter.append(this.tierEl, clock);

    // ---------- resources, upkeep, points, help ----------
    const res = el('div', 'box resources');
    const resItem = (ic: string, title: string, cls = '') => {
      const r = el('span', `res ${cls}`.trim());
      r.title = title;
      r.append(img(icon(ic), 'res-icon'), el('span', 'res-val', '0'));
      res.appendChild(r);
    };
    resItem('berry', `${TEXT.berries}: ${TEXT.resourcesNote}`);
    resItem('stone', `${TEXT.stones}: ${TEXT.resourcesNote}`);
    resItem('mega', `${TEXT.megaStones}: ${TEXT.resourcesNote}`);
    resItem('upkeep', TEXT.upkeepLong, 'extra');
    resItem('point', TEXT.pointsLong, 'extra');
    const helpBtn = el('button', 'box help-btn', TEXT.help);
    this.help = el('div', 'box help');
    this.help.style.display = 'none';
    helpBtn.addEventListener('click', () => {
      const open = this.help.style.display === 'none';
      this.help.style.display = open ? 'block' : 'none';
      if (open) {
        this.help.innerHTML = '';
        for (const l of this.controls.touchUsed ? TEXT.helpTouch : TEXT.helpPc) this.help.appendChild(el('div', '', l));
      }
    });
    const topRight = el('div', 'top-right');
    topRight.append(res, helpBtn);

    // ---------- hero icons (Warcraft III, top-left column) ----------
    const heroes = el('div', 'heroes');
    for (const p of TEST_PARTY.filter((q) => q.kind === 'sub' || q.kind === 'legend')) {
      const name = TEXT.pokeNames[p.species!] ?? p.species!;
      const b = el('button', 'box hero-btn');
      b.append(img(icon('hero'), 'hero-icon'), el('span', 'hero-name', name), img(icon('lock'), 'over-lock'));
      this.heroBtns.push({ btn: b, tier: p.tier, name });
      heroes.appendChild(b);
    }

    // ---------- party strip (own layout): the 10 party slots ----------
    const party = el('div', 'box party-strip');
    for (const p of TEST_PARTY) {
      const b = el('button', `party-slot ${p.kind}`);
      const sp = p.species ? ctx.sprites[p.species] : null;
      if (sp?.portrait) b.appendChild(img(sp.portrait, 'party-slot-icon'));
      else if (p.species) b.appendChild(img(icon('hero'), 'party-slot-icon pixel'));
      const count = el('span', 'party-slot-count');
      const label = el('span', 'party-slot-info');
      const pname = p.species ? (ctx.sprites[p.species]?.name ?? TEXT.pokeNames[p.species] ?? p.species) : TEXT.partySlot[p.kind];
      label.append(el('span', 'party-slot-name', pname), el('span', 'party-slot-kind', TEXT.partySlot[p.kind]));
      b.append(label, count, img(icon('lock'), 'over-lock'));
      if (p.species) b.addEventListener('click', () => this.selectSpecies(p.species!));
      this.partyCells.push({ btn: b, species: p.species, tier: p.tier, count });
      party.appendChild(b);
    }

    // ---------- idle workers (StarCraft II) ----------
    this.idleBtn = el('button', 'box idle-btn');
    this.idleBtn.title = TEXT.idleLong;
    const worker = TEST_PARTY.find((p) => p.kind === 'worker')!.species!;
    const wsp = ctx.sprites[worker];
    if (wsp?.portrait) this.idleBtn.appendChild(img(wsp.portrait, 'idle-icon'));
    this.idleCount = el('span', 'idle-count', '0');
    this.idleBtn.appendChild(this.idleCount);
    this.idleBtn.addEventListener('click', () => this.selectIdleWorker());

    this.status = el('div', 'box status');
    this.status.style.display = 'none';
    this.hint = el('div', 'box target-hint');
    this.hint.style.display = 'none';

    // ---------- squad cards (Company of Heroes / Dawn of War II, Total War) ----------
    this.squadCards = el('div', 'squad-cards');

    // ---------- production side bar (Command & Conquer) ----------
    const prod = el('div', 'box prod-panel');
    const tabs = el('div', 'prod-tabs');
    for (const t of PROD_TABS) {
      const b = el('button', 'prod-tab', TEXT.prodTabs[t]);
      b.addEventListener('click', () => { this.prodTab = t; this.prodSig = ''; });
      this.prodTabs.set(t, b);
      tabs.appendChild(b);
    }
    this.prodGrid = el('div', 'prod-grid');
    this.prodGrid.addEventListener('wheel', (e) => e.stopPropagation());
    prod.append(tabs, this.prodGrid);
    const sidebarBg = el('div', 'sidebar-bg');
    this.ctxHint = el('div', 'box ctx-hint');

    // ---------- console ----------
    this.console = el('div', 'console');
    this.console.dataset.inset = '';
    const mm = el('div', 'box minimap-box');
    this.minimap = new Minimap(ctx, getView);
    mm.appendChild(this.minimap.el);
    this.selPanel = el('div', 'box selection');
    this.portraitBox = el('div', 'box portrait-box');
    this.itemsBox = el('div', 'box items-box');
    this.cardEl = el('div', 'box card');
    for (let i = 0; i < CARD_SLOTS; i++) {
      const b = el('button', 'slot');
      // the tap that opened the radial ring can land on a ring button once the ring is moved onto the screen
      b.addEventListener('click', () => { if (this.radialAt && performance.now() - this.radialAt.t < 350) return; this.press(i); });
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && this.card[i]) this.showTip(this.card[i]!, false); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.tooltip.hide(); });
      this.slots.push(b);
      this.cardEl.appendChild(b);
    }
    this.console.append(mm, this.selPanel, this.portraitBox, this.itemsBox, this.cardEl);

    this.deselect = el('button', 'box deselect', TEXT.deselect);
    this.deselect.addEventListener('click', () => this.clearSelection());

    root.append(sidebarBg, topLeft, topCenter, topRight, this.help, heroes, party, this.idleBtn, this.status, this.hint, this.squadCards, prod, this.console, this.ctxHint, this.tooltip.el, this.deselect);
    shield(sidebarBg, topLeft, topCenter, topRight, this.help, heroes, party, this.idleBtn, this.squadCards, prod, this.console, this.tooltip.el, this.deselect);

    // keep the camera centred on the part of the screen the layout's bottom block leaves free
    const inset = () => this.measureInset();
    const ro = new ResizeObserver(inset);
    ro.observe(this.console);
    ro.observe(this.squadCards);
    window.addEventListener('layoutchange', () => { this.cardSig = ''; this.closeRadial(); requestAnimationFrame(inset); });
    // Halo Wars: right click (or a second tap) on your own squad or building opens the ring of orders
    controls.onContext = (sx, sy, touch) => this.contextAt(sx, sy, touch);
    // a click on the map closes the ring
    window.addEventListener('pointerdown', (e) => { if (this.radialAt && !this.cardEl.contains(e.target as Node)) this.closeRadial(); }, true);
    window.addEventListener('resize', inset);
    inset();

    // Esc closes an open sub-card first (StarCraft's Build menu), before it cancels targeting
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || document.body.dataset.screen !== 'game') return;
      if (this.radialAt && !this.subs.length) { this.closeRadial(); e.stopImmediatePropagation(); return; }
      if (!this.subs.length) return;
      this.subs.pop();
      this.tooltip.hide();
      e.stopImmediatePropagation();
    }, true);
  }

  private measureInset() {
    // the bottom block: every visible HUD part that sits on the bottom edge (strip, floating panels or cards)
    let h = 0;
    const H = window.innerHeight, W = window.innerWidth;
    for (const e of document.querySelectorAll<HTMLElement>('#hud .console, #hud .console > *, #hud .squad-cards')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < H - 24 || r.width > W * 0.9 && e !== this.console) continue;
      if (r.height > H * 0.6) continue; // side bars are not a bottom block
      h = Math.max(h, H - r.top);
    }
    this.ctx.viewInsetBottom = h;
    document.documentElement.style.setProperty('--inset', `${Math.round(h)}px`);
  }

  setStatus(text: string | null) {
    this.status.style.display = text ? 'block' : 'none';
    if (text) this.status.textContent = text;
  }

  /** Called when a match starts. */
  resetClock() { this.clock = 0; }

  refresh() {
    this.settings.refresh();
    this.cardSig = '';
    this.panelSig = '';
    this.slowAcc = 1;
  }

  private selection(): Selection {
    const w = this.ctx.world;
    const b = w.selectedBuilding;
    if (b) return { kind: 'building', building: b, player: b.team === PLAYER };
    const squads = [...w.selected];
    return squads.length ? { kind: 'squads', squads } : { kind: 'none' };
  }

  private clearSelection() {
    this.ctx.world.selected.clear();
    this.ctx.world.selectedBuilding = null;
  }

  private selectSpecies(species: string) {
    const w = this.ctx.world;
    const mine = w.squads.filter((s) => s.team === PLAYER && s.species === species);
    if (!mine.length) return;
    w.selectedBuilding = null;
    w.selected.clear();
    for (const s of mine) w.selected.add(s);
  }

  private idleWorkers(): Squad[] {
    return this.ctx.world.squads.filter((s) => s.team === PLAYER && KITS[s.species]?.cls === 'worker' && !s.order);
  }

  private selectIdleWorker() {
    const idle = this.idleWorkers();
    if (!idle.length) return;
    const s = idle[this.idleNext++ % idle.length];
    const w = this.ctx.world;
    w.selectedBuilding = null;
    w.selected.clear();
    w.selected.add(s);
    this.getView()?.setCenter(s.x, s.y);
  }

  // ---------------- command card ----------------

  private showTip(c: Cmd, touch: boolean) {
    this.tooltip.show(c, !c.wired && !c.sub && c.id !== 'back', touch);
  }

  private press(i: number) {
    const c = this.card[i];
    if (!c) return;
    const touch = this.controls.touchUsed;
    if (c.lock) { this.showTip(c, true); return; }
    if (c.id === 'back') { this.subs.pop(); this.tooltip.hide(); return; }
    if (c.sub) { this.subs.push(c.sub); this.tooltip.hide(); return; }
    if (c.wired === 'stop') { this.controls.stopSelected(); this.closeRadial(); return; }
    if (c.wired) { this.controls.setTargeting(this.controls.targeting === c.wired ? null : c.wired); this.closeRadial(); return; }
    // not built yet: say so (on touch there is no hover, so the tap shows the tooltip)
    this.showTip(c, true);
    if (!touch) this.slots[i].classList.add('nope');
    setTimeout(() => this.slots[i].classList.remove('nope'), 300);
  }

  private drawCard() {
    const pos = arcPositions(this.card);
    this.card.forEach((c, i) => {
      // ring (Halo Wars) and thumb-arc (Pokémon Unite) offsets; the other layouts ignore them
      const st = this.slots[i].style, p = pos[i];
      if (p) {
        st.setProperty('--rx-o', `${p.rx}px`); st.setProperty('--ry-o', `${p.ry}px`);
        st.setProperty('--ux', `${p.ux}px`); st.setProperty('--uy', `${p.uy}px`); st.setProperty('--us', `${p.us}px`);
        this.slots[i].dataset.arc = p.role;
      } else delete this.slots[i].dataset.arc;
      const b = this.slots[i];
      b.innerHTML = '';
      b.className = 'slot';
      b.disabled = !c;
      b.removeAttribute('title');
      delete b.dataset.cmd;
      if (!c) { b.classList.add('empty'); return; }
      const poke = c.icon.startsWith('poke:') ? this.ctx.sprites[c.icon.slice(5)]?.portrait : null;
      b.appendChild(img(poke ?? icon(c.icon), poke ? 'slot-icon portrait-icon' : 'slot-icon'));
      if (c.key && c.key.length === 1) b.appendChild(el('span', 'slot-key', c.key));
      b.appendChild(el('span', 'slot-name', c.name));
      if (c.lock) { b.classList.add('locked'); b.appendChild(img(icon('lock'), 'over-lock')); }
      else if (!c.wired && !c.sub && c.id !== 'back') b.classList.add('unwired');
      if (c.sub) b.classList.add('has-sub');
      b.dataset.cmd = c.id;
    });
  }

  // ---------------- per-frame update ----------------

  update(dt: number) {
    const inGame = document.body.dataset.screen === 'game';
    if (inGame && !this.settings.isOpen) this.clock += dt;
    this.frames++;
    this.fpsAcc += dt;
    if (this.fpsAcc >= 0.5) {
      const w = this.ctx.world;
      this.settings.setStats(`${TEXT.fps} ${Math.round(this.frames / this.fpsAcc)}  ·  ${TEXT.squads} ${w.squads.length}  ·  ${TEXT.units} ${w.members.length}`);
      this.frames = 0;
      this.fpsAcc = 0;
    }
    this.minimap.update(dt);

    const sel = this.selection();
    const selSig = sel.kind === 'squads' ? `s${sel.squads.map((s) => s.id).join(',')}` : sel.kind === 'building' ? `b${sel.building.id}` : 'n';
    if (selSig !== this.selSig) {
      this.selSig = selSig;
      this.subs = [];
      this.tooltip.hide();
      this.deselect.style.display = sel.kind !== 'none' && this.controls.touchUsed ? 'block' : 'none';
    }
    const sub = this.subs[this.subs.length - 1] ?? null;
    const lead = sel.kind === 'squads' ? sel.squads[0].species : sel.kind === 'building' ? `${sel.building.id}` : '';
    const cardSig = `${sel.kind}|${lead}|${sub}|${this.ctx.tier}`;
    if (cardSig !== this.cardSig) {
      this.cardSig = cardSig;
      this.card = cardFor(sel, sub, this.ctx.tier);
      this.drawCard();
      this.cardEl.classList.toggle('sub-open', !!sub);
    }
    const t = this.controls.targeting;
    for (const b of this.slots) b.classList.toggle('active', !!t && b.dataset.cmd === t);
    this.hint.style.display = t ? 'block' : 'none';
    if (t) this.hint.textContent = TEXT.targetHint[t];

    this.slowAcc += dt;
    if (this.slowAcc >= 0.25) {
      this.slowAcc = 0;
      this.drawPanel(sel);
      this.updateTop();
      this.drawSquadCards();
      this.drawProd();
    }
    if (this.radialAt && sel.kind === 'none') this.closeRadial();
  }

  // ---------------- squad cards ----------------

  private drawSquadCards() {
    const box = this.squadCards;
    if (box.offsetParent === null && getComputedStyle(box).display === 'none') return;
    const w = this.ctx.world;
    const mine = w.squads.filter((s) => s.team === PLAYER);
    const max = 24;
    const sig = mine.slice(0, max).map((s) => `${s.id}:${s.hp}:${s.members.length}:${w.selected.has(s) ? 1 : 0}:${s.order?.type ?? ''}`).join('|');
    if (sig === this.cardsSig) return;
    this.cardsSig = sig;
    box.innerHTML = '';
    for (const s of mine.slice(0, max)) {
      const sp = this.ctx.sprites[s.species];
      const kit = KITS[s.species];
      const card = el('button', `box squad-card${w.selected.has(s) ? ' sel' : ''}`);
      card.title = `${sp.name} · ${TEXT.classes[kit?.cls ?? 'none']} · ${TEXT.squadInfo(s.members.length)}`;
      if (sp.portrait) card.appendChild(img(sp.portrait, 'sc-portrait'));
      const info = el('div', 'sc-info');
      info.append(el('span', 'sc-name', sp.name), hpBar(s.hp, false));
      const max2 = CONFIG.units.squadSize[s.species] ?? s.members.length;
      const pips = el('div', 'pips');
      for (let k = 0; k < max2; k++) pips.appendChild(el('span', k < s.members.length ? 'pip on' : 'pip'));
      info.appendChild(pips);
      card.appendChild(info);
      if (s.order) card.appendChild(el('span', 'sc-order', TEXT.orders[s.order.type] ?? ''));
      // Company of Heroes: click selects the squad, Shift+click adds, double click centres the camera on it
      card.addEventListener('click', (e) => {
        w.selectedBuilding = null;
        if (e.shiftKey) { if (w.selected.has(s)) w.selected.delete(s); else w.selected.add(s); }
        else { w.selected.clear(); w.selected.add(s); }
        this.cardsSig = '';
      });
      card.addEventListener('dblclick', () => this.getView()?.setCenter(s.x, s.y));
      box.appendChild(card);
    }
    if (mine.length > max) box.appendChild(el('div', 'party-more', TEXT.more(mine.length - max)));
  }

  // ---------------- Command & Conquer production side bar ----------------

  private drawProd() {
    const sig = `${this.prodTab}|${this.ctx.tier}`;
    if (sig === this.prodSig) return;
    this.prodSig = sig;
    for (const [t, b] of this.prodTabs) b.classList.toggle('active', t === this.prodTab);
    this.prodGrid.innerHTML = '';
    for (const c of productionTab(this.prodTab, this.ctx.tier)) {
      const b = el('button', `prod-btn${c.lock ? ' locked' : ''}`);
      const poke = c.icon.startsWith('poke:') ? this.ctx.sprites[c.icon.slice(5)]?.portrait : null;
      b.append(img(poke ?? icon(c.icon), poke ? 'prod-icon portrait-icon' : 'prod-icon'), el('span', 'prod-name', c.name));
      if (c.lock) b.appendChild(img(icon('lock'), 'over-lock'));
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.showTip(c, false); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.tooltip.hide(); });
      b.addEventListener('click', () => this.showTip(c, true));
      this.prodGrid.appendChild(b);
    }
  }

  // ---------------- Halo Wars radial menu ----------------

  /** Right click / second tap on your own squad or building: open the ring there (Halo Wars layout only). */
  private contextAt(sx: number, sy: number, touch: boolean): boolean {
    if (layout() !== 'halo') return false;
    const v = this.getView();
    if (!v) return false;
    const w = this.ctx.world;
    const sq = v.pickSquad(sx, sy);
    if (sq && sq.team === PLAYER) {
      if (touch && !w.selected.has(sq)) return false; // first tap selects
      if (!w.selected.has(sq)) { w.selectedBuilding = null; w.selected.clear(); w.selected.add(sq); }
      this.openRadial(sx, sy);
      return true;
    }
    if (sq) return false;
    const b = v.pickBuilding(sx, sy);
    if (b && b.team === PLAYER && (!touch || w.selectedBuilding === b) && !w.selected.size) {
      w.selectedBuilding = b;
      this.openRadial(sx, sy);
      return true;
    }
    return false;
  }

  private openRadial(x: number, y: number) {
    this.radialAt = { x, y, t: performance.now() };
    this.subs = [];
    const m = 110; // keep the ring on screen
    const cx = Math.max(m, Math.min(window.innerWidth - m, x)), cy = Math.max(m, Math.min(window.innerHeight - m, y));
    this.cardEl.style.setProperty('--rx', `${cx}px`);
    this.cardEl.style.setProperty('--ry', `${cy}px`);
    document.body.classList.add('radial-open');
  }

  private closeRadial() {
    if (!this.radialAt) return;
    this.radialAt = null;
    document.body.classList.remove('radial-open');
    this.tooltip.hide();
  }

  private updateTop() {
    const tier = this.ctx.tier;
    this.tierEl.textContent = TEXT.tierBadge(tier);
    const s = Math.floor(this.clock);
    this.clockEl.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    for (const h of this.heroBtns) {
      const locked = tier < h.tier;
      h.btn.classList.toggle('locked', locked);
      h.btn.title = locked ? TEXT.heroLocked(h.name, h.tier) : TEXT.heroUntrained(h.name);
    }
    const mine = this.ctx.world.squads.filter((q) => q.team === PLAYER);
    for (const p of this.partyCells) {
      const n = p.species ? mine.filter((q) => q.species === p.species).length : 0;
      const locked = !p.species || tier < p.tier;
      p.btn.classList.toggle('locked', locked);
      p.btn.classList.toggle('alive', n > 0);
      p.count.textContent = n ? `${n}` : '';
      const sq = p.species ? mine.filter((q) => q.species === p.species) : [];
      p.btn.style.setProperty('--hp', `${sq.length ? Math.round((sq.reduce((a, q) => a + q.hp, 0) / sq.length) * 100) : 0}%`);
      const name = p.species ? (this.ctx.sprites[p.species]?.name ?? TEXT.pokeNames[p.species] ?? p.species) : '';
      const kind = TEXT.partySlot[TEST_PARTY[this.partyCells.indexOf(p)].kind];
      p.btn.title = !p.species ? `${kind}: ${TEXT.partyEmpty}` : tier < p.tier ? `${kind}: ${TEXT.heroLocked(name, p.tier)}` : `${kind}: ${name}. ${TEXT.partyAlive(n)}`;
    }
    this.ctxHint.textContent = this.controls.touchUsed ? TEXT.radialHintTouch : TEXT.radialHint;
    const idle = this.idleWorkers().length;
    this.idleCount.textContent = `${idle}`;
    this.idleBtn.classList.toggle('none', idle === 0);
  }

  // ---------------- selection panel, portrait, item and passive ----------------

  private drawPanel(sel: Selection) {
    const sig = sel.kind === 'squads'
      ? sel.squads.map((s) => `${s.id}:${s.order?.type ?? 'idle'}:${s.hp}:${s.members.length}`).join('|')
      : sel.kind === 'building' ? `b${sel.building.id}:${this.ctx.construction}:${this.ctx.tier}:${this.ctx.packId}` : 'none';
    if (sig === this.panelSig) return;
    this.panelSig = sig;
    const p = this.selPanel;
    p.innerHTML = '';
    p.className = 'box selection';
    this.portraitBox.innerHTML = '';
    this.itemsBox.innerHTML = '';
    this.console.dataset.sel = sel.kind === 'squads' && sel.squads.length > 1 ? 'many' : sel.kind;
    if (sel.kind === 'none') { p.appendChild(el('div', 'sel-empty', TEXT.noSelection)); return; }
    if (sel.kind === 'building') { this.drawBuilding(sel.building, sel.player); return; }
    if (sel.squads.length === 1) { this.drawSquad(sel.squads[0]); return; }
    p.classList.add('many');
    const grid = el('div', 'party');
    const max = 12;
    for (const s of sel.squads.slice(0, max)) {
      const sp = this.ctx.sprites[s.species];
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
    if (sel.squads.length > max) grid.appendChild(el('div', 'party-more', TEXT.more(sel.squads.length - max)));
    p.appendChild(grid);
  }

  private drawSquad(s: Squad) {
    const sp = this.ctx.sprites[s.species];
    const kit = KITS[s.species];
    const enemy = s.team !== PLAYER;
    if (sp.portrait) this.portraitBox.appendChild(img(sp.portrait, 'portrait'));
    const info = el('div', 'sel-info');
    const name = el('div', 'sel-name', sp.name);
    if (enemy) name.appendChild(el('span', 'sel-tag enemy', TEXT.enemy));
    const cls = TEXT.classes[kit?.cls ?? 'none'];
    info.append(name, el('div', 'sel-sub', `${cls} · ${TEXT.squadInfo(s.members.length)}`), hpBar(s.hp, true));
    // member pips: how many of the squad's Pokémon are alive (Reinforce brings the rest back)
    const max = CONFIG.units.squadSize[s.species] ?? s.members.length;
    if (max > 1) {
      const pips = el('div', 'pips');
      pips.title = TEXT.membersLong;
      for (let k = 0; k < max; k++) pips.appendChild(el('span', k < s.members.length ? 'pip on' : 'pip'));
      pips.appendChild(el('span', 'pip-text', TEXT.members(s.members.length, max)));
      info.appendChild(pips);
    }
    if (kit?.cls === 'worker') {
      const st = hpBar(1, true, TEXT.stamina, 'stamina');
      st.title = TEXT.staminaLong;
      info.appendChild(st);
    }
    info.appendChild(el('div', 'sel-order', TEXT.orders[s.order?.type ?? 'idle']));
    // held item and passive: a row in the panel, and Warcraft III's inventory spot in that layout
    const passive = kit ? TEXT.passiveNames[kit.passive] : null;
    const row = el('div', 'sel-slots');
    const itemL = el('span', 'slot-pill');
    itemL.title = TEXT.itemLong;
    itemL.append(el('span', 'slots-label', TEXT.item), el('span', '', TEXT.itemNone));
    row.appendChild(itemL);
    if (passive) {
      const pl = el('span', 'slot-pill');
      pl.title = passive[1];
      pl.append(el('span', 'slots-label', TEXT.passive), el('span', '', passive[0]));
      row.appendChild(pl);
    }
    info.appendChild(row);
    this.selPanel.appendChild(info);

    const item = el('div', 'inv-cell empty');
    item.title = `${TEXT.item}: ${TEXT.itemNone}. ${TEXT.itemLong}`;
    item.appendChild(el('span', 'inv-label', TEXT.item));
    const pas = el('div', 'inv-cell');
    pas.title = passive ? `${passive[0]}: ${passive[1]}` : '';
    pas.append(el('span', 'inv-label', TEXT.passive), el('span', 'inv-name', passive?.[0] ?? '—'));
    this.itemsBox.append(item, pas);
  }

  private drawBuilding(b: Building, player: boolean) {
    const key = buildingKey(b);
    const pic = this.buildingPortrait(b);
    this.portraitBox.appendChild(img(pic ?? icon(`b:${key}`), pic ? 'portrait building-pic' : 'portrait pixel'));
    const info = el('div', 'sel-info');
    const name = el('div', 'sel-name', TEXT.buildings[key] ?? key);
    if (!player) name.appendChild(el('span', 'sel-tag enemy', TEXT.enemy));
    info.appendChild(name);
    const sub = [player ? TEXT.yours : TEXT.enemy];
    if (b.kind === 'command') sub.push(TEXT.tierBadge(player ? this.ctx.tier : b.tier));
    info.appendChild(el('div', 'sel-sub', sub.join(' · ')));
    info.appendChild(hpBar(1, true));
    if (b.construction || (player && this.ctx.construction)) {
      const c = el('div', 'build-bar');
      c.appendChild(el('span', '', TEXT.underConstruction));
      info.appendChild(c);
    }
    if (player && TEXT.occupancy[key]) info.appendChild(el('div', 'sel-order', TEXT.occupancy[key]));
    info.appendChild(el('div', 'sel-desc', TEXT.buildingDesc[key] ?? ''));
    this.selPanel.appendChild(info);
  }
}
