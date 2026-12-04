// Loads PMD Collab sprite sheets (see public/sprites/manifest.json, made by scripts/fetch-sprites.mjs).
// Each sheet has 8 rows (directions) and one column per frame; frames are centred on the Pokémon.
import { CONFIG } from '../config';
import type { AnimName } from '../sim/world';

export interface AnimInfo {
  img: HTMLImageElement;
  fw: number;
  fh: number;
  durations: number[]; // seconds per frame
  total: number;
  frames: number;
  /** Feet position for this animation: px below the frame centre. */
  footY: number;
}

export interface SpeciesSprites {
  key: string;
  name: string;
  shadow: number; // PMD shadow size 0–2
  anims: Record<AnimName, AnimInfo>;
  /** Feet position: px below the frame centre. */
  footY: number;
  /** Visible body box around the feet point, in sprite px (for clicking). */
  box: { left: number; right: number; top: number; bottom: number };
  /** PMD portrait (40×40, Normal emotion) for the HUD, or null if the manifest has none. */
  portrait: string | null;
}

interface ManifestAnim { file: string; fw: number; fh: number; hit?: number; durations: number[] }
interface ManifestEntry { name: string; id: string; shadow: number; anims: Record<string, ManifestAnim>; portrait?: string }

const LOAD_TIMEOUT_MS = 15000;

/** Rejects if the promise doesn't settle in time, so a stalled download shows an error instead of hanging. */
function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`Timed out loading ${what}`)), LOAD_TIMEOUT_MS);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return withTimeout(new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error(`Could not load ${src}`));
    img.src = src;
  }), src);
}

export async function loadSprites(base = 'sprites/', onProgress?: (done: number, total: number) => void): Promise<Record<string, SpeciesSprites>> {
  const res = await withTimeout(fetch(`${base}manifest.json`), `${base}manifest.json`);
  if (!res.ok) throw new Error(`Could not load ${base}manifest.json (${res.status})`);
  const manifest: Record<string, ManifestEntry> = await res.json();
  const out: Record<string, SpeciesSprites> = {};
  const total = Object.keys(manifest).length * 3;
  let done = 0;
  onProgress?.(0, total);
  await Promise.all(
    Object.entries(manifest).map(async ([key, e]) => {
      const anims = {} as Record<AnimName, AnimInfo>;
      for (const name of ['idle', 'walk', 'attack'] as AnimName[]) {
        const a = e.anims[name];
        const img = await loadImage(`${base}${key}/${a.file}`);
        onProgress?.(++done, total);
        const durations = a.durations.map((d) => d * CONFIG.pmdFrameSeconds);
        anims[name] = { img, fw: a.fw, fh: a.fh, durations, total: durations.reduce((s, d) => s + d, 0), frames: durations.length, footY: 0 };
      }
      const { footY, box } = measure(anims.idle, anims.walk);
      // sheets don't always share one anchor, so find the feet in each animation's first facing-down frame
      for (const a of Object.values(anims)) a.footY = scan(a).y1 - 1;
      out[key] = { key, name: e.name, shadow: e.shadow, anims, footY, box, portrait: e.portrait ? `${base}${key}/${e.portrait}` : null };
    }),
  );
  return out;
}

function scan(a: AnimInfo) {
  const c = document.createElement('canvas');
  c.width = a.fw; c.height = a.fh;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(a.img, 0, 0, a.fw, a.fh, 0, 0, a.fw, a.fh);
  const d = ctx.getImageData(0, 0, a.fw, a.fh).data;
  let x0 = a.fw, x1 = 0, y0 = a.fh, y1 = 0;
  for (let y = 0; y < a.fh; y++)
    for (let x = 0; x < a.fw; x++)
      if (d[(y * a.fw + x) * 4 + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0: x0 - a.fw / 2, x1: x1 + 1 - a.fw / 2, y0: y0 - a.fh / 2, y1: y1 + 1 - a.fh / 2 };
}

/** Find where the feet are and how big the body is, from the facing-down frames. */
function measure(idle: AnimInfo, walk: AnimInfo) {
  const w = scan(walk), i = scan(idle);
  const footY = Math.max(w.y1, i.y1) - 1;
  return {
    footY,
    box: { left: Math.min(i.x0, w.x0), right: Math.max(i.x1, w.x1), top: Math.min(i.y0, w.y0) - footY, bottom: Math.max(i.y1, w.y1) - footY + 2 },
  };
}

/** Frame index at time t (attack and idle/walk all loop). */
export function frameAt(a: AnimInfo, t: number): number {
  let r = t % a.total;
  for (let f = 0; f < a.frames; f++) {
    r -= a.durations[f];
    if (r < 0) return f;
  }
  return a.frames - 1;
}
