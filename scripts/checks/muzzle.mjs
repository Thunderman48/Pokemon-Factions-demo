// Porygon's beam start (owner, 2026-12-11): it fires at the bottom of its lean, from the tip of its face. Films
// one shot in each of the 8 directions at high zoom, in slow motion, and writes a contact sheet.
// Usage: node scripts/checks/muzzle.mjs <url> <out dir>
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
await p.waitForTimeout(400);
await p.evaluate(() => {
  const pf = window['pokemon-factions'];
  pf.ctx.fog.enabled = false; pf.ctx.dmgNumbers = 'off';
  pf.view.setZoom(4);
  const fx = pf.view.combat, handle = fx.handle.bind(fx);
  window.__beam = 0;
  fx.handle = (e, ...rest) => { if (e.t === 'beam') window.__beam = performance.now(); return handle(e, ...rest); };
});
// a flat open spot near the map's start
const spot = await p.evaluate(() => {
  const w = window['pokemon-factions'].world, map = w.map, P = map.play;
  for (let r = 0; r < 40; r++)
    for (let j = Math.floor((P.y0 + P.y1) / 2) - r; j <= Math.floor((P.y0 + P.y1) / 2) + r; j++)
      for (let i = Math.floor((P.x0 + P.x1) / 2) - r; i <= Math.floor((P.x0 + P.x1) / 2) + r; i++) {
        let ok = true;
        for (let b = -4; b <= 4 && ok; b++) for (let a = -4; a <= 4; a++) if (!map.walkable(i + a, j + b) || map.level[map.idx(i + a, j + b)] !== map.level[map.idx(i, j)] || map.ramp[map.idx(i + a, j + b)] >= 0) { ok = false; break; }
        if (ok && !w.squads.some((s) => Math.hypot(s.x - i, s.y - j) < 12)) return { x: i + 0.5, y: j + 0.5 };
      }
  return null;
});
const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const shots = [];
for (const [dx, dy] of DIRS) {
  const at = await p.evaluate(async ([spot, dx, dy]) => {
    const pf = window['pokemon-factions'], w = pf.world;
    for (const s of [...w.squads]) if (Math.hypot(s.x - spot.x, s.y - spot.y) < 8) w.damage(s, 1e9, 0, s.x, s.y);
    const before = new Set(w.squads.map((s) => s.id));
    pf.ctx.issue({ t: 'sbSpawn', species: 'porygon', team: 0, x: spot.x, y: spot.y });
    pf.ctx.issue({ t: 'sbSpawn', species: 'kangaskhan', team: 1, x: spot.x + dx * 3.2, y: spot.y + dy * 3.2 });
    await new Promise((r) => setTimeout(r, 200));
    const made = w.squads.filter((s) => !before.has(s.id));
    for (const s of made) s.order = { type: 'hold' };
    // one Porygon, so nothing stands in front of its face; an enemy that doesn't faint
    const por = made.find((s) => s.species === 'porygon'), foe = made.find((s) => s.species !== 'porygon');
    w.damage(por, por.hp - 100, 0, por.x, por.y);
    foe.hp = foe.maxHp = 1e9;
    // the screen projection's directions are turned from the map's, so ask for the drawn row as well
    pf.view.setCenter(spot.x, spot.y);
    window.__beam = 0;
    window.__timeScale = 0.06;
    await new Promise((r) => setTimeout(r, 150));
    const v = pf.view, [wx, wy] = v.proj.p(spot.x, spot.y, w.map.heightAt(spot.x, spot.y));
    const [sx, sy] = v.toScreen(wx, wy);
    return { x: sx, y: sy };
  }, [spot, dx, dy]);
  await p.waitForFunction(() => window.__beam > 0, null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(60);
  const png = await p.screenshot({ clip: { x: at.x - 130, y: at.y - 120, width: 260, height: 200 } });
  shots.push(png.toString('base64'));
  await p.evaluate(() => { window.__timeScale = 1; });
}
const sheet = await p.evaluate(async (shots) => {
  const c = document.createElement('canvas');
  c.width = 4 * 260; c.height = 2 * 200;
  const g = c.getContext('2d');
  for (let k = 0; k < shots.length; k++) {
    const img = new Image();
    img.src = 'data:image/png;base64,' + shots[k];
    await img.decode();
    g.drawImage(img, (k % 4) * 260, Math.floor(k / 4) * 200);
  }
  return c.toDataURL('image/png');
}, shots);
writeFileSync(`${out}/muzzle.png`, Buffer.from(sheet.split(',')[1], 'base64'));
console.log('errors', JSON.stringify(errs));
await b.close();
