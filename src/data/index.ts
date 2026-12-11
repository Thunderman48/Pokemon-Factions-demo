// All game data in one place: the JSON files in this folder, checked once at start-up.
// Balance numbers live here (not in game logic) so they can be tuned after playtests.
import buildings from './buildings.json';
import combat from './combat.json';
import engine from './engine.json';
import items from './items.json';
import party from './party.json';
import research from './research.json';
import speciesFile from './species.json';
import anim from './anim.json';
import sandbox from './sandbox.json';

export type PokeClass = 'worker' | 'tank' | 'bruiser' | 'ranged' | 'supporter' | 'assassin' | 'none' | 'hero';
export type Stage = 'first' | 'middle' | 'final' | 'single';

export interface Kit {
  /** Skills this stage can use (wiki: stage caps). */
  stageCap: number;
  passive: string;
  skills: [string, string, string];
}

export interface Species {
  class: PokeClass;
  /** The evolution line, first form first. */
  line: string[];
  stage: Stage;
  evolves: string[];
  /** melee | ranged | none (workers can't attack) | null (not decided yet). */
  attack: 'melee' | 'ranged' | 'none' | null;
  mega?: boolean;
  hero?: 'sub' | 'legend';
  /** Passive and skills on the command card (Option A where a slot has options). */
  kit?: Kit;
  /** The PMD animation its normal attack plays (default 'attack'; Porygon: 'shoot'). */
  attackAnim?: 'attack' | 'shoot';
  /** Which original move its normal attack's effect copies (owner, 2026-12-08); missing = the shared impact. */
  attackFx?: AttackFx;
  /** Ranged attacks: 'beam' hits at once on the hit frame (Porygon's Digital beam); otherwise a homing projectile. */
  rangedKind?: 'beam' | 'projectile';
}

export type AttackFx = 'tackle' | 'headbutt' | 'bite' | 'cometPunch' | 'bodySlam';

/** Seconds from the start of an attack animation to its hit frame, and its whole length (from the sprites). */
export interface AnimTiming {
  hitSec: number;
  totalSec: number;
  /** Ranged Shoot: the shot leaves at the start of this frame, where the body reaches furthest forward (owner,
   *  2026-12-11: Porygon fires at the bottom of its lean), and from `muzzle[row]`: the face tip in that frame, in
   *  sprite px from the frame centre, per PMD direction row. Measured from the sheet by scripts/anim-data.mjs. */
  fireFrame?: number;
  fireSec?: number;
  muzzle?: [number, number][];
}

export interface PartySlot { kind: 'worker' | 'free' | 'sub' | 'legend'; species: string | null; tier: number }

export const DATA = {
  combat,
  engine,
  species: speciesFile.species as unknown as Record<string, Species>,
  party: party.slots as PartySlot[],
  stressSpawn: party.stressSpawn,
  buildings,
  research: research as unknown as { lines: Record<string, [string, 'stones' | 'mega'][]>; classLines: string[]; plates: string[] },
  items: items.items as Record<string, string[]>,
  anim: anim as unknown as Record<string, Record<string, AnimTiming>>,
  sandbox,
};

/** Attack timing of a species' normal attack, or null if it has no attack animation. */
export function attackTiming(species: string): AnimTiming | null {
  const key = DATA.species[species]?.attackAnim ?? 'attack';
  return DATA.anim[species]?.[key] ?? null;
}

/** Can this species attack (melee or ranged)? Workers and unknown ones can't. */
export const canAttack = (species: string) => {
  const a = DATA.species[species]?.attack;
  return a === 'melee' || a === 'ranged';
};

/** Squad-size sets: the game's (wiki/Combat.md) and the Dev Mode trials (owner, 2026-12-11). */
export type SquadSet = 'default' | keyof typeof DATA.combat.squadSizeTrials;
export const squadSets = (): SquadSet[] => ['default', ...(Object.keys(DATA.combat.squadSizeTrials) as SquadSet[])];

/** Members in a full squad of this species (wiki/Combat.md placeholders: by evolution stage), in a size set. */
export function squadSize(species: string, set: SquadSet = 'default'): number {
  const s = DATA.species[species];
  if (!s) return 1;
  const table = set === 'default' ? DATA.combat.squadSize : DATA.combat.squadSizeTrials[set];
  return table[s.stage];
}

/** Checks the data for mistakes a typo could cause; returns the problems found (empty when fine). */
export function validateData(): string[] {
  const bad: string[] = [];
  const sp = DATA.species;
  for (const [id, s] of Object.entries(sp)) {
    if (!s.line.includes(id)) bad.push(`species ${id}: not in its own line`);
    for (const e of s.evolves) if (!sp[e]) bad.push(`species ${id}: evolves into unknown ${e}`);
    if (!(s.stage in DATA.combat.squadSize)) bad.push(`species ${id}: unknown stage ${s.stage}`);
    if (s.kit && s.kit.skills.length !== 3) bad.push(`species ${id}: kit needs 3 skills`);
  }
  for (const p of DATA.party) if (p.species && !sp[p.species]) bad.push(`party: unknown species ${p.species}`);
  for (const k of [...DATA.stressSpawn.player, ...DATA.stressSpawn.enemy]) if (!sp[k]) bad.push(`stress spawn: unknown species ${k}`);
  const c = DATA.combat;
  for (const [k, v] of Object.entries(c)) if (typeof v === 'number' && !(v >= 0)) bad.push(`combat.${k}: ${v}`);
  if (DATA.engine.tickRate !== 20) bad.push('engine.tickRate: the simulation is built for 20 ticks a second');
  return bad;
}
