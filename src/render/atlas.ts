// Shelf packer: copies many small RGBA images into a few atlas pages (each at most 2048 px,
// safe for iPad GPUs).

export interface Img {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** The same pixels compressed as PNG (set by the bake worker; then `data` is empty). */
  png?: Blob;
}

export interface AtlasPage extends Img {}

export interface AtlasFrame {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX = 2048;

export function packAtlas(imgs: Img[]): { pages: AtlasPage[]; frames: AtlasFrame[] } {
  const order = imgs.map((im, i) => ({ im, i })).sort((a, b) => b.im.h - a.im.h);
  const frames: AtlasFrame[] = new Array(imgs.length);
  const pagesLayout: { w: number; h: number; items: { i: number; x: number; y: number }[] }[] = [];
  let page = { w: 0, h: 0, items: [] as { i: number; x: number; y: number }[] };
  let x = 0, y = 0, rowH = 0;
  const newPage = () => {
    pagesLayout.push(page);
    page = { w: 0, h: 0, items: [] };
    x = 0; y = 0; rowH = 0;
  };
  for (const { im, i } of order) {
    const w = im.w + 1, h = im.h + 1;
    if (x + w > MAX) { x = 0; y += rowH; rowH = 0; }
    if (y + h > MAX) newPage();
    page.items.push({ i, x, y });
    frames[i] = { page: pagesLayout.length, x, y, w: im.w, h: im.h };
    x += w;
    rowH = Math.max(rowH, h);
    page.w = Math.max(page.w, x);
    page.h = Math.max(page.h, y + rowH);
  }
  if (page.items.length) pagesLayout.push(page);
  const pages: AtlasPage[] = pagesLayout.map((p) => {
    const w = Math.max(1, p.w), h = Math.max(1, p.h);
    const data = new Uint8ClampedArray(w * h * 4);
    for (const it of p.items) {
      const im = imgs[it.i];
      for (let row = 0; row < im.h; row++)
        data.set(im.data.subarray(row * im.w * 4, (row + 1) * im.w * 4), ((it.y + row) * w + it.x) * 4);
    }
    return { w, h, data };
  });
  return { pages, frames };
}
