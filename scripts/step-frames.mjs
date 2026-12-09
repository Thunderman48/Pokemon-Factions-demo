// Walk step frames (owner, 2026-12-08: Pokémon move only on the walk frames where a foot pushes, so they don't slide
// with their feet in the air). Estimated from each Walk sheet: in a walk the body is lowest when the feet are on the
// ground, so the frames where the body sits lowest (averaged over the 8 directions) are the push frames. A walk
// with no bob (e.g. Porygon floats) pushes on every frame. Writes `walk: { durations, push }` into
// src/data/anim.json; the owner checks them in Dev Mode (DEV → Step frames) and can change `push` by hand there.
// Run: node scripts/step-frames.mjs   (also run by scripts/fetch-sprites.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from './lib/png.mjs';

export function stepFrames(spritesDir = 'public/sprites', animFile = 'src/data/anim.json') {
  const manifest = JSON.parse(readFileSync(`${spritesDir}/manifest.json`, 'utf8'));
  const anim = JSON.parse(readFileSync(animFile, 'utf8'));
  const report = {};
  for (const [key, e] of Object.entries(manifest)) {
    const w = e.anims?.walk;
    if (!w) continue;
    const img = readPng(readFileSync(`${spritesDir}/${key}/${w.file}`));
    const cols = w.durations.length, rows = Math.floor(img.height / w.fh);
    // the top of the body in each frame (first row with an opaque pixel), averaged over the directions
    const tops = w.durations.map((_, c) => {
      let sum = 0, n = 0;
      for (let r = 0; r < rows; r++) {
        let top = -1;
        for (let y = 0; y < w.fh && top < 0; y++)
          for (let x = 0; x < w.fw; x++)
            if (img.data[((r * w.fh + y) * img.width + c * w.fw + x) * 4 + 3] > 0) { top = y; break; }
        if (top >= 0) { sum += top; n++; }
      }
      return n ? sum / n : 0;
    });
    const lo = Math.min(...tops), hi = Math.max(...tops);
    // a bob of under half a pixel is no bob: move on every frame
    const push = hi - lo < 0.5 ? tops.map(() => 1) : tops.map((t) => (t >= (lo + hi) / 2 ? 1 : 0));
    anim[key] = { ...(anim[key] ?? {}), walk: { durations: w.durations, push } };
    report[key] = { tops: tops.map((t) => +t.toFixed(2)), push };
  }
  writeFileSync(animFile, JSON.stringify(anim, null, 2) + '\n');
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(stepFrames(), null, 1));
