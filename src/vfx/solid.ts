// A frame of a sprite as a solid white shape, for the hurt flash, the recall's red light and the send-out's
// white light (tinted as needed). Cached per frame.
import { Texture } from 'pixi.js';

const solidCache = new Map<string, Texture>();

export function solidTex(key: string, img: HTMLImageElement, fx: number, fy: number, w: number, h: number): Texture {
  let t = solidCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, fx, fy, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  for (let k = 0; k < d.data.length; k += 4) if (d.data[k + 3]) { d.data[k] = d.data[k + 1] = d.data[k + 2] = 255; }
  g.putImageData(d, 0, 0);
  t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  solidCache.set(key, t);
  return t;
}
