// Army movement (owner, 2026-12-11): real RTS methods so a big army spreads over a wide area instead of a ball.
// Group moves (StarCraft II magic box and rings, Company of Heroes rows), squad collisions and transitive bumping,
// arrival, member collisions, melee 1v1 duels (Dawn of War IV) and surround spots.
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { TICK_RATE, type Member, type Squad, type World } from '../src/sim/world';

const E = DATA.engine;
/** A flat open field (all walkable, level 0). */
function field(n = 64): SceneDef {
  const m = new GameMap(n);
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: n / 2, y: n / 2 } };
}
const run = (m: Match, seconds: number, each?: () => void) => { for (let k = 0; k < seconds * TICK_RATE; k++) { m.step(); each?.(); } };
let seq = 0;
const cmd = (m: Match, player: number, c: Parameters<Match['schedule']>[0]['c']) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);
const gapOf = (w: World, a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y) - (a.body + b.body + w.dev.squadGap);
const still = (s: Squad[]) => s.every((q) => !q.path.length);

describe('group moves (owner, 2026-12-11)', () => {
  test('StarCraft II: a tight group gathers round the click a squad gap apart, over an area that grows with the group', () => {
    const m = new Match(field(), 1);
    const sq = Array.from({ length: 20 }, (_, k) => spawn(m.world, 'zigzagoon', 0, 12 + (k % 5) * 0.8, 12 + Math.floor(k / 5) * 0.8));
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 40, y: 40 });
    run(m, 20);
    expect(still(sq)).toBe(true);
    let worst = Infinity;
    for (let a = 0; a < sq.length; a++) for (let b = a + 1; b < sq.length; b++) worst = Math.min(worst, gapOf(m.world, sq[a], sq[b]));
    expect(worst).toBeGreaterThan(-0.35);
    // spread: further than a ball (every squad within 1 tile), and about the rings' size
    const far = Math.max(...sq.map((q) => Math.hypot(q.x - 40, q.y - 40)));
    const step = 2 * sq[0].body + m.world.dev.squadGap;
    expect(far).toBeGreaterThan(step * 1.5);
    expect(far).toBeLessThan(step * 3.6);
  });

  test('StarCraft II magic box: a spread-out group sent outside its own area keeps its shape', () => {
    const m = new Match(field(), 2);
    const sq = [0, 1, 2, 3, 4].map((k) => spawn(m.world, 'zigzagoon', 0, 10 + k * 4, 12));
    run(m, 0.5);
    const before = sq.map((q) => [q.x - sq[0].x, q.y - sq[0].y]);
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 20, y: 40 });
    run(m, 15);
    expect(still(sq)).toBe(true);
    sq.forEach((q, k) => {
      expect(Math.abs(q.x - sq[0].x - before[k][0])).toBeLessThan(0.8);
      expect(Math.abs(q.y - sq[0].y - before[k][1])).toBeLessThan(0.8);
    });
  });

  test('Company of Heroes: rows across the way the group moved, wider than deep', () => {
    const m = new Match(field(), 3);
    cmd(m, 0, { t: 'sbSetDev', key: 'groupMove', value: 'coh' });
    m.step();
    const sq = Array.from({ length: 8 }, (_, k) => spawn(m.world, 'zigzagoon', 0, 8 + (k % 2) * 3, 20 + Math.floor(k / 2) * 3));
    run(m, 1);
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 44, y: 26 });
    run(m, 20);
    expect(still(sq)).toBe(true);
    // the group moved east: across = y, along = x
    const xs = sq.map((q) => q.x), ys = sq.map((q) => q.y);
    const deep = Math.max(...xs) - Math.min(...xs), wide = Math.max(...ys) - Math.min(...ys);
    expect(wide).toBeGreaterThan(deep * 1.5);
  });
});

