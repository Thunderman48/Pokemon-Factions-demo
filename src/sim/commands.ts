// Every player action is a command, applied by the simulation on a given tick. Players, the AI and the
// network all go through here, so a match can be replayed (and checked) from its command list alone.
// Coordinates are rounded to 1/256 tile when a command is made, so they survive any serialization exactly.
import { DATA } from '../data';
import type { DevKey, Queued, World } from './world';

export type Cmd =
  // (queue: given with Shift, the order waits until the ones before it are done; owner, 2026-12-23)
  | { t: 'move'; squads: number[]; x: number; y: number; queue?: true }
  | { t: 'moveOnly'; squads: number[]; x: number; y: number; queue?: true }
  | { t: 'attack'; squads: number[]; target: number; queue?: true }
  | { t: 'attackMove'; squads: number[]; x: number; y: number; queue?: true }
  | { t: 'patrol'; squads: number[]; x: number; y: number; queue?: true }
  | { t: 'hold'; squads: number[]; queue?: true }
  | { t: 'attackList'; squads: number[]; targets: number[]; queue?: true }
  | { t: 'stop'; squads: number[] }
  | { t: 'reinforce'; squads: number[] }
  | { t: 'reinforceToggle'; squads: number[] }
  | { t: 'spawnMany'; count: number }
  // sandbox tools (any player may use them, on either side)
  | { t: 'sbSpawn'; species: string; team: number; x: number; y: number }
  | { t: 'sbHeal'; squad: number; fraction: number }
  | { t: 'sbDamage'; squad: number; fraction: number }
  | { t: 'sbBlast'; x: number; y: number }
  | { t: 'sbSetRes'; team: number; res: [number, number, number] }
  | { t: 'sbSetTier'; team: number; tier: number }
  /** Dev Mode trials (owner, 2026-12-11): squad sizes, revive wait, chase limit, and the army movement trials. */
  | { t: 'sbSetDev'; key: DevKey; value: number | string }
  /** Movement lab (Dev Mode, owner 2026-12-13): a squad that lasts in a test fight (a very large HP pool). */
  | { t: 'sbTough'; squad: number }
  | { t: 'sbReset' };

export interface Command {
  /** The tick the command is applied on (before that tick's movement). */
  tick: number;
  /** Which player gave it (= their team for now). */
  player: number;
  /** Per-player counter, so commands on the same tick have a fixed order. */
  seq: number;
  c: Cmd;
}

/** Rounds a world coordinate to 1/256 tile. */
export const quant = (v: number) => Math.round(v * 256) / 256;

/** Fixed order for commands on the same tick: by player, then by the player's own order. */
export const byOrder = (a: Command, b: Command) => a.player - b.player || a.seq - b.seq;

/** The queue entry a unit order makes (null for commands that don't queue). */
function queuedOf(c: Cmd): Queued | null {
  switch (c.t) {
    case 'move': case 'moveOnly': case 'attackMove': return { t: c.t, x: c.x, y: c.y };
    case 'patrol': return { t: 'patrol', pts: [{ x: c.x, y: c.y }] };
    case 'attack': return { t: 'attack', target: c.target };
    case 'attackList': return { t: 'attackList', targets: [...c.targets] };
    case 'hold': return { t: 'hold' };
    default: return null;
  }
}

/** Applies one command. Unit commands only touch the giving player's own, living squads. */
export function applyCommand(world: World, cmd: Command) {
  const c = cmd.c;
  const own = (ids: number[]) => ids.map((id) => world.squadById.get(id)).filter((s) => s && s.team === cmd.player) as NonNullable<ReturnType<World['squadById']['get']>>[];
  const sq = (id: number) => world.squadById.get(id);
  // Shift-queue: a queued order waits behind the squad's own; any other unit order drops what was queued
  const queued = queuedOf(c);
  if (queued && 'squads' in c) {
    if ('queue' in c && c.queue === true) { world.queueOrder(own(c.squads), queued); return; }
    world.clearQueue(own(c.squads));
  }
  if (c.t === 'stop') world.clearQueue(own(c.squads));
  switch (c.t) {
    case 'move': world.orderMove(own(c.squads), c.x, c.y); break;
    case 'moveOnly': world.orderMoveOnly(own(c.squads), c.x, c.y); break;
    case 'attack': world.orderAttack(own(c.squads), c.target); break;
    case 'attackMove': world.orderAttackMove(own(c.squads), c.x, c.y); break;
    case 'patrol': world.orderPatrol(own(c.squads), c.x, c.y); break;
    case 'hold': world.orderHold(own(c.squads)); break;
    case 'attackList': world.orderAttackList(own(c.squads), c.targets); break;
    case 'stop': world.stop(own(c.squads)); break;
    case 'reinforce': world.reinforce(own(c.squads)); break;
    case 'reinforceToggle': world.reinforceToggle(own(c.squads)); break;
    case 'spawnMany': world.spawnMany(c.count); break;
    case 'sbSpawn': world.spawnAt(c.species, c.team, c.x, c.y); break;
    case 'sbHeal': { const s = sq(c.squad); if (s && DATA.sandbox.healFractions.includes(c.fraction)) world.heal(s, s.maxHp * c.fraction); break; }
    case 'sbDamage': {
      const s = sq(c.squad);
      if (s && DATA.sandbox.damageFractions.includes(c.fraction)) world.damage(s, s.maxHp * c.fraction, s.members[0]?.id ?? 0, s.x, s.y);
      break;
    }
    case 'sbBlast': world.blast(c.x, c.y, DATA.sandbox.blast.radiusTiles, DATA.sandbox.blast.hp); break;
    case 'sbSetRes': if (world.teams[c.team]) world.teams[c.team].res = [c.res[0], c.res[1], c.res[2]]; break;
    case 'sbSetTier': if (world.teams[c.team] && c.tier >= 1 && c.tier <= 6) world.teams[c.team].tier = c.tier; break;
    case 'sbSetDev': world.setDev(c.key, c.value); break;
    case 'sbTough': { const s = sq(c.squad); if (s) { s.maxHp = s.hp = DATA.sandbox.labToughHp; } break; }
    case 'sbReset': world.reset(); break;
  }
}
