// Movement lab check (Dev Mode → LAB; owner 2026-12-13): every scene starts, pause stops the clock, step runs one
// tick, the speeds slow the clock, restart replays a scene exactly, and every overlay layer draws without errors.
// Usage: node scripts/checks/lab.mjs <url> <out dir>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [], fails = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play&mode=dev&lang=en');
await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
const pf = (fn, arg) => p.evaluate(fn, arg);
const state = () => pf(() => { const w = window['pokemon-factions'].world; return { tick: w.tick, pos: w.members.map((m) => [m.id, m.x, m.y]) }; });
const runTo = (tick) => pf(async (t) => {
  const g = window['pokemon-factions'];
  g.lab.paused = true;
  while (g.match.tick < t) g.match.step();
}, tick);

await p.click('.sb-panel .tab:has-text("LAB")');
const scenes = await p.$$eval('.lab-scenes .opt', (bs) => bs.map((x) => x.textContent));
if (scenes.length !== 10) fails.push(`scenes: ${scenes.length}`);
if (await p.isVisible('.lab-bar')) fails.push('bar shows before the lab is used');
await p.click('.lab-overlay .opt >> nth=0');

for (let k = 0; k < scenes.length; k++) {
  await p.click(`.lab-scenes .opt >> nth=${k}`);
  await p.waitForFunction(() => window['pokemon-factions'].ctx.scene === 'lab');
  const id = await pf(() => window['pokemon-factions'].lab.scene);
  if (!(await p.isVisible('.lab-bar'))) fails.push(`${id}: bar hidden`);
  const sq = await pf(() => window['pokemon-factions'].world.squads.length);
  if (!sq) fails.push(`${id}: no squads`);
  // restart replays the scene exactly: positions at tick 120 match
  await runTo(120);
  const a = await state();
  await p.click('.lab-restart');
  await runTo(120);
  const b2 = await state();
  if (JSON.stringify(a) !== JSON.stringify(b2)) fails.push(`${id}: restart differs`);
  await pf(() => { window['pokemon-factions'].lab.paused = false; });
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${out}/lab-${id}.png` });
}

// pause: the clock stops; step: one tick; speed ×0.25: about a quarter of the ticks
await p.click('.lab-scenes .opt >> nth=0');
await pf(() => { window['pokemon-factions'].lab.paused = false; });
await p.click('.lab-pause'); // pause
const t0 = (await state()).tick;
await p.waitForTimeout(600);
const t1 = (await state()).tick;
if (t1 !== t0) fails.push(`pause: ${t0} → ${t1}`);
await p.click('.lab-step');
const t2 = (await state()).tick;
await p.waitForTimeout(100);
if ((await state()).tick !== t1 + 1 && t2 !== t1 + 1) fails.push(`step: ${t1} → ${(await state()).tick}`);
await p.click('.lab-pause'); // play
await p.click('.lab-speed >> nth=0'); // ×0.25
const s0 = (await state()).tick;
await p.waitForTimeout(2000);
const slow = (await state()).tick - s0;
await p.click('.lab-speed >> nth=2'); // ×1
const s1 = (await state()).tick;
await p.waitForTimeout(2000);
const full = (await state()).tick - s1;
if (!(slow > 0 && slow < full * 0.4)) fails.push(`speed: ×0.25 ran ${slow} ticks, ×1 ran ${full}`);

// each overlay layer alone, on the 4 v 4 clash
await p.click('.lab-scenes .opt >> nth=4');
await p.waitForTimeout(2500);
const layers = await p.$$eval('.lab-layers .opt', (bs) => bs.length);
for (let k = 0; k < layers; k++) await p.click(`.lab-layers .opt >> nth=${k}`); // all off
for (let k = 0; k < layers; k++) {
  await p.click(`.lab-layers .opt >> nth=${k}`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/layer-${k}.png`, clip: { x: 300, y: 200, width: 420, height: 300 } });
  await p.click(`.lab-layers .opt >> nth=${k}`);
}
for (let k = 0; k < layers; k++) await p.click(`.lab-layers .opt >> nth=${k}`); // all on again
await p.click('.lab-overlay .opt >> nth=1'); // overlay off: nothing recorded
await p.waitForTimeout(300);
if (await pf(() => window['pokemon-factions'].world.debug.size)) fails.push('overlay off still records');
await p.screenshot({ path: `${out}/bar.png`, clip: { x: 340, y: 50, width: 340, height: 44 } });

console.log(JSON.stringify({ scenes, slow, full, fails, errs }, null, 1));
await b.close();
process.exit(fails.length || errs.length ? 1 : 0);
