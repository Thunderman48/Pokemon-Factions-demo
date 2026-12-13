# Pokémon Factions view test

A test page for Pokémon Factions' look: an **isometric view with height** (chosen on 2026-12-02; see `REPORT.md` for the original comparison of view styles) on a 64 × 64 test map, with six switchable **art styles** (2.4 added **Miniature**, a clay toy diorama), every wiki building in a rustic fantasy village style (stone and timber, round towers, domes, thatch), shrines copied from the games, and a **gallery** to review designs side by side.

The map sits inside a Warcraft III-style boundary of hills, rock cliffs and forest that fades to black. The page opens on a **title screen**, then a **main menu** and a **lobby**. In the game, the HUD can use nine whole-screen **layouts** copied from real RTS and Pokémon games, in two Pokémon **UI styles**. Squads and buildings can be clicked, and each shows its own panel and command card.

## Versions

| Version | Where | State |
| --- | --- | --- |
| **art-prototype-1.0** | git commit `989b480` | Frozen: the finished art prototype (five art styles, the RTS polish pass, 8 × 8 altars). Its build in `docs/1.0/` was removed on 2026-12-07. |
| **Demo Phase 1** (in progress) | `docs/` | Foundations for the demo (`plans/Roadmap.md`): fixed-tick deterministic simulation with commands, game data in JSON, English and Korean text, Munchlax, the StarCraft and Party Bar layouts only, and big maps (generated test maps, compressed chunks streamed near the camera, a benchmark). See REPORT.md → Demo Phase 1. |
| **2.4** | git history | 2.4 added the **Miniature** art style (clay models, flocked scenery, resin water, tilt-shift). Before that: title screen, main menu and lobby; Settings window; nine HUD layouts, StarCraft by default (2.2 replaced Warcraft III and Age of Empires II with seven new ones; 2.3 removed Touch Buttons); building and unit panels with wiki command cards; UI styles Gen 4 and Gen 5. |

Links can skip or preset things (handy for testing): `?play` goes straight into the game, `?layout=` picks a layout (`sc1`, `party`), `?ui=` picks a UI style (`gen4`, `gen5`), `?art=` picks an art style (`classic`, `pixel`, `retro`, `toon`, `painted`, `miniature`), and `?lang=` picks the language (`en`, `ko`). For example `?layout=party&ui=gen5&lang=ko&play`. Choices made in the page are remembered in this browser. The layout starts on StarCraft; 2.3 reset every browser to it once. The rename to Pokémon Factions (2026-12-07) reset every browser's saved layout, UI style and tilt-shift choice once.

## Start screen, main menu and lobby (2.1)

| Screen | Reference | What's in it |
| --- | --- | --- |
| **Title** | FireRed / Diamond / Black title screens: logo, blinking PRESS START, a scene behind | An original "Pokémon Factions" pixel wordmark drawn in code (not the Pokémon logo) over the test map, which pans slowly. Loading runs underneath and shows its progress. "TAP TO START" on touch screens. A small **DEV** button at the bottom right opens Dev Mode. |
| **Main menu** | The Pokémon start-menu list (▶ cursor) with StarCraft / Warcraft III's menu items | SOLO VS AI · MULTIPLAYER · SANDBOX · SETTINGS · CREDITS, with a help line for the chosen item. Arrow keys, Enter and Esc work. Credits lists the PMD Collab artists from `CREDITS.md`. |
| **Lobby** | Warcraft III / StarCraft II custom-game lobbies: player slots on the left, map preview on the right, Start at the bottom | You: faction Normal (Fire and Bug shown locked), team colour. Player 2: Computer with a difficulty choice ("AI not built yet"), Open in Multiplayer, none in Sandbox. Map preview and description. Layout, UI style and art style choices. PARTY (locked: the party menu comes later). START. |

**Solo vs AI** and **Sandbox** both open the test map; Sandbox adds the sandbox panel (below). **Multiplayer** opens its lobby with START disabled: it needs the peer-to-peer or server decision first.

