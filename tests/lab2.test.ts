// LAB2 movement model (owner, 2026-12-16; Dev Mode → LAB2; src/sim/lab2.ts): small hard cores with soft spacing,
// pushing instead of stopping, one flow field per order, a group stop, and a team attack field in fights. Each test
// is one of the owner's complaints or rules, checked against LAB2 (and, where it is a comparison, against LAB).
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { startLabScene } from '../src/dev/labRun';
import { LAB_SCENES } from '../src/dev/labScenes';
import { spriteRadius } from '../src/sim/collide';
import { coreOf, FlowField } from '../src/sim/lab2';
import { hashWorld } from '../src/sim/hash';
import { Match } from '../src/sim/match';
import { buildLab } from '../src/sim/scene';
import type { DevKey, World } from '../src/sim/world';

const LAB = buildLab();
const scene = (id: string) => LAB_SCENES.find((s) => s.id === id)!;
function run(id: string, dev: Partial<Record<DevKey, string | number>> = {}) {
  const m = new Match(LAB, DATA.sandbox.labSeed);
  startLabScene(m, scene(id), Object.entries({ bodies: 'lab2', lab2Version: 1, ...dev }).map(([key, value]) => ({ key: key as DevKey, value: value! })));
  return m;
}
/** Share of Pokémon whose hard core is over 10 % into another's. */
const deepCores = (w: World) => {
  let n = 0;
  for (const p of w.members) {
    for (const q of w.members) {
      if (q === p || Math.abs(q.x - p.x) > 2 || Math.abs(q.y - p.y) > 2) continue;
      const r = coreOf(p.squad.species) + coreOf(q.squad.species);
      if (1 - Math.hypot(q.x - p.x, q.y - p.y) / r > 0.1) { n++; break; }
    }
  }
  return n / Math.max(1, w.members.length);
};

describe('Pathfinding flow fields', () => {
  test('a field leads round the wall through its gap, and never across a wall', () => {
    const f = new FlowField(LAB.map, [[46, 12]], 1);
    expect(f.at(36, 12)).toBeGreaterThan(0);
    // from the far side of the wall the first step heads toward the gap's row
    const d = f.dir(36, 6)!;
    expect(d[1]).toBeGreaterThan(0);
    // a wall tile itself is never reached
    expect(f.at(40.5, 8.5)).toBe(-1);
  });
});

