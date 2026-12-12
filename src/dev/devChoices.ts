import type { DevKey } from '../sim/world';

// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

/** `sim`: the choice is a match setting (World.dev), sent to the simulation as a sandbox command so every
 *  browser stays in step; `num` when the setting is a number. */
export interface DevChoice { id: string; options: string[]; value: string; sim?: { key: DevKey; num?: boolean } }

const CHOICES: DevChoice[] = [
  // Porygon's white glowing beam with squares (owner, 2026-12-11): squares while it fires (shed, sparks) or as it
  // ends (dissolve, shatter); and its hit
  { id: 'porygonBeam', options: ['shed', 'sparks', 'dissolve', 'shatter'], value: 'shed' },
  { id: 'porygonHit', options: ['grid', 'burst', 'ring', 'glitch'], value: 'grid' },
  // the wait before the next member can come back after a faint or a revive (owner, 2026-12-11: short)
  { id: 'reviveWait', options: ['1', '2', '3'], value: '1', sim: { key: 'reviveCooldownSec', num: true } },
  // squad sizes: the wiki's 4-3-2-2, 5-3-1-1, or Dawn of War-style squads of 15 or 20 (owner, 2026-12-11)
  { id: 'squadSizes', options: ['default', '5-3-1-1', 'all15', 'all20'], value: 'default', sim: { key: 'squadSet' } },
  // army movement (owner, 2026-12-11): how a group move places squads, who may be pushed, and the spacing
  { id: 'groupMove', options: ['sc2', 'coh'], value: 'sc2', sim: { key: 'groupMove' } },
  { id: 'pushing', options: ['idle', 'fighting'], value: 'idle', sim: { key: 'pushing' } },
  // tighter spacing (owner, 2026-12-12: too spread out)
  { id: 'memberSpacing', options: ['0.4', '0.5', '0.6', '0.7'], value: '0.5', sim: { key: 'memberSpacing', num: true } },
  { id: 'squadGap', options: ['0.25', '0.5', '0.75', '1'], value: '0.5', sim: { key: 'squadGap', num: true } },
  // trees units walk through (owner, 2026-12-12): speed there, the sight a tree tile costs from inside, trunk size
  { id: 'treeSpeed', options: ['0.5', '0.65', '0.8'], value: '0.65', sim: { key: 'treeSpeed', num: true } },
  { id: 'forestSight', options: ['1.5', '2', '3'], value: '2', sim: { key: 'forestSight', num: true } },
  { id: 'trunkSize', options: ['0.15', '0.25', '0.35'], value: '0.25', sim: { key: 'trunkSize', num: true } },
  // how a squad stays together (owner, 2026-12-12): turning formation, an area, or a loose herd
  { id: 'cohesion', options: ['formation', 'area', 'herd'], value: 'formation', sim: { key: 'cohesion' } },
  // melee duels (owner, 2026-12-12): front line, battle line, free pairs, circling, or light (close to normal fighting)
  { id: 'duelStyle', options: ['front', 'line', 'free', 'circle', 'light'], value: 'front', sim: { key: 'duelStyle' } },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
