// VFX contact sheets (owner, 2026-12-08): for each VFX style, one pair per move holding position (so they don't
// chase), filmed at high zoom; plus a Poké Ball recall, a send-out and an Area blast. One sheet per style:
// rows = effects, columns = frames about 60 ms apart.
// Usage: node scripts/checks/vfx.mjs <url> <out dir> [style ...] [--porygon=<attack>]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const url = args[0] ?? 'http://localhost:5173/';
const out = args[1] ?? '.';
const porygon = (args.find((a) => a.startsWith('--porygon=')) ?? '--porygon=digitalBolt').split('=')[1];
const styles = args.slice(2).filter((a) => !a.startsWith('--'));
// --porygon-all: instead of the moves, one row per Porygon attack (three projectiles, three beams)
const porygonAll = args.includes('--porygon-all');
const PORYGON = ['digitalBolt', 'triAttack', 'psybeam', 'digitalBeam', 'psybeamBeam', 'triAttackBeam'];
const ALL = ['pixel', 'hd2d', 'smooth', 'toon', 'gameboy', 'pmd', 'lowres', 'dither'];
// filmed in slow motion (SLOW × real time), frames GAP ms apart (real), so each frame is about SLOW × GAP game time
const SLOW = 0.12, FRAMES = 8, GAP = 300, CELL = { w: 150, h: 110 }, SCALE = 2;

