// Movement lab overlay (Dev Mode; owner 2026-12-13): draws what the movement code is doing, over the units, so each
// movement step can be judged by eye. Drawn from world state each frame and never sent to the simulation; the only
// sim part is World.debug (each member's spot and push), recorded only while the overlay is on and never hashed.
import { Graphics } from 'pixi.js';
import { DATA } from '../data';
import type { Projection } from '../geo/projection';
import { radiusOf } from '../sim/collide';
import { coreOf } from '../sim/lab2';
import { navMeshOf } from '../sim/navmesh';
import { DT, type World } from '../sim/world';
import type { ViewCtx } from './View';

export const DEBUG_LAYERS = ['navmesh', 'hitboxes', 'bodies', 'spots', 'targets', 'paths', 'speed', 'pushes', 'squads', 'core', 'flow'] as const;
export type DebugLayer = (typeof DEBUG_LAYERS)[number];
export interface DebugView { on: boolean; layers: Record<DebugLayer, boolean> }
export const newDebugView = (): DebugView => ({ on: false, layers: Object.fromEntries(DEBUG_LAYERS.map((l) => [l, l !== 'navmesh' && l !== 'flow'])) as Record<DebugLayer, boolean> });

/** The owner's colours (2026-12-13); hit boxes red like the owner's StarCraft screenshot. */
export const DEBUG_COLORS: Record<DebugLayer, number> = {
  navmesh: 0x30d050, hitboxes: 0xff2020, bodies: 0xffffff, spots: 0xffe040, targets: 0xff3030, paths: 0x30e8ff, speed: 0x40e040, pushes: 0xff9020, squads: 0x4080ff, core: 0xff60ff, flow: 0x60ffd0,
};
/** Arrows (speed, push) show where the member would be after this many seconds at that rate. */
const ARROW_SEC = 0.5;

