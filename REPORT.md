# View style comparison

**Decision (2026-12-02):** the owner chose **style 3, isometric with height**. Styles 1, 2 and 4 were removed from the page. The comparison below is kept as the record of why.

## Art packs (December 2026)

Four switchable art packs, all on the isometric view, all drawn by code (no image files except the PMD Pokémon). Switch with the **ART** row; compare buildings in the **Gallery** scene.

| Pack | Based on your references | Look | Runtime shaders | Paint time (desktop, tile 24) |
| --- | --- | --- | --- | --- |
| **Gen 3** | 1 (Emerald / FireRed route) | Teal grass with tufts, mint rims around paths, rock-lump ledges with dark outlines, flat colour bands | Water shimmer, light wind | ~1.3 s |
| **Lush** | 2, 3, 4, 7 (Restorake, forest statue, mossy ruins, autumn stairs) | Saturated greens with blob shadows and leaf tufts, mossy stone-block cliffs, cobbled ruins, dark purple outlines, heavy shadows | Wind sway, livelier water, warm grade + vignette | ~2.4 s |
| **Painterly** | 6, 8, grass tutorial | No outlines, dithered soft light, long cool shadows, brush-stroke grass, warm stone | Soft haze grade, gentle water and wind | ~1.7 s |
| **Storybook** | Pillar ruins with pond, cartoon rock sheet, autumn ruins with stream | Not pixel at all: drawn live by GPU shaders at screen resolution, so zooming stays smooth. Soft painted light, blobby trees, stylised stones and cracked paving, depth-coloured water with organic banks. **SEASON** row: Summer / Autumn (gold and red trees, fallen leaves, teal stream). Pokémon buildings only | Everything (terrain, water, objects, wind, flame) | ~0.8 s (tier 6 map ~1.2 s) |
| **Painted** | 9, 11 (hand-painted buildings, low-poly tiles) | Non-pixel: smooth low-poly terrain facets, smooth gradients, thick cartoon outlines, soft shadows; only the Pokémon stay pixel | Smooth water, colour grade | ~1.1 s |

Paint time is measured in headless Chrome on the build machine; an iPad will be slower. A progress message shows while it paints.

**Buildings:** each of the 11 wiki buildings has a medieval and a Pokémon (Gen 1–3 towns) design, plus an under-construction stage. The Command Center has 6 tiers:
- **Medieval:** timber hall → stone hall → keep → walled keep → castle → grand castle with a Mega Stone beacon.
- **Pokémon:** town house → two-storey hall → Gym → domed Gym → League hall → League castle.

The Altar has a Regigigas and an Arceus variant.

**Palettes (Lush and Painterly):** a new **PALETTE** row recolours these two packs with real Lospec palettes.
- **Why:** from afar, Lush looked dirty and Painterly looked washed out.
- **Options:**
  - **Lush:** Original, Resurrect 64, Sweet Canyon, Endesga 32, Lospec 500
  - **Painterly:** Original, Apollo, Lospec 500, Resurrect 64, Journey
- **How strict:** only the palette's colours are used. The big surfaces (grass, water, dirt, sand, stone, trees) use ramps hand-picked from each palette; everything else is matched to the nearest palette colour. Each palette also gets a lighter colour grade: less vignette and warmth for Lush, much less haze for Painterly.
- **Unchanged:** Original is exactly as before.
- **Speed:** painting time is the same, about 1.4–1.8 s.
- **Limit:** Endesga 32 has only 3 greens, so its grass has fewer shades than the others.
- **Credits:** in `CREDITS.md`.

**Storybook notes:**
- The old packs are unchanged.
- While Storybook is active, BUILDINGS is locked to Pokémon (Medieval greyed out), and the SEASON row works only in this style.
- Performance:
  - On the software GPU here it runs at about 6 FPS, against 15 for Gen 3 (iPad emulation: 4 against 5). Every screen pixel is painted by a shader each frame, so it costs more GPU than the baked packs.
  - On a real GPU this should be fine, but please check the on-screen FPS on your iPad.
  - If it is slow, the cheapest fix is fewer noise layers in the grass shader.
- Pokémon stay PMD pixel sprites, as asked.

**Open / guesses:**
- Building footprints (Command Center 5×5, Center 4×3, others 2×2 to 5×4) and where they sit on the map are my placement.
- Altars come in two variants because the wiki names two hero altars.
- The tile size switch is kept, but the art is tuned for 24 px tiles.
- On the map, the CC TIER and BUILD rows apply to every building; the gallery shows all of them at once.


My first impressions from building the test. Your own play on a real PC and phone should decide.

**About performance numbers:** I could only test in a headless browser with a software-emulated GPU, so the FPS numbers here are much lower than a real device will show. They are useful only for comparing the styles with each other. Please check the on-screen FPS on your PC and phone.

