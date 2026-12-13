// Entry point: loads sprites, builds the scene, and runs the game loop with the isometric view.
import { Application, TextureSource } from 'pixi.js';
import './fonts.css';
import './style.css';
import { CONFIG } from './config';
import { DATA, validateData } from './data';
import { Controls } from './input/controls';
import { Fog } from './sim/fog';
import { buildGallery, buildLab, buildScene, PLAYER, type SceneDef, type SceneId } from './sim/scene';
import { buildTestMap } from './sim/testMapGen';
import { Match } from './sim/match';
import type { Cmd } from './sim/commands';
import { Selection } from './client/selection';
import { FixedLoop } from './client/loop';
import { benchText, runBenchmark } from './client/benchmark';
import { showBenchResults } from './ui/benchBox';
import { loadSprites } from './sprites/pmd';
import { Hud } from './ui/hud';
import { Screens, type Mode } from './ui/screens';
import { SandboxPanel } from './ui/sandboxPanel';
import { loadDmgNumbers, loadTiltShift, saveDmgNumbers, saveTiltShift, Settings, type SettingsActions } from './ui/settings';
import { initialLanguage, language, setLanguage, TEXT, type Lang } from './ui/strings';
import { applyUiStyle, initialUiStyle } from './ui/uiStyles';
import { applyLayout, initialLayout, layoutPicker } from './ui/layouts';
import { IsoView } from './views/isoView';
import type { ViewCtx } from './views/View';
import type { PackId } from './packs/types';
import { hasPack } from './packs';
import { labScene } from './dev/labScenes';
import { devChoices } from './dev/devChoices';
import { LabBar, type LabControl } from './ui/labBar';
import { newDebugView } from './views/debugOverlay';
import { quant } from './sim/commands';

const win = window as unknown as { __loadStep?: string; __gameStarted?: boolean; __gameReady?: boolean; __showLoadError?: (m: string) => void };
win.__gameStarted = true;

/** Show the current loading step (and remember it for the error/timeout message in index.html). */
function step(text: string) {
  win.__loadStep = text;
  const el = document.getElementById('loading');
  if (el) el.textContent = `${text}…`;
}

/** LAYOUT row with the schematic picker (lobby and Settings → Display). */
function layoutRow(signal: AbortSignal) {
  const r = document.createElement('div');
  r.className = 'row layout-row';
  const l = document.createElement('span');
  l.className = 'label';
  l.textContent = TEXT.layout;
  r.append(l, layoutPicker(TEXT.layouts, TEXT.layoutsLong, signal));
  return r;
}