describe('Pathfinding version 1, the owner\'s complaints (2026-12-16)', () => {
  test('every Pathfinding setting gives the same result twice (lockstep)', () => {
    const opts: Partial<Record<DevKey, string | number>>[] = [
      {}, { squadSet: 'all15' }, { lab2Version: 1 }, { lab2Version: 2 }, { lab2Version: 3 },
      { lab2Version: 3, v3Squad: 'off', v3Squads: 'off', v3Patience: 'off' },
    ];
    for (const dev of opts) {
      const h = () => { const m = run('v20', dev); for (let t = 0; t < 200; t++) m.step(); return hashWorld(m.world); };
      expect(h(), JSON.stringify(dev)).toBe(h());
    }
  }, 60000);

  test('a crowd squeezes through a one-tile gap without jamming, faster than LAB, and hard cores never sink into each other', () => {
    const through = (bodies: string) => {
      const m = run('choke', { bodies });
      let deep = 0, peak = 0, k = 0;
      for (let t = 0; t < 140; t++) { m.step(); if (t % 10 === 0 && bodies === 'lab2') { const d = deepCores(m.world); deep += d; peak = Math.max(peak, d); k++; } }
      return { n: m.world.members.filter((p) => p.x > 41).length, deep: deep / Math.max(1, k), peak };
    };
    const lab2 = through('lab2'), lab = through('sc2');
    // (version 1 with the owner's 80 % core: about as quick as LAB through the gap, and the cores are squeezed there
    // (27 % of Pokémon over 10 % into another core at the gap, on average); version 2's own test asks for better)
    expect(lab2.n).toBeGreaterThanOrEqual(lab.n - 2);
    expect(lab2.deep).toBeLessThan(0.35);
  }, 60000);

  test('Pokémon walk closer together than in LAB (less space), and stand at the LAB2 spacing', () => {
    const gaps = (bodies: string) => {
      const m = run('army', { bodies });
      for (let t = 0; t < 400; t++) m.step();
      const w = m.world, out: number[] = [];
      for (const p of w.members) {
        let g = Infinity;
        for (const q of w.members) if (q !== p) g = Math.min(g, Math.hypot(q.x - p.x, q.y - p.y));
        out.push(g);
      }
      out.sort((a, b) => a - b);
      return out[out.length >> 1];
    };
    expect(gaps('lab2')).toBeLessThan(gaps('sc2'));
  }, 60000);

  test('a walking group doesn\'t stop and start: walkers keep moving', () => {
    const m = run('cross');
    let walkT = 0, stops = 0;
    const was = new Map<number, boolean>();
    for (let t = 0; t < 300; t++) {
      m.step();
      for (const p of m.world.members) {
        if (!p.goal || p.stopped) { was.delete(p.id); continue; }
        walkT++;
        const mv = Math.hypot(p.x - p.px, p.y - p.py) > 0.1 * p.squad.speed / DATA.engine.tickRate;
        if (was.get(p.id) === false && mv) stops++;
        was.set(p.id, mv);
      }
    }
    expect(stops / (walkT / 20)).toBeLessThan(0.05); // under one stop-start every 20 s of walking
  }, 30000);

  test('in a big melee fight most Pokémon fight instead of standing behind their allies', () => {
    const m = run('v40');
    let atk = 0, n = 0;
    for (let t = 0; t < 450; t++) { m.step(); if (t >= 300) { atk += m.world.members.filter((p) => p.atk).length; n += m.world.members.length; } }
    expect(atk / n).toBeGreaterThan(0.35); // (version 1 with the 80 % core: about 40 %)
  }, 60000);

  test('the swarm wraps round big enemies: some are attacked from all round', () => {
    const m = run('surround');
    let wrapped = 0;
    for (let t = 0; t < 400; t++) {
      m.step();
      if (t < 150 || t % 20) continue;
      for (const big of m.world.members.filter((q) => q.squad.team === 1)) {
        const a = m.world.members.filter((p) => p.atk && p.targetId === big.id).map((p) => Math.atan2(p.y - big.y, p.x - big.x)).sort((x, y) => x - y);
        if (a.length < 3) continue;
        let gap = a[0] + 2 * Math.PI - a[a.length - 1];
        for (let k = 1; k < a.length; k++) gap = Math.max(gap, a[k] - a[k - 1]);
        if (gap < Math.PI) wrapped++;
      }
    }
    expect(wrapped).toBeGreaterThan(0);
  }, 30000);

  test('nobody walks away from its own target (no turning back in a big fight)', () => {
    const m = run('v40');
    const away = new Map<number, number>();
    let worst = 0;
    for (let t = 0; t < 400; t++) {
      m.step();
      const w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
      for (const p of w.members) {
        const e = w.memberById.get(p.targetId), mo = w.motion.get(p.id);
        const back = !!e && !!mo && !p.atk && Math.hypot(mo.mx, mo.my) > 0.25 * p.squad.speed / DATA.engine.tickRate && mo.mx * (e.x - p.x) + mo.my * (e.y - p.y) < 0;
        const k = back ? (away.get(p.id) ?? 0) + 1 : 0;
        away.set(p.id, k);
        worst = Math.max(worst, k);
      }
    }
    expect(worst).toBeLessThan(20); // (version 1: a few walk a step back for up to 15 ticks)
  }, 30000);
});

