// On-screen controls: art pack, building look, Command Center tier, construction, tile size, scene,
// fog, spawn, FPS, selection, minimap.
// Layout follows an RTS: options top-left, stats top-right, minimap bottom-left, selection bottom-centre.
import { CONFIG } from '../config';
import { GPU_PACKS, hasPack, PACK_IDS, palettesFor, type PaletteId } from '../packs';
import { PALETTES } from '../packs/palettes';
import type { BuildingLook, PackId } from '../packs/types';
import type { Controls } from '../input/controls';
import type { ViewCtx } from '../views/View';
import { Minimap } from './minimap';
import { TEXT } from './strings';

export interface HudActions {
  setPack(p: PackId): void;
  setTileSize(t: number): void;
  setLook(l: BuildingLook): void;
  setTier(t: number): void;
  setConstruction(c: boolean): void;
  setScene(s: 'map' | 'gallery'): void;
  setSeason(s: 'summer' | 'autumn'): void;
  setPalette(p: PaletteId): void;
  toggleFog(): void;
  spawn(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class Hud {
  private tileBtns = new Map<number, HTMLButtonElement>();
  private lookBtns = new Map<string, HTMLButtonElement>();
  private packBtns = new Map<string, HTMLButtonElement>();
  private tierBtns = new Map<number, HTMLButtonElement>();
  private buildBtns = new Map<string, HTMLButtonElement>();
  private sceneBtns = new Map<string, HTMLButtonElement>();
  private seasonBtns = new Map<string, HTMLButtonElement>();
  private paletteRow!: HTMLElement;
  private paletteBtns = new Map<string, HTMLButtonElement>();
  private palettePack = '';
  private opt!: (r: HTMLElement, text: string, on: () => void, title?: string) => HTMLButtonElement;
  private actions: HudActions;
  private fogBtn: HTMLButtonElement;
  private stats: HTMLDivElement;
  private selPanel: HTMLDivElement;
  private deselect: HTMLButtonElement;
  private help: HTMLDivElement;
  private status: HTMLDivElement;
  private frames = 0;
  private fpsAcc = 0;
  private fps = 0;
  private selKey = '';
  readonly minimap: Minimap;

  constructor(root: HTMLElement, private ctx: ViewCtx, actions: HudActions, private controls: Controls, getView: () => import('../views/View').View | null) {
    const panel = el('div', 'box panel');
    const toggle = el('button', 'menu-toggle', TEXT.menu);
    toggle.addEventListener('click', () => panel.classList.toggle('collapsed'));
    panel.appendChild(toggle);
    const body = el('div', 'panel-body');
    panel.appendChild(body);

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

    const ra = row(TEXT.art);
    for (const p of PACK_IDS) {
      const b = opt(ra, TEXT.packs[p], () => actions.setPack(p), TEXT.packLong[p]);
      if (!hasPack(p)) { b.disabled = true; b.title += ' (coming next)'; b.classList.add('soon'); }
      this.packBtns.set(p, b);
    }
    this.opt = opt;
    this.actions = actions;
    this.paletteRow = row(TEXT.palette);
    const rsea = row(TEXT.season);
    for (const s of ['summer', 'autumn'] as const) this.seasonBtns.set(s, opt(rsea, TEXT.seasons[s], () => actions.setSeason(s), 'Storybook style only'));
    const rb = row(TEXT.buildings);
    for (const l of ['medieval', 'pokemon'] as BuildingLook[]) this.lookBtns.set(l, opt(rb, TEXT.looks[l], () => actions.setLook(l)));
    const rtier = row(TEXT.tier);
    for (let t = 1; t <= 6; t++) this.tierBtns.set(t, opt(rtier, `${t}`, () => actions.setTier(t)));
    const rbuild = row(TEXT.build);
    this.buildBtns.set('f', opt(rbuild, TEXT.finished, () => actions.setConstruction(false)));
    this.buildBtns.set('c', opt(rbuild, TEXT.construction, () => actions.setConstruction(true)));
    const rs = row(TEXT.scene);
    this.sceneBtns.set('map', opt(rs, TEXT.sceneMap, () => actions.setScene('map')));
    this.sceneBtns.set('gallery', opt(rs, TEXT.sceneGallery, () => actions.setScene('gallery')));
    const rt = row(TEXT.tile);
    for (const t of CONFIG.tileSizes) this.tileBtns.set(t, opt(rt, `${t}`, () => actions.setTileSize(t)));
    const rf = row(TEXT.fog);
    this.fogBtn = opt(rf, '', () => actions.toggleFog());
    const spawn = el('button', 'opt spawn', TEXT.spawn);
    spawn.addEventListener('click', () => actions.spawn());
    rf.appendChild(spawn);
    root.appendChild(panel);

    this.stats = el('div', 'box stats');
    const helpBtn = el('button', 'opt help-btn', TEXT.help);
    this.help = el('div', 'box help');
    this.help.style.display = 'none';
    helpBtn.addEventListener('click', () => { this.help.style.display = this.help.style.display === 'none' ? 'block' : 'none'; });
    const statsWrap = el('div', 'stats-wrap');
    statsWrap.append(this.stats, helpBtn);
    root.append(statsWrap, this.help);

    this.status = el('div', 'box status');
    this.status.style.display = 'none';
    root.appendChild(this.status);

    const mm = el('div', 'box minimap-box');
    this.minimap = new Minimap(ctx, getView);
    mm.appendChild(this.minimap.el);
    root.appendChild(mm);

    this.selPanel = el('div', 'box selection');
    root.appendChild(this.selPanel);

    this.deselect = el('button', 'box deselect', TEXT.deselect);
    this.deselect.addEventListener('click', () => ctx.world.selected.clear());
    root.appendChild(this.deselect);

    // stop HUD touches from reaching the game
    for (const e of [panel, statsWrap, this.help, mm, this.selPanel, this.deselect])
      e.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }

  setStatus(text: string | null) {
    this.status.style.display = text ? 'block' : 'none';
    if (text) this.status.textContent = text;
  }

  refresh() {
    for (const [t, b] of this.tileBtns) b.classList.toggle('active', t === this.ctx.tileSize);
    // the Storybook style always uses the Pokémon buildings; seasons only apply to it
    const story = GPU_PACKS.has(this.ctx.packId);
    for (const [l, b] of this.lookBtns) {
      b.classList.toggle('active', story ? l === 'pokemon' : l === this.ctx.look);
      b.disabled = story && l === 'medieval';
      b.classList.toggle('soon', story && l === 'medieval');
    }
    for (const [s, b] of this.seasonBtns) {
      b.classList.toggle('active', story && s === this.ctx.season);
      b.disabled = !story;
      b.classList.toggle('soon', !story);
    }
    for (const [p, b] of this.packBtns) b.classList.toggle('active', p === this.ctx.packId);
    this.refreshPalettes();
    for (const [t, b] of this.tierBtns) b.classList.toggle('active', t === this.ctx.tier);
    this.buildBtns.get('f')!.classList.toggle('active', !this.ctx.construction);
    this.buildBtns.get('c')!.classList.toggle('active', this.ctx.construction);
    for (const [sc, b] of this.sceneBtns) b.classList.toggle('active', sc === this.ctx.scene);
    this.fogBtn.textContent = this.ctx.fog.enabled ? TEXT.on : TEXT.off;
    this.fogBtn.classList.toggle('active', this.ctx.fog.enabled);
  }

  /** PALETTE row: the current pack's palette options (rebuilt when the pack changes). */
  private refreshPalettes() {
    const pack = this.ctx.packId;
    const opts = palettesFor(pack);
    if (this.palettePack !== pack) {
      this.palettePack = pack;
      for (const b of this.paletteBtns.values()) b.remove();
      this.paletteBtns.clear();
      if (!opts.length) {
        const b = this.opt(this.paletteRow, TEXT.palettes.original, () => {}, TEXT.paletteNone);
        b.disabled = true;
        b.classList.add('soon');
        this.paletteBtns.set('none', b);
      }
      for (const o of opts) {
        const title = o.id === 'original' ? TEXT.paletteOriginal : TEXT.paletteBy(PALETTES[o.id].name, PALETTES[o.id].author);
        this.paletteBtns.set(o.id, this.opt(this.paletteRow, TEXT.palettes[o.id], () => this.actions.setPalette(o.id), title));
      }
    }
    const cur = this.ctx.palettes[pack] ?? 'original';
    for (const [id, b] of this.paletteBtns) b.classList.toggle('active', opts.length > 0 && id === cur);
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
    if (key !== this.selKey) {
      this.selKey = key;
      this.selPanel.innerHTML = '';
      this.selPanel.style.display = sel.length ? 'block' : 'none';
      this.deselect.style.display = sel.length && this.controls.touchUsed ? 'block' : 'none';
      if (sel.length) {
        this.selPanel.appendChild(el('div', 'label', `${TEXT.selected}: ${sel.length}`));
        const counts = new Map<string, number>();
        for (const s of sel) counts.set(s.species, (counts.get(s.species) ?? 0) + 1);
        const list = el('div', 'sel-list');
        let shown = 0;
        for (const [sp, c] of counts) {
          if (shown++ >= 4) { list.appendChild(el('span', 'sel-item', TEXT.more(counts.size - 4))); break; }
          list.appendChild(el('span', 'sel-item', TEXT.squadOf(this.ctx.sprites[sp].name, c)));
        }
        this.selPanel.appendChild(list);
      }
    }
    if (this.help.style.display !== 'none' && !this.help.dataset.filled) {
      this.help.dataset.filled = '1';
      const lines = this.controls.touchUsed ? TEXT.helpTouch : TEXT.helpPc;
      this.help.innerHTML = '';
      for (const l of lines) this.help.appendChild(el('div', '', l));
    }
  }
}
