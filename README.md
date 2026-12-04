# PokeWar view test

A test page for PokeWar's look: an **isometric view with height** (chosen on 2026-12-02; see `REPORT.md` for the original comparison of view styles) on a 64 × 64 test map, with five switchable **art styles**, every wiki building in a rustic fantasy village style (stone and timber, round towers, domes, thatch), shrines copied from the games, and a **gallery** to review designs side by side.

## What's on the page

| Menu row | Options |
| --- | --- |
| ART | **Classic** (Emerald / FireRed route pixels), **Pixel** (lush outlined pixel ruins), **Retro** (the Painted look through a pixelization shader: big square pixels, non-pixel below zoom 1), **3D Pixel** (a real pixel-art shader: cel light bands, 1 px outlines and edge highlights, a palette with band dithering), **Toon** (flat cartoon with ink outlines, non-pixel), **Painted** (hand-painted, non-pixel) |
| SEASON | **Summer** / **Autumn** (Toon and Painted only) |
| CC TIER | Command Center tier 1–6 on the map |
| BUILD | Buildings finished or under construction |
| SCENE | **Map** (the 64 × 64 test map) or **Gallery** (every building, all tiers, construction stages, every prop and terrain type) |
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

Classic and Pixel work this way.

### Retro, 3D Pixel, Toon and Painted: drawn live on the GPU

The **Retro**, **3D Pixel**, **Toon** and **Painted** styles skip the worker bake. Toon and Painted are never turned into an image, so they stay smooth at any zoom. Retro and 3D Pixel start from Painted and add pixel passes (see below):
1. **Meshes:** the same terrain shapes, building models and prop models become triangle meshes (`src/gpu/tessellate.ts`, `src/gpu/scene.ts`). Pixi has no depth buffer, so each model's parts are put in drawing order by an occlusion test: a part goes after another when it lies on the camera side of one of its faces; for overlapping parts, it compares which surface is closer on screen.
2. **Painting:** WebGL shaders paint every screen pixel each frame (`src/gpu/shaders.ts`). Each style has its own terrain, water and object shaders:
   - **Painted:** soft light with gentle colour bands; soft painted grass swaths and brush strokes; old stone slabs with moss in the gaps; light sky-blue water with a stone rim and foam; layered leaf clumps; swaying tall grass and canopies.
   - **Retro:** the Painted scene is drawn into a texture at the art resolution (1 px per 1/16 tile, at 2× and averaged down), then shown with hard square pixels (`pixelize` in `src/views/isoView.ts`, settings in `RETRO` in `src/gpu/styles.ts`). The pixels are locked to the world, so they don't crawl when the camera pans. Below zoom 1 it draws like Painted.
   - **3D Pixel:** built like the common "3D pixel art" shaders ([t3ssel8r-style write-up by David Holland](https://davidholland.netlify.app/articles/3d-pixel-art-rendering), [leopeltola's Godot outline/highlight shader](https://godotshaders.com/shader/3d-pixel-art-outline-highlight-post-processing-shader/), [Kyriota's Unity URP version](https://kyriota.com/2022/08/02/UnityPixelatedArtStyleInURP/), [The Code Cop's real-time pixel art](https://thecodecofficial.github.io/Blog/PixelArt/), [palette ordered dithering](https://godotshaders.com/shader/arbitrary-color-reduction-ordered-dithering/)):
     1. The Painted shaders, compiled with `#define PIXEL`, draw at the art resolution with no anti-aliasing. Light falls into hard bands of each material's 4 colours (cel shading); only a narrow strip where two bands meet is dithered with a 4×4 Bayer pattern locked to the world's pixels. Detail finer than a pixel is left out.
     2. The same meshes are drawn twice more with a G-buffer shader (`GBUF_FRAG` in `src/gpu/shaders.ts`): normals, then camera depth (24 bits). Pokémon are drawn black there, which marks them "raw".
     3. A final pass (`src/gpu/pixelPass.ts`) compares each pixel with its 4 neighbours: where a neighbour is farther away the nearer pixel gets a darker copy of its colour (a 1 px outline); on convex edges at the same depth the side facing the sun gets lighter (a highlight). Then every pixel snaps to the palette: a 64³ lookup table, built on the GPU, of the nearest of Painted's own material colours. Raw pixels (Pokémon) are copied untouched.
     4. Pixels are world-locked like Retro; below zoom 1 the same passes run at screen resolution. All numbers are in `PIXEL3D` in `src/gpu/styles.ts`.
   - **Pokémon are never resampled:** every unit sprite is placed on a whole-pixel corner, so its pixels land on the art-pixel grid and come out exactly as in the other styles.
   - **Toon:** flat colours with one hard shadow tone, ink lines at cliff tops and bottoms and along the shore, a white foam band, simple wave marks.
3. **Toon ink outlines:** every model part is convex, so its outline on screen is the convex hull of its corners. That hull, grown a few pixels, is drawn in ink just before the part, so the line shows wherever the part meets something behind it (`Builder` in `src/gpu/tessellate.ts`). Glass, decals and thin plates get no outline.
4. **Seasons:** Summer and Autumn are palettes per style (`src/gpu/palette.ts`, four tones per material). Switching swaps the palette texture with no rebuild.
5. **Settings:** outline sizes, shadow length and the colour grade per style are in `src/gpu/styles.ts`.
6. **Shared parts:** shadows reuse `ShadowGrids` (uploaded as a smooth texture), and fog, picking and units are shared with the other styles.

## Where things are

| Path | What |
| --- | --- |
| `src/config.ts` | Every number: tile size (16 px), cliff height, camera speeds and zoom limits, unit speeds and squad sizes, vision, fog, touch timings, spawn count |
| `src/sim/` | Renderer-free logic: map (`map.ts`), the test map and gallery (`scene.ts`), A* pathfinding, squads and orders, fog of war |
| `src/models/` | Building parts library (`parts.ts`) and all building designs (`buildings.ts`) |
| `src/packs/` | Pixel styles: `classic.ts`, `pixel.ts`, `retro.ts`; shared prop models and stamps (`common.ts`); building material patterns and base colours (`materials.ts`) |
| `src/render/` | The art bake: terrain G-buffer and shading, ray-traced sprites, shadows, atlas packing, the worker |
| `src/gpu/` | The Toon and Painted styles: palettes, style settings, model → triangle meshes (with Toon outlines), shaders, scene builder |
| `src/views/` | The isometric view (camera, picking, units, fog), runtime shaders |
| `src/input/`, `src/ui/` | Mouse, keyboard and touch; HUD, minimap, all display text (`strings.ts`) |
| `public/sprites/` | PMD Collab sprite sheets (see `CREDITS.md`) |

### Adding or changing an art style

A pixel style (`src/packs/types.ts`, `PixelPack`) decides how everything looks:
- **Colours:** ramps per material.
- **Shaders:** a terrain shader, a water shader and an object shader.
- **Shapes:** prop shapes and the tall-grass, decor and flame sprites.
- **Effects:** outlines, shadow style and the runtime grade.

Geometry, buildings and game logic are shared, so a new style only changes the look. To add a pixel style, copy a pack file, register it in `src/packs/index.ts`, and add its name to `src/ui/strings.ts`. A GPU style is a palette in `src/gpu/palette.ts`, settings in `src/gpu/styles.ts` and shaders in `src/gpu/shaders.ts`; add it to `GPU_PACKS`.
