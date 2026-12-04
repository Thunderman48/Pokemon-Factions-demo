# View style comparison

**Decision (2026-12-02):** the owner chose **style 3, isometric with height**. Styles 1, 2 and 4 were removed from the page. The comparison below is kept as the record of why.

## Art styles (December 2026)

Five switchable art styles, all on the isometric view, all drawn by code (no image files except the PMD Pokémon). Switch with the **ART** row; compare buildings in the **Gallery** scene. The old palette options were removed, as asked.

| Style (old name) | Based on your references | Look | Build time (desktop / iPad emulation, tile 24) | FPS on the software GPU here (desktop / iPad) |
| --- | --- | --- | --- | --- |
| **Classic** (Gen 3) | 1 (Emerald / FireRed route) | Teal grass with tufts, mint rims around paths, rock-lump ledges with dark outlines, flat colour bands | ~2.5 s / ~2.7 s | 13 / 4 |
| **Pixel** (Lush) | 2, 3, 4, 7 (Restorake, forest statue, mossy ruins, autumn stairs) | Saturated greens with blob shadows and leaf tufts, mossy stone-block cliffs, dark purple outlines, heavy shadows | ~2.4 s / ~2.0 s | 13 / 5 |
| **Retro** (Painterly) | 6, 8, grass tutorial | No outlines, dithered soft light, long cool shadows, brush-stroke grass, warm stone | ~1.8 s / ~2.1 s | 13 / 5 |
| **Toon** (new) | Your "flat cartoon" pick | Not pixel: drawn live on the GPU. Almost flat colours with one hard shadow tone, thick ink outlines around every shape, ink lines on cliff edges and the shore, simple flat water with a white foam band. **SEASON** row works | ~1.6 s / ~1.5 s | 7 / 4 |
| **Painted** (Storybook) | Pillar ruins with pond (and the autumn ruins for Autumn) | Not pixel: drawn live on the GPU. Pushed toward the ruins-and-pond image: light yellow-green grass with big, defined, cooler swaths, crisp long teal shadows, warm pink stone slabs with grass in the gaps, light sky-blue water with a stone rim, darker teal leaf clumps. **SEASON** row works | ~1.4 s / ~1.2 s | 5 / 4 |

Build time and FPS are measured in headless Chrome with a software GPU on the build machine, so they are much lower than on a real device. The old baked "Painted" pack (low-poly, thick outlines) was removed; Toon replaces it.

**Buildings:** one look now. The medieval designs and the BUILDINGS row are gone. Every building was redesigned as an older, general building in the style of *Pokémon Legends: Arceus* (Jubilife Village, Galaxy HQ, base camps, the Craftworks): white plaster and dark timber, dark kawara tile roofs, canvas tents, paper lanterns. Each building has its own silhouette:

| Building | Design |
| --- | --- |
| Command Center 1 | Base camp: a big wall tent, two small tents, supplies and a flag |
| Command Center 2 | Timber hall with a tiled roof, a woodshed and a fenced yard |
| Command Center 3 | Two-storey lodge with a hipped tile roof, a pent roof and a front veranda |
| Command Center 4 | Smaller lodge, a side wing, and a walled yard with a roofed gatehouse |
| Command Center 5 | Galaxy-HQ-style hall with a clock tower and an entrance porch |
| Command Center 6 | Grand HQ: a taller clock tower with two roof rings and a Mega Stone beacon, stone lanterns, more flags |
| Pokémon Center | Low wooden healing lodge under a big red-tiled roof, with a deck, a red doorway curtain, lanterns, a bench and a water barrel |
| Storehouse | Japanese *kura*: thick white walls, a dark lower band, a heavy tile roof; crates, sacks and berry baskets beside it |
| Training Ground | Fenced dirt arena with straw dummies, targets, boulders, an open shed and a log gate |
| Pokémon Lab | Research house with a round observatory tower, a brass telescope, a chimney and a skylight |
| Altar (Regigigas) | Dotted stone trilithon on a stepped base, with the three Regi orbs |
| Altar (Arceus) | Ring of pale pillars (some broken) on a stepped round platform, with a crystal |
| Mega Stone Mine | Unchanged: the timber mine mouth with rails, a cart and crystals |
| Watchtower | Tall, thin lookout on four braced stilts, with a ladder, a pointed tile roof and a lantern |
| Safe House | Shelter dug into a grass mound, with a round door and window, a stone wall and an air vent |
| Campfire | Two small tents, a stone ring, log seats, and a pot on a tripod over the (animated) fire |
| Stone converter | Craftworks-style forge: an open timber pavilion over a stone kiln and chimney, an anvil, a barrel and a cart of glowing stones |

Every building also has an under-construction stage (half-built with scaffolding and materials).

**Pokémon marks:** kept where they fit: a Poké Ball on the camp and HQ flags, the healing lodge's curtain, the storehouse gable crest (like a family crest on a real kura), the tier 4 gatehouse and the Training Ground gate plaque, and the HQ porch gable. The old "P" and "M" signs are gone.

**Open / guesses:**
- Building footprints (Command Center 5×5, Center 4×3, others 2×2 to 5×4) and where they sit on the map are my placement.
- Altars come in two variants because the wiki names two hero altars.
- The tile size switch is kept, but the art is tuned for 24 px tiles.
- On the map, the CC TIER and BUILD rows apply to every building; the gallery shows all of them at once.
- The building designs are my reading of the Hisui look; which building gets which shape (camp, lodge, kura, observatory, forge…) is my guess from the building's role.
- Toon colours, outline width and shadow length are my first pass (all in `src/gpu/palette.ts` and `src/gpu/styles.ts`).
- The Painted changes only touch colours and shaders; tree and ruin shapes are the same as before.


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
- Tile size 16 / 24 / 32 works in every style.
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
