// Entry point: loads sprites, builds the scene, and runs the game loop with the isometric view.
import { Application, TextureSource } from 'pixi.js';
import './style.css';
import { CONFIG } from './config';
import { Controls } from './input/controls';
import { Fog } from './sim/fog';
import { buildGallery, buildScene, type SceneDef } from './sim/scene';
import { World } from './sim/world';
import { loadSprites } from './sprites/pmd';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import { loadTiltShift, saveTiltShift, Settings } from './ui/settings';
import { TEXT } from './ui/strings';
import { applyUiStyle, initialUiStyle } from './ui/uiStyles';
import { applyLayout, initialLayout, layoutPicker } from './ui/layouts';
import { IsoView } from './views/isoView';
import type { ViewCtx } from './views/View';
import type { PackId } from './packs/types';
import { hasPack } from './packs';

const win = window as unknown as { __loadStep?: string; __gameStarted?: boolean; __gameReady?: boolean; __showLoadError?: (m: string) => void };
win.__gameStarted = true;

/** Show the current loading step (and remember it for the error/timeout message in index.html). */
function step(text: string) {
  win.__loadStep = text;
  const el = document.getElementById('loading');
  if (el) el.textContent = `${text}…`;
}

/** LAYOUT row with the schematic picker (lobby and Settings → Display). */
function layoutRow() {
  const r = document.createElement('div');
  r.className = 'row layout-row';
  const l = document.createElement('span');
  l.className = 'label';
  l.textContent = TEXT.layout;
  r.append(l, layoutPicker(TEXT.layouts, TEXT.layoutsLong));
  return r;
}

