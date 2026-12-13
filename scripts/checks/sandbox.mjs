// Sandbox and Dev Mode check: title Dev button, docked panel, place / heal / damage / blast tools, side switch,
// resources and tier, Reset, the DEV and LAB tabs, and the panel in Korean. Screenshots go to the output folder.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const r = {};
const pf = (fn, arg) => p.evaluate(fn, arg);
// the title screen's Dev button opens Dev Mode
await p.goto(url + '?lang=en&layout=sc1');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 90000 });
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/sb-title.png` });
await p.click('.dev-btn');
await p.waitForTimeout(800);
r.mode = await pf(() => window['pokemon-factions'].ctx.mode);
r.tabs = await pf(() => [...document.querySelectorAll('.sb-panel .tab')].map((t) => t.textContent));
r.canvasWidth = await pf(() => document.querySelector('#game canvas').clientWidth);
await pf(() => { window['pokemon-factions'].ctx.fog.enabled = false; });
await p.screenshot({ path: `${out}/sb-units.png` });
// place two Porygon squads for you, then switch to Enemy and place a Rattata
const count = () => pf(() => window['pokemon-factions'].world.squads.map((s) => `${s.team}:${s.species}`));
const before = (await count()).length;
await p.click('.sb-mon[title="Porygon"]');
const W = r.canvasWidth;
// far apart, so a click on one squad never lands on the other
await p.mouse.click(W / 2 - 160, 330);
await p.mouse.click(W / 2 + 40, 330);
await p.mouse.click(W / 2 + 20, 600, { button: 'right' }); // stops the tool
await p.waitForTimeout(300);
r.placed = (await count()).slice(before);
r.toolOff = await pf(() => !document.body.classList.contains('tooling'));
await p.click('.sb-panel .row .opt:nth-of-type(2)'); // Enemy
r.localTeam = await pf(() => window['pokemon-factions'].ctx.localTeam);
await p.click('.sb-mon[title="Rattata"]');
await p.mouse.click(W / 2 - 40, 90); // far enough that the Porygon don't start a fight before the tools are tried
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
r.placedEnemy = (await count()).slice(before + 2);
await p.click('.sb-panel .row .opt:nth-of-type(1)'); // back to You
// tools: damage 25% a Porygon squad, heal it back, blast
await p.click('.sb-panel .tab:nth-child(3)');
await p.screenshot({ path: `${out}/sb-tools.png` });
const target = await pf(() => { const v = window['pokemon-factions']; const w = v.world; const s = w.squads.filter((q) => q.species === 'porygon').at(-1); const m = v.view['memberScreen'](s.members[0]); return { id: s.id, x: m.x, y: m.y - 8 }; });
// the squad may be walking toward the enemy, so its position is read again right before each click
const at = () => pf((id) => { const v = window['pokemon-factions']; const m = v.view['memberScreen'](v.world.squadById.get(id).members[0]); return { x: m.x, y: m.y - 8 }; }, target.id);
const clickTarget = async (dy = 0) => { const q = await at(); await p.mouse.click(q.x, q.y + dy); };
const hpOf = () => pf((id) => window['pokemon-factions'].world.squadById.get(id)?.hp, target.id);
// the k-th option of the row-th row (both from 1) on the open panel page
const toolBtn = (row, k) => p.locator('.sb-page:visible .row').nth(row - 1).locator('.opt').nth(k - 1).click();
await toolBtn(2, 1); // damage 25%
await clickTarget();
await p.waitForTimeout(200);
r.afterDamage = await hpOf();
await toolBtn(1, 2); // heal 100%
await clickTarget();
await p.waitForTimeout(200);
r.afterHeal = await hpOf();
await toolBtn(3, 1); // blast
await clickTarget(8);
await p.waitForTimeout(150);
await p.screenshot({ path: `${out}/sb-blast.png` });
r.afterBlast = await hpOf();
await p.keyboard.press('Escape');
// players: resources and tier
await p.click('.sb-panel .tab:nth-child(2)');
await p.fill('.sb-num >> nth=0', '250');
await p.press('.sb-num >> nth=0', 'Enter');
await p.locator('.sb-num >> nth=0').blur();
await toolBtn(2, 3); // your tier 3
await p.waitForTimeout(1500);
r.res = await pf(() => window['pokemon-factions'].world.teams[0].res);
r.tier = await pf(() => [window['pokemon-factions'].world.teams[0].tier, window['pokemon-factions'].ctx.tier]);
r.hudBerries = await pf(() => document.querySelector('.resources .res-val').textContent);
await p.screenshot({ path: `${out}/sb-players.png` });
// DEV tab
await p.click('.sb-panel .tab:nth-child(4)');
await toolBtn(4, 4); // squad sizes: all 20
await toolBtn(3, 2); // revive wait 2 s
await toolBtn(5, 1); // tree walk speed 50%
await p.waitForTimeout(400);
r.devSim = await pf(() => ({ ...window['pokemon-factions'].world.dev, biggest: Math.max(...window['pokemon-factions'].world.squads.map((s) => s.slots.length)) }));
await p.screenshot({ path: `${out}/sb-dev.png` });
// LAB tab (the movement lab): a scene on the Lab map takes the Dev Mode choices (all 20) and shows the lab bar
await p.click('.sb-panel .tab:nth-child(5)');
await p.click('.lab-scenes .opt >> nth=0');
await p.waitForTimeout(2500);
r.lab = await pf(() => { const g = window['pokemon-factions']; return { scene: g.ctx.scene, lab: g.lab.scene, size: g.world.squads[0]?.slots.length, bar: !!document.querySelector('.lab-bar')?.offsetParent }; });
await p.screenshot({ path: `${out}/sb-lab.png` });
await pf(() => window['pokemon-factions'].switchScene('map'));
await p.waitForTimeout(1500);
// Reset
await p.click('.sb-panel .tab:nth-child(3)');
await toolBtn(6, 1);
await p.waitForTimeout(300);
r.afterReset = { squads: (await count()).length, before, tier: await pf(() => window['pokemon-factions'].world.teams[0].tier) };
// quit to title removes the panel
await p.click('.menu-btn');
await p.locator('.settings .win-foot .btn').first().click(); // Quit to title
await p.waitForTimeout(300);
r.dockedOnQuit = await pf(() => document.body.classList.contains('docked'));
r.panelOnQuit = await pf(() => !!document.querySelector('.sb-panel'));
// Korean, normal sandbox (no DEV tab)
await p.goto(url + '?play&mode=sandbox&lang=ko&layout=party');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 90000 });
await p.waitForTimeout(800);
r.sandboxTabs = await pf(() => [...document.querySelectorAll('.sb-panel .tab')].map((t) => t.textContent));
await p.screenshot({ path: `${out}/sb-ko-party.png` });
console.log(JSON.stringify(r), 'errors', errs);
await b.close();
