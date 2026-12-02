// Entry point: loads sprites, builds the scene, and runs the shared loop for whichever view is active.
import { Application, TextureSource } from 'pixi.js';
import './style.css';
import { pixelPack } from './art/pixelPack';
import { CONFIG, type ViewStyleId } from './config';
import { Controls } from './input/controls';
import { Fog } from './sim/fog';
import { buildScene } from './sim/scene';
import { World } from './sim/world';
import { loadSprites } from './sprites/pmd';
import { Hud } from './ui/hud';
import { TEXT } from './ui/strings';
import { PixiView } from './views/pixiView';
import type { View, ViewCtx } from './views/View';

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

  const views = new Map<ViewStyleId, View>();
  views.set(1, new PixiView(app, ctx, 1, 'flat'));
  views.set(2, new PixiView(app, ctx, 2, 'top'));
  views.set(3, new PixiView(app, ctx, 3, 'iso'));
  let view3d: View | null = null;
  let active: View | null = null;
  let activeId: ViewStyleId = 1;
  let switching = false;

  const controls = new Controls(host, ctx, () => active, (n) => void setStyle(n as ViewStyleId));
  const hud = new Hud(hudRoot, ctx, {
    setStyle: (id) => void setStyle(id),
    setTileSize: (t) => { ctx.tileSize = t; hud.setStatus(TEXT.loading); requestAnimationFrame(() => setTimeout(() => { active?.rebuild(); hud.setStatus(null); hud.refresh(activeId); }, 0)); },
    setLook: (l) => { ctx.look = l; active?.rebuild(); hud.refresh(activeId); },
    toggleFog: () => { fog.enabled = !fog.enabled; hud.refresh(activeId); },
    spawn: () => { world.spawnMany(CONFIG.spawn.count); fog.recalc(); },
  }, controls, () => active);

  async function setStyle(id: ViewStyleId) {
    if (switching || (active && id === activeId)) return;
    switching = true;
    const center = active ? active.getCenter() : scene.start;
    const zoom = active ? active.zoom : CONFIG.camera.startZoom;
    let next: View;
    if (id === 4) {
      if (!view3d) {
        hud.setStatus(TEXT.loading3d);
        const { ThreeView } = await import('./views/threeView');
        const v = new ThreeView(ctx);
        host.appendChild(v.canvas);
        view3d = v;
        hud.setStatus(null);
      }
      next = view3d!;
    } else next = views.get(id)!;
    active?.deactivate();
    app.canvas.style.display = id === 4 ? 'none' : 'block';
    if (view3d) view3d.canvas.style.display = id === 4 ? 'block' : 'none';
    await next.activate();
    next.setZoom(zoom);
    next.setCenter(center.x, center.y);
    active = next;
    activeId = id;
    hud.refresh(id);
    switching = false;
  }

  step('Drawing the map');
  await setStyle(1);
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
    if (active && !switching) {
      active.render(dt);
      if (activeId !== 4) app.renderer.render(app.stage);
    }
    hud.update(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // for automated checks and debugging from the browser console
  (window as unknown as { pokewar: unknown }).pokewar = { world, fog, ctx, setStyle, get view() { return active; } };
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
