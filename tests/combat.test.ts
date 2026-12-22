// Combat rules: wiki/Combat.md (placeholder numbers in src/data/combat.json) and the owner's answers (2026-12-07).
import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { GameMap } from '../src/sim/map';
import { Match } from '../src/sim/match';
import type { SceneDef } from '../src/sim/scene';
import { ATTACK_INTERVAL, attackDamage, damageTaken, DT, TICK_RATE, type World } from '../src/sim/world';
const C = DATA.combat;

/** A flat open 40 × 40 field (all walkable, level 0). */
function field(level?: (i: number, j: number) => number): SceneDef {
  const m = new GameMap(40);
  if (level) for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) m.level[m.idx(i, j)] = level(i, j);
  m.freezeCuts();
  return { name: 'map', map: m, squads: [], start: { x: 20, y: 20 } };
}
const run = (m: Match, seconds: number) => { for (let k = 0; k < seconds * TICK_RATE; k++) m.step(); };
let seq = 0;
const cmd = (m: Match, player: number, c: Parameters<Match['schedule']>[0]['c']) => m.schedule({ tick: m.tick, player, seq: seq++, c });
const spawn = (w: World, species: string, team: number, x: number, y: number) => w.addSquad(species, team, x, y);

describe('damage numbers (wiki/Combat.md placeholders)', () => {
  test('Attack 50 → a normal attack does 10; Defense 25 → it lands for 8', () => {
    expect(attackDamage(DATA.combat.attack)).toBe(10);
    expect(damageTaken(10, DATA.combat.defense)).toBe(8);
  });
});

