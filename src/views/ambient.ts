// Ambient life, drawn live in every art style (inside the world layer, so Retro pixelizes it too):
// light chimney smoke, sparkles on open water, butterflies over flowers and the odd flock of birds
// crossing the map with their shadows. Look only, no gameplay effect. Numbers in CONFIG.art.ambient.
// Flags wave in the GPU styles' vertex shader (see Prim.wave), not here.
import { Container, Sprite, Texture } from 'pixi.js';
import { CONFIG } from '../config';
import type { Projection } from '../geo/projection';
import { buildingModel } from '../models/buildings';
import { Ground, type GameMap } from '../sim/map';
import { lerp, mixColor, softDot } from './vfx';

interface Puff { s: Sprite; x: number; y: number; z: number; age: number; life: number }
interface Glint { s: Sprite; age: number; life: number }
interface Fly { s: Sprite; hx: number; hy: number; hz: number; ph: number; sp: number; flap: number }
interface Bird { s: Sprite; sh: Sprite; x: number; y: number; z: number; ph: number }

/** Tiny pixel sprites drawn by code: rows of characters, '.' clear, 'W' white (tinted), 'D' dark. */
function pixelTex(rows: string[]): Texture {
  const h = rows.length, w = rows[0].length;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const ch = rows[j][i];
      if (ch === '.') continue;
      g.fillStyle = ch === 'W' ? '#ffffff' : ch === 'L' ? '#d8d8d8' : '#302830';
      g.fillRect(i, j, 1, 1);
    }
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  return t;
}

const FLY_OPEN = pixelTex(['WW.D.WW', 'WWWDWWW', '.WWDWW.', '.LL.LL.']);
const FLY_SHUT = pixelTex(['..WDW..', '..WDW..', '..WDW..', '...D...']);
const BIRD_UP = pixelTex(['DD.......DD', '..D.....D..', '...DDDDD...', '.....D.....']);
const BIRD_DOWN = pixelTex(['....DDD....', '...D.D.D...', '..D.....D..', '.D.......D.']);
const FLY_COLORS = [0xf8f8f0, 0xf8e070, 0xf8a8c8, 0xa0d0f8];

export class Ambient {
  /** Under the objects: water sparkles and bird shadows. */
  readonly low = new Container();
  /** Over the objects: chimney smoke and birds. */
  readonly high = new Container();
  private proj: Projection | null = null;
  private map: GameMap | null = null;
  private chimneys: [number, number, number][] = [];
  private water: number[] = [];
  private puffs: Puff[] = [];
  private glints: Glint[] = [];
  private flies: Fly[] = [];
  private birds: Bird[] = [];
  private smokeTex = softDot(64, 0.35);
  private glintTex = softDot(16, 0.15);
  private pool: Sprite[] = [];
  private time = 0;
  private acc = 0;
  private nextFlock = 6;
  private rnd = 7;

  private random() {
    this.rnd = (this.rnd * 16807) % 2147483647;
    return this.rnd / 2147483647;
  }

  private sprite(tex: Texture, layer: Container): Sprite {
    const s = this.pool.pop() ?? new Sprite();
    s.texture = tex; s.anchor.set(0.5); s.visible = true; s.alpha = 1; s.tint = 0xffffff; s.blendMode = 'normal'; s.scale.set(1);
    layer.addChild(s);
    return s;
  }

  private free(s: Sprite) {
    s.visible = false;
    s.parent?.removeChild(s);
    this.pool.push(s);
  }

