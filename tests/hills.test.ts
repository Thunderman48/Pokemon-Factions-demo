// Moving around hills (owner, 2026-12-08: at the corners of higher levels Pokémon got stuck, walked through cliffs,
// jittered and took odd detours). Squads are sent between points on the test map, across and around its levels,
// and every member is watched each tick.
import { describe, expect, test } from 'vitest';
import { findPath, reachable } from '../src/sim/path';
import { Match } from '../src/sim/match';
import { buildScene } from '../src/sim/scene';
import { DT, TICK_RATE, type Member } from '../src/sim/world';

const base = buildScene();
const scene = { ...base, squads: [] };
const map = scene.map;

/** Seeded list of start → goal pairs: reachable from each other, and mostly on different levels or around a hill. */
function pairs(count: number) {
  let s = 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const P = map.play, out: [number, number, number, number][] = [];
  let guard = 0;
  while (out.length < count && guard++ < 20000) {
    const ai = P.x0 + Math.floor(rnd() * (P.x1 - P.x0)), aj = P.y0 + Math.floor(rnd() * (P.y1 - P.y0));
    const bi = P.x0 + Math.floor(rnd() * (P.x1 - P.x0)), bj = P.y0 + Math.floor(rnd() * (P.y1 - P.y0));
    if (!map.walkable(ai, aj) || !map.walkable(bi, bj)) continue;
    const d = Math.hypot(bi - ai, bj - aj);
    if (d < 6 || d > 26) continue;
    if (!reachable(map, ai, aj)[bj * map.n + bi]) continue;
    // keep the ones that cross a level or whose straight line meets a cliff
    const crosses = map.level[aj * map.n + ai] !== map.level[bj * map.n + bi] || !straight(ai + 0.5, aj + 0.5, bi + 0.5, bj + 0.5);
    if (!crosses && rnd() < 0.8) continue;
    out.push([ai + 0.5, aj + 0.5, bi + 0.5, bj + 0.5]);
  }
  return out;
}

function straight(x0: number, y0: number, x1: number, y1: number) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25);
  let pi = Math.floor(x0), pj = Math.floor(y0);
  for (let k = 1; k <= n; k++) {
    const i = Math.floor(x0 + ((x1 - x0) * k) / n), j = Math.floor(y0 + ((y1 - y0) * k) / n);
    if (i !== pi || j !== pj) { if (!map.canStep(pi, pj, i, j)) return false; pi = i; pj = j; }
  }
  return true;
}

/** A legal move between two tiles in one tick: a single legal step, or (the Pathfinding model moves a Pokémon more
 *  than once a tick: its own step, then pushes) two legal steps through a tile beside both. */
const legal = (ai: number, aj: number, bi: number, bj: number) => {
  if (map.canStep(ai, aj, bi, bj)) return true;
  if (Math.abs(ai - bi) > 1 || Math.abs(aj - bj) > 1) return false;
  // up to three legal steps among the tiles round both (passing a cliff corner's point in one tick)
  const i0 = Math.min(ai, bi) - 1, j0 = Math.min(aj, bj) - 1, seen = new Set([ai * 1000 + aj]);
  let front = [[ai, aj]];
  for (let step = 0; step < 3; step++) {
    const next: number[][] = [];
    for (const [i, j] of front)
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = i + di, nj = j + dj;
          if (ni < i0 || nj < j0 || ni > i0 + 3 || nj > j0 + 3 || seen.has(ni * 1000 + nj) || !map.canStep(i, j, ni, nj)) continue;
          if (ni === bi && nj === bj) return true;
          seen.add(ni * 1000 + nj); next.push([ni, nj]);
        }
    front = next;
  }
  return false;
};

const pathLen = (pts: { x: number; y: number }[], x: number, y: number) => {
  let l = 0, px = x, py = y;
  for (const p of pts) { l += Math.hypot(p.x - px, p.y - py); px = p.x; py = p.y; }
  return l;
};