async function main() {
  const host = document.getElementById('game')!;
  const hudRoot = document.getElementById('hud')!;
  applyUiStyle(initialUiStyle()); // before anything is drawn, so the loading box already has the style
  applyLayout(initialLayout());
  const params = new URLSearchParams(location.search);
  const skipMenus = params.has('play'); // ?play: straight into the game (quick checks and tests)
  const artParam = params.get('art') as PackId | null; // ?art=<style>: start in that art style

  // the title screen shows while everything loads behind it
  let settings: Settings | null = null;
  let gameCtx: ViewCtx | null = null;
  let setPackHook: (p: PackId) => void = () => {};
  const screens = new Screens({
    ctx: () => gameCtx,
    setPack: (p) => setPackHook(p),
    openSettings: () => settings?.open('display'),
    startGame: () => startGame(),
    lobbyRows: (page) => page.appendChild(layoutRow()),
  });
  document.body.appendChild(screens.el);
  screens.show('title');
  let startGame = () => {};

  TextureSource.defaultOptions.scaleMode = 'nearest';
  step('Loading sprites');
  const sprites = await loadSprites('sprites/', (done, total) => step(`Loading sprites (${done}/${total})`));
  step('Building the scene');
  // the 64×64 map and the building gallery each keep their own world state
  const scenes = new Map<'map' | 'gallery', { def: SceneDef; world: World; fog: Fog; center?: { x: number; y: number } }>();
  const sceneState = (name: 'map' | 'gallery') => {
    let st = scenes.get(name);
    if (!st) {
      const def = name === 'map' ? buildScene() : buildGallery();
      const world = new World(def);
      const fog = new Fog(world);
      if (name === 'gallery') fog.enabled = false;
      st = { def, world, fog };
      scenes.set(name, st);
    }
    return st;
  };
  const first = sceneState('map');
  const ctx: ViewCtx = {
    world: first.world, fog: first.fog, sprites, scene: 'map', packId: 'classic', tier: 1, construction: false, damaged: false, viewInsetBottom: 0, season: 'summer', tiltShift: loadTiltShift(),
    tileSize: CONFIG.tileSize, markers: [], minimap: null, hover: null, showAllBars: false,
  };
  gameCtx = ctx;
  if (artParam && hasPack(artParam)) ctx.packId = artParam;

  step('Starting graphics');
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: '#10141c',
    antialias: true, // smooth edges for the hand-painted pack; pixel art stays nearest-filtered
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

  // art rebuilds run one at a time; clicks during a bake queue one more rebuild
  let running = false, again = false;
  const applyArt = async () => {
    hud.refresh();
    if (running) { again = true; return; }
    running = true;
    do {
      again = false;
      try {
        await view.rebuild((f, label) => hud.setStatus(TEXT.painting(label, Math.round(f * 100))));
      } catch (e) {
        hud.setStatus(e instanceof Error ? e.message : String(e));
        running = false;
        return;
      }
    } while (again);
    running = false;
    hud.setStatus(null);
    hud.refresh();
    screens.artChanged();
  };
  const switchScene = (name: 'map' | 'gallery') => {
    if (ctx.scene === name) return;
    scenes.get(ctx.scene)!.center = view.getCenter();
    const st = sceneState(name);
    ctx.scene = name;
    ctx.world = st.world;
    ctx.fog = st.fog;
    ctx.markers.length = 0;
    const c = st.center ?? st.def.start;
    void applyArt().then(() => view.setCenter(c.x, c.y));
  };
  settings = new Settings(ctx, {
    setPack: (p) => { ctx.packId = p; void applyArt(); },
    setTier: (t) => { ctx.tier = t; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setDamaged: (d) => { const rebuild = ctx.construction; ctx.construction = false; ctx.damaged = d; if (rebuild && ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setConstruction: (c) => { ctx.construction = c; ctx.damaged = false; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setScene: switchScene,
    setSeason: (s) => { ctx.season = s; hud.refresh(); },
    setTiltShift: (on) => { ctx.tiltShift = on; saveTiltShift(on); hud.refresh(); },
    toggleFog: () => { ctx.fog.enabled = !ctx.fog.enabled; hud.refresh(); },
    spawn: () => { ctx.world.spawnMany(CONFIG.spawn.count); ctx.fog.recalc(); },
    quitToTitle: () => {
      ctx.world.selected.clear();
      ctx.world.selectedBuilding = null;
      controls.setTargeting(null);
      screens.show('title');
    },
    changed: () => hud.refresh(),
  });
  document.body.appendChild(settings.el);
  settings.displayPage.prepend(layoutRow());
  const hud = new Hud(hudRoot, ctx, settings, controls, () => view);
  hud.buildingPortrait = (b) => view.buildingPortrait(b.id);

  step('Painting the map');
  await view.activate((f, label) => step(`${label} ${Math.round(f * 100)}%`));
  view.setZoom(CONFIG.camera.startZoom);
  view.setCenter(first.def.start.x, first.def.start.y);
  hud.refresh();
  win.__gameReady = true;
  setPackHook = (p) => { ctx.packId = p; void applyArt(); };
  const start = first.def.start;
  startGame = () => {
    screens.show('game');
    view.setZoom(CONFIG.camera.startZoom);
    view.setCenter(start.x, start.y);
    hud.resetClock();
    hud.refresh();
  };
  screens.setReady();
  if (skipMenus) startGame();

  let last = performance.now();
  let drift = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    ctx.world.update(dt);
    ctx.fog.update(dt);
    for (const m of ctx.markers) m.age += dt;
    while (ctx.markers.length && ctx.markers[0].age > 0.6) ctx.markers.shift();
    const inGame = screens.current === 'game';
    controls.enabled = inGame;
    if (inGame) controls.update(dt);
    else {
      // behind the title and menus the camera drifts slowly around the base
      drift += dt * CONFIG.camera.titleDrift;
      view.setCenter(start.x + Math.cos(drift) * 6, start.y + Math.sin(drift) * 4);
    }
    view.render(dt);
    app.renderer.render(app.stage);
    hud.update(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // for automated checks and debugging from the browser console
  (window as unknown as Record<string, unknown>)['pokemon-factions'] = { get world() { return ctx.world; }, get fog() { return ctx.fog; }, ctx, view, switchScene };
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
