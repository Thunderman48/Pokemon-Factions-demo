// The isometric view, drawn with PixiJS. Static art (terrain, water, cliff occluders, props,
// buildings) comes pre-baked from the art worker; units are pooled sprites sorted by depth every
// frame; fog is drawn into a render texture and multiplied over the scene; runtime shaders animate
// water and colour-grade the world per art pack.
import {
  Application, BufferImageSource, ColorMatrixFilter, Container, Matrix, Graphics, Mesh, MeshGeometry, Rectangle, RenderTexture, Sprite, Texture,
} from 'pixi.js';
import { CONFIG } from '../config';
import { Projection, pmdRow } from '../geo/projection';
import { makeCanvas } from '../art/pixel';
import { fbm } from '../render/util';
import { getPixelPack } from '../packs';
import { CHUNK, type BakeResult } from '../render/bake';
import { DATA } from '../data';
import { ChunkStream, type Anim, type Sway } from './chunkStream';
import { CombatFx } from '../vfx/combatFx';
import { drawQueueLines } from './queueLines';
import { drawDebug } from './debugOverlay';
import { solidTex } from '../vfx/solid';
import { TUNE } from '../vfx/tuning';
import { BakeClient } from '../render/client';
import { makeProj, terrainPolys } from '../render/terrain';
import { EXPLORED, UNEXPLORED, VISIBLE } from '../sim/fog';
import { DT, type Member, type SimEvent, type Squad } from '../sim/world';
import { len } from '../sim/fmath';
import type { Building } from '../sim/map';
import { frameAnchor, frameAt, type AnimName } from '../sprites/pmd';
import { hash2 } from '../render/util';
import { GradeFilter, TiltShiftFilter, WaterFilter } from './filters';
import { buildGpuScene, type GpuScene } from '../gpu/scene';
import { PLAYER } from '../sim/scene';
import { GPU_STYLES, gpuStyleOf, RETRO } from '../gpu/styles';
import { GPU_PACKS } from '../packs';
import { drawPos, memberShown, pickSquad, squadsInRect, type ScreenPos } from './picking';
import { drawHpBar } from './hpBars';
import { ringCanvas, SELECTED_COLOR, shadowCanvas, TEAM_COLORS } from './rings';
import { Ambient } from './ambient';
import { BuildingVfx } from './vfx';
import { silhouetteTex, Xray } from './xray';
import type { View, ViewCtx } from './View';

const frameCache = new Map<string, Texture>();
const sheetCache = new Map<HTMLImageElement, Texture>();
const ringCache = new Map<string, { tex: Texture; ax: number; ay: number }>();

function nearest(tex: Texture): Texture {
  tex.source.scaleMode = 'nearest';
  return tex;
}

function bufTex(w: number, h: number, data: Uint8ClampedArray, smooth = false): Texture {
  const source = new BufferImageSource({
    resource: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: w, height: h, scaleMode: smooth ? 'linear' : 'nearest',
  });
  return new Texture({ source });
}

/** Unit screen vectors of the PMD sheet rows: down, down-right, right, up-right, up, up-left, left, down-left. */
const FACING8 = [[0, 1], [Math.SQRT1_2, Math.SQRT1_2], [1, 0], [Math.SQRT1_2, -Math.SQRT1_2], [0, -1], [-Math.SQRT1_2, -Math.SQRT1_2], [-1, 0], [-Math.SQRT1_2, Math.SQRT1_2]];

interface UnitSprites { body: Sprite; ring: Sprite; shadow: Sprite; flash: Sprite; member: Member }
/** A fainted member: plays Faint (or Hurt), then the Poké Ball recall. View only: it is out of the game. */
interface Corpse { id: number; body: Sprite; red: Sprite; species: string; anim: AnimName; x: number; y: number; z: number; fx: number; fy: number; start: number; recall: number }

export class IsoView implements View {
  readonly canvas: HTMLCanvasElement;
  private proj!: Projection;
  /** The view's stage node: `root` (world and fog, which the tilt-shift may blur) and the HP bars over it. */
  private top = new Container();
  private root = new Container();
  private tilt = [new TiltShiftFilter([1, 0], false), new TiltShiftFilter([0, 1], true)];
  private tiltOn = false;
  private worldLayer = new Container();
  private waterLayer = new Container();
  private groundLayer = new Container();
  private objects = new Container();
  /** Damaged-building smoke and fire, drawn over the objects. */
  private vfx = new BuildingVfx();
  /** Chimney smoke, water sparkles, butterflies and birds. */
  private ambient = new Ambient();
  /** Outlines of units hidden behind buildings. */
  private xray = new Xray();
  private fogRoot = new Container();
  private fogWorld = new Container();
  private retiredFogTex: Texture[] = [];
  private fogSprite!: Sprite;
  private fogRT!: RenderTexture;
  private fogCanvas: HTMLCanvasElement;
  private fogTex: Texture;
  private fogVersion = -1;
  private fogWasEnabled: boolean | null = null;
  private units = new Map<number, UnitSprites>();
  /** Animation state per member (drawing only: the simulation doesn't know about animations). */
  private unitAnims = new Map<number, { anim: AnimName; t: number }>();
  private frameDt = 0;
  /** HP bars, in screen space above the fog. */
  private bars = new Graphics();
  /** Combat effects in the chosen VFX style (src/vfx/). */
  private combat = new CombatFx();
  private corpses: Corpse[] = [];
  /** Team-coloured footprint outline under the selected building (drawn under the buildings, like StarCraft's circle). */
  private footSel = new Graphics();
  private debugG = new Graphics();
  /** Queued orders while Shift is held (owner, 2026-12-23). */
  private queueG = new Graphics();
  /** Buildings for click picking: the drawn object, its depth key, and (baked art) its RGBA pixels for an alpha test. */
  private pickList: { obj: Sprite | Mesh; key: number; id: number; data?: Uint8Array | Uint8ClampedArray; tw?: number; th?: number }[] = [];
  private portraits = new Map<number, string>();
  private markers: Sprite[] = [];
  private staticTextures: Texture[] = [];
  private staticSprites: Container[] = [];
  /** Sway and animations of the GPU styles; the Classic and Pixel ones come from the chunk stream. */
  private sway: Sway[] = [];
  private anims: Anim[] = [];
  private stream: ChunkStream | null = null;
  private builtFor = '';
  private cache = new Map<string, BakeResult>();
  private client = new BakeClient();
  private water = new WaterFilter();
  // the grade draws at the resolution of its target, so the supersampled Retro pass stays sharp
  private grade = Object.assign(new GradeFilter(), { resolution: 'inherit' as const });
  private time = 0;
  private cam = { x: 0, y: 0 }; // world px at screen centre
  zoom = CONFIG.camera.startZoom;
  private sw = 0;
  // Retro pixelization: the world is drawn into a fine texture at the art resolution, averaged down
  // into a coarse one, and shown with hard square pixels
  private pixHolder = new Container();
  private pixHi: RenderTexture | null = null;
  private pixLo: RenderTexture | null = null;
  private pixDown = new Sprite();
  private pixSprite = new Sprite();
  private sh = 0;
  /** Last bake time in ms (shown for performance checks). */
  lastBakeMs = 0;
  /** Last art load in ms: painting, compressing and unpacking the chunks on screen (Classic / Pixel). */
  lastLoadMs = 0;

