// LAB v LAB2 comparison (owner, 2026-12-16): the same measures for any movement model, one line per scene.
//   spacing   walking: median distance to the nearest ally over the two sprite bodies (1 = sprite edges touch)
//   rest      the same once everybody has stopped (move scenes)
//   slow      share of walking time under half speed      stops/s  stop-starts a walking Pokémon makes each second
//   arrive    when the last one stopped (move scenes)       deep     member-ticks with hard bodies over 10 % into each other
//   rev/s     direction reversals a second                  thru/s   choke: Pokémon a second through the gap (x > 41)
//   fight     share of the army attacking once in contact   stand    share of fighting time spent standing, not attacking
//   wrapped   surround: share of the big enemies attacked from all round (no gap over half the circle)
//   away      Pokémon that visibly walked away from their own target for half a second
// Run: npx vite-node scripts/lab/compare.ts [bodies=sc2|lab2] [scenes=army,crowd,…] [key=value …]
import { DATA } from '../../src/data';
import { startLabScene } from '../../src/dev/labRun';
import { LAB_SCENES } from '../../src/dev/labScenes';
import { radiusOf, spriteRadius } from '../../src/sim/collide';
import { coreOf } from '../../src/sim/lab2';
import { Match } from '../../src/sim/match';
import { buildLab } from '../../src/sim/scene';
import type { DevKey, Member, World } from '../../src/sim/world';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const scenes = (args.scenes ?? 'army,crowd,choke,cross,v20,v40,surround').split(',');
const fixed = Object.entries(args).filter(([k]) => !['scenes', 'ticks'].includes(k));
if (!fixed.some(([k]) => k === 'bodies')) fixed.unshift(['bodies', 'sc2']);
const dev = fixed.map(([key, value]) => ({ key: key as DevKey, value: isNaN(Number(value)) ? value : Number(value) }));
const def = buildLab();
const TICKS: Record<string, number> = { walk: 300, gap: 300, corner: 300, forest: 400, push: 300, army: 500, crowd: 600, choke: 700, cross: 500, v20: 500, v40: 600, surround: 500 };
const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const pct = (x: number) => `${(100 * x).toFixed(0)}%`;

