// Painting speed-ups must not change a single pixel: hash of everything the painter produces for the
// hand-made test map and a generated map, recorded before the speed-ups (2026-12-07).
import { describe, expect, test } from 'vitest';
import { bake, type BakeResult } from '../src/render/bake';
import { buildScene } from '../src/sim/scene';
import { buildTestMap } from '../src/sim/testMapGen';

function hashBake(r: BakeResult): string {
  let h = 0x811c9dc5;
  const feed = (a: ArrayLike<number>) => { for (let k = 0; k < a.length; k++) { h ^= a[k]; h = Math.imul(h, 0x01000193); } };
  for (const c of [...r.chunks].sort((a, b) => a.y - b.y || a.x - b.x)) { feed([c.x, c.y, c.w, c.h]); feed(c.data); if (c.water) feed(c.water); }
  feed(r.minimap);
  for (const i of r.instances) feed([i.frame, Math.round(i.px * 16), Math.round(i.py * 16), Math.round(i.key * 1000)]);
  for (const p of r.propPages) feed(p.data);
  // occluders: each piece's pixels, in tile order (independent of how pieces are packed into atlas pages)
  for (const o of occluderPieces(r)) { feed([o.x, o.y, Math.round(o.key * 1000), o.tile, o.w, o.h]); feed(o.data); }
  return (h >>> 0).toString(16);
}

/** Every occluder piece with its own pixels, sorted by tile. Works whether pieces are in one atlas or per chunk. */
export function occluderPieces(r: BakeResult) {
  const out: { x: number; y: number; key: number; tile: number; w: number; h: number; data: number[] }[] = [];
  const list = r.occluders ?? [];
  for (const o of list) {
    const page = r.occPages[o.frame.page];
    const f = o.frame, data: number[] = [];
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const q = ((f.y + y) * page.w + f.x + x) * 4; data.push(page.data[q], page.data[q + 1], page.data[q + 2], page.data[q + 3]); }
    out.push({ x: o.x, y: o.y, key: o.key, tile: o.tile, w: f.w, h: f.h, data });
  }
  return out.sort((a, b) => a.tile - b.tile);
}

describe('painting is unchanged by speed-ups', () => {
  test('hand-made test map', () => {
    expect(hashBake(bake({ pack: 'classic', T: 16, map: buildScene().map.toData() }, () => {}))).toBe(EXPECT_TEST);
  }, 120000);
  test('generated 96 map', () => {
    expect(hashBake(bake({ pack: 'classic', T: 16, map: buildTestMap(96).map.toData() }, () => {}))).toBe(EXPECT_GEN);
  }, 120000);
});
const EXPECT_TEST = 'd622e546';
const EXPECT_GEN = 'b345f922';
