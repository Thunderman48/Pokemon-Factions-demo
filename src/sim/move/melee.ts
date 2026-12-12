// Layer 4 of the movement remake (owner, 2026-12-12): melee as formations meeting, not a ball.
// - Engagements, not per-tick choices (Age of Empires' "planning memory"): when a squad fights another, its melee
//   Pokémon are paired with enemies once, in their order along the front so pairs don't cross; a pair is kept
//   until one faints or leaves the fight, and only the freed ones are paired again.
// - 1v1 first (owner's Dawn of War wish): an enemy nobody is on yet; a free melee enemy answers, so the two face
//   each other.
// - Battle lines (Total War, Dawn of War): the pairs' meeting points lie on one line halfway between the two
//   squads, across the way between them, at least a spacing apart; each Pokémon stands on its own side of its
//   pair's point, so the two squads stand as two facing lines.
// - Attack room (CENDRE-RTS, Kenshi): round each Pokémon there are ⌊2π(r + r) / 2r⌋ attack spots (its body and an
//   attacker's, soft radii); an extra takes a free one and keeps it. With none free it waits one spacing behind its
//   own line and steps in when a spot opens.
import { DATA } from '../../data';
import { cos, dist2, len, sin, TAU } from '../fmath';
import type { Member, Squad, World } from '../world';
import { setGoal } from './body';

const E = DATA.engine;

export const isMelee = (sq: Squad) => DATA.species[sq.species]?.attack !== 'ranged';

/** How many attackers fit round one Pokémon: its circumference at the two bodies' distance over one body width. */
export const slotCount = () => Math.max(1, Math.floor((TAU * 2) / 2));

/** Melee goals for every fighting melee squad (squads in id order). `att`: who holds an attack spot on whom. */
export function meleeTick(w: World) {
  const att = new Map<number, Member[]>();
  for (const m of w.members) if (m.fight && m.targetId && !m.waiting && isMelee(m.squad)) add(att, m.targetId, m);
  for (const sq of w.squads) {
    if (!sq.fighting || !isMelee(sq)) continue;
    const T = w.squadById.get(sq.engaged);
    if (T) engage(w, sq, T, att);
  }
}

function add(att: Map<number, Member[]>, id: number, m: Member) {
  let l = att.get(id);
  if (!l) att.set(id, (l = []));
  if (!l.includes(m)) l.push(m);
}

function drop(att: Map<number, Member[]>, m: Member) {
  const l = att.get(m.targetId);
  if (l) { const k = l.indexOf(m); if (k >= 0) l.splice(k, 1); }
}

/** Lets go of its target and spot (its pair, if any, is freed on the other side when it notices). */
export function clearMelee(m: Member) {
  m.targetId = 0; m.meleeSlot = -1; m.waiting = false; m.hasAnchor = false;
}

const mutual = (w: World, m: Member) => {
  const e = w.memberById.get(m.targetId);
  return !!e && e.targetId === m.id;
};

