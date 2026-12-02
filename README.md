# PokeWar view-style test

A throwaway test page for comparing camera and map styles for PokeWar. It shows one 40 × 40 test scene in four styles, and you can switch between them instantly.

| Key | Style | Renderer |
| --- | --- | --- |
| 1 | Top-down, flat (cliffs drawn as flat walls, like Mystery Dungeon) | PixiJS |
| 2 | Top-down with height (cliff faces and ledges, like the Gen 3 games) | PixiJS |
| 3 | Isometric with height (like StarCraft 1 and Age of Empires II) | PixiJS |
| 4 | 3D ground, 2D sprites (like Octopath Traveler) | Three.js, loaded the first time you open it |

The menu also has: tile size 16 / 24 / 32 px, two building looks (Pokémon town / PMD base), a fog-of-war toggle, and **+100 squads** for stress testing. FPS and unit counts are shown in the top right.

## Controls

**PC (StarCraft / Warcraft III style)**
- Left click a Pokémon: select its squad. Left drag: box select. Shift adds to the selection.
- Right click on the ground: move. Right click on an enemy: attack.
- Pan with the screen edge, the arrow keys, or a middle-mouse drag. Zoom with the mouse wheel.
- Keys 1–4: switch view style.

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
| `src/geo/` | Projections, plus the shared terrain/building geometry. The 2D views turn it into pixel art and the 3D view turns it into meshes |
| `src/views/` | `pixiView.ts` (styles 1–3), `threeView.ts` (style 4), shared picking |
| `src/input/controls.ts` | Mouse, keyboard and touch |
| `src/ui/` | HUD, minimap, all display text (`strings.ts`) |
| `public/sprites/` | PMD Collab sprite sheets (see `CREDITS.md`) |

### Trying another art style later

Views never draw art themselves. They ask the active `ArtPack` for square tile tops, a cliff-face texture, front-on prop images and building textures (walls and roof). The renderers then map these onto squares, iso diamonds or 3D meshes. To try a non-pixel style, write a new pack, for example painted or HD textures, and set `smoothTerrain: true` so its textures are filtered smoothly. Then pass it to `ctx.pack` in `src/main.ts`. No game logic, camera or renderer code changes, and the PMD sprites stay pixel-filtered.
