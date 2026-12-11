// Attack timings for the simulation (it can't read sprites), written to src/data/anim.json from the PMD sheets:
// seconds to the hit frame and the whole animation. Ranged Shoot animations also get the moment and place the
// shot leaves (owner, 2026-12-11: Porygon fires when its lean is at its lowest, from the tip of its face):
// - fireSec: the start of the first frame where the body reaches furthest forward (measured on the sheet);
// - fireFrame: that frame;
// - muzzle: per direction row (PMD order: down, down-right, right, … down-left), the face tip in that frame,
//   in sprite pixels from the frame centre.
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from './png.mjs';

// PMD rows face: down, down-right, right, up-right, up, up-left, left, down-left (screen directions)
const S = Math.SQRT1_2;
const FACING = [[0, 1], [S, S], [1, 0], [S, -S], [0, -1], [-S, -S], [-1, 0], [-S, S]];

/** How far forward the body reaches in one frame of one row, and its tip (average of the front-most pixels). */
function reach(img, a, row, frame) {
  const [ux, uy] = FACING[row];
  const pts = [];
  let best = -Infinity;
  for (let y = 0; y < a.fh; y++)
    for (let x = 0; x < a.fw; x++) {
      const k = ((row * a.fh + y) * img.width + frame * a.fw + x) * 4;
      if (img.data[k + 3] === 0) continue;
      const px = x + 0.5 - a.fw / 2, py = y + 0.5 - a.fh / 2, p = px * ux + py * uy;
      pts.push([px, py, p]);
      if (p > best) best = p;
    }
  // the front edge: pixels within 1.5 px of the furthest one
  let sx = 0, sy = 0, n = 0;
  for (const [px, py, p] of pts) if (p >= best - 1.5) { sx += px; sy += py; n++; }
  return { best, tip: n ? [Math.round((sx / n) * 10) / 10, Math.round((sy / n) * 10) / 10] : [0, 0] };
}

export function writeAnimData(manifest, spritesDir = 'public/sprites', out = 'src/data/anim.json') {
  const anim = { _source: 'Written by scripts/fetch-sprites.mjs (or scripts/anim-data.mjs) from the PMD AnimData and sheets (frame durations are 1/60 s).' };
  const secs = (a, upTo) => a.durations.slice(0, upTo).reduce((x, y) => x + y, 0) / 60;
  for (const [key, e] of Object.entries(manifest)) {
    anim[key] = {};
    for (const name of ['attack', 'shoot']) {
      const a = e.anims[name];
      if (!a) continue;
      const t = { hitSec: secs(a, a.hit ?? 0), totalSec: secs(a, a.durations.length) };
      if (name === 'shoot') {
        const img = readPng(readFileSync(`${spritesDir}/${key}/${a.file}`));
        const rows = Math.round(img.height / a.fh);
        // the frame where the body reaches furthest forward, summed over the rows
        const forward = a.durations.map((_, f) => { let s = 0; for (let r = 0; r < rows; r++) s += reach(img, a, r, f).best; return s; });
        const most = Math.max(...forward);
        const fireFrame = forward.findIndex((s) => s >= most - 0.25 * rows);
        t.fireFrame = fireFrame;
        t.fireSec = secs(a, fireFrame);
        t.muzzle = Array.from({ length: rows }, (_, r) => reach(img, a, r, fireFrame).tip);
      }
      anim[key][name] = t;
    }
  }
  writeFileSync(out, JSON.stringify(anim, null, 2) + '\n');
  return anim;
}
