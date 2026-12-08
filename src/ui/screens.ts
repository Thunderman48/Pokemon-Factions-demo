// The screens before a match: title → main menu → lobby → game.
// Structure from StarCraft / Warcraft III (main menu: single player, multiplayer, options, credits; a
// custom-game lobby with player slots, faction, team colour, a map preview and Start); look from the
// Pokémon games (title screen with PRESS START over a moving scene, a start-menu list with a ▶ cursor and
// a help line in a message box at the bottom). References in README → "Layouts and menus".
import credits from '../../CREDITS.md?raw';
import { PACK_IDS, hasPack } from '../packs';
import type { PackId } from '../packs/types';
import { TEAM_COLORS } from '../views/rings';
import type { ViewCtx } from '../views/View';
import { el, img, shield } from './dom';
import { icon } from './icons';
import { drawMapPreview } from './minimap';
import { pokeName, TEXT } from './strings';
import { applyUiStyle, UI_STYLES, uiStyle } from './uiStyles';
import { wordmark } from './wordmark';
import './screens.css';

export type Screen = 'title' | 'menu' | 'lobby' | 'game';
export type Mode = 'solo' | 'multi' | 'sandbox' | 'dev';

export interface ScreenHooks {
  /** Game state, once loading is done. */
  ctx(): ViewCtx | null;
  setPack(p: PackId): void;
  openSettings(): void;
  startGame(mode: Mode): void;
  /** Extra lobby rows (the layout picker). */
  lobbyRows?(page: HTMLElement, refresh: () => void): void;
}

