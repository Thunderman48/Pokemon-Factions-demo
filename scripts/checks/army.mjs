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
    await p.locator('.sb-dev-row').nth(4).locator('.opt').nth(opt).click();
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
// round 6 (owner, 2026-12-12): duel versions, cohesion versions, a forest crossing and a cliff corner. Only when the
// build has them.
const has6 = await (async () => {
  const p = await page();
  const ok = await p.evaluate(async () => (await import('/src/dev/devChoices.ts')).devChoices().some((c) => c.id === 'duelStyle'));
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
if (has6) {
  for (const style of ['front', 'line', 'free', 'circle', 'light']) {
    const p = await page();
    await setDev(p, [['duelStyle', style]]);
    const place = [];
    for (let k = 0; k < 3; k++) { place.push(['eevee', 0, AREA.x - 4 + k * 3, AREA.y - 3]); place.push(['rattata', 1, AREA.x - 4 + k * 3, AREA.y + 3]); }
    const r = await scene(p, { place, tough: true, orders: {}, ticks: 4 * 20, cx: AREA.x - 1, cy: AREA.y, zoom: 2.4 });
    const name = `${out}/${prefix}-duel-${style}.png`;
    await p.screenshot({ path: name, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    console.log(name, JSON.stringify(r));
    await p.close();
  }
  for (const cohesion of ['formation', 'area', 'herd']) {
    const p = await page();
    await setDev(p, [['cohesion', cohesion]]);
    const place = [];
    for (let k = 0; k < 6; k++) place.push([kinds[k % 4], 0, AREA.x - 12 + (k % 3) * 2, AREA.y - 2 + Math.floor(k / 3) * 2]);
    const r = await scene(p, { place, orders: { 0: { t: 'move', x: AREA.x + 8, y: AREA.y } }, ticks: 2 * 20, cx: AREA.x - 6, cy: AREA.y, zoom: 2.2 });
    await p.screenshot({ path: `${out}/${prefix}-cohesion-${cohesion}-walk.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    await p.evaluate(async () => { const pf = window['pokemon-factions']; for (let k = 0; k < 160; k++) pf.match.step(); pf.view.setCenter(pf.world.map.play.x0 + 32, pf.world.map.play.y0 + 58); await new Promise((r) => setTimeout(r, 500)); });
    await p.screenshot({ path: `${out}/${prefix}-cohesion-${cohesion}-stop.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    console.log(cohesion, JSON.stringify(r));
    await p.close();
  }
  // a squad walking through a forest and one rounding a cut cliff corner (found on the test map)
  {
    const p = await page();
    const r = await p.evaluate(async () => {
      const pf = window['pokemon-factions'], w = pf.world, m = w.map, P = m.play;
      for (const s of [...w.squads]) w.damage(s, 1e9, 0, s.x, s.y);
      let forest = null, corner = null;
      for (let j = P.y0 + 4; j < P.y1 - 4 && !forest; j++) for (let i = P.x0 + 4; i < P.x1 - 8 && !forest; i++) {
        let n = 0; for (let b = -1; b <= 1; b++) for (let a = 0; a < 4; a++) if (m.isTree(i + a, j + b)) n++;
        if (n >= 9 && m.walkable(i - 3, j) && m.walkable(i + 6, j) && !m.isTree(i - 3, j)) forest = [i, j];
      }
      for (let j = P.y0 + 3; j < P.y1 - 3 && !corner; j++) for (let i = P.x0 + 3; i < P.x1 - 3 && !corner; i++) if (m.cliffCut(i, j)) corner = [i, j, m.cliffCut(i, j)];
      return { forest, corner };
    });
    console.log('found', JSON.stringify(r));
    if (r.forest) {
      const [i, j] = r.forest, P = await p.evaluate(() => window['pokemon-factions'].world.map.play);
      await scene(p, { place: [['zigzagoon', 0, i - 3 - P.x0, j - P.y0], ['eevee', 0, i - 3 - P.x0, j + 1.5 - P.y0]], orders: { 0: { t: 'move', x: i + 7 - P.x0, y: j - P.y0 } }, ticks: 3 * 20, cx: i + 1.5 - P.x0, cy: j - P.y0, zoom: 2.4 });
      await p.screenshot({ path: `${out}/${prefix}-forest.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    }
    if (r.corner) {
      const [i, j, c] = r.corner, P = await p.evaluate(() => window['pokemon-factions'].world.map.play);
      // the cut corner's low neighbours: from one to the other, across the triangle
      const d = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]][c];
      await scene(p, { place: [['zigzagoon', 0, i + d[0] + 0.5 - P.x0, j + 0.5 - P.y0 + d[1] * 2]], orders: { 0: { t: 'move', x: i + 0.5 + d[0] * 2 - P.x0, y: j + d[1] + 0.5 - P.y0 } }, ticks: 2 * 20, cx: i + 0.5 - P.x0, cy: j + 0.5 - P.y0, zoom: 3 });
      await p.screenshot({ path: `${out}/${prefix}-corner.png`, clip: { x: 0, y: 40, width: 1020, height: 560 } });
    }
    await p.close();
  }
}
console.log('errors', JSON.stringify(errs));
await b.close();
