// The Settings window: Warcraft III's tabbed Options window, drawn like the Pokémon OPTIONS screen
// (a label on the left, the choices on the right, the chosen one marked with ▶).
// Opened from the in-game MENU button, from the main menu, and (Test tab only) from the debug button.
import { GPU_PACKS, hasPack, PACK_IDS } from '../packs';
import type { PackId } from '../packs/types';
import type { ViewCtx } from '../views/View';
import type { SceneId } from '../sim/scene';
import { TEST_MAP_SIZES } from '../sim/testMapGen';
import { el, shield } from './dom';
import { language, LANGS, TEXT, type Lang } from './strings';
import { applyUiStyle, UI_STYLES, uiStyle } from './uiStyles';
import { dmgSize, setDmgSize, setVfxStyleId, VFX_STYLE_IDS, vfxStyleId } from '../vfx/settings';

export interface SettingsActions {
  setPack(p: PackId): void;
  setConstruction(c: boolean): void;
  setDamaged(d: boolean): void;
  setScene(s: SceneId): void;
  setSeason(s: 'summer' | 'autumn'): void;
  setTiltShift(on: boolean): void;
  /** Change the language (the menus and HUD are rebuilt in it). */
  setLanguage(l: Lang): void;
  toggleFog(): void;
  spawn(): void;
  /** Run the big-map benchmark on the current map. */
  benchmark(): void;
  /** Leave the match and go back to the title screen. */
  quitToTitle(): void;
  /** Called after any choice, so the rest of the page can update. */
  changed(): void;
}

const TILT_KEY = 'pokemon-factions.tiltShift';
/** The Tilt-shift choice is remembered on this device (default on). */
export function loadTiltShift(): boolean {
  try { return localStorage.getItem(TILT_KEY) !== 'off'; } catch { return true; }
}
export function saveTiltShift(on: boolean) {
  try { localStorage.setItem(TILT_KEY, on ? 'on' : 'off'); } catch { /* storage blocked */ }
}

const DMG_KEY = 'pokemon-factions.damageNumbers';
type DmgMode = 'off' | 'merged' | 'perHit';
/** Damage numbers: off by default (owner, 2026-12-07); the choice is remembered on this device. */
export function loadDmgNumbers(): DmgMode {
  try { const v = localStorage.getItem(DMG_KEY); if (v === 'merged' || v === 'perHit') return v; } catch { /* storage blocked */ }
  return 'off';
}
export function saveDmgNumbers(v: DmgMode) {
  try { localStorage.setItem(DMG_KEY, v); } catch { /* storage blocked */ }
}

/** Window, visible area, safe areas (from a probe element), pixel ratio, game area and orientation. */
function screenInfo(): string {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:var(--safe-t) var(--safe-r) var(--safe-b) var(--safe-l)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const safe = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map((v) => Math.round(parseFloat(v) || 0));
  probe.remove();
  const vv = window.visualViewport;
  const g = document.getElementById('game');
  return TEXT.screenInfo({
    win: `${window.innerWidth}×${window.innerHeight}`,
    visible: vv ? `${Math.round(vv.width)}×${Math.round(vv.height)}` : '-',
    safe: safe.join(' '),
    dpr: `${window.devicePixelRatio}`,
    game: g ? `${g.clientWidth}×${g.clientHeight}` : '-',
    landscape: window.innerWidth > window.innerHeight,
  });
}

export type SettingsTab = 'display' | 'test' | 'about';
const TABS: SettingsTab[] = ['display', 'test', 'about'];

export class Settings {
  readonly el: HTMLDivElement;
  private win: HTMLDivElement;
  private title: HTMLDivElement;
  private tabBar: HTMLDivElement;
  private tabBtns = new Map<SettingsTab, HTMLButtonElement>();
  private pages = new Map<SettingsTab, HTMLDivElement>();
  private quitBtn: HTMLButtonElement;
  private actives: (() => void)[] = [];
  private stats: HTMLDivElement;
  /** Extra rows other modules add to the Display tab (the layout picker). */
  readonly displayPage: HTMLDivElement;
  private ac = new AbortController();
  private openOpts: { tab: SettingsTab; testOnly?: boolean; inGame?: boolean } = { tab: 'display' };

