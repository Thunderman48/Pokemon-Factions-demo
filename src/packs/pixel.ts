// Lush Ruins: modelled on the owner's references 2, 3, 4 and 7 (Restorake, the forest statue, the
// mossy hill ruins, the autumn stairs). Saturated yellow-greens painted like the grass tutorial
// (flat base → blob shadows → leaf tufts → flowers), dark purple outlines, mossy stone-block cliffs,
// chunky outlined trees, heavy drop shadows, teal water. Runtime: wind, livelier water, warm grade.
import { M } from '../render/materials';
import { fbm, hash2, hex, noise2, pick, put, ramp } from '../render/util';
import { brightness, makeProps, stamp } from './common';
import { decorSprite, flameSprite, minimapColor, rockFace, stones, tallGrassSprite } from './classic';
import { BASE_RAMPS, makeRamps, shadeObjectGeneric, type Style } from './materials';
import type { PixelPack, Surface } from './types';

const C = {
  grass: ramp('#25502e', '#326a34', '#46883a', '#62a442', '#84c04e', '#a9d866'),
  grassHigh: ramp('#2e5430', '#3e6e36', '#56903c', '#74ac46', '#96c652', '#bcdc6e'),
  grassTop: ramp('#3a5632', '#4c7236', '#66923e', '#86ae48', '#a6c856', '#cce078'),
  tallBase: ramp('#22482c', '#2e5e32', '#3e7638'),
  dirt: ramp('#4a3026', '#6a4430', '#8a5c3c', '#a8784e', '#c49866'),
  sand: ramp('#8a6e48', '#a88a5a', '#c4a66e', '#dcc28a', '#eed8a8'),
  paved: ramp('#3a3440', '#58525e', '#76707a', '#948e96', '#b6b0b4'),
  stairs: ramp('#3a3440', '#5c5662', '#827c86', '#a8a2aa', '#cac4c6'),
  cliff: ramp('#2b2238', '#4a4256', '#655e70', '#827b8c', '#a39cab'),
  rock: ramp('#2b2238', '#4a3e48', '#6a5a5a', '#8c7a70', '#ae9c88', '#cfc0a6'),
  moss: ramp('#26482c', '#3a6834', '#56883c', '#7aa84a'),
  bank: ramp('#3e2a24', '#5a3e2e', '#76543a'),
  water: ramp('#174a5a', '#206474', '#2c8088', '#44a09e', '#6cc0b6', '#b6ecdc'),
  shallow: ramp('#2a7a80', '#3c9692', '#58b0a4', '#82cab8'),
  bridge: ramp('#3e2418', '#5e3a22', '#80522e', '#a06e3e'),
  bridgeSide: ramp('#24160e', '#3a2416', '#52341e'),
  outline: hex('#2b2238'),
  foam: hex('#e6fbf2'),
  flowers: [hex('#fbf6e4'), hex('#f0a040'), hex('#f06a6a'), hex('#c8a0f0')],
  centre: hex('#f8d048'),
};

const STYLE: Style = { amb: 0.2, diff: 0.66, shadowK: 0.6, aoK: 0.45, dither: 0, pattern: 1.15 };

