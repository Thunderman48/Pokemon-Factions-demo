# Units, classes and skills

Every Pokémon has its own unique feature, and evolution is the main upgrade path: it makes a squad stronger and unlocks its next skill.

**Passives.** Each Pokémon starts the match with a passive, based on its Pokémon ability, e.g. Eevee's Run Away (도주): moves faster below 30% HP. The full lists are on the Normal kit pages, linked from the [Normal roster](normal/Roster.md). Some Pokémon have several passives to choose from in the party menu. A Pokémon's passive can change when it Mega Evolves.

**Classes.** Every Pokémon has a class: worker, tank, bruiser, ranged dealer, supporter or assassin. Class upgrades apply by class; heroes don't get class upgrades. Normal's workers can't attack. Words used for workers: a worker is any Pokémon of the worker class; a Berry picker picks Berries; a builder chops trees and builds; a miner mines rocks (Stones) and Mega Stones. Each worker leans toward one or more of these jobs through its passives and skills. Players can still fill their party with any mix.

| Class | Normal Pokémon |
| --- | --- |
| Worker | Bidoof (비버니), Greedent (요씽리스), Ambipom (겟핸보숭), Diggersby (파르토), Maushold (파밀리쥐) lines |
| Tank | Snorlax (잠만보), Dubwool (배우르), Umbreon (블래키) |
| Bruiser | Ursaluna (다투곰), Kangaskhan (캥카), Exploud (폭음룡), Zangoose (쟝고), Leafeon (리피아), Flareon (부스터) |
| Ranged dealer | Porygon (폴리곤) line, Castform (캐스퐁), Espeon (에브이) |
| Supporter | Blissey (해피너스) line, Audino (다부니), Sylveon (님피아), Vaporeon (샤미드) |
| Assassin | Linoone (직구리), Lopunny (이어롭), Raticate (레트라) lines, Jolteon (쥬피썬더), Glaceon (글레이시아) |
| No class | Base Eevee (이브이), until it evolves and takes its Eeveelution's class |

**Held items that work once** in the games work on a cooldown instead.

**Skills.** Each Pokémon has 3 skills: 1 unlocked at the start, and 2 more unlocked by research. Its evolution stage caps how many it can use:

- **Three-stage lines:** 1 skill at the first stage, 2 at the second, 3 at the third.
- **Two-stage lines:** 2 skills at the first stage, 3 at the second.
- **Pokémon that don't evolve:** 3 skills.

Multiple skill choices (a current feature): a skill slot can have several options, and players choose between them. Skills are used by the player, like Dawn of War abilities, or cast automatically when auto-cast is on. They run on cooldowns, with no mana.

**Design rules for passives and skills (decided):**

- **Concept first.** Passives and skills don't have to match the real games or be learnable by that Pokémon. What matters is that the Pokémon's concept and story come alive. Some can still follow the original closely, like Helping Hand (도우미).
- **Same name, different effect.** One passive or skill can work differently per Pokémon, e.g. Technician (테크니션) is a work-speed boost for Maushold (파밀리쥐) but could be a crit boost for Scizor (핫삼).
- **RTS-sized power.** Effects are scaled for an RTS, e.g. Rest (잠자기) heals about 15%, not to full.
- **Few multi-hit attacks.** Many hits are hard to read, so most attacks are single hits.
- **Normal workers can't fight back.** Their skills and passives are about working, moving and surviving.

**Squads.** Small Pokémon come in groups and big ones fight alone. Evolving makes a squad smaller but much stronger:

| Stage | Example | Squad size | Skills | Cost |
| --- | --- | --- | --- | --- |
| Base | Charmander (파이리) | 3–4 | 1 | Open |
| Stage 1 | Charmeleon (리자드) | 2–3 | 2 | Open |
| Final | Charizard (리자몽) | 1–2 | 3 | Open |
| Single-stage | Tauros (켄타로스), Heracross (헤라크로스) | 1–2 | 3 | Open |

The squad sizes are starting values for a prototype. Skill counts follow the skill rule above; skills beyond the first still need research.

**Squads (confirmed).** Every unit is a squad, workers included.

- **Shared HP:** a squad has one HP pool, but every member attacks on its own.
- **Members die one by one:** each time the squad loses a set amount of HP, one member dies, so the squad deals less damage as it gets hurt.
- **Area damage hits a squad once,** no matter how many members are inside the area.
- **Healing can revive members:** healing a squad back past a threshold brings a lost member back.
- **Worker squads work together: the whole squad work**s as one, and more members work faster.
- **Reinforcing:** squads reinforce naturally near friendly buildings, or with a reinforce button, like Dawn of War. Natural reinforcing near buildings is free. The button works anywhere on the map and costs Berries.

**Evolving with shared HP.** When a squad evolves, it keeps its HP percentage, and its member count is recalculated from the new maximum. Example: a squad with a maximum of 4 at 50% has 2 members. If it evolves into a form with a maximum of 3, it has 2 members: member counts round up, so a member only dies once its whole share of HP is gone. Example: maximum 3 members and 40 HP, at 20 HP, means 2 members.

Member HP (decided): a squad's max HP is its member count × one Pokémon's HP (one Pokémon's HP = its base HP × 3, see the damage formula), e.g. 4 members = 4× one Pokémon's HP.

**Evolving in the field.** A squad evolves where it stands, over a few seconds, and is vulnerable while it does. For Bug, the middle stage (Metapod (단데기), Kakuna (딱충이)) is an armored, almost immobile cocoon.