  constructor(private app: Application, private ctx: ViewCtx) {
    this.canvas = app.canvas;
    this.objects.sortableChildren = true;
    this.worldLayer.addChild(this.waterLayer, this.groundLayer, this.footSel, this.ambient.low, this.objects, this.xray.layer, this.ambient.high, this.vfx.layer, this.combat.layer, this.debugG, this.queueG);
    this.root.addChild(this.worldLayer);
    this.top.addChild(this.root);
    for (const f of this.tilt) f.resolution = 'inherit';
    this.fogRoot.addChild(this.fogWorld);
    // big enough for the playable map plus its boundary ring; smaller scenes use the top-left part
    const fr = (CONFIG.map.size + 2 * CONFIG.art.boundary.width) * CONFIG.art.fog.res;
    this.fogCanvas = makeCanvas(fr, fr);
    this.fogTex = Texture.from(this.fogCanvas);
    this.fogTex.source.scaleMode = 'linear';
    this.ensureFogCanvas(ctx.world.map.n);
    this.waterLayer.filters = [this.water];
    this.proj = new Projection(ctx.tileSize);
  }

  async activate(progress?: (fraction: number, label: string) => void) {
    this.app.stage.addChild(this.top);
    await this.rebuild(progress);
  }

  deactivate() {
    this.app.stage.removeChild(this.top);
  }

  private gpu: GpuScene | null = null;
  private gpuSeason = '';

  private artKey(): string {
    const c = this.ctx;
    if (GPU_PACKS.has(c.packId)) return `${c.scene}:${c.packId}:${c.tileSize}:${c.scene === 'map' ? `${c.tier}:${c.construction}` : ''}`;
    return `${c.scene}:${c.packId}:${c.tileSize}:${c.scene === 'map' ? `${c.tier}:${c.construction}` : ''}`;
  }

  /** The fog canvas covers the whole map (CONFIG.art.fog.res samples per tile); maps differ in size. */
  private ensureFogCanvas(n: number) {
    const fr = n * CONFIG.art.fog.res;
    if (this.fogCanvas.width === fr) return;
    this.fogCanvas = makeCanvas(fr, fr);
    // the old fog mesh still draws with the old texture until the new art replaces it
    this.retiredFogTex.push(this.fogTex);
    this.fogTex = Texture.from(this.fogCanvas);
    this.fogTex.source.scaleMode = 'linear';
    this.fogWarp = null;
  }

  /** Rebuild the art if a setting changed. `target`: where the camera will be (tiles), so those chunks load first. */
  async rebuild(progress?: (fraction: number, label: string) => void, target?: { x: number; y: number }) {
    const key = this.artKey();
    if (key === this.builtFor) return;
    const tLoad = performance.now();
    const center = this.builtFor ? this.getCenter() : null;
    const map = this.ctx.world.map;
    this.ensureFogCanvas(map.n);
    if (this.ctx.scene === 'map')
      for (const b of map.buildings) {
        if (b.kind === 'command' && b.team === PLAYER) b.tier = this.ctx.tier; // the enemy camp keeps its own tier
        b.construction = this.ctx.construction;
      }
    if (GPU_PACKS.has(this.ctx.packId)) {
      // the Retro, Toon and Painted styles are drawn live on the GPU: no pixel bake
      progress?.(0.3, 'scene');
      await new Promise((r) => setTimeout(r, 0));
      const t0 = performance.now();
      this.clearStatic();
      this.gpu = buildGpuScene(map, this.ctx.tileSize, this.ctx.season, gpuStyleOf(this.ctx.packId));
      this.gpuSeason = this.ctx.season;
      this.lastBakeMs = performance.now() - t0;
      this.builtFor = key;
      this.proj = new Projection(this.ctx.tileSize);
      this.applyGpu(this.gpu);
      this.vfx.setBuildings(map, this.proj);
      this.ambient.setScene(map, this.proj, this.objects);
      this.fogVersion = -1;
      if (center) this.setCenter(center.x, center.y);
      return;
    }
    let result = this.cache.get(key);
    if (!result) {
      result = await this.client.bake({ pack: this.ctx.packId, T: this.ctx.tileSize, map: map.toData() }, progress ?? (() => {}));
      this.cache.set(key, result);
      while (this.cache.size > 2) this.cache.delete(this.cache.keys().next().value!);
    }
    this.lastBakeMs = result.ms;
    this.builtFor = key;
    this.proj = new Projection(this.ctx.tileSize);
    this.applyBake(result);
    this.vfx.setBuildings(map, this.proj);
    this.ambient.setScene(map, this.proj, this.objects);
    this.fogVersion = -1;
    const at = target ?? center;
    if (at) this.setCenter(at.x, at.y);
    // the chunks on screen are unpacked before the new art is shown, so it never appears with holes
    this.resizeIfNeeded();
    await this.stream?.loadNow(this.viewRect());
    this.lastLoadMs = performance.now() - tLoad;
  }

  /** The world px (zoom 1) the screen shows now. */
  private viewRect() {
    const z = this.zoom, hw = this.sw / 2 / z, hh = this.sh / 2 / z;
    return { x0: this.cam.x - hw, y0: this.cam.y - hh, x1: this.cam.x + hw, y1: this.cam.y + hh };
  }

  /** Classic / Pixel: chunk counts and memory, for the benchmark (null in the GPU styles). */
  streamStats() { return this.stream ? this.stream.stats() : null; }

  // ---------------- static art ----------------

  /** Removes every unit, corpse and combat effect drawn (the movement lab's restart: a new match on the same map). */
  clearUnits() {
    for (const u of this.units.values()) { u.body.destroy(); u.ring.destroy(); u.shadow.destroy(); u.flash.destroy(); }
    for (const c of this.corpses) { c.body.destroy(); c.red.destroy(); }
    this.corpses = [];
    this.units.clear();
    this.unitAnims.clear();
    this.combat.clear();
  }

