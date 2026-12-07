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
    const st = v.streamStats();
    return { bakeMs: Math.round(v.lastBakeMs), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, displayObjects: sprites, mapN: pf.world.map.n,
      chunks: st?.cells, chunksOnGpu: st?.hot, gpuChunkMB: st ? Math.round(st.gpuMB) : null, compressedMB: st ? Math.round(st.compressedMB) : null };
  });
  // pan across the middle of the map at the arrow-key speed and count frames with an unloaded chunk on screen
  const pan = await p.evaluate(async () => {
    const pf = window['pokemon-factions'], v = pf.view, P = pf.world.map.play;
    const holes = { frames: 0, holeFrames: 0, maxHot: 0 };
    const steps = 240;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      v.setCenter(P.x0 + (P.x1 - P.x0) * (0.1 + 0.8 * t), P.y0 + (P.y1 - P.y0) * (0.5 + 0.3 * Math.sin(t * 6.28)));
      await new Promise((r) => requestAnimationFrame(r));
      const st = v.streamStats();
      const r = v['viewRect']();
      const missing = v['stream']['cells'].some((c) => c.chunk && c.state !== 'hot' && c.x < r.x1 && c.x + c.w > r.x0 && c.y < r.y1 && c.y + c.h > r.y0);
      holes.frames++; if (missing) holes.holeFrames++;
      holes.maxHot = Math.max(holes.maxHot, st.hot);
    }
    return holes;
  });
  Object.assign(info, { panFrames: pan.frames, panFramesWithHole: pan.holeFrames, maxChunksOnGpu: pan.maxHot });
  await p.screenshot({ path: `${out}/big-${n}.png` });
  rows.push({ size: n, wallMs: wall, ...info });
  console.log(JSON.stringify(rows[rows.length - 1]));
}
console.log('errors:', errs.length ? errs : 'none');
await b.close();
