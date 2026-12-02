// Style 4: 3D ground with a tilted camera; Pokémon, trees, rocks and bushes stay flat pixel sprites
// standing upright and facing the camera (like Octopath Traveler). Loaded only when first used.
import * as THREE from 'three';
import { CONFIG } from '../config';
import { buildingPolys, terrainPolys, type Poly } from '../geo/polys';
import { pmdRow } from '../geo/projection';
import { makeCanvas } from '../art/pixel';
import { EXPLORED, VISIBLE } from '../sim/fog';
import { Prop } from '../sim/map';
import type { Member, Squad } from '../sim/world';
import { frameAt } from '../sprites/pmd';
import { memberShown, pickSquad, squadsInRect, type ScreenPos } from './picking';
import { ringCanvas, SELECTED_COLOR, TEAM_COLORS } from './rings';
import type { View, ViewCtx } from './View';

const VERT = /* glsl */ `
  attribute vec3 iPos;
  attribute vec4 iRect;   // x0, y0 (bottom, relative to iPos, world units), width, height
  attribute vec4 iUV;     // u0, v0, u1, v1
  attribute vec4 iTint;
  uniform float uStretch;
  uniform float uGround;
  uniform float uFacing;  // 1 = face the camera (no lean), 0 = stand upright in the world
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vec2 q = position.xy; // 0..1
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 right = uFacing > 0.5 ? camRight : normalize(vec3(camRight.x, 0.0, camRight.z));
    vec3 up = uFacing > 0.5 ? camUp : vec3(0.0, 1.0, 0.0);
    vec3 p;
    if (uGround > 0.5) {
      p = iPos + vec3(iRect.x + q.x * iRect.z, 0.03, iRect.y + q.y * iRect.w);
    } else {
      p = iPos + right * (iRect.x + q.x * iRect.z) + up * ((iRect.y + q.y * iRect.w) * uStretch);
    }
    vUv = vec2(mix(iUV.x, iUV.z, q.x), mix(iUV.w, iUV.y, q.y));
    vTint = iTint;
    vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.0);
    if (uGround < 0.5) {
      // the whole sprite takes the depth of its feet, so it is never cut by terrain behind it
      vec4 feet = projectionMatrix * viewMatrix * vec4(iPos, 1.0);
      clip.z = (feet.z / feet.w - 0.0004) * clip.w;
    }
    gl_Position = clip;
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform float uAlphaTest;
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vec4 c = texture2D(map, vUv);
    if (c.a < uAlphaTest || vTint.a <= 0.0) discard;
    gl_FragColor = vec4(c.rgb * vTint.rgb, c.a * vTint.a);
    #include <colorspace_fragment>
  }
`;