function engage(w: World, sq: Squad, T: Squad, att: Map<number, Member[]>) {
  const own = sq.members.filter((m) => m.fight);
  if (!own.length || !T.members.length) return;
  const hold = sq.order?.type === 'hold';
  // keep pairs and spots on this squad's members; let go of anyone else
  for (const m of own) {
    const e = w.memberById.get(m.targetId);
    if (!e || e.squad !== T) { drop(att, m); clearMelee(m); }
  }
  // the front: across the way between the two squads' middles
  let ax = 0, ay = 0, bx = 0, by = 0;
  for (const m of own) { ax += m.x; ay += m.y; }
  for (const e of T.members) { bx += e.x; by += e.y; }
  ax /= own.length; ay /= own.length; bx /= T.members.length; by /= T.members.length;
  let ux = bx - ax, uy = by - ay;
  const ul = len(ux, uy);
  if (ul < 1e-6) { ux = 0; uy = 1; } else { ux /= ul; uy /= ul; }
  const vx = -uy, vy = ux, cx = (ax + bx) / 2, cy = (ay + by) / 2;
  const proj = (p: { x: number; y: number }) => (p.x - cx) * vx + (p.y - cy) * vy;
  const S = slotCount();
  let paired = false;
  // new pairs: unpaired (or waiting) Pokémon in their order along the front, each with the nearest enemy along the
  // front that nobody is on yet
  const todo = own.filter((m) => !m.targetId || m.waiting).sort((a, b) => proj(a) - proj(b) || a.id - b.id);
  const free = T.members.filter((e) => !(att.get(e.id)?.length)).sort((a, b) => proj(a) - proj(b) || a.id - b.id);
  for (const m of todo) {
    if (hold) {
      // holding: only what is in reach, from where it stands
      let best: Member | undefined, bd = Infinity;
      const r = w.reach(sq) + 0.5;
      for (const e of T.members) { const d = dist2(m.x, m.y, e.x, e.y); if (d <= r * r && d < bd) { bd = d; best = e; } }
      if (best) { m.targetId = best.id; m.meleeSlot = -1; m.waiting = false; m.hasAnchor = false; }
      continue;
    }
    if (free.length) {
      let bi = 0, bd = Infinity;
      const pm = proj(m);
      free.forEach((e, k) => {
        const d = Math.abs(proj(e) - pm) + dist2(m.x, m.y, e.x, e.y) * 1e-3;
        if (d < bd) { bd = d; bi = k; }
      });
      const e = free.splice(bi, 1)[0];
      if (m.waiting) drop(att, m);
      m.targetId = e.id; m.meleeSlot = 0; m.waiting = false; m.hasAnchor = false;
      add(att, e.id, m);
      // a free melee enemy fighting this squad answers: the two face each other
      if (e.fight && isMelee(T) && T.engaged === sq.id && (!e.targetId || e.waiting) && T.order?.type !== 'hold') {
        drop(att, e);
        e.targetId = m.id; e.meleeSlot = 0; e.waiting = false; e.hasAnchor = false;
        add(att, m.id, e);
      }
      paired = true;
      continue;
    }
    // an extra: a free attack spot round the enemy with the fewest attackers (nearest first)
    let best: Member | undefined, bn = Infinity, bd = Infinity;
    for (const e of T.members) {
      const c = att.get(e.id)?.length ?? 0;
      if (c >= S) continue;
      const d = dist2(m.x, m.y, e.x, e.y);
      if (c < bn || (c === bn && d < bd)) { bn = c; bd = d; best = e; }
    }
    if (best) {
      if (m.waiting) drop(att, m);
      m.targetId = best.id; m.waiting = false; m.hasAnchor = false;
      m.meleeSlot = freeSlot(w, best, m, att, S);
      add(att, best.id, m);
    } else if (!m.waiting || !m.targetId) {
      // nothing free: it waits behind its own line, by the nearest enemy
      let near: Member | undefined, nd = Infinity;
      for (const e of T.members) { const d = dist2(m.x, m.y, e.x, e.y); if (d < nd) { nd = d; near = e; } }
      drop(att, m);
      m.targetId = near ? near.id : 0; m.waiting = true; m.meleeSlot = -1; m.hasAnchor = false;
    }
  }
  if (paired) line(w, sq, T, ux, uy, vx, vy, cx, cy);
  // goals
  const standR = w.reach(sq) * E.meleeStandShare;
  for (const m of own) {
    const e = w.memberById.get(m.targetId);
    if (!e || hold) { setGoal(m, m.x, m.y); continue; }
    let gx: number, gy: number;
    if (m.waiting) {
      // behind the ally on the same enemy (or nearest ally on the line), one spacing further back
      const ally = (att.get(e.id) ?? []).find((a) => a.squad === sq && a.hasAnchor) ?? own.find((a) => a.hasAnchor);
      if (!ally) { setGoal(m, m.x, m.y); continue; }
      gx = ally.ax - ally.nx * (standR / 2 + w.dev.memberSpacing);
      gy = ally.ay - ally.ny * (standR / 2 + w.dev.memberSpacing);
    } else if (m.hasAnchor && mutual(w, m)) {
      gx = m.ax - m.nx * standR / 2; gy = m.ay - m.ny * standR / 2;
    } else {
      // a spot on the ring round the enemy: spot 0 faces the enemy's own partner (or first attacker)
      const [bxu, byu] = baseDir(w, e, m, att);
      const a = (Math.max(0, m.meleeSlot) / S) * TAU, c = cos(a), sn = sin(a);
      const dx = bxu * c - byu * sn, dy = bxu * sn + byu * c;
      gx = e.x + dx * standR; gy = e.y + dy * standR;
    }
    // a new goal only when it moved more than goalDeltaTiles (no twitching)
    if (!m.hasGoal || dist2(gx, gy, m.gx, m.gy) > E.goalDeltaTiles * E.goalDeltaTiles * 0.25) setGoal(m, gx, gy);
  }
}

