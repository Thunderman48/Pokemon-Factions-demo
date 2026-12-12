// Short animated clips (GIF) of movement scenes, for the owner to judge movement steps (2026-12-12 movement
// programme). The match is stepped directly (ticks, not real time), one frame every `every` ticks, so a clip
// shows the same motion whatever the speed of the headless browser.
// Usage: node scripts/checks/clips.mjs <url> <out dir> [prefix]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? '.';
const prefix = process.argv[4] ?? 'clip';
const b = await chromium.launch();
const errs = [];
// a flat open area of the test map (play-area tiles)
const AREA = { x: 24, y: 58 };

const SCENES = {
  // one squad of four walking 12 tiles across open ground
  walk: { place: [['zigzagoon', 0, AREA.x - 8, AREA.y - 1]], orders: { 0: { t: 'move', x: AREA.x + 6, y: AREA.y - 1 } }, cx: AREA.x - 1, cy: AREA.y - 1, zoom: 2.2, frames: 60, every: 2 },
  // a 4 v 4 melee clash
  clash4: { place: [['eevee', 0, AREA.x - 2, AREA.y - 4], ['rattata', 1, AREA.x - 2, AREA.y + 3]], tough: true, orders: {}, cx: AREA.x - 2, cy: AREA.y - 0.5, zoom: 2.6, frames: 60, every: 2 },
};

for (const [name, spec] of Object.entries(SCENES)) {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
  await p.waitForTimeout(400);
  await p.evaluate((spec) => {
    const pf = window['pokemon-factions'], w = pf.world, P = w.map.play;
    pf.ctx.fog.enabled = false; pf.ctx.dmgNumbers = 'off';
    for (const s of [...w.squads]) w.damage(s, 1e9, 0, s.x, s.y);
    const before = new Set(w.squads.map((s) => s.id));
    let seq = 800000;
    for (const [sp, team, x, y] of spec.place) pf.match.schedule({ tick: pf.match.tick, player: team, seq: seq++, c: { t: 'sbSpawn', species: sp, team, x: P.x0 + x, y: P.y0 + y } });
    pf.match.step();
    const made = w.squads.filter((s) => !before.has(s.id));
    if (spec.tough) for (const s of made) s.hp = s.maxHp = 1e6;
    for (let k = 0; k < 10; k++) pf.match.step();
    for (const team of [0, 1]) {
      const ids = made.filter((s) => s.team === team).map((s) => s.id), o = spec.orders[team];
      if (ids.length && o) pf.match.schedule({ tick: pf.match.tick, player: team, seq: seq++, c: { ...o, squads: ids, x: P.x0 + o.x, y: P.y0 + o.y } });
    }
    pf.view.setZoom(spec.zoom); pf.view.setCenter(P.x0 + spec.cx, P.y0 + spec.cy);
  }, spec);
  const dir = `${out}/${prefix}-${name}-frames`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let f = 0; f < spec.frames; f++) {
    await p.evaluate(async (n) => { const pf = window['pokemon-factions']; for (let k = 0; k < n; k++) pf.match.step(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, spec.every);
    await p.screenshot({ path: `${dir}/f${String(f).padStart(3, '0')}.png`, clip: { x: 160, y: 100, width: 700, height: 440 } });
  }
  const gif = `${out}/${prefix}-${name}.gif`;
  // 10 frames a second at 2 ticks a frame = real speed (20 ticks a second)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(20 / spec.every), '-i', `${dir}/f%03d.png`,
    '-vf', 'scale=560:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none', gif]);
  rmSync(dir, { recursive: true, force: true });
  console.log(gif);
  await p.close();
}
console.log('errors', JSON.stringify(errs));
await b.close();
