// Movement lab measurements (headless): runs lab scenes with chosen Dev Mode collision options and prints, per scene,
// overlaps, direction reversals (twitches) a second and the time until everyone stands still.
// Run: npx vite-node scripts/lab/metrics.ts [bodies=old,soft,...] [giveWay=...] [enemies=...] [bodySize=...] [sc2Idle=...] [scenes=army,push]
import { DATA } from '../../src/data';
import { startLabScene } from '../../src/dev/labRun';
import { LAB_SCENES } from '../../src/dev/labScenes';
import { bodyRadius } from '../../src/sim/collide';
import { Match } from '../../src/sim/match';
import { buildLab } from '../../src/sim/scene';
import type { DevKey } from '../../src/sim/world';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const pick = (k: string, d: string) => (args[k] ?? d).split(',');
const scenes = pick('scenes', 'army,push,v4,v20,charge,gap');
const ticks = Number(args.ticks ?? 400);
const combos: Record<string, string>[] = [];
for (const bodies of pick('bodies', 'old'))
  for (const giveWay of pick('giveWay', 'old'))
    for (const enemies of pick('enemies', 'old'))
      for (const bodySize of pick('bodySize', 'same'))
        for (const sc2Idle of pick('sc2Idle', 'stay')) combos.push({ bodies, giveWay, enemies, bodySize, sc2Idle });

const def = buildLab();
for (const dev of combos) {
  const row: string[] = [];
  for (const id of scenes) {
    const sc = LAB_SCENES.find((s) => s.id === id)!;
    const m = new Match(def, DATA.sandbox.labSeed);
    startLabScene(m, sc, Object.entries(dev).map(([key, value]) => ({ key: key as DevKey, value })));
    const w = m.world;
    let overlapT = 0, deep = 0, flips = 0, settled = -1, movingAfter = 0, minRatio = 9;
    const last = new Map<number, [number, number, number]>();
    for (let t = 0; t < ticks; t++) {
      m.step();
      let moving = 0;
      const ms = w.members;
      for (let i = 0; i < ms.length; i++) {
        const a = ms[i];
        const vx = a.x - a.px, vy = a.y - a.py, sp = Math.sqrt(vx * vx + vy * vy);
        if (sp > 0.002) moving++;
        const l = last.get(a.id);
        if (l && sp > 0.002 && l[2] > 0.002 && (vx * l[0] + vy * l[1]) / (sp * l[2]) < -0.2) flips++;
        last.set(a.id, [vx, vy, sp]);
        const ra = bodyRadius(a.squad.species, w.dev.bodySize);
        for (let j = i + 1; j < ms.length; j++) {
          const b = ms[j], dx = a.x - b.x, dy = a.y - b.y;
          if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) continue;
          const r = ra + bodyRadius(b.squad.species, w.dev.bodySize), d = Math.sqrt(dx * dx + dy * dy);
          if (d < r) overlapT++;
          if (d < r * 0.5) deep++;
          if (d / r < minRatio) minRatio = d / r;
        }
      }
      if (moving === 0 && settled < 0) settled = t;
      if (settled >= 0 && t > settled) movingAfter += moving;
    }
    row.push(`${id}: ovl/m ${(overlapT / w.members.length).toFixed(0)} deep ${deep} min ${minRatio.toFixed(2)} rev/s ${(flips / (ticks / 20)).toFixed(1)} settle ${settled < 0 ? 'never' : (settled / 20).toFixed(1) + 's'}${movingAfter ? ' after ' + movingAfter : ''}`);
  }
  console.log(JSON.stringify(dev));
  for (const r of row) console.log('  ' + r);
}
