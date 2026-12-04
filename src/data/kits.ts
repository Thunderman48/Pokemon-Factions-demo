// What the HUD shows for each test Pokémon, from the wiki's Normal kit pages (wiki/normal/*.md):
// class, evolution line, passive and skills. Ids only; display names are in src/ui/strings.ts.
// Where a kit slot has several options (picked in the party menu, not built yet), Option A is shown.
// Skill rule (wiki Units-and-Skills): skill 1 at the start, skills 2–3 unlocked by research; the
// evolution stage caps how many a Pokémon can use.

export type PokeClass = 'worker' | 'tank' | 'bruiser' | 'ranged' | 'supporter' | 'assassin' | 'none';

export interface Kit {
  cls: PokeClass;
  /** Skills this stage can use (stage cap): two-stage lines use 2 at the first stage, 3 after evolving. */
  stageCap: number;
  passive: string;
  skills: [string, string, string];
  /** Evolutions this squad can choose from (Eevee: all eight, in a sub-menu). */
  evolves: string[];
  /** Pokémon with a Mega in the Normal roster (needs its own Mega item held). */
  mega?: boolean;
}

export const KITS: Record<string, Kit> = {
  // wiki/normal/Eevee.md: no class until it evolves; Eevee's 3rd slot is the Eeveelution's kit
  eevee: {
    cls: 'none', stageCap: 2, passive: 'adaptability', skills: ['swift', 'babyDollEyes', 'eeveelution'],
    evolves: ['vaporeon', 'jolteon', 'flareon', 'espeon', 'umbreon', 'leafeon', 'glaceon', 'sylveon'],
  },
  // wiki/normal/Assassins.md
  zigzagoon: { cls: 'assassin', stageCap: 2, passive: 'gluttonyBerry', skills: ['quickAttack', 'bellyDrumLinoone', 'extremeSpeed'], evolves: ['linoone'] },
  // wiki/normal/Tanks.md (Snorlax is the evolved stage of Munchlax)
  snorlax: { cls: 'tank', stageCap: 3, passive: 'thickFat', skills: ['bodySlam', 'rest', 'bellyDrum'], evolves: [] },
  // wiki/normal/Workers.md
  bidoof: { cls: 'worker', stageCap: 2, passive: 'simple', skills: ['workUp', 'rollout', 'superpower'], evolves: ['bibarel'] },
  // enemy test squads
  // wiki/normal/Bruisers.md, Assassins.md
  kangaskhan: { cls: 'bruiser', stageCap: 3, passive: 'protectiveMother', skills: ['powerUpPunch', 'dizzyPunch', 'fakeOut'], evolves: [], mega: true },
  rattata: { cls: 'assassin', stageCap: 2, passive: 'guts', skills: ['quickAttack', 'thief', 'suckerPunch'], evolves: ['raticate'] },
};

/** The test party (the party menu comes later): 10 slots as in the wiki (Party and Items). */
export interface PartySlot { kind: 'worker' | 'free' | 'sub' | 'legend'; species: string | null; tier: number }
export const TEST_PARTY: PartySlot[] = [
  { kind: 'worker', species: 'bidoof', tier: 1 },
  { kind: 'free', species: 'eevee', tier: 1 },
  { kind: 'free', species: 'zigzagoon', tier: 1 },
  { kind: 'free', species: 'snorlax', tier: 1 },
  { kind: 'free', species: null, tier: 1 },
  { kind: 'free', species: null, tier: 1 },
  { kind: 'free', species: null, tier: 1 },
  { kind: 'free', species: null, tier: 1 },
  // wiki Heroes: the sub-legendary unlocks at tier 4, the legendary at tier 5
  { kind: 'sub', species: 'regigigas', tier: 4 },
  { kind: 'legend', species: 'arceus', tier: 5 },
];