async function main() {
  const host = document.getElementById('game')!;
  const hudRoot = document.getElementById('hud')!;
  setLanguage(initialLanguage());
  applyUiStyle(initialUiStyle()); // before anything is drawn, so the loading box already has the style
  applyLayout(initialLayout());
  const params = new URLSearchParams(location.search);
  const skipMenus = params.has('play'); // ?play: straight into the game (quick checks and tests)
  const playMode = (params.get('mode') ?? 'solo') as Mode; // ?play&mode=sandbox|dev: straight into that mode
  const artParam = params.get('art') as PackId | null; // ?art=<style>: start in that art style

  // the title screen shows while everything loads behind it
  let settings: Settings | null = null;
  let gameCtx: ViewCtx | null = null;
  let setPackHook: (p: PackId) => void = () => {};
  // the menus, Settings and HUD are rebuilt when the language changes; this ends the old ones' listeners
  let uiAc = new AbortController();
  const makeScreens = () => {
    const s = new Screens({
      ctx: () => gameCtx,
      setPack: (p) => setPackHook(p),
      openSettings: () => settings?.open('display'),
      startGame: (m) => startGame(m),
      lobbyRows: (page) => page.appendChild(layoutRow(uiAc.signal)),
    });
    document.body.appendChild(s.el);
    return s;
  };
  let screens = makeScreens();
  screens.show('title');
  let startGame = (_m: Mode) => {};

  const dataProblems = validateData();
  if (dataProblems.length) throw new Error(TEXT.dataError(dataProblems));
  TextureSource.defaultOptions.scaleMode = 'nearest';
  step(TEXT.loadSteps.sprites);
  const sprites = await loadSprites('sprites/', (done, total) => step(TEXT.loadSteps.spritesN(done, total)));
  step(TEXT.loadSteps.scene);
  // the 64×64 map and the building gallery each keep their own match
  const newSeed = () => (Math.random() * 0x100000000) >>> 0; // a new seed per match (outside the simulation)
  const scenes = new Map<SceneId, { def: SceneDef; match: Match; fog: Fog; center?: { x: number; y: number } }>();
  const newMatch = (def: SceneDef, noFog: boolean, seed = newSeed()) => {
    const match = new Match(def, seed);
    const fog = new Fog(match.world, PLAYER);
    if (noFog) fog.enabled = false;
    return { match, fog };
  };
  const sceneState = (name: SceneId) => {
    let st = scenes.get(name);
    if (!st) {
      const def = name === 'map' ? buildScene() : name === 'gallery' ? buildGallery() : name === 'lab' ? buildLab() : buildTestMap(Number(name.slice(3)));
      // the gallery, the Lab map and the generated measuring maps have no player units to see with, so fog starts off
      st = { def, ...newMatch(def, name !== 'map') };
      scenes.set(name, st);
    }
    return st;
  };
  const first = sceneState('map');
  let match = first.match;
  let seq = 0;
  const issue = (c: Cmd) => match.schedule({ tick: match.tick, player: ctx.localTeam, seq: seq++, c });
  const ctx: ViewCtx = {
    world: first.match.world, fog: first.fog, sel: new Selection(), localTeam: PLAYER, issue, alpha: 1, sprites, scene: 'map', packId: 'classic', tier: 1, construction: false, damaged: false, viewInsetBottom: 0, season: 'summer', tiltShift: loadTiltShift(),
    tileSize: CONFIG.tileSize, markers: [], minimap: null, hover: null, showAllBars: false, dmgNumbers: loadDmgNumbers(), mode: 'solo', debug: newDebugView(),
  };
  gameCtx = ctx;
  if (artParam && hasPack(artParam)) ctx.packId = artParam;

  step(TEXT.loadSteps.graphics);
  const app = new Application();
  await app.init({
    resizeTo: host, // the game area (it shrinks when the sandbox panel is docked)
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

  // The visible screen (owner, 2026-12-08: the iPad was cut off in landscape). Safari's 100vh can be taller than
  // what shows under its bars, and after a turn it reports the new size late: measure the visual viewport, and
  // again once the turn has settled, then resize the canvas and the HUD.
  const fitScreen = () => {
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vh', `${Math.round(vv ? vv.height : window.innerHeight)}px`);
    app.resize();
    hudRef?.refresh();
  };
  let hudRef: { refresh(): void } | null = null;
  let fitTimers: number[] = [];
  const fitSoon = () => {
    fitScreen();
    for (const t of fitTimers) clearTimeout(t);
    fitTimers = [150, 400, 800].map((ms) => window.setTimeout(fitScreen, ms));
  };
  window.addEventListener('resize', fitSoon);
  window.addEventListener('orientationchange', fitSoon);
  window.visualViewport?.addEventListener('resize', fitSoon);
  fitScreen();

  const view = new IsoView(app, ctx);
  const loop = new FixedLoop();
  const controls = new Controls(host, ctx, () => view);

  // art rebuilds run one at a time; clicks during a bake queue one more rebuild
  let running = false, again = false;
  /** Where the camera goes after the next rebuild (a scene switch), so that art loads first. */
  let nextTarget: { x: number; y: number } | undefined;
  const applyArt = async () => {
    hud.refresh();
    if (running) { again = true; return; }
    running = true;
    do {
      again = false;
      try {
        const target = nextTarget;
        nextTarget = undefined;
        await view.rebuild((f, key) => hud.setStatus(TEXT.painting(TEXT.bakeSteps[key] ?? key, Math.round(f * 100))), target);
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
  const switchScene = (name: SceneId) => {
    if (ctx.scene === name) return;
    scenes.get(ctx.scene)!.center = view.getCenter();
    const st = sceneState(name);
    ctx.scene = name;
    match = st.match;
    ctx.world = st.match.world;
    if (st.fog.team !== ctx.localTeam) { const f = new Fog(st.match.world, ctx.localTeam); f.enabled = st.fog.enabled; st.fog = f; }
    ctx.fog = st.fog;
    ctx.sel.clear();
    loop.reset();
    ctx.markers.length = 0;
    const c = st.center ?? st.def.start;
    nextTarget = c;
    void applyArt();
  };
  const settingsActions: SettingsActions = {
    setPack: (p) => { ctx.packId = p; void applyArt(); },
    setDamaged: (d) => { const rebuild = ctx.construction; ctx.construction = false; ctx.damaged = d; if (rebuild && ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setConstruction: (c) => { ctx.construction = c; ctx.damaged = false; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); },
    setScene: switchScene,
    setSeason: (s) => { ctx.season = s; hud.refresh(); },
    setTiltShift: (on) => { ctx.tiltShift = on; saveTiltShift(on); hud.refresh(); },
    toggleFog: () => { ctx.fog.enabled = !ctx.fog.enabled; hud.refresh(); },
    spawn: () => issue({ t: 'spawnMany', count: DATA.stressSpawn.squadsPerPress }),
    benchmark: () => { void benchmark(); },
    quitToTitle: () => {
      ctx.sel.clear();
      controls.setTargeting(null);
      setPanel(false);
      screens.show('title');
    },
    changed: () => hud.refresh(),
    setLanguage: (l) => relanguage(l),
  };
  const makeSettings = () => {
    const s = new Settings(ctx, settingsActions);
    document.body.appendChild(s.el);
    s.displayPage.prepend(layoutRow(uiAc.signal));
    return s;
  };
  const makeHud = (st: Settings) => {
    const h = new Hud(hudRoot, ctx, st, controls, () => view);
    h.buildingPortrait = (b) => view.buildingPortrait(b.id);
    return h;
  };
  settings = makeSettings();
  let hud = makeHud(settings);
  hudRef = { refresh: () => hud.refresh() };

  // ---------- Sandbox panel (Sandbox and Dev Mode) ----------
  /** The tier shown (buildings, unlocks) follows the local side's tier in the match (set in the sandbox). */
  const setTier = (t: number) => { ctx.tier = t; if (ctx.scene === 'map') void applyArt(); else hud.refresh(); };
  /** Which side the player places and commands (sandbox); the fog follows that side, keeping on/off. */
  const setSide = (team: number) => {
    if (ctx.localTeam === team) return;
    ctx.localTeam = team;
    ctx.sel.clear();
    controls.setTargeting(null);
    const fog = new Fog(match.world, team);
    fog.enabled = ctx.fog.enabled;
    ctx.fog = fog;
    const st = scenes.get(ctx.scene);
    if (st) st.fog = fog;
    hud.refresh();
  };
  let panel: SandboxPanel | null = null;
  const setPanel = (on: boolean) => {
    const tab = panel?.currentTab;
    panel?.dispose();
    panel = null;
    if (on) {
      panel = new SandboxPanel(ctx, controls, () => view, {
        setSide,
        toggleFog: () => settingsActions.toggleFog(),
        setDmgNumbers: (v) => { ctx.dmgNumbers = v; saveDmgNumbers(v); },
        lab,
      }, tab);
      document.body.appendChild(panel.el);
    }
    document.body.classList.toggle('docked', on);
    app.resize();
    hud.refresh();
  };
  // ---------- Movement lab (Dev Mode → LAB; owner 2026-12-13) ----------
  // A scene runs on a fresh match of the Lab map with a fixed seed, its squads placed and its orders given by normal
  // commands, so it plays the same way every time it is started or restarted.
  let labScene_: string | null = null, labStep = false;
  const lab: LabControl = {
    get scene() { return labScene_; },
    paused: false,
    speed: 1,
    stepOnce: () => { labStep = true; },
    run: (id: string) => {
      const sc = labScene(id);
      if (!sc) return;
      labScene_ = id;
      if (ctx.scene !== 'lab') { sceneState('lab').center = sc.cam; switchScene('lab'); }
      const st = scenes.get('lab')!;
      Object.assign(st, newMatch(st.def, true, DATA.sandbox.labSeed));
      if (st.fog.team !== ctx.localTeam) { const f = new Fog(st.match.world, ctx.localTeam); f.enabled = false; st.fog = f; }
      match = st.match;
      ctx.world = match.world;
      ctx.fog = st.fog;
      ctx.sel.clear();
      ctx.markers.length = 0;
      controls.setTargeting(null);
      loop.reset();
      view.clearUnits();
      // tick 0: the Dev Mode match settings chosen now, then the squads
      let n = 0;
      const at = (tick: number, player: number, c: Cmd) => match.schedule({ tick, player, seq: n++, c });
      for (const c of devChoices()) if (c.sim) at(0, 0, { t: 'sbSetDev', key: c.sim.key, value: c.sim.num ? Number(c.value) : c.value });
      for (const q of sc.squads) at(0, q.team, { t: 'sbSpawn', species: q.sp, team: q.team, x: quant(q.x), y: quant(q.y) });
      match.step();
      ctx.fog.onTick();
      // tick 1: tough squads for the fights, then the orders (the squads exist now, in the order placed)
      const ids = match.world.squads.map((q) => q.id);
      if (sc.tough) for (const id of ids) at(1, 0, { t: 'sbTough', squad: id });
      for (const o of sc.orders) {
        const squads = (o.who ?? sc.squads.map((_, k) => k)).filter((k) => sc.squads[k].team === o.team && ids[k] !== undefined).map((k) => ids[k]);
        at(1, o.team, { t: o.t, squads, x: quant(o.x), y: quant(o.y) });
      }
      view.setZoom(sc.cam.zoom);
      view.setCenter(sc.cam.x, sc.cam.y);
      labBar.refresh();
      panel?.refresh();
    },
  };
  let labBar = new LabBar(lab);
  const labOn = () => ctx.mode === 'dev' && ctx.scene === 'lab' && screens.current === 'game';

  const benchmark = async () => {
    const r = await runBenchmark(ctx, view, issue, (f) => hud.setStatus(TEXT.benchRunning(Math.round(f * 100))));
    hud.setStatus(null);
    showBenchResults(benchText(r, TEXT.benchLabels));
    (window as unknown as { __bench?: unknown }).__bench = r;
  };
  /** Switch the language: everything with text is rebuilt in place; the match keeps running. */
  const relanguage = (l: Lang) => {
    if (l === language()) return;
    setLanguage(l, true);
    const st = screens.state, open = settings!.isOpen ? settings!.lastOpen : null, clock = hud.clockSeconds;
    uiAc.abort();
    uiAc = new AbortController();
    screens.dispose(); settings!.dispose(); hud.dispose();
    screens = makeScreens();
    settings = makeSettings();
    hud = makeHud(settings);
    hud.clockSeconds = clock;
    screens.restore(st);
    if (open) settings.open(open.tab, open);
    if (panel) setPanel(true);
    labBar.dispose();
    labBar = new LabBar(lab);
    hud.refresh();
    screens.artChanged();
  };

  step(TEXT.loadSteps.painting);
  // the camera is placed first, so the chunks it shows are ready when the art appears
  view.setZoom(CONFIG.camera.startZoom);
  view.setCenter(first.def.start.x, first.def.start.y);
  await view.activate((f, key) => step(TEXT.painting(TEXT.bakeSteps[key] ?? key, Math.round(f * 100))));
  hud.refresh();
  win.__gameReady = true;
  setPackHook = (p) => { ctx.packId = p; void applyArt(); };
  const start = first.def.start;
  startGame = (mode: Mode) => {
    ctx.mode = mode;
    // every match starts fresh, with a new seed, on the player's own side
    if (ctx.scene === 'map') {
      const st = scenes.get('map')!;
      Object.assign(st, newMatch(st.def, false));
      match = st.match;
      ctx.world = match.world;
      ctx.fog = st.fog;
    }
    if (ctx.localTeam !== PLAYER) setSide(PLAYER);
    ctx.sel.clear();
    ctx.markers.length = 0;
    loop.reset();
    screens.show('game');
    setPanel(mode === 'sandbox' || mode === 'dev');
    view.setZoom(CONFIG.camera.startZoom);
    view.setCenter(start.x, start.y);
    hud.resetClock();
    hud.refresh();
  };
  screens.setReady();
  if (skipMenus) startGame(playMode);

  let last = performance.now();
  let drift = 0, slow = 0;
  const frame = (now: number) => {
    // __timeScale: slow motion for automated checks that film short effects (scripts/checks/vfx.mjs)
    const dt = Math.min(0.25, (now - last) / 1000) * ((window as unknown as { __timeScale?: number }).__timeScale ?? 1);
    last = now;
    const inGame = screens.current === 'game';
    // the match only runs during play; behind the title and menus it stands still
    if (inGame) {
      // the movement lab: pause, one tick at a time, and slow motion (the view stays live)
      const inLab = labOn();
      if (inLab && labStep) { match.step(); ctx.fog.onTick(); loop.reset(); }
      labStep = false;
      loop.frame(inLab ? (lab.paused ? 0 : dt * lab.speed) : dt, () => { match.step(); ctx.fog.onTick(); return true; });
      ctx.alpha = loop.alpha;
      ctx.sel.prune(ctx.world);
    } else ctx.alpha = 1;
    for (const m of ctx.markers) m.age += dt;
    while (ctx.markers.length && ctx.markers[0].age > 0.6) ctx.markers.shift();
    controls.enabled = inGame;
    if (inGame) controls.update(dt);
    else {
      // behind the title and menus the camera drifts slowly around the base
      drift += dt * CONFIG.camera.titleDrift;
      view.setCenter(start.x + Math.cos(drift) * 6, start.y + Math.sin(drift) * 4);
    }
    // the shown tier follows the local side's tier in the match; the panel shows the match's numbers
    const tier = ctx.world.teams[ctx.localTeam]?.tier ?? 1;
    if (tier !== ctx.tier) setTier(tier);
    slow += dt;
    if (slow > 0.25) { slow = 0; panel?.refresh(); }
    labBar.setVisible(labOn());
    view.render(dt);
    app.renderer.render(app.stage);
    hud.update(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // for automated checks and debugging from the browser console
  (window as unknown as Record<string, unknown>)['pokemon-factions'] = { get world() { return ctx.world; }, get match() { return match; }, get fog() { return ctx.fog; }, ctx, view, switchScene, lab };
}

main().catch((e) => {
  const msg = `${e instanceof Error ? `${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}` : e}`;
  if (win.__showLoadError) win.__showLoadError(msg);
  else {
    const l = document.getElementById('loading');
    if (l) l.textContent = msg;
  }
  console.error(e);
});