function pixelTex(c: HTMLCanvasElement | HTMLImageElement, repeat = false, smooth = false): THREE.Texture {
  const t = c instanceof HTMLImageElement ? new THREE.Texture(c) : new THREE.CanvasTexture(c);
  t.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  t.minFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  t.generateMipmaps = false;
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Instanced camera-facing (or ground-flat) quads sharing one texture. */
class Billboards {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private cap = 0;
  private pos!: THREE.InstancedBufferAttribute;
  private rect!: THREE.InstancedBufferAttribute;
  private uv!: THREE.InstancedBufferAttribute;
  tint!: THREE.InstancedBufferAttribute;
  count = 0;

  constructor(readonly tex: THREE.Texture, ground: boolean, stretch: number, transparent: boolean) {
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { map: { value: tex }, uStretch: { value: stretch }, uGround: { value: ground ? 1 : 0 }, uFacing: { value: CONFIG.view3d.spriteFacing === 'camera' ? 1 : 0 }, uAlphaTest: { value: transparent ? 0.01 : 0.5 } },
      transparent, depthWrite: !transparent, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    if (transparent) this.mesh.renderOrder = 1;
    this.grow(64);
  }

  private grow(n: number) {
    this.cap = n;
    const mk = (s: number) => new THREE.InstancedBufferAttribute(new Float32Array(n * s), s).setUsage(THREE.DynamicDrawUsage);
    const old = [this.pos, this.rect, this.uv, this.tint];
    this.pos = mk(3); this.rect = mk(4); this.uv = mk(4); this.tint = mk(4);
    [this.pos, this.rect, this.uv, this.tint].forEach((a, k) => { if (old[k]) (a.array as Float32Array).set(old[k].array as Float32Array); });
    this.geo.setAttribute('iPos', this.pos);
    this.geo.setAttribute('iRect', this.rect);
    this.geo.setAttribute('iUV', this.uv);
    this.geo.setAttribute('iTint', this.tint);
  }

  add(x: number, y: number, z: number, rx: number, ry: number, rw: number, rh: number, u0: number, v0: number, u1: number, v1: number, r: number, g: number, b: number, a: number) {
    if (this.count >= this.cap) this.grow(this.cap * 2);
    const i = this.count++;
    (this.pos.array as Float32Array).set([x, y, z], i * 3);
    (this.rect.array as Float32Array).set([rx, ry, rw, rh], i * 4);
    (this.uv.array as Float32Array).set([u0, v0, u1, v1], i * 4);
    (this.tint.array as Float32Array).set([r, g, b, a], i * 4);
  }

  commit() {
    this.geo.instanceCount = this.count;
    for (const a of [this.pos, this.rect, this.uv, this.tint]) a.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class ThreeView implements View {
  readonly id = 4 as const;
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private staticGroup = new THREE.Group();
  private pickMeshes: THREE.Mesh[] = [];
  private target = new THREE.Vector3(20, 0, 20);
  zoom = CONFIG.camera.startZoom;
  private builtFor = '';
  private T = 24;
  private H3 = CONFIG.heightLevelTiles.world3d;
  private stretch = 1;
  private propBatch: Billboards | null = null;
  private propSlots: { i: number; j: number }[] = [];
  private unitBatches = new Map<string, Billboards>();
  private ringBatches = new Map<string, Billboards>();
  private sheetTex = new Map<HTMLImageElement, THREE.Texture>();
  private fogCanvas: HTMLCanvasElement;
  private fogTex: THREE.Texture;
  private fogMesh: THREE.Mesh | null = null;
  private fogVersion = -1;
  private fogEnabledShown: boolean | null = null;
  private raycaster = new THREE.Raycaster();
  private w = 0;
  private h = 0;

  constructor(private ctx: ViewCtx) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x10141c);
    this.canvas = this.renderer.domElement;
    this.canvas.style.touchAction = 'none';
    this.camera = new THREE.PerspectiveCamera(CONFIG.view3d.fovDeg, 1, 0.5, 500);
    this.scene.add(this.staticGroup);
    const n = ctx.world.map.n;
    this.fogCanvas = makeCanvas(n, n);
    this.fogTex = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTex.flipY = false;
    this.fogTex.magFilter = this.fogTex.minFilter = THREE.LinearFilter;
    this.fogTex.generateMipmaps = false;
  }

  async activate() {
    this.rebuild();
  }

  deactivate() {}

  rebuild() {
    const key = `${this.ctx.tileSize}:${this.ctx.look}`;
    if (key === this.builtFor) return;
    this.builtFor = key;
    this.T = this.ctx.tileSize;
    const pitch = (CONFIG.view3d.pitchDeg * Math.PI) / 180;
    this.stretch = CONFIG.view3d.spriteFacing === 'upright' ? 1 / Math.cos(pitch) : 1;
    this.buildStatic();
  }

  private disposeGroup(g: THREE.Object3D) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) {
        const mm = mat as THREE.MeshBasicMaterial;
        if (mm.map && mm.map !== this.fogTex) mm.map.dispose();
        mat.dispose();
      }
    });
  }

  private buildStatic() {
    this.disposeGroup(this.staticGroup);
    this.staticGroup.clear();
    for (const b of [...this.unitBatches.values(), ...this.ringBatches.values()]) { this.scene.remove(b.mesh); b.dispose(); }
    this.unitBatches.clear();
    this.ringBatches.clear();
    this.propBatch?.dispose();
    this.pickMeshes = [];

    const { world, pack } = this.ctx;
    const map = world.map, n = map.n, T = this.T;
    const smooth = pack.smoothTerrain;

    // terrain: tile tops (atlas) + cliff faces
    const atlas = makeCanvas(n * T, n * T);
    const actx = atlas.getContext('2d')!;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) actx.putImageData(pack.tileTop(map, i, j, T, 'raised'), i * T, j * T);
    const facePx = T;
    const faceCanvas = pack.cliffFace(T, facePx);
    const terrain = terrainPolys(map, T, facePx);
    const tops = this.polyMesh(terrain.tops, pixelTex(atlas, false, smooth), n * T, n * T);
    const faces = this.polyMesh(terrain.faces, pixelTex(faceCanvas, true, smooth), faceCanvas.width, faceCanvas.height);
    this.staticGroup.add(tops, faces);
    this.pickMeshes.push(tops, faces);

    // fog overlay: same surfaces, black with alpha from the fog texture
    this.fogMesh = this.fogOverlay([...terrain.tops, ...terrain.faces]);
    this.staticGroup.add(this.fogMesh);
    this.fogVersion = -1;

    // buildings
    for (const b of map.buildings) {
      const art = pack.building(b.kind, this.ctx.look, b.w, b.h, T);
      const polys = buildingPolys(b, art, T);
      const texs: Record<string, HTMLCanvasElement> = { front: art.front, side: art.side, roof: art.roofTex };
      for (const k of ['front', 'side', 'roof']) {
        const ps = polys.filter((p) => p.tex === k);
        if (!ps.length) continue;
        const m = this.polyMesh(ps, pixelTex(texs[k], true, smooth), texs[k].width, texs[k].height, true);
        this.staticGroup.add(m);
      }
    }

    // props: one atlas, upright billboards
    const entries: { key: string; art: ReturnType<typeof pack.prop> }[] = [];
    for (const kind of ['tree', 'rock', 'bush'] as const) for (let v = 0; v < 4; v++) entries.push({ key: `${kind}:${v}`, art: pack.prop(kind, v, T) });
    const aw = entries.reduce((s, e) => s + e.art.canvas.width + 1, 0);
    const ah = Math.max(...entries.map((e) => e.art.canvas.height));
    const pa = makeCanvas(aw, ah);
    const pctx = pa.getContext('2d')!;
    const rects = new Map<string, { x: number; w: number; h: number; ax: number; ay: number }>();
    let x = 0;
    for (const e of entries) {
      pctx.drawImage(e.art.canvas, x, 0);
      rects.set(e.key, { x, w: e.art.canvas.width, h: e.art.canvas.height, ax: e.art.anchorX, ay: e.art.anchorY });
      x += e.art.canvas.width + 1;
    }
    this.propBatch = new Billboards(pixelTex(pa), false, this.stretch, false);
    this.propSlots = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = map.idx(i, j);
        const pr = map.prop[k];
        if (pr === Prop.None) continue;
        const kind = pr === Prop.Tree ? 'tree' : pr === Prop.Rock ? 'rock' : 'bush';
        const r = rects.get(`${kind}:${map.variant[k] % 4}`)!;
        const z = map.heightAt(i + 0.5, j + 0.5) * this.H3;
        this.propBatch.add(i + 0.5, z, j + 0.5, -r.ax / T, -(r.h - r.ay) / T, r.w / T, r.h / T, r.x / aw, 0, (r.x + r.w) / aw, r.h / ah, 1, 1, 1, 1);
        this.propSlots.push({ i, j });
      }
    this.propBatch.commit();
    this.staticGroup.add(this.propBatch.mesh);
  }

  /** Mesh from polygons; UVs are converted from texture px to 0..1. */
  private polyMesh(polys: Poly[], tex: THREE.Texture, tw: number, th: number, _doubleSided = false): THREE.Mesh {
    const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    for (const p of polys) {
      const base = pos.length / 3;
      p.pts.forEach((v, k) => {
        pos.push(v[0], v[2] * (p.tex === 'atlas' || p.tex === 'face' ? this.H3 : 1), v[1]);
        uv.push(p.uv[k][0] / tw, p.uv[k][1] / th);
        const lin = Math.pow(p.shade, 2.2); // vertex colours are linear
        col.push(lin, lin, lin);
      });
      for (let k = 1; k + 1 < p.pts.length; k++) idx.push(base, base + k, base + k + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide });
    return new THREE.Mesh(g, mat);
  }

  private fogOverlay(polys: Poly[]): THREE.Mesh {
    const n = this.ctx.world.map.n;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const p of polys) {
      const base = pos.length / 3;
      let ci = 0, cj = 0;
      if (p.owner >= 0) { ci = (p.owner % n) + 0.5; cj = Math.floor(p.owner / n) + 0.5; }
      for (const v of p.pts) {
        pos.push(v[0], v[2] * this.H3, v[1]);
        let ux = v[0], uy = v[1];
        if (p.tex === 'face') { ux += (ci - ux) * 0.3; uy += (cj - uy) * 0.3; }
        uv.push(ux / n, uy / n);
      }
      for (let k = 1; k + 1 < p.pts.length; k++) idx.push(base, base + k, base + k + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000, alphaMap: this.fogTex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 2;
    return m;
  }

  // ---------------- per frame ----------------

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
  }

  private distance() {
    return CONFIG.view3d.distanceAtZoom1 / this.zoom;
  }

  private placeCamera() {
    const n = this.ctx.world.map.n;
    this.target.x = Math.max(0, Math.min(n, this.target.x));
    this.target.z = Math.max(0, Math.min(n, this.target.z));
    const pitch = (CONFIG.view3d.pitchDeg * Math.PI) / 180;
    const d = this.distance();
    this.camera.position.set(this.target.x, this.target.y + Math.sin(pitch) * d, this.target.z + Math.cos(pitch) * d);
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  render() {
    this.resize();
    this.placeCamera();
    this.syncFog();
    this.syncUnits();
    this.renderer.render(this.scene, this.camera);
  }

  private fogLevel(i: number, j: number): number {
    const st = this.ctx.fog.drawState(i, j);
    const f = CONFIG.fog;
    return st === VISIBLE ? f.visible : st === EXPLORED ? f.explored : f.unexplored;
  }

  private syncFog() {
    const fog = this.ctx.fog;
    if (this.fogMesh) this.fogMesh.visible = fog.enabled;
    if (fog.version === this.fogVersion && this.fogEnabledShown === fog.enabled) return;
    this.fogVersion = fog.version;
    this.fogEnabledShown = fog.enabled;
    const n = fog.n;
    const c2 = this.fogCanvas.getContext('2d')!;
    const img = c2.createImageData(n, n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = Math.round(255 * (1 - this.fogLevel(i, j)));
        const k = (j * n + i) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = a; // alphaMap reads green
        img.data[k + 3] = 255;
      }
    c2.putImageData(img, 0, 0);
    this.fogTex.needsUpdate = true;
    // props: darken by fog (they are not covered by the ground overlay)
    if (this.propBatch) {
      const tint = this.propBatch.tint;
      const arr = tint.array as Float32Array;
      this.propSlots.forEach((s, k) => {
        const l = this.fogLevel(s.i, s.j);
        const lin = Math.pow(l, 2.2);
        arr.set([lin, lin, lin, l > 0 ? 1 : 0], k * 4);
      });
      tint.needsUpdate = true;
    }
  }

  private batchFor(img: HTMLImageElement): Billboards {
    const key = img.src;
    let b = this.unitBatches.get(key);
    if (!b) {
      let t = this.sheetTex.get(img);
      if (!t) { t = pixelTex(img); this.sheetTex.set(img, t); }
      b = new Billboards(t, false, this.stretch, false);
      this.unitBatches.set(key, b);
      this.scene.add(b.mesh);
    }
    return b;
  }

  private ringBatch(shadow: number, selected: boolean): { b: Billboards; w: number; h: number; ax: number; ay: number } {
    const key = `${shadow}:${selected}`;
    const rc = ringCanvas(shadow, selected);
    let b = this.ringBatches.get(key);
    if (!b) {
      b = new Billboards(pixelTex(rc.canvas), true, 1, true);
      this.ringBatches.set(key, b);
      this.scene.add(b.mesh);
    }
    return { b, w: rc.canvas.width, h: rc.canvas.height, ax: rc.ax, ay: rc.ay };
  }

  private ringInfo = new Map<string, { w: number; h: number; ax: number; ay: number }>();

  private syncUnits() {
    const { world, sprites } = this.ctx;
    const T = this.T;
    for (const b of this.unitBatches.values()) b.count = 0;
    for (const b of this.ringBatches.values()) b.count = 0;
    const ring = (shadow: number, selected: boolean) => {
      const key = `${shadow}:${selected}`;
      let info = this.ringInfo.get(key);
      const rb = this.ringBatch(shadow, selected);
      if (!info) { info = { w: rb.w, h: rb.h, ax: rb.ax, ay: rb.ay }; this.ringInfo.set(key, info); }
      return { b: rb.b, ...info };
    };
    const rgb = (c: number) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map((v) => Math.pow(v, 2.2));

    for (const m of world.members) {
      if (!memberShown(this.ctx, m)) continue;
      const sp = sprites[m.squad.species];
      const a = sp.anims[m.anim];
      const f = frameAt(a, m.animTime);
      const row = pmdRow(m.fx, m.fy);
      const iw = a.img.width, ih = a.img.height;
      const b = this.batchFor(a.img);
      const y = m.z * this.H3 + 0.02;
      b.add(m.x, y, m.y, -a.fw / 2 / T, -(a.fh / 2 - a.footY) / T, a.fw / T, a.fh / T,
        (f * a.fw) / iw, (row * a.fh) / ih, ((f + 1) * a.fw) / iw, ((row + 1) * a.fh) / ih, 1, 1, 1, 1);
      const sel = world.selected.has(m.squad);
      const r = ring(sp.shadow, sel);
      const [cr, cg, cb] = rgb(sel ? SELECTED_COLOR : TEAM_COLORS[m.squad.team]);
      r.b.add(m.x, m.z * this.H3, m.y, -r.ax / T, -r.ay / T, r.w / T, r.h / T, 0, 0, 1, 1, cr, cg, cb, 1);
    }
    for (const mk of this.ctx.markers) {
      const r = ring(2, true);
      const sc = 1 + mk.age * 1.2;
      const [cr, cg, cb] = rgb(mk.color);
      r.b.add(mk.x, this.ctx.world.map.heightAt(mk.x, mk.y) * this.H3, mk.y, (-r.ax / T) * sc, (-r.ay / T) * sc, (r.w / T) * sc, (r.h / T) * sc, 0, 0, 1, 1, cr, cg, cb, Math.max(0, 1 - mk.age / 0.6));
    }
    for (const b of this.unitBatches.values()) b.commit();
    for (const b of this.ringBatches.values()) b.commit();
  }

  // ---------------- camera ----------------

  getCenter() {
    return { x: this.target.x, y: this.target.z };
  }

  setCenter(x: number, y: number) {
    this.target.set(x, 0, y);
  }

  setZoom(z: number) {
    this.zoom = Math.max(CONFIG.camera.zoomMin, Math.min(CONFIG.camera.zoomMax, z));
  }

  private pxPerUnit() {
    return this.h / (2 * this.distance() * Math.tan((CONFIG.view3d.fovDeg * Math.PI) / 360));
  }

  panBy(dx: number, dy: number) {
    const ppu = this.pxPerUnit();
    const pitch = (CONFIG.view3d.pitchDeg * Math.PI) / 180;
    this.target.x += dx / ppu;
    this.target.z += dy / ppu / Math.sin(pitch);
  }

  zoomAt(factor: number, sx: number, sy: number) {
    this.placeCamera();
    const before = this.groundPlane(sx, sy);
    this.setZoom(this.zoom * factor);
    this.placeCamera();
    const after = this.groundPlane(sx, sy);
    if (before && after) { this.target.x += before.x - after.x; this.target.z += before.y - after.y; }
  }

  private ray(sx: number, sy: number) {
    this.raycaster.setFromCamera(new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1), this.camera);
    return this.raycaster;
  }

  private groundPlane(sx: number, sy: number): { x: number; y: number } | null {
    const p = new THREE.Vector3();
    const hit = this.ray(sx, sy).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p);
    return hit ? { x: p.x, y: p.z } : null;
  }

  screenToGround(sx: number, sy: number) {
    this.placeCamera();
    const hits = this.ray(sx, sy).intersectObjects(this.pickMeshes, false);
    if (hits.length) return { x: hits[0].point.x, y: hits[0].point.z };
    return this.groundPlane(sx, sy);
  }

  private v = new THREE.Vector3();
  private right = new THREE.Vector3();
  private memberScreen = (m: Member): ScreenPos | null => {
    const y = m.z * this.H3;
    this.v.set(m.x, y, m.y).project(this.camera);
    if (this.v.z > 1) return null;
    const sx = (this.v.x + 1) / 2 * this.w, sy = (1 - this.v.y) / 2 * this.h;
    const depth = -this.v.z;
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.v.set(m.x + this.right.x, y + this.right.y, m.y + this.right.z).project(this.camera);
    const across = Math.hypot((this.v.x + 1) / 2 * this.w - sx, (1 - this.v.y) / 2 * this.h - sy);
    return { x: sx, y: sy, scale: across / this.T, depth };
  };

  pickSquad(sx: number, sy: number): Squad | null {
    this.placeCamera();
    return pickSquad(this.ctx, this.memberScreen, sx, sy);
  }

  squadsInRect(x0: number, y0: number, x1: number, y1: number, team: number): Squad[] {
    this.placeCamera();
    return squadsInRect(this.ctx, this.memberScreen, x0, y0, x1, y1, team);
  }

  viewCorners() {
    return [[0, 0], [this.w, 0], [this.w, this.h], [0, this.h]].map(([sx, sy]) => this.groundPlane(sx, sy) ?? { x: this.target.x, y: this.target.z });
  }
}
