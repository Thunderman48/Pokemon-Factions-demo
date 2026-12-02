// Styles 1–3 (top-down flat, top-down with height, isometric with height), drawn with PixiJS.
// Static art (ground, cliff blocks, props, buildings) is baked once per tile size / building look;
// units are pooled sprites sorted by depth every frame; fog is drawn into a render texture and
// multiplied over the scene.
import {
  Application, Container, Mesh, MeshGeometry, Rectangle, RenderTexture, Sprite, Texture,
} from 'pixi.js';
import { CONFIG, type ViewStyleId } from '../config';
import { Projection, pmdRow, type ProjKind } from '../geo/projection';
import { buildingPolys, terrainPolys, type Poly } from '../geo/polys';
import { rasterize, texFromCanvas, type TexData } from '../geo/raster';
import { makeCanvas } from '../art/pixel';
import { EXPLORED, VISIBLE } from '../sim/fog';
import { Prop } from '../sim/map';
import type { Member, Squad } from '../sim/world';
import { frameAt } from '../sprites/pmd';
import { memberShown, pickSquad, squadsInRect, type ScreenPos } from './picking';
import { ringCanvas, SELECTED_COLOR, TEAM_COLORS } from './rings';
import type { View, ViewCtx } from './View';

const frameCache = new Map<string, Texture>();
const sheetCache = new Map<HTMLImageElement, Texture>();
const ringCache = new Map<string, { tex: Texture; ax: number; ay: number }>();

function nearest(tex: Texture, smooth = false): Texture {
  tex.source.scaleMode = smooth ? 'linear' : 'nearest';
  return tex;
}