describe('fights', () => {
  // With members fainting one by one (Combat.md) the damage falls as the fight goes on:
  // 100/32 + 100/24 + 100/16 + 100/8 ≈ 26 s with the placeholder numbers. (The "about 12 seconds" line in
  // Combat.md is not the owner's, 2026-12-08; this checks the rules as they are.)
  test('two identical full squads of 4: about 26 s with members fainting', () => {
    const m = new Match(field(), 1);
    const a = spawn(m.world, 'zigzagoon', 0, 18, 20), b = spawn(m.world, 'zigzagoon', 1, 21, 20);
    let t = 0;
    while (m.world.squadById.has(a.id) && m.world.squadById.has(b.id) && t < 60 * TICK_RATE) { m.step(); t++; }
    const seconds = t / TICK_RATE;
    console.log(`4 v 4 fight: ${seconds.toFixed(1)} s`);
    // crits and the attack wait's jitter make it vary between seeds (2026-12-12)
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThan(30);
  });

  test('members faint one by one as HP passes each member line; the one hit goes first', () => {
    const m = new Match(field(), 2);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    expect(s.members.length).toBe(4);
    const hit = s.members[2];
    m.world.damage(s, 150, hit.id, hit.x, hit.y);
    expect(s.hp).toBe(250);
    expect(s.members.length).toBe(3);
    expect(s.members.includes(hit)).toBe(false);
    m.world.damage(s, 250, 0, 10, 10);
    expect(m.world.squadById.has(s.id)).toBe(false);
  });

  test('healing past a member line brings a member back at its own place in the squad (owner, 2026-12-08)', () => {
    const m = new Match(field(), 3);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 250, 0, 10, 10);
    expect(s.members.length).toBe(2);
    m.world.heal(s, 120);
    // after the short revive wait (owner, 2026-12-11)
    expect(s.members.length).toBe(2);
    run(m, C.reviveCooldownSec + 0.1);
    expect(s.members.length).toBe(3);
    const back = s.members[s.members.length - 1];
    const slot = s.slots[back.slot];
    if (m.world.dev.bodies === 'lab2') {
      // (the Pathfinding model, the game's movement since 2026-12-22: it appears at the nearest free spot to its place,
      // as StarCraft II places a unit sent out, never inside another)
      expect(Math.hypot(back.x - (s.x + slot.ox), back.y - (s.y + slot.oy))).toBeLessThan(1.2);
    } else {
      expect(back.x).toBeCloseTo(s.x + slot.ox, 9);
      expect(back.y).toBeCloseTo(s.y + slot.oy, 9);
    }
    expect(m.world.events.some((e) => e.t === 'sendOut')).toBe(true);
  });

  test('area damage hits each squad once, however many members are inside', () => {
    const m = new Match(field(), 4);
    const s = spawn(m.world, 'eevee', 1, 10, 10);
    m.world.blast(10, 10, 3, 100);
    expect(s.hp).toBe(300);
  });

  test('a ranged squad hits from range with homing bolts; workers cannot attack', () => {
    // projectiles are kept for later ranged Pokémon; Porygon itself uses a beam, so switch it for this test
    const kind = DATA.species.porygon.rangedKind;
    DATA.species.porygon.rangedKind = 'projectile';
    const m = new Match(field(), 5);
    const p = spawn(m.world, 'porygon', 0, 10, 10), e = spawn(m.world, 'bidoof', 1, 14, 10);
    const w = spawn(m.world, 'bidoof', 0, 10, 30);
    cmd(m, 0, { t: 'attack', squads: [p.id, w.id], target: e.id });
    let sawBolt = false;
    for (let k = 0; k < 3 * TICK_RATE; k++) { m.step(); if (m.world.projectiles.length) sawBolt = true; }
    expect(sawBolt).toBe(true);
    expect(e.hp).toBeLessThan(e.maxHp);
    expect(w.order).toBeNull(); // a worker can't take an attack order
    DATA.species.porygon.rangedKind = kind;
  });

  test('Porygon\'s Digital beam (owner, 2026-12-08): no projectile, the hit lands on the hit frame at range', () => {
    const m = new Match(field(), 6);
    const p = spawn(m.world, 'porygon', 0, 10, 10), e = spawn(m.world, 'bidoof', 1, 14, 10);
    cmd(m, 0, { t: 'attack', squads: [p.id], target: e.id });
    let beams = 0, firstBeam = -1, firstHit = -1;
    for (let k = 0; k < 3 * TICK_RATE; k++) {
      m.step();
      expect(m.world.projectiles.length).toBe(0);
      for (const ev of m.world.events) {
        if (ev.t === 'beam') { beams++; if (firstBeam < 0) firstBeam = m.world.tick; }
        if (ev.t === 'hit' && firstHit < 0) { firstHit = m.world.tick; expect(ev.ranged).toBe(true); expect(ev.attackerSpecies).toBe('porygon'); }
      }
      m.world.events.length = 0;
    }
    expect(beams).toBeGreaterThan(0);
    expect(firstHit).toBe(firstBeam); // the same tick: no flight time
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  test('Porygon fires at the bottom of its lean: the start of the Shoot frame that reaches furthest (owner, 2026-12-11)', () => {
    const m = new Match(field(), 9);
    const p = spawn(m.world, 'porygon', 0, 10, 10), e = spawn(m.world, 'bidoof', 1, 14, 10);
    cmd(m, 0, { t: 'attack', squads: [p.id], target: e.id });
    let wait = -1;
    for (let k = 0; k < 3 * TICK_RATE && wait < 0; k++) {
      m.step();
      const start = Math.min(...p.members.map((q) => (q.atkStart >= 0 ? q.atkStart : Infinity)));
      if (m.world.events.some((ev) => ev.t === 'beam')) wait = m.world.tick - 1 - start;
      m.world.events.length = 0;
    }
    const t = DATA.anim.porygon.shoot;
    expect(t.fireFrame).toBe(5);
    expect(wait).toBe(Math.round(t.fireSec! / DT));
    expect(t.muzzle).toHaveLength(8);
  });

  test('a small random wait after each attack (±0.1 s, same average), from the match generator', () => {
    const m = new Match(field(), 10);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    a.hp = 1e9; // (lasting the whole minute, so the average is over enough waits)
    spawn(m.world, 'kangaskhan', 1, 11, 10).hp = 1e9; // a target that doesn't faint
    const waits: number[] = [];
    const last = new Map<number, number>();
    for (let k = 0; k < 60 * TICK_RATE; k++) {
      m.step();
      for (const q of a.members) {
        if (q.atkStart === m.world.tick - 1) { const l = last.get(q.id); if (l !== undefined) waits.push(q.atkStart - l); last.set(q.id, q.atkStart); }
      }
    }
    const avg = waits.reduce((x, y) => x + y, 0) / waits.length;
    const spread = Math.round(C.attackJitterSec * TICK_RATE);
    expect(Math.min(...waits)).toBe(ATTACK_INTERVAL - spread);
    expect(Math.max(...waits)).toBe(ATTACK_INTERVAL + spread);
    expect(Math.abs(avg - ATTACK_INTERVAL)).toBeLessThan(0.2);
  });
});

describe('auto-attack', () => {
  test('idle squads fight enemies they can see; fighters are chosen before workers', () => {
    const m = new Match(field(), 6);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    const worker = spawn(m.world, 'bidoof', 1, 13, 10);
    const fighter = spawn(m.world, 'rattata', 1, 16, 10);
    m.step();
    expect(a.engaged).toBe(fighter.id);
    expect(worker.engaged).toBe(0);
  });

  test('high ground: squads below don\'t see far onto a cliff; above sees down but needs a way down to chase', () => {
    const m = new Match(field((i) => (i >= 20 ? 1 : 0)), 7);
    const low = spawn(m.world, 'eevee', 0, 17, 10), high = spawn(m.world, 'eevee', 1, 22, 10);
    m.step();
    expect(low.engaged).toBe(0); // 3 tiles onto the cliff: can't see it
    expect(m.world.canSee(high, low)).toBe(true); // can see down
    expect(high.engaged).toBe(0); // no stairs: no walk to it (owner, 2026-12-11)
  });

  test('move only ignores enemies; move and attack-move fight them on the way (owner, 2026-12-08)', () => {
    const m = new Match(field(), 8);
    const a = spawn(m.world, 'eevee', 0, 5, 10), b = spawn(m.world, 'eevee', 0, 5, 14), c = spawn(m.world, 'eevee', 0, 5, 12);
    spawn(m.world, 'rattata', 1, 12, 12);
    cmd(m, 0, { t: 'moveOnly', squads: [a.id], x: 30, y: 10 });
    cmd(m, 0, { t: 'attackMove', squads: [b.id], x: 30, y: 14 });
    cmd(m, 0, { t: 'move', squads: [c.id], x: 30, y: 12 });
    run(m, 1);
    expect(a.engaged).toBe(0);
    expect(b.engaged).not.toBe(0);
    expect(c.engaged).not.toBe(0);
    expect(c.order?.type).toBe('move'); // it carries on to the spot after the fight
  });

  test('each member goes for the closest enemy it can see, and switches when another comes closer', () => {
    const m = new Match(field(), 11);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    const far = spawn(m.world, 'kangaskhan', 1, 13, 10);
    far.hp = 1e9;
    // (a quarter second: still on their way; one already attacking an enemy in its reach keeps it, as in StarCraft II)
    run(m, 0.25);
    expect(a.members.every((q) => far.members.some((e) => e.id === q.targetId))).toBe(true);
    // a second enemy walks right up to the squad: the members turn to it
    const near = spawn(m.world, 'kangaskhan', 1, 10.6, 10.6);
    near.hp = 1e9;
    run(m, 1);
    expect(a.members.some((q) => near.members.some((e) => e.id === q.targetId))).toBe(true);
  });

  test('an Attack order keeps the members on that squad even when another enemy is closer', () => {
    const m = new Match(field(), 12);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    const target = spawn(m.world, 'kangaskhan', 1, 14, 10), near = spawn(m.world, 'kangaskhan', 1, 11, 11);
    target.hp = near.hp = 1e9;
    cmd(m, 0, { t: 'attack', squads: [a.id], target: target.id });
    run(m, 2);
    expect(a.members.every((q) => !q.targetId || target.members.some((e) => e.id === q.targetId))).toBe(true);
  });

  test('box attack: each member takes the nearest of every boxed enemy, not only those of the squad its own squad walks to (owner, 2026-12-22)', () => {
    const m = new Match(field(), 13);
    const a = spawn(m.world, 'rattata', 0, 10, 10);
    // x: straight ahead; y: just below, nearer to the members on the lower side; other: behind, not boxed
    const x = spawn(m.world, 'kangaskhan', 1, 12, 10), y = spawn(m.world, 'kangaskhan', 1, 10, 12.6), other = spawn(m.world, 'kangaskhan', 1, 8, 10);
    x.hp = y.hp = other.hp = 1e9;
    cmd(m, 0, { t: 'attackList', squads: [a.id], targets: [x.id, y.id] });
    run(m, 0.5);
    const of = (id: number) => m.world.memberById.get(id)?.squad.id;
    // (its members go for both boxed squads, whichever its squad walks to, and never for the squad outside the box)
    expect(new Set(a.members.map((q) => of(q.targetId)))).toEqual(new Set([x.id, y.id]));
  });

  test('hold position never moves', () => {
    const m = new Match(field(), 9);
    const a = spawn(m.world, 'eevee', 0, 10, 10);
    spawn(m.world, 'rattata', 1, 15, 10);
    cmd(m, 0, { t: 'hold', squads: [a.id] });
    const x = a.x, y = a.y;
    run(m, 3);
    expect([a.x, a.y]).toEqual([x, y]);
  });

  test('box attack takes the nearest boxed enemy first, then stops when the box is clear', () => {
    const m = new Match(field(), 10);
    const a = spawn(m.world, 'kangaskhan', 0, 10, 10);
    const near = spawn(m.world, 'bidoof', 1, 13, 10), far = spawn(m.world, 'bidoof', 1, 16, 10);
    cmd(m, 0, { t: 'attackList', squads: [a.id], targets: [far.id, near.id] });
    m.step();
    expect(a.engaged).toBe(near.id);
    run(m, 60);
    expect(m.world.squadById.has(near.id) || m.world.squadById.has(far.id)).toBe(false);
    expect(a.order).toBeNull();
  });
});

describe('reinforce (owner, 2026-12-11: 1% a second)', () => {
  test('one press heals 1% of max HP every second for 5 s (5% in all); another press adds 5 s', () => {
    const m = new Match(field(), 11);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 200, 0, 10, 10);
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    run(m, 0.9);
    expect(s.hp).toBe(200);
    run(m, 0.2);
    expect(s.hp).toBe(204); // the first second
    run(m, 4);
    expect(s.hp).toBe(220); // five seconds: 5%
    run(m, 5);
    expect(s.hp).toBe(220); // then it stops
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    run(m, 12);
    expect(s.hp).toBe(260); // two presses: 10 s more
  });

  test('the toggle heals every second whenever the squad is hurt, stays on at full HP, and a double-tap turns it off', () => {
    const m = new Match(field(), 12);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    m.world.damage(s, 300, 0, 10, 10);
    cmd(m, 0, { t: 'reinforceToggle', squads: [s.id] });
    run(m, 5.05);
    expect(s.hp).toBe(120);
    // a single press doesn't turn it off
    cmd(m, 0, { t: 'reinforce', squads: [s.id] });
    m.step();
    expect(s.reinforceToggle).toBe(true);
    run(m, 80);
    expect(s.hp).toBe(400);
    expect(s.members.length).toBe(4);
    expect(s.reinforceToggle).toBe(true); // full, but still on
    m.world.damage(s, 50, 0, 10, 10);
    run(m, 1.05);
    expect(s.hp).toBe(354); // hurt again: it heals again
    cmd(m, 0, { t: 'reinforceToggle', squads: [s.id] });
    m.step();
    expect(s.reinforceToggle).toBe(false);
    run(m, 5);
    expect(s.hp).toBe(354);
  });

  test('a member comes back at most once per revive wait, even when the HP swings around its line', () => {
    const m = new Match(field(), 13);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    const cd = Math.round(C.reviveCooldownSec * TICK_RATE);
    m.world.damage(s, 110, 0, 10, 10); // 290: 3 members
    expect(s.members.length).toBe(3);
    let outs = 0;
    for (let k = 0; k < 4 * TICK_RATE; k++) {
      // the HP crosses the 300 line back and forth every tick
      if (k % 2 === 0) m.world.heal(s, 20); else m.world.damage(s, 20, 0, 10, 10);
      m.step();
      outs += m.world.events.filter((e) => e.t === 'sendOut').length;
      m.world.events.length = 0;
    }
    expect(outs).toBeLessThanOrEqual(Math.ceil((4 * TICK_RATE) / cd));
    // HP that stays past the line brings the member back once the wait is over
    m.world.heal(s, 50);
    run(m, C.reviveCooldownSec + 0.1);
    expect(s.members.length).toBe(4);
  });

  test('Dev Mode revive wait: 3 s holds the member back for 3 s', () => {
    const m = new Match(field(), 14);
    const s = spawn(m.world, 'eevee', 0, 10, 10);
    cmd(m, 0, { t: 'sbSetDev', key: 'reviveCooldownSec', value: 3 });
    m.step();
    m.world.damage(s, 150, 0, 10, 10);
    m.world.heal(s, 100);
    run(m, 2.8);
    expect(s.members.length).toBe(3);
    run(m, 0.3);
    expect(s.members.length).toBe(4);
  });
});

