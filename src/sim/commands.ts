// Every player action is a command, applied by the simulation on a given tick. Players, the AI and the
// network all go through here, so a match can be replayed (and checked) from its command list alone.
// Coordinates are rounded to 1/256 tile when a command is made, so they survive any serialization exactly.
import type { World } from './world';

export type Cmd =
  | { t: 'move'; squads: number[]; x: number; y: number }
  | { t: 'attack'; squads: number[]; target: number }
  | { t: 'stop'; squads: number[] }
  | { t: 'spawnMany'; count: number };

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

/** Applies one command. Unit commands only touch the giving player's own, living squads. */
export function applyCommand(world: World, cmd: Command) {
  const c = cmd.c;
  const own = (ids: number[]) => ids.map((id) => world.squadById.get(id)).filter((s) => s && s.team === cmd.player) as NonNullable<ReturnType<World['squadById']['get']>>[];
  switch (c.t) {
    case 'move': world.orderMove(own(c.squads), c.x, c.y); break;
    case 'attack': world.orderAttack(own(c.squads), c.target); break;
    case 'stop': world.stop(own(c.squads)); break;
    case 'spawnMany': world.spawnMany(c.count); break;
  }
}
