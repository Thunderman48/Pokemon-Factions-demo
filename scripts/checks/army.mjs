// Army movement (owner, 2026-12-11): photographs a 40-squad army after a group move, for each group-move option
// the build has, and a 20 v 20 melee clash. The match is stepped directly (ticks, not real time), so the result
// doesn't depend on the frame rate of a headless browser.
// Usage: node scripts/checks/army.mjs <url> <out dir> [prefix]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const prefix = process.argv[4] ?? 'army';
const b = await chromium.launch();
const errs = [];
const page = async () => {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
  await p.waitForTimeout(400);
  await p.evaluate(() => { const pf = window['pokemon-factions']; pf.ctx.fog.enabled = false; pf.ctx.dmgNumbers = 'off'; });
  return p;
};
/** Clears the map, places squads (list of [species, team, x, y] in play-area tiles), steps `ticks` after the
 *  orders, and centres the camera on (cx, cy). Returns how many squads and members there are. */
const scene = (p, spec) => p.evaluate(async (spec) => {
  const pf = window['pokemon-factions'], w = pf.world, P = w.map.play;
  for (const s of [...w.squads]) w.damage(s, 1e9, 0, s.x, s.y);
  const before = new Set(w.squads.map((s) => s.id));
  for (const [sp, team, x, y] of spec.place) pf.match.schedule({ tick: pf.match.tick, player: team, seq: 800000 + Math.round(x * 100 + y), c: { t: 'sbSpawn', species: sp, team, x: P.x0 + x, y: P.y0 + y } });
  pf.match.step();
  const made = w.squads.filter((s) => !before.has(s.id));
  for (const s of made) if (spec.tough) s.hp = s.maxHp = 1e6;
  for (let k = 0; k < 20; k++) pf.match.step();
  let seq = 900000;
  for (const team of [0, 1]) {
    const ids = made.filter((s) => s.team === team).map((s) => s.id);
    const o = spec.orders[team];
    if (ids.length && o) pf.match.schedule({ tick: pf.match.tick, player: team, seq: seq++, c: { ...o, squads: ids, x: P.x0 + o.x, y: P.y0 + o.y } });
  }
  for (let k = 0; k < spec.ticks; k++) pf.match.step();
  pf.view.setZoom(spec.zoom ?? 1.4); pf.view.setCenter(P.x0 + spec.cx, P.y0 + spec.cy);
  await new Promise((r) => setTimeout(r, 600));
  return { squads: made.length, members: made.reduce((n, s) => n + s.members.length, 0) };
}, spec);
// a flat open area of the test map (play-area tiles)
const AREA = { x: 24, y: 58 };
const kinds = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan', 'porygon'];
const army = [];
for (let k = 0; k < 40; k++) army.push([kinds[k % 5], 0, AREA.x - 12 + (k % 8) * 1.2, AREA.y - 10 + Math.floor(k / 8) * 1.2]);
const options = await (async () => {
  const p = await page();
  const has = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().some((c) => c.id === 'groupMove'));
  await p.close();
  return has ? [0, 1] : [null];
})();
for (const opt of options) {
  const p = await page();
  if (opt !== null) {
    await p.click('.sb-panel .tab:nth-child(4)');
    await p.locator('.sb-dev-row').nth(5).locator('.opt').nth(opt).click();
    await p.waitForTimeout(200);
  }
  const r = await scene(p, { place: army, orders: { 0: { t: 'move', x: AREA.x + 4, y: AREA.y + 4 } }, ticks: 20 * 20, cx: AREA.x + 4, cy: AREA.y + 4, zoom: 1.2 });
  const name = `${out}/${prefix}-move${opt === null ? '' : opt === 0 ? '-sc2' : '-coh'}.png`;
  await p.screenshot({ path: name, clip: { x: 0, y: 40, width: 1020, height: 560 } });
  console.log(name, JSON.stringify(r));
  await p.close();
}
// a 20 v 20 melee clash, 4 s in
{
  const p = await page();
  const place = [];
  const melee = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan'];
  for (let k = 0; k < 20; k++) {
    place.push([melee[k % 4], 0, AREA.x - 10 + (k % 10) * 2.2, AREA.y - 6 + Math.floor(k / 10) * 2.2]);
    place.push([melee[(k + 1) % 4], 1, AREA.x - 10 + (k % 10) * 2.2, AREA.y + 6 + Math.floor(k / 10) * 2.2]);
  }
  const r = await scene(p, { place, tough: true, orders: { 0: { t: 'attackMove', x: AREA.x, y: AREA.y + 8 }, 1: { t: 'attackMove', x: AREA.x, y: AREA.y - 4 } }, ticks: 7 * 20, cx: AREA.x, cy: AREA.y + 1, zoom: 1.6 });
  const name = `${out}/${prefix}-clash.png`;
  await p.screenshot({ path: name, clip: { x: 0, y: 40, width: 1020, height: 560 } });
  console.log(name, JSON.stringify(r));
  await p.close();
}
console.log('errors', JSON.stringify(errs));
await b.close();
