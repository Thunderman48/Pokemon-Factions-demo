// Short animated clips (GIF) of the movement lab's scenes (Dev Mode → LAB; movement programme, owner 2026-12-13),
// for the owner to judge each movement step, before and after. Each scene starts through the lab itself (same
// squads, orders and fixed seed as the LAB buttons); the clock is paused and the match stepped directly, one frame
// every 2 ticks, so a clip shows the same motion whatever the speed of the headless browser. Plays at real speed.
// Usage: node scripts/checks/clips.mjs <url> <out dir> [prefix] [--overlay] [--lab2] [choice=value ...] [scene ...]
//   (--lab2: the scenes as the PATHFINDING tab plays them; lab2Version=1 for version 1)
//   (no scenes: all of them; choice=value sets a Dev Mode / LAB choice first, e.g. bodies=sc2 bodySize=shadow;
//    layers=navmesh,hitboxes shows only those overlay layers)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const overlay = args.includes('--overlay'), lab2 = args.includes('--lab2');
const [url = 'http://localhost:5173/', out = '.', prefix = 'clip', ...rest] = args.filter((a) => a !== '--overlay' && a !== '--lab2');
const choices = rest.filter((a) => a.includes('=')).map((a) => a.split('='));
const only = rest.filter((a) => !a.includes('='));
const ALL = ['walk', 'gap', 'army', 'push', 'v4', 'v4v2', 'v20', 'ranged', 'corner', 'forest', 'sizes', 'charge', 'late', 'retreat', 'shove', 'ambush', 'crowd', 'v40', 'choke', 'cross', 'surround', 'order', 'headon', 'gaps', 'past', 'behind', 'turn', 'line', 'lineA']; // src/dev/labScenes.ts
const scenes = only.length ? only : ALL;
const EVERY = 2;
/** Frames per clip (at 2 ticks a frame): the bigger scenes need longer. */
const FRAMES = { order: 200, choke: 220, cross: 150, surround: 150, army: 110, v20: 110, push: 80, gap: 80, corner: 80, forest: 90, charge: 90, retreat: 150, shove: 150, ambush: 90, crowd: 200, v40: 150, headon: 200, gaps: 220, past: 120, behind: 150, turn: 150, line: 150, lineA: 150 };

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(url + '?play&mode=dev&lang=en');
await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.lab, null, { timeout: 120000 });
mkdirSync(out, { recursive: true });

for (const id of scenes) {
  await p.evaluate(({ id, overlay, choices, lab2 }) => {
    const g = window['pokemon-factions'];
    g.ctx.dmgNumbers = 'off';
    g.ctx.debug.on = overlay;
    for (const [k, v] of choices) {
      // layers=a,b: only these overlay layers; anything else is a Dev Mode / LAB choice
      if (k === 'layers') for (const l of Object.keys(g.ctx.debug.layers)) g.ctx.debug.layers[l] = v.split(',').includes(l);
      else g.setDevChoice(k, v);
    }
    g.lab.run(id, lab2);
    g.lab.paused = true;
  }, { id, overlay, choices, lab2 });
  await p.waitForTimeout(id === scenes[0] ? 3000 : 600); // the first switch to the Lab map paints its art
  const dir = `${out}/${prefix}-${id}-frames`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = FRAMES[id] ?? 60;
  for (let f = 0; f < frames; f++) {
    await p.evaluate(async (n) => { const g = window['pokemon-factions']; for (let k = 0; k < n; k++) { g.match.step(); g.fog.onTick(); } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, EVERY);
    await p.screenshot({ path: `${dir}/f${String(f).padStart(3, '0')}.png`, clip: { x: 160, y: 100, width: 700, height: 440 } });
  }
  const gif = `${out}/${prefix}-${id}.gif`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(20 / EVERY), '-i', `${dir}/f%03d.png`,
    '-vf', 'scale=560:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none', gif]);
  rmSync(dir, { recursive: true, force: true });
  console.log(gif);
}
console.log('errors', JSON.stringify(errs));
await b.close();
