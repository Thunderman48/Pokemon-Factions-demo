// Queued orders shown while Shift is held (owner, 2026-12-23, as in StarCraft II): for each selected squad of the
// player's, a line from the squad through its current order's point and every queued one, with a small dot at each.
// Drawn from world state each frame; view only.
import { Graphics } from 'pixi.js';
import type { Projection } from '../geo/projection';
import type { Order, Queued, Squad, World } from '../sim/world';
import type { ViewCtx } from './View';

/** The click-marker colours of each order (src/input/controls.ts). */
const COLOR = { move: 0x78f858, moveOnly: 0x58a0f8, attack: 0xf04848, patrol: 0xf8e060 };

type Step = { x: number; y: number; color: number };

/** The points a squad's current order leads to, in order. */
function orderSteps(w: World, sq: Squad, o: Order | null): Step[] {
  if (!o) return [];
  switch (o.type) {
    case 'move': return [{ x: o.x, y: o.y, color: COLOR.move }];
    case 'moveOnly': return [{ x: o.x, y: o.y, color: COLOR.moveOnly }];
    case 'attackMove': return [{ x: o.x, y: o.y, color: COLOR.attack }];
    case 'attack': { const t = w.squadById.get(o.target); return t ? [{ x: t.x, y: t.y, color: COLOR.attack }] : []; }
    case 'attackList': return o.targets.map((id) => w.squadById.get(id)).filter((t): t is Squad => !!t).map((t) => ({ x: t.x, y: t.y, color: COLOR.attack }));
    // (the patrol loop from the point it is walking to, round to the one before it)
    case 'patrol': return o.pts.map((_, k) => o.pts[(o.leg + k) % o.pts.length]).map((p) => ({ x: p.x, y: p.y, color: COLOR.patrol }));
    default: return [];
  }
}

function queuedSteps(w: World, q: Queued): Step[] {
  switch (q.t) {
    case 'move': return [{ x: q.x, y: q.y, color: COLOR.move }];
    case 'moveOnly': return [{ x: q.x, y: q.y, color: COLOR.moveOnly }];
    case 'attackMove': return [{ x: q.x, y: q.y, color: COLOR.attack }];
    case 'attack': { const t = w.squadById.get(q.target); return t ? [{ x: t.x, y: t.y, color: COLOR.attack }] : []; }
    case 'attackList': return q.targets.map((id) => w.squadById.get(id)).filter((t): t is Squad => !!t).map((t) => ({ x: t.x, y: t.y, color: COLOR.attack }));
    case 'patrol': return q.pts.map((p) => ({ x: p.x, y: p.y, color: COLOR.patrol }));
    default: return [];
  }
}

export function drawQueueLines(g: Graphics, ctx: ViewCtx, proj: Projection, zoom: number) {
  g.clear();
  if (!ctx.shiftHeld) return;
  const w = ctx.world, map = w.map, px = 1 / zoom;
  const at = (x: number, y: number) => proj.p(x, y, map.heightAt(x, y));
  for (const sq of ctx.sel.squads(w)) {
    if (sq.team !== ctx.localTeam || (!sq.order && !sq.queue.length)) continue;
    const steps = [...orderSteps(w, sq, sq.order), ...sq.queue.flatMap((q) => queuedSteps(w, q))];
    let [ax, ay] = at(sq.x, sq.y);
    for (const s of steps) {
      const [bx, by] = at(s.x, s.y);
      g.moveTo(ax, ay).lineTo(bx, by).stroke({ color: s.color, width: 2 * px, alpha: 0.85 });
      g.circle(bx, by, 3 * px).fill({ color: s.color, alpha: 0.95 });
      ax = bx; ay = by;
    }
  }
}
