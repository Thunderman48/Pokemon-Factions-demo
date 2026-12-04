# PokeWar view test

A test page for PokeWar's look: an **isometric view with height** (chosen on 2026-12-02; see `REPORT.md` for the original comparison of view styles) on a 64 × 64 test map, with five switchable **art styles**, every wiki building in a rustic fantasy village style (stone and timber, round towers, domes, thatch), shrines copied from the games, and a **gallery** to review designs side by side.

The map sits inside a Warcraft III-style boundary of hills, rock cliffs and forest that fades to black. The screen has an RTS console at the bottom (minimap, selection, portrait, command card), a resource bar top-right, and the art-test options in a **TEST OPTIONS** window top-left.

## Versions

| Version | Where | State |
| --- | --- | --- |
| **art-prototype-1.0** | [thunderman48.github.io/pokewar-art-test/1.0/](https://thunderman48.github.io/pokewar-art-test/1.0/) · git tag `art-prototype-1.0` (commit `989b480`) | Frozen: the finished art prototype (five art styles, the RTS polish pass, 8 × 8 altars). |
| **2.0** (in progress) | [thunderman48.github.io/pokewar-art-test/](https://thunderman48.github.io/pokewar-art-test/) | Six UI styles to pick from (TEST OPTIONS → UI). |

`docs/1.0/` is a clean build of the 1.0 tag; later builds never touch it.

## UI styles (2.0)

The HUD layout is the same in every style (StarCraft-style console, resource bar, options window); only the look changes, so the styles can be compared fairly. Pick one in **TEST OPTIONS → UI**. The page remembers the choice in this browser, and a link can set it: add `?ui=` plus `gen4`, `pmd`, `gen3`, `gen5`, `conquest` or `ruins` (for example [`?ui=pmd`](https://thunderman48.github.io/pokewar-art-test/?ui=pmd)).

| Style | Based on | What each HUD part copies |
| --- | --- | --- |
| **Gen 4** (`gen4`) | Diamond / Pearl / Platinum menus (the 1.0 look, unchanged) | White windows with a slate frame, ▶ cursor, Gen 4 battle HP bar |
| **Mystery Dungeon** (`pmd`) | Explorers of Sky: window frame and message box ([SkyTemple wiki: frame example](https://wiki.skytemple.org/images/e/e0/Frame_window_vertical_example.png), [frame colour map](https://wiki.skytemple.org/images/5/5b/Window_frame_colormap.png), [message box with portrait](https://wiki.skytemple.org/images/d/d4/ChangePortraitMidTextDemo.gif)) | Every window uses the glowing blue/white rounded frame on charcoal. The frame's eight pixel rows use colours sampled from the game. White text with black shadow, cyan names like the speaker name, yellow highlights, portrait in the same frame. Matches the PMD unit sprites. |
| **Gen 3** (`gen3`) | FireRed / LeafGreen battle screen ([Wikipedia](https://upload.wikimedia.org/wikipedia/en/f/f0/Pok%C3%A9mon_FireRed_first_battle.png)) | Windows and command card: the white command window with its purple-grey double frame. Console strip: the teal message box with its gold frame. Selection panel: the cream battle HP box with the olive frame, orange HP tag and green bar. Names in capitals. |
| **Gen 5** (`gen5`) | Black / White summary and battle screens ([summary](https://pokemon.fandom.com/wiki/File:TepigSummaryBW.png), [triple battle](https://pokemon.fandom.com/wiki/File:TripleBattleWh.png), pokemon.fandom) | Console: dark graph paper. Options title: a black header bar with teal text. Panels: light grey with diagonal-cut corners. Option names: dark label rows with • bullets. Command card: glossy bottom-screen buttons. HP: the arrow-shaped plate. Names in blue. |
| **Conquest** (`conquest`) | Pokémon Conquest battle screen ([Wikipedia](https://upload.wikimedia.org/wikipedia/en/a/a9/Pokemon_Conquest_gameplay.png)) | Soft parchment panels with rounded corners. Indigo title bars with white text, as in "Takatora / Charmander", used for the options title and the squad name. Indigo console with gold trim. Violet buttons for ? and Deselect. Army-red portrait frame and highlights. |
| **Ruins** (`ruins`) | My own style for this game: the Temple of Sinnoh / Snowpoint Temple shrines and the altars on the map | Pale stone slabs with chamfered corners and speckle. A dark teal frame with a heavier top lintel and a gold band, like the altars' gold rings. Teal stone console with a gold trim line and a carved groove. Labels in engraved capitals. |

Everything is drawn with CSS; no game graphics or fonts are copied. Fonts are free (OFL) Google Fonts:
- Pixelify Sans: Gen 4, Ruins
- DotGothic16: Mystery Dungeon, Conquest
- Tiny5: Gen 3
- Jersey 15: Gen 5
- Silkscreen: Ruins labels

The HP bars over units on the map follow the style too (`MAP_BARS` in `src/ui/uiStyles.ts`).

## What's on the page

| TEST OPTIONS row | Options |
| --- | --- |
| ART | **Classic** (Emerald / FireRed route pixels), **Pixel** (lush outlined pixel ruins), **Retro** (the Painted look through a pixelization shader: big square pixels, non-pixel below zoom 1), **Toon** (flat cartoon with ink outlines, non-pixel), **Painted** (hand-painted, non-pixel) |
| SEASON | **Summer** / **Autumn** (Toon and Painted only) |
| CC TIER | Command Center tier 1–6 on the map |
| BUILD | Buildings **Finished**, **Damaged** (smoke and fire on the roofs) or under **Construction** |
| SCENE | **Map** (the 64 × 64 test map) or **Gallery** (every building, all tiers, construction stages, every prop and terrain type) |
| FOG | StarCraft-style fog of war on/off · **+100 squads** stress test |
| UI | The HUD style under test (see [UI styles](#ui-styles-20)) |
| VERSION | This build, and a link that opens the frozen 1.0 |

The map has three height levels with ramps and stone stairs, and a river with walkable shallows, sand banks and a bridge. It also has ruins on a hilltop, tall grass that hides Pokémon, flower fields, and round, pine and autumn forests. All 11 wiki buildings sit in the player base, with the Mega Stone Mine on the middle plateau. A small enemy camp (red) sits in the east, hidden by fog until scouted.

### The HUD

Laid out like the real RTS consoles it copies, and skinned like Pokémon menus:

| Part | Reference | What's in it |
| --- | --- | --- |
| Bottom console | StarCraft (minimap lower left, [Liquipedia](https://liquipedia.net/starcraft/Minimap); controls, [StrategyWiki](https://strategywiki.org/wiki/StarCraft/Controls)) and Warcraft III | Minimap · selection panel · portrait · 3 × 3 command card |
| Selection, one squad | StarCraft unit info | Name, members, Gen 4 battle-style HP bar, current order, locked Skill and Passive slots (room for unlocks) |
| Selection, several squads | StarCraft's 12-unit group view + the Pokémon party screen ([party icons, Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_sprite)) | Up to 12 cells with portrait, member count and HP; click one to select just it, Shift+click to drop it |
| Portrait | StarCraft / WC3 portrait box | The PMD Collab portrait (Normal) of the selected Pokémon |
| Command card | StarCraft's order: Move, Stop, Attack / Patrol, Hold; grid hotkeys like [WC3's grid layout](https://etofok.github.io/Displaced-Grid-for-Warcraft-III/web/index) | Move (M), Stop (S), Attack (A) work; Patrol and Hold are shown but not wired; the other four slots are padlocked for later unlocks |
| Resource bar | Warcraft III's top bar | Berries, Stones, Mega Stones (wiki Economy), all 0 here. No supply count: the wiki uses upkeep ([WC3 upkeep](https://classic.battle.net/war3/basics/upkeep.shtml) is shown as a tax, not a cap) |

On phones the console is compact: minimap, name and HP (no portrait), and a 3 × 2 card.

## Controls

**PC (StarCraft / Warcraft III style)**
- Left click a Pokémon: select its squad. Left drag: box select. Shift adds to the selection.
- Right click on the ground: move. Right click on an enemy: attack.
- Command card or hotkeys: **M** then click = move, **A** then click an enemy = attack, **S** = stop. Esc or right click cancels.
- Hold **Alt** to show every HP bar (otherwise bars show on hover and selection, like Warcraft III).
- Pan with the screen edge, the arrow keys, or a middle-mouse drag. Zoom with the mouse wheel.

**Phone / tablet**
- Tap your squad: select it. Tap the ground: move. Tap an enemy: attack. **Deselect** button: clear the selection.
- Drag on the map: pan. Pinch: zoom.
- Hold a finger still for about half a second, then drag: box select.
- The command card works by tapping a button, then the map.
- **TEST OPTIONS** folds the options window away (folded by default on phones).

Tap or click the minimap to jump the camera. Clicks on the console never reach the map.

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

### Shared look rules (all five styles)

- **Organic edges** (`src/render/edges.ts`): water, paving, paths and tall grass use smooth fields blurred from the tile grid and bent by noise, so borders curve instead of stepping tile by tile (Warcraft III blends ground types at tile corners the same way).
- **Rock cliffs:** cliff outlines are cut diagonally where they step, natural rock everywhere except the ruin hilltop, which keeps the cut-stone wall.
- **Ground detail** (`src/sim/groundDetail.ts`): darker floor and leaf litter in forests, worn earth around buildings and along paths, scree under cliffs, reeds and lily pads at calm shores, logs, stumps, clover. Placed by rules, not by hand.
- **Boundary** (`src/sim/boundary.ts`): the 64 × 64 map is embedded in an 80 × 80 map. The 8-tile ring continues the edge tiles (the river runs out under it), rises into hills with rock cliffs, and is filled with forest and boulders. It is never walkable or on the minimap, and the fog draws it fading to black.
- **Taller buildings:** models are stretched 1.6× above 0.7 tiles (`stretchUp` in `src/models/parts.ts`); doors, crates, decals and lamps keep their shape.
- **Units:** a soft ground shadow per Pokémon, a thin team ring (green when selected), one Pokémon-style HP bar per squad (`src/views/hpBars.ts`); each frame stands on the ground marker from its PMD Shadow sheet. Units behind a building show as a team-coloured outline over it, like StarCraft II (`src/views/xray.ts`).
- **Team colours:** flags, banners, awnings and tents use blue or red cloth per owner.
- **VFX made for this game** (`src/views/vfx.ts`): soft smoke plumes, additive flickering fire and a warm glow for damaged buildings.
- **Ambient life** (`src/views/ambient.ts`): pale chimney smoke, sparkles on open water, butterflies over flowers, a flock of birds with ground shadows now and then. Flags wave in the GPU styles.
- All of these numbers are in `CONFIG.art` and `CONFIG.unitUi` in `src/config.ts`.

### Retro, Toon and Painted: drawn live on the GPU

The **Retro**, **Toon** and **Painted** styles skip the worker bake. Toon and Painted are never turned into an image, so they stay smooth at any zoom. Retro is Painted plus a pixelization pass (see below):
1. **Meshes:** the same terrain shapes, building models and prop models become triangle meshes (`src/gpu/tessellate.ts`, `src/gpu/scene.ts`). Pixi has no depth buffer, so each model's parts are put in drawing order by an occlusion test: a part goes after another when it lies on the camera side of one of its faces; for overlapping parts, it compares which surface is closer on screen.
2. **Painting:** WebGL shaders paint every screen pixel each frame (`src/gpu/shaders.ts`). Each style has its own terrain, water and object shaders:
   - **Painted:** soft light with gentle colour bands; soft painted grass swaths and brush strokes; old stone slabs with moss in the gaps; light sky-blue water with a stone rim and foam; layered leaf clumps; swaying tall grass and canopies.
   - **Retro:** the Painted scene is drawn into a texture at the art resolution (1 px per 1/16 tile, at 2× and averaged down), then shown with hard square pixels (`pixelize` in `src/views/isoView.ts`, settings in `RETRO` in `src/gpu/styles.ts`). The pixels are locked to the world, so they don't crawl when the camera pans. Below zoom 1 it draws like Painted.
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
| `src/sim/` | Renderer-free logic: map (`map.ts`), the test map and gallery (`scene.ts`), the boundary ring (`boundary.ts`), ground detail and decor rules (`groundDetail.ts`), A* pathfinding, squads and orders, fog of war |
| `src/models/` | Building parts library (`parts.ts`) and all building designs (`buildings.ts`) |
| `src/packs/` | Pixel styles: `classic.ts`, `pixel.ts`, `retro.ts`; shared prop models and stamps (`common.ts`); building material patterns and base colours (`materials.ts`) |
| `src/render/` | The art bake: terrain G-buffer and shading, ray-traced sprites, shadows, atlas packing, the worker |
| `src/gpu/` | The Toon and Painted styles: palettes, style settings, model → triangle meshes (with Toon outlines), shaders, scene builder |
| `src/views/` | The isometric view (camera, picking, units, fog), runtime shaders, unit rings and shadows (`rings.ts`), HP bars (`hpBars.ts`), damage VFX (`vfx.ts`), ambient life (`ambient.ts`), hidden-unit outlines (`xray.ts`) |
| `src/input/`, `src/ui/` | Mouse, keyboard, touch and command-card targeting; HUD console, minimap, pixel icons drawn in code (`icons.ts`), all display text (`strings.ts`); UI styles (`uiStyles.ts`, skins in `skins/*.css`, layout and the Gen 4 default in `src/style.css`) |
| `public/sprites/` | PMD Collab sprite sheets and portraits (see `CREDITS.md`) |

### Adding or changing an art style

A pixel style (`src/packs/types.ts`, `PixelPack`) decides how everything looks:
- **Colours:** ramps per material.
- **Shaders:** a terrain shader, a water shader and an object shader.
- **Shapes:** prop shapes and the tall-grass, decor and flame sprites.
- **Effects:** outlines, shadow style and the runtime grade.

Geometry, buildings and game logic are shared, so a new style only changes the look. To add a pixel style, copy a pack file, register it in `src/packs/index.ts`, and add its name to `src/ui/strings.ts`. A GPU style is a palette in `src/gpu/palette.ts`, settings in `src/gpu/styles.ts` and shaders in `src/gpu/shaders.ts`; add it to `GPU_PACKS`.
