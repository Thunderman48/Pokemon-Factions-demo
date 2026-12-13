// Unit collision and spacing trials (movement step 2, owner 2026-12-13): each LAB option does what it says, on the
// movement lab's own scenes (src/dev/labScenes.ts) started the same way as the LAB buttons (src/dev/labRun.ts).
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { startLabScene } from '../src/dev/labRun';
import { LAB_SCENES, type LabScene } from '../src/dev/labScenes';
import { radiusOf } from '../src/sim/collide';
import { hashWorld } from '../src/sim/hash';
import { Match } from '../src/sim/match';
import { buildLab } from '../src/sim/scene';
import type { DevKey, Member, World } from '../src/sim/world';

const LAB = buildLab();
const scene = (id: string) => LAB_SCENES.find((s) => s.id === id)!;

function run(sc: LabScene, dev: Partial<Record<DevKey, string>>) {
  const m = new Match(LAB, DATA.sandbox.labSeed);
  startLabScene(m, sc, Object.entries(dev).map(([key, value]) => ({ key: key as DevKey, value: value! })));
  return m;
}

/** Smallest distance between two bodies over their radii sum, now. */
function minRatio(w: World) {
  let min = Infinity;
  const ms = w.members;
  for (let i = 0; i < ms.length; i++)
    for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i], b = ms[j];
      const r = radiusOf(a.squad.species, w.dev) + radiusOf(b.squad.species, w.dev);
      min = Math.min(min, Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2) / r);
    }
  return min;
}

const moving = (w: World) => w.members.filter((a) => Math.abs(a.x - a.px) + Math.abs(a.y - a.py) > 0.002).length;
const spot = (a: Member): [number, number] => { const s = a.squad.slots[a.slot]; return [a.squad.x + s.ox + a.ox, a.squad.y + s.oy + a.oy]; };

