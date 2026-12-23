import type { DevKey } from '../sim/world';

// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

/** `sim`: the choice is a match setting (World.dev), sent to the simulation as a sandbox command so every
 *  browser stays in step; `num` when the setting is a number. */
export interface DevChoice { id: string; options: string[]; value: string; sim?: { key: DevKey; num?: boolean };
  /** Shown in the LAB tab's OLD / NEW row (movement steps) instead of the DEV tab. */
  lab?: boolean;
  /** Shown in the LAB2 tab (the LAB2 movement model's options) instead of the DEV tab. */
  lab2?: boolean }

const CHOICES: DevChoice[] = [
  // Porygon's white glowing beam with squares (owner, 2026-12-11): squares while it fires (shed, sparks) or as it
  // ends (dissolve, shatter); and its hit
  { id: 'porygonBeam', options: ['shed', 'sparks', 'dissolve', 'shatter'], value: 'shed' },
  { id: 'porygonHit', options: ['grid', 'burst', 'ring', 'glitch'], value: 'grid' },
  // the wait before the next member can come back after a faint or a revive (owner, 2026-12-11: short)
  { id: 'reviveWait', options: ['1', '2', '3'], value: '1', sim: { key: 'reviveCooldownSec', num: true } },
  // squad sizes: the wiki's 4-3-2-2, 5-3-1-1, or Dawn of War-style squads of 15 or 20 (owner, 2026-12-11)
  { id: 'squadSizes', options: ['default', '5-3-1-1', 'all15', 'all20'], value: 'default', sim: { key: 'squadSet' } },
  // trees units walk through (owner, 2026-12-12): speed there, the sight a tree tile costs from inside, trunk size
  { id: 'treeSpeed', options: ['0.5', '0.65', '0.8'], value: '0.65', sim: { key: 'treeSpeed', num: true } },
  { id: 'forestSight', options: ['1.5', '2', '3'], value: '2', sim: { key: 'forestSight', num: true } },
  { id: 'trunkSize', options: ['0.15', '0.25', '0.35'], value: '0.25', sim: { key: 'trunkSize', num: true } },
  // the minimap ping of an alert (owner, 2026-12-23: picked in Dev Mode): its look, its size (minimap px) and how long
  { id: 'pingStyle', options: ['ringsIn', 'ringsOut', 'dot'], value: 'ringsIn' },
  { id: 'pingSize', options: ['6', '10', '14'], value: '10' },
  { id: 'pingTime', options: ['1.5', '3', '5'], value: '3' },
  // movement step 2, unit collision and spacing (owner, 2026-12-13): Old is round 4's; StarCraft II is a separate
  // full version (its idle-ally rule couldn't be confirmed, so it is a switch too)
  // (owner, 2026-12-22: Pathfinding version 3 is the game's movement; the others stay to compare)
  { id: 'bodies', options: ['old', 'soft', 'core', 'solid', 'sc2', 'lab2'], value: 'lab2', sim: { key: 'bodies' }, lab: true },
  { id: 'giveWay', options: ['old', 'return', 'stay', 'round'], value: 'old', sim: { key: 'giveWay' }, lab: true },
  { id: 'enemies', options: ['old', 'block', 'equal', 'bigger'], value: 'old', sim: { key: 'enemies' }, lab: true },
  { id: 'bodySize', options: ['same', 'shadow', 'measured'], value: 'same', sim: { key: 'bodySize' }, lab: true },
  { id: 'sc2Idle', options: ['stay', 'return'], value: 'stay', sim: { key: 'sc2Idle' }, lab: true },
  // StarCraft II numbers Blizzard never published (owner, 2026-12-13): the owner picks
  { id: 'sc2Rounds', options: ['4', '2', '1'], value: '4', sim: { key: 'sc2Rounds', num: true }, lab: true },
  { id: 'sc2Faster', options: ['speed', 'all'], value: 'speed', sim: { key: 'sc2Faster' }, lab: true },
  { id: 'sc2Clear', options: ['1', '1.5', '2'], value: '1', sim: { key: 'sc2Clear', num: true }, lab: true },
  { id: 'sc2Look', options: ['1', '0.5', '1.5'], value: '1', sim: { key: 'sc2Look', num: true }, lab: true },
  // spacing (owner, 2026-12-14: units kept too much room; both as rows): where they stand, and while they walk
  { id: 'sc2Space', options: ['1', '0.9', '1.15'], value: '1', sim: { key: 'sc2Space', num: true }, lab: true },
  { id: 'sc2WalkSpace', options: ['1.15', '1', '0.9'], value: '1.15', sim: { key: 'sc2WalkSpace', num: true }, lab: true },
  { id: 'sc2Flock', options: ['medium', 'low', 'high'], value: 'medium', sim: { key: 'sc2Flock' }, lab: true },
  { id: 'sc2Box', options: ['5', '6'], value: '5', sim: { key: 'sc2Box', num: true }, lab: true },
  { id: 'sc2Blocked', options: ['1', '0', '2'], value: '1', sim: { key: 'sc2Blocked', num: true }, lab: true },
  { id: 'sc2Range', options: ['edge', 'centre'], value: 'edge', sim: { key: 'sc2Range' }, lab: true },
  { id: 'sc2Melee', options: ['0.1', '0.5', '1'], value: '0.1', sim: { key: 'sc2Melee', num: true }, lab: true },
  // a melee unit standing blocked behind allies goes round (owner, 2026-12-14): how much longer its walk may be
  { id: 'sc2GoRound', options: ['12', '0', '6', '20'], value: '12', sim: { key: 'sc2GoRound', num: true }, lab: true },
  { id: 'sc2RoundPast', options: ['edge', 'push'], value: 'edge', sim: { key: 'sc2RoundPast' }, lab: true },
  // how a group ordered together walks (owner, 2026-12-14: "too loose, doesn't group up")
  { id: 'sc2GroupWalk', options: ['own', 'closer', 'ball'], value: 'own', sim: { key: 'sc2GroupWalk' }, lab: true },
  // Pathfinding (owner, 2026-12-16): version 1 as first approved, version 2 with the changes since
  { id: 'lab2Version', options: ['1', '2', '3'], value: '3', sim: { key: 'lab2Version', num: true }, lab2: true },
  // Pathfinding version 3 (owner, 2026-12-22: "try them in dev mode"): each kind of interrupting on or off, and the
  // (the owner's picks, 2026-12-22: Swarm walking and small-can't-push-big are part of version 3; their rows went)
  { id: 'v3Squad', options: ['on', 'off'], value: 'on', sim: { key: 'v3Squad' }, lab2: true },
  { id: 'v3Squads', options: ['on', 'off'], value: 'on', sim: { key: 'v3Squads' }, lab2: true },
  { id: 'v3Patience', options: ['on', 'off'], value: 'on', sim: { key: 'v3Patience' }, lab2: true },
  // (owner, 2026-12-22: one Pokémon breaking away from its squad, "a very bit less"; session only until picked)
  { id: 'v3BreakAway', options: ['now', 'less'], value: 'now', sim: { key: 'v3BreakAway' }, lab2: true },
  // (owner, 2026-12-23: Pokémon froze in big fights behind their own front row; session only until picked)
  { id: 'v3Blocked', options: ['swap', 'own'], value: 'own', sim: { key: 'v3Blocked' }, lab2: true },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
