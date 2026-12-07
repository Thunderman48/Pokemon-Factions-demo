# UI and art direction

The UI should be easy to use and structured like real RTS games, in a pixel Pokémon style.

- **Platform:** a web game on GitHub Pages that works on PC and mobile. Multiplayer between two computers uses peer-to-peer WebRTC (decided), since GitHub Pages only hosts static files.
- **Not Claude style.** Don't use Claude's own default UI look.
- **Easy to use,** with a structure similar to real RTS games (e.g. StarCraft and Warcraft).
- **Find actual references** before designing any UI. Don't invent layouts.
- **UI style:** pixel-art Pokémon style, based on references from the actual Pokémon games.
- **Pokémon art:** PMD sprites from the PMD Collab (Pokémon Mystery Dungeon sprite collab). Many are fan-made and require credit to their artists.
- **Main art style (decided): Classic.** The game is built around Classic: new terrain, buildings, props and effects are designed and checked in Classic first, and map sizes and performance targets are set for Classic. The other styles (Pixel, Retro, Toon, Painted, Miniature) stay available in Settings as optional looks, but they aren't the main style. Retro, Toon, Painted and Miniature draw the whole map on the GPU every frame, so they may run slowly on big maps; that's accepted, and they never limit map size or features.
- **Terrain and buildings:** drawn by Claude Code in the PMD sprite pixel style, based on pixel Pokémon games and Pokémon pixel tile assets (e.g. Pokémon Resonance).

**VFX:** Claude Code should not rely only on the PMD sprites' effects. Most VFX should be made for this game, in our style: a bit less retro and more modern than the sprites.
