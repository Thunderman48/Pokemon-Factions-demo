// Mouse, keyboard and touch controls, following StarCraft / Warcraft III conventions on PC.
// PC: left click / drag select, right click move or attack, edge / arrows / middle-drag pan, wheel zoom.
// Touch: drag pan, pinch zoom, hold-then-drag box select, tap select / move / attack.
import { CONFIG } from '../config';
import { PLAYER } from '../sim/scene';
import type { Squad } from '../sim/world';
import type { View, ViewCtx } from '../views/View';

type TouchMode = 'pending' | 'pan' | 'box' | 'pinch' | 'done';

export class Controls {
  private keys = new Set<string>();
  private mouse = { x: -1, y: -1, inside: false };
  private leftDown: { x: number; y: number; shift: boolean } | null = null;
  private boxing = false;
  private midDrag: { x: number; y: number } | null = null;
  private touches = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private touchMode: TouchMode = 'done';
  private longTimer = 0;
  private pinch = { d: 0, mx: 0, my: 0 };
  private boxEl: HTMLDivElement;
  /** Set when the page is being used with touch, so the HUD can show touch help and the Deselect button. */
  touchUsed = false;
  /** Set by the HUD: right click (or a tap) that opens a context menu instead of giving an order. Returns true if it did. */
  onContext: ((sx: number, sy: number, touch: boolean) => boolean) | null = null;
  /** Command card targeting (StarCraft): the next click or tap on the map gives this order; Esc or right click cancels. */
  targeting: 'move' | 'attack' | null = null;
  /** Off while the title, menu or lobby is shown. */
  enabled = true;