describe.each([1, 2, 3])('Pathfinding version %i keeps the owner\'s rules', (version) => {
  test('Move only takes units out of a fight, and never through the enemy', () => {
    const m = run('retreat', { lab2Version: version });
    for (let t = 1; t <= 140; t++) m.step();
    const ours = m.world.members.filter((p) => p.squad.team === 0), from = ours.map((p) => [p.x, p.y]);
    const eMin = Math.min(...m.world.members.filter((q) => q.squad.team === 1).map((q) => q.y));
    for (let t = 0; t < 120; t++) m.step();
    expect(ours.filter((p, k) => Math.hypot(p.x - from[k][0], p.y - from[k][1]) >= 6).length / ours.length).toBeGreaterThan(0.9);
    const eMax = Math.max(...m.world.members.filter((q) => q.squad.team === 1).map((q) => q.y));
    expect(ours.filter((p, k) => from[k][1] < eMin && p.y > eMax).length).toBe(0);
  });

  test('idle squads attacked by melee fight back', () => {
    const m = run('ambush', { lab2Version: version });
    const victim = m.world.squads.find((q) => q.team === 0 && q.species === 'eevee')!;
    let fought = false;
    for (let t = 0; t < 200 && !fought; t++) { m.step(); fought = victim.members.some((p) => p.atk); }
    expect(fought).toBe(true);
  });

  test('a settled army moved again starts together', () => {
    const m = run('crowd', { lab2Version: version });
    for (let t = 1; t < 240; t++) m.step();
    const at = new Map(m.world.members.map((p) => [p.id, [p.x, p.y]]));
    for (let t = 0; t < 60; t++) m.step();
    const still = m.world.members.filter((p) => { const a = at.get(p.id); return !!a && Math.hypot(p.x - a[0], p.y - a[1]) < 0.2; });
    expect(still.length).toBe(0);
  });

  test('a big-squad army (All 20) moves and stands without collapsing', () => {
    const m = run('army', { squadSet: 'all20', lab2Version: version });
    expect(deepCores(m.world)).toBeLessThan(0.01);
    let recalls = 0;
    for (let t = 0; t < 400; t++) { m.step(); recalls += m.world.events.filter((e) => e.t === 'recallFar').length; m.world.events.length = 0; }
    // (with 800 packed round one click a 20-member squad's points can spread past the 8-tile recall: a few recalls,
    // in both versions; version 1 had 4)
    expect(recalls).toBeLessThanOrEqual(4);
    expect(deepCores(m.world)).toBeLessThan(0.02);
  }, 60000);
});

// Pathfinding version 2 (owner, 2026-12-16): direct attack orders go round from any distance; the big clash and the
// fight wobble fixed
describe('Pathfinding version 2', () => {
  const onTarget = (version: number) => {
    const m = run('order', { lab2Version: version });
    const target = m.world.squads[3], decoy = m.world.squads[4];
    let most = 0, wrong = 0;
    for (let t = 0; t < 300; t++) {
      m.step();
      const ours = m.world.members.filter((p) => p.squad.team === 0);
      most = Math.max(most, ours.filter((p) => p.atk && m.world.memberById.get(p.targetId)?.squad === target).length);
      wrong += ours.filter((p) => p.atk && m.world.memberById.get(p.targetId)?.squad === decoy).length;
    }
    return { most, wrong };
  };

  test('a direct attack order finds the way round the wall to a far target, and goes for it only', () => {
    const v2 = onTarget(2), v1 = onTarget(1);
    expect(v2.most).toBeGreaterThan(v1.most); // version 1 presses against the wall
    expect(v2.most).toBeGreaterThanOrEqual(8);
    expect(v2.wrong).toBe(0);
  }, 30000);

  test('a big clash (All 15) crushes fewer hard cores and wobbles less than version 1', async () => {
    // (it runs about a minute: it lets the test runner's messages through every 50 ticks, or the runner times out)
    const clash = async (version: number) => {
      const m = run('v40', { squadSet: 'all15', lab2Version: version });
      let deep = 0, k = 0, flips = 0;
      const last = new Map<number, [number, number]>();
      for (let t = 0; t < 600; t++) {
        if (t % 50 === 0) await new Promise((r) => setTimeout(r, 0));
        m.step();
        for (const p of m.world.members) {
          const vx = p.x - p.px, vy = p.y - p.py, l = last.get(p.id);
          if (l && Math.hypot(vx, vy) > 0.002 && Math.hypot(l[0], l[1]) > 0.002 && vx * l[0] + vy * l[1] < -0.2 * Math.hypot(vx, vy) * Math.hypot(l[0], l[1])) flips++;
          last.set(p.id, [vx, vy]);
        }
        if (t >= 200 && t % 50 === 0) { deep += deepCores(m.world); k++; }
      }
      return { deep: deep / k, flips };
    };
    const v2 = await clash(2), v1 = await clash(1);
    expect(v2.deep).toBeLessThan(v1.deep);
    expect(v2.flips).toBeLessThan(v1.flips * 0.75);
  }, 240000);
});