describe('squad collisions and bumping (owner, 2026-12-11)', () => {
  test('a walking squad bumps idle team-mates out of its way, and they bump the next (transitive)', () => {
    const m = new Match(field(), 4);
    const idle = [0, 1, 2].map((k) => spawn(m.world, 'zigzagoon', 0, 20 + k * 3, 20));
    run(m, 1);
    const at = idle.map((q) => [q.x, q.y]);
    const mover = spawn(m.world, 'eevee', 0, 12, 20);
    run(m, 0.5);
    cmd(m, 0, { t: 'move', squads: [mover.id], x: 34, y: 20 });
    run(m, 12);
    expect(Math.hypot(mover.x - 34, mover.y - 20)).toBeLessThan(1.5);
    // all three moved aside (the last one only by being bumped by the one before it, or by the mover)
    idle.forEach((q, k) => expect(Math.hypot(q.x - at[k][0], q.y - at[k][1])).toBeGreaterThan(0.5));
  });

  test('Hold Position squads and enemy squads are never pushed: the walker goes round', () => {
    const m = new Match(field(), 5);
    const hold = spawn(m.world, 'zigzagoon', 0, 22, 20), foe = spawn(m.world, 'bidoof', 1, 30, 20);
    cmd(m, 0, { t: 'hold', squads: [hold.id] });
    run(m, 0.5);
    const h = [hold.x, hold.y], f = [foe.x, foe.y];
    let foeMoved = 0;
    const mover = spawn(m.world, 'eevee', 0, 12, 20);
    cmd(m, 0, { t: 'moveOnly', squads: [mover.id], x: 38, y: 20 });
    // where it is when the move ends (idle afterwards, it would go for the enemy it can see)
    let end: number[] | null = null;
    run(m, 15, () => { if (!end && m.tick > 2 && !mover.order) end = [mover.x, mover.y]; if (!end) foeMoved = Math.max(foeMoved, Math.hypot(foe.x - f[0], foe.y - f[1])); });
    expect([hold.x, hold.y]).toEqual(h);
    expect(end).not.toBeNull();
    expect(foeMoved).toBeLessThan(0.05);
    expect(Math.hypot(end![0] - 38, end![1] - 20)).toBeLessThan(1);
  });

  test('a crowded group stops shoving once it has arrived', () => {
    const m = new Match(field(), 6);
    const sq = Array.from({ length: 12 }, (_, k) => spawn(m.world, 'zigzagoon', 0, 10 + (k % 4) * 3, 10 + Math.floor(k / 4) * 3));
    run(m, 1);
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 40, y: 40 });
    run(m, 20);
    expect(still(sq)).toBe(true);
    const at = sq.map((q) => [q.x, q.y]);
    run(m, 2);
    sq.forEach((q, k) => expect(Math.hypot(q.x - at[k][0], q.y - at[k][1])).toBeLessThan(0.05));
  });
});