describe('moving around hills', () => {
  const list = pairs(80);

  test('the test pairs cover hills', () => {
    expect(list.length).toBe(80);
  });

  test('members never step between levels except by a ramp, arrive in time, and don\'t jitter or detour', () => {
    const problems: string[] = [];
    list.forEach(([x0, y0, x1, y1], k) => {
      const m = new Match(scene, 100 + k);
      const w = m.world;
      const sq = w.addSquad('eevee', 0, x0, y0);
      const flow = w.dev.bodies === 'lab2';
      const best = findPath(map, Math.floor(x0), Math.floor(y0), Math.floor(x1), Math.floor(y1))!;
      const shortest = pathLen(best, x0, y0);
      m.schedule({ tick: m.tick, player: 0, seq: 0, c: { t: 'moveOnly', squads: [sq.id], x: x1, y: y1 } });
      const limit = Math.ceil(((shortest * 1.6) / sq.speed + 4) * TICK_RATE);
      const prev = new Map<number, [number, number]>();
      const dirs = new Map<number, number[]>();
      let travelled = 0, lx = x0, ly = y0, arrived = -1;
      for (let t = 0; t < limit; t++) {
        m.step();
        for (const q of sq.members as Member[]) {
          const p = prev.get(q.id);
          // tiles as the rules see them: a raised tile's cut-off corner is low ground (drawn that way)
          const [i, j] = map.tileAt(q.x, q.y);
          if (p && (p[0] !== i || p[1] !== j) && !legal(p[0], p[1], i, j))
            problems.push(`pair ${k}: member ${q.id} stepped ${p[0]},${p[1]} → ${i},${j} (levels ${map.level[p[1] * map.n + p[0]]} → ${map.level[j * map.n + i]})`);
          prev.set(q.id, [i, j]);
          // direction changes while far from the goal (jitter)
          const vx = q.x - q.px, vy = q.y - q.py;
          if (Math.hypot(vx, vy) > 0.02 && Math.hypot(q.x - x1, q.y - y1) > 2) {
            const a = Math.atan2(vy, vx), d = dirs.get(q.id) ?? [];
            d.push(a);
            dirs.set(q.id, d);
          }
        }
        // (the Pathfinding model, the game's movement since 2026-12-22: every Pokémon has its own point round the click
        // and stops there, and the squad's centre is its members' middle, so a squad's walk is its members' average walk)
        if (flow) travelled += sq.members.reduce((a, q) => a + Math.hypot(q.x - q.px, q.y - q.py), 0) / sq.members.length;
        else { travelled += Math.hypot(sq.x - lx, sq.y - ly); lx = sq.x; ly = sq.y; }
        const home = flow ? sq.members.every((q) => q.stopped && Math.hypot(q.x - x1, q.y - y1) < 3) : sq.members.every((q) => Math.hypot(q.x - x1, q.y - y1) < 1.6);
        if (home && arrived < 0) { arrived = t; break; }
      }
      if (arrived < 0) {
        const far = sq.members.map((q) => Math.hypot(q.x - x1, q.y - y1).toFixed(1)).join(' ');
        problems.push(`pair ${k}: not there after ${(limit * DT).toFixed(1)} s (members ${far} tiles away) ${x0},${y0} → ${x1},${y1}`);
      }
      if (travelled > shortest * 1.25 + 1.5) problems.push(`pair ${k}: detour ${travelled.toFixed(1)} vs shortest ${shortest.toFixed(1)}`);
      for (const [id, d] of dirs) {
        let flips = 0;
        for (let t = 1; t < d.length; t++) { let da = Math.abs(d[t] - d[t - 1]); if (da > Math.PI) da = 2 * Math.PI - da; if (da > 2.4) flips++; }
        if (flips > 2) problems.push(`pair ${k}: member ${id} reversed direction ${flips} times`);
      }
    });
    expect(problems).toEqual([]);
  }, 30000); // (many walks on the Pathfinding model: several seconds, near the 5 s default on a slow machine)

  test('four squads sent together around hills all arrive, with no level breaks', () => {
    const problems: string[] = [];
    list.slice(0, 30).forEach(([x0, y0, x1, y1], k) => {
      const m = new Match(scene, 500 + k);
      const w = m.world;
      const squads = [0, 1, 2, 3].map((q) => {
        const [i, j] = [Math.floor(x0) + (q % 2), Math.floor(y0) + (q >> 1)];
        return w.addSquad('zigzagoon', 0, map.walkable(i, j) ? i + 0.5 : x0, map.walkable(i, j) ? j + 0.5 : y0);
      });
      m.schedule({ tick: m.tick, player: 0, seq: 0, c: { t: 'moveOnly', squads: squads.map((q) => q.id), x: x1, y: y1 } });
      const best = findPath(map, Math.floor(x0), Math.floor(y0), Math.floor(x1), Math.floor(y1))!;
      const limit = Math.ceil(((pathLen(best, x0, y0) * 1.6) / squads[0].speed + 6) * TICK_RATE);
      const prev = new Map<number, [number, number]>();
      let done = false;
      for (let t = 0; t < limit && !done; t++) {
        m.step();
        for (const sq of squads) for (const q of sq.members) {
          const p = prev.get(q.id), [i, j] = map.tileAt(q.x, q.y);
          if (p && (p[0] !== i || p[1] !== j) && !legal(p[0], p[1], i, j)) problems.push(`group ${k}: member ${q.id} broke a level ${p} → ${i},${j}`);
          prev.set(q.id, [i, j]);
        }
        done = w.dev.bodies === 'lab2'
          ? squads.every((sq) => sq.members.every((q) => q.stopped))
          : squads.every((sq) => !sq.path.length && sq.members.every((q) => Math.hypot(q.x - sq.x, q.y - sq.y) < 1.6));
      }
      if (!done) problems.push(`group ${k}: not all there in ${(limit * DT).toFixed(1)} s`);
    });
    expect(problems).toEqual([]);
  }, 30000);
});
