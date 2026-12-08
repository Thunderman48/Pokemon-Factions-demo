// Fit check for iPad screens (owner, 2026-12-08: the iPad screen was cut off in landscape).
// At iPad landscape sizes, including the smaller areas Safari leaves under its tab and address bars, and
// with a simulated 20 px home-indicator strip (the --safe-* variables), every visible window, button and the
// console must lie fully inside the screen minus the safe areas. Checks the title, menu, lobby, Settings,
// credits, the game (StarCraft and Party Bar), the sandbox and Dev Mode, and a portrait → landscape turn.
// Usage: node scripts/checks/fit.mjs <url> <out dir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const SIZES = [[1024, 690], [1080, 740], [1180, 750], [1194, 760], [1194, 834], [1366, 1024], [820, 1100]];
const SAFE = { t: 0, r: 0, b: 20, l: 0 };

const b = await chromium.launch();
const fails = [];
const errs = [];

/** Everything visible that must fit: windows, buttons, the console, the sandbox panel. */
const overflow = (p, where) => p.evaluate(([SAFE, where]) => {
  const W = innerWidth, H = innerHeight, bad = [];
  for (const e of document.querySelectorAll('.box, button, .console, .sb-panel, .scr-title .press')) {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    if (!r.width || !r.height || st.visibility === 'hidden' || e.closest('[style*="display: none"]')) continue;
    // inside a scrolling area, only the area itself has to fit (its content scrolls)
    const sc = e.parentElement?.closest('.scr, .settings, .sb-body, .credits-box');
    const box = sc && sc !== e ? sc.getBoundingClientRect() : null;
    const lim = { l: SAFE.l, t: SAFE.t, r: W - SAFE.r, b: H - SAFE.b };
    const tol = 0.5;
    if (box) { if (r.bottom <= box.top || r.top >= box.bottom) continue; }
    if (r.left < lim.l - tol || r.top < lim.t - tol || r.right > lim.r + tol || r.bottom > lim.b + tol)
      bad.push(`${where}: ${e.className || e.tagName} [${Math.round(r.left)},${Math.round(r.top)} → ${Math.round(r.right)},${Math.round(r.bottom)}] in ${W}×${H}`);
  }
  return bad;
}, [SAFE, where]);

const safe = (p) => p.evaluate((S) => { for (const [k, v] of Object.entries(S)) document.documentElement.style.setProperty(`--safe-${k}`, `${v}px`); }, SAFE);

for (const [w, h] of SIZES) {
  const name = `${w}x${h}`;
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: false });
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(`${name}: ${e.message}`));
  // title, menu, lobby, credits, Settings
  await p.goto(url + '?lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady, null, { timeout: 120000 });
  await safe(p);
  await p.waitForTimeout(300);
  fails.push(...await overflow(p, `${name} title`));
  await p.screenshot({ path: `${out}/fit-${name}-title.png` });
  await p.click('.scr-title');
  await p.waitForTimeout(200);
  fails.push(...await overflow(p, `${name} menu`));
  await p.click('.menu-item >> nth=2'); // Sandbox lobby
  await p.waitForTimeout(300);
  fails.push(...await overflow(p, `${name} lobby`));
  await p.screenshot({ path: `${out}/fit-${name}-lobby.png` });
  await p.keyboard.press('Escape');
  await p.click('.menu-item >> nth=4'); // Credits
  await p.waitForTimeout(200);
  fails.push(...await overflow(p, `${name} credits`));
  await p.keyboard.press('Escape');
  await p.click('.menu-item >> nth=3'); // Settings
  await p.waitForTimeout(200);
  fails.push(...await overflow(p, `${name} settings`));
  await p.screenshot({ path: `${out}/fit-${name}-settings.png` });
  await p.keyboard.press('Escape');
  // the game in both layouts, then Sandbox and Dev Mode
  for (const [q, label] of [['?play&layout=sc1', 'game-sc'], ['?play&layout=party', 'game-party'], ['?play&mode=sandbox&layout=sc1', 'sandbox'], ['?play&mode=dev&layout=party', 'dev']]) {
    await p.goto(url + q + '&lang=en');
    await p.waitForFunction(() => window.__gameReady, null, { timeout: 120000 });
    await safe(p);
    await p.evaluate(() => window.dispatchEvent(new Event('resize')));
    await p.waitForTimeout(600);
    fails.push(...await overflow(p, `${name} ${label}`));
    const cv = await p.evaluate(() => { const c = document.querySelector('#game canvas'), g = document.getElementById('game'); return [c.clientWidth, c.clientHeight, g.clientWidth, g.clientHeight]; });
    if (cv[0] !== cv[2] || cv[1] !== cv[3]) fails.push(`${name} ${label}: canvas ${cv[0]}×${cv[1]} vs game area ${cv[2]}×${cv[3]}`);
    await p.screenshot({ path: `${out}/fit-${name}-${label}.png` });
  }
  await c.close();
}

// turning the iPad: portrait → landscape, the canvas and HUD follow
{
  const c = await b.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true });
  const p = await c.newPage();
  await p.goto(url + '?play&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady, null, { timeout: 120000 });
  await safe(p);
  await p.waitForTimeout(400);
  await p.setViewportSize({ width: 1180, height: 750 });
  await p.waitForTimeout(800);
  const cv = await p.evaluate(() => { const c = document.querySelector('#game canvas'); return [c.clientWidth, c.clientHeight, innerWidth, innerHeight]; });
  if (cv[0] !== cv[2] || cv[1] !== cv[3]) fails.push(`rotate: canvas ${cv[0]}×${cv[1]} vs screen ${cv[2]}×${cv[3]}`);
  fails.push(...await overflow(p, 'rotate 1180x750'));
  await c.close();
}

console.log(JSON.stringify({ fails, errs }, null, 1));
await b.close();