describe('members (owner, 2026-12-11)', () => {
  test('squads stand spread at the member spacing; members never stand inside each other, even in a big fight', () => {
    const m = new Match(field(), 7);
    const w = m.world;
    const mine = Array.from({ length: 10 }, (_, k) => spawn(w, ['eevee', 'zigzagoon', 'rattata'][k % 3], 0, 20 + (k % 5) * 3, 24 + Math.floor(k / 5) * 3));
    const theirs = Array.from({ length: 10 }, (_, k) => spawn(w, ['eevee', 'zigzagoon', 'kangaskhan'][k % 3], 1, 20 + (k % 5) * 3, 36 + Math.floor(k / 5) * 3));
    for (const s of [...mine, ...theirs]) s.hp = s.maxHp = 1e6;
    run(m, 1);
    // spread: neighbours in a squad are about the member spacing apart
    const s0 = mine[0], spacing = w.dev.memberSpacing;
    const nearest = s0.members.map((a) => Math.min(...s0.members.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    for (const d of nearest) expect(d).toBeGreaterThan(spacing * 0.7);
    cmd(m, 0, { t: 'attackMove', squads: mine.map((q) => q.id), x: 26, y: 40 });
    cmd(m, 1, { t: 'attackMove', squads: theirs.map((q) => q.id), x: 26, y: 24 });
    const hard = spacing * E.memberCollideShare;
    let worst = Infinity;
    run(m, 10, () => {
      const all = w.members;
      for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
        const d = Math.hypot(all[a].x - all[b].x, all[a].y - all[b].y);
        if (d < worst) worst = d;
      }
    });
    console.log(`closest two members in a 20-squad fight: ${worst.toFixed(2)} tiles (hard limit ${hard.toFixed(2)})`);
    expect(worst).toBeGreaterThan(hard * 0.5);
  });
});

describe('melee duels and surround (owner, 2026-12-11; Dawn of War IV)', () => {
  const mutual = (w: World, sq: Squad) => sq.members.filter((a) => { const t = w.memberById.get(a.targetId); return t && t.targetId === a.id; });

  test('4 v 4 melee: four 1v1 duels side by side, partners kept while both live', () => {
    const m = new Match(field(), 8);
    const w = m.world;
    const a = spawn(w, 'eevee', 0, 20, 20), b = spawn(w, 'rattata', 1, 20, 25);
    a.hp = a.maxHp = b.hp = b.maxHp = 1e6;
    run(m, 3);
    const pairs = mutual(w, a);
    expect(pairs.length).toBe(4);
    // the duels stand apart from each other (not one round ball)
    const mids = pairs.map((p) => { const t = w.memberById.get(p.targetId)!; return [(p.x + t.x) / 2, (p.y + t.y) / 2]; });
    let close = Infinity;
    for (let i = 0; i < mids.length; i++) for (let j = i + 1; j < mids.length; j++) close = Math.min(close, Math.hypot(mids[i][0] - mids[j][0], mids[i][1] - mids[j][1]));
    expect(close).toBeGreaterThan(w.dev.memberSpacing * 0.6);
    const partners = new Map(pairs.map((p) => [p.id, p.targetId]));
    run(m, 3);
    for (const p of a.members) expect(p.targetId).toBe(partners.get(p.id));
  });

  test('4 v 2: every enemy is fought, and the extras stand on other sides of their targets', () => {
    const m = new Match(field(), 9);
    const w = m.world;
    const a = spawn(w, 'eevee', 0, 20, 20), b = spawn(w, 'kangaskhan', 1, 20, 25);
    a.hp = a.maxHp = b.hp = b.maxHp = 1e6;
    run(m, 4);
    for (const e of b.members) expect(a.members.some((q) => q.targetId === e.id)).toBe(true);
    for (const e of b.members) {
      const on = a.members.filter((q) => q.targetId === e.id);
      for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
        const ai = Math.atan2(on[i].y - e.y, on[i].x - e.x), aj = Math.atan2(on[j].y - e.y, on[j].x - e.x);
        let da = Math.abs(ai - aj);
        if (da > Math.PI) da = 2 * Math.PI - da;
        expect(da).toBeGreaterThan(0.6); // more than ~35° apart round the target
      }
    }
  });

  test('three squads on one target squad surround it instead of piling onto one spot', () => {
    const m = new Match(field(), 10);
    const w = m.world;
    const t = spawn(w, 'snorlax', 1, 30, 30);
    t.hp = t.maxHp = 1e6;
    const atk = [spawn(w, 'eevee', 0, 24, 30), spawn(w, 'zigzagoon', 0, 30, 24), spawn(w, 'rattata', 0, 36, 30)];
    for (const s of atk) cmd(m, 0, { t: 'attack', squads: [s.id], target: t.id });
    run(m, 5);
    const on = (e: Member) => atk.flatMap((s) => s.members).filter((q) => q.targetId === e.id);
    for (const e of t.members) {
      const list = on(e);
      const sectors = new Set(list.map((q) => Math.floor(((Math.atan2(q.y - e.y, q.x - e.x) + Math.PI) / (2 * Math.PI)) * 8) % 8));
      expect(sectors.size).toBeGreaterThanOrEqual(Math.min(list.length, 4));
    }
  });
});