  /** Called after every rebuild: `objects` is the depth-sorted layer butterflies fly in. */
  setScene(map: GameMap, proj: Projection, objects: Container) {
    this.map = map; this.proj = proj;
    for (const p of this.puffs) this.free(p.s);
    for (const g of this.glints) this.free(g.s);
    for (const f of this.flies) this.free(f.s);
    for (const b of this.birds) { this.free(b.s); this.free(b.sh); }
    this.puffs = []; this.glints = []; this.flies = []; this.birds = [];
    const A = CONFIG.art.ambient;
    // chimney tops (finished buildings only)
    this.chimneys = [];
    for (const b of map.buildings) {
      if (b.construction) continue;
      for (const p of buildingModel(b)) if (p.emit === 'smoke' && p.t === 'box')
        this.chimneys.push([b.x + (p.min[0] + p.max[0]) / 2, b.y + (p.min[1] + p.max[1]) / 2, b.level + p.max[2]]);
    }
    // open water (all eight neighbours water too, so no sparkle lands on a curved shore)
    this.water = [];
    const flowers: number[] = [];
    for (let j = 1; j < map.n - 1; j++)
      for (let i = 1; i < map.n - 1; i++) {
        const k = map.idx(i, j);
        if (map.ground[k] === Ground.Flowers && map.inPlay(i, j)) flowers.push(k);
        if (map.ground[k] !== Ground.Water) continue;
        let open = true;
        for (let b = -1; b <= 1 && open; b++) for (let a = -1; a <= 1; a++) if (!map.isWater(i + a, j + b)) { open = false; break; }
        if (open) this.water.push(k);
      }
    // butterflies, homed on flower tiles
    const nFly = Math.min(A.butterfliesMax, Math.round(flowers.length * A.butterfliesPerFlower));
    for (let f = 0; f < nFly; f++) {
      const k = flowers[Math.floor(this.random() * flowers.length)];
      const s = this.sprite(FLY_OPEN, objects);
      s.tint = FLY_COLORS[f % FLY_COLORS.length];
      this.flies.push({ s, hx: (k % map.n) + 0.5, hy: Math.floor(k / map.n) + 0.5, hz: map.level[k], ph: this.random() * 100, sp: 0.6 + this.random() * 0.6, flap: 9 + this.random() * 5 });
    }
  }

