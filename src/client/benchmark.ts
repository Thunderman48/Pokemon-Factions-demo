// The big-map benchmark (Settings → Test → BENCHMARK): with 100 squads on the current map, it pans the
// camera across the map at several zoom levels and records frame times, chunks on the GPU and memory.
// Zoom levels below today's limit are measured too, to propose a limit; the limit is put back afterwards.
import { CONFIG } from '../config';
import { DATA } from '../data';
import type { Cmd } from '../sim/commands';
import type { IsoView } from '../views/isoView';
import type { ViewCtx } from '../views/View';

export interface BenchZoom { zoom: number; avgFps: number; lowFps: number; maxChunksOnGpu: number; maxGpuMB: number }
export interface BenchResult {
  map: string;
  tiles: number;
  loadMs: number;
  paintMs: number;
  squads: number;
  members: number;
  heapMB: number | null;
  compressedMB: number | null;
  zooms: BenchZoom[];
  screen: string;
  userAgent: string;
}

const ZOOMS = [2, 1, 0.5, 0.35, 0.25];
const FRAMES_PER_ZOOM = 180;

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

export async function runBenchmark(ctx: ViewCtx, view: IsoView, issue: (c: Cmd) => void, onProgress?: (f: number) => void): Promise<BenchResult> {
  const world = ctx.world;
  const want = DATA.stressSpawn.squadsPerPress;
  if (world.squads.length < want) issue({ t: 'spawnMany', count: want - world.squads.length });
  for (let k = 0; k < 10; k++) await frame(); // let the spawn tick run
  const P = world.map.play;
  const oldMin = CONFIG.camera.zoomMin;
  const oldZoom = view.zoom, oldCenter = view.getCenter();
  CONFIG.camera.zoomMin = Math.min(...ZOOMS);
  const zooms: BenchZoom[] = [];
  try {
    for (let zi = 0; zi < ZOOMS.length; zi++) {
      view.setZoom(ZOOMS[zi]);
      const times: number[] = [];
      let maxHot = 0, maxGpu = 0;
      let last = await frame();
      for (let k = 0; k < FRAMES_PER_ZOOM; k++) {
        // a figure-eight across the middle of the map, about the arrow-key speed at zoom 2
        const t = k / FRAMES_PER_ZOOM;
        view.setCenter(P.x0 + (P.x1 - P.x0) * (0.5 + 0.35 * Math.sin(t * 6.283)), P.y0 + (P.y1 - P.y0) * (0.5 + 0.25 * Math.sin(t * 12.566)));
        const now = await frame();
        times.push(now - last);
        last = now;
        const st = view.streamStats();
        if (st) { maxHot = Math.max(maxHot, st.hot); maxGpu = Math.max(maxGpu, st.gpuMB); }
        onProgress?.((zi + k / FRAMES_PER_ZOOM) / ZOOMS.length);
      }
      times.sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const low = times[Math.min(times.length - 1, Math.floor(times.length * 0.99))];
      zooms.push({ zoom: ZOOMS[zi], avgFps: Math.round(1000 / avg), lowFps: Math.round(1000 / low), maxChunksOnGpu: maxHot, maxGpuMB: Math.round(maxGpu) });
    }
  } finally {
    CONFIG.camera.zoomMin = oldMin;
    view.setZoom(oldZoom);
    view.setCenter(oldCenter.x, oldCenter.y);
  }
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const st = view.streamStats();
  return {
    map: ctx.scene,
    tiles: P.x1 - P.x0,
    loadMs: Math.round(view.lastLoadMs),
    paintMs: Math.round(view.lastBakeMs),
    squads: world.squads.length,
    members: world.members.length,
    heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
    compressedMB: st ? Math.round(st.compressedMB) : null,
    zooms,
    screen: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
    userAgent: navigator.userAgent,
  };
}

/** The result as plain text, for the results box and for pasting into a message. */
export function benchText(r: BenchResult, labels: { map: string; load: string; paint: string; squads: string; memory: string; compressed: string; zoom: string; fps: string; low: string; chunks: string; gpu: string }): string {
  const lines = [
    `${labels.map}: ${r.map} (${r.tiles} × ${r.tiles})`,
    `${labels.load}: ${(r.loadMs / 1000).toFixed(1)} s (${labels.paint} ${(r.paintMs / 1000).toFixed(1)} s)`,
    `${labels.squads}: ${r.squads} (${r.members} Pokémon)`,
    `${labels.memory}: ${r.heapMB ?? '—'} MB · ${labels.compressed}: ${r.compressedMB ?? '—'} MB`,
    `${labels.zoom} | ${labels.fps} | ${labels.low} | ${labels.chunks} | ${labels.gpu}`,
    ...r.zooms.map((z) => `${z.zoom} | ${z.avgFps} | ${z.lowFps} | ${z.maxChunksOnGpu} | ${z.maxGpuMB} MB`),
    `${r.screen} · ${r.userAgent}`,
  ];
  return lines.join('\n');
}
