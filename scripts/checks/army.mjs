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
  const has = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().some((c) => c.id === 'groupMove' || c.id === 'groupPlace'));
  await p.close();
  return has ? [0, 1] : [null];
})();
for (const opt of options) {
  const p = await page();
  if (opt !== null) {
    await p.click('.sb-panel .tab:nth-child(4)');
    // the group row (round 5–6: Group move, row 5; round 7: Group place, row 6)
    const row = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().findIndex((c) => c.id === 'groupMove' || c.id === 'groupPlace'));
    await p.locator('.sb-dev-row').nth(row).locator('.opt').nth(opt).click();
    await p.waitForTimeout(200);
  }
  const r = await scene(p, { place: army, orders: { 0: { t: 'move', x: AREA.x + 4, y: AREA.y + 4 } }, ticks: 20 * 20, cx: AREA.x + 4, cy: AREA.y + 4, zoom: 1.2 });
  const ids = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().find((c) => c.id === 'groupMove' || c.id === 'groupPlace')?.options ?? []);
  const name = `${out}/${prefix}-move${opt === null ? '' : '-' + ids[opt]}.png`;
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
// round 7 (owner, 2026-12-12: movement remake): each squad shape walking in the open and through a gap, a 6 v 6
// melee clash, and a walker crossing a line of idle allies (push and return). Only when the build has them.
const has7 = await (async () => {
  const p = await page();
  const ok = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().some((c) => c.id === 'shape'));
  await p.close();
  return ok;
})();
const setDev = (p, kv) => p.evaluate(async (kv) => {
  const pf = window['pokemon-factions'], dc = await import('/src/dev/devChoices.ts');
  let seq = 700000;
  for (const [k, v] of kv) {
    const c = dc.devChoices().find((q) => q.sim?.key === k);
    if (c) dc.setDevChoice(c.id, String(v));
    pf.match.schedule({ tick: pf.match.tick, player: 0, seq: seq++, c: { t: 'sbSetDev', key: k, value: v } });
  }
  pf.match.step();
}, kv);
{
  // the 6 v 6 clash (the old build too, for before/after)
  const p = await page();
  const place = [];
  const melee = ['eevee', 'zigzagoon', 'rattata', 'kangaskhan'];
  for (let k = 0; k < 6; k++) { place.push([melee[k % 4], 0, AREA.x - 8 + k * 2.6, AREA.y - 4]); place.push([melee[(k + 1) % 4], 1, AREA.x - 8 + k * 2.6, AREA.y + 3]); }
  const r = await scene(p, { place, tough: true, orders: {}, ticks: 5 * 20, cx: AREA.x - 1.5, cy: AREA.y, zoom: 2 });
  await p.screenshot({ path: `${out}/${prefix}-clash6.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
  console.log('clash6', JSON.stringify(r));
  await p.close();
}
if (has7) {
  for (const shape of ['auto', 'wedge', 'line', 'column', 'loose']) {
    const p = await page();
    await setDev(p, [['shape', shape]]);
    const place = [];
    for (let k = 0; k < 4; k++) place.push([kinds[k % 4], 0, AREA.x - 14, AREA.y - 6 + k * 3]);
    const r = await scene(p, { place, orders: { 0: { t: 'move', x: AREA.x + 10, y: AREA.y - 1 } }, ticks: 3 * 20, cx: AREA.x - 6, cy: AREA.y - 1, zoom: 2 });
    await p.screenshot({ path: `${out}/${prefix}-shape-${shape}.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    console.log(shape, JSON.stringify(r));
    await p.close();
  }
  {
    const p = await page();
    const place = [];
    for (let k = 0; k < 5; k++) place.push(['snorlax', 0, AREA.x - 2, AREA.y - 5 + k * 2]);
    place.push(['eevee', 0, AREA.x - 10, AREA.y - 1]);
    // the walker (last placed) crosses the line; photographed as it passes, then after
    await scene(p, { place, orders: {}, ticks: 1, cx: AREA.x - 2, cy: AREA.y - 1, zoom: 2.2 });
    await p.evaluate(async (A) => {
      const pf = window['pokemon-factions'], w = pf.world, P = w.map.play;
      const walker = w.squads.find((s) => s.species === 'eevee');
      pf.match.schedule({ tick: pf.match.tick, player: 0, seq: 990000, c: { t: 'move', squads: [walker.id], x: P.x0 + A.x + 8, y: P.y0 + A.y - 1 } });
      for (let k = 0; k < 52; k++) pf.match.step();
      await new Promise((r) => setTimeout(r, 500));
    }, AREA);
    await p.screenshot({ path: `${out}/${prefix}-push-during.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    await p.evaluate(async () => { const pf = window['pokemon-factions']; for (let k = 0; k < 120; k++) pf.match.step(); await new Promise((r) => setTimeout(r, 500)); });
    await p.screenshot({ path: `${out}/${prefix}-push-after.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    await p.close();
  }
}
console.log('errors', JSON.stringify(errs));
await b.close();