describe('collision trials', () => {
  test.each(['soft', 'core', 'solid', 'sc2'])('Army (40 squads) settles: nobody moves for 3 s at the end (%s)', (bodies) => {
    const m = run(scene('army'), { bodies });
    for (let t = 0; t < 420; t++) m.step();
    let moved = 0;
    for (let t = 0; t < 60; t++) { m.step(); moved += moving(m.world); }
    expect(moved).toBe(0);
  });

  test('Solid bodies never overlap in a clash; Core + space keeps its core', () => {
    // (StarCraft II is rebuilt from scratch in its own tests/sc2.test.ts)
    for (const [bodies, floor] of [['solid', 0.85], ['core', 0.4]] as const) {
      const m = run(scene('v20'), { bodies });
      let min = Infinity;
      for (let t = 0; t < 300; t++) { m.step(); if (t % 5 === 0) min = Math.min(min, minRatio(m.world)); }
      expect(min, bodies).toBeGreaterThan(floor);
    }
  });

  /** The Push scene: an Eevee walks through a line of five idle Snorlax squads (squads 0–4). */
  const snorlaxAfterPush = (dev: Partial<Record<DevKey, string>>) => {
    const m = run(scene('push'), dev);
    const w = m.world, line = w.squads.slice(0, 5).flatMap((s) => s.members);
    const start = new Map(line.map((a) => [a.id, [a.x, a.y]]));
    let most = 0;
    for (let t = 0; t < 300; t++) {
      m.step();
      for (const a of line) { const [x, y] = start.get(a.id)!; most = Math.max(most, Math.hypot(a.x - x, a.y - y)); }
    }
    return { line, most, off: Math.max(...line.map((a) => Math.hypot(a.ox, a.oy))), fromSpot: Math.max(...line.map((a) => { const [x, y] = spot(a); return Math.hypot(a.x - x, a.y - y); })) };
  };

  test('Give way: step aside and return / step aside and stay / go round', () => {
    const ret = snorlaxAfterPush({ bodies: 'core', giveWay: 'return' });
    expect(ret.most).toBeGreaterThan(0.05); // they stepped aside
    expect(ret.off).toBe(0);
    expect(ret.fromSpot).toBeLessThan(DATA.engine.bodies.restartTiles); // and are back on their spots
    const stay = snorlaxAfterPush({ bodies: 'core', giveWay: 'stay' });
    expect(stay.off).toBeGreaterThan(0.05); // their spots moved to where they were pushed
    const round = snorlaxAfterPush({ bodies: 'core', giveWay: 'round' });
    expect(round.most).toBeLessThan(0.02); // nobody pushed them
  });

  test('StarCraft II: idle allies give way, and stay or walk back by the switch', () => {
    const stay = snorlaxAfterPush({ bodies: 'sc2', sc2Idle: 'stay' });
    expect(stay.most).toBeGreaterThan(0.05);
    expect(stay.off).toBeGreaterThan(0.05);
    const back = snorlaxAfterPush({ bodies: 'sc2', sc2Idle: 'return' });
    expect(back.most).toBeGreaterThan(0.05);
    expect(back.off).toBe(0);
    expect(back.fromSpot).toBeLessThan(DATA.engine.bodies.restartTiles);
  });

  test('StarCraft II: Hold Position is never pushed', () => {
    const sc = { ...scene('push'), orders: [{ team: 0, who: [0, 1, 2, 3, 4], t: 'hold' as const, x: 0, y: 0 }, ...scene('push').orders] };
    const m = run(sc, { bodies: 'sc2' });
    const line = m.world.squads.slice(0, 5).flatMap((s) => s.members);
    const start = line.map((a) => [a.x, a.y]);
    for (let t = 0; t < 300; t++) m.step();
    for (let k = 0; k < line.length; k++) expect(Math.hypot(line[k].x - start[k][0], line[k].y - start[k][1])).toBeLessThan(1e-9);
  });

  /** An ally told to Move only walks right through a fight: Eevees attacking a held Bidoof squad (Bidoof can't
   *  attack, so nobody's target changes). How far the Eevees end up from where they are when it walks away instead. */
  const fightShift = (dev: Partial<Record<DevKey, string>>, walker: string) => {
    const base: LabScene = {
      ...scene('v4'),
      squads: [{ sp: 'eevee', team: 0, x: 16, y: 50 }, { sp: 'bidoof', team: 1, x: 16, y: 53 }, { sp: walker, team: 0, x: 8, y: 51.5 }],
      orders: [{ team: 1, t: 'hold', x: 0, y: 0 }],
    };
    // the walker is placed in both runs (placing uses random numbers); without it passing, it walks away instead
    const plain = run({ ...base, orders: [...base.orders, { team: 0, who: [2], t: 'moveOnly', x: 8, y: 60 }] }, dev);
    const pass = run({ ...base, orders: [...base.orders, { team: 0, who: [2], t: 'moveOnly', x: 24, y: 51.5 }] }, dev);
    let most = 0;
    for (let t = 0; t < 240; t++) {
      plain.step(); pass.step();
      const a = plain.world.squads[0].members, b = pass.world.squads[0].members;
      for (let k = 0; k < Math.min(a.length, b.length); k++) most = Math.max(most, Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y));
    }
    return most;
  };

  // (Solid: no crowd pressure, which would change how much the Eevees' own squad-mates move them)
  test('Fighting Pokémon are not pushed by allies (Solid); in StarCraft II only a bulky walker shoves them', () => {
    expect(fightShift({ bodies: 'solid', enemies: 'block' }, 'zigzagoon')).toBeLessThan(0.02);
    expect(fightShift({ bodies: 'sc2', bodySize: 'shadow' }, 'zigzagoon')).toBeLessThan(0.02);
    expect(fightShift({ bodies: 'sc2', bodySize: 'shadow' }, 'snorlax')).toBeGreaterThan(0.05);
  });

  /** An Eevee told to Move only walks straight into a held Rattata squad (one squad, so the Rattata touch nobody else).
   *  How far the Rattata end up from where they are when the Eevee walks away instead (same start, so any difference
   *  is the Eevee pushing them). */
  const enemyShift = (dev: Partial<Record<DevKey, string>>) => {
    const sc: LabScene = { ...scene('charge'), squads: [{ sp: 'eevee', team: 0, x: 16, y: 58 }, { sp: 'rattata', team: 1, x: 24, y: 58 }] };
    const away = run({ ...sc, orders: [sc.orders[0], { team: 0, t: 'moveOnly', x: 8, y: 58 }] }, dev);
    const into = run(sc, dev);
    let most = 0;
    for (let t = 0; t < 300; t++) {
      away.step(); into.step();
      const a = away.world.squads.slice(1).flatMap((s) => s.members), b = into.world.squads.slice(1).flatMap((s) => s.members);
      for (let k = 0; k < Math.min(a.length, b.length); k++) most = Math.max(most, Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y));
    }
    return most;
  };

  test('Enemies: Block and StarCraft II never shove an enemy; Equal does', () => {
    expect(enemyShift({ bodies: 'solid', enemies: 'block' })).toBeLessThan(0.02);
    expect(enemyShift({ bodies: 'sc2' })).toBeLessThan(0.02);
    expect(enemyShift({ bodies: 'solid', enemies: 'equal' })).toBeGreaterThan(0.02);
  });

  test('every option gives the same result twice (lockstep)', () => {
    const opts: Partial<Record<DevKey, string>>[] = [
      { bodies: 'soft' }, { bodies: 'core', giveWay: 'stay' }, { bodies: 'solid', enemies: 'bigger', bodySize: 'measured' },
      { bodies: 'sc2', bodySize: 'shadow', sc2Idle: 'return' }, { bodies: 'core', giveWay: 'round', enemies: 'block', bodySize: 'shadow' },
    ];
    for (const dev of opts) {
      const h = () => { const m = run(scene('v20'), dev); for (let t = 0; t < 200; t++) m.step(); return hashWorld(m.world); };
      expect(h(), JSON.stringify(dev)).toBe(h());
    }
  });
});
