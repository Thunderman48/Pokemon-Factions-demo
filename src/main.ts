// Entry point: loads sprites, builds the scene, and runs the game loop with the isometric view.
import { Application, TextureSource } from 'pixi.js';
import './style.css';
import { pixelPack } from './art/pixelPack';
import { CONFIG } from './config';
import { Controls } from './input/controls';
import { Fog } from './sim/fog';
import { buildScene } from './sim/scene';
import { World } from './sim/world';
import { loadSprites } from './sprites/pmd';
import { Hud } from './ui/hud';
import { TEXT } from './ui/strings';
import { IsoView } from './views/isoView';
import type { ViewCtx } from './views/View';

const win = window as unknown as { __loadStep?: string; __gameStarted?: boolean; __gameReady?: boolean; __showLoadError?: (m: string) => void };
win.__gameStarted = true;

/** Show the current loading step (and remember it for the error/timeout message in index.html). */
function step(text: string) {
  win.__loadStep = text;
  const el = document.getElementById('loading');
  if (el) el.textContent = `${text}…`;
}

async function main() {
  const host = document.getElementById('game')!;
  const hudRoot = document.getElementById('hud')!;
  const loading = document.getElementById('loading')!;

  TextureSource.defaultOptions.scaleMode = 'nearest';
  step('Loading sprites');
  const sprites = await loadSprites('sprites/', (done, total) => step(`Loading sprites (${done}/${total})`));
  step('Building the scene');
  const scene = buildScene();
  const world = new World(scene);
  const fog = new Fog(world);
  const ctx: ViewCtx = { world, fog, sprites, pack: pixelPack, tileSize: CONFIG.defaultTileSize, look: 'town', markers: [] };

  step('Starting graphics');
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: '#10141c',
    antialias: false,
    autoStart: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
    roundPixels: true,
  });
  app.ticker.stop();
  host.appendChild(app.canvas);

  const view = new IsoView(app, ctx);
  const controls = new Controls(host, ctx, () => view);
  const hud = new Hud(hudRoot, ctx, {
    setTileSize: (t) => { ctx.tileSize = t; hud.setStatus(TEXT.loading); requestAnimationFrame(() => setTimeout(() => { view.rebuild(); hud.setStatus(null); hud.refresh(); }, 0)); },
    setLook: (l) => { ctx.look = l; view.rebuild(); hud.refresh(); },
    toggleFog: () => { fog.enabled = !fog.enabled; hud.refresh(); },
    spawn: () => { world.spawnMany(CONFIG.spawn.count); fog.recalc(); },
  }, controls, () => view);

  step('Drawing the map');
  await view.activate();
  view.setZoom(CONFIG.camera.startZoom);
  view.setCenter(scene.start.x, scene.start.y);
  hud.refresh();
  win.__gameReady = true;
  loading.remove();

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    world.update(dt);
    fog.update(dt);
    for (const m of ctx.markers) m.age += dt;
    while (ctx.markers.length && ctx.markers[0].age > 0.6) ctx.markers.shift();
    controls.update(dt);
    view.render(dt);
    app.renderer.render(app.stage);
    hud.update(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // for automated checks and debugging from the browser console
  (window as unknown as { pokewar: unknown }).pokewar = { world, fog, ctx, view };
}

main().catch((e) => {
  const msg = `Error: ${e instanceof Error ? `${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}` : e}`;
  if (win.__showLoadError) win.__showLoadError(msg);
  else {
    const l = document.getElementById('loading');
    if (l) l.textContent = msg;
  }
  console.error(e);
});