console.log(JSON.stringify(Object.fromEntries(dev.map((d) => [d.key, d.value]))));
for (const id of scenes) {
  const sc = LAB_SCENES.find((s) => s.id === id);
  if (!sc) continue;
  const m = new Match(def, DATA.sandbox.labSeed);
  startLabScene(m, sc, dev);
  const w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
  const ticks = Number(args.ticks ?? TICKS[id] ?? 500);
  const fightScene = !!sc.tough;
  const sr = (p: Member) => spriteRadius(p.squad.species);
  // the hard bodies: LAB2's cores, else the model's bodies
  const hard = (p: Member) => (w.dev.bodies === 'lab2' ? coreOf(p.squad.species, w.dev) : radiusOf(p.squad.species, w.dev));
  let walkT = 0, slowT = 0, stops = 0, deep = 0, mt = 0, flips = 0, arrive = -1, fightT = 0, standT = 0, atkSum = 0, atkN = 0;
  const spacing: number[] = [], rest: number[] = [];
  const moving = new Map<number, boolean>(), last = new Map<number, [number, number]>(), still = new Map<number, number>(), away = new Map<number, number>(), awayIds = new Set<number>();
  const through = new Set<number>(); let thru90 = -1;
  let wrapSum = 0, wrapN = 0, contact = -1;
  const near = (p: Member, ms: Member[], f: (q: Member) => boolean) => {
    let best = Infinity, bq: Member | null = null;
    for (const q of ms) if (q !== p && f(q) && Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; bq = q; } }
    return bq ? best / (sr(p) + sr(bq)) : NaN;
  };
  for (let t = 1; t <= ticks; t++) {
    m.step();
    const ms = w.members;
    let anyMoving = false, atkNow = 0;
    for (const p of ms) {
      const vx = p.x - p.px, vy = p.y - p.py, sp = Math.hypot(vx, vy), full = p.squad.speed / DATA.engine.tickRate;
      const walking = !p.atk && !p.squad.engaged && (p.squad.path.length > 0 || (p.goal && !p.stopped));
      if (sp > 0.002) anyMoving = true;
      if (walking) {
        walkT++;
        if (sp < 0.5 * full) slowT++;
        const mv = sp > 0.1 * full;
        if (moving.get(p.id) === false && mv) stops++;
        moving.set(p.id, mv);
        if (t % 5 === 0) { const s = near(p, ms, (q) => q.squad.team === p.squad.team); if (!isNaN(s)) spacing.push(s); }
      } else moving.delete(p.id);
      const l = last.get(p.id);
      if (l && sp > 0.002 && Math.hypot(l[0], l[1]) > 0.002 && (vx * l[0] + vy * l[1]) / (sp * Math.hypot(l[0], l[1])) < -0.2) flips++;
      last.set(p.id, [vx, vy]);
      // hard bodies into each other
      if (t % 2 === 0) {
        mt++;
        const rp = hard(p);
        for (const q of ms) {
          if (q === p || Math.abs(q.x - p.x) > 2 || Math.abs(q.y - p.y) > 2) continue;
          const r = rp + hard(q);
          if (1 - Math.hypot(q.x - p.x, q.y - p.y) / r > 0.1) { deep++; break; }
        }
      }
      // fights
      if (p.squad.engaged) {
        fightT++;
        const st = !p.atk && sp < 0.002 ? (still.get(p.id) ?? 0) + 1 : 0;
        still.set(p.id, st);
        if (st > 20) standT++;
        const e = w.memberById.get(p.targetId), q = w.motion.get(p.id);
        const back = !!e && !!q && Math.hypot(q.mx, q.my) > 0.25 * full && q.mx * (e.x - p.x) + q.my * (e.y - p.y) < 0;
        const b = back ? (away.get(p.id) ?? 0) + 1 : 0;
        away.set(p.id, b);
        if (b >= 10) awayIds.add(p.id);
      }
      if (p.atk) atkNow++;
      if (id === 'choke' && p.x > 41) through.add(p.id);
    }
    if (atkNow && contact < 0) contact = t;
    if (contact > 0 && t > contact + 60) { atkSum += atkNow / ms.length; atkN++; }
    if (id === 'choke' && thru90 < 0 && through.size >= 0.9 * ms.length) thru90 = t;
    if (id === 'surround' && contact > 0 && t > contact + 60 && t % 10 === 0) {
      for (const big of ms.filter((q) => q.squad.team === 1)) {
        const angs = ms.filter((p) => p.atk && p.targetId === big.id).map((p) => Math.atan2(p.y - big.y, p.x - big.x)).sort((a, b) => a - b);
        if (!angs.length) { wrapN++; continue; }
        let gap = angs[0] + 2 * Math.PI - angs[angs.length - 1];
        for (let k = 1; k < angs.length; k++) gap = Math.max(gap, angs[k] - angs[k - 1]);
        if (gap < Math.PI) wrapSum++;
        wrapN++;
      }
    }
    if (!fightScene && !anyMoving && arrive < 0 && t > 10) arrive = t;
  }
  if (!fightScene) for (const p of w.members) { const s = near(p, w.members, (q) => q.squad.team === p.squad.team); if (!isNaN(s)) rest.push(s); }
  const out = [`  ${id.padEnd(8)}`];
  if (spacing.length) out.push(`spacing ${median(spacing).toFixed(2)}`);
  if (rest.length) out.push(`rest ${median(rest).toFixed(2)}`);
  if (walkT) out.push(`slow ${pct(slowT / walkT)}`, `stops/s ${(stops / (walkT / 20)).toFixed(3)}`);
  if (!fightScene) out.push(`arrive ${arrive < 0 ? 'never' : (arrive / 20).toFixed(1) + 's'}`);
  out.push(`deep ${pct(deep / Math.max(1, mt))}`, `rev/s ${(flips / (ticks / 20)).toFixed(1)}`);
  if (id === 'choke') out.push(`thru/s ${thru90 < 0 ? `${through.size}/${w.members.length} by end` : ((0.9 * w.members.length) / (thru90 / 20)).toFixed(2)}`);
  if (fightScene) out.push(`fight ${pct(atkSum / Math.max(1, atkN))}`, `stand ${pct(standT / Math.max(1, fightT))}`, `away ${awayIds.size}`);
  if (id === 'surround') out.push(`wrapped ${pct(wrapSum / Math.max(1, wrapN))}`);
  console.log(out.join('  '));
}
