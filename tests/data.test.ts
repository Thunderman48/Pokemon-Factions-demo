import { describe, expect, test } from 'vitest';
import { DATA, squadSize, validateData } from '../src/data';

describe('game data', () => {
  test('has no mistakes', () => expect(validateData()).toEqual([]));
  test('squad sizes follow the Combat.md placeholders by stage', () => {
    expect(squadSize('eevee')).toBe(4); // first stage
    expect(squadSize('munchlax')).toBe(4);
    expect(squadSize('ursaring')).toBe(3); // middle stage
    expect(squadSize('snorlax')).toBe(2); // final stage
    expect(squadSize('kangaskhan')).toBe(2); // doesn't evolve
  });
  test('the test party has Munchlax, not Snorlax', () => {
    const sp = DATA.party.map((p) => p.species);
    expect(sp).toContain('munchlax');
    expect(sp).not.toContain('snorlax');
  });
  test('only the ranged Pokémon attacks at range; workers cannot attack', () => {
    expect(DATA.species.porygon.attack).toBe('ranged');
    expect(DATA.species.bidoof.attack).toBe('none');
    for (const k of ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'munchlax', 'snorlax']) expect(DATA.species[k].attack).toBe('melee');
  });
});
