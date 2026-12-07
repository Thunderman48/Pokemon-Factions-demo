# Combat

Melee units fight up close, ranged units fight at range, and units attack and use skills on their own when set to.

- **Melee and ranged:** melee Pokémon fight in melee, ranged Pokémon fight at range.
- **Engagement system: not decided.** The owner is still unsure about a Dawn of War-style engagement system that stops ranged units from shooting while they are in melee. For now, there is no engagement system.
- **Auto-attack:** units attack enemies automatically.
- **Auto-skill:** skills cast automatically when auto-cast is turned on.
- **Flying:** flying units work exactly like ground units; the only difference is that they fly over most terrain.
- **Fog of war:** yes.

**Damage formula (decided: N1, ratio armor).** Stats come from each Pokémon's real base stats. There is only one attack type: each Pokémon's Attack is the higher of its Attack and Sp. Atk, and its Defense is the average of its Defense and Sp. Def. A normal attack does Attack ÷ 5 damage; skills do a multiple of that instead of a move power. Damage taken = damage × 100 / (100 + Defense). Member HP = base HP × 3 (temporary). No damage randomness, with two exceptions: critical hits, from crit-based units like Zangoose (쟝고) and crit items, and the number of hits of multi-hit skills, which can vary by chance (Loaded Dice makes them always hit the maximum).

```latex
\text{Damage taken} = \text{Damage} \times \frac{100}{100 + \text{Defense}}
```

## Placeholder numbers (for testing only)

The real stats (from base stats, as above) are made **after the economy and buildings are reworked**. Until then, every Pokémon uses the same simple numbers, so combat can be built and tested. They aren't balance; nobody should tune them.

| Number | Placeholder |
| --- | --- |
| HP per member | 100 |
| Attack | 50, so a normal attack does 10 (Attack ÷ 5) |
| Defense | 25, so a normal attack lands for 8 (10 × 100 / 125) |
| Attack speed | 1 attack per second |
| Attack range | Melee 1 tile; ranged 5 tiles (melee or ranged as the kit pages say) |
| Projectile speed | 10 tiles per second |
| Move speed | 3 tiles per second, workers included |
| Vision | 8 tiles |
| Squad size | First stage 4, middle stage 3, final stage 2, Pokémon that don't evolve 2 |
| Critical hits | ×1.5 damage; base chance 0, so crits appear only when something gives a chance (the sandbox can, for testing) |
| Reinforcing | One member every 5 s; free until there's an economy |

With these, two identical full squads of 4 take about 12 seconds to finish a fight.
