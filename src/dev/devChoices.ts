// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

export interface DevChoice { id: string; options: string[]; value: string }

const CHOICES: DevChoice[] = [
  // the hit spark on the member that's hit (owner asked to see all three, 2026-12-07)
  { id: 'hitSpark', options: ['star', 'ring', 'cross'], value: 'star' },
  // Porygon's digital bolt
  { id: 'bolt', options: ['small', 'medium'], value: 'small' },
  // values Claude proposed, waiting for the owner's pick
  { id: 'ballSize', options: ['small', 'large'], value: 'small' },
  { id: 'dmgSize', options: ['small', 'medium'], value: 'small' },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
