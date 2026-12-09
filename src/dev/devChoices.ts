// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

export interface DevChoice { id: string; options: string[]; value: string }

const CHOICES: DevChoice[] = [
  // when Porygon fires: its sprite's hit frame, or after its charge-up frame (a match setting: sent as a command)
  { id: 'porygonFire', options: ['hitFrame', 'afterCharge'], value: 'hitFrame' },
  // versions of Porygon's Digital beam (owner, 2026-12-09): white with red and blue chromatic edges, cubes, or both
  { id: 'porygonBeam', options: ['digital', 'chromatic', 'cubes', 'chromaticCubes'], value: 'digital' },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
