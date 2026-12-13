// Movement lab measurements (headless): runs lab scenes with chosen Dev Mode / LAB options and prints, per scene:
//   ovl%   share of Pokémon-ticks whose body overlaps another's (in the hit box's own shape)
//   deep%  the same, more than 10 % deep                                worst  deepest overlap (share of the two bodies)
//   box%   share of Pokémon-ticks whose sprite box (the upright one on screen) overlaps another's by over 10 % of its area
//   push/s collision push per Pokémon per second (tiles)                rev/s  direction reversals a second (twitches)
//   settle time until nobody moves                                      atk-still  attackers that didn't move (%)
//   turn   chasers' turning (radians a second each: spinning)
// Run: npx vite-node scripts/lab/metrics.ts [bodies=old,sc2] [key=value ...] [scenes=army,v20] [ticks=600]
import { DATA } from '../../src/data';
import { startLabScene } from '../../src/dev/labRun';
import { LAB_SCENES } from '../../src/dev/labScenes';
import bodyData from '../../src/data/bodies.json';
import { bodyLen, radiusOf, squashOf } from '../../src/sim/collide';
import { Match } from '../../src/sim/match';
import { buildLab } from '../../src/sim/scene';
import type { DevKey, World } from '../../src/sim/world';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const scenes = (args.scenes ?? 'army,push,v4,v20,charge,late').split(',');
const ticks = Number(args.ticks ?? 600);
const fixed = Object.entries(args).filter(([k]) => !['scenes', 'ticks', 'bodies'].includes(k));
const def = buildLab();
for (const bodies of (args.bodies ?? 'sc2').split(',')) {
  const dev = [['bodies', bodies], ...fixed].map(([key, value]) => ({ key: key as DevKey, value: isNaN(Number(value)) ? value : Number(value) }));
  console.log(JSON.stringify(Object.fromEntries(dev.map((d) => [d.key, d.value]))));
  for (const id of scenes) {
    const sc = LAB_SCENES.find((s) => s.id === id);
    if (!sc) continue;
    const m = new Match(def, DATA.sandbox.labSeed);
    startLabScene(m, sc, dev);
    const w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
    let deep = 0, boxed = 0;
    const sqz = squashOf(w.dev), T = DATA.engine.sc2.tilePx;
    const BOX = bodyData as unknown as Record<string, { box: { left: number; right: number; top: number; bottom: number } }>;
    let ovl = 0, mt = 0, worst = 0, push = 0, flips = 0, settled = -1, atk = 0, atkStill = 0, turn = 0, chase = 0;
    const last = new Map<number, [number, number]>();
    for (let t = 0; t < ticks; t++) {
      m.step();
      const ms = w.members;
      let moving = 0;
      for (let i = 0; i < ms.length; i++) {
        const a = ms[i];
        const vx = a.x - a.px, vy = a.y - a.py, sp = Math.hypot(vx, vy);
        if (sp > 0.002) moving++;
        const mo = w.motion.get(a.id);
        if (mo) push += Math.hypot(vx - mo.mx, vy - mo.my);
        const l = last.get(a.id);
        if (l && sp > 0.002 && Math.hypot(l[0], l[1]) > 0.002) {
          const dot = (vx * l[0] + vy * l[1]) / (sp * Math.hypot(l[0], l[1]));
          if (dot < -0.2) flips++;
          if (a.targetId && !a.atk) { turn += Math.acos(Math.max(-1, Math.min(1, dot))); chase++; }
        }
        last.set(a.id, [vx, vy]);
        if (a.atk) { atk++; if (sp < 0.002) atkStill++; }
        mt++;
        const ra = radiusOf(a.squad.species, w.dev), ba = BOX[a.squad.species].box;
        let any = false, anyDeep = false, anyBox = false;
        for (let j = 0; j < ms.length; j++) {
          if (j === i) continue;
          const b = ms[j], dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) continue;
          const r = ra + radiusOf(b.squad.species, w.dev), d = bodyLen(dx, dy, sqz);
          if (d < r - 0.005) { any = true; worst = Math.max(worst, 1 - d / r); if (1 - d / r > 0.1) anyDeep = true; }
          // the sprite boxes on screen (b's foot is (dx − dy) × T across and (dx + dy) × T / 2 down from a's)
          const bb = BOX[b.squad.species].box, sx = (dx - dy) * T, sy = ((dx + dy) * T) / 2;
          const ow = Math.min(ba.right, sx + bb.right) - Math.max(ba.left, sx + bb.left);
          const oh = Math.min(ba.bottom, sy + bb.bottom) - Math.max(ba.top, sy + bb.top);
          if (ow > 0 && oh > 0 && ow * oh > 0.1 * Math.min((ba.right - ba.left) * (ba.bottom - ba.top), (bb.right - bb.left) * (bb.bottom - bb.top))) anyBox = true;
        }
        if (any) ovl++;
        if (anyDeep) deep++;
        if (anyBox) boxed++;
      }
      if (moving === 0 && settled < 0) settled = t;
    }
    const sec = ticks / 20, n = w.members.length || 1;
    console.log(`  ${id.padEnd(7)} ovl ${((100 * ovl) / mt).toFixed(1)}%  deep ${((100 * deep) / mt).toFixed(1)}%  box ${((100 * boxed) / mt).toFixed(1)}%  worst ${(100 * worst).toFixed(0)}%  push/s ${(push / sec / n).toFixed(2)}  rev/s ${(flips / sec).toFixed(1)}  settle ${settled < 0 ? 'never' : (settled / 20).toFixed(1) + 's'}${atk ? `  atk-still ${((100 * atkStill) / atk).toFixed(0)}%` : ''}${chase ? `  turn ${((turn / chase) * 20).toFixed(2)}` : ''}`);
  }
}