function canvasFromImage(img: ImageData): HTMLCanvasElement {
  const c = makeCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

interface UnitSprites { body: Sprite; ring: Sprite; member: Member }

export class PixiView implements View {
  readonly id: ViewStyleId;
  readonly kind: ProjKind;
  readonly canvas: HTMLCanvasElement;
  private proj!: Projection;
  private root = new Container();
  private worldLayer = new Container();
  private objects = new Container();
  private fogRoot = new Container();
  private fogWorld = new Container();
  private fogSprite!: Sprite;
  private fogRT!: RenderTexture;
  private fogCanvas: HTMLCanvasElement;
  private fogTex: Texture;
  private fogVersion = -1;
  private fogWasEnabled: boolean | null = null;
  private units = new Map<number, UnitSprites>();
  private markers: Sprite[] = [];
  private staticTextures: Texture[] = [];
  private builtFor = '';
  private cam = { x: 0, y: 0 }; // world px at screen centre
  zoom = CONFIG.camera.startZoom;
  private sw = 0;
  private sh = 0;

  constructor(private app: Application, private ctx: ViewCtx, id: ViewStyleId, kind: ProjKind) {
    this.id = id;
    this.kind = kind;
    this.canvas = app.canvas;
    this.objects.sortableChildren = true;
    this.worldLayer.addChild(this.objects);
    this.root.addChild(this.worldLayer);
    this.fogRoot.addChild(this.fogWorld);
    const n = ctx.world.map.n;
    this.fogCanvas = makeCanvas(n, n);
    this.fogTex = Texture.from(this.fogCanvas);
    this.fogTex.source.scaleMode = 'linear';
  }

  async activate() {
    this.app.stage.addChild(this.root);
    this.rebuild();
  }

  deactivate() {
    this.app.stage.removeChild(this.root);
  }

  rebuild() {
    const key = `${this.ctx.tileSize}:${this.ctx.look}`;
    if (key === this.builtFor) return;
    const center = this.builtFor ? this.getCenter() : null;
    this.builtFor = key;
    this.proj = new Projection(this.kind, this.ctx.tileSize);
    this.bakeStatic();
    this.fogVersion = -1;
    if (center) this.setCenter(center.x, center.y);
  }

  // ---------------- static art ----------------

  private bakeStatic() {
    this.units.clear();
    this.markers = [];
    this.worldLayer.removeChildren();
    this.objects.removeChildren().forEach((c) => c.destroy());
    for (const t of this.staticTextures) t.destroy(true);
    this.staticTextures = [];
    this.fogWorld.removeChildren().forEach((c) => c.destroy());

    const { world, pack } = this.ctx;
    const map = world.map;
    const T = this.proj.T, n = map.n;
    const smooth = pack.smoothTerrain;
    const mk = (c: HTMLCanvasElement) => { const t = nearest(Texture.from(c), smooth); this.staticTextures.push(t); return t; };

    // 1. tile tops into one atlas (top-down squares)
    const atlas = makeCanvas(n * T, n * T);
    const actx = atlas.getContext('2d', { willReadFrequently: true })!;
    const mode = this.kind === 'flat' ? 'flat' : 'raised';
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) actx.putImageData(pack.tileTop(map, i, j, T, mode), i * T, j * T);

    const p = (x: number, y: number, z: number) => this.proj.p(x, y, z);
    const facePx = Math.max(1, Math.round(this.proj.H));
    const terrain = terrainPolys(map, T, facePx);
    const tex: Record<string, TexData> = { atlas: texFromCanvas(atlas), face: texFromCanvas(pack.cliffFace(T, facePx)) };
    const cam = this.proj.camVec(false);
    const facing = (q: Poly, c: [number, number, number]) => q.n[0] * c[0] + q.n[1] * c[1] + q.n[2] * c[2] > 1e-6;

    // 2. ground
    const fogPolys: Poly[] = [];
    if (this.kind === 'flat') {
      const s = new Sprite(mk(atlas));
      this.worldLayer.addChild(s);
      fogPolys.push(...terrain.tops);
    } else {
      const low = terrain.tops.filter((q) => q.owner < 0);
      const g = rasterize(low, p, tex, smooth, 1);
      const s = new Sprite(mk(canvasFromImage(g.img)));
      s.position.set(g.ox, g.oy);
      this.worldLayer.addChild(s);
      fogPolys.push(...low);
      // 3. raised blocks (plateau and ramp tiles with their visible cliff faces)
      const facesBy = new Map<number, Poly[]>();
      for (const f of terrain.faces) {
        if (!facing(f, cam)) continue;
        if (!facesBy.has(f.owner)) facesBy.set(f.owner, []);
        facesBy.get(f.owner)!.push(f);
      }
      const blocks: { k: number; key: number }[] = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (map.raised(i, j)) blocks.push({ k: map.idx(i, j), key: this.proj.keyBlock(i, j) });
      blocks.sort((a, b) => a.key - b.key);
      for (const b of blocks) {
        const polys = [...(facesBy.get(b.k) ?? []), terrain.tops[b.k]];
        const r = rasterize(polys, p, tex, smooth, 1);
        const s = new Sprite(mk(canvasFromImage(r.img)));
        s.position.set(r.ox, r.oy);
        s.zIndex = b.key;
        this.objects.addChild(s);
        fogPolys.push(...polys);
      }
    }
    this.worldLayer.addChild(this.objects);

    // 4. props
    const propTex = new Map<string, { tex: Texture; ax: number; ay: number }>();
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = map.idx(i, j);
        const pr = map.prop[k];
        if (pr === Prop.None) continue;
        const kind = pr === Prop.Tree ? 'tree' : pr === Prop.Rock ? 'rock' : 'bush';
        const v = map.variant[k] % 4;
        const key = `${kind}:${v}`;
        if (!propTex.has(key)) {
          const art = pack.prop(kind, v, T);
          propTex.set(key, { tex: mk(art.canvas), ax: art.anchorX, ay: art.anchorY });
        }
        const pt = propTex.get(key)!;
        const z = map.heightAt(i + 0.5, j + 0.5);
        const [sx, sy] = p(i + 0.5, j + 0.6, z);
        const s = new Sprite(pt.tex);
        s.position.set(Math.round(sx - pt.ax), Math.round(sy - pt.ay));
        s.zIndex = this.proj.keyAt(i + 0.5, j + 0.6, z);
        this.objects.addChild(s);
      }

    // 5. buildings
    const camObj = this.proj.camVec(true);
    for (const b of map.buildings) {
      const art = pack.building(b.kind, this.ctx.look, b.w, b.h, T);
      const btex: Record<string, TexData> = { front: texFromCanvas(art.front), side: texFromCanvas(art.side), roof: texFromCanvas(art.roofTex) };
      const polys = buildingPolys(b, art, T)
        .filter((q) => facing(q, camObj))
        .map((q) => ({ q, d: q.pts.reduce((s, v) => s + v[0] * camObj[0] + v[1] * camObj[1] + v[2] * camObj[2], 0) / q.pts.length }))
        .sort((a, c) => a.d - c.d)
        .map((e) => e.q);
      const r = rasterize(polys, (x, y, z) => this.proj.pObj(x, y, z), btex, smooth, 1);
      const s = new Sprite(mk(canvasFromImage(r.img)));
      s.position.set(r.ox, r.oy);
      s.zIndex = this.proj.keyBuilding(b);
      this.objects.addChild(s);
    }

    // 6. fog mesh: same surfaces as the terrain, in painter order, coloured by the fog texture
    this.buildFogMesh(fogPolys);
  }

  private buildFogMesh(polys: Poly[]) {
    const n = this.ctx.world.map.n;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const q of polys) {
      const base = pos.length / 2;
      // sample the fog of the owning tile for faces (nudge toward its centre)
      let ci = 0, cj = 0;
      if (q.owner >= 0) { ci = (q.owner % n) + 0.5; cj = Math.floor(q.owner / n) + 0.5; }
      for (const v of q.pts) {
        const [sx, sy] = this.proj.p(v[0], v[1], v[2]);
        pos.push(sx, sy);
        let ux = v[0], uy = v[1];
        if (q.tex === 'face') { ux += (ci - ux) * 0.3; uy += (cj - uy) * 0.3; }
        uv.push(ux / n, uy / n);
      }
      for (let k = 1; k + 1 < q.pts.length; k++) idx.push(base, base + k, base + k + 1);
    }
    const geometry = new MeshGeometry({ positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) });
    const mesh = new Mesh({ geometry, texture: this.fogTex });
    this.fogWorld.addChild(mesh);
  }

  // ---------------- per frame ----------------

  private resizeIfNeeded() {
    const w = this.app.screen.width, h = this.app.screen.height;
    if (w === this.sw && h === this.sh && this.fogRT) return;
    this.sw = w; this.sh = h;
    this.fogRT?.destroy(true);
    this.fogRT = RenderTexture.create({ width: w, height: h, resolution: this.app.renderer.resolution });
    if (this.fogSprite) this.fogSprite.texture = this.fogRT;
    else {
      this.fogSprite = new Sprite(this.fogRT);
      this.fogSprite.blendMode = 'multiply';
    }
    this.root.addChild(this.fogSprite);
  }

  render(dt: number) {
    this.resizeIfNeeded();
    this.clampCamera();
    const z = this.zoom;
    const ox = Math.round(this.sw / 2 - this.cam.x * z), oy = Math.round(this.sh / 2 - this.cam.y * z);
    this.worldLayer.position.set(ox, oy);
    this.worldLayer.scale.set(z);
    this.fogWorld.position.set(ox, oy);
    this.fogWorld.scale.set(z);

    this.syncUnits();
    this.syncMarkers(dt);
    this.syncFog();
  }

  private ringTex(shadow: number, selected: boolean) {
    const key = `${shadow}:${selected}`;
    let r = ringCache.get(key);
    if (!r) {
      const c = ringCanvas(shadow, selected);
      r = { tex: nearest(Texture.from(c.canvas)), ax: c.ax, ay: c.ay };
      ringCache.set(key, r);
    }
    return r;
  }

  private frameTex(species: string, anim: 'idle' | 'walk' | 'attack', row: number, frame: number): Texture {
    const key = `${species}:${anim}:${row}:${frame}`;
    let t = frameCache.get(key);
    if (!t) {
      const a = this.ctx.sprites[species].anims[anim];
      let sheet = sheetCache.get(a.img);
      if (!sheet) { sheet = nearest(Texture.from(a.img)); sheetCache.set(a.img, sheet); }
      t = new Texture({ source: sheet.source, frame: new Rectangle(frame * a.fw, row * a.fh, a.fw, a.fh) });
      frameCache.set(key, t);
    }
    return t;
  }

  private syncUnits() {
    const { world, sprites } = this.ctx;
    const seen = new Set<number>();
    for (const m of world.members) {
      seen.add(m.id);
      let u = this.units.get(m.id);
      if (!u) {
        u = { body: new Sprite(), ring: new Sprite(), member: m };
        u.body.anchor.set(0.5, 0.5);
        this.objects.addChild(u.ring, u.body);
        this.units.set(m.id, u);
      }
      const shown = memberShown(this.ctx, m);
      u.body.visible = u.ring.visible = shown;
      if (!shown) continue;
      const sp = sprites[m.squad.species];
      const [sx, sy] = this.proj.p(m.x, m.y, m.z);
      const [dx, dy] = this.proj.screenDir(m.fx, m.fy);
      const a = sp.anims[m.anim];
      u.body.texture = this.frameTex(m.squad.species, m.anim, pmdRow(dx, dy), frameAt(a, m.animTime));
      const rx = Math.round(sx), ry = Math.round(sy);
      u.body.position.set(rx, ry - a.footY);
      const key = this.proj.keyAt(m.x, m.y, m.z);
      u.body.zIndex = key + 0.0005;
      const sel = world.selected.has(m.squad);
      const rt = this.ringTex(sp.shadow, sel);
      u.ring.texture = rt.tex;
      u.ring.position.set(rx - rt.ax, ry - rt.ay);
      u.ring.tint = sel ? SELECTED_COLOR : TEAM_COLORS[m.squad.team];
      u.ring.zIndex = key + 0.0001;
    }
    if (seen.size !== this.units.size)
      for (const [id, u] of this.units) if (!seen.has(id)) { u.body.destroy(); u.ring.destroy(); this.units.delete(id); }
  }

  private syncMarkers(_dt: number) {
    const ms = this.ctx.markers;
    while (this.markers.length < ms.length) {
      const s = new Sprite();
      this.objects.addChild(s);
      this.markers.push(s);
    }
    this.markers.forEach((s, k) => {
      const m = ms[k];
      s.visible = !!m;
      if (!m) return;
      const rt = this.ringTex(2, true);
      const z = this.ctx.world.map.heightAt(m.x, m.y);
      const [sx, sy] = this.proj.p(m.x, m.y, z);
      const sc = 1 + m.age * 1.2;
      s.texture = rt.tex;
      s.scale.set(sc);
      s.position.set(sx - rt.ax * sc, sy - rt.ay * sc);
      s.tint = m.color;
      s.alpha = Math.max(0, 1 - m.age / 0.6);
      s.zIndex = this.proj.keyAt(m.x, m.y, z) - 0.001;
    });
  }

  private syncFog() {
    const fog = this.ctx.fog;
    this.fogSprite.visible = fog.enabled;
    if (!fog.enabled) return;
    if (fog.version !== this.fogVersion || this.fogWasEnabled !== fog.enabled) {
      this.fogVersion = fog.version;
      this.fogWasEnabled = fog.enabled;
      const n = fog.n;
      const c2 = this.fogCanvas.getContext('2d')!;
      const img = c2.createImageData(n, n);
      const f = CONFIG.fog;
      for (let k = 0; k < n * n; k++) {
        const s = fog.state[k];
        const g = Math.round(255 * (s === VISIBLE ? f.visible : s === EXPLORED ? f.explored : f.unexplored));
        img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = g;
        img.data[k * 4 + 3] = 255;
      }
      c2.putImageData(img, 0, 0);
      this.fogTex.source.update();
    }
    this.app.renderer.render({ container: this.fogRoot, target: this.fogRT, clear: true, clearColor: [1, 1, 1, 1] });
  }

  // ---------------- camera ----------------

  getCenter() {
    const [x, y] = this.proj.unproject(this.cam.x, this.cam.y, 0);
    return { x, y };
  }

  setCenter(x: number, y: number) {
    const [sx, sy] = this.proj.p(x, y, 0);
    this.cam.x = sx; this.cam.y = sy;
  }

  setZoom(z: number) {
    this.zoom = Math.max(CONFIG.camera.zoomMin, Math.min(CONFIG.camera.zoomMax, z));
  }

  panBy(dx: number, dy: number) {
    this.cam.x += dx / this.zoom;
    this.cam.y += dy / this.zoom;
  }

  zoomAt(factor: number, sx: number, sy: number) {
    const before = this.toWorldPx(sx, sy);
    this.setZoom(this.zoom * factor);
    const after = this.toWorldPx(sx, sy);
    this.cam.x += before[0] - after[0];
    this.cam.y += before[1] - after[1];
  }

  private clampCamera() {
    const n = this.ctx.world.map.n;
    const c = this.getCenter();
    const x = Math.max(0, Math.min(n, c.x)), y = Math.max(0, Math.min(n, c.y));
    if (x !== c.x || y !== c.y) this.setCenter(x, y);
  }

  private toWorldPx(sx: number, sy: number): [number, number] {
    return [(sx - this.sw / 2) / this.zoom + this.cam.x, (sy - this.sh / 2) / this.zoom + this.cam.y];
  }

  private toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.cam.x) * this.zoom + this.sw / 2, (wy - this.cam.y) * this.zoom + this.sh / 2];
  }

  // ---------------- picking ----------------

  screenToGround(sx: number, sy: number) {
    const map = this.ctx.world.map;
    const [wx, wy] = this.toWorldPx(sx, sy);
    if (this.proj.H === 0) {
      const [x, y] = this.proj.unproject(wx, wy, 0);
      return { x, y };
    }
    for (const z of [1, 0]) {
      const [x, y] = this.proj.unproject(wx, wy, z);
      if (map.inside(Math.floor(x), Math.floor(y)) && Math.abs(map.heightAt(x, y) - z) < 0.01) return { x, y };
    }
    let z = 0.5;
    for (let k = 0; k < 8; k++) {
      const [x, y] = this.proj.unproject(wx, wy, z);
      const nz = map.heightAt(x, y);
      if (Math.abs(nz - z) < 0.01) return { x, y };
      z = nz;
    }
    const [x, y] = this.proj.unproject(wx, wy, 0);
    return { x, y };
  }

  private memberScreen = (m: Member): ScreenPos | null => {
    const [wx, wy] = this.proj.p(m.x, m.y, m.z);
    const [x, y] = this.toScreen(wx, wy);
    return { x, y, scale: this.zoom, depth: this.proj.keyAt(m.x, m.y, m.z) };
  };

  pickSquad(sx: number, sy: number): Squad | null {
    return pickSquad(this.ctx, this.memberScreen, sx, sy);
  }

  squadsInRect(x0: number, y0: number, x1: number, y1: number, team: number): Squad[] {
    return squadsInRect(this.ctx, this.memberScreen, x0, y0, x1, y1, team);
  }

  viewCorners() {
    return [[0, 0], [this.sw, 0], [this.sw, this.sh], [0, this.sh]].map(([sx, sy]) => {
      const [wx, wy] = this.toWorldPx(sx, sy);
      const [x, y] = this.proj.unproject(wx, wy, 0);
      return { x, y };
    });
  }
}