  constructor(private ctx: ViewCtx, private actions: SettingsActions) {
    this.el = el('div', 'modal');
    this.el.style.display = 'none';
    this.win = el('div', 'box settings');
    this.title = el('div', 'win-title', TEXT.settings);
    this.tabBar = el('div', 'tabs');
    for (const t of TABS) {
      const b = el('button', 'tab', TEXT.settingsTabs[t]);
      b.addEventListener('click', () => this.show(t));
      this.tabBtns.set(t, b);
      this.tabBar.appendChild(b);
    }
    this.win.append(this.title, this.tabBar);
    for (const t of TABS) {
      const p = el('div', 'tab-page');
      this.pages.set(t, p);
      this.win.appendChild(p);
    }
    this.displayPage = this.pages.get('display')!;
    this.stats = el('div', 'stats');
    this.buildDisplay();
    this.buildTest();
    this.buildAbout();

    const foot = el('div', 'win-foot');
    this.quitBtn = el('button', 'box btn', TEXT.quitToTitle);
    this.quitBtn.addEventListener('click', () => { this.close(); actions.quitToTitle(); });
    const close = el('button', 'box btn', TEXT.close);
    close.addEventListener('click', () => this.close());
    foot.append(this.quitBtn, close);
    this.win.appendChild(foot);
    this.el.appendChild(this.win);
    // a click outside the window closes it, like a Pokémon menu's B button
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.close(); });
    shield(this.el);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.isOpen) { this.close(); e.stopImmediatePropagation(); } }, { capture: true, signal: this.ac.signal });
    this.win.addEventListener('wheel', (e) => e.stopPropagation());
  }

  get isOpen() { return this.el.style.display !== 'none'; }

  /** Open on a tab. `testOnly` (the debug button) shows just the Test tab; `inGame` adds Quit to title. */
  open(tab: SettingsTab = 'display', opts: { testOnly?: boolean; inGame?: boolean } = {}) {
    this.openOpts = { tab, ...opts };
    this.el.style.display = 'flex';
    this.win.classList.toggle('test-only', !!opts.testOnly);
    this.title.textContent = opts.testOnly ? TEXT.testOptions : TEXT.settings;
    this.tabBar.style.display = opts.testOnly ? 'none' : '';
    this.quitBtn.style.display = opts.inGame && !opts.testOnly ? '' : 'none';
    this.show(opts.testOnly ? 'test' : tab);
  }

  close() { this.el.style.display = 'none'; }

  /** How the window was last opened (so a rebuilt window can reopen the same way). */
  get lastOpen() { return this.openOpts; }

  /** Removes the window (it is rebuilt when the language changes). */
  dispose() { this.ac.abort(); this.el.remove(); }

  private show(t: SettingsTab) {
    for (const [k, b] of this.tabBtns) b.classList.toggle('active', k === t);
    for (const [k, p] of this.pages) p.style.display = k === t ? '' : 'none';
    this.refresh();
  }

  setStats(text: string) { this.stats.textContent = text; }

  /** A Pokémon OPTIONS row: label, then choices. */
  row(page: HTMLElement, label: string) {
    const r = el('div', 'row');
    r.appendChild(el('span', 'label', label));
    page.appendChild(r);
    return r;
  }

  /** One choice in a row; `isActive` marks it with ▶ on every refresh. */
  opt(r: HTMLElement, text: string, on: () => void, isActive?: () => boolean, title?: string, enabled?: () => boolean) {
    const b = el('button', 'opt', text);
    if (title) b.title = title;
    b.addEventListener('click', () => { on(); this.actions.changed(); this.refresh(); });
    r.appendChild(b);
    this.actives.push(() => {
      const on = enabled ? enabled() : true;
      b.disabled = !on;
      b.classList.toggle('soon', !on);
      b.classList.toggle('active', on && !!isActive?.());
    });
    return b;
  }

  private buildDisplay() {
    const p = this.pages.get('display')!;
    const ctx = this.ctx, a = this.actions;
    const rl = this.row(p, TEXT.language);
    for (const l of LANGS) this.opt(rl, TEXT.languages[l], () => a.setLanguage(l), () => language() === l, TEXT.languageLong);
    const rui = this.row(p, TEXT.ui);
    for (const u of UI_STYLES) this.opt(rui, TEXT.uiStyles[u], () => applyUiStyle(u), () => uiStyle() === u, TEXT.uiStylesLong[u]);
    const ra = this.row(p, TEXT.art);
    for (const id of PACK_IDS) this.opt(ra, TEXT.packs[id], () => a.setPack(id), () => ctx.packId === id, TEXT.packLong[id], () => hasPack(id));
    const rs = this.row(p, TEXT.season);
    for (const s of ['summer', 'autumn'] as const)
      this.opt(rs, TEXT.seasons[s], () => a.setSeason(s), () => ctx.season === s, TEXT.seasonNote, () => GPU_PACKS.has(ctx.packId));
    // combat effects style (owner, 2026-12-08: PMD style by default), remembered on this device
    const rv = this.row(p, TEXT.vfx);
    for (const v of VFX_STYLE_IDS) this.opt(rv, TEXT.vfxStyles[v], () => setVfxStyleId(v), () => vfxStyleId() === v, TEXT.vfxLong);
    const rd = this.row(p, TEXT.dmgNumbers);
    for (const v of ['off', 'merged', 'perHit'] as const)
      this.opt(rd, TEXT.dmgNumberModes[v], () => { ctx.dmgNumbers = v; saveDmgNumbers(v); }, () => ctx.dmgNumbers === v, TEXT.dmgNumbersLong);
    const rds = this.row(p, TEXT.dmgSize);
    for (const v of ['small', 'medium'] as const) this.opt(rds, TEXT.dmgSizes[v], () => setDmgSize(v), () => dmgSize() === v);
    const rt = this.row(p, TEXT.tiltShift);
    for (const on of [true, false])
      this.opt(rt, on ? TEXT.on : TEXT.off, () => a.setTiltShift(on), () => ctx.tiltShift === on, TEXT.tiltShiftNote, () => ctx.packId === 'miniature');
  }

  private buildTest() {
    const p = this.pages.get('test')!;
    const ctx = this.ctx, a = this.actions;
    const rb = this.row(p, TEXT.build);
    this.opt(rb, TEXT.finished, () => { a.setConstruction(false); a.setDamaged(false); }, () => !ctx.construction && !ctx.damaged);
    this.opt(rb, TEXT.damaged, () => a.setDamaged(true), () => ctx.damaged, TEXT.damagedLong);
    this.opt(rb, TEXT.construction, () => a.setConstruction(true), () => ctx.construction);
    const rs = this.row(p, TEXT.scene);
    this.opt(rs, TEXT.sceneMap, () => a.setScene('map'), () => ctx.scene === 'map');
    this.opt(rs, TEXT.sceneGallery, () => a.setScene('gallery'), () => ctx.scene === 'gallery');
    // generated maps for measuring big maps (a measuring tool, not real maps)
    const rg = this.row(p, TEXT.testMap);
    this.opt(rg, TEXT.testMapSmall, () => a.setScene('map'), () => ctx.scene === 'map', TEXT.testMapLong);
    for (const n of TEST_MAP_SIZES) this.opt(rg, `${n}`, () => a.setScene(`gen${n}`), () => ctx.scene === `gen${n}`, TEXT.testMapLong);
    const rf = this.row(p, TEXT.fog);
    this.opt(rf, TEXT.on, () => { if (!ctx.fog.enabled) a.toggleFog(); }, () => ctx.fog.enabled);
    this.opt(rf, TEXT.off, () => { if (ctx.fog.enabled) a.toggleFog(); }, () => !ctx.fog.enabled);
    const rsp = this.row(p, TEXT.stress);
    const spawn = el('button', 'opt spawn', TEXT.spawn);
    spawn.addEventListener('click', () => a.spawn());
    rsp.appendChild(spawn);
    const rbm = this.row(p, TEXT.benchmark);
    const bench = el('button', 'opt spawn', TEXT.benchRun);
    bench.title = TEXT.benchLong;
    bench.addEventListener('click', () => { this.close(); a.benchmark(); });
    rbm.appendChild(bench);
    // what the browser reports about the screen (owner, 2026-12-08: for a screenshot if the iPad is cut off)
    const rsc = this.row(p, TEXT.screen);
    const info = el('span', 'opt plain screen-info');
    rsc.appendChild(info);
    this.actives.push(() => { info.textContent = screenInfo(); });
    p.appendChild(this.stats);
  }

  private buildAbout() {
    const p = this.pages.get('about')!;
    const rv = this.row(p, TEXT.version);
    rv.appendChild(el('span', 'opt plain', TEXT.versionNow));
    for (const line of TEXT.aboutLines) p.appendChild(el('div', 'about-line', line));
  }

  refresh() {
    for (const f of this.actives) f();
  }
}