  update(dt: number) {
    const map = this.map, proj = this.proj;
    if (!map || !proj) return;
    const A = CONFIG.art.ambient;
    this.time += dt;
    this.acc += dt;
    const step = 1 / 20;
    while (this.acc >= step) {
      this.acc -= step;
      for (const [x, y, z] of this.chimneys)
        if (this.random() < A.smokeRate * step) {
          const s = this.sprite(this.smokeTex, this.high);
          this.puffs.push({ s, x: x + (this.random() - 0.5) * 0.06, y: y + (this.random() - 0.5) * 0.06, z, age: 0, life: A.smokeLife * (0.8 + this.random() * 0.4) });
        }
      const nGlint = this.water.length * A.sparklesPerTile * step;
      for (let n = Math.floor(nGlint) + (this.random() < nGlint % 1 ? 1 : 0); n > 0; n--) {
        const k = this.water[Math.floor(this.random() * this.water.length)];
        const x = (k % map.n) + this.random(), y = Math.floor(k / map.n) + this.random();
        const s = this.sprite(this.glintTex, this.low);
        s.blendMode = 'add';
        const [sx, sy] = proj.p(x, y, map.level[k] - 0.14);
        s.position.set(sx, sy);
        this.glints.push({ s, age: 0, life: A.sparkleLife * (0.6 + this.random() * 0.8) });
      }
    }
    if ((this.nextFlock -= dt) <= 0) {
      this.nextFlock = A.flockEvery * (0.6 + this.random() * 0.8);
      this.spawnFlock();
    }
    const tile = proj.T;
    // chimney smoke: thin, pale and slow, unlike the dark damage plumes
    for (let k = this.puffs.length - 1; k >= 0; k--) {
      const p = this.puffs[k];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) { this.free(p.s); this.puffs.splice(k, 1); continue; }
      p.x += A.smokeDrift * dt * 0.5; p.y -= A.smokeDrift * dt * 0.5; p.z += A.smokeRise * dt;
      const [sx, sy] = proj.p(p.x, p.y, p.z);
      p.s.position.set(sx, sy);
      p.s.scale.set((tile * lerp(A.smokeSize, A.smokeSize * 3, Math.sqrt(t))) / 64);
      p.s.tint = mixColor(0xc8c4c0, 0xf0f0f0, t);
      p.s.alpha = Math.min(1, t * 6) * (1 - t) * A.smokeAlpha;
    }
    for (let k = this.glints.length - 1; k >= 0; k--) {
      const g = this.glints[k];
      g.age += dt;
      const t = g.age / g.life;
      if (t >= 1) { this.free(g.s); this.glints.splice(k, 1); continue; }
      const b = Math.sin(t * Math.PI);
      g.s.scale.set((tile * A.sparkleSize * (0.6 + b * 0.4)) / 16 * 1.6, (tile * A.sparkleSize * (0.6 + b * 0.4)) / 16 * 0.7);
      g.s.alpha = b * A.sparkleAlpha;
    }
    // butterflies wander in loops around their flowers, flapping
    for (const f of this.flies) {
      const u = this.time * f.sp + f.ph;
      const x = f.hx + Math.sin(u * 0.9) * 0.9 + Math.sin(u * 2.3) * 0.25, y = f.hy + Math.cos(u * 0.7) * 0.9 + Math.sin(u * 1.9) * 0.25;
      const z = map.heightAt(x, y) + 0.35 + Math.sin(u * 1.6) * 0.12;
      const [sx, sy] = proj.p(x, y, z);
      f.s.position.set(Math.round(sx), Math.round(sy));
      f.s.texture = Math.sin(this.time * f.flap + f.ph) > 0 ? FLY_OPEN : FLY_SHUT;
      f.s.zIndex = proj.keyAt(x, y, z);
    }
    // birds: straight across the map high up, shadows on the ground
    for (let k = this.birds.length - 1; k >= 0; k--) {
      const b = this.birds[k];
      b.x += A.birdSpeed * dt * 0.8; b.y -= A.birdSpeed * dt * 0.35;
      if (b.x > map.n + 4 || b.y < -4) { this.free(b.s); this.free(b.sh); this.birds.splice(k, 1); continue; }
      const [sx, sy] = proj.p(b.x, b.y, b.z + Math.sin(this.time * 1.3 + b.ph) * 0.1);
      b.s.position.set(Math.round(sx), Math.round(sy));
      b.s.texture = Math.sin(this.time * 7 + b.ph) > -0.3 ? BIRD_UP : BIRD_DOWN;
      const gx = b.x + b.z * 0.35, gy = b.y + b.z * 0.35; // shadows fall away from the sun (top-left)
      const [hx, hy] = proj.p(gx, gy, map.inside(Math.floor(gx), Math.floor(gy)) ? map.heightAt(gx, gy) : 0);
      b.sh.position.set(hx, hy);
    }
  }

  private spawnFlock() {
    const map = this.map!, A = CONFIG.art.ambient;
    const n = 3 + Math.floor(this.random() * 3);
    // enter from the left/bottom edge, fly toward the top-right
    const x0 = -3, y0 = map.n * (0.35 + this.random() * 0.6);
    for (let i = 0; i < n; i++) {
      const s = this.sprite(i % 2 ? BIRD_DOWN : BIRD_UP, this.high);
      const sh = this.sprite(this.glintTex, this.low);
      sh.tint = 0x000000; sh.alpha = A.birdShadowAlpha; sh.scale.set((this.proj!.T * 0.3) / 16, (this.proj!.T * 0.14) / 16);
      const row = i - (n - 1) / 2; // a loose V
      this.birds.push({ s, sh, x: x0 - Math.abs(row) * 0.9 + this.random() * 0.3, y: y0 + row * 0.8, z: A.birdHeight + this.random() * 0.6, ph: this.random() * 10 });
    }
  }
}
