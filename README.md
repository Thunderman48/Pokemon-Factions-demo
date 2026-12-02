# PokeWar view test

A throwaway test page for PokeWar's camera and map style: **isometric with height** (diamond tiles, cliffs, a plateau and a ramp, like StarCraft 1 and Age of Empires II), drawn with PixiJS. It shows one 40 × 40 test scene.

Four styles were compared at first; the owner chose isometric on 2026-12-02 and the others were removed. See `REPORT.md` for the comparison.

The menu also has: tile size 16 / 24 / 32 px, two building looks (Pokémon town / PMD base), a fog-of-war toggle, and **+100 squads** for stress testing. FPS and unit counts are shown in the top right.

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

GitHub Pages serves the built page from the `docs/` folder on `main` ("Deploy from a branch"). One-time setup: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder: `/docs`**. The page is at `https://thunderman48.github.io/pokewar-art-test/`.

After changing code, run `npm run build` and commit the updated `docs/` folder along with the source.

## Where things are

| Path | What |
| --- | --- |
| `src/config.ts` | **Every number**: tile sizes, cliff height, camera speeds and zoom limits, unit speeds and squad sizes, vision, fog, touch timings, spawn count |
| `src/sim/` | Renderer-free logic: map and scene, A* pathfinding (the ramp is the only way up), squads and orders, fog of war |
| `src/art/ArtPack.ts` | The art pack interface. All terrain, prop and building art comes from it |
| `src/art/pixelPack.ts` | The placeholder pixel art pack (drawn in code) |
| `src/geo/` | The isometric projection, and terrain/building geometry that the view rasterises into pixel art |
| `src/views/` | `isoView.ts` (the isometric renderer), shared picking, team rings |
| `src/input/controls.ts` | Mouse, keyboard and touch |
| `src/ui/` | HUD, minimap, all display text (`strings.ts`) |
| `public/sprites/` | PMD Collab sprite sheets (see `CREDITS.md`) |

### Trying another art style later

Views never draw art themselves. They ask the active `ArtPack` for square tile tops, a cliff-face texture, front-on prop images and building textures (walls and roof). The renderer then maps these onto iso diamonds and cliff faces. To try a non-pixel style, write a new pack, for example painted or HD textures, and set `smoothTerrain: true` so its textures are filtered smoothly. Then pass it to `ctx.pack` in `src/main.ts`. No game logic, camera or renderer code changes, and the PMD sprites stay pixel-filtered.