  constructor(
    surface: HTMLElement,
    private ctx: ViewCtx,
    private getView: () => View | null,
  ) {
    this.boxEl = document.createElement('div');
    this.boxEl.className = 'select-box';
    document.body.appendChild(this.boxEl);

    surface.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    surface.addEventListener('wheel', this.onWheel, { passive: false });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; });
    document.addEventListener('mouseenter', () => { this.mouse.inside = true; });
    window.addEventListener('blur', () => { this.keys.clear(); this.ctx.showAllBars = false; });
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.key.startsWith('Arrow')) { this.keys.add(e.key); e.preventDefault(); }
      if (e.key === 'Alt') { this.ctx.showAllBars = true; e.preventDefault(); } // hold Alt: every HP bar (WC3)
      if (e.key === 'Escape') this.setTargeting(null);
      // command card hotkeys (StarCraft: M move, S stop, A attack)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && this.ctx.world.selected.size) {
        const k = e.key.toLowerCase();
        if (k === 'm') this.setTargeting('move');
        else if (k === 'a') this.setTargeting('attack');
        else if (k === 's') this.stopSelected();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key);
      if (e.key === 'Alt') this.ctx.showAllBars = false;
    });
  }

  setTargeting(t: 'move' | 'attack' | null) {
    this.targeting = t && this.ctx.world.selected.size ? t : null;
    document.body.classList.toggle('targeting', !!this.targeting);
  }

  stopSelected() {
    this.setTargeting(null);
    this.ctx.world.stop(this.selection());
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
    if (CONFIG.camera.edgePanEnabled && this.mouse.inside && !this.midDrag && this.mouse.x >= 0) {
      const m = CONFIG.camera.edgeMarginPx;
      if (this.mouse.x <= m) dx -= sp;
      if (this.mouse.x >= window.innerWidth - 1 - m) dx += sp;
      if (this.mouse.y <= m) dy -= sp;
      if (this.mouse.y >= window.innerHeight - 1 - m) dy += sp;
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
    if (e.button === 0 && this.targeting) { this.command(e.clientX, e.clientY, this.targeting); this.setTargeting(null); return; }
    if (e.button === 0) this.leftDown = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
    else if (e.button === 1) { this.midDrag = { x: e.clientX, y: e.clientY }; e.preventDefault(); }
    else if (e.button === 2) { if (this.targeting) this.setTargeting(null); else if (!this.onContext?.(e.clientX, e.clientY, false)) this.command(e.clientX, e.clientY); }
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') { this.touchMove(e); return; }
    this.mouse = { x: e.clientX, y: e.clientY, inside: true };
    if (this.midDrag) {
      this.getView()?.panBy(this.midDrag.x - e.clientX, this.midDrag.y - e.clientY);
      this.midDrag = { x: e.clientX, y: e.clientY };
    }
    if (this.leftDown) {
      const d = Math.hypot(e.clientX - this.leftDown.x, e.clientY - this.leftDown.y);
      if (d > CONFIG.input.dragThresholdPx) this.boxing = true;
      if (this.boxing) this.showBox(this.leftDown.x, this.leftDown.y, e.clientX, e.clientY);
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') { this.touchUp(e); return; }
    if (e.button === 1) this.midDrag = null;
    if (e.button === 0 && this.leftDown) {
      const start = this.leftDown;
      this.leftDown = null;
      if (this.boxing) {
        this.boxing = false;
        this.hideBox();
        this.boxSelect(start.x, start.y, e.clientX, e.clientY, start.shift);
      } else this.clickSelect(e.clientX, e.clientY, start.shift);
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
        if (this.touchMode !== 'pending') return;
        this.touchMode = 'box';
        navigator.vibrate?.(15);
        const t = [...this.touches.values()][0];
        this.showBox(t.sx, t.sy, t.x, t.y);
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
      this.touchMode = 'pan';
      v.panBy(t.sx - px, t.sy - py);
    }
    if (this.touchMode === 'pan') v.panBy(px - t.x, py - t.y);
    else if (this.touchMode === 'box') this.showBox(t.sx, t.sy, t.x, t.y);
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
    }
    if (this.touches.size === 0) this.touchMode = 'done';
    else if (this.touchMode === 'pinch' && this.touches.size === 1) this.touchMode = 'done'; // lift both fingers to start again
  }

  // ---------------- actions ----------------

  private selection(): Squad[] {
    return [...this.ctx.world.selected];
  }

  private clickSelect(sx: number, sy: number, additive: boolean) {
    const v = this.getView();
    if (!v) return;
    const w = this.ctx.world;
    const sq = v.pickSquad(sx, sy);
    const sel = w.selected;
    if (sq && sq.team === PLAYER) {
      w.selectedBuilding = null;
      if (additive) { if (sel.has(sq)) sel.delete(sq); else sel.add(sq); }
      else { sel.clear(); sel.add(sq); }
      return;
    }
    if (additive) return;
    // units win over buildings; a building is selected on its own (StarCraft)
    const b = sq ? null : v.pickBuilding(sx, sy);
    sel.clear();
    w.selectedBuilding = b;
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, additive: boolean) {
    const v = this.getView();
    if (!v) return;
    const found = v.squadsInRect(x0, y0, x1, y1, PLAYER);
    const w = this.ctx.world;
    if (!additive || found.length) w.selectedBuilding = null;
    if (!additive) w.selected.clear();
    for (const s of found) w.selected.add(s);
  }

  /** Right click (PC), tap (touch) or a command card order. 'move' ignores enemies under the cursor;
   *  'attack' on open ground moves for now (there is no attack-move yet). */
  private command(sx: number, sy: number, kind: 'smart' | 'move' | 'attack' = 'smart') {
    const v = this.getView();
    if (!v) return;
    const sel = this.selection();
    if (!sel.length) return;
    const target = kind === 'move' ? null : v.pickSquad(sx, sy);
    if (target && target.team !== PLAYER) {
      this.ctx.world.orderAttack(sel, target);
      this.ctx.markers.push({ x: target.x, y: target.y, age: 0, color: 0xf04848 });
      return;
    }
    const g = v.screenToGround(sx, sy);
    if (!g) return;
    this.ctx.world.orderMove(sel, g.x, g.y);
    this.ctx.markers.push({ x: g.x, y: g.y, age: 0, color: 0x78f858 });
  }

  private tap(sx: number, sy: number) {
    const v = this.getView();
    if (!v) return;
    if (this.targeting) { this.command(sx, sy, this.targeting); this.setTargeting(null); return; }
    if (this.onContext?.(sx, sy, true)) return;
    const w = this.ctx.world;
    const sq = v.pickSquad(sx, sy);
    if (sq && sq.team === PLAYER) {
      w.selectedBuilding = null;
      w.selected.clear();
      w.selected.add(sq);
      return;
    }
    // with squads selected a tap is an order; otherwise it selects the building under it (or clears)
    if (w.selected.size) { this.command(sx, sy); return; }
    w.selectedBuilding = sq ? null : v.pickBuilding(sx, sy);
  }

  private tapSelectOnly(sx: number, sy: number) {
    const sq = this.getView()?.pickSquad(sx, sy);
    if (sq && sq.team === PLAYER) { this.ctx.world.selectedBuilding = null; this.ctx.world.selected.clear(); this.ctx.world.selected.add(sq); }
  }

  private showBox(x0: number, y0: number, x1: number, y1: number) {
    const s = this.boxEl.style;
    s.display = 'block';
    s.left = `${Math.min(x0, x1)}px`;
    s.top = `${Math.min(y0, y1)}px`;
    s.width = `${Math.abs(x1 - x0)}px`;
    s.height = `${Math.abs(y1 - y0)}px`;
  }

  private hideBox() {
    this.boxEl.style.display = 'none';
  }
}
