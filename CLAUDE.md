# Pokémon Factions: instructions for Claude Code

You are the coder for Pokémon Factions, a Pokémon real-time strategy web game. The owner makes every design decision. A separate planning Claude helps the owner with balancing, planning and keeping the design organized.

## Where the design lives

- `wiki/` is the source of truth for the game design. Start at `wiki/Home.md`, and read the pages for whatever you're building before writing code.
- Don't edit anything in `wiki/` unless the owner asks. The owner and the planning Claude maintain it.
- If the wiki doesn't cover something, or two pages disagree, stop and ask the owner. Don't fill the gap with your own design.

## The road map

- `plans/Roadmap.md` is the build order for the demo. Work through its phases in order, and don't start a phase until its planning inputs are in the wiki and the owner has answered the decisions it needs.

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
- Main art style: **Classic** (decided). Build and check everything in Classic first, and set map sizes and performance targets for Classic. Keep Pixel, Retro, Toon, Painted and Miniature working as optional styles in Settings, but don't let them limit map size or features, and don't spend time optimizing them unless the owner asks. See `wiki/UI-and-Art.md`.
- VFX: make most effects for this game, a bit less retro and more modern than the sprites. Don't rely only on the PMD sprites' effects.

## Platform and scope

- A web game hosted on GitHub Pages, playable on PC and mobile.
- Modes: solo vs AI, multiplayer between two computers, and a sandbox mode for testing.
- Multiplayer uses peer-to-peer WebRTC (decided), because GitHub Pages only hosts static files.
- Multiplayer connection (decided): a free public signaling service (such as PeerJS) with room codes is the main way players connect; copy-and-paste connection codes are the backup. A relay (TURN) server is still undecided; ask before adding one.
- The demo is public and close to the full game: sandbox, solo vs AI and multiplayer.
- Tech stack (decided): Vite + TypeScript + PixiJS.
- Multiplayer model (decided): deterministic lockstep. The simulation runs on a fixed tick, all input goes through commands, and game logic must give the same result in every browser (see `plans/Roadmap.md`, Phase 1).
- Performance target (decided): playable on an iPad (Safari). Phones are supported, but the iPad is the bar.
- Normal is the first faction, built first as the base for the rest of the game. The demo is Normal vs Normal only (decided). Fire and Bug come later; don't build them until the owner says so.
- Leave room in the UI for unlocks (locked Pokémon, skills and passives), even though unlocks come later.

## Working with the owner

- Build in small, playable steps, and say what you built and what's still missing.
- When something in the wiki can't work as written in code, explain why and suggest options; don't change the design yourself.
- **Dev Mode for choices (owner's rule, 2026-12-07):** whenever something needs the owner's choice and you can't show it otherwise (looks, animations, effect sizes, colours, timings), add each option as a small live test in Dev Mode: the Sandbox plus a DEV tab, opened by the small button at the bottom right of the title screen. The owner tries them and tells you which one to keep. Choices there last only for the session; once the owner picks, make that the game's value and remove the entry.

## Pushing (owner's rule, 2026-12-07)

- Pushing to `main` is the default. Commit each finished step on the working branch, then push it to both that branch and `main`.
- Before pushing to `main`, fetch it. If `main` has commits the branch doesn't (for example from the planning Claude), merge them into the branch first. If the merge has a conflict, stop and ask the owner how to resolve it.
- Rebuild `docs/` (`npm run build`) whenever the game changes, because GitHub Pages serves the game from `docs/` on `main`.
