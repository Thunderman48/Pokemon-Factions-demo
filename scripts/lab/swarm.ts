// Swarm measurements for the StarCraft II model (owner, 2026-12-14): one line per scene.
//   retreat  team 0 is told to Move only away mid-fight: how many got 6 tiles away from where they were within 6 s,
//            how many went through the enemy, and when 90 % were that far
//   shove    team 0 is told to Move only through the enemy mid-fight: how many got past every enemy
//   ambush   idle squads attacked: ticks from the first attack on each until it fights back (never: -)
//   crowd    the army moved again: when its members start moving, inner quarter vs outer quarter, and how many
//            hadn't moved 3 s after the order
//   v40      40 v 40 melee, from contact on: the most attackers on one enemy, the most units (attacking or going for
//            it) with one target, the share of the enemy's front members being attacked, the width of each side, the
//            share of fighting time spent standing behind allies, and how many walked away from their own target
// Run: npx vite-node scripts/lab/swarm.ts [scenes=retreat,shove,ambush,crowd,v40] [key=value …]
import { DATA } from '../../src/data';
import { startLabScene } from '../../src/dev/labRun';
import { LAB_SCENES } from '../../src/dev/labScenes';
import { Match } from '../../src/sim/match';
import { buildLab } from '../../src/sim/scene';
import { radiusOf } from '../../src/sim/collide';
import type { DevKey, Member, World } from '../../src/sim/world';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const scenes = (args.scenes ?? 'retreat,shove,ambush,crowd,v40').split(',');
const fixed = Object.entries(args).filter(([k]) => !['scenes'].includes(k));
const def = buildLab();
const team = (w: World, t: number) => w.members.filter((m) => m.squad.team === t);

