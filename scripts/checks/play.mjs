// Quick play check: open the game (?play), select a squad, order a move, watch it arrive. No console errors allowed.
// Run with the dev server up: node scripts/checks/play.mjs [url] [outDir]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // the machine's Playwright (not a project dependency)
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 60000 });
await p.waitForTimeout(1500);
const g = () => p.evaluate(() => {
  const pf = window['pokemon-factions'];
  const w = pf.world;
  const s = w.squads[0];
  return { tick: w.tick, squad: { id: s.id, x: +s.x.toFixed(2), y: +s.y.toFixed(2), order: s.order?.type ?? null }, sel: [...pf.ctx.sel.ids] };
});
const before = await g();
// select the first player squad and move it, through the real input path
await p.evaluate(() => { const pf = window['pokemon-factions']; const s = pf.world.squads[0]; pf.ctx.sel.set([s]); });
const target = await p.evaluate(() => { const pf = window['pokemon-factions']; const s = pf.world.squads[0]; return { x: s.x + 4, y: s.y - 3 }; });
await p.evaluate((t) => window['pokemon-factions'].ctx.issue({ t: 'move', squads: [...window['pokemon-factions'].ctx.sel.ids], x: t.x, y: t.y }), target);
await p.waitForTimeout(2500);
const after = await g();
await p.screenshot({ path: `${out}/play.png` });
console.log(JSON.stringify({ before, after, errors: errs }, null, 1));
await b.close();