/** The direction of ring spot 0 round `e`: toward its partner, else its first attacker, else `m`. */
function baseDir(w: World, e: Member, m: Member, att: Map<number, Member[]>): [number, number] {
  const p = w.memberById.get(e.targetId);
  const ref = p && p.targetId === e.id ? p : (att.get(e.id) ?? [])[0] ?? m;
  let dx = ref.x - e.x, dy = ref.y - e.y;
  const l = len(dx, dy);
  if (l < 1e-6) { dx = m.x - e.x; dy = m.y - e.y; }
  const l2 = len(dx, dy) || 1;
  return [dx / l2, dy / l2];
}

/** The free ring spot round `e` (1 … S − 1; 0 is its partner's) nearest the side `m` comes from. */
function freeSlot(w: World, e: Member, m: Member, att: Map<number, Member[]>, S: number): number {
  const taken = new Set((att.get(e.id) ?? []).map((a) => a.meleeSlot));
  const p = w.memberById.get(e.targetId);
  if (!(p && p.targetId === e.id) && !taken.has(0)) return 0;
  const [bx, by] = baseDir(w, e, m, att);
  let mx = m.x - e.x, my = m.y - e.y;
  const ml = len(mx, my) || 1;
  mx /= ml; my /= ml;
  let best = -1, bd = -Infinity;
  for (let j = 1; j < S; j++) {
    if (taken.has(j)) continue;
    const a = (j / S) * TAU, c = cos(a), s = sin(a);
    const dot = (bx * c - by * s) * mx + (bx * s + by * c) * my;
    if (dot > bd) { bd = dot; best = j; }
  }
  return best < 0 ? 1 : best;
}

/** Lays the battle line: every pair between the two squads gets a meeting point on the line through (cx, cy)
 *  across the way (ux, uy) between them, in their order along it, at least lineGapShare spacings apart. */
function line(w: World, sq: Squad, T: Squad, ux: number, uy: number, vx: number, vy: number, cx: number, cy: number) {
  const pairs: [Member, Member, number][] = [];
  for (const m of sq.members) {
    const e = w.memberById.get(m.targetId);
    if (!e || e.squad !== T || e.targetId !== m.id || m.waiting) continue;
    pairs.push([m, e, ((m.x + e.x) / 2 - cx) * vx + ((m.y + e.y) / 2 - cy) * vy]);
  }
  if (!pairs.length) return;
  pairs.sort((a, b) => a[2] - b[2] || a[0].id - b[0].id);
  const gap = w.dev.memberSpacing * E.lineGapShare;
  const mean = pairs.reduce((s, p) => s + p[2], 0) / pairs.length;
  const t = pairs.map((p) => p[2]);
  for (let k = 1; k < t.length; k++) t[k] = Math.max(t[k], t[k - 1] + gap);
  const shift = mean - t.reduce((s, x) => s + x, 0) / t.length;
  pairs.forEach(([m, e], k) => {
    const px = cx + vx * (t[k] + shift), py = cy + vy * (t[k] + shift);
    m.ax = px; m.ay = py; m.nx = ux; m.ny = uy; m.hasAnchor = true;
    e.ax = px; e.ay = py; e.nx = -ux; e.ny = -uy; e.hasAnchor = true;
  });
}
