// Helpers shared by the tests.
import type { GameMap } from '../src/sim/map';

/** FNV-1a over the map's gameplay arrays (what is walkable, levels, ramps, props, buildings). */
export function mapFingerprint(m: GameMap): string {
  let h = 0x811c9dc5;
  const feed = (a: ArrayLike<number>) => { for (let k = 0; k < a.length; k++) { h ^= a[k] & 0xff; h = Math.imul(h, 0x01000193); h ^= (a[k] >> 8) & 0xff; h = Math.imul(h, 0x01000193); } };
  feed(m.ground); feed(m.level); feed(m.ramp); feed(m.prop); feed(m.building);
  const walk: number[] = [];
  for (let j = 0; j < m.n; j++) for (let i = 0; i < m.n; i++) walk.push(m.walkable(i, j) && !m.isTree(i, j) ? 1 : 0); // as before trees became walkable (2026-12-12)
  feed(walk);
  return (h >>> 0).toString(16);
}
