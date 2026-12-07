// Units hidden behind buildings show a team-coloured outline, like StarCraft II / Warcraft III, so you
// never lose a squad behind a keep. Works in every art style: each building that is in front of a unit
// gets a small group holding a copy of the building (used as an alpha mask) and the outlines of the units
// behind it, so an outline only shows where that building actually covers the unit.
// Numbers in CONFIG.unitUi (xrayFill, xrayAlpha).
import { Container, Mesh, Rectangle, Sprite, Texture } from 'pixi.js';
import { CONFIG } from '../config';

interface Occ { key: number; b: Rectangle; src: Sprite | Mesh; group: Container | null; sils: Container | null; n: number }

const silCache = new Map<string, Texture>();

/** White outline (1 art pixel, outside the body) with a dark edge around it so it reads on any wall,
 *  plus a faint fill, from one PMD frame. White parts are tinted per team; the dark edge stays dark. */
export function silhouetteTex(key: string, img: HTMLImageElement, fx: number, fy: number, w: number, h: number): Texture {
  let t = silCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, fx, fy, w, h, 0, 0, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  const out = g.createImageData(w, h);
  const d = out.data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  const fill = Math.round(255 * CONFIG.unitUi.xrayFill), edge = Math.round(255 * CONFIG.unitUi.xrayEdge);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      const near = (r: number) => solid(x - r, y) || solid(x + r, y) || solid(x, y - r) || solid(x, y + r);
      if (solid(x, y)) { d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = fill; }
      else if (near(1)) { d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = 255; }
      else if (near(2) || solid(x - 1, y - 1) || solid(x + 1, y - 1) || solid(x - 1, y + 1) || solid(x + 1, y + 1)) d[k + 3] = edge;
    }
  g.putImageData(out, 0, 0);
  t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  silCache.set(key, t);
  return t;
}

export class Xray {
  readonly layer = new Container();
  private occ: Occ[] = [];

  /** Called after every rebuild with the building sprites/meshes and their depth keys. */
  setBuildings(list: { obj: Sprite | Mesh; key: number }[]) {
    this.clear();
    for (const { obj, key } of list) {
      const b = obj.getLocalBounds();
      const r = obj instanceof Sprite
        ? new Rectangle(obj.x, obj.y, obj.texture.width * obj.scale.x, obj.texture.height * obj.scale.y)
        : new Rectangle(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
      this.occ.push({ key, b: r, src: obj, group: null, sils: null, n: 0 });
    }
  }

  clear() {
    this.layer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.occ = [];
  }

  begin() {
    for (const o of this.occ) o.n = 0;
  }

  /** Add one unit body (top-left x, y; frame size w, h) at depth `key`. */
  add(tex: Texture, x: number, y: number, w: number, h: number, key: number, tint: number) {
    for (const o of this.occ) {
      if (o.key <= key || x >= o.b.right || x + w <= o.b.x || y >= o.b.bottom || y + h <= o.b.y) continue;
      if (!o.group) this.makeGroup(o);
      const kids = o.sils!.children as Sprite[];
      let s = kids[o.n];
      if (!s) { s = new Sprite(); o.sils!.addChild(s); }
      s.texture = tex;
      s.position.set(x, y);
      s.tint = tint;
      s.alpha = CONFIG.unitUi.xrayAlpha;
      s.visible = true;
      o.n++;
    }
  }

  end() {
    for (const o of this.occ) {
      if (!o.group) continue;
      o.group.visible = o.n > 0;
      const kids = o.sils!.children;
      for (let i = o.n; i < kids.length; i++) kids[i].visible = false;
    }
  }

  private makeGroup(o: Occ) {
    let mask: Sprite | Mesh;
    if (o.src instanceof Sprite) {
      const s = new Sprite(o.src.texture);
      s.position.copyFrom(o.src.position);
      s.scale.copyFrom(o.src.scale);
      s.anchor.copyFrom(o.src.anchor);
      mask = s;
    } else {
      mask = new Mesh({ geometry: o.src.geometry, shader: o.src.shader } as never) as unknown as Mesh;
    }
    o.group = new Container();
    o.sils = new Container();
    o.group.addChild(mask, o.sils);
    o.sils.setMask({ mask, channel: 'alpha' }); // the building's coverage, not its (often dark) colour
    this.layer.addChild(o.group);
  }
}
