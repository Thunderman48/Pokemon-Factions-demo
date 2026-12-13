// Rewrites src/data/bodies.json from the sprites already downloaded (no network). Run: node scripts/body-data.mjs
// Body sizes for collision (owner, 2026-12-13: from the sprites, both measures as a Dev Mode switch). The simulation
// can't read sprites, so for each Pokémon this records:
// - shadow: its PMD shadow size (0 small, 1 medium, 2 large), from the PMD Collab data in the manifest;
// - widthPx: its body width, the opaque-pixel width of the Idle sheet averaged over every frame of all 8 directions.
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from './lib/png.mjs';

const manifest = JSON.parse(readFileSync('public/sprites/manifest.json', 'utf8'));
const out = { _source: 'Written by scripts/body-data.mjs from the PMD sprites: PMD shadow size (0–2) and the Idle animation\'s average opaque width in sprite px (all frames, all 8 directions).' };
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
  out[key] = { shadow: e.shadow, widthPx: Math.round((sum / n) * 100) / 100 };
}
writeFileSync('src/data/bodies.json', JSON.stringify(out, null, 2) + '\n');
console.log(out);