const RAMPS = makeRamps({
  [M.Leaves]: ['#1b3228', '#245034', '#346e38', '#4e8e3c', '#74ae46', '#a2d05c'],
  [M.LeavesPine]: ['#16282a', '#1e403a', '#285a44', '#36764c', '#4e9256', '#72b062'],
  [M.LeavesAutumn]: ['#4a1a1e', '#84301c', '#bc521c', '#e47e24', '#f6b23c', '#fde07c'],
  [M.Bark]: ['#2a1a1a', '#46281e', '#643a26', '#845232'],
  [M.BerryBare]: ['#2a1a16', '#46301e', '#64462c', '#84603c'],
  [M.Rock]: ['#2b2836', '#47424f', '#645e6a', '#837d88', '#a8a2aa', '#cbc6c8'],
  [M.Ruin]: ['#2e2a34', '#4a4550', '#686270', '#88828c', '#a8a2a8', '#c8c2c2'],
  [M.RuinMoss]: ['#1e3a28', '#2c5432', '#40723a', '#5e9042', '#84b04e'],
  [M.StoneBlock]: ['#2e2a34', '#4a4550', '#686270', '#88828c', '#aaa4aa'],
  [M.StoneBrick]: ['#2a2834', '#46444e', '#64626c', '#84828a', '#a6a4aa'],
  [M.Thatch]: ['#4a3418', '#6e5020', '#94722c', '#b8963c', '#d8b856'],
  [M.RoofSlate]: ['#1c1c2e', '#2a2c44', '#3c405c', '#525878', '#6c7494'],
  [M.RoofRed]: ['#4a1018', '#781c22', '#a42a2a', '#cc4234', '#ea6a4a'],
  [M.Plank]: ['#3a2216', '#583420', '#7a4c2c', '#9c683a', '#ba864e'],
  [M.Sod]: ['#22442a', '#305e30', '#447c38', '#609a42', '#84b650'],
}, BASE_RAMPS);

const frac = (v: number) => v - Math.floor(v);

/** Leaf clusters, as in the grass tutorial: small rounded leaves with a lit edge. */
function leafShape(dx: number, dy: number, r: number): number {
  if (r < 0.5) {
    // two leaves:  .xx. / x..x
    if ((dy === -1 && (dx === 0 || dx === 1)) || (dy === 0 && (dx === -1 || dx === 2))) return 1;
    if (dy === -2 && dx === 0) return 2;
    return -1;
  }
  // single sprig: . x . / x . x
  if ((dy === -1 && dx === 0) || (dy === 0 && (dx === -1 || dx === 1))) return 1;
  if (dy === -2 && dx === 0) return 2;
  return -1;
}

function flowerShape(dx: number, dy: number, r: number): number {
  const col = Math.floor(r * 4);
  if (dx === 0 && dy === 0) return 20;
  if ((Math.abs(dx) === 1 && dy === 0) || (dx === 0 && Math.abs(dy) === 1)) return 10 + col;
  return -1;
}

function shadeGrass(s: Surface, out: Uint8ClampedArray, o: number) {
  const lv = Math.round(s.wz);
  const G = lv >= 2 ? C.grassTop : lv === 1 ? C.grassHigh : C.grass;
  // grass tutorial: flat base, then large crisp blob shadows
  const n = fbm(s.wx * 0.32, s.wy * 0.32, 3, 11);
  let i = n < 0.26 ? 1 : n < 0.38 ? 2 : n > 0.68 ? 4 : 3;
  if (s.nz < 0.98) i += s.ndl > 0.84 ? 1 : -1;
  if (s.shadow > 0.4) i -= 2;
  else if (s.shadow > 0.15) i -= 1;
  if (s.ao > 0.25) i -= 1;
  if (s.ao > 0.65) i -= 1;
  // mossy lip on cliff tops
  if (s.edge * s.T < 1) { put(out, o, G[5]); return; }
  if (s.edge * s.T < 2.2) { put(out, o, G[Math.max(0, Math.min(5, i + 1))]); return; }
  // darker rim where grass meets paths, light speckle where it meets sand
  if (s.border * s.T < 1.4 && (s.borderMat === M.Dirt || s.borderMat === M.Paved || s.borderMat === M.Stairs)) { put(out, o, G[Math.max(0, i - 2)]); return; }
  if (s.shore * s.T < 1.5) { put(out, o, G[Math.max(0, i - 2)]); return; }
  // forest floor: darker grass near trees, with fallen needles and leaves
  const fd = s.forest - noise2(s.wx * 0.7, s.wy * 0.7, 9) * 0.5;
  if (fd > 0.22) i -= 1;
  if (fd > 0.55) i -= 1;
  if (fd > 0.3 && hash2(s.sx, s.sy, 41) < (fd - 0.3) * 0.1) { put(out, o, C.dirt[s.shadow > 0.4 ? 1 : 2]); return; }
  // worn ground near buildings and paths: patches of bare earth ringed by trampled grass
  const wd = s.wear - noise2(s.wx * 2.1, s.wy * 2.1, 13) * 0.72;
  if (wd > 0.4 && s.mat === M.Grass) {
    let d = s.shadow > 0.4 ? 1 : s.shadow > 0.15 || s.ao > 0.3 ? 2 : 3;
    if (wd < 0.44) d -= 1;
    put(out, o, C.dirt[Math.max(0, d)]);
    return;
  }
  const worn = wd > 0.28;
  if (worn) i -= 1;
  if (s.mat === M.Flowers || (!worn && hash2(Math.floor(s.wx * 2), Math.floor(s.wy * 2), 77) < 0.04)) {
    const f = stamp(s, s.mat === M.Flowers ? 0.26 : 0.5, s.mat === M.Flowers ? 0.75 : 0.25, 61, 2, flowerShape);
    if (f === 20) { put(out, o, C.centre); return; }
    if (f >= 10) { put(out, o, C.flowers[(f - 10) % 4]); return; }
  }
  const t = worn ? -1 : stamp(s, 0.3, 0.7, 23, 3, leafShape);
  if (t === 1) i += i <= 2 ? -1 : 1; // leaves in shadow are darker, in light are lighter
  else if (t === 2) i += 2;
  put(out, o, G[Math.max(0, Math.min(5, i))]);
}

