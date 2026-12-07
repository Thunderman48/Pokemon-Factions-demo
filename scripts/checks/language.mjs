// Language check: switch English → Korean → English in a running match from Settings → Display.
// The HUD and menus must change language, the match must keep running, and there must be no console errors.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?lang=en&play');
await p.waitForFunction(() => window.__gameReady, null, { timeout: 90000 });
await p.waitForTimeout(800);
const state = () => p.evaluate(() => ({
  tick: window['pokemon-factions'].world.tick,
  lang: document.documentElement.lang,
  menu: document.querySelector('.menu-btn')?.textContent,
  noSel: document.querySelector('.sel-empty')?.textContent,
  huds: document.querySelectorAll('#hud .console').length,
  modals: document.querySelectorAll('.modal').length,
}));
const a = await state();
await p.click('.menu-btn');
await p.waitForTimeout(300);
await p.getByRole('button', { name: '한국어' }).click();
await p.waitForTimeout(800);
const b1 = await state();
await p.screenshot({ path: `${out}/lang-ko.png` });
await p.getByRole('button', { name: 'English' }).click();
await p.waitForTimeout(800);
const c = await state();
console.log(JSON.stringify({ english: a, korean: b1, backToEnglish: c, settingsStillOpen: await p.evaluate(() => document.querySelector('.modal').style.display), errors: errs }, null, 1));
await b.close();
