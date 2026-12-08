// Dev Mode choices (owner's rule, CLAUDE.md): looks the owner hasn't picked yet, each with its options, to try
// live in Dev Mode → DEV tab. The first option is used everywhere until the owner picks one; changes last only
// for the session. When the owner picks, make that option the game's value and remove the entry.

export interface DevChoice { id: string; options: string[]; value: string }

const CHOICES: DevChoice[] = [
  // the VFX remake (owner, 2026-12-08): eight styles to compare; the liked ones later go to Settings → Display
  { id: 'vfxStyle', options: ['pixel', 'hd2d', 'smooth', 'toon', 'gameboy', 'pmd', 'lowres', 'dither'], value: 'pixel' },
  // Porygon's normal attack: three projectiles and three instant beams (a beam also switches the match to beams)
  { id: 'porygonAttack', options: ['digitalBolt', 'triAttack', 'psybeam', 'digitalBeam', 'psybeamBeam', 'triAttackBeam'], value: 'digitalBolt' },
  // the hurt flash, stronger but not longer (owner, 2026-12-08)
  { id: 'hurtFlash', options: ['75', '100'], value: '75' },
  // values Claude proposed, waiting for the owner's pick
  { id: 'hitNudge', options: ['small', 'large'], value: 'small' },
  { id: 'ballSize', options: ['small', 'large'], value: 'small' },
  { id: 'dmgSize', options: ['small', 'medium'], value: 'small' },
  // the box drawn by a right drag (box attack): red like StarCraft's attack colour, or the same as box select
  { id: 'attackBox', options: ['red', 'white'], value: 'red' },
];

export const devChoices = () => CHOICES;
export const devChoice = (id: string) => CHOICES.find((c) => c.id === id)?.value ?? '';
export function setDevChoice(id: string, value: string) {
  const c = CHOICES.find((x) => x.id === id);
  if (c && c.options.includes(value)) c.value = value;
}
