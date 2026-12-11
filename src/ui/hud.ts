// The in-game HUD. Every part is built once here; the layout (src/ui/layouts.ts and layouts/*.css) only
// places, shows or hides the parts, the way each reference RTS arranges them (README → "Layouts and menus"):
// - menu bar: MENU (Warcraft III's F10 menu) and the debug button, which open the Settings window;
// - resources: Berries, Stones, Mega Stones, upkeep and captured points (wiki Economy);
// - tier badge and match clock; party strip (Party Bar layout); idle-worker button (StarCraft II);
// - console: minimap, selection panel, portrait and the 4 × 3 command card.
// Skin: Pokémon menu boxes and the battle HP bar (src/style.css, src/ui/skins/). Icons are pixel art drawn in code.
import { CONFIG } from '../config';
import { DATA } from '../data';
import type { Controls } from '../input/controls';
import type { Building } from '../sim/map';
import type { Squad } from '../sim/world';
import type { View, ViewCtx } from '../views/View';
import { CARD_SLOTS, cardFor, type Card, type Cmd, type Selection } from './commandCards';
import { el, hpBar, img, shield } from './dom';
import { icon } from './icons';
import { Minimap } from './minimap';
import type { Settings } from './settings';
import { pokeName, TEXT } from './strings';
import { Tooltip } from './tooltip';

const buildingKey = (b: Building) => (b.kind === 'altar' ? `altar${b.variant}` : b.kind);

export class Hud {
  readonly minimap: Minimap;
  /** Set by main: a picture of a building in the current art style, or null if it can't be drawn. */
  buildingPortrait: (b: Building) => string | null = () => null;

  private console: HTMLDivElement;
  private selPanel: HTMLDivElement;
  private portraitBox: HTMLDivElement;
  private cardEl: HTMLDivElement;
  private slots: HTMLButtonElement[] = [];
  private tooltip = new Tooltip();
  private hint: HTMLDivElement;
  private deselect: HTMLButtonElement;
  private help: HTMLDivElement;
  private status: HTMLDivElement;
  private tierEl: HTMLSpanElement;
  private clockEl: HTMLSpanElement;
  private partyCells: { btn: HTMLButtonElement; species: string | null; tier: number; count: HTMLSpanElement }[] = [];
  private idleBtn: HTMLButtonElement;
  private idleCount: HTMLSpanElement;
  private idleNext = 0;

  private card: Card = [];
  private subs: string[] = [];
  private selSig = '';
  private cardSig = '';
  private panelSig = '';
  private clock = 0;
  private frames = 0;
  private fpsAcc = 0;
  private slowAcc = 1;
  private resVals: HTMLSpanElement[] = [];
  private groupBars: HTMLDivElement[];
  /** Removes the window listeners when the HUD is rebuilt (language change). */
  private ac = new AbortController();
  private ro: ResizeObserver;
  private root: HTMLElement;

