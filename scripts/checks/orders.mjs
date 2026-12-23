// Orders and selection check: control groups, double-click type select, right-drag box attack, hold, patrol;
// (owner, 2026-12-23) Attack then a left drag = box attack, Attack + click = attack-move, Shift queues orders (with
// lines while Shift is held), Space jumps to the newest alert.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play&lang=en&layout=sc1');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 90000 });
await p.waitForTimeout(800);
const r = {};
// three Eevee squads and two enemy Rattata, near the camera
await p.evaluate(() => {
  const pf = window['pokemon-factions'], P = pf.world.map.play;
  pf.ctx.fog.enabled = false;
  const x = P.x0 + 22, y = P.y0 + 52;
  for (const dx of [0, 2, 4]) pf.ctx.issue({ t: 'sbSpawn', species: 'eevee', team: 0, x: x + dx, y });
  pf.ctx.issue({ t: 'sbSpawn', species: 'rattata', team: 1, x: x + 2, y: y + 10 });
  pf.ctx.issue({ t: 'sbSpawn', species: 'rattata', team: 1, x: x + 5, y: y + 10 });
  pf.view.setZoom(2); pf.view.setCenter(x + 2, y + 4);
});
await p.waitForTimeout(600);
const screen = (id) => p.evaluate((id) => { const pf = window['pokemon-factions']; const s = pf.view['memberScreen'](pf.world.squadById.get(id).members[0]); return { x: s.x, y: s.y - 8 }; }, id);
const ids = await p.evaluate(() => { const w = window['pokemon-factions'].world; return { eevees: w.squads.filter((s) => s.species === 'eevee' && s.team === 0).map((s) => s.id), rats: w.squads.slice(-2).map((s) => s.id) }; });
// double-click one Eevee: all Eevee squads on screen
const a = await screen(ids.eevees.at(-1));
await p.mouse.click(a.x, a.y); await p.mouse.click(a.x, a.y);
r.doubleClickSelects = await p.evaluate(() => window['pokemon-factions'].ctx.sel.size);
// Ctrl+1 saves, Escape-less clear, 1 recalls
await p.keyboard.down('Control'); await p.keyboard.press('1'); await p.keyboard.up('Control');
await p.mouse.click(5, 300);
await p.keyboard.press('1');
r.groupRecall = await p.evaluate(() => window['pokemon-factions'].ctx.sel.size);
// right-drag a box around both enemies: box attack
const e1 = await screen(ids.rats[0]), e2 = await screen(ids.rats[1]);
await p.mouse.move(Math.min(e1.x, e2.x) - 40, Math.min(e1.y, e2.y) - 40);
await p.mouse.down({ button: 'right' });
await p.mouse.move(Math.max(e1.x, e2.x) + 40, Math.max(e1.y, e2.y) + 40, { steps: 5 });
await p.screenshot({ path: `${out}/rightdrag.png` });
await p.mouse.up({ button: 'right' });
await p.waitForTimeout(300);
r.boxAttackOrders = await p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.order?.type ?? null), ids.eevees);
const orders = () => p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.order?.type ?? null), ids.eevees);
// A, then a left drag round both enemies: box attack too
await p.keyboard.press('s');
await p.waitForTimeout(150);
await p.keyboard.press('a');
await p.mouse.move(Math.min(e1.x, e2.x) - 40, Math.min(e1.y, e2.y) - 40);
await p.mouse.down();
await p.mouse.move(Math.max(e1.x, e2.x) + 40, Math.max(e1.y, e2.y) + 40, { steps: 5 });
await p.screenshot({ path: `${out}/attack-leftdrag.png` });
await p.mouse.up();
await p.waitForTimeout(300);
r.attackLeftDrag = await orders();
// A + a left click on open ground: attack-move
await p.keyboard.press('s');
await p.keyboard.press('a');
await p.mouse.click(300, 250);
await p.waitForTimeout(300);
r.attackClick = await orders();
// Shift-queue: a right-click, then two Shift + right-clicks; the queued orders show as lines while Shift is held
await p.keyboard.press('s');
await p.mouse.click(320, 260, { button: 'right' });
await p.keyboard.down('Shift');
await p.mouse.click(420, 260, { button: 'right' });
await p.mouse.click(420, 360, { button: 'right' });
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/queue-lines.png` });
await p.keyboard.up('Shift');
r.queued = await p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.queue.length ?? -1), ids.eevees);
// Space: the camera jumps to the newest alert (one made by a hit on an Eevee squad)
await p.evaluate((id) => {
  const pf = window['pokemon-factions'], w = pf.world, sq = w.squadById.get(id);
  w.events.push({ t: 'hit', squadId: id, memberId: sq.members[0].id, x: sq.x, y: sq.y, z: 0, damage: 1, crit: false, attackerId: 0, attackerSpecies: 'rattata', ax: sq.x, ay: sq.y, az: 0, ranged: false });
}, ids.eevees[0]);
await p.waitForTimeout(300);
await p.evaluate(() => { const pf = window['pokemon-factions'], P = pf.world.map.play; pf.view.setCenter(P.x0 + 5, P.y0 + 5); });
await p.keyboard.press('Space');
await p.waitForTimeout(200);
r.spaceJump = await p.evaluate((id) => {
  const pf = window['pokemon-factions'], c = pf.view.getCenter(), a = pf.ctx.alerts.list.at(-1);
  return { alerts: pf.ctx.alerts.list.length, toAlert: a ? Math.hypot(c.x - a.x, c.y - a.y) < 1 : false };
}, ids.eevees[0]);
await p.screenshot({ path: `${out}/alert-ping.png` });
// H holds, P + click patrols
await p.keyboard.press('h');
await p.waitForTimeout(200);
r.hold = await p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.order?.type ?? null), ids.eevees);
await p.keyboard.press('p');
await p.mouse.click(300, 300);
await p.waitForTimeout(200);
r.patrol = await p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.order?.type ?? null), ids.eevees);
// G + click: move only (ignores enemies; owner, 2026-12-08)
await p.keyboard.press('g');
await p.mouse.click(320, 300);
await p.waitForTimeout(200);
r.moveOnly = await p.evaluate((ids) => ids.map((id) => window['pokemon-factions'].world.squadById.get(id)?.order?.type ?? null), ids.eevees);
await p.screenshot({ path: `${out}/groups-sc.png` });
await p.goto(url + '?play&lang=en&layout=party');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 90000 });
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/groups-party.png` });
console.log(JSON.stringify(r), 'errors', errs);
await b.close();
