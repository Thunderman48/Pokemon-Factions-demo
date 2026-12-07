// Classic / Pixel art on big maps: the whole map is painted at the start, but each chunk's pictures stay
// compressed (PNG) in memory. Only chunks near the camera are unpacked onto the GPU, together with their
// occluders, trees, rocks and tall grass; chunks far from the camera are freed again. Chunks are loaded
// nearest first, a few at a time, with a margin around the screen so panning normally never shows a hole.
import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { BakeResult, Inst } from '../render/bake';
import type { Img } from '../render/atlas';
import type { Chunk } from '../render/terrain';

export interface Sway { s: Sprite; phase: number; amp: number }
export interface Anim { s: Sprite; frames: Texture[]; phase: number }
export interface WorldRect { x0: number; y0: number; x1: number; y1: number }

interface Cell {
  index: number;
  x: number; y: number; w: number; h: number;
  chunk: Chunk | null;
  occ: number[]; // indices into result.occluders
  insts: number[]; // indices into result.instances
  state: 'cold' | 'loading' | 'hot';
  /** Set when a load finishes after the cell was given up (it is thrown away). */
  cancelled: boolean;
  sprites: Sprite[];
  textures: Texture[];
  bitmaps: ImageBitmap[];
  sway: Sway[];
  anims: Anim[];
}

/** How the view creates sprites for one instance (anchor, scale, sway and animations are the view's look). */
export type MakeInst = (inst: Inst) => { s: Sprite; sway?: Sway; anim?: Anim };

const nearestTex = (t: Texture) => { t.source.scaleMode = 'nearest'; return t; };

function rawTexture(img: { w: number; h: number; data: Uint8ClampedArray }): Texture {
  const c = document.createElement('canvas');
  c.width = img.w; c.height = img.h;
  c.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.w, img.h), 0, 0);
  return nearestTex(Texture.from(c));
}

export class ChunkStream {
  private cells: Cell[] = [];
  private loading = 0;
  /** Chunks unpacked at once (decoding runs off the main thread). */
  maxParallel = 4;
  /** World px around the screen that are loaded ahead, and how far out a chunk is kept before it is freed. */
  margin: number;
  keep: number;
  private changed = true;
  private swayAll: Sway[] = [];
  private animsAll: Anim[] = [];
  private destroyed = false;

  constructor(
    private r: BakeResult,
    private layers: { ground: Container; water: Container; objects: Container },
    private makeInst: MakeInst,
    chunkPx: number,
  ) {
    this.margin = chunkPx * 0.5;
    this.keep = chunkPx * 1.5;
    const byCell = new Map<number, Chunk>();
    for (const c of r.chunks) byCell.set(c.cell ?? -1, c);
    // cell rectangles come from the chunk grid; cells with no ground still hold props or occluders
    const first = r.chunks[0];
    const gx0 = first ? first.x : 0, gy0 = first ? first.y : 0;
    const size = first ? Math.max(...r.chunks.map((c) => c.w)) : chunkPx;
    for (let index = 0; index < r.cols * r.rows; index++) {
      const col = index % r.cols, row = (index - col) / r.cols;
      const ch = byCell.get(index) ?? null;
      this.cells.push({
        index, x: ch ? ch.x : gx0 + col * size, y: ch ? ch.y : gy0 + row * size, w: ch ? ch.w : size, h: ch ? ch.h : size,
        chunk: ch, occ: [], insts: [], state: 'cold', cancelled: false, sprites: [], textures: [], bitmaps: [], sway: [], anims: [],
      });
    }
    r.occluders.forEach((o, i) => this.cells[o.cell]?.occ.push(i));
    r.instances.forEach((inst, i) => this.cells[inst.cell]?.insts.push(i));
  }

  /** Wind sway and animated props of the loaded chunks. */
  get sway() { this.refreshLists(); return this.swayAll; }
  get anims() { this.refreshLists(); return this.animsAll; }

  private refreshLists() {
    if (!this.changed) return;
    this.changed = false;
    this.swayAll = this.cells.flatMap((c) => c.sway);
    this.animsAll = this.cells.flatMap((c) => c.anims);
  }

  private dist(c: Cell, v: WorldRect) {
    const dx = Math.max(0, v.x0 - (c.x + c.w), c.x - v.x1), dy = Math.max(0, v.y0 - (c.y + c.h), c.y - v.y1);
    return Math.max(dx, dy);
  }

  /** Each frame: start loading the chunks the screen needs (nearest first) and free the far ones. */
  update(v: WorldRect) {
    for (const c of this.cells) if (c.state !== 'cold' && this.dist(c, v) > this.keep) this.unload(c);
    if (this.loading >= this.maxParallel) return;
    const want = this.cells.filter((c) => c.state === 'cold' && this.dist(c, v) <= this.margin).sort((a, b) => this.dist(a, v) - this.dist(b, v));
    for (const c of want) {
      if (this.loading >= this.maxParallel) break;
      void this.load(c);
    }
  }

