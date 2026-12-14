// Rewrites src/data/bodies.json from the sprites already downloaded (no network). Run: node scripts/body-data.mjs
// Body sizes for collision (owner, 2026-12-13: from the sprites, both measures as a Dev Mode switch). The simulation
// can't read sprites, so for each Pokémon this records:
// - shadow: its PMD shadow size (0 small, 1 medium, 2 large), from the PMD Collab data in the manifest;
// - widthPx: its body width, the opaque-pixel width of the Idle sheet averaged over every frame of all 8 directions;
// - box: its sprite box round the feet in sprite px, measured exactly as the game measures it for clicking and for the
//   Dev Mode hit box (src/sprites/pmd.ts measure: first facing-down frame of Idle and Walk, feet from the Walk shadow
//   marker). It was for the StarCraft II model's "upright sprite box" hit box, removed at the owner's request
//   (2026-12-14); nothing reads it now.
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from './lib/png.mjs';

/** Opaque bounds of a sheet's first frame (alpha > 40), from the frame centre (pmd.ts scan). */
function scan(img, a) {
  let x0 = a.fw, x1 = 0, y0 = a.fh, y1 = 0;
  for (let y = 0; y < a.fh; y++)
    for (let x = 0; x < a.fw; x++)
      if (img.data[(y * img.width + x) * 4 + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0: x0 - a.fw / 2, x1: x1 + 1 - a.fw / 2, y0: y0 - a.fh / 2, y1: y1 + 1 - a.fh / 2 };
}
/** Feet of a sheet's first frame: the shadow marker's centre (pmd.ts markers), else its lowest pixel. */
function footOf(key, a, img) {
  if (!a.shadowFile) return scan(img, a).y1 - 1;
  const sh = readPng(readFileSync(`public/sprites/${key}/${a.shadowFile}`));
  let sy = 0, n = 0;
  for (let y = 0; y < a.fh; y++)
    for (let x = 0; x < a.fw; x++)
      if (sh.data[(y * sh.width + x) * 4 + 3] > 0) { sy += y; n++; }
  return n ? sy / n + 0.5 - a.fh / 2 : scan(img, a).y1 - 1;
}

const manifest = JSON.parse(readFileSync('public/sprites/manifest.json', 'utf8'));
const out = { _source: 'Written by scripts/body-data.mjs from the PMD sprites: PMD shadow size (0–2), the Idle animation\'s average opaque width in sprite px (all frames, all 8 directions), and the sprite box round the feet in sprite px (as the game measures it).' };
for (const [key, e] of Object.entries(manifest)) {
  const a = e.anims.idle;
  if (!a) continue;
  const img = readPng(readFileSync(`public/sprites/${key}/${a.file}`));
  const cols = Math.floor(img.width / a.fw), rows = Math.floor(img.height / a.fh);
  let sum = 0, n = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let x0 = Infinity, x1 = -Infinity;
      for (let y = 0; y < a.fh; y++)
        for (let x = 0; x < a.fw; x++) {
          const k = ((r * a.fh + y) * img.width + c * a.fw + x) * 4;
          if (img.data[k + 3] === 0) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
        }
      if (x1 < x0) continue; // an empty frame (sheet padding)
      sum += x1 - x0 + 1;
      n++;
    }
  const w = e.anims.walk, wImg = readPng(readFileSync(`public/sprites/${key}/${w.file}`));
  const si = scan(img, a), sw = scan(wImg, w), footY = footOf(key, w, wImg);
  const box = { left: Math.min(si.x0, sw.x0), right: Math.max(si.x1, sw.x1), top: Math.min(si.y0, sw.y0) - footY, bottom: Math.max(si.y1, sw.y1) - footY + 2 };
  for (const k of Object.keys(box)) box[k] = Math.round(box[k] * 100) / 100;
  out[key] = { shadow: e.shadow, widthPx: Math.round((sum / n) * 100) / 100, box };
}
writeFileSync('src/data/bodies.json', JSON.stringify(out, null, 2) + '\n');
console.log(out);