| | 1 Flat | 2 Top-down + height | 3 Isometric | 4 3D ground |
| --- | --- | --- | --- | --- |
| PMD sprites fit the angle | Best: this is the angle they were drawn for | Same as 1 | OK. They are drawn for a front/top view, so they look a little "flat on the diamond grid", but diagonal walking uses the diagonal sprite rows and looks natural | Good. Sprites face the camera like Octopath; at the screen edges the 3D ground perspective makes them feel slightly pasted on |
| Telling squads apart | Easy | Easy | Easy; units overlap a bit more because iso packs more depth into each screen row | Easy up close. Far squads get small because of perspective |
| Clicking the right unit near trees and cliffs | Easy | Easy. Units behind the plateau's north edge are hidden but can still be clicked | Hardest of the 2D styles. Tall trees and cliff walls cover more units, because "behind" is up-left as well as up | Similar to iso. Raycasting makes ground clicks on cliffs exact |
| Cliffs, ramp, high ground | Weakest. The plateau reads only through its colour and the thin rock rim | Clear: cliff faces and stairs, like Pokémon ledges | Clearest. You see two cliff faces and the ramp side | Clear, and the depth looks natural |
| On a phone (emulated) | Good. Simple and readable | Good | Good, but the diamond map wastes screen corners on a tall phone screen | Works. Pinch zoom changes the camera distance |
| FPS, base scene → +100 squads (239 Pokémon), software GPU | 19 → 14 | 18 → 12 | 19 → 12 | 25 → 16 |
| How hard to build the full game | Easiest | Easy (+ cliff art and depth rules) | Medium: depth sorting, and every building and resource needs iso art | Hardest: 3D maps, a camera, 3D building models or textured boxes, and lighting |

## Notes per style

**1. Top-down, flat.** The closest match to Mystery Dungeon. The simplest to build and to click. High ground is hard to see: the fog shows that a plateau blocks vision, but the art barely does. If you pick this style, the plateau will probably need stronger walls or colour.

**2. Top-down with height.** Keeps the PMD sprites at their natural angle and shows cliffs and the ramp the way the Gen 3 games show ledges. The cliff's north, east and west sides are only thin edges, as in the Pokémon games. Buildings show their front wall and roof.

**3. Isometric with height.** Looks the most like a classic RTS and makes terrain height the easiest to read. It costs more: every terrain piece and building needs iso art. The test generates it from the same textures, but hand-made iso art would look better. More units get hidden behind props.

**4. 3D ground, 2D sprites.** The only style where camera tilt, height and later effects come almost for free. It is also the easiest to move to a non-pixel art style (see README, "Trying another art style later"). Sprites always face the camera, and their depth comes from their feet so they never cut into cliffs behind them. `CONFIG.view3d.spriteFacing = 'upright'` switches to sprites standing vertically in the world, which lean near the screen edges.

## What works

- All four styles show the same scene and the same live state; keys 1–4 or the buttons switch instantly. The camera keeps its centre and zoom.
- Tile size 16 / 24 / 32 and both building looks (Town / PMD) work in every style.
- Camera: edge pan, arrow keys, middle-drag, wheel zoom to cursor; touch drag and pinch.
- Selection: click or tap any member to select its whole squad, mouse box select (Shift adds), touch hold-then-drag box select, Deselect button.
- Move orders path around trees, rocks, water, buildings and cliffs. The ramp is the only way onto the plateau. Several squads given one order spread over nearby tiles.
- Attack orders: members walk up to the target and loop the PMD attack animation (no damage). The dummies turn to face their attacker.
- Depth sorting against trees, rocks, bushes, cliffs, the ramp and buildings in every style.
- Fog of war, StarCraft-style: black unexplored, dark explored with enemies hidden, clear in sight. High-ground rule: low ground can't see the plateau, and the plateau sees down. Toggle with FOG.
- Minimap with fog, squads, buildings and the camera's view; click or tap to jump.
- FPS counter; +100 squads (half yours near your base, half enemy in the east).

## What doesn't work yet / limits

- Trees don't block vision; only height does.
- The 8-direction sprites are chosen from screen direction, so in iso a squad walking "north" on the map faces up-right on screen. This is correct, but worth knowing.
- In the 3D view, the fog darkens the ground and props, but buildings are always shown at full brightness. They sit inside your own vision in this scene.
- Squads walk through each other (they only push apart a little); there's no unit collision or formation pathing.
- Units are always drawn on top of the dirt path and flowers. Buildings sit on low ground only.
- 32 px tiles with the isometric style make a 2560 × 1300 px ground texture. This is fine on current phones but could be a problem on very old ones.

## Things I had to guess (please confirm or change)

- **+100 squads** spawns half as yours (Eevee / Zigzagoon / Snorlax) near your base and half as enemies (Rattata / Bidoof / Kangaskhan) in the east.
- **Vision range** 7 tiles for squads and 6 for buildings. Squads see from their centre.
- **Selection colours:** your squads have blue rings and enemies red rings; selected squads turn green, like StarCraft's selection circle.
- **Left click on empty ground** clears the selection, as in StarCraft. Left-clicking an enemy does nothing (no enemy info panel).
- **Plateau look:** a slightly yellower grass, so high ground reads even from above.
- **Building footprints:** main base 5 × 4 tiles, small building 2 × 2.
- **HUD layout and skin:** a Gen 3-style white menu box with a ▶ cursor, and the free "Pixelify Sans" pixel font. This is a placeholder, not a UI design.
- **Sprite licences:** every animation used (walk, idle, attack for all six Pokémon) is an original PMD game sprite (credited to Chunsoft, licence "Unspecified" in SpriteCollab), not fan art. It's fine for a personal test but is not CC-licensed. See `CREDITS.md`.
