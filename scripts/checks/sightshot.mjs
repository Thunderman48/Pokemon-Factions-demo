// Sight at a cliff (owner, 2026-12-11): one squad below a cliff and one on top of it, with fog of war on, far
// from everything else the player sees. Writes sight-below.png and sight-above.png.
// Usage: node scripts/checks/sightshot.mjs <url> <out dir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const errs = [];
for (const where of ['below', 'above']) {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
  await p.waitForTimeout(400);
  const r = await p.evaluate(async (where) => {
    const pf = window['pokemon-factions'], w = pf.world, map = w.map, P = map.play, n = map.n;
    const mine = (x, y, d) => w.squads.some((s) => s.team === 0 && Math.hypot(s.x - x, s.y - y) < d) || map.buildings.some((q) => q.team === 0 && Math.hypot(q.x - x, q.y - y) < d);
    // a low tile right under a long cliff (level 0 next to level 1, no ramp near), far from the player's things
    for (let j = P.y0 + 4; j < P.y1 - 4; j++)
      for (let i = P.x0 + 4; i < P.x1 - 4; i++) {
        const L = (a, b) => map.level[map.idx(a, b)], R = (a, b) => map.ramp[map.idx(a, b)] >= 0;
        if (L(i, j) !== 0 || L(i + 1, j) !== 1 || !map.walkable(i, j) || !map.walkable(i + 3, j) || L(i + 3, j) !== 1) continue;
        let ok = true;
        for (let b = -6; b <= 6 && ok; b++) for (let a = -6; a <= 6; a++) if (R(i + a, j + b)) { ok = false; break; }
        if (!ok || mine(i, j, 22)) continue;
        const [x, y] = where === 'below' ? [i - 1.5, j + 0.5] : [i + 3.5, j + 0.5];
        pf.ctx.issue({ t: 'sbSpawn', species: 'eevee', team: 0, x, y });
        await new Promise((r) => setTimeout(r, 400));
        pf.view.setZoom(2); pf.view.setCenter(i + 1, j);
        await new Promise((r) => setTimeout(r, 600));
        return { i, j };
      }
    return null;
  }, where);
  await p.screenshot({ path: `${out}/sight-${where}.png`, clip: { x: 160, y: 40, width: 700, height: 520 } });
  console.log(where, JSON.stringify(r));
  await p.close();
}
console.log('errors', JSON.stringify(errs));
await b.close();
