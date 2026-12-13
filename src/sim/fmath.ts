// Deterministic math for the simulation (lockstep multiplayer: every browser must get the same bits).
// IEEE 754 guarantees + − × ÷ and Math.sqrt give identical results everywhere; Math.sin/cos/atan2/hypot/pow/exp
// do not. So sin and cos here are built only from + − × ÷ (range reduction, then a polynomial), and lengths
// use Math.sqrt. A test (tests/simGuard.test.ts) keeps the unsafe Math functions and `**` out of src/sim.

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const SQRT2 = 1.4142135623730951;
export const SQRT1_2 = 0.7071067811865476;

/** x squared. */
export const sq = (x: number) => x * x;

/** Length of the vector (dx, dy). */
export const len = (dx: number, dy: number) => Math.sqrt(dx * dx + dy * dy);

/** Distance between two points. */
export const dist = (x0: number, y0: number, x1: number, y1: number) => len(x1 - x0, y1 - y0);

/** Squared distance between two points. */
export const dist2 = (x0: number, y0: number, x1: number, y1: number) => (x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0);

// sin on [-π/4, π/4] and cos on [-π/4, π/4] by Taylor series up to x^15 / x^14 (error far below 1e-15 there).
function sinCore(x: number): number {
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 * (1 / 6227020800 + x2 * (-1 / 1307674368000))))))));
}
function cosCore(x: number): number {
  const x2 = x * x;
  return 1 + x2 * (-1 / 2 + x2 * (1 / 24 + x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 * (1 / 479001600 + x2 * (-1 / 87178291200)))))));
}

/** Splits x into k quarter turns plus a remainder r in [-π/4, π/4]. */
function reduce(x: number): [number, number] {
  const k = Math.round(x / (PI / 2));
  // two-part π/2 keeps the remainder accurate for the angles the game uses (|x| up to a few hundred)
  const r = x - k * 1.5707963267948966 - k * 6.123233995736766e-17;
  return [((k % 4) + 4) % 4, r];
}

export function sin(x: number): number {
  const [q, r] = reduce(x);
  return q === 0 ? sinCore(r) : q === 1 ? cosCore(r) : q === 2 ? -sinCore(r) : -cosCore(r);
}

export function cos(x: number): number {
  const [q, r] = reduce(x);
  return q === 0 ? cosCore(r) : q === 1 ? -sinCore(r) : q === 2 ? -cosCore(r) : sinCore(r);
}

/** atan, deterministic: |x| > 1 folds to π/2 − atan(1/x); then three half-angle steps bring it under tan(π/32),
 *  where the series to x^15 is exact to far below 1e-15. */
export function atan(x: number): number {
  if (x > 1) return PI / 2 - atan(1 / x);
  if (x < -1) return -PI / 2 - atan(1 / x);
  for (let k = 0; k < 3; k++) x = x / (1 + Math.sqrt(1 + x * x));
  const x2 = x * x;
  const s = x * (1 + x2 * (-1 / 3 + x2 * (1 / 5 + x2 * (-1 / 7 + x2 * (1 / 9 + x2 * (-1 / 11 + x2 * (1 / 13 + x2 * (-1 / 15))))))));
  return 8 * s;
}

/** atan2, deterministic (see atan). */
export function atan2(y: number, x: number): number {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
  return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : 0;
}

/** asin, deterministic, for |x| ≤ 1. */
export const asin = (x: number) => atan2(x, Math.sqrt(Math.max(0, 1 - x * x)));
