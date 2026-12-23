// LAB v LAB2 comparison (owner, 2026-12-16): the same measures for any movement model, one line per scene.
//   spacing   walking: median distance to the nearest ally over the two sprite bodies (1 = sprite edges touch)
//   rest      the same once everybody has stopped (move scenes)
//   slow      share of walking time under half speed      stops/s  stop-starts a walking Pokémon makes each second
//   arrive    when the last one stopped (move scenes)       deep     member-ticks with hard bodies over 10 % into each other
//   rev/s     direction reversals a second                  thru/s   choke: Pokémon a second through the gap (x > 41)
//   fight     share of the army attacking once in contact   stand    share of fighting time spent standing, not attacking
//   wrapped   surround: share of the big enemies attacked from all round (no gap over half the circle)
//   away      Pokémon that visibly walked away from their own target for half a second
//   side      fights: sideways walking over forward walking (forward: along the line between the two sides' starting
//             centres) until the first attack (the run-in)
//             (owner, 2026-12-22: a line rush should run straight at the enemy, "not move left and right a bunch")
//   shuffle   fights: after contact, how far sideways a Pokémon not attacking walks, tiles a second (the left and
//             right shuffling at the front)
//   width     fights: how wide the fight is at the end, across the line between the two sides (tiles, 10th to 90th
//             percentile)
//   apart     fights: Pokémon-ticks more than 4 tiles from the rest of its squad (owner, 2026-12-22: "a single Pokémon
//             breaks apart from the group")
//   passby    fights: Pokémon-ticks spent walking, not attacking, while touching an enemy it may attack (a boxed one, under
//             box attack) ("they ignored an enemy next to them and went after a farther one")
//   switch    fights: target changes per Pokémon per 10 s
//   bnb       back-and-back: times a fighter walked away from its target for a quarter second or more and then toward it
//             again (owner, 2026-12-22: "some of the units walk backwards a bit and come back")
// Pathfinding version 3 (owner, 2026-12-22: "units that don't interrupt each other"):
//   cross     squad-mates whose straight lines to their own points cross, right after the order (pairs)
//   jam       share of walking time spent nearly stopped against a Pokémon of another order
//   left      Pokémon that never reached their point (move scenes)
//   gaps      Five gaps: Pokémon through each gap, west to east           bigmove  Past/Push: how far big allies were moved (tiles)
//   pushed    Melee behind ranged: how far the Porygon were moved toward the enemy after the melee arrived (tiles)
//   spread    Turn: the group's widest spread while walking over its spread at the start (a line of ants is high)
//   side@     Five gaps: when the first Pokémon went through a gap other than the busiest one
//   idle      Five gaps: seconds the busiest gap stood empty while Pokémon still waited north of the wall
//   persec    Five gaps: Pokémon through the busiest gap / through the others, each second (with seconds=1)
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
for (const f of ['__noImp', '__noCrowd', '__noStop']) if (args[f]) { (globalThis as any)[f] = true; delete args[f]; }
const scenes = (args.scenes ?? 'army,crowd,choke,cross,v20,v40,surround,headon,gaps,past,behind,turn').split(',');
const fixed = Object.entries(args).filter(([k]) => !['scenes', 'ticks', 'seconds', 'seed'].includes(k));
if (!fixed.some(([k]) => k === 'bodies')) fixed.unshift(['bodies', 'sc2']);
const dev = fixed.map(([key, value]) => ({ key: key as DevKey, value: isNaN(Number(value)) ? value : Number(value) }));
const def = buildLab();
const TICKS: Record<string, number> = { walk: 300, gap: 300, corner: 300, forest: 400, push: 300, army: 500, crowd: 600, choke: 700, cross: 500, v20: 500, v40: 600, surround: 500, line: 600, headon: 500, gaps: 700, past: 400, behind: 500, turn: 600, order: 400 };
const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const pct = (x: number) => `${(100 * x).toFixed(0)}%`;

