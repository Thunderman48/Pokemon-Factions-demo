// A match: the world plus the commands waiting for their tick. One step = apply that tick's commands in a
// fixed order, then advance the world one tick. Solo, sandbox and (later) network play all drive this.
import { applyCommand, byOrder, type Command } from './commands';
import type { SceneDef } from './scene';
import { World } from './world';

export class Match {
  readonly world: World;
  /** Every command applied so far, in the order applied (for replays and desync reports). */
  readonly log: Command[] = [];
  private pending = new Map<number, Command[]>();

  constructor(readonly scene: SceneDef, readonly seed: number) {
    this.world = new World(scene, seed);
  }

  get tick() { return this.world.tick; }

  /** Queue a command; commands for a tick that has already run are dropped. */
  schedule(cmd: Command) {
    if (cmd.tick < this.world.tick) return;
    let list = this.pending.get(cmd.tick);
    if (!list) this.pending.set(cmd.tick, (list = []));
    list.push(cmd);
  }

  /** Runs one tick. */
  step() {
    const t = this.world.tick;
    const list = this.pending.get(t);
    if (list) {
      this.pending.delete(t);
      list.sort(byOrder);
      for (const c of list) { applyCommand(this.world, c); this.log.push(c); }
    }
    this.world.step();
  }
}
