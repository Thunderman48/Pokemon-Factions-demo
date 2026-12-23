// Mouse, keyboard and touch controls, following StarCraft conventions on PC (owner, 2026-12-07).
// PC: left click / drag select, right click order, right drag = attack every enemy squad in the box,
// double-click or Ctrl+click = select all of that Pokémon on screen, edge / arrows / middle-drag pan, wheel zoom.
// Keys: M move, A attack (ground: attack-move), P patrol, S stop, H hold; Ctrl+1–9 save a group, 1–9 select,
// Shift+1–9 add, the same number twice quickly jumps the camera. Reinforce: once = one heal, twice quickly = toggle.
// (owner, 2026-12-23) Attack (A or the button) then a left drag = box attack too (Beyond All Reason); orders given with
// Shift held are queued after the ones before (StarCraft II), and with Shift held a command stays chosen for more
// points; Space jumps the camera to the newest alert, again and again to the older ones.
// Touch: drag pan, pinch zoom, hold-then-drag box select, tap select / order; Attack then drag = box attack.
import { CONFIG } from '../config';
import { DATA } from '../data';
import { quant } from '../sim/commands';
import type { Squad } from '../sim/world';
import type { View, ViewCtx } from '../views/View';

type TouchMode = 'pending' | 'pan' | 'box' | 'attackBox' | 'pinch' | 'done';
export type Targeting = 'move' | 'moveOnly' | 'attack' | 'patrol';

export class Controls {
  private keys = new Set<string>();
  private mouse = { x: -1, y: -1, inside: false };
  private leftDown: { x: number; y: number; shift: boolean; ctrl: boolean } | null = null;
  /** A left press with a command chosen (Attack, Move…): it acts on release; after Attack a drag is a box attack. */
  private targetDown: { x: number; y: number; kind: Targeting } | null = null;
  private targetBoxing = false;
  private rightDown: { x: number; y: number } | null = null;
  private boxing = false;
  private rightBoxing = false;
  private midDrag: { x: number; y: number } | null = null;
  private touches = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private touchMode: TouchMode = 'done';
  private longTimer = 0;
  private pinch = { d: 0, mx: 0, my: 0 };
  private boxEl: HTMLDivElement;
  /** Last click / tap on a squad and last group key / reinforce press, for double-click and double-tap. */
  private lastClick = { t: 0, id: 0 };
  private lastGroup = { t: 0, g: -1 };
  private lastReinforce = { t: 0, ids: '' };
  /** Set when the page is being used with touch, so the HUD can show touch help and the Deselect button. */
  touchUsed = false;
  /** Command card targeting (StarCraft): the next click or tap on the map gives this order; Esc or right click cancels. */
  targeting: Targeting | null = null;
  /** A sandbox tool (place a squad, heal, damage, blast): each left click or tap on the map uses it, until
   *  right click or Esc stops it (AoE II editor). Set by the sandbox panel. */
  tool: ((sx: number, sy: number) => void) | null = null;
  /** Called when the tool is stopped from the map (right click or Esc). */
  onToolEnd: (() => void) | null = null;
  /** Off while the title, menu or lobby is shown. */
  enabled = true;

