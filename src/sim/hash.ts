// A hash of the whole simulation state (FNV-1a over a fixed walk; floats by their exact bits), so two
// browsers can check they are still in step, and a dump for finding the first difference when not.
import type { World } from './world';

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

class Hasher {
  h = 0x811c9dc5;
  int(v: number) {
    let h = this.h;
    h ^= v & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (v >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (v >>> 16) & 0xff; h = Math.imul(h, 0x01000193);
    h ^= (v >>> 24) & 0xff; h = Math.imul(h, 0x01000193);
    this.h = h;
  }
  num(v: number) { f64[0] = v; this.int(u32[0]); this.int(u32[1]); }
  str(s: string) { for (let k = 0; k < s.length; k++) this.int(s.charCodeAt(k)); this.int(0); }
}

/** Hash of the world state as 8 hex digits. */
export function hashWorld(w: World): string {
  const h = new Hasher();
  for (const [k, v] of Object.entries(dumpWorld(w))) { h.str(k); walk(h, v); }
  return (h.h >>> 0).toString(16).padStart(8, '0');
}

function walk(h: Hasher, v: unknown) {
  if (typeof v === 'number') h.num(v);
  else if (typeof v === 'string') h.str(v);
  else if (typeof v === 'boolean') h.int(v ? 1 : 0);
  else if (v === null || v === undefined) h.int(0xfffffffe);
  else if (Array.isArray(v)) { h.int(v.length); for (const x of v) walk(h, x); }
  else for (const [k, x] of Object.entries(v as Record<string, unknown>)) { h.str(k); walk(h, x); }
}

/** Plain-data copy of everything the simulation decides (no view state). Field order is fixed. */
export function dumpWorld(w: World) {
  return {
    tick: w.tick,
    nextId: w.nextId,
    nextGroup: w.nextGroup,
    rng: w.rng.state,
    teams: w.teams.map((t) => ({ res: [...t.res], tier: t.tier })),
    squads: w.squads.map((s) => ({
      id: s.id, species: s.species, team: s.team, x: s.x, y: s.y, speed: s.speed, hp: s.hp, maxHp: s.maxHp,
      engaged: s.engaged, repathAt: s.repathAt, healUntil: s.healUntil, reinforceToggle: s.reinforceToggle, reinforceNext: s.reinforceNext, reviveReadyTick: s.reviveReadyTick, size: s.size,
      leaderId: s.leaderId, fx: s.fx, fy: s.fy, faceX: s.faceX, faceY: s.faceY, spotsSet: s.spotsSet, layout: s.layout, groupSpeed: s.groupSpeed, stuckT: s.stuckT, wx: s.wx, wy: s.wy, fighting: s.fighting,
      away: s.away.map((a) => [a.slot, a.at, a.cooldown]),
      order: s.order ? JSON.parse(JSON.stringify(s.order)) : null,
      path: s.path.map((p) => [p.x, p.y]),
      members: s.members.map((m) => ({
        id: m.id, slot: m.slot, x: m.x, y: m.y, z: m.z, fx: m.fx, fy: m.fy, targetId: m.targetId,
        cooldown: m.cooldown, atkStart: m.atkStart, atkScale: m.atkScale, hitTick: m.hitTick, hitMemberId: m.hitMemberId, hitSquadId: m.hitSquadId,
        nav: m.nav.map((p) => [p.x, p.y]), farTicks: m.farTicks,
        vx: m.vx, vy: m.vy, mode: m.mode, gx: m.gx, gy: m.gy, hasGoal: m.hasGoal, spd: m.spd, spotX: m.spotX, spotY: m.spotY, hasSpot: m.hasSpot,
        retX: m.retX, retY: m.retY, yieldT: m.yieldT, avoidId: m.avoidId, avoidSide: m.avoidSide, dx: m.dx, dy: m.dy, fight: m.fight,
        meleeSlot: m.meleeSlot, waiting: m.waiting, hasAnchor: m.hasAnchor, ax: m.ax, ay: m.ay, nx: m.nx, ny: m.ny,
      })),
    })),
    projectiles: w.projectiles.map((p) => ({ id: p.id, team: p.team, x: p.x, y: p.y, z: p.z, targetId: p.targetId, squadId: p.squadId, damage: p.damage, crit: p.crit, srcId: p.srcId, species: p.species })),
    dev: { ...w.dev },
  };
}

/** The first place two dumps differ, as a readable path (e.g. "squads[3].members[1].x: 4.5 vs 4.51"), or null. */
export function diffDumps(a: unknown, b: unknown, path = ''): string | null {
  if (typeof a !== typeof b) return `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  if (a === null || b === null || typeof a !== 'object') {
    return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array vs object`;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return `${path}.length: ${a.length} vs ${bb.length}`;
    for (let k = 0; k < a.length; k++) { const d = diffDumps(a[k], bb[k], `${path}[${k}]`); if (d) return d; }
    return null;
  }
  const ao = a as Record<string, unknown>, bo = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ao), ...Object.keys(bo)])) {
    const d = diffDumps(ao[k], bo[k], path ? `${path}.${k}` : k);
    if (d) return d;
  }
  return null;
}
