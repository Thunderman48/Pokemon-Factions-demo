// What the local player has selected. This is client state, not game state: it never goes into the
// simulation, and each player in a multiplayer match has their own.
import type { Building } from '../sim/map';
import type { Squad, World } from '../sim/world';

export class Selection {
  /** Selected squad ids, in the order they were selected. */
  readonly ids = new Set<number>();
  /** A selected building (StarCraft: one at a time, never together with squads). */
  building: Building | null = null;

  get size() { return this.ids.size; }
  has(s: Squad) { return this.ids.has(s.id); }

  /** The selected squads that still exist, in selection order. */
  squads(world: World): Squad[] {
    const out: Squad[] = [];
    for (const id of this.ids) { const s = world.squadById.get(id); if (s) out.push(s); }
    return out;
  }

  clear() { this.ids.clear(); this.building = null; }
  /** Select just these squads. */
  set(squads: Squad[]) { this.ids.clear(); this.building = null; for (const s of squads) this.ids.add(s.id); }
  add(s: Squad) { this.building = null; this.ids.add(s.id); }
  remove(s: Squad) { this.ids.delete(s.id); }
  toggle(s: Squad) { if (this.ids.has(s.id)) this.ids.delete(s.id); else this.add(s); }
  selectBuilding(b: Building | null) { this.ids.clear(); this.building = b; }

  /** Drops squads that no longer exist. */
  prune(world: World) { for (const id of [...this.ids]) if (!world.squadById.has(id)) this.ids.delete(id); }
}
