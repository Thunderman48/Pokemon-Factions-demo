// The StarCraft II model (owner, 2026-12-13; LAB → Bodies → StarCraft II), rebuilt from Blizzard's GDC 2011 talk
// (via the Game Development Stack Exchange summary), SC2's unit data, Liquipedia and jdxdev's notes. Each collision
// rule from the talk, own destinations, the magic box, melee in range, settling, and lockstep.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { startLabScene } from '../src/dev/labRun';
import { LAB_SCENES, type LabScene } from '../src/dev/labScenes';
import { radiusOf, sharesFor, spriteRadius, type Motion } from '../src/sim/collide';
import { hashWorld } from '../src/sim/hash';
import { Match } from '../src/sim/match';
import { buildLab } from '../src/sim/scene';
import type { DevKey, Member, World } from '../src/sim/world';

const LAB = buildLab();
const scene = (id: string) => LAB_SCENES.find((s) => s.id === id)!;
function run(sc: LabScene, dev: Partial<Record<DevKey, string | number>> = {}) {
  const m = new Match(LAB, DATA.sandbox.labSeed);
  startLabScene(m, sc, Object.entries({ bodies: 'sc2', ...dev }).map(([key, value]) => ({ key: key as DevKey, value: value! })));
  return m;
}
const moving = (w: World) => w.members.filter((a) => Math.abs(a.x - a.px) + Math.abs(a.y - a.py) > 0.002).length;

describe('StarCraft II collision rules (GDC 2011)', () => {
  // two members of a fresh match to ask the rules about
  const m = run({ ...scene('v4'), orders: [] });
  const w = m.world;
  const [a] = w.squads[0].members, [b] = w.squads[1].members; // eevee (team 0) and rattata (team 1)
  const mate = w.squads[0].members[1];
  const mo = (o: Partial<Motion>): Motion => ({ walking: false, busy: false, hold: false, mx: 0, my: 0, ...o });
  const walk = (v: number) => mo({ walking: true, mx: v, my: 0 });

  test('idle friendly units get pushed out of the way', () => {
    expect(sharesFor(a, mate, walk(0.1), mo({}), w)).toEqual([0, 1]);
    expect(sharesFor(a, mate, mo({}), walk(0.1), w)).toEqual([1, 0]);
  });
  test('faster units get pushed out of the way more than slower units', () => {
    const [sa, sb] = sharesFor(a, mate, walk(0.2), walk(0.1), w);
    expect(sa).toBeGreaterThan(sb);
    w.setDev('sc2Faster', 'all');
    expect(sharesFor(a, mate, walk(0.2), walk(0.1), w)).toEqual([1, 0]);
    w.setDev('sc2Faster', 'speed');
  });
  test('opposing units push each other out of the way equally', () => {
    expect(sharesFor(a, b, walk(0.2), walk(0.05), w)).toEqual([0.5, 0.5]);
    expect(sharesFor(a, b, mo({}), walk(0.1), w)).toEqual([0.5, 0.5]);
  });
  test('an enemy that is fighting is never shoved aside by one only walking (owner, 2026-12-14)', () => {
    expect(sharesFor(a, b, mo({ fight: true }), walk(0.1), w)).toEqual([0, 1]);
    expect(sharesFor(a, b, walk(0.1), mo({ walking: true, fight: true, mx: 0.1 }), w)).toEqual([1, 0]);
  });
  test('units told to hold a position, and attacking units, are not pushed (by anyone)', () => {
    expect(sharesFor(a, b, mo({ hold: true }), walk(0.1), w)).toEqual([0, 1]);
    expect(sharesFor(a, b, mo({ busy: true }), walk(0.1), w)).toEqual([0, 1]);
    expect(sharesFor(a, mate, mo({ busy: true }), walk(0.1), w)).toEqual([0, 1]);
  });
  test('allied push priority 1 (Snorlax, Kangaskhan for now) shoves even attacking allies while walking', () => {
    const lab2 = run({ ...scene('push'), orders: [] }).world;
    const snorlax = lab2.squads[0].members[0], eevee = lab2.squads[5].members[0];
    expect(sharesFor(eevee, snorlax, mo({ busy: true }), walk(0.1), lab2)).toEqual([1, 0]);
    expect(sharesFor(snorlax, eevee, walk(0.1), mo({}), lab2)).toEqual([0, 1]);
  });
});

