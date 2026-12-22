// Starts a movement-lab scene (Dev Mode → LAB) on a fresh match: shared by the game (src/main.ts) and the tests,
// so a scene plays exactly the same way in both. Everything goes through commands: the Dev Mode match settings and
// the squads on tick 0, then (with the squads' ids known) the tough HP pools and the orders on tick 1.
import { quant, type Cmd } from '../sim/commands';
import type { Match } from '../sim/match';
import type { DevKey } from '../sim/world';
import { CONFIG } from '../config';
import { squadSize, type SquadSet } from '../data';
import { spriteRadius } from '../sim/collide';
import type { LabScene } from './labScenes';

/** A scene spread out to fit the squad set chosen in DEV (owner, 2026-12-14): its squads were placed for the
 *  normal squad sizes, so with bigger squads they would appear inside each other and burst apart. Where they start
 *  and the camera are scaled round the scene's middle by the most any two neighbouring squads need (as far as the map
 *  allows); where they are sent stays the same. Unchanged with the normal sizes. */
export function fitScene(sc: LabScene, dev: { key: DevKey; value: number | string }[]): LabScene {
  const set = (dev.find((d) => d.key === 'squadSet')?.value ?? 'default') as SquadSet;
  if (set === 'default' || sc.squads.length < 2) return sc;
  // a squad's room: the disc its members fill packed (about 85 % of the area)
  const room = (sp: string) => spriteRadius(sp) * Math.sqrt(squadSize(sp, set) / 0.85);
  const base = (sp: string) => spriteRadius(sp) * Math.sqrt(squadSize(sp, 'default') / 0.85);
  let s = 1;
  for (let a = 0; a < sc.squads.length; a++)
    for (let b = a + 1; b < sc.squads.length; b++) {
      const p = sc.squads[a], q = sc.squads[b], d = Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y));
      if (d < 1e-6) continue;
      // as much room between them as the scene left with the normal sizes
      const gap = Math.max(0.4, d - base(p.sp) - base(q.sp));
      s = Math.max(s, (room(p.sp) + room(q.sp) + gap) / d);
    }
  if (s <= 1) return sc;
  const xs = sc.squads.map((q) => q.x), ys = sc.squads.map((q) => q.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const n = CONFIG.map.size, edge = 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
  s = Math.min(s, (n - 2 * edge) / span);
  // scaled round the middle, then moved back onto the map if it spills over an edge
  const mx = Math.min(Math.max(cx, edge + ((Math.max(...xs) - Math.min(...xs)) * s) / 2), n - edge - ((Math.max(...xs) - Math.min(...xs)) * s) / 2);
  const my = Math.min(Math.max(cy, edge + ((Math.max(...ys) - Math.min(...ys)) * s) / 2), n - edge - ((Math.max(...ys) - Math.min(...ys)) * s) / 2);
  const fx = (x: number) => Math.min(n - 1, Math.max(1, mx + (x - cx) * s)), fy = (y: number) => Math.min(n - 1, Math.max(1, my + (y - cy) * s));
  return {
    ...sc,
    squads: sc.squads.map((q) => ({ ...q, x: fx(q.x), y: fy(q.y) })),
    cam: { x: fx(sc.cam.x), y: fy(sc.cam.y), zoom: sc.cam.zoom / s },
  };
}

export function startLabScene(match: Match, scene: LabScene, dev: { key: DevKey; value: number | string }[], afterStep?: () => void): LabScene {
  const sc = fitScene(scene, dev);
  let n = 0;
  const at = (tick: number, player: number, c: Cmd) => match.schedule({ tick, player, seq: n++, c });
  for (const d of dev) at(0, 0, { t: 'sbSetDev', key: d.key, value: d.value });
  // all placed by player 0 (sandbox tools work on either side), so they are made in the scene's own order (commands on
  // one tick run by player first)
  for (const q of sc.squads) at(0, 0, { t: 'sbSpawn', species: q.sp, team: q.team, x: quant(q.x), y: quant(q.y) });
  match.step();
  afterStep?.();
  const ids = match.world.squads.map((q) => q.id);
  if (sc.tough) for (const id of ids) at(1, 0, { t: 'sbTough', squad: id });
  for (const o of sc.orders) {
    const squads = (o.who ?? sc.squads.map((_, k) => k)).filter((k) => sc.squads[k].team === o.team && ids[k] !== undefined).map((k) => ids[k]);
    const tick = o.at ?? 1;
    if (o.t === 'hold') at(tick, o.team, { t: 'hold', squads });
    else if (o.t === 'attack') { const target = ids[o.target ?? -1]; if (target !== undefined) at(tick, o.team, { t: 'attack', squads, target }); }
    else if (o.t === 'attackList') {
      const targets = (o.targets ?? sc.squads.map((_, k) => k).filter((k) => sc.squads[k].team !== o.team)).map((k) => ids[k]).filter((id) => id !== undefined);
      at(tick, o.team, { t: 'attackList', squads, targets });
    }
    else at(tick, o.team, { t: o.t, squads, x: quant(o.x), y: quant(o.y) });
  }
  return sc;
}