console.log(JSON.stringify(Object.fromEntries(dev.map((d) => [d.key, d.value]))));
for (const id of scenes) {
  const sc = LAB_SCENES.find((s) => s.id === id);
  if (!sc) continue;
  // (seed=: each squad starts up to a quarter tile off its place, a different nudge per seed, to see how much a result
  // moves with small differences; the fights' random attack timings don't change how anyone walks)
  const m = new Match(def, DATA.sandbox.labSeed);
  let h = Number(args.seed ?? 0) * 2654435761 >>> 0;
  const rnd = () => { h = (h ^ (h >>> 15)) * 2246822519 >>> 0; h = (h + 0x9e3779b9) >>> 0; return (h & 0xffff) / 0xffff - 0.5; };
  startLabScene(m, args.seed ? { ...sc, squads: sc.squads.map((q) => ({ ...q, x: q.x + rnd() * 0.5, y: q.y + rnd() * 0.5 })) } : sc, dev);
  const w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
  const ticks = Number(args.ticks ?? TICKS[id] ?? 500);
  const fightScene = !!sc.tough;
  const sr = (p: Member) => spriteRadius(p.squad.species);
  // the hard bodies: LAB2's cores, else the model's bodies
  const hard = (p: Member) => (w.dev.bodies === 'lab2' ? coreOf(p.squad.species) : radiusOf(p.squad.species, w.dev));
  let walkT = 0, slowT = 0, stops = 0, deep = 0, mt = 0, flips = 0, arrive = -1, fightT = 0, standT = 0, atkSum = 0, atkN = 0;
  const spacing: number[] = [], rest: number[] = [];
  const moving = new Map<number, boolean>(), last = new Map<number, [number, number]>(), still = new Map<number, number>(), away = new Map<number, number>(), awayIds = new Set<number>();
  const awayRun = new Map<number, number>();
  let bnb = 0;
  let sideX = 0, sideY = 0, passby = 0, switches = 0, shufX = 0, shufN = 0, apart = 0, ax = 0, ay = 1;
  const lastTarget = new Map<number, number>();
  const through = new Set<number>(); let thru90 = -1;
  let wrapSum = 0, wrapN = 0, contact = -1;
  // version 3's measures
  let crossPairs = -1, jamT = 0, spread0 = -1, spreadMax = 0;
  const GAPS = [48, 51, 54, 57, 60], gapN = GAPS.map(() => 0);
  const gapAt: [number, number][] = []; // (tick, gap) of each Pokémon through
  const northAt: number[] = []; // Pokémon still north of the wall, each tick
  const start = new Map<number, [number, number]>(), atMelee = new Map<number, number>();
  const BIG = new Set(['snorlax', 'kangaskhan']);
  const rms = (ps: Member[]) => { if (!ps.length) return 0; let cx = 0, cy = 0; for (const p of ps) { cx += p.x; cy += p.y; } cx /= ps.length; cy /= ps.length; let s2 = 0; for (const p of ps) s2 += (p.x - cx) ** 2 + (p.y - cy) ** 2; return Math.sqrt(s2 / ps.length); };
  const segCross = (a: Member, b: Member) => {
    const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
    return o(a.x, a.y, a.gx, a.gy, b.x, b.y) * o(a.x, a.y, a.gx, a.gy, b.gx, b.gy) < 0 && o(b.x, b.y, b.gx, b.gy, a.x, a.y) * o(b.x, b.y, b.gx, b.gy, a.gx, a.gy) < 0;
  };
  const near = (p: Member, ms: Member[], f: (q: Member) => boolean) => {
    let best = Infinity, bq: Member | null = null;
    for (const q of ms) if (q !== p && f(q) && Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; bq = q; } }
    return bq ? best / (sr(p) + sr(bq)) : NaN;
  };
  for (let t = 1; t <= ticks; t++) {
    m.step();
    const ms = w.members;
    if (t === 1) {
      for (const p of ms) start.set(p.id, [p.x, p.y]);
      // the fight's axis: from team 0's starting centre to team 1's
      const c = [0, 1].map((tm) => { const q = ms.filter((p) => p.squad.team === tm); return [q.reduce((a, p) => a + p.x, 0) / (q.length || 1), q.reduce((a, p) => a + p.y, 0) / (q.length || 1)]; });
      const l = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
      if (l > 1e-6) { ax = (c[1][0] - c[0][0]) / l; ay = (c[1][1] - c[0][1]) / l; }
    }
    if (fightScene && t % 2 === 0) for (const sq of w.squads) {
      if (sq.members.length < 2) continue;
      for (const p of sq.members) { let cx = 0, cy = 0; for (const o of sq.members) if (o !== p) { cx += o.x; cy += o.y; } cx /= sq.members.length - 1; cy /= sq.members.length - 1; if (Math.hypot(p.x - cx, p.y - cy) > 4) apart += 2; }
    }
    if (t === 2 && !fightScene) {
      crossPairs = 0;
      for (const sq of w.squads) for (let a = 0; a < sq.members.length; a++) for (let b = a + 1; b < sq.members.length; b++) if (sq.members[a].goal && sq.members[b].goal && segCross(sq.members[a], sq.members[b])) crossPairs++;
    }
    if (id === 'gaps') northAt.push(ms.filter((p) => p.y < 36).length);
    if (id === 'turn') { const r0 = rms(ms); if (t === 1) spread0 = r0; else if (ms.some((p) => p.goal && !p.stopped)) spreadMax = Math.max(spreadMax, r0); }
    if (id === 'behind' && t === 80) for (const p of ms) if (p.squad.species === 'porygon') atMelee.set(p.id, p.y);
    let anyMoving = false, atkNow = 0;
    for (const p of ms) {
      const vx = p.x - p.px, vy = p.y - p.py, sp = Math.hypot(vx, vy), full = p.squad.speed / DATA.engine.tickRate;
      const walking = !p.atk && !p.squad.engaged && (p.squad.path.length > 0 || (p.goal && !p.stopped));
      if (sp > 0.002) anyMoving = true;
      if (walking) {
        walkT++;
        if (sp < 0.5 * full) slowT++;
        if (sp < 0.3 * full && ms.some((q) => q !== p && q.squad.flow !== p.squad.flow && q.squad.team === p.squad.team && Math.abs(q.x - p.x) < 1.5 && Math.abs(q.y - p.y) < 1.5 && Math.hypot(q.x - p.x, q.y - p.y) < (sr(p) + sr(q)) * 1.05)) jamT++;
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
      // line fights: sideways walking before the first attack, walking past an enemy it may attack, target changes
      if (fightScene) {
        const fwd = Math.abs(vx * ax + vy * ay), sideways = Math.abs(vx * ay - vy * ax);
        if (contact < 0) { sideX += sideways; sideY += fwd; }
        else if (t > contact + 20 && !p.atk) { shufX += sideways; shufN++; }
        const o = p.squad.order, boxed = o?.type === 'attackList' ? new Set(o.targets) : null;
        const own = w.motion.get(p.id), osp = own ? Math.hypot(own.mx, own.my) : 0;
        if (!p.atk && osp > 0.25 * full && o?.type !== 'moveOnly' && ms.some((e) => e.squad.team !== p.squad.team && (!boxed || boxed.has(e.squad.id)) && Math.abs(e.x - p.x) < 2 && Math.abs(e.y - p.y) < 2 && Math.hypot(e.x - p.x, e.y - p.y) <= (sr(p) + sr(e)) * 1.1)) passby++;
        const lt = lastTarget.get(p.id) ?? 0;
        if (p.targetId && lt && p.targetId !== lt) switches++;
        if (p.targetId) lastTarget.set(p.id, p.targetId);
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
        // (clearly back or toward: more than a quarter of the step along the line to its target; sliding round sideways
        // is neither)
        const cosT = e && q ? (q.mx * (e.x - p.x) + q.my * (e.y - p.y)) / (Math.hypot(q.mx, q.my) * Math.hypot(e.x - p.x, e.y - p.y) || 1) : 0;
        const moving = !!e && !!q && Math.hypot(q.mx, q.my) > 0.25 * full;
        const toward = moving && cosT > 0.25, clearlyBack = moving && cosT < -0.25;
        if (clearlyBack) awayRun.set(p.id, (awayRun.get(p.id) ?? 0) + 1);
        else if (toward) { if ((awayRun.get(p.id) ?? 0) >= 5) bnb++; awayRun.set(p.id, 0); }
      }
      if (p.atk) atkNow++;
      if (id === 'choke' && p.x > 41) through.add(p.id);
      if (id === 'gaps' && p.py < 36 && p.y >= 36) { let best = 0; for (let g = 1; g < GAPS.length; g++) if (Math.abs(p.x - GAPS[g] - 0.5) < Math.abs(p.x - GAPS[best] - 0.5)) best = g; gapN[best]++; gapAt.push([t, best]); }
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
  if (fightScene) out.push(`fight ${pct(atkSum / Math.max(1, atkN))}`, `stand ${pct(standT / Math.max(1, fightT))}`, `away ${awayIds.size}`, `bnb ${bnb}`, `side ${(sideX / Math.max(1e-6, sideY)).toFixed(2)}`, `shuffle ${((shufX / Math.max(1, shufN)) * DATA.engine.tickRate).toFixed(2)}`, `passby ${passby}`, `apart ${apart}`, `switch ${(switches / Math.max(1, w.members.length) / (ticks / 200)).toFixed(2)}`);
  if (fightScene) { const sd = w.members.map((p) => p.x * ay - p.y * ax).sort((a, b) => a - b); out.push(`width ${(sd[Math.floor(sd.length * 0.9)] - sd[Math.floor(sd.length * 0.1)]).toFixed(1)}`); }
  if (id === 'surround') out.push(`wrapped ${pct(wrapSum / Math.max(1, wrapN))}`);
  if (crossPairs >= 0) out.push(`cross ${crossPairs}`);
  if (walkT) out.push(`jam ${pct(jamT / walkT)}`);
  if (!fightScene) out.push(`left ${w.members.filter((p) => p.goal && !p.stopped && Math.hypot(p.gx - p.x, p.gy - p.y) > 2).length}`);
  if (id === 'gaps') {
    out.push(`gaps ${gapN.join('/')}`);
    const main = gapN.indexOf(Math.max(...gapN));
    const side = gapAt.find(([, g]) => g !== main);
    out.push(`side@ ${side ? (side[0] / 20).toFixed(1) + 's' : 'never'}`);
    // seconds (whole) after the first Pokémon went through, while some still wait north, with nobody through the busiest gap
    const first = gapAt.length ? gapAt[0][0] : ticks;
    let idle = 0;
    for (let sec = Math.floor(first / 20); sec * 20 < ticks; sec++) {
      const waiting = northAt[Math.min(northAt.length - 1, sec * 20 + 19)] > 0;
      if (waiting && !gapAt.some(([tt, g]) => g === main && tt >= sec * 20 && tt < sec * 20 + 20)) idle++;
    }
    out.push(`idle ${idle}s`);
    if (args.seconds) { const last = Math.ceil((gapAt.at(-1)?.[0] ?? 0) / 20); const ps: string[] = []; for (let sec = 0; sec <= last; sec++) { const inS = gapAt.filter(([tt]) => tt >= sec * 20 && tt < sec * 20 + 20); ps.push(`${inS.filter(([, g]) => g === main).length}/${inS.filter(([, g]) => g !== main).length}`); } out.push(`persec ${ps.join(' ')}`); }
  }
  if (id === 'past' || id === 'push') { let d = 0; for (const p of w.members) if (BIG.has(p.squad.species)) { const s0 = start.get(p.id); if (s0) d += Math.hypot(p.x - s0[0], p.y - s0[1]); } out.push(`bigmove ${d.toFixed(2)}`); }
  if (id === 'behind') { let d = 0; for (const p of w.members) { const y0 = atMelee.get(p.id); if (y0 !== undefined) d += Math.max(0, p.y - y0); } out.push(`pushed ${d.toFixed(2)}`); }
  if (id === 'turn') out.push(`spread ${(spreadMax / Math.max(1e-6, spread0)).toFixed(2)}`);
  console.log(out.join('  '));
}