const MENU: { id: Exclude<Mode, 'dev'> | 'settings' | 'credits' }[] = [
  { id: 'solo' }, { id: 'multi' }, { id: 'sandbox' }, { id: 'settings' }, { id: 'credits' },
];

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export class Screens {
  readonly el: HTMLDivElement;
  private title: HTMLDivElement;
  private menu: HTMLDivElement;
  private lobby: HTMLDivElement;
  private credits: HTMLDivElement;
  private press: HTMLDivElement;
  private menuItems: HTMLButtonElement[] = [];
  private menuHelp: HTMLDivElement;
  private cursor = 0;
  private ready = false;
  private mode: Exclude<Mode, 'dev'> = 'solo';
  private lobbyTitle: HTMLDivElement;
  private p2: HTMLDivElement;
  private mapCanvas: HTMLCanvasElement;
  private mapDrawn = false;
  private startBtn: HTMLButtonElement;
  private multiNote: HTMLDivElement;
  private refreshers: (() => void)[] = [];
  private difficulty = 1;
  current: Screen = 'title';
  private ac = new AbortController();

  constructor(private hooks: ScreenHooks) {
    this.el = el('div', 'screens');
    // ---------- title ----------
    this.title = el('div', 'scr scr-title');
    const logo = img('', 'wordmark');
    void wordmark(TEXT.gameName).then((u) => { logo.src = u; for (const l of this.el.querySelectorAll<HTMLImageElement>('.wordmark')) l.src = u; });
    this.press = el('div', 'press', matchMedia('(pointer: coarse)').matches ? TEXT.tapToStart : TEXT.pressStart);
    this.press.style.visibility = 'hidden';
    const loading = document.getElementById('loading');
    const foot = el('div', 'title-foot', TEXT.titleFoot);
    this.title.append(logo, el('div', 'title-sub', TEXT.titleSub), this.press);
    if (loading) this.title.appendChild(loading);
    this.title.appendChild(foot);
    // Dev Mode: the sandbox plus the DEV tab with the owner's open choices (small button, bottom right)
    const devBtn = el('button', 'box btn dev-btn', TEXT.devButton);
    devBtn.title = TEXT.devButtonLong;
    devBtn.addEventListener('click', (e) => { e.stopPropagation(); if (this.ready) hooks.startGame('dev'); });
    this.title.appendChild(devBtn);
    this.title.addEventListener('click', () => { if (this.ready) this.show('menu'); });

    // ---------- main menu: a Pokémon start-menu list + a help message box ----------
    this.menu = el('div', 'scr scr-menu');
    const menuLogo = img('', 'wordmark small');
    const list = el('div', 'box menu-list');
    MENU.forEach((m, k) => {
      const b = el('button', 'menu-item', TEXT.mainMenu[m.id]);
      b.addEventListener('pointerenter', () => this.focus(k));
      b.addEventListener('click', () => { this.focus(k); this.choose(); });
      list.appendChild(b);
      this.menuItems.push(b);
    });
    this.menuHelp = el('div', 'box menu-help');
    this.menu.append(menuLogo, list, this.menuHelp);

    // ---------- credits ----------
    this.credits = el('div', 'scr scr-credits');
    const cbox = el('div', 'box credits-box');
    cbox.append(el('div', 'win-title', TEXT.creditsTitle));
    for (const line of TEXT.creditsIntro) cbox.appendChild(el('p', 'credits-line', line));
    const table = el('div', 'credits-table');
    for (const [poke, artists] of parseCredits(credits)) {
      const r = el('div', 'credits-row');
      r.append(el('span', 'credits-poke', pokeName(poke.toLowerCase())), el('span', 'credits-artists', artists.join(', ')));
      table.appendChild(r);
    }
    cbox.appendChild(table);
    const back = el('button', 'box btn', TEXT.back);
    back.addEventListener('click', () => this.show('menu'));
    cbox.appendChild(el('div', 'win-foot')).appendChild(back);
    this.credits.appendChild(cbox);

    // ---------- lobby (WC3 / SC2 custom game) ----------
    this.lobby = el('div', 'scr scr-lobby');
    this.lobbyTitle = el('div', 'box lobby-head');
    const grid = el('div', 'lobby-grid');
    const players = el('div', 'box lobby-players');
    players.appendChild(el('div', 'win-title', TEXT.lobby.players));
    players.appendChild(this.playerRow(0, TEXT.lobby.you));
    this.p2 = el('div', 'lobby-p2');
    players.appendChild(this.p2);
    const mapBox = el('div', 'box lobby-map');
    mapBox.appendChild(el('div', 'win-title', TEXT.lobby.map));
    this.mapCanvas = el('canvas', 'map-preview');
    this.mapCanvas.width = this.mapCanvas.height = 160;
    mapBox.append(this.mapCanvas, el('div', 'map-name', TEXT.lobby.mapName), el('div', 'map-desc', TEXT.lobby.mapDesc));
    const opts = el('div', 'box lobby-opts');
    opts.appendChild(el('div', 'win-title', TEXT.lobby.options));
    hooks.lobbyRows?.(opts, () => this.refreshOpts());
    const rui = this.row(opts, TEXT.ui);
    for (const u of UI_STYLES) this.choice(rui, TEXT.uiStyles[u], () => applyUiStyle(u), () => uiStyle() === u, TEXT.uiStylesLong[u]);
    const ra = this.row(opts, TEXT.art);
    for (const p of PACK_IDS) this.choice(ra, TEXT.packs[p], () => hooks.setPack(p), () => hooks.ctx()?.packId === p, TEXT.packLong[p], () => hasPack(p));
    grid.append(players, mapBox, opts);
    const lfoot = el('div', 'lobby-foot');
    const lback = el('button', 'box btn', TEXT.back);
    lback.addEventListener('click', () => this.show('menu'));
    const party = el('button', 'box btn locked-btn');
    party.append(img(icon('lock'), 'btn-lock'), document.createTextNode(TEXT.lobby.party));
    party.disabled = true;
    party.title = TEXT.lobby.partyLong;
    this.multiNote = el('div', 'multi-note', TEXT.lobby.multiNote);
    this.startBtn = el('button', 'box btn start-btn', TEXT.lobby.start);
    this.startBtn.addEventListener('click', () => { if (this.canStart()) hooks.startGame(this.mode); });
    lfoot.append(lback, party, this.multiNote, this.startBtn);
    this.lobby.append(this.lobbyTitle, grid, lfoot);

    this.el.append(this.title, this.menu, this.credits, this.lobby);
    shield(this.el);
    this.el.addEventListener('wheel', (e) => e.stopPropagation());
    window.addEventListener('keydown', this.onKey, { signal: this.ac.signal });
    this.focus(0);
  }

  /** Removes the screens (they are rebuilt when the language changes); the loading box is handed back to the page. */
  dispose() {
    this.ac.abort();
    const l = document.getElementById('loading');
    if (l) document.body.appendChild(l);
    this.el.remove();
  }

  /** Which screen and lobby mode are showing, so a rebuilt copy can show the same. */
  get state() { return { screen: this.current, credits: this.credits.style.display !== 'none', mode: this.mode, ready: this.ready }; }
  restore(st: { screen: Screen; credits: boolean; mode: Exclude<Mode, 'dev'>; ready: boolean }) {
    if (st.ready) this.setReady();
    if (st.screen === 'lobby') this.openLobby(st.mode);
    else this.show(st.credits ? 'credits' : st.screen);
  }

  /** Loading finished: PRESS START can be used and the lobby can draw its map. */
  setReady() {
    this.ready = true;
    this.press.style.visibility = 'visible';
    const l = document.getElementById('loading');
    if (l) l.style.display = 'none';
    this.refreshOpts();
  }

  show(s: Screen | 'credits') {
    this.current = s === 'credits' ? 'menu' : s;
    document.body.dataset.screen = s === 'credits' ? 'menu' : s;
    this.title.style.display = s === 'title' ? '' : 'none';
    this.menu.style.display = s === 'menu' ? '' : 'none';
    this.credits.style.display = s === 'credits' ? '' : 'none';
    this.lobby.style.display = s === 'lobby' ? '' : 'none';
    this.el.style.display = s === 'game' ? 'none' : '';
    if (s === 'lobby') this.refreshOpts();
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.current === 'game' || document.querySelector('.modal[style*="flex"]')) return;
    const k = e.key;
    if (this.current === 'title' && this.ready && (k === 'Enter' || k === ' ' || k === 'z' || k === 'Z')) { this.show('menu'); e.preventDefault(); return; }
    if (this.current === 'menu' && this.credits.style.display === 'none') {
      if (k === 'ArrowDown') { this.focus((this.cursor + 1) % MENU.length); e.preventDefault(); }
      else if (k === 'ArrowUp') { this.focus((this.cursor + MENU.length - 1) % MENU.length); e.preventDefault(); }
      else if (k === 'Enter' || k === ' ' || k === 'z' || k === 'Z') { this.choose(); e.preventDefault(); }
      else if (k === 'Escape' || k === 'x' || k === 'X') this.show('title');
    } else if (this.credits.style.display !== 'none' && (k === 'Escape' || k === 'x' || k === 'X')) this.show('menu');
    else if (this.current === 'lobby') {
      if (k === 'Escape') this.show('menu');
      else if (k === 'Enter' && this.canStart()) this.hooks.startGame(this.mode);
    }
  };

  private focus(k: number) {
    this.cursor = k;
    this.menuItems.forEach((b, i) => b.classList.toggle('active', i === k));
    this.menuHelp.textContent = TEXT.mainMenuHelp[MENU[k].id];
  }

  private choose() {
    const id = MENU[this.cursor].id;
    if (id === 'settings') this.hooks.openSettings();
    else if (id === 'credits') this.show('credits');
    else this.openLobby(id);
  }

  private openLobby(mode: Exclude<Mode, 'dev'>) {
    this.mode = mode;
    this.lobbyTitle.textContent = TEXT.mainMenu[mode];
    this.p2.innerHTML = '';
    if (mode === 'solo') {
      this.p2.appendChild(this.playerRow(1, TEXT.lobby.computer));
      const r = this.row(this.p2, TEXT.lobby.difficulty);
      TEXT.lobby.difficulties.forEach((d, k) => this.choice(r, d, () => { this.difficulty = k; }, () => this.difficulty === k, TEXT.lobby.aiNote));
      this.p2.appendChild(el('div', 'lobby-note', TEXT.lobby.aiNote));
    } else if (mode === 'multi') {
      const r = this.playerRow(1, TEXT.lobby.open);
      r.classList.add('open-slot');
      this.p2.appendChild(r);
      this.p2.appendChild(el('div', 'lobby-note', TEXT.lobby.multiNote));
    } else {
      this.p2.appendChild(el('div', 'lobby-note', TEXT.lobby.sandboxNote));
    }
    this.multiNote.style.display = mode === 'multi' ? '' : 'none';
    this.show('lobby');
  }

  private canStart() { return this.ready && this.mode !== 'multi'; }

  /** One player slot: team colour, name, faction (Normal; Fire and Bug locked until the owner says), team. */
  private playerRow(team: number, name: string) {
    const r = el('div', 'player-row');
    const sw = el('span', 'swatch');
    sw.style.background = hex(TEAM_COLORS[team]);
    r.append(sw, el('span', 'player-name', name));
    const f = el('span', 'factions');
    for (const fac of ['normal', 'fire', 'bug'] as const) {
      const b = el('button', 'opt', TEXT.factions[fac]);
      if (fac === 'normal') b.classList.add('active');
      else { b.disabled = true; b.classList.add('soon'); b.title = TEXT.lobby.factionLocked; }
      f.appendChild(b);
    }
    r.append(f, el('span', 'player-team', TEXT.lobby.team(team + 1)));
    return r;
  }

  private row(page: HTMLElement, label: string) {
    const r = el('div', 'row');
    r.appendChild(el('span', 'label', label));
    page.appendChild(r);
    return r;
  }

  private choice(r: HTMLElement, text: string, on: () => void, isActive: () => boolean, title?: string, enabled?: () => boolean) {
    const b = el('button', 'opt', text);
    if (title) b.title = title;
    b.addEventListener('click', () => { on(); this.refreshOpts(); });
    r.appendChild(b);
    this.refreshers.push(() => {
      const ok = enabled ? enabled() : true;
      b.disabled = !ok;
      b.classList.toggle('soon', !ok);
      b.classList.toggle('active', ok && isActive());
    });
  }

  refreshOpts() {
    for (const f of this.refreshers) f();
    this.startBtn.disabled = !this.canStart();
    this.startBtn.textContent = this.ready ? TEXT.lobby.start : TEXT.loading;
    const ctx = this.hooks.ctx();
    if (ctx && !this.mapDrawn) this.mapDrawn = drawMapPreview(this.mapCanvas, ctx);
  }

  /** Art was rebuilt (new style): redraw the map preview. */
  artChanged() { this.mapDrawn = false; this.refreshOpts(); }
}

/** Pokémon → artists, from the CREDITS.md sprite table. */
function parseCredits(md: string): [string, string[]][] {
  const out = new Map<string, Set<string>>();
  for (const line of md.split('\n')) {
    const c = line.split('|').map((s) => s.trim());
    if (c.length < 6 || c[1] === 'Pokémon' || c[1].startsWith('---')) continue;
    const artist = c[4].replace(/\s*\(http[^)]*\)/, '');
    if (!out.has(c[1])) out.set(c[1], new Set());
    out.get(c[1])!.add(artist);
  }
  return [...out].map(([k, v]) => [k, [...v]]);
}
