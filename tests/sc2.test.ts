// The StarCraft II model (owner, 2026-12-13; LAB → Bodies → StarCraft II), rebuilt from Blizzard's GDC 2011 talk
// (via the Game Development Stack Exchange summary), SC2's unit data, Liquipedia and jdxdev's notes. Each collision
// rule from the talk, own destinations, the magic box, melee in range, settling, and lockstep.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { startLabScene } from '../src/dev/labRun';
import { LAB_SCENES, type LabScene } from '../src/dev/labScenes';
import { sharesFor, spriteRadius, type Motion } from '../src/sim/collide';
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
    m.step();
    const sq = m.world.squads[0];
    // its members' destinations keep their offsets from each other (the walk is 14 tiles to the right)
    const off = sq.members.map((p) => [p.gx - p.x, p.gy - p.y]);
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
      {}, { sc2Rounds: 4, sc2Faster: 'all', sc2Clear: 2, sc2Look: 1.5 }, { sc2Sep: 'high', sc2Flock: 'low', sc2Box: 6, sc2Blocked: 0 },
      { sc2Range: 'centre', sc2Melee: 1, sc2Idle: 'return' },
    ];
    for (const dev of opts) {
      const h = () => { const m = run(scene('v20'), dev); for (let t = 0; t < 200; t++) m.step(); return hashWorld(m.world); };
      expect(h(), JSON.stringify(dev)).toBe(h());
    }
  });
});