{
  const dev = [['bodies', 'sc2'], ...fixed].map(([key, value]) => ({ key: key as DevKey, value: isNaN(Number(value)) ? value : Number(value) }));
  console.log(JSON.stringify(Object.fromEntries(dev.map((d) => [d.key, d.value]))));
  for (const id of scenes) {
    const sc = LAB_SCENES.find((s) => s.id === id);
    if (!sc) continue;
    const m = new Match(def, DATA.sandbox.labSeed);
    startLabScene(m, sc, dev);
    const w = m.world;
    if (id === 'retreat' || id === 'shove') {
      const order = 140;
      let most = -1, away = 0, shoved = 0;
      const from = new Map<number, [number, number]>();
      for (let t = 1; t < order + 400; t++) {
        m.step();
        if (t === order) for (const p of team(w, 0)) from.set(p.id, [p.x, p.y]);
        // fighting enemies moved by something other than their own step while touching team 0 and none of their own
        // (shoved by the walkers)
        if (t > order) for (const q of team(w, 1)) {
          const mo = (w as unknown as { motion: Map<number, { mx: number; my: number; fight?: boolean }> }).motion.get(q.id);
          if (!mo?.fight) continue;
          const d = Math.hypot(q.x - q.px - mo.mx, q.y - q.py - mo.my);
          if (d < 0.005) continue;
          const touch = (o: Member) => o !== q && Math.hypot(o.x - q.x, o.y - q.y) - radiusOf(o.squad.species, w.dev) - radiusOf(q.squad.species, w.dev) < 0.02;
          if (w.members.some((o) => o.squad.team === 0 && touch(o)) && !w.members.some((o) => o.squad.team === 1 && touch(o))) shoved += d;
        }
        if (id === 'retreat' && t > order) {
          const a = team(w, 0), far = a.filter((p) => { const f = from.get(p.id); return f && Math.hypot(p.x - f[0], p.y - f[1]) >= 6; }).length;
          if (t === order + 120) away = far;
          if (most < 0 && far >= 0.9 * a.length) most = t - order;
        }
      }
      const a = team(w, 0), e = team(w, 1), eMin = Math.min(...e.map((q) => q.y)), eMax = Math.max(...e.map((q) => q.y));
      if (id === 'retreat') {
        const through = a.filter((p) => p.y > eMax).length;
        console.log(`  retreat  6 tiles away within 6 s ${away}/${a.length}  through the enemy ${through}  90 % away after ${most < 0 ? 'never' : (most / 20).toFixed(1) + ' s'}`);
      } else {
        console.log(`  shove    got past every enemy ${a.filter((p) => p.y > eMax).length}/${a.length}  (enemy y ${eMin.toFixed(1)}–${eMax.toFixed(1)}); fighting enemies shoved by the walkers ${shoved.toFixed(1)} tiles in all`);
      }
    } else if (id === 'ambush') {
      const victims = w.squads.filter((s) => s.team === 0);
      const hitAt = new Map<number, number>(), backAt = new Map<number, number>();
      for (let t = 1; t < 400; t++) {
        m.step();
        for (const v of victims) {
          if (!hitAt.has(v.id) && w.members.some((q) => q.squad.team === 1 && q.atk && w.memberById.get(q.targetId)?.squad === v)) hitAt.set(v.id, t);
          if (hitAt.has(v.id) && !backAt.has(v.id) && v.members.some((p) => p.atk)) backAt.set(v.id, t);
        }
      }
      console.log(`  ambush   ${victims.map((v) => `${v.species}: attacked at ${hitAt.has(v.id) ? (hitAt.get(v.id)! / 20).toFixed(1) + ' s' : '-'}, fights back ${backAt.has(v.id) ? ((backAt.get(v.id)! - hitAt.get(v.id)!) / 20).toFixed(1) + ' s later' : 'never'}`).join('; ')}`);
    } else if (id === 'crowd') {
      const order = 240;
      let start = new Map<number, number>(), at0 = new Map<number, [number, number]>(), ranked: Member[] = [];
      for (let t = 1; t < order + 400; t++) {
        m.step();
        if (t === order - 1) {
          const ms = w.members, cx = ms.reduce((s, p) => s + p.x, 0) / ms.length, cy = ms.reduce((s, p) => s + p.y, 0) / ms.length;
          ranked = [...ms].sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy));
          for (const p of ms) at0.set(p.id, [p.x, p.y]);
        }
        if (t >= order) for (const p of w.members) { const a = at0.get(p.id); if (a && !start.has(p.id) && Math.hypot(p.x - a[0], p.y - a[1]) > 0.2) start.set(p.id, t - order); }
      }
      const q = Math.floor(ranked.length / 4), mean = (l: Member[]) => l.reduce((s, p) => s + (start.get(p.id) ?? 400), 0) / l.length / 20;
      const late = ranked.filter((p) => (start.get(p.id) ?? 400) > 60).length;
      console.log(`  crowd    inner quarter starts after ${mean(ranked.slice(0, q)).toFixed(2)} s, outer ${mean(ranked.slice(-q)).toFixed(2)} s; not moving 3 s after the order: ${late}/${ranked.length}`);
    } else if (id === 'v40') {
      let mostAtk = 0, mostAll = 0, front = 0, frontHit = 0, n = 0, width0 = 0, width1 = 0, fightT = 0, standT = 0;
      const still = new Map<number, number>(), away = new Map<number, number>(), awayIds = new Set<number>();
      const span = (l: Member[]) => Math.max(...l.map((p) => p.x)) - Math.min(...l.map((p) => p.x));
      const w0 = span(team(w, 0));
      for (let t = 1; t < 700; t++) {
        m.step();
        // standing behind allies: going for a target, not attacking, not moving for over a second; walking away: its own
        // step points away from its target at over a quarter of its speed for half a second (not going round)
        const mo = (w as unknown as { motion: Map<number, { mx: number; my: number }> }).motion;
        for (const p of w.members) {
          if (!p.squad.engaged) continue;
          fightT++;
          const st = !p.atk && Math.hypot(p.x - p.px, p.y - p.py) < 0.002 ? (still.get(p.id) ?? 0) + 1 : 0;
          still.set(p.id, st);
          if (st > 20) standT++;
          const e = w.memberById.get(p.targetId), q = mo.get(p.id);
          const back = !!e && !!q && !p.round && Math.hypot(q.mx, q.my) > (0.25 * p.squad.speed) / 20 && q.mx * (e.x - p.x) + q.my * (e.y - p.y) < 0;
          const b = back ? (away.get(p.id) ?? 0) + 1 : 0;
          away.set(p.id, b);
          if (b >= 10) awayIds.add(p.id);
        }
        if (t < 250 || t % 10) continue;
        const atk = new Map<number, number>(), all = new Map<number, number>();
        for (const p of w.members) if (p.targetId) { all.set(p.targetId, (all.get(p.targetId) ?? 0) + 1); if (p.atk) atk.set(p.targetId, (atk.get(p.targetId) ?? 0) + 1); }
        mostAtk = Math.max(mostAtk, ...atk.values(), 0); mostAll = Math.max(mostAll, ...all.values(), 0);
        // team 1's front: its members within 1.5 tiles of an enemy
        const e = team(w, 1), a = team(w, 0);
        const fr = e.filter((q) => a.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 1.5));
        front += fr.length; frontHit += fr.filter((q) => atk.has(q.id)).length;
        width0 += span(a); width1 += span(e); n++;
      }
      console.log(`  v40      most attackers on one enemy ${mostAtk}, most units after one target ${mostAll}; enemy front attacked ${((100 * frontHit) / Math.max(1, front)).toFixed(0)} %; width ${(width0 / n).toFixed(1)} / ${(width1 / n).toFixed(1)} tiles (start ${w0.toFixed(1)}); standing behind allies ${((100 * standT) / Math.max(1, fightT)).toFixed(0)} % of fighting time; walking away from their target ${awayIds.size}`);
    }
  }
}
