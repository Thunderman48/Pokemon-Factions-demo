# PokeWar view test

A test page for PokeWar's look: an **isometric view with height** (chosen on 2026-12-02; see `REPORT.md` for the original comparison of view styles) on a 64 × 64 test map, with four switchable **art packs**, every wiki building in a **medieval** and a **Pokémon** design, and a **gallery** to review designs side by side.

## What's on the page

| Menu row | Options |
| --- | --- |
| ART | **Gen 3** (Emerald / FireRed route), **Lush** (lush outlined ruins), **Painterly** (soft dithered light), **Painted** (hand-painted, non-pixel) |
| BUILDINGS | **Medieval** or **Pokémon** (original Gen 1–3 towns) designs |
| CC TIER | Command Center tier 1–6 on the map |
| BUILD | Buildings finished or under construction |
| SCENE | **Map** (the 64 × 64 test map) or **Gallery** (every building, all tiers, construction stages, every prop and terrain type) |
| TILE | 16 / 24 / 32 px tiles |
| FOG | StarCraft-style fog of war on/off · **+100 squads** stress test |

The map has three height levels with ramps and stone stairs, and a river with walkable shallows, sand banks and a bridge. It also has ruins on a hilltop, tall grass that hides Pokémon, flower fields, and round, pine and autumn forests. All 11 wiki buildings sit in the player base, with the Mega Stone Mine on the middle plateau.

## Controls

**PC (StarCraft / Warcraft III style)**
- Left click a Pokémon: select its squad. Left drag: box select. Shift adds to the selection.
- Right click on the ground: move. Right click on an enemy: attack.
- Pan with the screen edge, the arrow keys, or a middle-mouse drag. Zoom with the mouse wheel.

**Phone / tablet**
- Tap your squad: select it. Tap the ground: move. Tap an enemy: attack. **Deselect** button: clear the selection.
- Drag on the map: pan. Pinch: zoom.
- Hold a finger still for about half a second, then drag: box select.
- **MENU** folds the options panel away.

Tap or click the minimap to jump the camera.

## Run locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in docs/ (what GitHub Pages serves)
npm run sprites    # re-download the PMD sprites and regenerate CREDITS.md
```

## Hosting (GitHub Pages)

GitHub Pages serves the built page from the `docs/` folder on `main` ("Deploy from a branch"). Set it up once: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder: `/docs`**. The page is at `https://thunderman48.github.io/pokewar-art-test/`. If Pages is set to the root folder instead, the page forwards to `docs/` itself.

After changing code, run `npm run build` and commit the updated `docs/` folder along with the source. Old build files are kept, so a browser that cached the previous page can still load it.

## How the art works

All terrain, building and prop art is drawn by code; there are no image files except the PMD Pokémon sprites. When you pick an art setting, a Web Worker paints the whole map in one to a few seconds, showing its progress:

1. **Terrain:**
   - Each pixel of the map is computed in iso: which surface it shows, where that is in the world, and its depth.
   - The pixel then gets sun light and shadows (from cliffs and from objects), ambient occlusion, rims and outlines.
   - Last, the art pack's terrain shader picks its colour (`src/render/terrain.ts`).
2. **Props and buildings** are 3D models made of simple shapes. Each sprite pixel shoots one ray, so lighting, self-shadowing and outlines match the terrain (`src/render/trace.ts`).
3. **Output:** 1024 px terrain chunks, plus "occluder" cut-outs of cliffs so Pokémon walking behind them are hidden.
4. **Runtime shaders:** animated water, wind sway on trees and tall grass, and a colour grade per pack.

The **Painted** pack draws terrain as smooth vector shapes instead (`src/views/vectorTerrain.ts`), and renders props and buildings at double resolution with smooth filtering.

### Storybook: drawn live on the GPU, never pixels

The **Storybook** style skips the worker bake. Nothing is turned into an image, so it stays smooth at any zoom:
1. **Meshes:** the same terrain shapes, building models and prop models become triangle meshes (`src/gpu/tessellate.ts`, `src/gpu/scene.ts`). Pixi has no depth buffer, so each model's parts are put in drawing order by an occlusion test: a part goes after another when it lies on the camera side of one of its faces; for overlapping parts, it compares which surface is closer on screen.
2. **Painting:** WebGL shaders paint every screen pixel each frame (`src/gpu/shaders.ts`):
   - soft light with gentle colour bands, warm rims and cool soft shadows
   - grass swaths, clumps and brush strokes
   - stylised stones with cracks and moss; paved slabs
   - water coloured by depth, a soft ford, organic sandy banks and foam
   - swaying tall grass and canopies, an animated campfire flame
3. **Seasons:** Summer and Autumn are two palettes (`src/gpu/palette.ts`, four tones per material). Switching swaps the palette texture with no rebuild.
4. **Shared parts:** shadows reuse `ShadowGrids` (uploaded as a smooth texture), and fog, picking and units are shared with the other packs.
5. **Buildings:** always the Pokémon designs.

## Where things are

| Path | What |
| --- | --- |
| `src/config.ts` | Every number: tile sizes, cliff height, camera speeds and zoom limits, unit speeds and squad sizes, vision, fog, touch timings, spawn count |
| `src/sim/` | Renderer-free logic: map (`map.ts`), the test map and gallery (`scene.ts`), A* pathfinding, squads and orders, fog of war |
| `src/models/` | Building parts library (`parts.ts`) and all building designs (`buildings.ts`) |
| `src/packs/` | Art packs: `gen3.ts`, `lush.ts`, `painterly.ts`, `painted.ts`; shared prop models and stamps (`common.ts`); building material patterns (`materials.ts`) |
| `src/render/` | The art bake: terrain G-buffer and shading, ray-traced sprites, shadows, atlas packing, the worker |
| `src/gpu/` | The Storybook style: palettes, model → triangle meshes, shaders, scene builder |
| `src/views/` | The isometric view (camera, picking, units, fog), runtime shaders, vector terrain |
| `src/input/`, `src/ui/` | Mouse, keyboard and touch; HUD, minimap, all display text (`strings.ts`) |
| `public/sprites/` | PMD Collab sprite sheets (see `CREDITS.md`) |

### Palettes (Lush and Painterly)

The **PALETTE** row recolours the Lush or Painterly pack with a real Lospec palette. "Original" is the pack's own colours, and each pack remembers its choice.
- **Palette data** (`src/packs/palettes.ts`):
  - the colour lists and their authors
  - which pack offers which palettes
  - the colour grade used with each palette
  - a hand-picked "kit" per palette: greens, leaves, pines, water, dirt, sand, stone and moss ramps, all palette colours. These colour the big surfaces you see from afar.
- **Mapping** (`src/packs/paletteMap.ts`):
  - Every other colour of the pack is matched to the nearest palette colour in OKLab (a perceptual colour space). Ramps keep their dark-to-light order.
  - After the bake, every pixel is snapped to the palette as well, so outlines and shadows never leave it.
- **Adding a palette:** add its colours and kit to `palettes.ts`, list it under the pack in `PACK_PALETTES`, and add its button name to `src/ui/strings.ts`.

### Adding or changing an art style

An art pack (`src/packs/types.ts`, `PixelPack`) decides how everything looks:
- **Colours:** ramps per material.
- **Shaders:** a terrain shader, a water shader and an object shader.
- **Shapes:** prop shapes and the tall-grass, decor and flame sprites.
- **Effects:** outlines, shadow style and the runtime grade.

Geometry, buildings and game logic are shared, so a new pack only changes the look. To add one, copy a pack file, register it in `src/packs/index.ts`, and add its name to `src/ui/strings.ts`.