  private clearStatic() {
    this.xray.clear();
    this.waterLayer.filters = [this.water];
    for (const u of this.units.values()) { u.body.destroy(); u.ring.destroy(); u.shadow.destroy(); u.flash.destroy(); }
    for (const c of this.corpses) { c.body.destroy(); c.red.destroy(); }
    this.corpses = [];
    this.combat.clear();
    this.units.clear();
    for (const m of this.markers) m.destroy();
    this.markers = [];
    for (const s of this.staticSprites) s.destroy();
    this.staticSprites = [];
    this.waterLayer.removeChildren();
    this.groundLayer.removeChildren();
    this.objects.removeChildren();
    for (const t of this.staticTextures) t.destroy(true);
    this.staticTextures = [];
    this.sway = [];
    this.anims = [];
    if (this.stream) { this.stream.destroy(); this.stream = null; }
    this.fogWorld.removeChildren().forEach((c) => c.destroy());
    for (const t of this.retiredFogTex.splice(0)) t.destroy(true);
    if (this.gpu) { this.gpu.destroy(); this.gpu = null; }
  }

  private applyBake(r: BakeResult) {
    this.clearStatic();
    const own = (t: Texture) => { this.staticTextures.push(t); return t; };
    const add = (parent: Container, s: Sprite) => { parent.addChild(s); this.staticSprites.push(s); return s; };

    // ground, water, occluders and props: per chunk, unpacked only near the camera (src/views/chunkStream.ts)
    const smooth = false;
    const pageTex = (pages: { w: number; h: number; data: Uint8ClampedArray }[]) => pages.map((p) => own(bufTex(p.w, p.h, p.data, smooth)));
    const propPages = pageTex(r.propPages);
    const frameTex = r.propFrames.map((f) => own(new Texture({ source: propPages[f.page].source, frame: new Rectangle(f.x, f.y, f.w, f.h) })));
    const pack = getPixelPack(this.ctx.packId);
    this.stream = new ChunkStream(r, { ground: this.groundLayer, water: this.waterLayer, objects: this.objects }, (inst) => {
      const f = r.propFrames[inst.frame];
      const s = new Sprite(frameTex[inst.frame]);
      // pivot at the ground point so wind sway bends the top, not the base
      s.anchor.set(inst.ax / f.w, inst.ay / f.h);
      s.position.set(inst.px, inst.py);
      s.scale.set(inst.scale);
      s.zIndex = inst.key;
      const phase = (inst.tile * 0.618) % (Math.PI * 2);
      const sway = inst.kind === 'tree' && pack.wind > 0 ? { s, phase, amp: 0.035 * pack.wind }
        : inst.kind === 'grass' && pack.wind > 0 ? { s, phase, amp: 0.08 * pack.wind } : undefined;
      const anim = inst.frames ? { s, frames: inst.frames.map((i) => frameTex[i]), phase } : undefined;
      return { s, sway, anim };
    }, CHUNK);
    const occ: { obj: Sprite; key: number; id: number }[] = [];
    this.pickList = [];
    this.portraits.clear();
    for (const b of r.buildings) {
      const s = add(this.objects, new Sprite(own(bufTex(b.w, b.h, b.data, smooth))));
      s.position.set(b.x, b.y);
      s.scale.set(b.scale);
      s.zIndex = b.key;
      occ.push({ obj: s, key: b.key, id: b.id });
      this.pickList.push({ obj: s, key: b.key, id: b.id, data: b.data, tw: b.w, th: b.h });
    }
    this.xray.setBuildings(occ);
    this.pendingFogBuildings = occ;
    this.ctx.minimap = r.minimap;
    this.grade.set(pack.grade);
    this.worldLayer.filters = GradeFilter.neutral(pack.grade) ? null : [this.grade];
    this.buildFogMesh();
  }

  private applyGpu(g: GpuScene) {
    this.waterLayer.filters = null; // the water shader animates itself
    for (const m of g.ground) { this.groundLayer.addChild(m); this.staticSprites.push(m); }
    for (const m of g.water) { this.waterLayer.addChild(m); this.staticSprites.push(m); }
    for (const o of g.objects) { o.mesh.zIndex = o.key; this.objects.addChild(o.mesh); this.staticSprites.push(o.mesh); }
    this.xray.setBuildings(g.buildings.map((b) => ({ obj: b.mesh, key: b.key })));
    this.pickList = g.buildings.map((b) => ({ obj: b.mesh, key: b.key, id: b.id }));
    this.portraits.clear();
    this.pendingFogBuildings = g.buildings.map((b) => ({ obj: b.mesh, id: b.id }));
    this.ctx.minimap = g.minimap;
    this.setGpuGrade();
    this.buildFogMesh();
  }

  private setGpuGrade() {
    const style = GPU_STYLES[gpuStyleOf(this.ctx.packId)];
    this.grade.set(style.grade[this.ctx.season]);
    this.worldLayer.filters = [this.grade];
  }