## Settings

The in-game **MENU** button (top-left in most layouts, **F10**) opens a Settings window: Warcraft III's tabbed Options window, with rows drawn like the Pokémon OPTIONS screen (label on the left, choices on the right, ▶ on the chosen one). Esc or a click outside closes it.

| Tab | Rows |
| --- | --- |
| **Display** | LAYOUT (StarCraft / Party Bar) · LANGUAGE (English / 한국어; the default follows the browser, the choice is remembered, and changing it redraws every menu and the HUD at once) · UI (Gen 4 / Gen 5) · ART (**Classic**, **Pixel**, **Retro**, **Toon**, **Painted**, **Miniature**) · SEASON (Summer / Autumn, Toon, Painted and Miniature only) · VFX (**PMD style** by default, Pixel mix (HD-2D), Modern smooth, Toon / anime, Chunky low-res, Dithered 16-bit; remembered) · DAMAGE NUMBERS (Off / Merged / Per hit, remembered) · NUMBER SIZE (Small / **Medium**, remembered) · TILT-SHIFT (On / Off, Miniature only, remembered in this browser) |
| **Test** | BUILD (Finished / Damaged / Construction) · SCENE (Map / Gallery) · TEST MAP (64 hand-made, or generated 96 / 128 / 192 / 256, for measuring big maps) · FOG on/off · +100 squads stress test · BENCHMARK (pans the map at five zoom levels with 100 squads and shows speed and memory, with a Copy button) · SCREEN (what the browser reports: window and visible size, safe areas, pixel ratio, game area; for a screenshot if a tablet cuts the screen off) · FPS and counts |
| **About** | Version, credits note |

In the game, the window also has **QUIT TO TITLE**. The small wrench button next to MENU opens just the Test tab, so the art-test controls stay one click away.

## Sandbox and Dev Mode (Phase 2)

Sandbox (main menu → SANDBOX) docks a 260 px panel on the right, like the Age of Empires II scenario editor; the game view and HUD shrink to its left.

