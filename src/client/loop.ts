// Fixed-step game loop: the simulation runs at exactly TICK_RATE ticks per second whatever the frame rate,
// and the view draws between the last two ticks (alpha) so movement stays smooth at 60, 120 or 144 Hz.
import { DT } from '../sim/world';

export class FixedLoop {
  private acc = 0;
  /** Fraction (0..1) of the way from the previous tick to the current one, for drawing. */
  alpha = 1;
  /** Most ticks run in one frame (after a stall the game catches up over several frames). */
  maxSteps = 5;

  /** Runs as many ticks as the elapsed time owes. `step` returns false when it can't run (e.g. waiting for the network). */
  frame(dt: number, step: () => boolean) {
    this.acc += dt;
    let n = 0;
    while (this.acc >= DT && n < this.maxSteps) {
      if (!step()) { this.acc = Math.min(this.acc, DT); break; }
      this.acc -= DT;
      n++;
    }
    if (n === this.maxSteps && this.acc > DT) this.acc = DT; // too far behind: drop the rest instead of spiralling
    this.alpha = Math.min(1, this.acc / DT);
  }

  reset() { this.acc = 0; this.alpha = 1; }
}
