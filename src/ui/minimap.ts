// Small minimap in the corner: terrain, fog, squads, buildings and the camera's view. Click/tap to jump.
import { CONFIG } from '../config';
import { EXPLORED, VISIBLE } from '../sim/fog';
import { SELECTED_COLOR, TEAM_COLORS } from '../views/rings';
import type { View, ViewCtx } from '../views/View';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function anyExplored(state: Uint8Array, n: number, x: number, y: number, w: number, h: number): boolean {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (state[j * n + i] !== 0) return true;
  return false;
}

export class Minimap {
  readonly el: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private acc = 1;
  private baseFrom: Uint8ClampedArray | null = null;
  /** Fog as one pixel per tile, redrawn only when the fog changes (big maps have tens of thousands of tiles). */
  private fogLayer = document.createElement('canvas');
  private fogFrom: { fog: unknown; version: number; enabled: boolean } = { fog: null, version: -1, enabled: false };

  constructor(private ctx: ViewCtx, private getView: () => View | null) {
    const size = CONFIG.minimap.sizePx;
    this.el = document.createElement('canvas');
    this.el.className = 'minimap';
    this.el.width = size;
    this.el.height = size;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = 1;

    const jump = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect();
      const p = this.ctx.world.map.play;
      const x = p.x0 + ((e.clientX - r.left) / r.width) * (p.x1 - p.x0);
      const y = p.y0 + ((e.clientY - r.top) / r.height) * (p.y1 - p.y0);
      this.getView()?.setCenter(x, y);
    };
    let down = false;
    this.el.addEventListener('pointerdown', (e) => { down = true; this.el.setPointerCapture(e.pointerId); jump(e); e.stopPropagation(); });
    this.el.addEventListener('pointermove', (e) => { if (down) jump(e); });
    this.el.addEventListener('pointerup', () => { down = false; });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  update(dt: number) {
    this.acc += dt;
    if (this.acc < 0.1) return;
    this.acc = 0;
    const { world, fog } = this.ctx;
    if (this.ctx.minimap && this.ctx.minimap !== this.baseFrom) {
      this.baseFrom = this.ctx.minimap;
      const n = world.map.n;
      if (this.base.width !== n) this.base.width = this.base.height = n;
      const bctx = this.base.getContext('2d')!;
      bctx.putImageData(new ImageData(new Uint8ClampedArray(this.ctx.minimap), n, n), 0, 0);
    }
    // only the playable area is shown (the boundary ring is decoration)
    const n = world.map.n, p = world.map.play, pw = p.x1 - p.x0;
    const size = this.el.width;
    const s = size / pw;
    const X = (x: number) => (x - p.x0) * s, Y = (y: number) => (y - p.y0) * s;
    const g = this.el.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base, p.x0, p.y0, pw, p.y1 - p.y0, 0, 0, size, size);
    if (fog.enabled) {
      const f = this.fogFrom;
      if (f.fog !== fog || f.version !== fog.version || !f.enabled) {
        this.fogFrom = { fog, version: fog.version, enabled: true };
        if (this.fogLayer.width !== n) this.fogLayer.width = this.fogLayer.height = n;
        const img = new ImageData(n, n);
        const px = new Uint32Array(img.data.buffer);
        // black, alpha 128 for explored and 255 for unexplored (RGBA bytes in memory order)
        for (let k = 0; k < n * n; k++) { const st = fog.state[k]; px[k] = st === VISIBLE ? 0 : st === EXPLORED ? 0x80000000 : 0xff000000; }
        this.fogLayer.getContext('2d')!.putImageData(img, 0, 0);
      }
      g.drawImage(this.fogLayer, p.x0, p.y0, pw, p.y1 - p.y0, 0, 0, size, size);
    } else this.fogFrom.enabled = false;
    for (const b of world.map.buildings) {
      // enemy buildings show once any of their tiles has been explored
      if (b.team !== this.ctx.localTeam && fog.enabled && !anyExplored(fog.state, n, b.x, b.y, b.w, b.h)) continue;
      g.fillStyle = hex(TEAM_COLORS[b.team] ?? TEAM_COLORS[0]);
      g.fillRect(X(b.x), Y(b.y), b.w * s, b.h * s);
    }
    for (const sq of world.squads) {
      if (sq.team !== this.ctx.localTeam && !fog.visibleAt(sq.x, sq.y)) continue;
      g.fillStyle = this.ctx.sel.has(sq) ? hex(SELECTED_COLOR) : hex(TEAM_COLORS[sq.team] ?? TEAM_COLORS[0]);
      g.fillRect(X(sq.x) - 1.5, Y(sq.y) - 1.5, 3, 3);
    }
    const v = this.getView();
    if (v) {
      const c = v.viewCorners();
      g.strokeStyle = '#fff';
      g.lineWidth = 1;
      g.beginPath();
      c.forEach((q, k) => (k ? g.lineTo(X(q.x), Y(q.y)) : g.moveTo(X(q.x), Y(q.y))));
      g.closePath();
      g.stroke();
    }
  }
}

/** The whole map with no fog, every building, and the start positions: the lobby's map preview. */
export function drawMapPreview(canvas: HTMLCanvasElement, ctx: ViewCtx): boolean {
  if (!ctx.minimap) return false;
  const map = ctx.world.map, n = map.n, p = map.play, pw = p.x1 - p.x0;
  const base = document.createElement('canvas');
  base.width = base.height = n;
  base.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(ctx.minimap), n, n), 0, 0);
  const size = canvas.width, s = size / pw;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(base, p.x0, p.y0, pw, p.y1 - p.y0, 0, 0, size, size);
  for (const b of map.buildings) {
    g.fillStyle = hex(TEAM_COLORS[b.team] ?? TEAM_COLORS[0]);
    g.fillRect((b.x - p.x0) * s, (b.y - p.y0) * s, b.w * s, b.h * s);
  }
  return true;
}
