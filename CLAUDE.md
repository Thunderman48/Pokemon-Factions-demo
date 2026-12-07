# Pokémon Factions: instructions for Claude Code

You are the coder for Pokémon Factions, a Pokémon real-time strategy web game. The owner makes every design decision. A separate planning Claude helps the owner with balancing, planning and keeping the design organized.

## Where the design lives

- `wiki/` is the source of truth for the game design. Start at `wiki/Home.md`, and read the pages for whatever you're building before writing code.
- Don't edit anything in `wiki/` unless the owner asks. The owner and the planning Claude maintain it.
- If the wiki doesn't cover something, or two pages disagree, stop and ask the owner. Don't fill the gap with your own design.

## Working rules

- **No guessing, no assumptions, no speculation (owner's rule, 2026-12-07).** Anything you would have to guess, assume or speculate about must be asked to the owner for clarification first, and you wait for the answer before building it. This covers everything: design, numbers, UI, art, code structure, tools, names and scope. If you find you already guessed something, stop, tell the owner what you guessed, and ask. Never fill a gap with a "reasonable default" and list it afterwards as a guess.
- **Ask before guessing**, even for small details: battles, economy, factions, Pokémon, UI and art.
- **Use references.** For RTS systems (economy, units, battles, buildings, upgrades), follow StarCraft and Warcraft III. For UI and visuals, follow the actual pixel Pokémon games. Find real references before designing any UI; don't invent layouts.
- **Don't use your own default UI style.** The UI should be easy to use, structured like a real RTS, and in a pixel Pokémon style.
- **Strengths, weaknesses and balance are the owner's call.** Don't change them on your own.

## Game data and numbers

- Almost every number in the wiki is temporary. Keep all balance numbers (stats, costs, cooldowns, damage multipliers, timings) in data files in one place, not hard-coded in game logic, so they're easy to tune after playtests.
- Building and upgrade names in the wiki are placeholders.
- Damage has no randomness except critical hits and the number of hits of multi-hit skills (see `wiki/Combat.md`). Keep random rolls in one place so multiplayer games can stay in sync.

## Names and text

- The wiki writes Korean names next to English names for reference only. In the game, Pokémon, skill and item names follow the player's language setting, so keep all display text in localization files, not in code.

## Art and effects

- Pokémon art: PMD sprites from the PMD Collab (Pokémon Mystery Dungeon sprite collab). Many are fan-made, and their artists must be credited. Keep a `CREDITS.md` listing every sprite and its artist, and check each sprite's license.
- Terrain and buildings: draw them in the PMD sprite pixel style, based on pixel Pokémon games and Pokémon pixel tile assets.
- VFX: make most effects for this game, a bit less retro and more modern than the sprites. Don't rely only on the PMD sprites' effects.

## Platform and scope

- A web game hosted on GitHub Pages, playable on PC and mobile.
- Modes: solo vs AI, multiplayer between two computers, and a sandbox mode for testing.
- GitHub Pages only hosts static files, so multiplayer needs peer-to-peer (WebRTC) or a separate server. Ask the owner before choosing.
- The tech stack isn't chosen yet. Propose one to the owner and wait for a yes before starting.
- Normal is the first faction, built first as the base for the rest of the game. Fire and Bug come later; don't build them until the owner says so.
- Leave room in the UI for unlocks (locked Pokémon, skills and passives), even though unlocks come later.

## Working with the owner

- Build in small, playable steps, and say what you built and what's still missing.
- When something in the wiki can't work as written in code, explain why and suggest options; don't change the design yourself.