const pack: PixelPack = {
  id: 'pixel',
  name: 'Lush Ruins',
  kind: 'pixel',
  outline: C.outline,
  innerOutline: 0.6,
  terrainOutline: C.outline,
  shadow: { strength: 0.75, soft: 0.1, length: 0.8 },
  waterAnim: 1.0,
  wind: 1.0,
  grade: { saturation: 1.12, contrast: 1.06, brightness: 1.02, warmth: 0.35, vignette: 0.28, haze: 0 },

  shadeTerrain(s, out, o) {
    if (s.face !== 0) {
      const side = s.face === 1 ? -1 : 0;
      if (s.mat === M.Bank) {
        put(out, o, C.bank[Math.max(0, (s.edge * s.T < 1.5 ? 0 : 2) + side)]);
        return false;
      }
      if (s.mat === M.BridgeSide) {
        put(out, o, C.bridgeSide[frac(s.u * 2) < 0.12 ? 0 : 1 + (side < 0 ? 0 : 1)]);
        return false;
      }
      if (s.mat === M.RockCliff) { put(out, o, rockFace(s, C.rock, s.wz > 1.5 ? C.grassTop : C.grassHigh)); return false; }
      // ruin walls: cut stone blocks with moss hanging from the top
      const fromTop = s.faceH - s.edge;
      const drip = 0.06 + noise2(s.u * 9, 3) * 0.16 + (hash2(Math.floor(s.u * s.T / 2), 5, 9) < 0.15 ? 0.12 : 0);
      if (fromTop < drip) {
        const mi = fromTop * s.T < 1.5 ? 3 : fromTop > drip - 1.5 / s.T ? 0 : 2 + side;
        put(out, o, C.moss[Math.max(0, mi)]);
        return false;
      }
      const bw = 0.42, bh = 0.2;
      const row = Math.floor(s.v / bh), off = (row & 1) * bw * 0.5;
      const fu = frac((s.u + off) / bw), fv = frac(s.v / bh);
      const px = 1 / s.T;
      if (fu * bw < px || fv * bh < px) { put(out, o, C.cliff[0]); return false; }
      let i = 2 + side + (hash2(Math.floor((s.u + off) / bw), row, 4) < 0.3 ? -1 : 0);
      if ((1 - fv) * bh < px * 1.5) i += 1; // lit top edge of each block
      if (s.edge < 0.1) i -= 1;
      // moss patches on the stones
      if (noise2(s.u * 4, s.v * 4, 8) > 0.72) { put(out, o, C.moss[Math.max(0, 1 + side)]); return false; }
      put(out, o, C.cliff[Math.max(0, Math.min(4, i))]);
      return false;
    }
    switch (s.mat) {
      case M.Grass: case M.Flowers:
        shadeGrass(s, out, o);
        return false;
      case M.TallGrass: {
        let i = 1;
        if (s.shadow > 0.4 || s.ao > 0.4) i = 0;
        if (hash2(s.sx >> 1, s.sy >> 1, 5) < 0.25) i = Math.min(2, i + 1);
        put(out, o, C.tallBase[i]);
        return false;
      }
      case M.Dirt: case M.Sand: {
        const r = s.mat === M.Dirt ? C.dirt : C.sand;
        const n = fbm(s.wx * 0.8, s.wy * 0.8, 2, 5);
        let i = n < 0.32 ? 1 : n > 0.66 ? 3 : 2;
        if (s.shadow > 0.4) i -= 2; else if (s.shadow > 0.15 || s.ao > 0.4) i -= 1;
        const p = stamp(s, 0.32, 0.5, 41, 2, (dx, dy) => (dx === 0 && dy === 0 ? 0 : dx === 1 && dy === 0 ? 1 : dx === 0 && dy === -1 ? 2 : -1));
        if (p === 0) i -= 1; else if (p === 2) i += 1;
        if (s.shore < 0.15) i -= 1;
        // grass creeping over the edge of paths
        if (s.border * s.T < 2 + noise2(s.wx * 8, s.wy * 8) * 3 && (s.borderMat === M.Grass || s.borderMat === M.Flowers)) {
          put(out, o, C.grass[Math.max(0, Math.min(5, i + 1))]);
          return false;
        }
        put(out, o, r[Math.max(0, Math.min(4, i))]);
        return false;
      }
      case M.Paved: {
        const st = stones(s.u, s.v, 0.34, 0.34, 9);
        let i = 3 + (st.rnd < 0.3 ? -1 : st.rnd > 0.8 ? 1 : 0);
        if ((st.f2 - st.f1) * s.T < 1.4) {
          // grass and moss growing in the cracks
          put(out, o, noise2(s.u * 5, s.v * 5, 2) > 0.45 ? C.moss[1] : C.paved[0]);
          return false;
        }
        if (st.dv < -0.25) i += 1;
        if (s.shadow > 0.4) i -= 2; else if (s.shadow > 0.15 || s.ao > 0.4) i -= 1;
        if (noise2(s.u * 3, s.v * 3, 6) > 0.74) { put(out, o, C.moss[2]); return false; }
        put(out, o, C.paved[Math.max(0, Math.min(4, i))]);
        return false;
      }
      case M.Stairs: {
        const f = frac(s.wz * 4 + 0.02);
        let i = f < 0.2 ? 0 : f > 0.82 ? 4 : 2 + (hash2(Math.floor(s.wx * 3), Math.floor(s.wy * 3), 1) < 0.3 ? 1 : 0);
        if (s.shadow > 0.4) i = Math.max(0, i - 2);
        if (f >= 0.2 && noise2(s.wx * 4, s.wy * 4, 12) > 0.72) { put(out, o, C.moss[2]); return false; }
        put(out, o, C.stairs[i]);
        return false;
      }
      case M.Bridge: {
        const gap = frac(s.wx * 4) * 0.25 * s.T < 1;
        let i = gap ? 0 : 2 + (hash2(Math.floor(s.wx * 4), 0, 8) < 0.3 ? 1 : 0);
        if (s.shadow > 0.4) i = Math.max(0, i - 1);
        put(out, o, C.bridge[i]);
        return false;
      }
      case M.Water: case M.Shallow: {
        const px = s.shore * s.T;
        const foam = 1.3 + noise2(s.wx * 5, s.wy * 5) * 1.6;
        if (px < foam) { put(out, o, C.foam); return false; }
        return true;
      }
      default:
        put(out, o, C.grass[3]);
        return false;
    }
  },

  shadeWater(s, out, o) {
    const deep = s.mat === M.Water;
    const r = deep ? C.water : C.shallow;
    let i = deep ? (s.shore > 1.1 ? 1 : s.shore > 0.6 ? 2 : 3) : (s.shore > 0.5 ? 1 : 2);
    if (s.shadow > 0.4) i -= 1;
    // soft ripple bands
    const band = noise2(s.wx * 2.2 + s.wy * 0.6, s.wy * 5, 31);
    if (band > 0.72) i += 1;
    const w = stamp(s, 0.6, 0.5, 51, 4, (dx, dy) => (dy === 0 && Math.abs(dx) <= 2 ? 4 : -1));
    if (w === 4) i = r.length - 1;
    put(out, o, r[Math.max(0, Math.min(r.length - 1, i))]);
  },

  shadeObject(s, out, o) {
    if (s.mat === M.Leaves || s.mat === M.LeavesAutumn || s.mat === M.LeavesPine) {
      const r = RAMPS.get(s.mat)!;
      let b = brightness(s, 0.16, 0.8, 0.7, 0.4);
      // leaf clumps: bumpy light catches on the upper-left of each clump
      const clump = noise2(s.wx * 6 + s.wz * 4, s.wy * 6 - s.wz * 3, 7);
      const clump2 = noise2(s.wx * 13 + s.wz * 9, s.wy * 13, 19);
      b += (clump - 0.5) * 0.5 + (clump2 - 0.5) * 0.18;
      if (s.mat === M.LeavesPine) b += frac(s.wz * 3.4) < 0.22 ? -0.22 : 0.04;
      put(out, o, pick(r, b));
      return;
    }
    if (s.mat === M.BerryBare) {
      const r = RAMPS.get(M.BerryBare)!;
      const twig = frac((s.wx * 0.7 + s.wz) * 9 + noise2(s.wy * 6, s.wz * 6) * 2) < 0.28;
      put(out, o, pick(r, brightness(s, 0.2, 0.7, 0.6, 0.3) + (twig ? 0.35 : -0.2)));
      return;
    }
    // moss on top of stone
    if ((s.mat === M.Ruin || s.mat === M.StoneBlock) && s.nz > 0.6 && noise2(s.wx * 5, s.wy * 5, 3) > 0.45) {
      put(out, o, pick(RAMPS.get(M.RuinMoss)!, brightness(s, 0.2, 0.7, 0.6, 0.3)));
      return;
    }
    shadeObjectGeneric(s, out, o, RAMPS, STYLE);
  },

  props: makeProps({ lobes: 7, canopy: 1.14, trunk: 1.05, pineTiers: 5 }),

  tallGrass(T, variant, front, mask) {
    return tallGrassSprite(T, variant, front, ramp('#2a5a32', '#3c7a38', '#5a9a40', '#86bc4e', '#b0d866'), C.outline, 5, mask);
  },

  decor(kind, T, v) {
    return decorSprite(kind, T, v, {
      stone: ramp('#3e3a46', '#68626e', '#9a94a0'),
      mush: [hex('#d8403a'), hex('#fbf4e0'), hex('#e8d4b0')],
      wood: ramp('#3a2418', '#5e3a22', '#8a5e3a', '#b88a5a'),
      leaves: [hex('#e0702a'), hex('#f4b03a'), hex('#bc3a22'), hex('#f8d060')],
      outline: C.outline,
      reed: [hex('#2e4a2e'), hex('#4e7a3a'), hex('#76a04a'), hex('#6a3e22')],
      lily: [hex('#24603c'), hex('#3c8650'), hex('#62aa66'), hex('#f494b8')],
      clover: [hex('#2e6440'), hex('#4a8a52'), hex('#f2eedc')],
    });
  },

  flame(T, f) {
    return flameSprite(T, f);
  },

  minimap(map, i, j) {
    return minimapColor(map, i, j, {
      grass: C.grass[3], tall: C.tallBase[1], dirt: C.dirt[2], sand: C.sand[2], paved: C.paved[3],
      water: C.water[2], shallow: C.shallow[2], bridge: C.bridge[2], tree: hex('#245034'), rock: hex('#837d88'),
      bush: hex('#b04a70'), ruin: hex('#a8a2a8'), high: C.grassHigh[3], higher: C.grassTop[3],
    });
  },
};

export default pack;