export function drawDebug(g: Graphics, ctx: ViewCtx, proj: Projection, zoom: number) {
  g.clear();
  const d = ctx.debug;
  const w: World = ctx.world;
  w.debugOn = !!d?.on;
  if (!d?.on) return;
  const L = d.layers, C = DEBUG_COLORS, a = ctx.alpha;
  const map = w.map;
  const px = 1 / zoom; // one screen pixel, in world-layer units
  const at = (x: number, y: number, z = map.heightAt(x, y)) => proj.p(x, y, z);
  const line = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, width = 1.5, alpha = 0.9) => {
    const [ax, ay] = at(x0, y0, z0), [bx, by] = at(x1, y1, z1);
    g.moveTo(ax, ay).lineTo(bx, by).stroke({ color, width: width * px, alpha });
  };
  const arrow = (x: number, y: number, z: number, vx: number, vy: number, color: number) => {
    if (vx * vx + vy * vy < 1e-6) return;
    const [ax, ay] = at(x, y, z), [bx, by] = at(x + vx, y + vy, z);
    g.moveTo(ax, ay).lineTo(bx, by).stroke({ color, width: 2 * px, alpha: 0.95 });
    const dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy) || 1, h = Math.min(6 * px, l * 0.5);
    const ux = dx / l, uy = dy / l;
    g.poly([bx, by, bx - ux * h - uy * h * 0.6, by - uy * h + ux * h * 0.6, bx - ux * h + uy * h * 0.6, by - uy * h - ux * h * 0.6]).fill({ color, alpha: 0.95 });
  };
  const dot = (x: number, y: number, z: number, r: number, color: number, alpha = 0.95) => {
    const [sx, sy] = at(x, y, z);
    g.circle(sx, sy, r * px).fill({ color, alpha });
  };
  const ring = (x: number, y: number, z: number, r: number, color: number, width = 1.2, alpha = 0.8) => {
    const pts: number[] = [];
    for (let k = 0; k < 20; k++) { const t = (k / 20) * Math.PI * 2; pts.push(...at(x + Math.cos(t) * r, y + Math.sin(t) * r, z)); }
    g.poly(pts).stroke({ color, width: width * px, alpha });
  };

  /** A body's outline: a circle of radius r on the ground. */
  const bodyRing = (x: number, y: number, z: number, r: number, color: number, width = 1.2, alpha = 0.8) => {
    const pts: number[] = [];
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * Math.PI * 2;
      pts.push(...at(x + Math.cos(t) * r, y + Math.sin(t) * r, z));
    }
    g.poly(pts).stroke({ color, width: width * px, alpha });
  };

  if (L.navmesh) {
    // the StarCraft II model's navigation mesh: its triangles in thin green, walls thicker, each drawn at the height of
    // the triangle's ground
    const nm = navMeshOf(map);
    for (let t = 0; t < nm.tv.length / 3; t++) {
      const v0 = nm.tv[3 * t], v1 = nm.tv[3 * t + 1], v2 = nm.tv[3 * t + 2];
      const z = map.heightAt((nm.vx[v0] + nm.vx[v1] + nm.vx[v2]) / 3, (nm.vy[v0] + nm.vy[v1] + nm.vy[v2]) / 3);
      for (let e = 0; e < 3; e++) {
        const a0 = nm.tv[3 * t + e], b0 = nm.tv[3 * t + (e + 1) % 3];
        const wall = nm.tw[3 * t + e] === 1;
        if (!wall && a0 > b0) continue; // shared edges once
        // a dark underline so the green reads on grass
        line(nm.vx[a0], nm.vy[a0], z, nm.vx[b0], nm.vy[b0], z, 0x000000, wall ? 4 : 2.5, 0.35);
        line(nm.vx[a0], nm.vy[a0], z, nm.vx[b0], nm.vy[b0], z, C.navmesh, wall ? 2 : 1.2, wall ? 1 : 0.8);
      }
    }
  }
  if (L.squads)
    for (const sq of w.squads) {
      if (sq.path.length) {
        let x0 = sq.x, y0 = sq.y;
        for (const p of sq.path) { line(x0, y0, map.heightAt(x0, y0), p.x, p.y, map.heightAt(p.x, p.y), C.squads, 2, 0.7); x0 = p.x; y0 = p.y; }
      }
      const z = map.heightAt(sq.x, sq.y);
      ring(sq.x, sq.y, z, 0.18, C.squads, 2.5, 0.95);
      dot(sq.x, sq.y, z, 2.5, C.squads);
    }
  for (const m of w.members) {
    const x = m.px + (m.x - m.px) * a, y = m.py + (m.y - m.py) * a, z = m.pz + (m.z - m.pz) * a;
    const rec = w.debug.get(m.id);
    if (L.paths && m.nav.length) {
      let x0 = x, y0 = y, z0 = z;
      for (const p of m.nav) {
        const z1 = map.heightAt(p.x, p.y);
        line(x0, y0, z0, p.x, p.y, z1, C.paths, 1.5, 0.7);
        dot(p.x, p.y, z1, 2, C.paths);
        x0 = p.x; y0 = p.y; z0 = z1;
      }
    }
    if (L.spots && rec) {
      const zs = map.heightAt(rec.sx, rec.sy);
      line(x, y, z, rec.sx, rec.sy, zs, C.spots, 1.5, 0.8);
      const [sx, sy] = at(rec.sx, rec.sy, zs), r = 3 * px;
      g.moveTo(sx - r, sy - r).lineTo(sx + r, sy + r).moveTo(sx + r, sy - r).lineTo(sx - r, sy + r).stroke({ color: C.spots, width: 1.5 * px, alpha: 0.95 });
    }
    if (L.targets && m.targetId) {
      const e = w.memberById.get(m.targetId);
      if (e) line(x, y, z, e.px + (e.x - e.px) * a, e.py + (e.y - e.py) * a, e.pz + (e.z - e.pz) * a, C.targets, 1.5, 0.9);
    }
    if (L.hitboxes) {
      // the hit box in use: the StarCraft II model's ground circle is drawn as itself (the flat ellipse on the
      // ground); otherwise the sprite's box round its feet (the box a tap selects it with)
      if (w.dev.bodies === 'sc2') bodyRing(x, y, z, radiusOf(m.squad.species, w.dev), C.hitboxes, 1.5, 0.9);
      else {
        const box = ctx.sprites[m.squad.species]?.box;
        if (box) {
          const [fx, fy] = at(x, y, z);
          g.rect(fx + box.left, fy + box.top, box.right - box.left, box.bottom - box.top).stroke({ color: C.hitboxes, width: 1.5 * px, alpha: 0.9 });
        }
      }
    }
    if (L.bodies) {
      const r = radiusOf(m.squad.species, w.dev);
      // the body as collision sees it
      bodyRing(x, y, z, r, C.bodies, 1.5, 0.8);
      // Core + space: the solid core too; a Pokémon that has stopped on its spot gets a dot
      if (w.dev.bodies === 'core') ring(x, y, z, r * DATA.engine.bodies.coreShare, C.bodies, 1, 0.5);
      if (m.stopped) dot(x, y, z, 2, C.bodies);
    }
    // LAB2: the hard core, and which way its field leads from here
    if (L.core && w.dev.bodies === 'lab2') bodyRing(x, y, z, coreOf(m.squad.species, w.dev), C.core, 1.5, 0.9);
    if (L.flow && w.dev.bodies === 'lab2') {
      const f = w.lab2.fieldOf(m.squad), dir = f?.dir(m.x, m.y);
      if (dir) arrow(x, y, z, dir[0] * 0.6, dir[1] * 0.6, C.flow);
    }
    if (L.speed) arrow(x, y, z, (m.x - m.px) * ARROW_SEC / DT, (m.y - m.py) * ARROW_SEC / DT, C.speed);
    if (L.pushes && rec) arrow(x, y, z, rec.px * ARROW_SEC / DT, rec.py * ARROW_SEC / DT, C.pushes);
  }
}