| Tab | What |
| --- | --- |
| **Units** | SIDE: You / Enemy (whose units you place and command; the fog follows that side). The Pokémon grid: pick one, then click the map to place full squads; right click, Esc or the same button again stops. |
| **Players** | Per side: Berries, Stones, Mega Stones (number boxes) and TIER 1–6. The HUD shows your side's resources and tier. |
| **Tools** | HEAL 25% / 100% and DAMAGE 25% / 100% (click a squad), AREA BLAST 100 HP · 2 tiles (click a spot), FOG, DAMAGE NUMBERS, RESET. |
| **Dev** | Dev Mode only (title screen → DEV): choices waiting for the owner, lasting for the session: PORYGON BEAM (Shed / Sparks / Dissolve / Shatter), PORYGON HIT (Texture grid / Square burst / Square ring / Glitch), REVIVE WAIT (1 / 2 / 3 s), SQUAD SIZES (4-3-2-2 / 5-3-1-1 / All 15 / All 20), TREE WALK SPEED (50 / 65 / 80 %), FOREST SIGHT (1.5 / 2 / 3 tiles a tree), TREE TRUNK (0.15 / 0.25 / 0.35 tiles). The ones that change the match are sent as a command and stay in step. **TEST FIGHT** places one squad of every Pokémon facing an enemy row. |
| **Lab** | Dev Mode only: the movement lab. Twelve test scenes on the Lab map (Walk, Gap, Army (40), Push, 4 v 4, 4 v 2, 20 v 20, Ranged, Corner, Forest, Sizes, Charge), each played the same way every time. The OLD / NEW row holds the movement trials (step 2, collision: Bodies Old / Soft / Core + space / Solid / StarCraft II (the rebuilt model: navmesh paths, SC2 steering and collision); Give way; Enemies; Body size; and the StarCraft II rows: idle allies, push rounds, faster unit's share, avoid clearance, look-ahead, separation, flocking, magic box, blocked arrival, range measured, melee reach), sent as commands so they stay in step. The movement overlay (navmesh, hit boxes, bodies, spots, targets, short paths, speed, pushes, squads) has a colour legend. A bar on the map has pause, one tick, speed ×0.25 / ×0.5 / ×1, restart and the scene's name. |

Every sandbox action is a command, like orders, so it stays in sync in multiplayer later.

## UI styles

The owner kept two of the six 2.0 styles (2026-12-04); Mystery Dungeon, Gen 3, Conquest and Ruins were removed.

| Style | Based on | What each HUD part copies |
| --- | --- | --- |
| **Gen 4** (`gen4`) | Diamond / Pearl / Platinum menus (the 1.0 look) | White windows with a slate frame, ▶ cursor, Gen 4 battle HP bar |
| **Gen 5** (`gen5`) | Black / White summary and battle screens ([summary](https://pokemon.fandom.com/wiki/File:TepigSummaryBW.png), [triple battle](https://pokemon.fandom.com/wiki/File:TripleBattleWh.png), pokemon.fandom) | Console: dark graph paper. Window titles: a black header bar with teal text. Panels: light grey with diagonal-cut corners. Option names: dark label rows with • bullets. Command card: glossy bottom-screen buttons. HP: the arrow-shaped plate. Names in blue. |

Everything is drawn with CSS; no game graphics or fonts are copied. Fonts are free (OFL) Google Fonts: Pixelify Sans (Gen 4, title) and Jersey 15 (Gen 5). The HP bars over units on the map follow the style too (`MAP_BARS` in `src/ui/uiStyles.ts`).

## Layouts

The HUD builds every part once; a layout only places, shows or hides the parts. Pick one in the lobby or in Settings → Display. On 2026-12-07 the owner kept two: **StarCraft** as the main layout and **Party Bar** as the second option (StarCraft II, Squad Cards, Unit Row, Side Bar, Minimal, Radial Menu and the Pokémon Factions layout were removed).

| Layout | Reference | Placement |
| --- | --- | --- |
| **StarCraft** (`sc1`, default) | StarCraft's in-game console ([Wikipedia: Zerg colony](https://en.wikipedia.org/wiki/File:Zerg_colony_(StarCraft).png)) | One full-width console at the bottom: minimap, selection, portrait, command card. Resources top-right, MENU top-left. |
| **Party Bar** (`party`) | Pikmin's squad counter and the Pokémon party screen (from memory) | A column down the left edge with **one row per party slot**: icon, name, slot type, squads alive and an HP bar for that species. Click a row to select all its squads. Empty and locked slots keep their row (room for unlocks). Minimap top-right; selection and command card at the bottom. |

Every layout has a phone version: compact strip or floating panels, no horizontal scroll.

## The HUD

| Part | Reference | What's in it |
| --- | --- | --- |
| Command card | Warcraft III's 4 × 3 grid ([grid hotkeys](https://etofok.github.io/Displaced-Grid-for-Warcraft-III/web/index)); StarCraft's order (Move, Stop, Attack / Patrol, Hold) and its Build sub-menu | Buttons per selection, from the wiki (below). **Only Move (M), Stop (S) and Attack (A) work.** Every other button shows its tooltip and "Not in this test yet". Padlocks show why a button is locked. A small corner arrow marks buttons that open a sub-card; Back or Esc closes it. |
| Tooltip | Warcraft III's tooltip box above the command card | Name, hotkey, cost (resource types only: the wiki has no final numbers), the wiki description, and the lock reason. Hover with a mouse; tap on touch. |
| Selection, one squad | StarCraft unit info + the Pokémon battle HP box | Name, class, members as pips, HP, stamina (workers), current order, held item (none yet) and passive. Enemy squads are tagged. |
| Selection, building | StarCraft's building info | Name, owner, CC tier, HP, Under construction, occupancy where the wiki gives it (e.g. Pokémon Center 0/2), wiki description, and a picture of the building in the current art style. |
| Selection, several squads | StarCraft's 12-unit group view + the Pokémon party screen | Up to 12 cells with portrait, member count and HP; click one to select just it, Shift+click to drop it |
| Resources | Warcraft III's top bar | Berries, Stones, Mega Stones, upkeep, captured points (wiki Economy), all 0 here |

**Command cards (from the wiki):**
- **Fighter squads:**
  - Move, Stop, Attack, Patrol, Hold Position
  - Reinforce
  - Evolve: Eevee opens a sub-card with all 8 Eeveelutions
  - Mega Evolve: locked without the Mega item
  - the kit's 3 skills: skill 1 ready; skills 2–3 locked by research or by the evolution stage
- **Workers (Bidoof):**
  - Move, Stop, Gather, Return Cargo, Hold
  - Reinforce, Evolve
  - **Build…**, a sub-card with all 11 buildings
  - the 3 worker skills
  - Emergency Shelter, locked by research
- **Command Center:** Train Worker, Upgrade Tier, Set Rally Point, Emergency Shelter.
- **Training Ground:** one Train button per free party slot, with the party icon; empty slots are locked.
- **Pokémon Lab:** Economy, Defense and War research and Class Upgrades, each a sub-card with that line's research.
- **Regigigas's Altar:** the three Regi shards and Train Regigigas (locked below tier 4).
- **Arceus's Altar:** Make Plate (two pages, 18 Plates) and Train Arceus (locked below tier 5).
- **Other buildings:**
  - Pokémon Center: Heal Inside, Release All, Rally
  - Campfire: Heal Inside, Release All
  - Safe House: Release All
  - Watchtower: Attack, Stop
  - Stone Converter: Convert Stones
  - Storehouse and Mega Stone Mine have no buttons
- **Enemy buildings:** information only.

## The map

The map has three height levels with ramps and stone stairs, and a river with walkable shallows, sand banks and a bridge. It also has ruins on a hilltop, tall grass that hides Pokémon, flower fields, and round, pine and autumn forests. All 11 wiki buildings sit in the player base, with the Mega Stone Mine on the middle plateau. The player has Eevee, Zigzagoon, Munchlax and a Bidoof worker squad (squad sizes follow the wiki's placeholder numbers: 4 for first-stage Pokémon, 2 for Kangaskhan). A small enemy camp (red) sits in the east, hidden by fog until scouted. **Gallery** (Settings → Test → Scene) shows every building, all tiers, construction stages, every prop and terrain type.

## Controls

**PC (StarCraft / Warcraft III style)**
- Left click a Pokémon: select its squad. Left drag: box select. Shift adds to the selection.
- Left click a building: select it (its outline lights up in your team colour). Units in front of a building win the click.
- Right click on the ground: move (fighting enemies met on the way). Right click on an enemy: attack.
- Right drag a box: attack every enemy squad in it (nearest first, then the next).
- Command card or hotkeys: **M** then click = move (fights on the way), **G** then click = move only (ignores enemies), **A** then click = attack an enemy or attack-move to a spot, **P** then click = patrol, **S** = stop, **H** = hold position. Esc closes a sub-card, then cancels targeting.
- Reinforce button: one press heals 1% of max HP every second for 5 s; two quick presses turn on a repeat that heals whenever the squad is hurt (lit while on; two quick presses again turn it off).
- **Ctrl+1–9**: save a control group · **1–9**: select it (twice quickly: jump the camera) · **Shift+1–9**: add to it. The group buttons above the console do the same.
- Double-click or Ctrl+click a Pokémon: select every squad of that Pokémon on screen.
- **F10** or MENU: Settings. The wrench: test options.
- Party Bar: click a row to select every squad of that Pokémon.
- Hold **Alt** to show every HP bar (otherwise bars show on hover and selection, like Warcraft III).
- Pan with the screen edge, the arrow keys, or a middle-mouse drag. Zoom with the mouse wheel.

**Phone / tablet**
- Tap your squad: select it. With squads selected, tap the ground: move; tap an enemy: attack. With nothing selected, tap a building: select it. **Deselect** button: clear the selection.
- Drag on the map: pan. Pinch: zoom.
- Hold a finger still for about half a second, then drag: box select.
- Command card: tap a button (its tooltip shows), then the map for Move, Attack or Patrol. Attack, then drag: attack every enemy in the box.
- Double-tap your squad: every squad of that Pokémon on screen. Group buttons: tap selects, long press saves.

Tap or click the minimap to jump the camera. Clicks on the HUD never reach the map.

## Run locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in docs/ (what GitHub Pages serves)
npm test           # determinism, data, text, map and painting checks (Vitest)
npm run sprites    # re-download the PMD sprites and regenerate CREDITS.md
```

## Hosting (GitHub Pages)

GitHub Pages serves the built page from the `docs/` folder on `main` ("Deploy from a branch"). Set it up once: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder: `/docs`**. If Pages is set to the root folder instead, the page forwards to `docs/` itself.

After changing code, run `npm run build` and commit the updated `docs/` folder along with the source. Old build files are kept, so a browser that cached the previous page can still load it.

## How the art works

All terrain, building and prop art is drawn by code; there are no image files except the PMD Pokémon sprites. When you pick an art setting, a Web Worker paints the whole map in one to a few seconds, showing its progress:

1. **Terrain:**
   - Each pixel of the map is computed in iso: which surface it shows, where that is in the world, and its depth.
   - The pixel then gets sun light and shadows (from cliffs and from objects), ambient occlusion, rims and outlines.
   - Last, the art pack's terrain shader picks its colour (`src/render/terrain.ts`).
2. **Props and buildings** are 3D models made of simple shapes. Each sprite pixel shoots one ray, so lighting, self-shadowing and outlines match the terrain (`src/render/trace.ts`).
3. **Output:** 1024 px terrain chunks, plus "occluder" cut-outs of cliffs so Pokémon walking behind them are hidden. Occluders are packed per chunk.
4. **Compressed, streamed near the camera (Phase 1):** the worker then stores every chunk and occluder page as a lossless PNG. The view (`src/views/chunkStream.ts`) unpacks only the chunks near the screen, nearest first and with a margin, together with their occluders, trees, rocks and tall grass, and frees chunks far away. The chunks on screen are unpacked before new art is shown. On a 256 × 256 map this keeps about 6 chunks on the GPU instead of 45, and the page's memory at about 75 MB instead of 550 MB.
5. **Runtime shaders:** animated water, wind sway on trees and tall grass, and a colour grade per pack.

Classic and Pixel work this way. Two speed-ups in Phase 1 keep the pictures identical (checked by `tests/bakeStable.test.ts`): terrain shadows skip the sun ray where nothing ahead can be taller, and each chunk only visits the shapes and decor that can touch it.

### Shared look rules (all styles)

- **Organic edges** (`src/render/edges.ts`): water, paving, paths and tall grass use smooth fields blurred from the tile grid and bent by noise, so borders curve instead of stepping tile by tile (Warcraft III blends ground types at tile corners the same way).
- **Rock cliffs:** cliff outlines are cut diagonally where they step, natural rock everywhere except the ruin hilltop, which keeps the cut-stone wall.
- **Ground detail** (`src/sim/groundDetail.ts`): darker floor and leaf litter in forests, worn earth around buildings and along paths, scree under cliffs, reeds and lily pads at calm shores, logs, stumps, clover. Placed by rules, not by hand.
- **Boundary** (`src/sim/boundary.ts`): every map is embedded in a map 16 tiles bigger (the 64 × 64 test map in an 80 × 80 one). The 8-tile ring continues the edge tiles (the river runs out under it), rises into hills with rock cliffs, and is filled with forest and boulders. It is never walkable or on the minimap, and the fog draws it fading to black.
- **Taller buildings:** models are stretched 1.6× above 0.7 tiles (`stretchUp` in `src/models/parts.ts`); doors, crates, decals and lamps keep their shape.
- **Units:** a soft ground shadow per Pokémon, a thin team ring (green when selected), one Pokémon-style HP bar per squad (`src/views/hpBars.ts`); each frame stands on the ground marker from its PMD Shadow sheet. Units behind a building show as a team-coloured outline over it, like StarCraft II (`src/views/xray.ts`).
- **Team colours:** flags, banners, awnings and tents use blue or red cloth per owner.
- **VFX made for this game** (`src/views/vfx.ts`): soft smoke plumes, additive flickering fire and a warm glow for damaged buildings.
- **Ambient life** (`src/views/ambient.ts`): pale chimney smoke, sparkles on open water, butterflies over flowers, a flock of birds with ground shadows now and then. Flags wave in the GPU styles.
- All of these numbers are in `CONFIG.art` and `CONFIG.unitUi` in `src/config.ts`.

### Retro, Toon, Painted and Miniature: drawn live on the GPU

The **Retro**, **Toon**, **Painted** and **Miniature** styles skip the worker bake. Toon, Painted and Miniature are never turned into an image, so they stay smooth at any zoom. Retro is Painted plus a pixelization pass (see below):
1. **Meshes:** the same terrain shapes, building models and prop models become triangle meshes (`src/gpu/tessellate.ts`, `src/gpu/scene.ts`). Pixi has no depth buffer, so each model's parts are put in drawing order by an occlusion test: a part goes after another when it lies on the camera side of one of its faces; for overlapping parts, it compares which surface is closer on screen.
2. **Painting:** WebGL shaders paint every screen pixel each frame (`src/gpu/shaders.ts`). Each style has its own terrain, water and object shaders:
   - **Painted:** soft light with gentle colour bands; soft painted grass swaths and brush strokes; old stone slabs with moss in the gaps; light sky-blue water with a stone rim and foam; layered leaf clumps; swaying tall grass and canopies.
   - **Retro:** the Painted scene is drawn into a texture at the art resolution (1 px per 1/16 tile, at 2× and averaged down), then shown with hard square pixels (`pixelize` in `src/views/isoView.ts`, settings in `RETRO` in `src/gpu/styles.ts`). The pixels are locked to the world, so they don't crawl when the camera pans. Below zoom 1 it draws like Painted.
   - **Pokémon are never resampled:** every unit sprite is placed on a whole-pixel corner, so its pixels land on the art-pixel grid and come out exactly as in the other styles.
   - **Toon:** flat colours with one hard shadow tone, ink lines at cliff tops and bottoms and along the shore, a white foam band, simple wave marks.
   - **Miniature:** a clay toy diorama; see the next section.
3. **Toon ink outlines:** every model part is convex, so its outline on screen is the convex hull of its corners. That hull, grown a few pixels, is drawn in ink just before the part, so the line shows wherever the part meets something behind it (`Builder` in `src/gpu/tessellate.ts`). Glass, decals and thin plates get no outline.
4. **Seasons:** Summer and Autumn are palettes per style (`src/gpu/palette.ts`, four tones per material). Switching swaps the palette texture with no rebuild.
5. **Settings:** outline sizes, shadow length and the colour grade per style are in `src/gpu/styles.ts`.
6. **Shared parts:** shadows reuse `ShadowGrids` (uploaded as a smooth texture), and fog, picking and units are shared with the other styles.

### Miniature (2.4): a clay toy diorama

The owner asked for a "3D clay-like small miniature" look, with a toy-town reference picture. What I found and how it was used:

- **Miniature faking (tilt-shift):** a photo looks like a tiny model when it is sharp only in a band and blurred above and below it (a shallow depth of field, as when a camera is close to something small), with stronger colours ([Wikipedia: Miniature faking](https://en.wikipedia.org/wiki/Miniature_faking), [a Berkeley class project](https://inst.eecs.berkeley.edu/~cs194-26/fa17/upload/files/projFinalAssigned/cs194-26-acw/mini.html)). Game engines do it as a blur that grows with screen height ([PlayCanvas](https://app.unpkg.com/playcanvas@2.8.2/files/scripts/posteffects/posteffect-verticaltiltshift.js), [luma.gl](https://luma.gl/docs/api-reference/shadertools/shader-passes/tilt-shift)) or by depth ([Godot](https://godotshaders.com/shader/depth-based-tilt-shift/), [Unity](https://docs.unity3d.com/352/Documentation/Components/script-TiltShift.html)). Pixi has no depth buffer, so this uses the screen-height kind: `TiltShiftFilter` in `src/views/filters.ts`, two 9-tap Gaussian passes, sharp across the middle half of the view above the HUD, up to 3 px of blur at the top and bottom, plus a little extra saturation where it blurs. HP bars and the HUD are never blurred.
- **Main game reference:** *The Legend of Zelda: Link's Awakening* (2019), with "toy-like characters, diorama-like worlds", plasticine-looking models and tilt-shift ([Wikipedia](https://en.wikipedia.org/wiki/The_Legend_of_Zelda:_Link%27s_Awakening_(2019_video_game)), [Zelda Dungeon interview](https://www.zeldadungeon.net/links-awakening-graphics-director-sheds-light-on-the-remakes-diorama-inspired-visuals/)). Also *Tiny Glade*: "soft, rounded shapes, warm lighting, pastel palette" ([Shacknews](https://shacknews.com/article/141431/tiny-glade-review-score)).
- **Clay shading** (`MINI_*` shaders in `src/gpu/shaders.ts`):
  - **Wrap lighting:** light spills past the shadow line, which fakes the softness of light scattering inside clay ([Sloan et al., wrap lighting](https://cim.mcgill.ca/~derek/files/publication-files/jgt_wrap_final.pdf)).
  - **Warm terminator:** clay scatters red light furthest, so the light-to-shadow band gets a warm tint ([Arnold subsurface docs](https://help.autodesk.com/cloudhelp/ENU/AR-Core/files/ac-shading/ac-surface-shaders/ac-standard-surface/arnold_user_guide_ac_standard_surface_ac_standard_subsurface_html.html)).
  - **The stylized stack:** cool sky and warm ground ambient, a broad soft sheen (sharper gloss on roofs, Poké Balls and signs), and a soft rim light ([Unity stylized shading talk](https://www.slideshare.net/slideshow/learn-how-to-do-stylized-shading-with-shader-graph-unite-copenhagen-2019/179584810), [Team Fortress 2 shading paper](https://www.cs.princeton.edu/courses/archive/fall07/cos597B/papers/mitchell-team-fortress.pdf)).
  - **Handmade look:** soft lumps and thumbprint dents from low-frequency noise on the surface normal ([joebinns/clay](https://www.github.com/joebinns/clay)).
- **Clay modelling** (`roundedBox` / `roundedCyl` in `src/gpu/tessellate.ts`): box and cylinder parts get rounded edges, like pinched clay blocks. Each part is still one convex shape, so drawing order and picking are unchanged. Thin parts (frames, planks, signs), glass and decals stay sharp. The edge size is in `CONFIG.art.miniature`.
- **Model-railway scenery:** layered ground (base colour, fine flock grass with tufts, foam-clump trees with a grainy flock surface, plaster paths and cliffs) and glossy poured-resin water with a deep-to-shallow gradient, a bright highlight and a meniscus line at the shore ([Woodland Scenics, anatomy of a diorama](https://news.bachmann.co.uk/2020/05/woodland-scenics-anatomy-of-a-diorama), [Trains.com scenery products](https://www.trains.com/?p=183166)).
- **Palette** (`MINI_SUMMER` / `MINI_AUTUMN` in `src/gpu/palette.ts`): saturated toy greens, orange and red roofs, cream plaster, warm sand, bright blue water, from the reference picture.
- **Units:** Pokémon keep the same soft shadow and team ring as in the other styles. Round clay figure bases were tried and removed at the owner's request.

## Where things are

| Path | What |
| --- | --- |
| `src/data/*.json` | All game data and gameplay numbers: species (the whole Normal roster), the wiki's placeholder combat numbers (`combat.json`), movement-feel numbers (`engine.json`), test party, buildings, research, plates, held items. Checked at start-up (`src/data/index.ts`) |
| `src/config.ts` | Look, camera and input numbers: tile size (16 px), cliff height, camera speeds and zoom limits, fog look, touch timings |
| `src/sim/` | The deterministic simulation (no drawing, runs in Node for tests): the world on a fixed 20-tick clock (`world.ts`), commands (`commands.ts`), a match = world + commands by tick (`match.ts`), state hash and diff for desync checks (`hash.ts`), safe math (`fmath.ts`), seeded random (`rng.ts`), map (`map.ts`), the test map and gallery (`scene.ts`), generated test maps (`testMapGen.ts`), the boundary ring, ground detail, A* pathfinding, fog of war (view state, per team) |
| `src/client/` | Local-player state: selection (`selection.ts`), the fixed-step loop (`loop.ts`), the benchmark (`benchmark.ts`) |
| `src/i18n/` | All display text: `en.ts` and `ko.ts` (same keys, checked by a test). `src/ui/strings.ts` picks the language |
| `tests/` | Vitest: determinism, the banned-math guard, data, text keys, map fingerprints, generated maps, painting fingerprints |
| `scripts/checks/` | Browser checks with Playwright: play, mouse orders, language switch, big maps, benchmark |
| `src/models/` | Building parts library (`parts.ts`) and all building designs (`buildings.ts`) |
| `src/packs/` | Pixel styles: `classic.ts`, `pixel.ts`, `retro.ts`; shared prop models and stamps (`common.ts`); building material patterns and base colours (`materials.ts`) |
| `src/render/` | The art bake: terrain G-buffer and shading, ray-traced sprites, shadows, atlas packing, the worker |
| `src/gpu/` | The Toon, Painted and Miniature styles: palettes, style settings, model → triangle meshes (with Toon outlines), shaders, scene builder |
| `src/views/` | The isometric view (camera, picking, units drawn between ticks, fog redrawn only where it changed), Classic/Pixel chunk streaming (`chunkStream.ts`), runtime shaders, unit rings and shadows (`rings.ts`), HP bars (`hpBars.ts`), damage VFX (`vfx.ts`), ambient life (`ambient.ts`), hidden-unit outlines (`xray.ts`) |
| `src/input/`, `src/ui/` | Mouse, keyboard, touch and command-card targeting. HUD (`hud.ts`), command cards from the wiki (`commandCards.ts`), tooltips, Settings window (`settings.ts`), title / menu / lobby (`screens.ts`, wordmark in `wordmark.ts`), minimap, pixel icons drawn in code (`icons.ts`), the current language's text (`strings.ts`). UI styles: `uiStyles.ts`, skins in `skins/*.css`, the Gen 4 default and the StarCraft layout in `src/style.css`. Layouts: `layouts.ts` and `layouts/*.css` |
| `public/sprites/` | PMD Collab sprite sheets and portraits (see `CREDITS.md`) |

### Adding or changing an art style

A pixel style (`src/packs/types.ts`, `PixelPack`) decides how everything looks:
- **Colours:** ramps per material.
- **Shaders:** a terrain shader, a water shader and an object shader.
- **Shapes:** prop shapes and the tall-grass, decor and flame sprites.
- **Effects:** outlines, shadow style and the runtime grade.

Geometry, buildings and game logic are shared, so a new style only changes the look. To add a pixel style, copy a pack file, register it in `src/packs/index.ts`, and add its name to `src/ui/strings.ts`. A GPU style is a palette in `src/gpu/palette.ts`, settings in `src/gpu/styles.ts` and shaders in `src/gpu/shaders.ts`; add it to `GPU_PACKS`.