describe('StarCraft II movement', () => {
  test('bodies match the sprites (Eevee about 0.41 tiles), and squad-mates start touching, not overlapping', () => {
    expect(spriteRadius('eevee')).toBeCloseTo(0.406, 2);
    expect(spriteRadius('kangaskhan')).toBeGreaterThan(spriteRadius('eevee'));
    const w = run(scene('sizes')).world;
    for (const sq of w.squads)
      for (const p of sq.members) for (const q of sq.members)
        if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(2 * spriteRadius(sq.species) - 1e-6);
  });

  test('every unit ordered together gets its own destination point', () => {
    const m = run(scene('army'));
    m.step();
    const goals = m.world.members.map((p) => [p.gx, p.gy]);
    for (let i = 0; i < goals.length; i++)
      for (let j = i + 1; j < goals.length; j++) expect(Math.hypot(goals[i][0] - goals[j][0], goals[i][1] - goals[j][1])).toBeGreaterThan(0.01);
  });

  test('magic box: a small squad ordered outside its box keeps its spacing; a big group converges', () => {
    const m = run(scene('walk'));
    const sq = m.world.squads[0];
    const at = sq.members.map((p) => [p.x, p.y]); // where they stand when the order comes (at the start of the tick)
    m.step();
    // its members' destinations keep their offsets from each other (the walk is 14 tiles to the right)
    const off = sq.members.map((p, k) => [p.gx - at[k][0], p.gy - at[k][1]]);
    for (const o of off) { expect(o[0]).toBeCloseTo(off[0][0], 1); expect(o[1]).toBeCloseTo(off[0][1], 1); }
    // the army is far bigger than the box: destinations pack round the click instead
    const a = run(scene('army')); a.step();
    const gs = a.world.members.map((p) => p.gx), xs = a.world.members.map((p) => p.x);
    expect(Math.max(...gs) - Math.min(...gs)).toBeLessThan(Math.max(...xs) - Math.min(...xs));
  });

  test('single squads arrive and stop: walk, the 1-tile gap, round the corner and up the ramp, the forest', () => {
    for (const [id, x, y] of [['walk', 22, 10], ['gap', 47, 16], ['corner', 52, 47], ['forest', 56, 30]] as const) {
      const m = run(scene(id));
      for (let t = 0; t < 400; t++) m.step();
      const sq = m.world.squads[0];
      expect(Math.hypot(sq.x - x, sq.y - y), id).toBeLessThan(1.5);
      expect(moving(m.world), id).toBe(0);
    }
  });

  test('Army (40 squads) arrives and settles', () => {
    const m = run(scene('army'));
    for (let t = 0; t < 700; t++) m.step();
    let moved = 0;
    for (let t = 0; t < 60; t++) { m.step(); moved += moving(m.world); }
    expect(moved).toBe(0);
  });

  test('melee: 4 v 4 close to edge-to-edge range, attack, and stand firm without overlapping', () => {
    const m = run(scene('v4'));
    for (let t = 0; t < 200; t++) m.step();
    const w = m.world;
    const attacking = w.members.filter((p) => p.atk).length;
    expect(attacking).toBeGreaterThanOrEqual(4);
    let min = Infinity;
    for (const p of w.members) for (const q of w.members)
      if (p !== q) min = Math.min(min, Math.hypot(p.x - q.x, p.y - q.y) / (spriteRadius(p.squad.species) + spriteRadius(q.squad.species)));
    expect(min).toBeGreaterThan(0.85);
    // attackers are within reach of their targets, edge to edge
    for (const p of w.members.filter((q) => q.atk)) {
      const e = w.memberById.get(p.targetId) as Member;
      expect(Math.hypot(e.x - p.x, e.y - p.y) - spriteRadius(p.squad.species) - spriteRadius(e.squad.species)).toBeLessThan(w.dev.sc2Melee + 0.1);
    }
  });

  test('Hold Position is never pushed', () => {
    const sc = { ...scene('push'), orders: [{ team: 0, who: [0, 1, 2, 3, 4], t: 'hold' as const, x: 0, y: 0 }, ...scene('push').orders] };
    const m = run(sc);
    m.step();
    const line = m.world.squads.slice(0, 5).flatMap((s) => s.members);
    const start = line.map((p) => [p.x, p.y]);
    for (let t = 0; t < 300; t++) m.step();
    line.forEach((p, k) => expect(Math.hypot(p.x - start[k][0], p.y - start[k][1])).toBeLessThan(1e-9));
  });

  test('every LAB row gives the same result twice (lockstep)', () => {
    const opts: Partial<Record<DevKey, string | number>>[] = [
      {}, { sc2Rounds: 4, sc2Faster: 'all', sc2Clear: 2, sc2Look: 1.5 }, { sc2Space: 0.9, sc2WalkSpace: 1.15, sc2Flock: 'low', sc2Box: 6, sc2Blocked: 0 },
      { sc2Range: 'centre', sc2Melee: 1, sc2Idle: 'return' },
      { sc2GoRound: 20, sc2RoundPast: 'push', sc2GroupWalk: 'ball' }, { sc2GoRound: 12, sc2GroupWalk: 'closer' },
    ];
    for (const dev of opts) {
      const h = () => { const m = run(scene('v20'), dev); for (let t = 0; t < 200; t++) m.step(); return hashWorld(m.world); };
      expect(h(), JSON.stringify(dev)).toBe(h());
    }
  }, 60000); // six option sets, twice each
});

