// Shared click/tap and box selection logic. Views only supply where each member appears on screen.
import { CONFIG } from '../config';
import type { Member, Squad } from '../sim/world';
import type { ViewCtx } from './View';

export interface ScreenPos {
  x: number; // feet, CSS px
  y: number;
  scale: number; // screen px per sprite px
  depth: number; // higher = in front
}

export function memberShown(ctx: ViewCtx, m: Member): boolean {
  return m.squad.team === ctx.localTeam || ctx.fog.visibleAt(m.x, m.y);
}

/** Where to draw a member this frame: between its previous and current tick position. */
export function drawPos(ctx: ViewCtx, m: Member): [number, number, number] {
  const a = ctx.alpha;
  return [m.px + (m.x - m.px) * a, m.py + (m.y - m.py) * a, m.pz + (m.z - m.pz) * a];
}

/** The squad whose member sprite is under the point; the front-most one wins. */
export function pickSquad(ctx: ViewCtx, at: (m: Member) => ScreenPos | null, sx: number, sy: number): Squad | null {
  let best: Squad | null = null;
  let bestDepth = -Infinity;
  const pad = CONFIG.input.pickPaddingPx;
  for (const m of ctx.world.members) {
    if (!memberShown(ctx, m)) continue;
    const p = at(m);
    if (!p) continue;
    const box = ctx.sprites[m.squad.species].box;
    // keep a minimum target size so small Pokémon are easy to tap
    const minHalf = 9;
    const l = Math.min(box.left * p.scale, -minHalf), r = Math.max(box.right * p.scale, minHalf);
    const t = Math.min(box.top * p.scale, -minHalf * 2);
    const b = Math.max(box.bottom * p.scale, 4);
    if (sx < p.x + l - pad || sx > p.x + r + pad || sy < p.y + t - pad || sy > p.y + b + pad) continue;
    if (p.depth > bestDepth) { bestDepth = p.depth; best = m.squad; }
  }
  return best;
}

export function squadsInRect(ctx: ViewCtx, at: (m: Member) => ScreenPos | null, x0: number, y0: number, x1: number, y1: number, team: number): Squad[] {
  const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
  const out = new Set<Squad>();
  for (const m of ctx.world.members) {
    if (m.squad.team !== team || out.has(m.squad)) continue;
    const p = at(m);
    if (!p) continue;
    const midY = p.y + (ctx.sprites[m.squad.species].box.top * p.scale) / 2;
    if (p.x >= lx && p.x <= hx && ((p.y >= ly && p.y <= hy) || (midY >= ly && midY <= hy))) out.add(m.squad);
  }
  return [...out];
}
