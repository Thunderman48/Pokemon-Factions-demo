// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

export interface DevChoice { id: string; options: string[]; value: string }

const CHOICES: DevChoice[] = [
  // the Poké Ball's size: very small (owner, 2026-12-08: smaller than 10 px; try 6 / 7 / 8)
  { id: 'ballSize', options: ['6', '7', '8'], value: '7' },
  // how damage numbers pop up (owner, 2026-12-08: try both)
  { id: 'dmgPop', options: ['bounce', 'jump'], value: 'bounce' },
  // when Porygon fires: its sprite's hit frame, or after its charge-up frame (a match setting: sent as a command)
  { id: 'porygonFire', options: ['hitFrame', 'afterCharge'], value: 'hitFrame' },
  // marks the walk frames where a Pokémon moves (estimated from the sprites; the owner checks them)
  { id: 'stepFrames', options: ['hide', 'show'], value: 'hide' },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