  constructor(
    private host: HTMLElement,
    private ctx: ViewCtx,
    private getView: () => View | null,
  ) {
    this.boxEl = document.createElement('div');
    this.boxEl.className = 'select-box';
    document.body.appendChild(this.boxEl);

    host.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    host.addEventListener('wheel', this.onWheel, { passive: false });
    host.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; });
    document.addEventListener('mouseenter', () => { this.mouse.inside = true; });
    window.addEventListener('blur', () => { this.keys.clear(); this.ctx.showAllBars = false; this.ctx.shiftHeld = false; });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key);
      if (e.key === 'Alt') this.ctx.showAllBars = false;
      if (e.key === 'Shift') this.ctx.shiftHeld = false;
    });
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.enabled || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key.startsWith('Arrow')) { this.keys.add(e.key); e.preventDefault(); }
    if (e.key === 'Alt') { this.ctx.showAllBars = true; e.preventDefault(); } // hold Alt: every HP bar (WC3)
    if (e.key === 'Escape') { this.setTargeting(null); this.endTool(); }
    if (e.key === 'Shift') this.ctx.shiftHeld = true;
    // Space: the camera to the newest alert, again to the older ones (owner, 2026-12-23, StarCraft II)
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.jumpToAlert(); return; }
    // control groups (StarCraft)
    if (/^[1-9]$/.test(e.key) || /^Digit[1-9]$/.test(e.code)) {
      const g = Number(e.code.startsWith('Digit') ? e.code.slice(5) : e.key);
      e.preventDefault();
      this.group(g, e.ctrlKey || e.metaKey ? 'save' : e.shiftKey ? 'add' : 'select');
      return;
    }
    // command card hotkeys (StarCraft: M move, A attack, P patrol, S stop, H hold)
    if (!e.ctrlKey && !e.metaKey && !e.altKey && this.ctx.sel.size) {
      const k = e.key.toLowerCase();
      if (k === 'm') this.setTargeting('move');
      else if (k === 'g') this.setTargeting('moveOnly');
      else if (k === 'a') this.setTargeting('attack');
      else if (k === 'p') this.setTargeting('patrol');
      else if (k === 's') this.stopSelected();
      else if (k === 'h') this.holdSelected(e.shiftKey);
    }
  };

  /** Control group g: save the selection, add it, or select the group (the same number twice quickly jumps there). */
  group(g: number, how: 'save' | 'add' | 'select') {
    const sel = this.ctx.sel;
    if (how === 'save') { sel.saveGroup(g); return; }
    if (how === 'add') { sel.addToGroup(g); return; }
    const now = performance.now() / 1000;
    const again = this.lastGroup.g === g && now - this.lastGroup.t <= DATA.engine.doubleTapSeconds;
    this.lastGroup = { t: now, g };
    sel.selectGroup(g, this.ctx.world);
    if (again) this.centerOn(sel.squads(this.ctx.world));
  }

  private centerOn(squads: Squad[]) {
    if (!squads.length) return;
    let x = 0, y = 0;
    for (const s of squads) { x += s.x; y += s.y; }
    this.getView()?.setCenter(x / squads.length, y / squads.length);
  }

  /** Start a sandbox tool (null stops it). */
  setTool(fn: ((sx: number, sy: number) => void) | null) {
    this.tool = fn;
    if (fn) this.setTargeting(null);
    document.body.classList.toggle('tooling', !!fn);
  }

  private endTool() {
    if (!this.tool) return;
    this.setTool(null);
    this.onToolEnd?.();
  }

  setTargeting(t: Targeting | null) {
    this.targeting = t && this.ctx.sel.size ? t : null;
    document.body.classList.toggle('targeting', !!this.targeting);
  }

  private ids() { return this.selection().map((s) => s.id); }

  stopSelected() {
    this.setTargeting(null);
    const ids = this.ids();
    if (ids.length) this.ctx.issue({ t: 'stop', squads: ids });
  }

  /** Hold position; with Shift, after the orders queued before it (owner, 2026-12-23). */
  holdSelected(queue = false) {
    this.setTargeting(null);
    const ids = this.ids();
    if (ids.length) this.ctx.issue(queue ? { t: 'hold', squads: ids, queue: true } : { t: 'hold', squads: ids });
  }

  /** Space (owner, 2026-12-23): the camera to the newest alert; pressed again soon after, to the one before. */
  private jumpToAlert() {
    const a = this.alerts?.next();
    if (a) this.getView()?.setCenter(a.x, a.y);
  }

  /** The alerts Space jumps to (set by main). */
  alerts: { next(): { x: number; y: number } | null } | null = null;

  /** Reinforce: one press = one heal after 5 s; two presses within 0.4 s = the toggle (owner, 2026-12-07). */
  reinforceSelected() {
    const ids = this.ids();
    if (!ids.length) return;
    const now = performance.now() / 1000, key = ids.join(',');
    const again = this.lastReinforce.ids === key && now - this.lastReinforce.t <= DATA.engine.doubleTapSeconds;
    this.lastReinforce = again ? { t: 0, ids: '' } : { t: now, ids: key };
    this.ctx.issue({ t: again ? 'reinforceToggle' : 'reinforce', squads: ids });
  }

  /** Arrow keys and screen-edge panning. */
  update(dt: number) {
    const v = this.getView();
    if (!v) return;
    const sp = CONFIG.camera.panSpeedPx * dt;
    let dx = 0, dy = 0;
    if (this.keys.has('ArrowLeft')) dx -= sp;
    if (this.keys.has('ArrowRight')) dx += sp;
    if (this.keys.has('ArrowUp')) dy -= sp;
    if (this.keys.has('ArrowDown')) dy += sp;
    // edge panning only while the pointer is over the game area (not over a docked panel beside it)
    const W = this.host.clientWidth, H = this.host.clientHeight;
    if (CONFIG.camera.edgePanEnabled && this.mouse.inside && !this.midDrag && this.mouse.x >= 0 && this.mouse.x < W && this.mouse.y < H) {
      const m = CONFIG.camera.edgeMarginPx;
      if (this.mouse.x <= m) dx -= sp;
      if (this.mouse.x >= W - 1 - m) dx += sp;
      if (this.mouse.y <= m) dy -= sp;
      if (this.mouse.y >= H - 1 - m) dy += sp;
    }
    if (dx || dy) v.panBy(dx, dy);
    // hovered squad (its HP bar shows, like WC3)
    this.ctx.hover = this.mouse.inside && this.mouse.x >= 0 && !this.leftDown ? v.pickSquad(this.mouse.x, this.mouse.y) : null;
  }

  // ---------------- pointer events ----------------

  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType === 'touch') { this.touchDown(e); return; }
    this.mouse = { x: e.clientX, y: e.clientY, inside: true };
    if (e.button === 0 && this.tool) { this.tool(e.clientX, e.clientY); return; }
    if (e.button === 2 && this.tool) { this.endTool(); return; }
    // a command chosen: it acts when the button comes up (after Attack, a drag draws the box of enemies to attack)
    if (e.button === 0 && this.targeting) { this.targetDown = { x: e.clientX, y: e.clientY, kind: this.targeting }; this.targetBoxing = false; return; }
    if (e.button === 0) this.leftDown = { x: e.clientX, y: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
    else if (e.button === 1) { this.midDrag = { x: e.clientX, y: e.clientY }; e.preventDefault(); }
    else if (e.button === 2) { if (this.targeting) this.setTargeting(null); else this.rightDown = { x: e.clientX, y: e.clientY }; }
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') { this.touchMove(e); return; }
    this.mouse = { x: e.clientX, y: e.clientY, inside: true };
    if (this.midDrag) {
      this.getView()?.panBy(this.midDrag.x - e.clientX, this.midDrag.y - e.clientY);
      this.midDrag = { x: e.clientX, y: e.clientY };
    }
    if (this.targetDown?.kind === 'attack') {
      const d = Math.hypot(e.clientX - this.targetDown.x, e.clientY - this.targetDown.y);
      if (d > CONFIG.input.dragThresholdPx) this.targetBoxing = true;
      if (this.targetBoxing) this.showBox(this.targetDown.x, this.targetDown.y, e.clientX, e.clientY, true);
    }
    if (this.leftDown) {
      const d = Math.hypot(e.clientX - this.leftDown.x, e.clientY - this.leftDown.y);
      if (d > CONFIG.input.dragThresholdPx) this.boxing = true;
      if (this.boxing) this.showBox(this.leftDown.x, this.leftDown.y, e.clientX, e.clientY, false);
    }
    if (this.rightDown) {
      const d = Math.hypot(e.clientX - this.rightDown.x, e.clientY - this.rightDown.y);
      if (d > CONFIG.input.dragThresholdPx) this.rightBoxing = true;
      if (this.rightBoxing) this.showBox(this.rightDown.x, this.rightDown.y, e.clientX, e.clientY, true);
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') { this.touchUp(e); return; }
    if (e.button === 1) this.midDrag = null;
    if (e.button === 0 && this.targetDown) {
      const start = this.targetDown;
      this.targetDown = null;
      if (this.targetBoxing) { this.targetBoxing = false; this.hideBox(); this.attackBox(start.x, start.y, e.clientX, e.clientY, e.shiftKey); }
      else this.command(e.clientX, e.clientY, start.kind, e.shiftKey);
      // (Shift held: the command stays chosen for more points, StarCraft II)
      if (!e.shiftKey) this.setTargeting(null);
    }
    if (e.button === 0 && this.leftDown) {
      const start = this.leftDown;
      this.leftDown = null;
      if (this.boxing) {
        this.boxing = false;
        this.hideBox();
        this.boxSelect(start.x, start.y, e.clientX, e.clientY, start.shift);
      } else this.clickSelect(e.clientX, e.clientY, start.shift, start.ctrl);
    }
    if (e.button === 2 && this.rightDown) {
      const start = this.rightDown;
      this.rightDown = null;
      if (this.rightBoxing) {
        this.rightBoxing = false;
        this.hideBox();
        this.attackBox(start.x, start.y, e.clientX, e.clientY, e.shiftKey);
      } else this.command(e.clientX, e.clientY, 'smart', e.shiftKey);
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const steps = Math.max(-3, Math.min(3, -e.deltaY / 100));
    this.getView()?.zoomAt(Math.pow(CONFIG.camera.zoomStep, steps), e.clientX, e.clientY);
  };

  // ---------------- touch ----------------

  private touchDown(e: PointerEvent) {
    this.touchUsed = true;
    this.mouse.inside = false;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
    if (this.touches.size === 1) {
      this.touchMode = 'pending';
      clearTimeout(this.longTimer);
      this.longTimer = window.setTimeout(() => {
        if (this.touchMode !== 'pending' || this.targeting || this.tool) return;
        this.touchMode = 'box';
        navigator.vibrate?.(15);
        const t = [...this.touches.values()][0];
        this.showBox(t.sx, t.sy, t.x, t.y, false);
      }, CONFIG.input.longPressMs);
    } else if (this.touches.size === 2) {
      clearTimeout(this.longTimer);
      this.hideBox();
      this.touchMode = 'pinch';
      this.pinch = this.pinchState();
    }
  }

  private pinchState() {
    const [a, b] = [...this.touches.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  private touchMove(e: PointerEvent) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    const px = t.x, py = t.y;
    t.x = e.clientX; t.y = e.clientY;
    const v = this.getView();
    if (!v) return;
    if (this.touchMode === 'pending' && Math.hypot(t.x - t.sx, t.y - t.sy) > CONFIG.input.touchMoveTolerancePx) {
      clearTimeout(this.longTimer);
      // after Attack, a drag draws the box of enemies to attack instead of panning (owner, 2026-12-07)
      if (this.targeting === 'attack') this.touchMode = 'attackBox';
      else { this.touchMode = 'pan'; v.panBy(t.sx - px, t.sy - py); }
    }
    if (this.touchMode === 'pan') v.panBy(px - t.x, py - t.y);
    else if (this.touchMode === 'box') this.showBox(t.sx, t.sy, t.x, t.y, false);
    else if (this.touchMode === 'attackBox') this.showBox(t.sx, t.sy, t.x, t.y, true);
    else if (this.touchMode === 'pinch' && this.touches.size >= 2) {
      const p = this.pinchState();
      if (this.pinch.d > 0) v.zoomAt(p.d / this.pinch.d, p.mx, p.my);
      v.panBy(this.pinch.mx - p.mx, this.pinch.my - p.my);
      this.pinch = p;
    }
  }

  private touchUp(e: PointerEvent) {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    clearTimeout(this.longTimer);
    if (this.touchMode === 'pending' && performance.now() - t.t <= CONFIG.input.tapMaxMs + CONFIG.input.longPressMs) this.tap(t.x, t.y);
    else if (this.touchMode === 'box') {
      this.hideBox();
      if (Math.hypot(t.x - t.sx, t.y - t.sy) < CONFIG.input.touchMoveTolerancePx) this.tapSelectOnly(t.x, t.y);
      else this.boxSelect(t.sx, t.sy, t.x, t.y, false);
    } else if (this.touchMode === 'attackBox') {
      this.hideBox();
      this.attackBox(t.sx, t.sy, t.x, t.y);
      this.setTargeting(null);
    }
    if (this.touches.size === 0) this.touchMode = 'done';
    else if (this.touchMode === 'pinch' && this.touches.size === 1) this.touchMode = 'done'; // lift both fingers to start again
  }

  // ---------------- actions ----------------

  private selection(): Squad[] {
    return this.ctx.sel.squads(this.ctx.world);
  }

  /** Double-click (or Ctrl+click) on a squad: every squad of that Pokémon on screen (StarCraft). */
  private selectType(sq: Squad, additive: boolean) {
    const v = this.getView();
    if (!v) return;
    const same = v.squadsInRect(0, 0, this.host.clientWidth, this.host.clientHeight, this.ctx.localTeam).filter((s) => s.species === sq.species);
    if (!additive) this.ctx.sel.clear();
    for (const s of same) this.ctx.sel.add(s);
  }

  private isDouble(sq: Squad) {
    const now = performance.now() / 1000;
    const dbl = this.lastClick.id === sq.id && now - this.lastClick.t <= DATA.engine.doubleTapSeconds;
    this.lastClick = dbl ? { t: 0, id: 0 } : { t: now, id: sq.id };
    return dbl;
  }

  private clickSelect(sx: number, sy: number, additive: boolean, ctrl: boolean) {
    const v = this.getView();
    if (!v) return;
    const sq = v.pickSquad(sx, sy);
    const sel = this.ctx.sel;
    if (sq && sq.team === this.ctx.localTeam) {
      if (ctrl || this.isDouble(sq)) { this.selectType(sq, additive); return; }
      if (additive) sel.toggle(sq);
      else sel.set([sq]);
      return;
    }
    if (additive) return;
    // units win over buildings; a building is selected on its own (StarCraft)
    sel.selectBuilding(sq ? null : v.pickBuilding(sx, sy));
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, additive: boolean) {
    const v = this.getView();
    if (!v) return;
    const found = v.squadsInRect(x0, y0, x1, y1, this.ctx.localTeam);
    const sel = this.ctx.sel;
    if (!additive) sel.clear();
    for (const s of found) sel.add(s);
  }

  /** Right drag, or Attack then a drag (mouse or touch): attack every enemy squad in the box, nearest first; with
   *  Shift, after the orders queued before it. */
  private attackBox(x0: number, y0: number, x1: number, y1: number, queue = false) {
    const v = this.getView();
    if (!v) return;
    const ids = this.ids();
    if (!ids.length) return;
    const enemies = this.ctx.world.squads.filter((s) => s.team !== this.ctx.localTeam);
    const boxed = enemies.length ? [1 - this.ctx.localTeam].flatMap((team) => v.squadsInRect(x0, y0, x1, y1, team)) : [];
    if (!boxed.length) return;
    this.ctx.issue({ t: 'attackList', squads: ids, targets: boxed.map((s) => s.id), ...(queue ? { queue: true as const } : {}) });
    for (const s of boxed) this.ctx.markers.push({ x: s.x, y: s.y, age: 0, color: 0xf04848 });
  }

  /** Right click (PC), tap (touch) or a command card order. 'move' ignores enemies under the cursor;
   *  'attack' on an enemy attacks it and on open ground attack-moves; 'patrol' patrols to the point. */
  private command(sx: number, sy: number, kind: 'smart' | Targeting = 'smart', queue = false) {
    const q = queue ? { queue: true as const } : {};
    const v = this.getView();
    if (!v) return;
    const sel = this.selection();
    if (!sel.length) return;
    const target = kind === 'move' || kind === 'moveOnly' || kind === 'patrol' ? null : v.pickSquad(sx, sy);
    const ids = sel.map((s) => s.id);
    if (target && target.team !== this.ctx.localTeam) {
      this.ctx.issue({ t: 'attack', squads: ids, target: target.id, ...q });
      this.ctx.markers.push({ x: target.x, y: target.y, age: 0, color: 0xf04848 });
      return;
    }
    const g = v.screenToGround(sx, sy);
    if (!g) return;
    const x = quant(g.x), y = quant(g.y);
    if (kind === 'attack') {
      this.ctx.issue({ t: 'attackMove', squads: ids, x, y, ...q });
      this.ctx.markers.push({ x: g.x, y: g.y, age: 0, color: 0xf04848 });
    } else if (kind === 'moveOnly') {
      this.ctx.issue({ t: 'moveOnly', squads: ids, x, y, ...q });
      this.ctx.markers.push({ x: g.x, y: g.y, age: 0, color: 0x58a0f8 });
      return;
    } else if (kind === 'patrol') {
      this.ctx.issue({ t: 'patrol', squads: ids, x, y, ...q });
      this.ctx.markers.push({ x: g.x, y: g.y, age: 0, color: 0xf8e060 });
    } else {
      this.ctx.issue({ t: 'move', squads: ids, x, y, ...q });
      this.ctx.markers.push({ x: g.x, y: g.y, age: 0, color: 0x78f858 });
    }
  }

  private tap(sx: number, sy: number) {
    const v = this.getView();
    if (!v) return;
    if (this.tool) { this.tool(sx, sy); return; }
    if (this.targeting) { this.command(sx, sy, this.targeting); this.setTargeting(null); return; }
    const sel = this.ctx.sel;
    const sq = v.pickSquad(sx, sy);
    if (sq && sq.team === this.ctx.localTeam) {
      if (this.isDouble(sq)) this.selectType(sq, false);
      else sel.set([sq]);
      return;
    }
    // with squads selected a tap is an order; otherwise it selects the building under it (or clears)
    if (sel.size) { this.command(sx, sy); return; }
    sel.selectBuilding(sq ? null : v.pickBuilding(sx, sy));
  }

  private tapSelectOnly(sx: number, sy: number) {
    const sq = this.getView()?.pickSquad(sx, sy);
    if (sq && sq.team === this.ctx.localTeam) this.ctx.sel.set([sq]);
  }

  private showBox(x0: number, y0: number, x1: number, y1: number, attack: boolean) {
    const s = this.boxEl.style;
    s.display = 'block';
    s.left = `${Math.min(x0, x1)}px`;
    s.top = `${Math.min(y0, y1)}px`;
    s.width = `${Math.abs(x1 - x0)}px`;
    s.height = `${Math.abs(y1 - y0)}px`;
    // the attack box's colour is a Dev Mode choice
    // a box attack's frame is red (owner, 2026-12-08)
    this.boxEl.classList.toggle('attack', attack);
  }

  private hideBox() {
    this.boxEl.style.display = 'none';
  }
}
