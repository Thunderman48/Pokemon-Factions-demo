import { describe, expect, test } from 'vitest';
import { DATA } from '../src/data';
import { en } from '../src/i18n/en';
import { ko } from '../src/i18n/ko';

/** Every key path in an object, with the kind of value (string / function / array length). */
function shape(o: unknown, path = ''): string[] {
  if (typeof o === 'function') return [`${path}:fn`];
  if (typeof o === 'string') return [`${path}:str`];
  if (Array.isArray(o)) return [`${path}:arr${o.length}`, ...o.flatMap((v, k) => shape(v, `${path}[${k}]`))];
  if (o && typeof o === 'object') return Object.keys(o).sort().flatMap((k) => shape((o as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  return [`${path}:${typeof o}`];
}

function strings(o: unknown): string[] {
  if (typeof o === 'string') return [o];
  if (Array.isArray(o)) return o.flatMap(strings);
  if (o && typeof o === 'object') return Object.values(o).flatMap(strings);
  return [];
}

describe('text', () => {
  test('Korean has exactly the same keys as English', () => expect(shape(ko)).toEqual(shape(en)));
  test('no empty strings', () => {
    expect(strings(en).filter((s) => !s.trim())).toEqual([]);
    expect(strings(ko).filter((s) => !s.trim())).toEqual([]);
  });
  test('every species has a name in both languages', () => {
    for (const id of Object.keys(DATA.species)) {
      expect(en.pokeNames[id], id).toBeTruthy();
      expect(ko.pokeNames[id], id).toBeTruthy();
    }
  });
  test('templated text works in both languages', () => {
    for (const L of [en, ko]) {
      expect(L.partyAlive(3)).toContain('3');
      expect(L.trainName('X')).toContain('X');
      expect(L.dataError(['a', 'b'])).toContain('b');
    }
  });
});
