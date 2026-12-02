// Small minimap in the corner: terrain, fog, squads, buildings and the camera's view. Click/tap to jump.
import { CONFIG } from '../config';
import { EXPLORED, VISIBLE } from '../sim/fog';
import { PLAYER } from '../sim/scene';
import type { View, ViewCtx } from '../views/View';

export class Minimap {
  readonly el: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private acc = 1;
  private baseFrom: Uint8ClampedArray | null = null;

  constructor(private ctx: ViewCtx, private getView: () => View | null) {
    const size = CONFIG.minimap.sizePx;
    this.el = document.createElement('canvas');
    this.el.className = 'minimap';
    this.el.width = size;
    this.el.height = size;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = CONFIG.map.size;

    const jump = (e: PointerEvent) => {
      const r = this.el.getBoundingClientRect();
      const n = this.ctx.world.map.n;
      const x = ((e.clientX - r.left) / r.width) * n;
      const y = ((e.clientY - r.top) / r.height) * n;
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
      const bctx = this.base.getContext('2d')!;
      bctx.putImageData(new ImageData(new Uint8ClampedArray(this.ctx.minimap), n, n), 0, 0);
    }
    const n = world.map.n;
    const size = this.el.width;
    const s = size / n;
    const g = this.el.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base, 0, 0, size, size);
    if (fog.enabled) {
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const st = fog.state[j * n + i];
          if (st === VISIBLE) continue;
          g.fillStyle = st === EXPLORED ? 'rgba(0,0,0,0.5)' : '#000';
          g.fillRect(i * s, j * s, Math.ceil(s), Math.ceil(s));
        }
    }
    for (const b of world.map.buildings) {
      g.fillStyle = '#5aa0ff';
      g.fillRect(b.x * s, b.y * s, b.w * s, b.h * s);
    }
    for (const sq of world.squads) {
      if (sq.team !== PLAYER && !fog.visibleAt(sq.x, sq.y)) continue;
      g.fillStyle = world.selected.has(sq) ? '#a0ff80' : sq.team === PLAYER ? '#4890f8' : '#f04848';
      g.fillRect(sq.x * s - 1.5, sq.y * s - 1.5, 3, 3);
    }
    const v = this.getView();
    if (v) {
      const c = v.viewCorners();
      g.strokeStyle = '#fff';
      g.lineWidth = 1;
      g.beginPath();
      c.forEach((p, k) => (k ? g.lineTo(p.x * s, p.y * s) : g.moveTo(p.x * s, p.y * s)));
      g.closePath();
      g.stroke();
    }
  }
}