const b = await chromium.launch();
const errs = [];
for (const style of styles.length ? styles : ALL) {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('pageerror', (e) => errs.push(`${style}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`${style}: ${m.text()}`); });
  await p.goto(url + '?play&mode=dev&lang=en&layout=sc1');
  await p.waitForFunction(() => window.__gameReady && window['pokemon-factions']?.view, null, { timeout: 120000 });
  await p.waitForTimeout(400);
  // watch the effect system: when each kind of hit, recall and send-out starts (so frames follow the action)
  await p.evaluate(() => {
    const fx = window['pokemon-factions'].view.combat;
    window.__fxSeen = {};
    const handle = fx.handle.bind(fx);
    fx.handle = (e, ...rest) => {
      if (e.t === 'hit' && e.attackerSpecies) window.__fxSeen[e.attackerSpecies] = performance.now();
      return handle(e, ...rest);
    };
    const rec = fx.startRecall.bind(fx);
    fx.startRecall = (...a) => { window.__fxSeen.recall = performance.now(); return rec(...a); };
    const send = fx.sendOut.bind(fx);
    fx.sendOut = (...a) => { window.__fxSeen.send = performance.now(); return send(...a); };
  });
  // style, Porygon attack and test settings
  await p.evaluate(async ([style, porygon]) => {
    const d = await import('/src/dev/devChoices.ts');
    d.setDevChoice('vfxStyle', style); d.setDevChoice('porygonAttack', porygon);
    const pf = window['pokemon-factions'];
    pf.ctx.fog.enabled = false; pf.ctx.dmgNumbers = 'perHit';
    pf.world.critChance = 0.25; // so crits show up in the sheet (a test-only change of this match)
    if (porygon.endsWith('Beam')) pf.ctx.issue({ t: 'sbSetRangedMode', mode: 'beam' });
    pf.view.setZoom(3);
  }, [style, porygon]);
  let seq = 100000;
  /** Spawns squads (all holding, so they stay put) and returns their ids. */
  const place = async (list) => {
    const ids = await p.evaluate(async ([list, seq]) => {
      const pf = window['pokemon-factions'];
      const before = new Set(pf.world.squads.map((s) => s.id));
      for (const [species, team, x, y] of list) pf.ctx.issue({ t: 'sbSpawn', species, team, x, y });
      await new Promise((r) => setTimeout(r, 150));
      const made = pf.world.squads.filter((s) => !before.has(s.id));
      for (const team of [0, 1]) {
        const ids = made.filter((s) => s.team === team).map((s) => s.id);
        if (ids.length) pf.match.schedule({ tick: pf.match.tick, player: team, seq: seq + team, c: { t: 'hold', squads: ids } });
      }
      return made.map((s) => s.id);
    }, [list, seq]);
    seq += 2;
    return ids;
  };
  /** The screen point of a tile spot (body height), after centring the camera on it. */
  const aimAt = (x, y) => p.evaluate(async ([x, y]) => {
    const v = window['pokemon-factions'].view, w = window['pokemon-factions'].world;
    v.setCenter(x, y);
    await new Promise((r) => setTimeout(r, 120));
    const [wx, wy] = v.proj.p(x, y, w.map.heightAt(x, y));
    const [sx, sy] = v.toScreen(wx, wy);
    return { x: sx, y: sy - 12 };
  }, [x, y]);
  /** Waits for a fresh hit / recall / send-out (`key`), then films frames GAP ms apart around `at`. */
  const film = async (at, key, n = FRAMES, gap = GAP) => {
    const shots = [];
    // the caller clears __fxSeen[key] before the action, so an event that comes quickly isn't missed
    if (key) await p.waitForFunction((k) => (window.__fxSeen[k] ?? 0) > 0, key, { timeout: 8000 }).catch(() => {});
    await p.evaluate((k) => { window.__timeScale = k; }, SLOW);
    const x = Math.max(0, Math.min(1020 - CELL.w * 2, Math.round(at.x - CELL.w))), y = Math.max(0, Math.min(610 - CELL.h * 2, Math.round(at.y - CELL.h)));
    for (let k = 0; k < n; k++) {
      shots.push((await p.screenshot({ clip: { x, y, width: CELL.w * 2, height: CELL.h * 2 } })).toString('base64'));
      if (gap) await p.waitForTimeout(gap);
    }
    await p.evaluate(() => { window.__timeScale = 1; });
    return shots;
  };
  const P = await p.evaluate(() => window['pokemon-factions'].world.map.play);
  const sheet = [];
  // one pair per move, placed fresh right before it's filmed, far enough apart not to mix
  const rows = porygonAll ? PORYGON.map((a) => ['porygon', a])
    : [['eevee', 'Tackle'], ['zigzagoon', 'Headbutt'], ['rattata', 'Bite'], ['kangaskhan', 'Comet Punch'], ['snorlax', 'Body Slam'], ['porygon', porygon]];
  for (let k = 0; k < rows.length; k++) {
    const [sp, label] = rows[k];
    if (porygonAll) await p.evaluate(async (a) => {
      (await import('/src/dev/devChoices.ts')).setDevChoice('porygonAttack', a);
      const pf = window['pokemon-factions'];
      pf.ctx.issue({ t: 'sbSetRangedMode', mode: a.endsWith('Beam') ? 'beam' : 'projectile' });
    }, label);
    const x = P.x0 + 9 + k * 5, y = P.y0 + 58;
    const ranged = sp === 'porygon';
    await place([[sp, 0, x, y], [ranged ? 'eevee' : sp, 1, x, y + (ranged ? 3 : 1)]]);
    const at = await aimAt(x, y + (ranged ? 1.5 : 0.5));
    await p.waitForTimeout(900);
    await p.evaluate((sp) => { window.__fxSeen[sp] = 0; }, sp);
    sheet.push({ label, shots: await film(at, sp) });
  }
  if (!porygonAll) {
  // Poké Ball recall (a squad knocked out) and send-out (a squad healed back), then an Area blast, on a cleared map
  await p.evaluate(() => window['pokemon-factions'].ctx.issue({ t: 'sbReset' }));
  await p.waitForTimeout(300);
  const sx = P.x0 + 16, sy = P.y0 + 63;
  const two = await place([['munchlax', 0, sx, sy], ['eevee', 0, sx + 4, sy]]);
  let at = await aimAt(sx, sy);
  await p.evaluate(([a, b]) => { window.__fxSeen.recall = 0; const pf = window['pokemon-factions']; pf.ctx.issue({ t: 'sbDamage', squad: a, fraction: 1 }); pf.ctx.issue({ t: 'sbDamage', squad: b, fraction: 0.25 }); }, two);
  sheet.push({ label: 'Recall', shots: await film(at, 'recall', FRAMES, 600) });
  at = await aimAt(sx + 4, sy);
  await p.evaluate((b) => { window.__fxSeen.send = 0; window['pokemon-factions'].ctx.issue({ t: 'sbHeal', squad: b, fraction: 1 }); }, two[1]);
  sheet.push({ label: 'Send-out', shots: await film(at, 'send', FRAMES, 600) });
  at = await aimAt(sx + 4, sy);
  await p.evaluate(([x, y]) => window['pokemon-factions'].ctx.issue({ t: 'sbBlast', x, y }), [sx + 4, sy]);
  sheet.push({ label: 'Area blast', shots: await film(at, null, FRAMES, 450) });
  }
  // compose the sheet in the page (no image library needed)
  const png = await p.evaluate(async ([sheet, style, CELL, SCALE]) => {
    const W = CELL.w * 2 * SCALE / 2, H = CELL.h * 2 * SCALE / 2, LAB = 110;
    const c = document.createElement('canvas');
    c.width = LAB + W * sheet[0].shots.length; c.height = 28 + H * sheet.length;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#14141c'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.fillText(`VFX style: ${style}`, 8, 20);
    for (let r = 0; r < sheet.length; r++) {
      g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.fillText(sheet[r].label, 6, 28 + r * H + H / 2);
      for (let k = 0; k < sheet[r].shots.length; k++) {
        const im = new Image();
        im.src = `data:image/png;base64,${sheet[r].shots[k]}`;
        await im.decode();
        g.drawImage(im, LAB + k * W, 28 + r * H, W, H);
      }
    }
    return c.toDataURL('image/png');
  }, [sheet, style, CELL, SCALE]);
  writeFileSync(`${out}/vfx-${style}${porygonAll ? '-porygon' : porygon !== 'digitalBolt' ? `-${porygon}` : ''}.png`, Buffer.from(png.split(',')[1], 'base64'));
  console.log('sheet', style, porygon);
  await p.close();
}
console.log('errors', errs);
await b.close();