describe('squad-size trial (Dev Mode, owner 2026-12-11)', () => {
  test('5-3-1-1, all 15 and all 20 resize every squad at once and keep its HP percentage', () => {
    const m = new Match(field(), 15);
    const e = spawn(m.world, 'eevee', 0, 10, 10), k = spawn(m.world, 'kangaskhan', 0, 20, 10), s = spawn(m.world, 'snorlax', 1, 30, 10);
    m.world.damage(e, 200, 0, 10, 10); // 50%
    cmd(m, 0, { t: 'sbSetDev', key: 'squadSet', value: '5-3-1-1' });
    m.step();
    expect([e.slots.length, k.slots.length, s.slots.length]).toEqual([5, 1, 1]);
    expect(e.hp / e.maxHp).toBeCloseTo(0.5);
    expect(e.members.length).toBe(3); // 250 HP: members round up
    cmd(m, 0, { t: 'sbSetDev', key: 'squadSet', value: 'all20' });
    m.step();
    expect([e.slots.length, k.slots.length, s.slots.length]).toEqual([20, 20, 20]);
    expect(e.members.length).toBe(10);
    expect(k.members.length).toBe(20);
    // new squads use the set too, and their places don't pile up
    const n = spawn(m.world, 'zigzagoon', 0, 20, 30);
    expect(n.members.length).toBe(20);
    let close = 0;
    for (let a = 0; a < n.slots.length; a++) for (let b = a + 1; b < n.slots.length; b++) {
      const dx = n.slots[a].ox - n.slots[b].ox, dy = n.slots[a].oy - n.slots[b].oy;
      if (dx * dx + dy * dy < 0.3 * 0.3) close++;
    }
    expect(close).toBe(0);
    cmd(m, 0, { t: 'sbSetDev', key: 'squadSet', value: 'default' });
    m.step();
    expect([e.slots.length, k.slots.length, s.slots.length]).toEqual([4, 2, 2]);
  });
});
