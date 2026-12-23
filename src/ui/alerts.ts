// Alerts (owner, 2026-12-23, after StarCraft II): your squad is attacked, or one of your squads faints. Each shows as a
// ping on the minimap (its look is a Dev Mode choice for now), and Space jumps the camera to the newest one, pressed
// again to the ones before. View only: worked out from the simulation's events and state, never sent to it.
import { DATA } from '../data';
import type { SimEvent, World } from '../sim/world';

export interface Alert { kind: 'attacked' | 'fainted'; x: number; y: number; /** game seconds */ at: number }

const A = () => DATA.engine.alerts;

export class Alerts {
  /** Newest last; at most alerts.kept. */
  readonly list: Alert[] = [];
  /** Real-time seconds each alert was made, for the minimap ping (index-matched to `list`). */
  readonly madeAt: number[] = [];
  /** Which alert Space showed last (an index into `list`), -1 for none since the newest came. */
  private stepped = -1;
  /** Each Pokémon of the player's → its squad, as last seen (a faint event names the Pokémon, not its squad). */
  private squadOf = new Map<number, number>();
  /** Squads already alerted as fainted (once each, until they have Pokémon again). */
  private fainted = new Set<number>();
  /** "Attacked" alerts of the last repeatSec, kept apart from `list` (which keeps only the last few). */
  private recent: Alert[] = [];

  /** The match the alerts belong to: a new one starts them afresh. */
  private world: World | null = null;

  constructor(private localTeam: () => number) {}

  private check(w: World) { if (w !== this.world) { this.reset(); this.world = w; } }

  /** A simulation event (the view reads them every frame). */
  see(e: SimEvent, w: World, now: number) {
    this.check(w);
    // (the last Pokémon of a squad of the player's fainted: the squad is gone, or has none left until a revive)
    if (e.t === 'faint' && e.team === this.localTeam()) {
      const id = this.squadOf.get(e.memberId), sq = id !== undefined ? w.squadById.get(id) : undefined;
      if (id !== undefined && !this.fainted.has(id) && (!sq || sq.members.length === 0)) {
        this.fainted.add(id);
        this.add({ kind: 'fainted', x: e.x, y: e.y, at: w.tick / DATA.engine.tickRate }, now);
      }
      return;
    }
    if (e.t !== 'hit') return;
    const sq = w.squadById.get(e.squadId);
    if (!sq || sq.team !== this.localTeam()) return;
    const t = w.tick / DATA.engine.tickRate, r = A().radiusTiles;
    // (not again within a few seconds and tiles of a recent "attacked" alert)
    this.recent = this.recent.filter((a) => t - a.at < A().repeatSec);
    if (this.recent.some((a) => (a.x - e.x) ** 2 + (a.y - e.y) ** 2 <= r * r)) return;
    const a: Alert = { kind: 'attacked', x: e.x, y: e.y, at: t };
    this.recent.push(a);
    this.add(a, now);
  }

  /** Each frame, after that frame's events: which squad each of the player's Pokémon is in, for the next frame's. */
  update(w: World, _now: number) {
    this.check(w);
    this.squadOf.clear();
    for (const sq of w.squads) {
      if (sq.team !== this.localTeam()) continue;
      if (sq.members.length) this.fainted.delete(sq.id);
      for (const m of sq.members) this.squadOf.set(m.id, sq.id);
    }
  }

  private add(a: Alert, now: number) {
    this.list.push(a);
    this.madeAt.push(now);
    while (this.list.length > A().kept) { this.list.shift(); this.madeAt.shift(); }
    this.stepped = -1;
  }

  /** Space: the newest alert, then each press the one before, round to the newest again; null when there are none. */
  next(): Alert | null {
    if (!this.list.length) return null;
    this.stepped = this.stepped <= 0 ? this.list.length - 1 : this.stepped - 1;
    return this.list[this.stepped];
  }

  /** A new match: forget everything. */
  reset() { this.list.length = 0; this.madeAt.length = 0; this.stepped = -1; this.squadOf.clear(); this.fainted.clear(); this.recent = []; }
}
