// Keeps game logic deterministic across browsers (lockstep multiplayer): no transcendental Math functions,
// no `**`, no Math.random, no clocks, and no imports from drawing or UI code under src/sim.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const SIM = join(__dirname, '../src/sim');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.ts') ? [join(dir, f)] : []));

const BANNED = /Math\.(sin|cos|tan|asin|acos|atan|atan2|hypot|pow|exp|expm1|log|log2|log10|log1p|cbrt|random|sinh|cosh|tanh|asinh|acosh|atanh|fround)\b|\*\*|\bDate\b|performance\.|crypto\./;
/** Imports allowed from outside src/sim (all checked to use only safe math), as paths from src. */
const SRC = join(__dirname, '../src');
const ALLOWED_IMPORTS = ['config', 'render/util', 'data'].map((p) => join(SRC, p));

/** Source with comments and string contents removed, so only code is checked. */
function codeOnly(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
}

describe('src/sim stays deterministic', () => {
  for (const f of files(SIM)) {
    const rel = f.slice(SIM.length + 1);
    test(rel, () => {
      const src = readFileSync(f, 'utf8');
      const code = codeOnly(src).split('\n');
      const bad = code.map((l, i) => (BANNED.test(l) ? `${rel}:${i + 1}: ${l.trim()}` : '')).filter(Boolean);
      expect(bad).toEqual([]);
      for (const m of src.matchAll(/^import .* from '([^']+)'/gm)) {
        const p = m[1];
        // anything inside src/sim (sub-folders too), or one of the allowed modules
        const abs = resolve(dirname(f), p);
        if (abs.startsWith(SIM + '/') || abs === SIM) continue;
        expect(ALLOWED_IMPORTS.some((a) => abs === a || abs.startsWith(a + '/')), `${rel} imports ${p}`).toBe(true);
      }
    });
  }
});
