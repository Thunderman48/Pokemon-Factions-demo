// VFX performance check: 100 squads (50 a side) fighting in the middle of the screen, per VFX style.
// Reports average and 1%-low frame rates and the most effects alive at once. Desktop estimate in a headless
// browser with software graphics: compare styles with each other, not with a real device.
// Usage: node scripts/checks/vfxperf.mjs <url> [style ... | off] [--squads=5-3-1-1|all15|all20]
//   (off = no effects, the baseline; --squads: the Dev Mode squad-size trial)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] ?? 'http://localhost:5173/';
const ALL = ['pmd', 'hd2d', 'smooth', 'toon', 'lowres', 'dither'];
const args = process.argv.slice(3);
const set = (args.find((a) => a.startsWith('--squads=')) ?? '--squads=default').slice(9);
const picked = args.filter((a) => !a.startsWith('--'));
const styles = picked.length ? picked : ALL;
const b = await chromium.launch();
const rows = [];
for (const style of styles) {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
  await p.waitForTimeout(500);
  const r = await p.evaluate(async ([style, set]) => {
    const pf = window['pokemon-factions'], w = pf.world, P = w.map.play;
    pf.ctx.issue({ t: 'sbSetDev', key: 'squadSet', value: set });
    // 'off': the same fight with no combat effects drawn (the baseline)
    if (style === 'off') { pf.view.combat.draw = () => {}; pf.view.combat.handle = () => {}; }
    else (await import('/src/vfx/settings.ts')).setVfxStyleId(style);
    pf.ctx.fog.enabled = false; pf.ctx.dmgNumbers = 'merged';
    const cx = P.x0 + 24, cy = P.y0 + 58;
    const mine = ['eevee', 'zigzagoon', 'porygon', 'kangaskhan', 'rattata'];
    for (let k = 0; k < 50; k++) {
      pf.ctx.issue({ t: 'sbSpawn', species: mine[k % 5], team: 0, x: cx - 8 + (k % 10) * 1.6, y: cy - 3 - Math.floor(k / 10) });
      pf.ctx.issue({ t: 'sbSpawn', species: mine[(k + 2) % 5], team: 1, x: cx - 8 + (k % 10) * 1.6, y: cy + 3 + Math.floor(k / 10) });
    }
    await new Promise((r) => setTimeout(r, 300));
    const a = w.squads.filter((s) => s.team === 0).map((s) => s.id), e = w.squads.filter((s) => s.team === 1).map((s) => s.id);
    pf.ctx.issue({ t: 'attackMove', squads: a, x: cx, y: cy + 6 });
    pf.match.schedule({ tick: pf.match.tick, player: 1, seq: 900000, c: { t: 'attackMove', squads: e, x: cx, y: cy - 6 } });
    pf.view.setZoom(1.5); pf.view.setCenter(cx, cy);
    await new Promise((r) => setTimeout(r, 1500));
    // 6 s of frames
    const dts = [];
    let maxFx = 0, last = performance.now();
    await new Promise((done) => {
      const t0 = last;
      const tick = (now) => {
        dts.push(now - last); last = now;
        maxFx = Math.max(maxFx, pf.view.combat.fx.length);
        if (now - t0 < 6000) requestAnimationFrame(tick); else done();
      };
      requestAnimationFrame(tick);
    });
    dts.sort((x, y) => x - y);
    const avg = dts.reduce((s, x) => s + x, 0) / dts.length;
    const low = dts[Math.floor(dts.length * 0.99)];
    return { fps: Math.round(1000 / avg), low1: Math.round(1000 / low), maxFx, squads: w.squads.length };
  }, [style, set]);
  rows.push({ style, set, ...r });
  console.log(JSON.stringify({ style, set, ...r }));
  await p.close();
}
await b.close();