  /** Fog drawn over the same surfaces as the terrain, in painter order, coloured by the fog texture. */
  private buildFogMesh() {
    const map = this.ctx.world.map;
    const n = map.n;
    const T = this.ctx.tileSize;
    const polys = terrainPolys(map, makeProj(T, T * CONFIG.cliffHeightTiles));
    const keyOf = (q: (typeof polys)[number]) => {
      const i = q.owner % n, j = Math.floor(q.owner / n);
      const base = map.raised(i, j) ? i + j + map.topHeight(i, j) : -1000 + (q.face ? 1 : 0);
      return base + (q.face ? -0.001 : 0);
    };
    polys.sort((a, b) => keyOf(a) - keyOf(b));
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const fogTiles = this.fogCanvas.width / CONFIG.art.fog.res;
    for (const q of polys) {
      const base = pos.length / 2;
      const ci = (q.owner % n) + 0.5, cj = Math.floor(q.owner / n) + 0.5;
      for (const v of q.pts) {
        const [sx, sy] = this.proj.p(v[0], v[1], v[2]);
        pos.push(sx, sy);
        let ux = v[0], uy = v[1];
        if (q.face) { ux += (ci - ux) * 0.3; uy += (cj - uy) * 0.3; }
        uv.push(ux / fogTiles, uy / fogTiles);
      }
      for (let k = 1; k + 1 < q.pts.length; k++) idx.push(base, base + k, base + k + 1);
    }
    const geometry = new MeshGeometry({ positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) });
    this.fogWorld.addChild(new Mesh({ geometry, texture: this.fogTex }));
    this.buildFogBuildings();
  }

  /**
   * Fog per building, like Warcraft III: each building is drawn into the fog layer as one white silhouette
   * (baked once per rebuild), tinted by the fog on its own footprint. Otherwise a tall building at the edge
   * of vision is blacked out where it rises over unexplored tiles behind it.
   */
  private buildFogBuildings() {
    const list = this.pendingFogBuildings;
    this.pendingFogBuildings = [];
    this.fogBuildings = [];
    const white = new ColorMatrixFilter();
    white.matrix = [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0];
    const byId = new Map(this.ctx.world.map.buildings.map((b) => [b.id, b]));
    for (const { obj, id } of list) {
      const b = byId.get(id);
      if (!b) continue;
      const copy = obj instanceof Sprite ? Object.assign(new Sprite(obj.texture), { position: obj.position, scale: obj.scale }) : (new Mesh({ geometry: obj.geometry, shader: obj.shader } as never) as unknown as Mesh);
      const holder = new Container();
      holder.addChild(copy);
      holder.filters = [white];
      const r = holder.getLocalBounds();
      const x0 = Math.floor(r.minX), y0 = Math.floor(r.minY), w = Math.ceil(r.maxX) - x0, h = Math.ceil(r.maxY) - y0;
      if (w <= 0 || h <= 0) { holder.destroy({ children: true }); continue; }
      const rt = RenderTexture.create({ width: w, height: h, resolution: 1 });
      this.app.renderer.render({ container: holder, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix().translate(-x0, -y0) });
      holder.destroy({ children: true });
      this.staticTextures.push(rt);
      const s = new Sprite(rt);
      s.position.set(x0, y0);
      this.fogWorld.addChild(s);
      this.fogBuildings.push({ s, b });
    }
    white.destroy();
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
    this.top.addChild(this.bars); // HP bars stay above the fog and outside the tilt-shift
    this.top.addChild(this.combat.screen); // damage numbers too
  }

  render(dt: number) {
    this.resizeIfNeeded();
    this.clampCamera();
    this.time += dt;
    this.frameDt = dt;
    const z = this.zoom;
    const ox = Math.round(this.sw / 2 - this.cam.x * z), oy = Math.round(this.sh / 2 - this.cam.y * z);
    if (this.ctx.packId === 'retro' && this.gpu && z >= 1) this.pixelize(z, ox, oy);
    else {
      this.unpixelize();
      this.worldLayer.position.set(ox, oy);
      this.worldLayer.scale.set(z);
    }
    this.fogWorld.position.set(ox, oy);
    this.fogWorld.scale.set(z);
    this.syncTilt();
    const pack = getPixelPack(this.ctx.packId);
    this.water.update(this.time, pack.waterAnim, z, ox, oy);
    if (this.gpu) {
      this.gpu.update(this.time);
      if (this.gpuSeason !== this.ctx.season) {
        this.gpuSeason = this.ctx.season;
        this.gpu.setSeason(this.ctx.season);
        this.ctx.minimap = this.gpu.minimap;
        this.setGpuGrade();
      }
    }
    if (this.stream) this.stream.update(this.viewRect());
    for (const w of this.stream ? this.stream.sway : this.sway) w.s.skew.x = Math.sin(this.time * 1.3 + w.phase) * w.amp;
    for (const a of this.stream ? this.stream.anims : this.anims) a.s.texture = a.frames[Math.floor(this.time * 9 + a.phase) % a.frames.length];

    this.vfx.update(dt, this.ctx.damaged, this.ctx.tileSize);
    this.ambient.update(dt);
    this.syncCombat();
    this.syncUnits();
    this.syncCorpses();
    this.syncMarkers();
    this.syncFog();
    this.syncFootSel();
    drawDebug(this.debugG, this.ctx, this.proj, z);
    drawQueueLines(this.queueG, this.ctx, this.proj, z);
    this.syncBars(ox, oy);
  }

  /** Miniature only, when the setting is on: blur the world and fog toward the top and bottom edges. */
  private syncTilt() {
    const on = !!this.gpu && this.ctx.packId === 'miniature' && this.ctx.tiltShift;
    if (on !== this.tiltOn) {
      this.tiltOn = on;
      this.root.filters = on ? this.tilt : null;
      this.root.filterArea = on ? this.app.screen : undefined;
    }
    if (on) {
      const m = CONFIG.art.miniature;
      const vis = this.sh ? (this.sh - this.ctx.viewInsetBottom) / this.sh : 1;
      for (const f of this.tilt) f.set(m.tiltBand, m.tiltFalloff, m.maxBlur, m.tiltSaturation, vis);
    }
  }

  private syncFootSel() {
    const g = this.footSel;
    g.clear();
    const b = this.ctx.sel.building;
    if (!b) return;
    const e = 0.12;
    const pts = [[b.x - e, b.y - e], [b.x + b.w + e, b.y - e], [b.x + b.w + e, b.y + b.h + e], [b.x - e, b.y + b.h + e]]
      .flatMap(([x, y]) => this.proj.p(x, y, b.level));
    const color = TEAM_COLORS[b.team] ?? TEAM_COLORS[0];
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 4);
    g.poly(pts).fill({ color, alpha: 0.22 * pulse }).stroke({ color: 0xffffff, width: 5 / this.zoom, alpha: 0.5 * pulse }).stroke({ color, width: 3 / this.zoom, alpha: pulse });
  }

  /** Draw the world at 1 px per art pixel (world-locked, so pixels don't crawl when panning), then scale up. */
  private pixelize(z: number, ox: number, oy: number) {
    const x0 = Math.floor(this.cam.x - this.sw / 2 / z) - 1, y0 = Math.floor(this.cam.y - this.sh / 2 / z) - 1;
    const w = Math.ceil(this.sw / z) + 3, h = Math.ceil(this.sh / z) + 3;
    const ss = RETRO.supersample;
    if (!this.pixLo || this.pixLo.width !== w || this.pixLo.height !== h) {
      this.pixHi?.destroy(true); this.pixLo?.destroy(true);
      this.pixHi = RenderTexture.create({ width: w, height: h, resolution: ss, scaleMode: 'linear', antialias: false });
      this.pixLo = RenderTexture.create({ width: w, height: h, resolution: 1, scaleMode: 'nearest', antialias: false });
      this.pixDown.texture = this.pixHi;
      this.pixSprite.texture = this.pixLo;
    }
    if (this.worldLayer.parent !== this.pixHolder) {
      this.pixHolder.addChild(this.worldLayer);
      this.root.addChildAt(this.pixSprite, 0);
    }
    this.worldLayer.position.set(-x0, -y0);
    this.worldLayer.scale.set(1);
    const r = this.app.renderer;
    r.render({ container: this.pixHolder, target: this.pixHi!, clear: true, clearColor: [0, 0, 0, 0] });
    r.render({ container: this.pixDown, target: this.pixLo!, clear: true, clearColor: [0, 0, 0, 0] });
    this.pixSprite.position.set(ox + x0 * z, oy + y0 * z);
    this.pixSprite.scale.set(z);
  }

  private unpixelize() {
    if (this.worldLayer.parent === this.root) return;
    this.root.removeChild(this.pixSprite);
    this.root.addChildAt(this.worldLayer, 0);
  }

  private shadowTex(shadow: number) {
    const key = `shadow:${shadow}`;
    let r = ringCache.get(key);
    if (!r) {
      const c = shadowCanvas(shadow);
      r = { tex: nearest(Texture.from(c.canvas)), ax: c.ax, ay: c.ay };
      ringCache.set(key, r);
    }
    return r;
  }

  /** Squad HP bars (hovered, selected, or all while Alt is held), above the squad's highest head. */
  private syncBars(ox: number, oy: number) {
    const g = this.bars;
    g.clear();
    const { world, sprites } = this.ctx;
    const z = this.zoom;
    for (const sq of world.squads) {
      // your squads that are healing (Reinforce) show a green plus, bar or no bar (owner, 2026-12-09)
      const healing = sq.team === this.ctx.localTeam && world.healing(sq);
      const bar = this.ctx.showAllBars || this.ctx.sel.has(sq) || this.ctx.hover === sq;
      if (!bar && !healing) continue;
      let top = Infinity, cx = 0, cnt = 0;
      const a = sprites[sq.species].anims.idle;
      for (const m of sq.members) {
        if (!memberShown(this.ctx, m)) continue;
        const [sx, sy] = this.proj.p(...drawPos(this.ctx, m));
        top = Math.min(top, sy - a.footY - a.fh * 0.3);
        cx += sx; cnt++;
      }
      if (!cnt) continue;
      const bx = ox + (cx / cnt) * z, by = oy + top * z - 3;
      if (bar) drawHpBar(g, bx, by, z, sq.hp / sq.maxHp);
      if (healing) {
        const k = Math.max(2, Math.round(2 * Math.min(z, 2))), px = Math.round(bx + (bar ? 14 * Math.min(z, 2) : 0)), py = Math.round(by - k * 2);
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 6);
        g.rect(px - k * 1.5 - 1, py - k / 2 - 1, k * 3 + 2, k + 2).rect(px - k / 2 - 1, py - k * 1.5 - 1, k + 2, k * 3 + 2).fill({ color: 0x184018, alpha: pulse });
        g.rect(px - k * 1.5, py - k / 2, k * 3, k).rect(px - k / 2, py - k * 1.5, k, k * 3).fill({ color: 0x68e868, alpha: pulse });
      }
    }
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

  private frameTex(species: string, anim: AnimName, row: number, frame: number): Texture {
    const key = `${species}:${anim}:${row}:${frame}`;
    let t = frameCache.get(key);
    if (!t) {
      const a = this.ctx.sprites[species].anims[anim]!;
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
    this.xray.begin();
    for (const m of world.members) {
      seen.add(m.id);
      let u = this.units.get(m.id);
      if (!u) {
        u = { body: new Sprite(), ring: new Sprite(), shadow: new Sprite(), flash: new Sprite(), member: m };
        this.objects.addChild(u.shadow, u.ring, u.body, u.flash);
        this.units.set(m.id, u);
      }
      const shown = memberShown(this.ctx, m);
      u.body.visible = u.ring.visible = u.shadow.visible = shown;
      u.flash.visible = false;
      if (!shown) continue;
      const sp = sprites[m.squad.species];
      const [wx, wy, wz] = drawPos(this.ctx, m);
      const [sx, sy] = this.proj.p(wx, wy, wz);
      const [dx, dy] = this.proj.screenDir(m.fx, m.fy);
      const st = this.animate(m);
      const a = sp.anims[st.anim]!;
      const row = pmdRow(dx, dy), fr = frameAt(a, st.t);
      u.body.texture = this.frameTex(m.squad.species, st.anim, row, fr);
      const rx = Math.round(sx), ry = Math.round(sy);
      // stand on the PMD Shadow-sheet marker of this frame; attacks keep only part of their lunge
      const [ax, ay] = frameAnchor(a, row, fr, st.anim === 'attack' || st.anim === 'shoot' ? CONFIG.units.attackLunge : 0);
      // whole-pixel top-left corner, so the sprite's pixels sit on the art-pixel grid (never resampled);
      // a member being sent out grows from its feet
      // a member being sent out comes out of the ball beside it as white light; a hit one is nudged or squashed
      const send = this.combat.sendState(m.id, this.time, rx, ry, this.bodyLift(m.squad.species));
      const grow = send ? send.scale : 1;
      const nd = this.combat.nudge(m.id, this.time);
      const bx = rx + nd.dx + (send ? send.ox : 0), by = ry + nd.dy + (send ? send.oy : 0);
      u.body.scale.set(grow, grow * nd.sy);
      u.body.position.set(Math.round(bx - (ax + a.fw / 2) * grow), Math.round(by - (ay + a.fh / 2) * grow * nd.sy));
      u.body.visible = grow > 0;
      const key = this.proj.keyAt(wx, wy, wz);
      u.body.zIndex = key + 0.0005;
      // hurt flash (or the send-out's white light): the same frame as a white shape over the body
      const fl = Math.max(this.combat.flashAlpha(m.id, this.time), send ? send.white : 0);
      if (fl > 0 && grow > 0) {
        u.flash.visible = true;
        u.flash.texture = solidTex(`${m.squad.species}:${st.anim}:${row}:${fr}`, a.img, fr * a.fw, row * a.fh, a.fw, a.fh);
        u.flash.position.copyFrom(u.body.position);
        u.flash.scale.copyFrom(u.body.scale);
        u.flash.alpha = fl;
        // the send-out's energy shape is pale blue; the hurt flash is white
        u.flash.tint = send && send.white >= this.combat.flashAlpha(m.id, this.time) ? send.tint : 0xffffff;
        u.flash.zIndex = key + 0.0006;
      }
      const sel = this.ctx.sel.has(m.squad);
      const sil = silhouetteTex(`${m.squad.species}:${st.anim}:${row}:${fr}`, a.img, fr * a.fw, row * a.fh, a.fw, a.fh);
      this.xray.add(sil, u.body.x, u.body.y, a.fw, a.fh, key + 0.0005, sel ? SELECTED_COLOR : TEAM_COLORS[m.squad.team]);
      const rt = this.ringTex(sp.shadow, sel);
      u.ring.texture = rt.tex;
      u.ring.position.set(rx - rt.ax, ry - rt.ay);
      u.ring.tint = sel ? SELECTED_COLOR : TEAM_COLORS[m.squad.team];
      u.ring.alpha = sel ? 1 : CONFIG.unitUi.ringAlpha;
      u.ring.zIndex = key + 0.0002;
      const sh = this.shadowTex(sp.shadow);
      u.shadow.texture = sh.tex;
      u.shadow.position.set(rx - sh.ax, ry - sh.ay);
      u.shadow.zIndex = key + 0.0001;
    }
    this.xray.end();
    if (seen.size !== this.units.size)
      for (const [id, u] of this.units) if (!seen.has(id)) { u.body.destroy(); u.ring.destroy(); u.shadow.destroy(); u.flash.destroy(); this.units.delete(id); this.unitAnims.delete(id); }
  }

  /** Picks and advances a member's animation from what the simulation did: attacking, walking or standing. */
  private animate(m: Member): { anim: AnimName; t: number } {
    let st = this.unitAnims.get(m.id);
    // start idles at different points so a squad doesn't breathe in step
    if (!st) { st = { anim: 'idle', t: hash2(m.id, 0, 11) * 2 }; this.unitAnims.set(m.id, st); }
    const sq = m.squad;
    // an attack plays once from the tick it started, sped up the same way as in the simulation
    const sp = this.ctx.sprites[sq.species];
    const atk: AnimName = DATA.species[sq.species]?.attackAnim === 'shoot' && sp.anims.shoot ? 'shoot' : 'attack';
    if (m.atkStart >= 0) {
      const t = (this.ctx.world.tick - 1 - m.atkStart + this.ctx.alpha) * DT * m.atkScale;
      if (t >= 0 && t < sp.anims[atk]!.total) { st.anim = atk; st.t = t; return st; }
    }
    // LAB2 (owner, 2026-12-16: small details): with hysteresis, so a Pokémon nudged by a push or easing to a stop
    // doesn't flicker between walking and standing every frame
    const moved = len(m.x - m.px, m.y - m.py), step = sq.speed * DT;
    const next: AnimName = this.ctx.world.dev.bodies === 'lab2'
      ? (st.anim === 'walk' ? (moved > step * CONFIG.units.walkStopShare ? 'walk' : 'idle') : (moved > step * CONFIG.units.walkStartShare ? 'walk' : 'idle'))
      : moved > step * 0.25 ? 'walk' : 'idle';
    if (next !== st.anim) { st.anim = next; st.t = 0; }
    else st.t += this.frameDt * (next === 'walk' ? Math.max(0.6, sq.speed * CONFIG.units.walkAnimRate) : 1);
    return st;
  }

  /** Takes what happened in the simulation since the last frame and draws the combat effects. */
  private syncCombat() {
    const w = this.ctx.world, fog = this.ctx.fog;
    const visible = (x: number, y: number) => fog.visibleAt(x, y);
    const helpers = {
      at: (x: number, y: number, z: number) => this.proj.p(x, y, z),
      lift: (memberId: number, species?: string) => this.bodyLift(species || w.memberById.get(memberId)?.squad.species || ''),
      visible,
      tilePx: this.proj.T,
      facing: (fx: number, fy: number): [number, number] => {
        const [dx, dy] = this.proj.screenDir(fx, fy);
        const d = FACING8[pmdRow(dx, dy)];
        return [d[0], d[1]];
      },
      muzzle: (species: string, fx: number, fy: number): [number, number] | null => {
        const t = DATA.anim[species]?.shoot, a = this.ctx.sprites[species]?.anims.shoot;
        if (!t?.muzzle || t.fireFrame === undefined || !a) return null;
        const [dx, dy] = this.proj.screenDir(fx, fy);
        const row = pmdRow(dx, dy);
        const tip = t.muzzle[row];
        if (!tip) return null;
        // the sprite is drawn with this frame's ground marker on the feet (see the member drawing above)
        const [ax, ay] = frameAnchor(a, row, Math.min(t.fireFrame, a.frames - 1), CONFIG.units.attackLunge);
        return [tip[0] - ax, tip[1] - ay];
      },
    };
    // (the attack animation is drawn from the previous tick, like the units, so a hit shown now matches its hit frame)
    const now = performance.now() / 1000;
    for (const e of w.events) {
      this.ctx.alerts?.see(e, w, now);
      if (e.t === 'faint') this.addCorpse(e);
      else if (e.t === 'recallFar') this.addCorpse({ ...e, t: 'faint' }, true);
      else this.combat.handle(e, this.time, helpers, this.ctx.dmgNumbers);
    }
    w.events.length = 0;
    // (after the events: a faint names a Pokémon already gone from its squad, so the alerts keep this frame's squads)
    this.ctx.alerts?.update(w, now);
    const z = this.zoom, ox = this.sw / 2 - this.cam.x * z, oy = this.sh / 2 - this.cam.y * z;
    const r = this.viewRect();
    this.combat.draw(this.time, {
      renderer: this.app.renderer, proj: this.proj, projectiles: w.projectiles, alpha: this.ctx.alpha, zoom: z,
      rect: { x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 }, screenOf: (x, y) => [x * z + ox, y * z + oy], visible,
    });
  }

  /** How high a Pokémon's body centre is above its feet, in px (where hits land). */
  private bodyLift(species: string) {
    const a = this.ctx.sprites[species]?.anims.idle;
    if (!a) return TUNE.bodyLiftMin;
    return Math.max(TUNE.bodyLiftMin, Math.min(TUNE.bodyLiftMax, Math.round(a.fh * TUNE.bodyLift)));
  }

  /** A fainted member (its Faint / Hurt animation, then the recall), or with `standing` a member recalled for being
   *  too far from its squad (owner, 2026-12-12): the recall at once, from its standing pose. */
  private addCorpse(e: Extract<SimEvent, { t: 'faint' }>, standing = false) {
    // fog: enemies fainting where the local player can't see leave nothing on screen
    if (e.team !== this.ctx.localTeam && !this.ctx.fog.visibleAt(e.x, e.y)) return;
    const sp = this.ctx.sprites[e.species];
    if (!sp) return;
    // Faint where the sprite has it, else Hurt (owner, 2026-12-07)
    const anim: AnimName = standing ? 'idle' : sp.anims.faint ? 'faint' : sp.anims.hurt ? 'hurt' : 'idle';
    const body = new Sprite(), red = new Sprite();
    red.tint = TUNE.recallRed;
    red.alpha = 0;
    this.objects.addChild(body, red);
    const start = standing ? this.time - sp.anims[anim]!.total : this.time;
    this.corpses.push({ id: e.memberId, body, red, species: e.species, anim, x: e.x, y: e.y, z: e.z, fx: e.fx, fy: e.fy, start, recall: -1 });
  }

  /** Fainted members: their Faint / Hurt animation once, then the quick Poké Ball recall (owner, 2026-12-07). */
  private syncCorpses() {
    this.corpses = this.corpses.filter((c) => {
      const sp = this.ctx.sprites[c.species];
      const a = sp.anims[c.anim]!;
      const t = this.time - c.start;
      const [sx, sy] = this.proj.p(c.x, c.y, c.z);
      const rx = Math.round(sx), ry = Math.round(sy);
      if (c.recall < 0 && t >= a.total) { c.recall = this.time; this.combat.startRecall(c.id, this.time, rx, ry, this.bodyLift(c.species)); }
      // the recall (owner, 2026-12-08): a ball opens beside it, the Pokémon turns into red light and drains in
      const rs = c.recall < 0 ? { scale: 1, red: 0, ox: 0, oy: 0, done: false } : this.combat.recallState(c.id, this.time);
      if (rs.done) { c.body.destroy(); c.red.destroy(); return false; }
      const [dx, dy] = this.proj.screenDir(c.fx, c.fy);
      const row = pmdRow(dx, dy), fr = c.recall < 0 ? frameAt(a, t) : a.frames - 1;
      c.body.texture = this.frameTex(c.species, c.anim, row, fr);
      const sc = rs.scale;
      const [ax, ay] = frameAnchor(a, row, fr, 0);
      // it shrinks toward its body centre, which drifts to the ball's opening
      const lift = this.bodyLift(c.species);
      const cx = rx + rs.ox, cy = ry - lift + rs.oy;
      c.body.scale.set(sc);
      c.body.position.set(Math.round(cx - (ax + a.fw / 2) * sc), Math.round(cy + lift * sc - (ay + a.fh / 2) * sc));
      c.body.visible = sc > 0.02;
      const key = this.proj.keyAt(c.x, c.y, c.z);
      c.body.zIndex = key + 0.0005;
      c.red.texture = solidTex(`${c.species}:${c.anim}:${row}:${fr}`, a.img, fr * a.fw, row * a.fh, a.fw, a.fh);
      c.red.scale.set(sc);
      c.red.position.copyFrom(c.body.position);
      c.red.alpha = rs.red;
      c.red.visible = c.body.visible;
      c.red.zIndex = key + 0.0006;
      return true;
    });
  }

  private syncMarkers() {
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
    // the boundary ring fades to black even with fog off
    const ring = this.ctx.world.map.hasBoundary;
    this.fogSprite.visible = fog.enabled || ring;
    if (!this.fogSprite.visible) return;
    const ver = fog.enabled ? fog.version : -2; // -1 (set on rebuild) always redraws
    if (ver !== this.fogVersion || this.fogWasEnabled !== fog.enabled) {
      this.fogVersion = ver;
      this.fogWasEnabled = fog.enabled;
      this.drawFog();
    }
    // cleared to black: whatever isn't over terrain (tree tops past the map's back edges) is dark like the void
    this.app.renderer.render({ container: this.fogRoot, target: this.fogRT, clear: true, clearColor: [0, 0, 0, 1] });
  }

  private fogWarp: Float32Array | null = null;
  /** Fog drawing state kept between redraws: tile levels last drawn, the per-pass buffers, the image. */
  private fogPrev: Float32Array | null = null;
  private fogBufs: Float32Array[] | null = null;
  private fogImg: ImageData | null = null;
  private fogCW = 0;
  private pendingFogBuildings: { obj: Sprite | Mesh; id: number }[] = [];
  private fogBuildings: { s: Sprite; b: { x: number; y: number; w: number; h: number } }[] = [];

  /**
   * Soft, organic fog edges: the per-tile fog levels are sampled at CONFIG.art.fog.res per tile with a
   * world-locked noise bend, then blurred (StarCraft II / WC3-like soft fog instead of tile squares).
   */
  private drawFog() {
    const fog = this.ctx.fog, n = fog.n, A = CONFIG.art.fog, R = A.res, W = n * R, CW = this.fogCanvas.width;
    const f = CONFIG.fog, Bd = CONFIG.art.boundary;
    const map = this.ctx.world.map;
    const lv = new Float32Array(n * n);
    const P = map.play;
    for (let k = 0; k < n * n; k++) {
      const s = fog.state[k];
      lv[k] = !fog.enabled || s === VISIBLE ? f.visible : s === EXPLORED ? f.explored : f.unexplored;
      const i = k % n, j = (k / n) | 0;
      const d = map.outside(i + 0.5, j + 0.5);
      if (d > 0) {
        // the boundary ring shows once the nearest edge of the playable map has been explored...
        const src = fog.state[Math.min(P.y1 - 1, Math.max(P.y0, j)) * n + Math.min(P.x1 - 1, Math.max(P.x0, i))];
        if (fog.enabled && src === UNEXPLORED) lv[k] = f.unexplored;
        // ...and fades to black toward the map's outer edge
        const t = Math.max(0, Math.min(1, (d - Bd.fadeFrom) / (Bd.width - Bd.fadeFrom)));
        lv[k] *= 1 - t * t * (3 - 2 * t);
      }
    }
    // each building takes the brightest fog level on its footprint (see buildFogBuildings)
    for (const { s, b } of this.fogBuildings) {
      let m = 0;
      for (let j = b.y; j < b.y + b.h; j++) for (let i = b.x; i < b.x + b.w; i++) m = Math.max(m, lv[j * n + i]);
      const g = Math.round(255 * m);
      s.tint = (g << 16) | (g << 8) | g;
    }
    if (!this.fogWarp || this.fogWarp.length !== W * W * 2) {
      this.fogWarp = new Float32Array(W * W * 2);
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        const wx = (x + 0.5) / R, wy = (y + 0.5) / R;
        this.fogWarp[(y * W + x) * 2] = (fbm(wx / A.warpScale, wy / A.warpScale, 2, 71) - 0.5) * 2 * A.warp;
        this.fogWarp[(y * W + x) * 2 + 1] = (fbm(wx / A.warpScale, wy / A.warpScale, 2, 93) - 0.5) * 2 * A.warp;
      }
      this.fogBufs = null;
    }
    // Only the parts of the fog that changed are redrawn (big maps): tiles whose level changed mark their
    // 16×16-tile block; each dirty block is recomputed with enough margin for the bend, the bilinear
    // sampling and the blur, so the result is the same as redrawing everything.
    const passes = A.blur;
    const full = !this.fogBufs || !this.fogPrev || this.fogPrev.length !== n * n || this.fogCW !== CW;
    if (full) {
      this.fogBufs = Array.from({ length: passes + 1 }, () => new Float32Array(W * W));
      this.fogImg = this.fogCanvas.getContext('2d')!.createImageData(CW, CW);
      for (let k = 0; k < CW * CW; k++) this.fogImg.data[k * 4 + 3] = 255;
      this.fogCW = CW;
    }
    const bufs = this.fogBufs!, img = this.fogImg!;
    const BS = 16, nb = Math.ceil(n / BS);
    const dirty: [number, number, number, number][] = [];
    if (full) dirty.push([0, 0, n, n]);
    else {
      const prev = this.fogPrev!;
      const mark = new Uint8Array(nb * nb);
      for (let k = 0; k < n * n; k++) if (lv[k] !== prev[k]) mark[Math.floor(((k / n) | 0) / BS) * nb + Math.floor((k % n) / BS)] = 1;
      for (let b = 0; b < nb * nb; b++) if (mark[b]) {
        const bx = (b % nb) * BS, by = Math.floor(b / nb) * BS;
        // a tile's level reaches fog pixels up to (1 + bend) tiles away
        const m = 2;
        dirty.push([Math.max(0, bx - m), Math.max(0, by - m), Math.min(n, bx + BS + m), Math.min(n, by + BS + m)]);
      }
    }
    this.fogPrev = lv;
    if (!dirty.length) return;
    const at = (i: number, j: number) => lv[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
    const pre = bufs[0];
    const c2 = this.fogCanvas.getContext('2d')!;
    for (const [ti0, tj0, ti1, tj1] of dirty) {
      // the output region in fog pixels; the earlier buffers are refreshed over a wider region for the blur
      const X0 = ti0 * R, Y0 = tj0 * R, X1 = Math.min(W, ti1 * R), Y1 = Math.min(W, tj1 * R);
      const grow = (g: number) => [Math.max(0, X0 - g), Math.max(0, Y0 - g), Math.min(W, X1 + g), Math.min(W, Y1 + g)];
      {
        const [x0, y0, x1, y1] = grow(passes);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const o = y * W + x;
          const tx = (x + 0.5) / R - 0.5 + this.fogWarp[o * 2], ty = (y + 0.5) / R - 0.5 + this.fogWarp[o * 2 + 1];
          const i = Math.floor(tx), j = Math.floor(ty), u = tx - i, v = ty - j;
          pre[o] = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
        }
      }
      for (let p = 1; p <= passes; p++) {
        const src = bufs[p - 1], dst = bufs[p];
        const [x0, y0, x1, y1] = grow(passes - p);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          let sum = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(W - 1, Math.max(0, y + dy));
            sum += src[yy * W + xx];
          }
          dst[y * W + x] = sum / 9;
        }
      }
      const out = bufs[passes];
      const wx1 = Math.min(X1, CW), wy1 = Math.min(Y1, CW);
      for (let y = Y0; y < wy1; y++)
        for (let x = X0; x < wx1; x++) {
          const g = Math.round(255 * out[y * W + x]);
          const o = (y * CW + x) * 4;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = g;
        }
      if (wx1 > X0 && wy1 > Y0) c2.putImageData(img, 0, 0, X0, Y0, wx1 - X0, wy1 - Y0);
    }
    this.fogTex.source.update();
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
    const p = this.ctx.world.map.play; // the camera stays over the playable area
    const c = this.getCenter();
    const x = Math.max(p.x0, Math.min(p.x1, c.x)), y = Math.max(p.y0, Math.min(p.y1, c.y));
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
    for (const z of [2, 1, 0, -0.14]) {
      const [x, y] = this.proj.unproject(wx, wy, z);
      if (map.inside(Math.floor(x), Math.floor(y)) && Math.abs(map.heightAt(x, y) - z) < 0.01) return { x, y };
    }
    let z = 0.5;
    for (let k = 0; k < 10; k++) {
      const [x, y] = this.proj.unproject(wx, wy, z);
      const nz = map.heightAt(x, y);
      if (Math.abs(nz - z) < 0.01) return { x, y };
      z = nz;
    }
    const [x, y] = this.proj.unproject(wx, wy, 0);
    return { x, y };
  }

  private memberScreen = (m: Member): ScreenPos | null => {
    const [mx, my, mz] = drawPos(this.ctx, m);
    const [wx, wy] = this.proj.p(mx, my, mz);
    const [x, y] = this.toScreen(wx, wy);
    return { x, y, scale: this.zoom, depth: this.proj.keyAt(mx, my, mz) };
  };

  pickSquad(sx: number, sy: number): Squad | null {
    return pickSquad(this.ctx, this.memberScreen, sx, sy);
  }

  /** The front-most building drawn under a screen point: bounds, then the baked sprite's alpha (GPU meshes:
   *  bounds only). Buildings on never-explored tiles can't be picked. */
  pickBuilding(sx: number, sy: number): Building | null {
    const map = this.ctx.world.map, fog = this.ctx.fog;
    const byId = new Map(map.buildings.map((b) => [b.id, b]));
    const [wx, wy] = this.toWorldPx(sx, sy);
    let best: Building | null = null, bestKey = -Infinity;
    for (const p of this.pickList) {
      if (p.key <= bestKey) continue;
      const b = byId.get(p.id);
      if (!b) continue;
      if (p.data && p.obj instanceof Sprite) {
        const s = p.obj;
        const lx = Math.floor((wx - s.x) / s.scale.x), ly = Math.floor((wy - s.y) / s.scale.y);
        if (lx < 0 || ly < 0 || lx >= p.tw! || ly >= p.th!) continue;
        if (p.data[(ly * p.tw! + lx) * 4 + 3] < 48) continue;
      } else {
        // GPU meshes: the footprint diamond raised to the top of the mesh (a prism silhouette)
        const r = p.obj.getLocalBounds();
        const ox = p.obj.x, oy = p.obj.y;
        if (wx < r.minX + ox || wx > r.maxX + ox || wy < r.minY + oy || wy > r.maxY + oy) continue;
        const c = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => this.proj.p(x, y, b.level));
        const top = Math.min(...c.map((q) => q[1]));
        const lift = Math.max(0, top - (r.minY + oy));
        const xs = c.map((q) => q[0]);
        const L = c[xs.indexOf(Math.min(...xs))], R = c[xs.indexOf(Math.max(...xs))];
        const B = c.reduce((a, q) => (q[1] > a[1] ? q : a)), T = c.reduce((a, q) => (q[1] < a[1] ? q : a));
        const poly = [L, B, R, [R[0], R[1] - lift], [T[0], T[1] - lift], [L[0], L[1] - lift]];
        if (!inPoly(poly, wx, wy)) continue;
      }
      if (fog.enabled) {
        let seen = false;
        for (let j = b.y; j < b.y + b.h && !seen; j++) for (let i = b.x; i < b.x + b.w; i++) if (fog.state[j * map.n + i] !== UNEXPLORED) { seen = true; break; }
        if (!seen) continue;
      }
      best = b;
      bestKey = p.key;
    }
    return best;
  }

  /** A picture of one building in the current art style, for the HUD portrait (made once per rebuild). */
  buildingPortrait(id: number): string | null {
    const have = this.portraits.get(id);
    if (have) return have;
    const p = this.pickList.find((q) => q.id === id);
    if (!p) return null;
    const obj = p.obj;
    const copy = obj instanceof Sprite ? Object.assign(new Sprite(obj.texture), { position: obj.position, scale: obj.scale }) : (new Mesh({ geometry: obj.geometry, shader: obj.shader } as never) as unknown as Mesh);
    const holder = new Container();
    holder.addChild(copy);
    const r = holder.getLocalBounds();
    const x0 = Math.floor(r.minX), y0 = Math.floor(r.minY), w = Math.ceil(r.maxX) - x0, h = Math.ceil(r.maxY) - y0;
    if (w <= 0 || h <= 0) { holder.destroy(); return null; }
    const rt = RenderTexture.create({ width: w, height: h, resolution: 1 });
    this.app.renderer.render({ container: holder, target: rt, clear: true, clearColor: [0, 0, 0, 0], transform: new Matrix().translate(-x0, -y0) });
    const url = (this.app.renderer.extract.canvas(rt) as HTMLCanvasElement).toDataURL();
    holder.destroy();
    rt.destroy(true);
    this.portraits.set(id, url);
    return url;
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

/** Point in polygon (even-odd rule). */
function inPoly(poly: number[][], x: number, y: number) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