  /** Loads everything the screen needs right now (used before the first frame of new art). */
  async loadNow(v: WorldRect) {
    const want = this.cells.filter((c) => this.dist(c, v) <= this.margin);
    await Promise.all(want.map((c) => (c.state === 'cold' ? this.load(c) : this.waitFor(c))));
  }

  private waitFor(c: Cell): Promise<void> {
    return new Promise((res) => { const t = () => (c.state === 'loading' ? setTimeout(t, 16) : res()); t(); });
  }

  private async image(img: Img | { w: number; h: number; data: Uint8ClampedArray; png?: Blob | null }, c: Cell): Promise<Texture> {
    if (img.png) {
      const bmp = await createImageBitmap(img.png);
      c.bitmaps.push(bmp);
      return nearestTex(Texture.from(bmp));
    }
    return rawTexture(img);
  }

  private async load(c: Cell) {
    c.state = 'loading';
    c.cancelled = false;
    this.loading++;
    try {
      const ch = c.chunk;
      const land = ch && (ch.png || ch.data.length) ? await this.image({ w: ch.w, h: ch.h, data: ch.data, png: ch.png }, c) : null;
      const water = ch && (ch.waterPng || ch.water) ? await this.image({ w: ch.w, h: ch.h, data: ch.water ?? new Uint8ClampedArray(0), png: ch.waterPng }, c) : null;
      const pages = new Map<number, Texture>();
      for (const i of c.occ) {
        const p = this.r.occluders[i].frame.page;
        if (!pages.has(p)) pages.set(p, await this.image(this.r.occPages[p], c));
      }
      if (c.cancelled || this.destroyed) { this.free(c, [land, water, ...pages.values()]); return; }
      if (land) c.textures.push(land);
      if (water) c.textures.push(water);
      c.textures.push(...pages.values());
      if (land) { const s = new Sprite(land); s.position.set(c.x, c.y); this.layers.ground.addChild(s); c.sprites.push(s); }
      if (water) { const s = new Sprite(water); s.position.set(c.x, c.y); this.layers.water.addChild(s); c.sprites.push(s); }
      for (const i of c.occ) {
        const o = this.r.occluders[i];
        const t = new Texture({ source: pages.get(o.frame.page)!.source, frame: new Rectangle(o.frame.x, o.frame.y, o.frame.w, o.frame.h) });
        c.textures.push(t);
        const s = new Sprite(t);
        s.position.set(o.x, o.y);
        s.zIndex = o.key;
        this.layers.objects.addChild(s);
        c.sprites.push(s);
      }
      for (const i of c.insts) {
        const made = this.makeInst(this.r.instances[i]);
        this.layers.objects.addChild(made.s);
        c.sprites.push(made.s);
        if (made.sway) c.sway.push(made.sway);
        if (made.anim) c.anims.push(made.anim);
      }
      c.state = 'hot';
      this.changed = true;
    } finally {
      this.loading--;
    }
  }

  private free(c: Cell, textures: (Texture | null)[]) {
    for (const t of textures) t?.destroy(true);
    for (const b of c.bitmaps) b.close();
    c.bitmaps = [];
    c.state = 'cold';
  }

  private unload(c: Cell) {
    if (c.state === 'loading') { c.cancelled = true; return; }
    for (const s of c.sprites) s.destroy();
    // sub-textures share their page's source: destroy the views first, then the sources
    for (const t of c.textures) t.destroy(false);
    for (const t of c.textures) if (!t.source.destroyed) t.source.destroy();
    this.free(c, []);
    c.sprites = []; c.textures = []; c.sway = []; c.anims = [];
    this.changed = true;
  }

  /** Numbers for the benchmark. */
  stats() {
    let hot = 0, gpuBytes = 0, pngBytes = 0, sprites = 0;
    for (const c of this.cells) {
      if (c.state === 'hot') { hot++; sprites += c.sprites.length; }
      for (const b of c.bitmaps) gpuBytes += b.width * b.height * 4;
      if (c.chunk?.png) pngBytes += c.chunk.png.size + (c.chunk.waterPng?.size ?? 0);
    }
    for (const p of this.r.occPages) if (p.png) pngBytes += p.png.size;
    return { cells: this.cells.length, hot, sprites, gpuMB: gpuBytes / 1048576, compressedMB: pngBytes / 1048576 };
  }

  destroy() {
    this.destroyed = true;
    for (const c of this.cells) this.unload(c);
  }
}
