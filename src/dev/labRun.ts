// Starts a movement-lab scene (Dev Mode → LAB) on a fresh match: shared by the game (src/main.ts) and the tests,
// so a scene plays exactly the same way in both. Everything goes through commands: the Dev Mode match settings and
// the squads on tick 0, then (with the squads' ids known) the tough HP pools and the orders on tick 1.
import { quant, type Cmd } from '../sim/commands';
import type { Match } from '../sim/match';
import type { DevKey } from '../sim/world';
import type { LabScene } from './labScenes';

export function startLabScene(match: Match, sc: LabScene, dev: { key: DevKey; value: number | string }[], afterStep?: () => void) {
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
    else at(tick, o.team, { t: o.t, squads, x: quant(o.x), y: quant(o.y) });
  }
}
