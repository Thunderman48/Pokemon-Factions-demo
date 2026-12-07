# Demo road map

The plan for turning the art prototype into the public demo: close to the full game, with sandbox, solo vs AI and WebRTC multiplayer, on the Classic art style. Written by the planning Claude on 2026-12-07; the owner approves changes.

**Where we start.** The repo has a polished isometric map, six art styles, a title screen, menu and lobby, nine HUD layouts and command cards from the wiki. Squads can be selected and moved, and play an attack animation. There is no damage, economy, construction, training, research, AI or multiplayer yet, and none of the balance numbers exist.

**How to read this.**

- The work is in **phases**, built in order. Each one ends with something playable, so the owner can test it before the next starts (CLAUDE.md: small, playable steps).
- Next to the build work runs a **planning track** (owner and planning Claude): the numbers and missing design each phase needs. A phase starts only when its planning inputs are in the wiki. Claude Code never invents them.
- **Decisions** marked ⚑ are the owner's. Claude Code proposes options; the owner picks.

## Decisions made before Phase 1 (2026-12-07)

| | Decision | Owner's answer |
| --- | --- | --- |
| D1 | **Tech stack** | Vite + TypeScript + PixiJS, as the prototype already uses |
| D2 | **Multiplayer model** | Deterministic lockstep: both browsers run the same simulation and only send commands, like StarCraft and Warcraft III. This needs a fixed-tick, deterministic simulation from Phase 1 |
| D3 | **Target device** | An iPad (Safari). The bar is "playable": a full match on the biggest map, with big armies, plays smoothly enough on an iPad. Phones still work, but the iPad is the performance target. Claude Code measures Classic on an iPad in Phase 1 and proposes the map size |
| D4 | **Factions in the demo** | Normal only: every match is Normal vs Normal. Fire and Bug come after the demo |

## Phase 1: foundations

Nothing new to play, but everything later depends on it.

- **Fixed-tick simulation**, separate from drawing: the game logic runs at a fixed rate (for example 20 ticks a second) and the view smooths between ticks. Today `World.update` runs on the frame time, and the selection lives inside the world; both need to change.
- **Commands:** every player action (move, attack, build, train, cast…) becomes a command with the tick it applies on. Players, the AI and the network all use the same path.
- **Determinism:** one seeded random generator for the whole match, no `Math.random` in game logic, and no `Math.sin`, `cos`, `atan2`, `hypot`, `pow` or `exp` in game logic, because browsers may round them differently (use tables or own versions). An automatic test runs the same commands twice and compares a hash of the game state.
- **Data files:** one place for every species, skill, item, building and research entry, with stats derived from base stats as `wiki/Combat.md` says. Loaded, not hard-coded.
- **Text:** every display string goes through the localization files (Korean and English).
- **Classic on big maps:** load only the art near the camera, or cull off-screen chunks, so loading time and memory stay flat as maps grow. Measure on an iPad (D3).
- **Fixes:** the test party starts with Munchlax, not Snorlax.

**Done when:** the test map plays as before, on the fixed tick, and the determinism test passes.

## Phase 2: combat and the sandbox

- Squads with a shared HP pool; members die one by one and healing brings them back; area damage hits a squad once.
- The damage formula, attack speed, melee and ranged attacks with projectiles, critical hits.
- Auto-attack and target picking, attack-move, patrol, hold position, stop.
- Death, corpses fading, Reinforce (the button; reinforcing near buildings comes with Phase 4).
- RTS basics: control groups, select all of a type (double-click), Alt to show HP bars.
- **Sandbox mode** (public): spawn any Pokémon for either side, set resources, set the tier, turn fog on and off, reset. It grows with every phase and doubles as the balance test bench.

