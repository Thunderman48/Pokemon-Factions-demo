// Big-map check: switch to each generated test map, wait for the art, and report how long painting took,
// JS memory (Chrome only), sprite counts and console errors. Usage: node scripts/checks/bigmap.mjs [url] [outDir] [sizes]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const sizes = (process.argv[4] ?? '96,128,192,256').split(',');
const b = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 120000 });
await p.waitForTimeout(1000);
const rows = [];
for (const n of sizes) {
  const t0 = Date.now();
  await p.evaluate((n) => window['pokemon-factions'].switchScene(n === '64' ? 'map' : `gen${n}`), n);
  try {
    await p.waitForFunction((n) => { const v = window['pokemon-factions'].view; return v['builtFor']?.startsWith(n === '64' ? 'map:' : `gen${n}:`) && !document.querySelector('#hud .status:not([style*="none"])'); }, n, { timeout: 600000, polling: 500 });
  } catch (e) { errs.push(`timeout ${n}`); }
  const wall = Date.now() - t0;
  await p.waitForTimeout(1500);
  const info = await p.evaluate(() => {
    const pf = window['pokemon-factions'];
    if (window.gc) window.gc();
    const v = pf.view;
    let sprites = 0; const walk = (o) => { sprites++; for (const c of o.children ?? []) walk(c); }; walk(v.app.stage);
    return { bakeMs: Math.round(v.lastBakeMs), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, displayObjects: sprites, mapN: pf.world.map.n };
  });
  await p.screenshot({ path: `${out}/big-${n}.png` });
  rows.push({ size: n, wallMs: wall, ...info });
  console.log(JSON.stringify(rows[rows.length - 1]));
}
console.log('errors:', errs.length ? errs : 'none');
await b.close();
