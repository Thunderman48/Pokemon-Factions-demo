# View style comparison

**Decision (2026-12-02):** the owner chose **style 3, isometric with height**. Styles 1, 2 and 4 were removed from the page. The comparison below is kept as the record of why.

## Art styles (December 2026)

Six switchable art styles, all on the isometric view, all drawn by code (no image files except the PMD Pokémon). Switch with the **ART** row; compare buildings in the **Gallery** scene. The old palette options were removed, as asked.

| Style (old name) | Based on your references | Look | Build time (desktop / iPad emulation; Retro and 3D Pixel measured at tile 16, the others earlier at tile 24) | FPS on the software GPU here (desktop / iPad) |
| --- | --- | --- | --- | --- |
| **Classic** (Gen 3) | 1 (Emerald / FireRed route) | Teal grass with tufts, mint rims around paths, rock-lump ledges with dark outlines, flat colour bands | ~2.5 s / ~2.7 s | 13 / 4 |
| **Pixel** (Lush) | 2, 3, 4, 7 (Restorake, forest statue, mossy ruins, autumn stairs) | Saturated greens with blob shadows and leaf tufts, mossy stone-block cliffs, dark purple outlines, heavy shadows | ~2.4 s / ~2.0 s | 13 / 5 |
| **Retro** (Painterly) | Your pick: "just a pixelization shader" over Painted | The Painted look (same colours, light, water, swaying grass) drawn on the GPU at the art resolution and shown with hard square pixels, world-locked so they don't crawl when panning. Drawn at 2× and averaged down, so edges stay clean. Below zoom 1 it looks like Painted. No dither, grain or pixel textures | ~1.3 s / ~1.4 s | 5 / 4 |
| **3D Pixel** (new) | Your pick: a "real pixel shader", researched (t3ssel8r-style 3D pixel art, the Godot / Unity outline-and-highlight shaders, palette dithering, Dead Cells' 3D→pixel pipeline) | Painted's colours as true pixel art: drawn at 16 px per tile with no anti-aliasing, hard cel light bands, dithering only where two bands meet, 1 px darker outlines where an object is in front of something farther away, light pixels on convex edges, and every pixel snapped to a palette of Painted's own colours. Pixels never crawl when panning. Pokémon are copied untouched | ~1.1 s / ~1.2 s | 6 / 4 |
| **Toon** (new) | Your "flat cartoon" pick | Not pixel: drawn live on the GPU. Almost flat colours with one hard shadow tone, thick ink outlines around every shape, ink lines on cliff edges and the shore, simple flat water with a white foam band. **SEASON** row works | ~1.6 s / ~1.5 s | 7 / 4 |
| **Painted** (Storybook) | Pillar ruins with pond (and the autumn ruins for Autumn) | Not pixel: drawn live on the GPU. The ground (grass, paths, cliffs, shadows) is back to the earlier look, as asked. Fixed: the thin vertical lines in the grass (the shaders' random-number function lost precision away from the map corner; it is now an integer hash, in Toon too). Kept from the last change: light sky-blue water with a stone rim, darker teal leaf clumps. **SEASON** row works | ~1.4 s / ~1.2 s | 5 / 4 |

Build time and FPS are measured in headless Chrome with a software GPU on the build machine, so they are much lower than on a real device. The old baked "Painted" pack (low-poly, thick outlines) was removed; Toon replaces it.

**Buildings:** one look, in a **rustic fantasy village** style (your pick): stone and timber, round towers, domes, thatch, slate and wooden shingle roofs, like a Warcraft III human town mixed with old Pokémon towns. Nothing Japanese is left (no tile roofs, door curtains or paper lanterns). Each building has its own shape:

| Building | Design |
| --- | --- |
| Command Center 1 | Base camp: a big wall tent, two small tents, supplies and a flag |
| Command Center 2 | Log longhouse under a steep thatch roof, inside a log palisade with a gate, and a well |
| Command Center 3 | Town hall: stone ground floor, half-timbered upper floor, a steep slate roof, and a round corner tower |
| Command Center 4 | The town hall with a second round tower and a crenellated front wall with an arched gate |
| Command Center 5 | Stone keep with corner turrets and a tall clock tower under a slate spire |
| Command Center 6 | Bigger keep with a fourth turret and a taller spire topped by a glowing Mega Stone |
| Pokémon Center | Built like the games' Pokémon Center so it's easy to spot: white walls under a big red hipped roof, an entrance block with glass sliding doors, a red awning and a big Poké Ball sign, a red "P" sign by the path. Rustic touches: stone base, timber corners, chimney, flower boxes, iron lamps |
| Storehouse | Barn with a gambrel roof and big double doors, a round grain silo, crates, sacks and berry baskets |
| Training Ground | Fenced dirt arena with straw dummies, targets, a staff rack, an open thatch lean-to and a log gate |
| Pokémon Lab | Tall stone observatory tower with a metal dome and telescope, and a glass greenhouse |
| Altar (Regigigas), 6 × 6 | **Snowpoint Temple** (*Legends: Arceus*): a teal stone-block temple in three stepped storeys, grooved pillars, a big dark doorway with steps going down, a dotted (braille-like) lintel, wall torches, icicles, and an avenue of six Regi guardian statues (rock, ice, steel) |
| Altar (Arceus), 6 × 6 | **Temple of Sinnoh / Spear Pillar**: a two-level pale stone platform with a wide stair, white marble columns (square plinth, moulded base, slightly tapering shaft in drums with grooved joints, a blue band between gold rings; one whole with a capital, the rest broken off on a slant with jagged shards and a fallen chunk at the foot), a square stone gate with a carved lintel, and Arceus's golden cross-wheel around a floating crystal |
| Mega Stone Mine | Medieval timber, now a shaft going down into the ground: a dark hole with stone inner walls, frames sinking into it, rails running down, a headframe with a winch wheel, an ore bin, a cart and crystals (the big rock mound is gone) |
| Watchtower | Tall lookout on four braced stilts, with a ladder, a cone shingle roof, a pennant and an iron lantern |
| Safe House | Shelter dug into a grass mound, with a round door and window, a stone wall and an air vent |
| Campfire | Two small tents, a stone ring, log seats, and a pot on a tripod over the (animated) fire |
| Stone converter | Stone beehive kiln with a glowing mouth and a tall chimney, bellows, and an open thatch lean-to with the anvil and a cart of glowing stones |

Every building also has an under-construction stage (half-built with scaffolding and materials).

**Shrine references:** screenshots of the Temple of Sinnoh, the Spear Pillar (BDSP), the Hall of Origin and the Snowpoint Temple from Serebii's *Legends: Arceus* and BDSP pages. The models are simplified original shapes based on them, not copied game assets.

**Pokémon marks:** where they fit: Poké Ball flags (camp, longhouse, keep), the Pokémon Center's big door sign and "P" sign, the longhouse and Training Ground gate plaques, the town-hall and keep banners, the keep door crest and the tier 4 gate.

**Open / guesses:**
- The altars are 6 × 6 tiles now (your pick); other footprints (Command Center 5×5, Center 4×3, others 2×2 to 5×4) and map positions are my placement. The wiki doesn't give building sizes; worth adding there.
- Which building gets which shape (longhouse, keep, round Poké Ball hall, barn and silo, observatory, kiln…) is my guess from each building's role.
- Altars come in two variants because the wiki names two hero altars.
- Tiles are 16 px now (your pick); the tile size buttons are gone. Pokémon sprites keep their PMD size, so they look bigger next to the buildings than at 24 px.
- On the map, the CC TIER and BUILD rows apply to every building; the gallery shows all of them at once.
- Toon colours, outline width and shadow length are my first pass (all in `src/gpu/palette.ts` and `src/gpu/styles.ts`).
- Retro supersampling (2×) is in `RETRO` in `src/gpu/styles.ts`; Retro is not yet checked for speed on a phone.
- 3D Pixel: the name, outline and highlight strength, the dither strip width and the palette grade are first-pass numbers in `PIXEL3D` in `src/gpu/styles.ts`. Not yet checked on a real phone.
- Pokémon are never pixelated or resampled in any style: they sit on whole pixels, and 3D Pixel copies them untouched (no palette, outline or highlight). Fixed on the way: Retro's colour grade drew at low resolution and blurred everything in Retro, Pokémon included.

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