describe('squad positioning (owner, 2026-12-12: bad spots, shoving, too spread out)', () => {
  /** 40 squads of mixed kinds in an 8 × 5 block sent 14 tiles away; returns them and the click. */
  const bigMove = (groupMove: 'sc2' | 'coh') => {
    const m = new Match(field(96), 1);
    cmd(m, 0, { t: 'sbSetDev', key: 'groupMove', value: groupMove });
    m.step();
    const kinds = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'porygon'];
    const sq = Array.from({ length: 40 }, (_, k) => spawn(m.world, kinds[k % 5], 0, 18 + (k % 8) * 1.2, 20 + Math.floor(k / 8) * 1.2));
    run(m, 1);
    const start = [...sq].sort((a, b) => a.x + a.y - (b.x + b.y) || a.id - b.id).map((q) => q.id);
    cmd(m, 0, { t: 'move', squads: sq.map((q) => q.id), x: 44, y: 46 });
    let t = 0;
    while (!still(sq) || t === 0) { m.step(); t++; if (t > 40 * TICK_RATE) break; }
    return { m, sq, start, t };
  };

  for (const g of ['sc2', 'coh'] as const) {
    test(`${g}: once all have arrived, nothing shoves or rocks back and forth`, () => {
      const { m, sq } = bigMove(g);
      expect(still(sq)).toBe(true);
      let moved = 0, flips = 0;
      const last = new Map<number, [number, number]>();
      run(m, 3, () => {
        for (const q of m.world.members) {
          const p = last.get(q.id);
          const d: [number, number] = [q.x - q.px, q.y - q.py];
          moved += Math.hypot(...d);
          if (p && Math.hypot(...p) > 0.004 && Math.hypot(...d) > 0.004 && p[0] * d[0] + p[1] * d[1] < 0) flips++;
          last.set(q.id, d);
        }
      });
      expect(flips).toBe(0);
      expect(moved).toBeLessThan(8); // about 160 members over 3 s: a settle or two, not shoving
    });

    test(`${g}: squads keep their order (no crossing) and stand spread, not far apart`, () => {
      const { sq, start } = bigMove(g);
      const end = [...sq].sort((a, b) => a.x + a.y - (b.x + b.y) || a.id - b.id).map((q) => q.id);
      let inv = 0;
      for (let a = 0; a < start.length; a++) for (let b = a + 1; b < start.length; b++) if (end.indexOf(start[a]) > end.indexOf(start[b])) inv++;
      expect(inv / 780).toBeLessThan(0.1);
      const step = 2 * Math.max(...sq.map((q) => q.body)) + 0.5;
      const far = Math.max(...sq.map((q) => Math.hypot(q.x - 44, q.y - 46)));
      // StarCraft II rings: 4 rings hold 40 squads; Company of Heroes: 9 × 5 rows behind the click
      expect(far).toBeLessThan((g === 'sc2' ? 4 : Math.hypot(4.5, 5)) * step * 1.3);
    });
  }
});

describe('how a squad stays together (owner, 2026-12-12; Dev Mode)', () => {
  const setup = (cohesion: string) => {
    const m = new Match(field(), 2);
    cmd(m, 0, { t: 'sbSetDev', key: 'cohesion', value: cohesion });
    m.step();
    const sq = spawn(m.world, 'zigzagoon', 0, 20, 30);
    run(m, 1);
    return { m, sq };
  };

  test('Formation: the places turn to face the way the squad walks', () => {
    const { m, sq } = setup('formation');
    cmd(m, 0, { t: 'move', squads: [sq.id], x: 44, y: 30 });
    run(m, 4);
    expect(sq.fx).toBeGreaterThan(0.99);
    for (const q of sq.members) {
      const s = sq.slots[q.slot];
      // facing +x: local (ox, oy) → world (ox·fy + oy·fx, −ox·fx + oy·fy) = (oy, −ox)
      expect(Math.hypot(q.x - (sq.x + s.oy), q.y - (sq.y - s.ox))).toBeLessThan(0.35);
    }
  });

  test('Area: a member nudged inside the area stays there; one outside steps back in', () => {
    const { m, sq } = setup('area');
    const [a, b] = sq.members;
    a.x += 0.15; a.y += 0.1;
    const ax = a.x, ay = a.y;
    b.x = sq.x + 3; b.y = sq.y;
    run(m, 2);
    expect(Math.hypot(a.x - ax, a.y - ay)).toBeLessThan(0.12);
    expect(Math.hypot(b.x - sq.x, b.y - sq.y)).toBeLessThanOrEqual(sq.body + 0.05);
  });

  test('Area: while walking, members keep their own offsets from the centre', () => {
    const { m, sq } = setup('area');
    const off = sq.members.map((q) => [q.x - sq.x, q.y - sq.y]);
    cmd(m, 0, { t: 'move', squads: [sq.id], x: 44, y: 30 });
    run(m, 4);
    expect(sq.path.length).toBeGreaterThan(0);
    sq.members.forEach((q, k) => expect(Math.hypot(q.x - sq.x - off[k][0], q.y - sq.y - off[k][1])).toBeLessThan(0.4));
  });

  test('Herd: walking, members trail behind the centre; stopped, they stay within the comfort circle', () => {
    const { m, sq } = setup('herd');
    cmd(m, 0, { t: 'move', squads: [sq.id], x: 44, y: 30 });
    run(m, 4);
    const behind = sq.members.reduce((a, q) => a + (sq.x - q.x), 0) / sq.members.length;
    expect(behind).toBeGreaterThan(0.1);
    run(m, 8);
    for (const q of sq.members) expect(Math.hypot(q.x - sq.x, q.y - sq.y)).toBeLessThan(sq.body * DATA.engine.herdComfortShare + 0.1);
  });
});