**Planning inputs:** ready. Phase 2 uses the placeholder numbers in `wiki/Combat.md` (the same simple stats for every Pokémon). The real stats come later, after the economy and buildings rework (owner's choice, 2026-12-07).
**Done when:** two armies fight in the sandbox and the owner can test match-ups.

## Phase 3: multiplayer spike

A rough, early version of multiplayer on top of the Phase 2 sandbox, so desyncs are caught from now on instead of at the end.

- Two browsers connect over WebRTC and play the sandbox in lockstep.
- A desync check: both sides compare state hashes every few seconds and report the first difference.

**D5, signaling (decided 2026-12-07):** players connect through a free public signaling service (such as the PeerJS server) with a short room code. If it's down, copy-and-paste connection codes are the backup, with no server at all. Still open, before Phase 11: whether to add a relay (TURN) server for players whose networks block direct connections.
**Done when:** two computers play the sandbox together for 20 minutes with no desync.

## Phase 4: economy and construction

- Resources on the map: Berry groves that thin out and regrow, rock outcrops that shrink, trees.
- Workers: gather, carry, drop off at the Command Center or a Storehouse, crowding limits, load size by squad size.
- Stamina, resting on its own at a Campfire or Pokémon Center.
- Wood: builders fell the nearest trees and carry the wood to the site.
- Building placement and construction with several builders, damaged and destroyed buildings.
- Command Center (trains workers, rally point, free reinforcing nearby), Storehouse, Training Ground (trains fighters from the party), Campfire, Pokémon Center.
- Training queues, upkeep paid over time, starting resources.

**Planning inputs:** first, the owner's **economy and buildings rework** of the design; then the **real stats** for every Pokémon, and every economy number: costs, train and build times, gather rates, load sizes, stamina, upkeep curve, building HP, footprints and wood needs, starting resources, regrowth rates.
**Done when:** a player can build a base and an army from nothing in the sandbox.

## Phase 5: the match loop

- At least one real 1v1 map at the size proposed in Phase 1, with resources placed by terrain and fair starting areas.
- Captured points: stand on a point, build a Mega Stone Mine, workers bring out Mega Stones.
- Fog of war per team for gameplay (it's only visual today), and Prospecting later.
- Command Center tiers 1 to 6.
- Win and lose (every Command Center destroyed), surrender, a results screen.
- Solo vs AI starts working with a very simple opponent, and the Phase 3 multiplayer runs a whole match.

**Planning inputs:** the map layout and number of captured points, tier costs and times, the 5 match phases (the wiki only has a placeholder), Mega Stone Mine rates.
**Done when:** a full match from start to a win can be played against another person.

## Phase 6: depth systems

- **Skills engine:** every shape the kits use (single target, area, cone, line, dash, self, zone, aura, delayed blast), cooldowns, auto-cast, and the skill unlock research.
- **Effects:** buffs and debuffs, slow, stun, sleep, burn, poison, freeze, taunt, knockback, untargetable, invisible, shields.
- **Passives,** with the option picks.
- **Evolution in the field:** stage skill caps, branches, group evolve, Eevee's kit swap, the Evolve sub-menu.
- **Research:** Pokémon Lab, the general tree and the class trees, Emergency Shelter, Safe House, Watchtower, Stone converter.
- **Held items:** all of them.

**Planning inputs:** research and item numbers, evolution costs and times, which Pokémon fly, and any kit detail Claude Code finds unclear.
**Done when:** the first Pokémon can evolve, research and use every skill in the sandbox.

## Phase 7: the full Normal roster

Every kit from `wiki/normal/`, in batches by class: workers, tanks, bruisers, supporters, ranged dealers, assassins, Eevee and the eight Eeveelutions. For each: sprites and credits, the kit, VFX for every skill, and a sandbox test. All sprites exist in the PMD Collab (checked 2026-12-07); the license is CC BY-NC 4.0, so the demo must stay non-commercial and credit every artist.

**Done when:** every Normal Pokémon is playable in the sandbox.

## Phase 8: Megas and heroes

- **Megas:** the merge, one Mega on the field, the cooldown after it dies. Mega Kangaskhan and Mega Lopunny have sprites. **⚑ D6: Mega Audino has no PMD Collab sprite.** Options: draw one in the PMD style and credit it as ours, ask the PMD Collab, or leave Mega Audino out of the demo.
- **Altars and Regigigas:** the three Regi shards, the Altar, the kit, Giant's Making with the three Regis.
- **Arceus:** making all 18 Plates, sacrificing Regigigas for the Blank Plate, Change Plate, the 18 Judgment effects, the three ultimates.

**Planning inputs:** the "specific research and buildings" that unlock each hero (not in the wiki yet), all hero and Mega costs and cooldowns.
**Done when:** both heroes and all Megas can be summoned and used in a match.

## Phase 9: the party menu

The pre-match loadout: 10 slots, held items, passive and skill option picks, saved parties, and room for locked Pokémon, skills and passives. It opens from the lobby's PARTY button, and both players' parties are exchanged before a multiplayer match.

**Done when:** players build their own party and take it into any mode.

## Phase 10: AI

An opponent that plays the whole game: builds the economy, expands to captured points, tiers up, trains and evolves, uses skills, fights and retreats, and summons heroes. Three difficulties.

**Planning input:** what each difficulty should feel like (⚑ D7).
**Done when:** the hardest AI gives the owner a real match.

## Phase 11: multiplayer, finished

Lobby flow with a room code (public signaling service) and copy-and-paste codes as the backup, choosing parties, latency handling, pause, disconnect and reconnect, surrender, the desync report.

**Decision before this phase:** the relay (TURN) server for players whose networks block direct connections: whether to add one, and which provider.
**Done when:** strangers can find each other and finish a match.

## Phase 12: public release

- **How to play:** a short tutorial or guide for new players.
- **Audio** (⚑ D8): music and sound effects. The wiki has no audio design yet, and Pokémon cries and music are copyrighted, so they need to be original or free to use.
- **Languages** (⚑ D9): which languages ship.
- **iPad and phones:** a full pass on touch controls, and performance on the iPad (D3).
- **Credits and legal:** the PMD Collab credits, a fan-project notice, non-commercial.
- **Balance playtests** with the owner, then tuning in the data files.
- **Error reports:** an easy way for players to send a bug.

**⚑ D10, IP:** `wiki/Open-Questions.md` notes that Nintendo often takes down public Pokémon fan games. Decide how widely the demo is shared before release.

## Risks

- **Determinism** is the hardest part of lockstep multiplayer. That's why it's in Phase 1 and the multiplayer spike is Phase 3.
- **Missing numbers** block every phase from 4 on (Phase 2 runs on placeholders). The economy and buildings rework, then the real stats, have to be ready before Phase 4.
- **Arceus and the heroes** are the biggest single piece of content (18 Plates, 18 Judgment effects).
- **iPad performance:** big maps, many squads and VFX on an iPad. Measure from Phase 1.
- **Scope:** "close to the full game" is large. If it needs trimming, the first candidates are the AI difficulties, the GPU art styles and some held items, not the core loop.
