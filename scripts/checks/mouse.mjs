// Mouse check: left click selects a squad, right click on an enemy attacks it, right click on ground moves.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 60000 });
await p.waitForTimeout(1000);
const screenOf = (id) => p.evaluate((id) => {
  const pf = window['pokemon-factions'];
  const sq = pf.world.squadById.get(id);
  const s = pf.view['memberScreen'](sq.members[0]);
  return { x: s.x, y: s.y - 8 };
}, id);
const info = await p.evaluate(() => {
  const w = window['pokemon-factions'].world;
  return { mine: w.squads.filter((s) => s.team === 0).map((s) => s.id), theirs: w.squads.filter((s) => s.team === 1).map((s) => s.id) };
});
const me = info.mine[0];
const a = await screenOf(me);
await p.mouse.click(a.x, a.y);
const sel1 = await p.evaluate(() => [...window['pokemon-factions'].ctx.sel.ids]);
// right click the ground a bit to the right
await p.mouse.click(a.x + 120, a.y + 20, { button: 'right' });
await p.waitForTimeout(300);
const order1 = await p.evaluate((id) => window['pokemon-factions'].world.squadById.get(id).order, me);
// move the camera onto an enemy, then right click it
await p.evaluate((id) => { const pf = window['pokemon-factions']; const s = pf.world.squadById.get(id); pf.ctx.fog.enabled = false; pf.view.setCenter(s.x, s.y); }, info.theirs[0]);
await p.waitForTimeout(500);
const e = await screenOf(info.theirs[0]);
await p.mouse.click(e.x, e.y, { button: 'right' });
await p.waitForTimeout(300);
const order2 = await p.evaluate((id) => window['pokemon-factions'].world.squadById.get(id).order, me);
console.log(JSON.stringify({ selected: sel1, expect: me, order1, order2, enemy: info.theirs[0], errors: errs }));
await b.close();
