import { describe, expect, test } from 'vitest';
import { cos, len, sin } from '../src/sim/fmath';
import { buildGallery, buildScene } from '../src/sim/scene';
import { mapFingerprint } from './helpers';

describe('fmath', () => {
  test('sin and cos match Math within 1e-12 over the range the game uses', () => {
    for (let k = -20000; k <= 20000; k++) {
      const x = k * 0.0137;
      expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-12);
      expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-12);
    }
  });
  test('len', () => { expect(len(3, 4)).toBe(5); });
});

describe('maps are unchanged by the deterministic math', () => {
  // recorded with the original Math.sin / Math.hypot code (2026-12-07)
  test('test map', () => expect(mapFingerprint(buildScene().map)).toBe('c69eef75'));
  test('gallery', () => expect(mapFingerprint(buildGallery().map)).toBe('719cf994'));
});