// Pathfinding version 3 (owner, 2026-12-22: "a pathfinding system that doesn't interrupt each other"; each kind of
// interrupting a Dev Mode row): every row's own measure, against version 2
describe('Pathfinding version 3', () => {
  /** Walks a scene for `ticks`; how many squad-mate pairs' straight lines to their points cross right after the
   *  order, how many never reached their points, how much walking time was spent nearly stopped against walkers of
   *  another order, how far the big allies were moved, and how many went through each of the five gaps. */
  const walkScene = (id: string, dev: Partial<Record<DevKey, string | number>>, ticks: number) => {
    const m = run(id, dev), w = m.world;
    const start = new Map<number, [number, number]>();
    let crossPairs = 0, walkT = 0, jamT = 0;
    const gaps = [0, 0, 0, 0, 0], through: [number, number][] = [], north: number[] = [];
    const turn = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    for (let t = 1; t <= ticks; t++) {
      m.step();
      if (t === 1) for (const p of w.members) start.set(p.id, [p.x, p.y]);
      if (t === 2)
        for (const sq of w.squads)
          for (let a = 0; a < sq.members.length; a++)
            for (let b = a + 1; b < sq.members.length; b++) {
              const p = sq.members[a], q = sq.members[b];
              if (p.goal && q.goal && turn(p.x, p.y, p.gx, p.gy, q.x, q.y) * turn(p.x, p.y, p.gx, p.gy, q.gx, q.gy) < 0 && turn(q.x, q.y, q.gx, q.gy, p.x, p.y) * turn(q.x, q.y, q.gx, q.gy, p.gx, p.gy) < 0) crossPairs++;
            }
      for (const p of w.members) {
        if (p.goal && !p.stopped) {
          walkT++;
          const slow = Math.hypot(p.x - p.px, p.y - p.py) < 0.3 * p.squad.speed / DATA.engine.tickRate;
          if (slow && w.members.some((q) => q !== p && q.squad.flow !== p.squad.flow && Math.hypot(q.x - p.x, q.y - p.y) < 1.05 * (coreOf(p.squad.species) + coreOf(q.squad.species)) / DATA.engine.lab2.core)) jamT++;
        }
        if (id === 'gaps' && p.py < 36 && p.y >= 36) { const g = [48, 51, 54, 57, 60].reduce((b, gx, k, all) => (Math.abs(p.x - gx - 0.5) < Math.abs(p.x - all[b] - 0.5) ? k : b), 0); gaps[g]++; through.push([t, g]); }
      }
      if (id === 'gaps') north.push(w.members.filter((p) => p.y < 36).length);
    }
    const left = w.members.filter((p) => p.goal && !p.stopped && Math.hypot(p.gx - p.x, p.gy - p.y) > 2).length;
    let bigMoved = 0;
    for (const p of w.members) if (p.squad.species === 'snorlax' || p.squad.species === 'kangaskhan') { const s0 = start.get(p.id)!; bigMoved += Math.hypot(p.x - s0[0], p.y - s0[1]); }
    // seconds (after the first went through) the busiest gap had nobody through it while some still waited north
    const main = gaps.indexOf(Math.max(...gaps));
    let mainIdle = 0;
    for (let sec = Math.floor((through[0]?.[0] ?? ticks) / 20); sec * 20 + 19 < north.length; sec++)
      if (north[sec * 20 + 19] > 0 && !through.some(([tt, g]) => g === main && tt >= sec * 20 && tt < sec * 20 + 20)) mainIdle++;
    return { crossPairs, left, jam: jamT / Math.max(1, walkT), bigMoved, gaps, mainIdle, settled: w.members.every((p) => !p.goal || p.stopped) };
  };
  const v3 = (rows: Partial<Record<DevKey, string>> = {}) => ({ lab2Version: 3, ...rows });

  test('version 3 with every row off plays exactly as version 2 where no big Pokémon are about (its tiers are always on)', () => {
    // (the world's hash also holds the settings, so positions are compared)
    const h = (dev: Partial<Record<DevKey, string | number>>) => { const m = run('cross', dev); for (let t = 0; t < 200; t++) m.step(); return JSON.stringify(m.world.members.map((p) => [p.id, p.x, p.y])); };
    expect(h(v3({ v3Squad: 'off', v3Squads: 'off', v3Patience: 'off' }))).toBe(h({ lab2Version: 2 }));
  }, 30000);

  test.each(['choke', 'cross', 'army'])('inside a squad (%s): squad-mates\' lines to their own points never cross (version 2\'s do)', (id) => {
    expect(walkScene(id, v3(), 3).crossPairs).toBe(0);
    expect(walkScene(id, { lab2Version: 2 }, 3).crossPairs).toBeGreaterThan(0);
  }, 60000);

  test('between squads: two groups meeting head-on in a corridor pass with less jamming, and sooner', () => {
    const a = walkScene('headon', v3(), 400), b = walkScene('headon', { lab2Version: 2 }, 400);
    expect(a.jam).toBeLessThan(b.jam * 0.75);
    expect(a.settled).toBe(true);
  }, 60000);

  test('big v small: small Pokémon walking past don\'t move the big idle ones (version 2 shoves them tiles away)', () => {
    expect(walkScene('past', v3(), 300).bigMoved).toBeLessThan(0.5);
    expect(walkScene('past', { lab2Version: 2 }, 300).bigMoved).toBeGreaterThan(5);
    expect(walkScene('push', v3(), 300).bigMoved).toBeLessThan(0.5);
  }, 60000);

  test('nobody gives up (version 2): through five gaps it leaves some behind', () => {
    expect(walkScene('gaps', { lab2Version: 2 }, 900).left).toBeGreaterThan(0);
  }, 60000);
  test('nobody gives up: through five gaps everyone gets there, and the busiest gap never empties while others still wait (owner, 2026-12-22)', () => {
    const a = walkScene('gaps', v3(), 900);
    expect(a.left).toBe(0);
    expect(a.gaps.filter((n) => n > 0).length).toBeGreaterThanOrEqual(2);
    expect(a.mainIdle).toBeLessThanOrEqual(1); // (one quiet second at the tail, as the last few go through, at most)
  }, 60000);

  // owner, 2026-12-22: "some of the units walk backwards a bit and come back", in fights. A back-and-back is a fighter
  // stepping clearly back from its own target (over a quarter of its step along the line to it) for 5 ticks or more,
  // then clearly toward it again; version 2 does it hundreds of times in 20 v 20 (scripts/lab/compare.ts, bnb)
  const backAndBack = (id: string, dev: Partial<Record<DevKey, string | number>>) => {
    const m = run(id, dev), w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
    const runs = new Map<number, number>();
    let n = 0;
    for (let t = 0; t < 600; t++) {
      m.step();
      for (const p of w.members) {
        if (!p.squad.engaged) continue;
        const e = w.memberById.get(p.targetId), mo = w.motion.get(p.id);
        if (!e || !mo || Math.hypot(mo.mx, mo.my) <= 0.25 * p.squad.speed / DATA.engine.tickRate) continue;
        const c = (mo.mx * (e.x - p.x) + mo.my * (e.y - p.y)) / (Math.hypot(mo.mx, mo.my) * Math.hypot(e.x - p.x, e.y - p.y) || 1);
        if (c < -0.25) runs.set(p.id, (runs.get(p.id) ?? 0) + 1);
        else if (c > 0.25) { if ((runs.get(p.id) ?? 0) >= 5) n++; runs.set(p.id, 0); }
      }
    }
    return n;
  };
  // (owner, 2026-12-22, later: "not wait when there is room": a Pokémon walks round to a free place even when that
  // starts with a step back, and keeps it, so it no longer turns back halfway; what is left is the walks round)
  test.each(['v20', 'surround'])('fights (%s): far less walking back and coming again than version 2', (id) => {
    const two = backAndBack(id, { lab2Version: 2 }), three = backAndBack(id, v3());
    expect(two).toBeGreaterThan(20);
    expect(three).toBeLessThan(two);
  }, 60000);

  // owner, 2026-12-22: two long rows told to fight with a box attack should feel like a zergling rush
  const lineFight = (dev: Partial<Record<DevKey, string | number>>) => {
    const m = run('line', dev), w = m.world as World & { motion: Map<number, { mx: number; my: number }> };
    const last = new Map<number, number>();
    let passby = 0, switches = 0, sideways = 0, met = false;
    for (let t = 0; t < 400; t++) {
      m.step();
      if (!met) met = w.members.some((p) => p.atk);
      for (const p of w.members) {
        // (the columns run north to south: across is x)
        if (met && !p.atk) sideways += Math.abs(p.x - p.px);
        const o = p.squad.order, boxed = o?.type === 'attackList' ? new Set(o.targets) : null, mo = w.motion.get(p.id);
        const rp = spriteRadius(p.squad.species);
        if (!p.atk && mo && Math.hypot(mo.mx, mo.my) > 0.25 * p.squad.speed / DATA.engine.tickRate
          && w.members.some((e) => e.squad.team !== p.squad.team && (!boxed || boxed.has(e.squad.id)) && Math.hypot(e.x - p.x, e.y - p.y) <= (rp + spriteRadius(e.squad.species)) * 1.1)) passby++;
        const lt = last.get(p.id) ?? 0;
        if (p.targetId && lt && p.targetId !== lt) switches++;
        if (p.targetId) last.set(p.id, p.targetId);
      }
    }
    return { passby, switches, sideways };
  };
  // (two columns end to end, owner 2026-12-23. Walking past: Pokémon-ticks walking, not attacking, while touching a
  // boxed enemy; most of what is left is the safety recall walking one back to its squad. Sideways: how far those not
  // attacking walk across the line between the two sides once they have met; version 2 shuffles about twice as much)
  // (owner, 2026-12-23: Pokémon froze in big fights behind their own front row. The less sideways shuffling and fewer
  // target changes than version 2 asked for here came partly from that freezing: walking round to the sides to
  // surround counts as sideways. Those two checks went; tests/pathAudit.test.ts checks nobody freezes.)
  // (owner, 2026-12-23, after research: a Pokémon blocked behind its own front row slides sideways toward its place,
  // never back, or waits for room; walking round, as just before, made it walk back and come again 65 times here)
  test('line rush (two columns, box attack): little walking back and coming again', () => {
    const n = backAndBack('line', v3());
    expect(n).toBeLessThan(25);
  }, 60000);

  test('line rush (two columns, box attack): few walk past a boxed enemy they touch', () => {
    const three = lineFight(v3());
    expect(three.passby).toBeLessThan(120);
  }, 90000);
});
