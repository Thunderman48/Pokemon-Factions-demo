// Runs Settings → Test → BENCHMARK through the real UI on each map size, and prints the results text.
// Usage: node scripts/checks/benchmark.mjs [url] [sizes] [device]   (device: e.g. "iPad (gen 10)", emulated screen only)
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const sizes = (process.argv[3] ?? '64,96,128,192,256').split(',');
const device = process.argv[4];
const b = await chromium.launch({ args: ['--enable-precise-memory-info'] });
const ctxOpts = device ? { ...devices[device] } : { viewport: { width: 1280, height: 800 } };
const page = await (await b.newContext(ctxOpts)).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(url + '?play&lang=en');
await page.waitForFunction(() => window.__gameReady, null, { timeout: 120000 });
for (const n of sizes) {
  const scene = n === '64' ? 'map' : `gen${n}`;
  await page.evaluate((s) => window['pokemon-factions'].switchScene(s), scene);
  await page.waitForFunction((s) => window['pokemon-factions'].view['builtFor'].startsWith(s + ':') && window['pokemon-factions'].view.lastLoadMs > 0, scene, { timeout: 900000, polling: 500 });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__bench = null; });
  await page.click('.debug-btn');
  await page.getByRole('button', { name: 'Run (100 squads)' }).click();
  await page.waitForFunction(() => window.__bench, null, { timeout: 900000, polling: 500 });
  console.log('\n' + await page.$eval('.bench-text', (e) => e.textContent));
  await page.click('.bench-box .btn:last-child');
}
console.log('\nerrors:', errs.length ? errs : 'none');
await b.close();
