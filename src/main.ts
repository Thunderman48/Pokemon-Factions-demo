// Entry point: loads sprites, builds the scene, and runs the game loop with the isometric view.
import { PACK_IDS, palettesFor, variantColours } from './packs';
import { checkPaletteOnly } from './packs/paletteMap';
import { Application, TextureSource } from 'pixi.js';
import './style.css';
import { CONFIG } from './config';
import { Controls } from './input/controls';
import { Fog } from './sim/fog';
import { buildGallery, buildScene, type SceneDef } from './sim/scene';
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
    world: first.world, fog: first.fog, sprites, scene: 'map', packId: 'gen3', look: 'medieval', tier: 1, construction: false, season: 'summer', palettes: {},
    tileSize: CONFIG.defaultTileSize, markers: [], minimap: null,
  };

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
  const hud = new Hud(hudRoot, ctx, {
    setPack: (p) => { ctx.packId = p; void applyArt(); },
    setTileSize: (t) => { ctx.tileSize = t; void applyArt(); },
    setLook: (l) => { ctx.look = l; void applyArt(); },
    setTier: (t) => { ctx.tier = t; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setConstruction: (c) => { ctx.construction = c; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setScene: switchScene,
    setSeason: (s) => { ctx.season = s; hud.refresh(); },
    setPalette: (p) => { ctx.palettes[ctx.packId] = p; void applyArt(); },
    toggleFog: () => { ctx.fog.enabled = !ctx.fog.enabled; hud.refresh(); },
    spawn: () => { ctx.world.spawnMany(CONFIG.spawn.count); ctx.fog.recalc(); },
  }, controls, () => view);

  step('Painting the map');
  await view.activate((f, label) => step(`${label} ${Math.round(f * 100)}%`));
  view.setZoom(CONFIG.camera.startZoom);
  view.setCenter(first.def.start.x, first.def.start.y);
  hud.refresh();
  win.__gameReady = true;
  loading.remove();

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    ctx.world.update(dt);
    ctx.fog.update(dt);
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
  (window as unknown as { pokewar: unknown }).pokewar = { get world() { return ctx.world; }, get fog() { return ctx.fog; }, ctx, view, switchScene,
    /** Dev check: every palette option's colour sets use only that palette's colours. */
    checkPalettes: () => {
      const bad: string[] = [];
      for (const pack of PACK_IDS)
        for (const o of palettesFor(pack)) {
          if (o.id === 'original') continue;
          const v = variantColours(pack, o.id, o.chroma, o.lift);
          if (v) bad.push(...checkPaletteOnly({ C: v.C, R: v.R }, v.fit).map((p) => `${pack}:${o.id}${p}`));
        }
      return bad;
    },
  };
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
