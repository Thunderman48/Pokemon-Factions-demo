# Game concept

Pokémon Factions is a competitive PvP real-time strategy game with small squads. Each player commands one Pokémon type as a faction, builds a party before the match, and fights over captured points for Mega Stones, which power upgrades and elite Pokémon.

**Game concept.** A game with lots of diversity and builds through many customizable Pokémon. Heroes are strong and unique in the Warcraft III style, with multiple builds as players want. Fights are about tactical positioning, not overwhelming firepower as in Dawn of War. Units are a bit less tanky than in Dawn of War: some assassination is possible, but not too strong.

**Pillars**

- **Every faction plays differently.** Fire, Bug and Normal differ in economy, building and fighting, not just stats.
- **Every Pokémon is unique.** Each Pokémon has its own unique feature.
- **Every unit matters.** Upkeep keeps armies from growing too big, so squads, held items and skills stay meaningful.
- **Evolution is** the biggest upgrade. Evolving is a squad's most significant upgrade, but it doesn't replace research.
- **Map control wins.** Captured points are the main source of Mega Stones.
- **Your party is your deck.** Choosing Pokémon and items before the match is part of the strategy.

**Decisions locked so far**

| Topic | Decision |
| --- | --- |
| Mode | Web game on GitHub Pages, for PC and mobile. Modes: solo vs AI, multiplayer (two computers), and a sandbox mode for testing |
| Multiplayer | Peer-to-peer WebRTC between the two players' browsers. They connect with a room code through a free public service; copy-and-paste connection codes are the backup |
| Demo | Public. Close to the full game, with sandbox, solo vs AI and multiplayer. Normal only: every demo match is Normal vs Normal. Must be playable on an iPad |
| Army size | No population cap. A maintenance cost (upkeep) stops armies from growing too big while leaving players free to build what they want |
| Factions (first version) | Fire, Bug, Normal. Steel may become a 4th faction (not decided); the base game currently focuses on Normal |
| Type rule | Each Pokémon belongs to one faction. Dual types go in the one faction the owner thinks fits best; evolutions that change type stay in their faction |
| Legendary rule | Mythicals and Ultra Beasts count as legendaries |
| Type chart | None. Types define play style, not damage multipliers |
| Economy | Workers gather; 3 resources: Berries, Stones, Mega Stones |
| Party | 10 slots: 1 mandatory worker, 7 free slots (workers or fighters), 1 sub-legendary, 1 legendary |
| Fighter slot | A species you can train as many times as you can afford |
| Pokémon | Each Pokémon starts the match with a passive (some have several to choose from in the party menu); a passive can change on Mega Evolution |
| Held items | 1 per party slot, chosen in the pre-match loadout; every squad of that Pokémon carries it |
| Skills | Up to 3: 1 at the start, 2 more unlocked by research; how many a Pokémon can use depends on its evolution stage. Heroes have 3 skills plus an ultimate, need no research, and their ultimate is never auto-cast: the player always presses it |
| Sub-legendary | Late-game hero summon |
| Legendary | End-game summon; not all available at the start, chosen in the party |
| Stage | Designed in the owner's planning doc and recorded in this wiki; Claude Code builds the web prototype |
| Prototype | Normal is the first faction, built first as the base that sets up the rest of the game |
| UI and art | Easy, RTS-structured UI in pixel Pokémon style; maps and structures in PMD Collab pixel style |
| Units | Squads (workers too) with shared HP; each member attacks on its own; members die one by one as HP drops; reinforcing and healing bring them back |
| Combat | Melee and ranged; auto-attack; auto-skill when turned on; flying units; fog of war; no engagement system for now |
| Map | Big, some terrain variety, resources spread naturally by terrain |
| Win condition | Destroy every enemy Command Center (a player can build more than one) |
| Starting resources | Almost none, like StarCraft, to discourage rushing |
| Capturing | Stand on a point, then build on it, preventing capture like Dawn of War |
| Match format | 1v1 for now |
