// Damaged-building VFX, drawn live in every art style: soft smoke plumes and small flickering fires on
// the roofs (like burning buildings in Warcraft III and StarCraft). Made for this game rather than taken
// from the PMD sprites, and deliberately a little more modern than the pixel art: soft round particles,
// additive fire glow. All numbers are in CONFIG.art.vfx.
import { Container, Sprite, Texture } from 'pixi.js';
import { CONFIG } from '../config';
import type { Projection } from '../geo/projection';
import { buildingModel } from '../models/buildings';
import { surfaceTop } from '../models/parts';
import { hash2 } from '../render/util';
import type { GameMap } from '../sim/map';

interface Spot { x: number; y: number; z: number; glow: Sprite | null; phase: number }
interface Particle { s: Sprite; x: number; y: number; z: number; vx: number; vz: number; age: number; life: number; fire: boolean; size: number }

/** A soft round dot (white, tinted per particle). */
export function softDot(size: number, hard: number): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(hard, 'rgba(255,255,255,0.75)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return Texture.from(c);
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixColor = (a: number, b: number, t: number) => {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t)), g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t)), bl = Math.round(lerp(a & 255, b & 255, t));
  return (r << 16) | (g << 8) | bl;
};

export class BuildingVfx {
  readonly layer = new Container();
  private spots: Spot[] = [];
  private live: Particle[] = [];
  private pool: Sprite[] = [];
  private smokeTex = softDot(64, 0.35);
  private fireTex = softDot(32, 0.2);
  private acc = 0;
  private time = 0;
  private rnd = 1;

  private proj: Projection | null = null;

  /** Pick 1–3 fire spots on each finished building's roof (deterministic per building). */
  setBuildings(map: GameMap, proj: Projection) {
    this.proj = proj;
    this.clear();
    for (const sp of this.spots) sp.glow?.destroy();
    this.spots = [];
    for (const b of map.buildings) {
      if (b.construction) continue;
      const parts = buildingModel({ kind: b.kind, w: b.w, h: b.h, tier: b.tier, construction: false, variant: b.variant, team: b.team });
      const want = Math.min(3, 1 + Math.floor((b.w * b.h) / 10));
      const cand: Spot[] = [];
      for (let t = 0; t < 24; t++) {
        const fx = 0.2 + hash2(b.id, t, 1) * 0.6, fy = 0.2 + hash2(b.id, t, 2) * 0.6;
        const z = surfaceTop(parts, fx * b.w, fy * b.h);
        if (z > 0.5) cand.push({ x: b.x + fx * b.w, y: b.y + fy * b.h, z: b.level + z, glow: null, phase: hash2(b.id, t, 3) * 20 });
      }
      cand.sort((a, c) => c.z - a.z); // roofs first, then spread the rest
      const picked: Spot[] = [];
      for (const c of cand) {
        if (picked.length >= want) break;
        if (picked.every((p) => Math.hypot(p.x - c.x, p.y - c.y) > 0.9)) picked.push(c);
      }
      this.spots.push(...picked);
    }
  }

  private clear() {
    for (const p of this.live) { p.s.visible = false; this.pool.push(p.s); }
    this.live = [];
    for (const sp of this.spots) if (sp.glow) sp.glow.visible = false;
  }

  private random() {
    this.rnd = (this.rnd * 16807) % 2147483647;
    return this.rnd / 2147483647;
  }

  private emit(sp: Spot, fire: boolean) {
    const V = CONFIG.art.vfx;
    let s = this.pool.pop();
    if (!s) { s = new Sprite(); s.anchor.set(0.5); this.layer.addChild(s); }
    s.visible = true;
    s.texture = fire ? this.fireTex : this.smokeTex;
    s.blendMode = fire ? 'add' : 'normal';
    const j = () => (this.random() - 0.5) * 0.18;
    this.live.push({
      s, x: sp.x + j(), y: sp.y + j(), z: sp.z + (fire ? 0 : 0.15), age: 0, fire,
      vx: fire ? 0 : V.smokeDrift * (0.7 + this.random() * 0.6),
      vz: fire ? V.fireRise * (0.7 + this.random() * 0.6) : V.smokeRise * (0.8 + this.random() * 0.4),
      life: fire ? V.fireLife * (0.6 + this.random() * 0.8) : V.smokeLife * (0.8 + this.random() * 0.4),
      size: fire ? V.fireSize * (0.7 + this.random() * 0.6) : V.smokeSize,
    });
  }

  update(dt: number, on: boolean, tile: number) {
    if (!on || !this.proj) { if (this.live.length) this.clear(); return; }
    const V = CONFIG.art.vfx;
    this.acc += dt;
    this.time += dt;
    // flickering warm glow under each fire (two summed sines: no visible loop)
    for (const sp of this.spots) {
      if (!sp.glow) {
        sp.glow = new Sprite(this.fireTex);
        sp.glow.anchor.set(0.5);
        sp.glow.blendMode = 'add';
        sp.glow.tint = 0xff8a30;
        this.layer.addChildAt(sp.glow, 0);
      }
      sp.glow.visible = true;
      const fl = 0.8 + 0.12 * Math.sin(this.time * 11 + sp.phase) + 0.08 * Math.sin(this.time * 17.3 + sp.phase * 2);
      const [gx, gy] = this.proj.p(sp.x, sp.y, sp.z + 0.15);
      sp.glow.position.set(gx, gy);
      sp.glow.scale.set((V.glowSize * tile * fl) / 32, (V.glowSize * tile * fl * 0.7) / 32);
      sp.glow.alpha = V.glowAlpha * fl;
    }
    const step = 1 / 30;
    while (this.acc >= step) {
      this.acc -= step;
      for (const sp of this.spots) {
        if (this.random() < V.fireRate * step) this.emit(sp, true);
        if (this.random() < V.smokeRate * step) this.emit(sp, false);
      }
    }
    for (let k = this.live.length - 1; k >= 0; k--) {
      const p = this.live[k];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) { p.s.visible = false; this.pool.push(p.s); this.live.splice(k, 1); continue; }
      p.x += p.vx * dt * 0.5; p.y -= p.vx * dt * 0.5; // drift toward screen right
      p.z += p.vz * dt;
      const [sx, sy] = this.proj!.p(p.x, p.y, p.z);
      p.s.position.set(sx, sy);
      const px = (p.size * tile) / (p.fire ? 32 : 64);
      if (p.fire) {
        p.s.scale.set(px * (1 - t * 0.6), px * (1.3 - t * 0.5));
        p.s.tint = t < 0.3 ? mixColor(0xfff2a0, 0xffa030, t / 0.3) : mixColor(0xffa030, 0xd03010, (t - 0.3) / 0.7);
        p.s.alpha = (1 - t) * 0.95;
      } else {
        p.s.scale.set(px * lerp(1, V.smokeGrow, Math.sqrt(t)));
        p.s.tint = mixColor(0x2a2624, 0x7a7672, t);
        p.s.alpha = Math.min(1, t * 5) * (1 - t) * (1 - t * 0.4) * V.smokeAlpha;
      }
    }
  }
}