/** Overlap of two members' hit boxes (share of the two radii), 0 when apart. */
const overlap = (w: World, p: Member, q: Member) => {
  const r = radiusOf(p.squad.species, w.dev) + radiusOf(q.squad.species, w.dev);
  return Math.max(0, 1 - Math.hypot(p.x - q.x, p.y - q.y) / r);
};

// The owner's goal for the StarCraft II model (2026-12-13): hit boxes that don't collapse into each other, an army
// that moves with its own personal space, and melee clashes that form a battle line that late units go round.
describe('StarCraft II, the owner\'s goal', () => {
  test('destinations never overlap: every Pokémon ordered gets room for its own hit box', () => {
    const m = run(scene('army'));
    m.step();
    const w = m.world, ms = w.members;
    for (let i = 0; i < ms.length; i++)
      for (let j = i + 1; j < ms.length; j++) {
        const r = radiusOf(ms[i].squad.species, w.dev) + radiusOf(ms[j].squad.species, w.dev);
        expect(Math.hypot(ms[i].gx - ms[j].gx, ms[i].gy - ms[j].gy)).toBeGreaterThan(r - 1e-6);
      }
  });

  test('an army of 40 squads marches and stands without its hit boxes collapsing into each other', () => {
    const m = run(scene('army'));
    let ticks = 0, deep = 0, worst = 0;
    for (let t = 0; t < 500; t++) {
      m.step();
      const w = m.world, ms = w.members;
      for (const p of ms) {
        let o = 0;
        for (const q of ms) if (q !== p && Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3) o = Math.max(o, overlap(w, p, q));
        ticks++;
        if (o > 0.1) deep++;
        if (t > 400) worst = Math.max(worst, o); // once arrived
      }
    }
    expect(deep / ticks).toBeLessThan(0.01); // deeper than 10 % in under 1 % of Pokémon-ticks
    expect(worst).toBeLessThan(0.1); // and standing, never deeper than 10 %
  });

  test('20 v 20 melee forms a battle line: attackers stand their ground, nobody is shoved through', () => {
    const m = run(scene('v20'));
    let atk = 0, still = 0;
    for (let t = 0; t < 400; t++) {
      m.step();
      if (t < 150) continue; // contact
      for (const p of m.world.members) if (p.atk) { atk++; if (Math.hypot(p.x - p.px, p.y - p.py) < 0.002) still++; }
    }
    expect(atk / 250).toBeGreaterThan(20); // a front line of attackers on average
    expect(still / atk).toBeGreaterThan(0.95); // that don't move while they fight
  });

  test('late arrivals go round the line to an enemy and fight', () => {
    const m = run(scene('late'));
    const late = m.world.squads[6]; // the Zigzagoon that arrives behind the Eevee already fighting
    expect(late.species).toBe('zigzagoon');
    let fought = false;
    for (let t = 0; t < 400 && !fought; t++) { m.step(); fought = late.members.some((p) => p.atk); }
    expect(fought).toBe(true);
  });

  // round 3 (owner, 2026-12-14): a swarm that moves and fights together
  test('Move only takes units out of a fight, and never through the enemy', () => {
    const m = run(scene('retreat'));
    for (let t = 1; t <= 140; t++) m.step();
    const enemyY = () => m.world.members.filter((q) => q.squad.team === 1).map((q) => q.y);
    const ours = m.world.members.filter((p) => p.squad.team === 0), from = ours.map((p) => [p.x, p.y]), eMin = Math.min(...enemyY());
    for (let t = 0; t < 120; t++) m.step();
    const away = ours.filter((p, k) => Math.hypot(p.x - from[k][0], p.y - from[k][1]) >= 6).length;
    expect(away / ours.length).toBeGreaterThan(0.9);
    // none of those on our side of the enemy when told to go ended up past it
    const eMax = Math.max(...enemyY());
    expect(ours.filter((p, k) => from[k][1] < eMin && p.y > eMax).length).toBe(0);
  });

  // (one shot at from range fights back only if the shooter is within its 6-tile chase walk: a Porygon firing from 5
  // tiles is right at that edge, so whether it answers is left to the owner's open question on fighting back when hit
  // from out of reach)
  test('an idle squad attacked by melee fights back', () => {
    const m = run(scene('ambush'));
    const victim = m.world.squads.find((q) => q.team === 0 && q.species === 'eevee')!;
    let fought = false;
    for (let t = 0; t < 200 && !fought; t++) { m.step(); fought = victim.members.some((p) => p.atk); }
    expect(fought).toBe(true);
  });

  test('a settled army moved again starts together: nobody inside is left standing', () => {
    const m = run(scene('crowd'));
    for (let t = 1; t < 240; t++) m.step();
    const at = new Map(m.world.members.map((p) => [p.id, [p.x, p.y]]));
    for (let t = 0; t < 60; t++) m.step();
    // (a Pokémon recalled and sent out again meanwhile is a new member, not counted)
    const still = m.world.members.filter((p) => { const a = at.get(p.id); return !!a && Math.hypot(p.x - a[0], p.y - a[1]) < 0.2; });
    expect(still.map((p) => `${p.id} ${p.squad.species}`)).toEqual([]);
  });

  test('40 v 40: targets spread round the enemy instead of everyone going for one', () => {
    const m = run(scene('v40'));
    let most = 0;
    for (let t = 0; t < 450; t++) {
      m.step();
      if (t < 250 || t % 20) continue;
      const n = new Map<number, number>();
      for (const p of m.world.members) if (p.atk) n.set(p.targetId, (n.get(p.targetId) ?? 0) + 1);
      most = Math.max(most, ...n.values());
    }
    expect(most).toBeLessThanOrEqual(6); // about as many as fit round one Pokémon
  }, 30000);

  // round 4 (owner, 2026-12-14): units stood behind their allies in fights, walked the other way in big clashes, and
  // a group move was too loose
  test('a Pokémon going for a target never walks away from it on its own', () => {
    const m = run(scene('v40'), { sc2GoRound: 0 });
    const away = new Map<number, number>();
    let worst = 0;
    for (let t = 0; t < 400; t++) {
      m.step();
      const w = m.world as World & { motion: Map<number, Motion> };
      for (const p of w.members) {
        const e = w.memberById.get(p.targetId), mo = w.motion.get(p.id);
        const back = !!e && !!mo && !p.atk && Math.hypot(mo.mx, mo.my) > 0.25 * p.squad.speed / DATA.engine.tickRate
          && mo.mx * (e.x - p.x) + mo.my * (e.y - p.y) < 0;
        const n = back ? (away.get(p.id) ?? 0) + 1 : 0;
        away.set(p.id, n);
        worst = Math.max(worst, n);
      }
    }
    expect(worst).toBeLessThan(10); // never half a second of walking away
  }, 30000);

  test('going round: more of a big melee fight reaches the enemy than when they wait', () => {
    const fighting = (dev: Partial<Record<DevKey, string | number>>) => {
      const m = run(scene('v40'), dev);
      let atk = 0;
      for (let t = 0; t < 400; t++) { m.step(); if (t >= 300) atk += m.world.members.filter((p) => p.atk).length; }
      return atk / 100;
    };
    expect(fighting({ sc2GoRound: 20 })).toBeGreaterThan(fighting({ sc2GoRound: 0 }) * 1.15);
  }, 60000);

  test('big squads: a scene spreads out to fit them, and the army moves and stands without collapsing', () => {
    const m = run(scene('army'), { squadSet: 'all20' });
    const deep = () => {
      const ms = m.world.members;
      let n = 0;
      for (const p of ms) { let o = 0; for (const q of ms) if (q !== p && Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2) o = Math.max(o, overlap(m.world, p, q)); if (o > 0.1) n++; }
      return n / ms.length;
    };
    expect(deep()).toBeLessThan(0.01); // none placed inside another
    for (let t = 0; t < 400; t++) m.step();
    expect(m.world.members.length).toBe(800); // nobody recalled for being pushed far away
    expect(deep()).toBeLessThan(0.02);
  }, 60000);

  test.each(['own', 'closer', 'ball'])('group walk "%s": the army arrives and stands without deep overlaps', (walk) => {
    const m = run(scene('army'), { sc2GroupWalk: walk });
    let deep = 0, ticks = 0;
    for (let t = 0; t < 400; t++) {
      m.step();
      for (const p of m.world.members) { let o = 0; for (const q of m.world.members) if (q !== p && Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2) o = Math.max(o, overlap(m.world, p, q)); ticks++; if (o > 0.1) deep++; }
    }
    expect(deep / ticks).toBeLessThan(0.01);
    expect(moving(m.world)).toBe(0); // all arrived and standing after 20 s
  }, 30000);
});