  constructor(root: HTMLElement, private ctx: ViewCtx, private settings: Settings, private controls: Controls, private getView: () => View | null) {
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
    const signal = this.ac.signal;
    this.root = root;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F10' && document.body.dataset.screen === 'game') { e.preventDefault(); if (settings.isOpen) settings.close(); else menuBtn.click(); }
    }, { signal });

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
      const v = el('span', 'res-val', '0');
      r.append(img(icon(ic), 'res-icon'), v);
      res.appendChild(r);
      return v;
    };
    // Berries, Stones and Mega Stones show the local side's stock in the match (set in the sandbox for now)
    this.resVals = [
      resItem('berry', `${TEXT.berries}: ${TEXT.resourcesNote}`),
      resItem('stone', `${TEXT.stones}: ${TEXT.resourcesNote}`),
      resItem('mega', `${TEXT.megaStones}: ${TEXT.resourcesNote}`),
    ];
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

    // ---------- party strip (own layout): the 10 party slots ----------
    const party = el('div', 'box party-strip');
    for (const p of DATA.party) {
      const b = el('button', `party-slot ${p.kind}`);
      const sp = p.species ? ctx.sprites[p.species] : null;
      if (sp?.portrait) b.appendChild(img(sp.portrait, 'party-slot-icon'));
      else if (p.species) b.appendChild(img(icon('hero'), 'party-slot-icon pixel'));
      const count = el('span', 'party-slot-count');
      const label = el('span', 'party-slot-info');
      const pname = p.species ? pokeName(p.species) : TEXT.partySlot[p.kind];
      label.append(el('span', 'party-slot-name', pname), el('span', 'party-slot-kind', TEXT.partySlot[p.kind]));
      b.append(label, count, img(icon('lock'), 'over-lock'));
      if (p.species) b.addEventListener('click', () => this.selectSpecies(p.species!));
      this.partyCells.push({ btn: b, species: p.species, tier: p.tier, count });
      party.appendChild(b);
    }

    // ---------- idle workers (StarCraft II) ----------
    this.idleBtn = el('button', 'box idle-btn');
    this.idleBtn.title = TEXT.idleLong;
    const worker = DATA.party.find((p) => p.kind === 'worker')!.species!;
    const wsp = ctx.sprites[worker];
    if (wsp?.portrait) this.idleBtn.appendChild(img(wsp.portrait, 'idle-icon'));
    this.idleCount = el('span', 'idle-count', '0');
    this.idleBtn.appendChild(this.idleCount);
    this.idleBtn.addEventListener('click', () => this.selectIdleWorker());

    // ---------- control groups (StarCraft II's group tabs above the console; rows in the Party Bar) ----------
    this.groupBars = [el('div', 'box group-bar sc'), el('div', 'group-bar party-groups')];
    for (const bar of this.groupBars)
      for (let g = 1; g <= 9; g++) {
        const b = el('button', 'group-btn');
        b.title = TEXT.groupLong(g);
        b.append(el('span', 'group-num', `${g}`), img('', 'group-icon'), el('span', 'group-count', ''));
        // tap or click selects (twice quickly jumps the camera); a long press saves the selection (touch)
        let timer = 0, saved = false;
        b.addEventListener('pointerdown', () => { saved = false; timer = window.setTimeout(() => { saved = true; this.controls.group(g, 'save'); navigator.vibrate?.(15); }, CONFIG.input.longPressMs); });
        const cancel = () => clearTimeout(timer);
        b.addEventListener('pointerup', cancel);
        b.addEventListener('pointerleave', cancel);
        b.addEventListener('click', (e) => { if (saved) return; this.controls.group(g, e.ctrlKey || e.metaKey ? 'save' : e.shiftKey ? 'add' : 'select'); });
        bar.appendChild(b);
      }
    party.appendChild(this.groupBars[1]);

    this.status = el('div', 'box status');
    this.status.style.display = 'none';
    this.hint = el('div', 'box target-hint');
    this.hint.style.display = 'none';

    // ---------- console ----------
    this.console = el('div', 'console');
    this.console.dataset.inset = '';
    const mm = el('div', 'box minimap-box');
    this.minimap = new Minimap(ctx, getView);
    mm.appendChild(this.minimap.el);
    this.selPanel = el('div', 'box selection');
    this.portraitBox = el('div', 'box portrait-box');
    this.cardEl = el('div', 'box card');
    for (let i = 0; i < CARD_SLOTS; i++) {
      const b = el('button', 'slot');
      b.addEventListener('click', () => this.press(i));
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && this.card[i]) this.showTip(this.card[i]!, false); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.tooltip.hide(); });
      this.slots.push(b);
      this.cardEl.appendChild(b);
    }
    this.console.append(mm, this.selPanel, this.portraitBox, this.cardEl);

    this.deselect = el('button', 'box deselect', TEXT.deselect);
    this.deselect.addEventListener('click', () => this.clearSelection());

    root.append(topLeft, topCenter, topRight, this.help, party, this.idleBtn, this.groupBars[0], this.status, this.hint, this.console, this.tooltip.el, this.deselect);
    shield(topLeft, topCenter, topRight, this.help, party, this.idleBtn, this.groupBars[0], this.console, this.tooltip.el, this.deselect);

    // keep the camera centred on the part of the screen the layout's bottom block leaves free
    const inset = () => this.measureInset();
    this.ro = new ResizeObserver(inset);
    this.ro.observe(this.console);
    window.addEventListener('layoutchange', () => { this.cardSig = ''; requestAnimationFrame(inset); }, { signal });
    window.addEventListener('resize', inset, { signal });
    inset();

    // Esc closes an open sub-card first (StarCraft's Build menu), before it cancels targeting
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || document.body.dataset.screen !== 'game') return;
      if (!this.subs.length) return;
      this.subs.pop();
      this.tooltip.hide();
      e.stopImmediatePropagation();
    }, { capture: true, signal });
  }

  /** Removes the HUD (it is rebuilt when the language changes). */
  dispose() {
    this.ac.abort();
    this.ro.disconnect();
    this.root.innerHTML = '';
  }

  /** Match clock, kept across a rebuild. */
  get clockSeconds() { return this.clock; }
  set clockSeconds(v: number) { this.clock = v; }

  private measureInset() {
    // the bottom block: every visible HUD part that sits on the bottom edge (strip or floating panels)
    // measured from the HUD's own bottom edge (it sits inside the safe area, above the home-indicator strip)
    let h = 0;
    const root = this.root.getBoundingClientRect();
    const H = root.bottom, W = root.width;
    for (const e of document.querySelectorAll<HTMLElement>('#hud .console, #hud .console > *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < H - 24 || r.width > W * 0.9 && e !== this.console) continue;
      if (r.height > root.height * 0.6) continue; // side bars are not a bottom block
      h = Math.max(h, H - r.top);
    }
    // the camera centre sits in the middle of the map area above the console (and above the safe strip)
    const gameH = document.getElementById('game')?.clientHeight ?? window.innerHeight;
    this.ctx.viewInsetBottom = h + Math.max(0, gameH - H);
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
    const sel = this.ctx.sel;
    const b = sel.building;
    if (b) return { kind: 'building', building: b, player: b.team === this.ctx.localTeam };
    const squads = sel.squads(this.ctx.world);
    return squads.length ? { kind: 'squads', squads } : { kind: 'none' };
  }

  private clearSelection() {
    this.ctx.sel.clear();
  }

  private selectSpecies(species: string) {
    const mine = this.ctx.world.squads.filter((s) => s.team === this.ctx.localTeam && s.species === species);
    if (!mine.length) return;
    this.ctx.sel.set(mine);
  }

  private idleWorkers(): Squad[] {
    return this.ctx.world.squads.filter((s) => s.team === this.ctx.localTeam && DATA.species[s.species]?.class === 'worker' && !s.order);
  }

  private selectIdleWorker() {
    const idle = this.idleWorkers();
    if (!idle.length) return;
    const s = idle[this.idleNext++ % idle.length];
    this.ctx.sel.set([s]);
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
    if (c.wired === 'stop') { this.controls.stopSelected(); return; }
    if (c.wired === 'hold') { this.controls.holdSelected(); return; }
    if (c.wired === 'reinforce') { this.controls.reinforceSelected(); return; }
    if (c.wired) { this.controls.setTargeting(this.controls.targeting === c.wired ? null : c.wired); return; }
    // not built yet: say so (on touch there is no hover, so the tap shows the tooltip)
    this.showTip(c, true);
    if (!touch) this.slots[i].classList.add('nope');
    setTimeout(() => this.slots[i].classList.remove('nope'), 300);
  }

  private drawCard() {
    this.card.forEach((c, i) => {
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
    // Reinforce shows when it's working (owner, 2026-12-09): lit while the repeat is on, pulsing while healing
    const squads = sel.kind === 'squads' ? sel.squads : [];
    const repeat = squads.some((q) => q.reinforceToggle), healing = squads.some((q) => this.ctx.world.healing(q));
    for (const b of this.slots) {
      b.classList.toggle('active', (!!t && b.dataset.cmd === t) || (b.dataset.cmd === 'reinforce' && repeat));
      if (b.dataset.cmd === 'reinforce') b.classList.toggle('healing', healing);
    }
    this.hint.style.display = t ? 'block' : 'none';
    if (t) this.hint.textContent = TEXT.targetHint[t];

    this.slowAcc += dt;
    if (this.slowAcc >= 0.25) {
      this.slowAcc = 0;
      this.drawPanel(sel);
      this.updateTop();
      this.updateGroups();
      const res = this.ctx.world.teams[this.ctx.localTeam]?.res;
      if (res) this.resVals.forEach((v, k) => { const t = String(res[k]); if (v.textContent !== t) v.textContent = t; });
    }
  }

  /** Group buttons: the first squad's portrait and how many squads, dim when empty. */
  private updateGroups() {
    const sel = this.ctx.sel, w = this.ctx.world;
    for (const bar of this.groupBars)
      bar.querySelectorAll<HTMLButtonElement>('.group-btn').forEach((b, k) => {
        const ids = sel.groups[k + 1].filter((id) => w.squadById.has(id));
        const first = ids.length ? w.squadById.get(ids[0])! : null;
        b.classList.toggle('empty', !first);
        const icon = b.querySelector<HTMLImageElement>('.group-icon')!;
        const src = first ? this.ctx.sprites[first.species]?.portrait ?? '' : '';
        if (icon.getAttribute('src') !== src) { if (src) icon.src = src; else icon.removeAttribute('src'); }
        b.querySelector('.group-count')!.textContent = ids.length > 1 ? `${ids.length}` : '';
      });
  }

  private updateTop() {
    const tier = this.ctx.tier;
    this.tierEl.textContent = TEXT.tierBadge(tier);
    const s = Math.floor(this.clock);
    this.clockEl.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const mine = this.ctx.world.squads.filter((q) => q.team === this.ctx.localTeam);
    for (const p of this.partyCells) {
      const n = p.species ? mine.filter((q) => q.species === p.species).length : 0;
      const locked = !p.species || tier < p.tier;
      p.btn.classList.toggle('locked', locked);
      p.btn.classList.toggle('alive', n > 0);
      p.count.textContent = n ? `${n}` : '';
      const sq = p.species ? mine.filter((q) => q.species === p.species) : [];
      p.btn.style.setProperty('--hp', `${sq.length ? Math.round((sq.reduce((a, q) => a + q.hp / q.maxHp, 0) / sq.length) * 100) : 0}%`);
      const name = p.species ? pokeName(p.species) : '';
      const kind = TEXT.partySlot[DATA.party[this.partyCells.indexOf(p)].kind];
      p.btn.title = !p.species ? `${kind}: ${TEXT.partyEmpty}` : tier < p.tier ? `${kind}: ${TEXT.heroLocked(name, p.tier)}` : `${kind}: ${name}. ${TEXT.partyAlive(n)}`;
    }
    const idle = this.idleWorkers().length;
    this.idleCount.textContent = `${idle}`;
    this.idleBtn.classList.toggle('none', idle === 0);
  }

  // ---------------- selection panel and portrait ----------------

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
      cell.title = `${pokeName(s.species)} (${s.members.length})`;
      if (sp.portrait) cell.appendChild(img(sp.portrait, 'party-icon'));
      cell.append(el('span', 'party-count', `${s.members.length}`), hpBar(s.hp / s.maxHp, false));
      // StarCraft: click selects just that squad, Shift+click drops it from the selection
      cell.addEventListener('click', (e) => {
        if (e.shiftKey) this.ctx.sel.remove(s);
        else this.ctx.sel.set([s]);
      });
      grid.appendChild(cell);
    }
    if (sel.squads.length > max) grid.appendChild(el('div', 'party-more', TEXT.more(sel.squads.length - max)));
    p.appendChild(grid);
  }

  private drawSquad(s: Squad) {
    const sp = this.ctx.sprites[s.species];
    const sp0 = DATA.species[s.species];
    const kit = sp0 ? { cls: sp0.class, passive: sp0.kit?.passive ?? '' } : null;
    const enemy = s.team !== this.ctx.localTeam;
    if (sp.portrait) this.portraitBox.appendChild(img(sp.portrait, 'portrait'));
    const info = el('div', 'sel-info');
    const name = el('div', 'sel-name', pokeName(s.species));
    if (enemy) name.appendChild(el('span', 'sel-tag enemy', TEXT.enemy));
    const cls = TEXT.classes[kit?.cls ?? 'none'];
    info.append(name, el('div', 'sel-sub', `${cls} · ${TEXT.squadInfo(s.members.length)}`), hpBar(s.hp / s.maxHp, true));
    // member pips: how many of the squad's Pokémon are alive (Reinforce brings the rest back)
    const max = s.slots.length;
    if (max > 1) {
      const pips = el('div', 'pips');
      pips.title = TEXT.membersLong;
      // big squads (the Dev Mode trial of 15 or 20) show the count only
      if (max <= DATA.engine.pipsMaxMembers) for (let k = 0; k < max; k++) pips.appendChild(el('span', k < s.members.length ? 'pip on' : 'pip'));
      pips.appendChild(el('span', 'pip-text', TEXT.members(s.members.length, max)));
      info.appendChild(pips);
    }
    if (kit?.cls === 'worker') {
      const st = hpBar(1, true, TEXT.stamina, 'stamina');
      st.title = TEXT.staminaLong;
      info.appendChild(st);
    }
    info.appendChild(el('div', 'sel-order', TEXT.orders[s.order?.type ?? 'idle']));
    // held item and passive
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