describe('melee duel versions (owner, 2026-12-12; Dev Mode)', () => {
  const mutual = (w: World, sq: Squad) => sq.members.filter((a) => { const t = w.memberById.get(a.targetId); return t && t.targetId === a.id; });
  const clash = (style: string, seed: number, vs = 'rattata') => {
    const m = new Match(field(), seed);
    cmd(m, 0, { t: 'sbSetDev', key: 'duelStyle', value: style });
    m.step();
    const w = m.world;
    const a = spawn(w, 'eevee', 0, 20, 20), b = spawn(w, vs, 1, 20, 25);
    a.hp = a.maxHp = b.hp = b.maxHp = 1e6;
    let closest = Infinity;
    run(m, 3, () => {
      for (let i = 0; i < w.members.length; i++) for (let j = i + 1; j < w.members.length; j++)
        closest = Math.min(closest, Math.hypot(w.members[i].x - w.members[j].x, w.members[i].y - w.members[j].y));
    });
    return { m, w, a, b, closest };
  };

  for (const style of ['front', 'line', 'free', 'circle', 'light']) {
    test(`${style}: 4 v 4, every enemy is fought and members never stand inside each other`, () => {
      const { w, a, b, closest } = clash(style, 21);
      for (const e of b.members) expect(a.members.some((q) => q.targetId === e.id)).toBe(true);
      expect(closest).toBeGreaterThan(w.dev.memberSpacing * DATA.engine.memberCollideShare * 0.5);
      if (style !== 'light') expect(mutual(w, a).length).toBe(4);
    });
    test(`${style}: 4 v 2, both enemies are fought`, () => {
      const { a, b } = clash(style, 22, 'kangaskhan');
      for (const e of b.members) expect(a.members.some((q) => q.targetId === e.id)).toBe(true);
    });
  }

  test('battle line: each squad stands in a row across the line between them', () => {
    const { a, b } = clash('line', 23);
    for (const sq of [a, b]) {
      const ux = b.x - a.x, uy = b.y - a.y, l = Math.hypot(ux, uy);
      const along = sq.members.map((q) => (q.x * ux + q.y * uy) / l);
      expect(Math.max(...along) - Math.min(...along)).toBeLessThan(0.35); // a row, not a clump
    }
  });

  test('circling: partners move round each other between swings', () => {
    const { m, w, a } = clash('circle', 24);
    const p = mutual(w, a)[0], t = w.memberById.get(p.targetId)!;
    const ang0 = Math.atan2(p.y - t.y, p.x - t.x);
    run(m, 2);
    const ang1 = Math.atan2(p.y - t.y, p.x - t.x);
    let da = Math.abs(ang1 - ang0);
    if (da > Math.PI) da = 2 * Math.PI - da;
    expect(da).toBeGreaterThan(0.3);
  });

  test('light: no locked pairs; melee spreads over the enemies', () => {
    const { w, b } = clash('light', 25);
    for (const e of b.members) expect((w as unknown as { attackers: Map<number, number[]> }).attackers.get(e.id)?.length ?? 0).toBeLessThanOrEqual(2);
  });
});
