// Tiny pixel-drawing helper for the placeholder art. Everything is drawn pixel by pixel
// (no anti-aliasing) so it stays crisp like PMD sprites.

export type RGB = [number, number, number];

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

export function shade(c: RGB, f: number): RGB {
  return [Math.min(255, c[0] * f) | 0, Math.min(255, c[1] * f) | 0, Math.min(255, c[2] * f) | 0];
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [(a[0] + (b[0] - a[0]) * t) | 0, (a[1] + (b[1] - a[1]) * t) | 0, (a[2] + (b[2] - a[2]) * t) | 0];
}

export class Pix {
  readonly canvas: HTMLCanvasElement;
  readonly w: number;
  readonly h: number;
  readonly img: ImageData;
  private d: Uint8ClampedArray;

  constructor(w: number, h: number) {
    this.canvas = makeCanvas(w, h);
    this.w = this.canvas.width;
    this.h = this.canvas.height;
    this.img = new ImageData(this.w, this.h);
    this.d = this.img.data;
  }

  set(x: number, y: number, c: RGB, a = 255) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const k = (y * this.w + x) * 4;
    this.d[k] = c[0]; this.d[k + 1] = c[1]; this.d[k + 2] = c[2]; this.d[k + 3] = a;
  }

  alpha(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.d[(y * this.w + x) * 4 + 3];
  }

  get(x: number, y: number): RGB {
    const k = (y * this.w + x) * 4;
    return [this.d[k], this.d[k + 1], this.d[k + 2]];
  }

  rect(x: number, y: number, w: number, h: number, c: RGB) {
    for (let j = Math.round(y); j < Math.round(y + h); j++)
      for (let i = Math.round(x); i < Math.round(x + w); i++) this.set(i, j, c);
  }

  /** Filled ellipse; `f(x, y, nx, ny)` can pick a colour per pixel (nx, ny in -1..1). */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB | ((x: number, y: number, nx: number, ny: number) => RGB | null)) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny > 1) continue;
        const col = typeof c === 'function' ? c(x, y, nx, ny) : c;
        if (col) this.set(x, y, col);
      }
  }

  /** Filled convex polygon (pixel centres inside). */
  poly(pts: [number, number][], c: RGB | ((x: number, y: number) => RGB | null)) {
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (const [x, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++)
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
        const px = x + 0.5, py = y + 0.5;
        let inside = true, sign = 0;
        for (let k = 0; k < pts.length; k++) {
          const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % pts.length];
          const cr = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
          if (cr === 0) continue;
          const s = cr > 0 ? 1 : -1;
          if (sign === 0) sign = s;
          else if (s !== sign) { inside = false; break; }
        }
        if (!inside) continue;
        const col = typeof c === 'function' ? c(x, y) : c;
        if (col) this.set(x, y, col);
      }
  }

  /** Draw a dark outline around all opaque pixels (PMD-style coloured outline). */
  outline(factor = 0.38, fixed?: RGB) {
    const w = this.w, h = this.h;
    const src = new Uint8ClampedArray(this.d);
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[(y * w + x) * 4 + 3]);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (at(x, y)) continue;
        let nb = -1;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(x + dx, y + dy)) { nb = ((y + dy) * w + (x + dx)) * 4; break; }
        if (nb < 0) continue;
        const c: RGB = fixed ?? [src[nb] * factor, src[nb + 1] * factor, src[nb + 2] * factor];
        this.set(x, y, c);
      }
  }

  done(): HTMLCanvasElement {
    this.canvas.getContext('2d')!.putImageData(this.img, 0, 0);
    return this.canvas;
  }
}
