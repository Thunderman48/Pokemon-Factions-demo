// Software rasteriser: draws textured polygons into a canvas at native resolution with
// nearest-neighbour sampling, so terrain and buildings stay pixel-crisp in the isometric view.
// (A smooth art pack can turn on bilinear sampling.)
import type { Poly, TexRef } from './polys';

export interface TexData {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export function texFromCanvas(c: HTMLCanvasElement): TexData {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
}

export type ProjectFn = (x: number, y: number, z: number) => [number, number];

export interface Raster {
  img: ImageData;
  /** Screen position of the image's top-left pixel. */
  ox: number;
  oy: number;
}

/** Bounds of polygons after projection. */
export function projectedBounds(polys: Poly[], project: ProjectFn): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys)
    for (const q of p.pts) {
      const [sx, sy] = project(q[0], q[1], q[2]);
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
  return [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)];
}

/** Draw polygons (in the given order) into a new image covering their projected bounds. */
export function rasterize(polys: Poly[], project: ProjectFn, tex: Partial<Record<TexRef, TexData>>, smooth = false, pad = 0): Raster {
  const [bx0, by0, bx1, by1] = projectedBounds(polys, project);
  const ox = bx0 - pad, oy = by0 - pad;
  const w = Math.max(1, bx1 - bx0 + pad * 2), h = Math.max(1, by1 - by0 + pad * 2);
  const img = new ImageData(w, h);
  drawPolys(img, ox, oy, polys, project, tex, smooth);
  return { img, ox, oy };
}

export function drawPolys(img: ImageData, ox: number, oy: number, polys: Poly[], project: ProjectFn, tex: Partial<Record<TexRef, TexData>>, smooth = false) {
  for (const p of polys) {
    const t = tex[p.tex];
    if (!t) continue;
    const s = p.pts.map((q) => {
      const [sx, sy] = project(q[0], q[1], q[2]);
      return [sx - ox, sy - oy] as [number, number];
    });
    for (let k = 1; k + 1 < s.length; k++)
      tri(img, s[0], s[k], s[k + 1], p.uv[0], p.uv[k], p.uv[k + 1], t, p.shade, smooth);
  }
}

function tri(
  img: ImageData,
  a: [number, number], b: [number, number], c: [number, number],
  ua: [number, number], ub: [number, number], uc: [number, number],
  t: TexData, shade: number, smooth: boolean,
) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-9) return;
  const W = img.width, H = img.height, d = img.data;
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const inv = 1 / area;
  const eps = -1e-7;
  for (let y = minY; y <= maxY; y++) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) * inv;
      const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < eps || w1 < eps || w2 < eps) continue;
      const u = w0 * ua[0] + w1 * ub[0] + w2 * uc[0];
      const v = w0 * ua[1] + w1 * ub[1] + w2 * uc[1];
      let r: number, g: number, bl: number, al: number;
      if (smooth) {
        [r, g, bl, al] = bilinear(t, u - 0.5, v - 0.5);
      } else {
        const tu = ((Math.floor(u) % t.w) + t.w) % t.w;
        const tv = ((Math.floor(v) % t.h) + t.h) % t.h;
        const k = (tv * t.w + tu) * 4;
        r = t.data[k]; g = t.data[k + 1]; bl = t.data[k + 2]; al = t.data[k + 3];
      }
      if (al < 128) continue;
      const o = (y * W + x) * 4;
      d[o] = r * shade; d[o + 1] = g * shade; d[o + 2] = bl * shade; d[o + 3] = 255;
    }
  }
}

function bilinear(t: TexData, u: number, v: number): [number, number, number, number] {
  const x0 = Math.floor(u), y0 = Math.floor(v);
  const fx = u - x0, fy = v - y0;
  const out = [0, 0, 0, 0];
  for (const [dx, dy, wgt] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const tu = (((x0 + dx) % t.w) + t.w) % t.w, tv = (((y0 + dy) % t.h) + t.h) % t.h;
    const k = (tv * t.w + tu) * 4;
    for (let c = 0; c < 4; c++) out[c] += t.data[k + c] * wgt;
  }
  return out as [number, number, number, number];
}
