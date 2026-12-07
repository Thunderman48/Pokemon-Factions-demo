// The Pokémon Factions title wordmark, drawn in code as pixel art (an original logo, not the Pokémon logo):
// the text is drawn small with the pixel font, snapped to hard pixels, given a dark outline, a red
// outer rim and a drop shadow, then shown scaled up with nearest-neighbour filtering.
const FILL_TOP = [248, 248, 240], FILL_BOT = [176, 200, 232];
const OUTLINE = [32, 40, 56], RIM = [224, 72, 56], SHADOW = [16, 20, 28];

export async function wordmark(text: string, px = 22): Promise<string> {
  const font = `600 ${px}px 'Pixelify Sans'`;
  try {
    await Promise.race([document.fonts.load(font), new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* fall back to whatever font is there */ }
  const m = document.createElement('canvas').getContext('2d')!;
  m.font = font;
  const tw = Math.ceil(m.measureText(text).width);
  const pad = 4;
  const w = tw + pad * 2, h = Math.ceil(px * 1.25) + pad * 2;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.font = font;
  g.textBaseline = 'top';
  g.fillStyle = '#fff';
  g.fillText(text, pad, pad);
  const src = g.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 110;
  let top = h, bot = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) { top = Math.min(top, y); bot = Math.max(bot, y); }
  const out = g.createImageData(w, h);
  const d = out.data;
  const put = (k: number, c3: number[]) => { d[k] = c3[0]; d[k + 1] = c3[1]; d[k + 2] = c3[2]; d[k + 3] = 255; };
  const near = (x: number, y: number, r: number) => {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.abs(i) + Math.abs(j) <= r && solid(x + i, y + j)) return true;
    return false;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (solid(x, y)) {
        const t = Math.max(0, Math.min(1, (y - top) / Math.max(1, bot - top)));
        // two-band fill with a hard step, like a pixel logo's light top and darker bottom
        put(k, t < 0.55 ? FILL_TOP : FILL_BOT);
      } else if (near(x, y, 1)) put(k, OUTLINE);
      else if (near(x, y, 2)) put(k, RIM);
      else if (near(x - 1, y - 2, 2)) put(k, SHADOW);
    }
  g.putImageData(out, 0, 0);
  return c.toDataURL();
}
