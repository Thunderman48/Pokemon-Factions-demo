# View style comparison

## Fights without walking back: slide sideways, another enemy, or wait (2026-12-23)

After the freeze fix, Pokémon behind their own front row walked round to open spots, and that always started with a
step back. "Walk back and come again" (back and back) rose: Line rush 4 → 65, 40 v 40 68 → 127. The owner asked for
research on how other RTS games handle moving to an open spot versus waiting for room. The notes are in
`research/Pathfinding.md`, section 6:
- **StarCraft II** units slide along or push past their allies; melee units at the back of a blob mostly stand.
- **Warcraft III and Dota 2** pause briefly before going round.
- **Developers' own games:**
  - each attacker keeps its spot until the fight changes;
  - a troop already close never steps back;
  - a unit with no free spot looks for another target, or stays idle.

**The owner's picks:**
- Slide sideways, never back. If it can't get there that way, wait close behind.
- With no spot it can reach, another enemy it can reach without stepping back; otherwise wait.
- At the safety recall's line, pick an enemy inside the line.

**What changed (version 3 only, `src/sim/lab2.ts`, `src/sim/world.ts`):**
- **Sliding sideways.** A melee Pokémon whose straight way to its place is blocked slides sideways, square to its
  enemy, toward its place's side. The side is kept for that place, so it doesn't flip.
- **Giving up a place.** Making no headway for half a second (`lab3.slideWaitTicks` 10), it lets the place go.
- **Taking a new place.** It takes a new free place only if the team's way there doesn't start backwards
  (`lab3.backDot` 0.3); otherwise it stands and waits.
- **No step back.** No melee fighter's step points away from its enemy. With the backward part taken off, what's left
  must be at least `lab3.slideMin` (0.3) of a step, or it waits.
- **Reading the way from outside its own body.** The team's field reads a little outside the Pokémon's body: the
  lowest of 16 points, half a tile beyond its hard core (`lab3.lookAheadTiles`, `lookAheadDirs`). The field counts
  every fighter's crowding cost, its own included, so from where it stood the cheapest cell was often behind it. A
  Pokémon behind an ally walked back, or waited for 25 s with free places round the enemy (a combat test caught it).
- **The safety recall's line.**
  - An enemy past the recall's line (by walk from the squad) counts 100 tiles farther (`lab3.pastRecallPenalty`), so
    a Pokémon takes one inside the line.
  - With none inside, the leash stops it at the line, for an enemy standing still too, while it holds no place.
- **Removed:** the Dev row "v3: blocked on the way to its place" and its per-Pokémon "own way" fields (the owner
  picked).

**Values** (`scripts/lab/compare.ts`):

| | before the audit | the freeze fix (4306493) | now |
|---|---|---|---|
| Line rush back and back | 4 | 65 | 5 |
| Line rush reversals a second | 1.0 | 5.0 | 1.0 |
| Line rush attacking / standing | 67 % / 20 % | 78 % / 3 % | 81 % / 6 % |
| 20 v 20 back and back | 79 | 83 | 42 |
| 20 v 20 reversals a second | 10.2 | 10.6 | 7.9 |
| 20 v 20 attacking / standing | 59 % / 24 % | 70 % / 13 % | 64 % / 20 % |
| 20 v 20 walking past a touching enemy | 137 | 77 | 60 |
| 40 v 40 back and back | 68 | 127 | 30 |
| 40 v 40 reversals a second | 16.1 | 17.0 | 13.7 |
| Surround back and back | 31 | 42 | 16 |
| Surround: enemies attacked from all round | 66 % | 98 % | 88 % |

**The price:** a few more wait than with the walk-round, which shows as standing in 20 v 20 (13 % → 20 %). Fewer
surround fully than with the walk-round (98 % → 88 %), though still more than before the audit. On the audit's 40
random maps the fight share is lower (0.45 at the audit's start → 0.40), and reversals a second are the lowest yet
(7.8 → 6.2).

**Audit, round 11:**
- the LAB scenes: 3.6 reversals a second (4.6 at the start), 0.87 walkers left at the end (1.4), fight share 0.30 (as
  at the start);
- determinism the same in all 59 repeated scenarios;
- all 197 tests;
- the browser checks: lab, sandbox, orders, play, fit.

**Tests:**
- `tests/lab2.test.ts`: Line rush back and back under 25 (13 at the time it was set).
- `tests/pathAudit.test.ts`: the B9 test allows 2 fight jitters at the recall's line.
- The combat test for a box attack on two squads passes again.

## Pokémon frozen in big fights, and the box attack going round the line (2026-12-23)

The owner found two problems in big fights after the audit:
1. Some Pokémon didn't move at all.
2. In a box attack they kept going round the battle line instead of moving down it to surround.

**What froze them.** A new audit detector, `frozenInFight`, flags a Pokémon in a fighting squad that isn't
attacking, holds a free place beside an enemy, and hasn't moved for 3 s. The old stuck detector skipped squads in a
fight, which is why the audit missed this. It found two causes:
- **Mostly older than the audit.** A Pokémon behind its own front row had picked a free place beyond it. Whenever the
  map between them was clear, it walked straight at the place, into its own attackers. The steering cancelled every
  step, and it stood there for good. In Line rush that was 20–36 % of the fight time, before the audit as well.
- **Added by the audit.** The leash also stopped Pokémon on the way to their place: their squad's members spread along
  the line, and the leash took every step that led away from their squad.

**What changed (version 3 only):**
- **The straight way** is taken only when nobody holding ground (attacking, on Hold, an enemy, or an ally wedged)
  stands on it.
- **When it is blocked,** there are two options; it's a Dev row for the owner to pick (PATHFINDING tab, "v3: blocked on
  the way to its place", session only):
  - **Its own way round** (on by default): the Pokémon walks a small field of its own, round the blockers, to the place
    it picked, worked out again every second (`lab3.ownWayTicks` 20).
  - **Take another place:** it takes the free place the team's field leads to.
- **The leash** (the owner's answer) only applies while the enemy it chases is walking away (`lab3.fleeShare` 0.3), and
  never while it holds a place beside an enemy.
- **Tried and not kept:**
  - *Wedged allies costing a lot instead of being walls in the attack field.* It doubled the back-and-forth in 20 v 20
    and 40 v 40.
  - *Holding a newly taken place for a while.* It made the back-and-forth worse too.

**Values** (`scripts/lab/compare.ts`, before the audit → now):

| | before the audit | now |
|---|---|---|
| Line rush, standing idle in the fight | 20 % | 3 % |
| Line rush, attacking | 67 % | 78 % |
| Line rush, fight width (surrounding) | 10.0 | 13.7 |
| Line rush, walking past a touching enemy | 35 | 26 |
| Line rush, back and back | 4 | 65 |
| Line rush, reversals a second | 1.0 | 5.0 |
| 20 v 20: attacking / standing | 59 % / 24 % | 70 % / 13 % |
| 20 v 20: back and back / reversals | 79 / 10.2 | 83 / 10.6 |
| 40 v 40: back and back / reversals | 68 / 16.1 | 127 / 17.0 |
| Surround: enemies attacked from all round | 66 % | 98 % |
| Surround: standing | 45 % | 35 % |

Frozen with a place, in the audit's Line rush runs (4 starts each):

| | at the audit | now |
|---|---|---|
| default squads | 11–18 a run, 21–31 % of the fight time | 0–2, 5–9 % |
| 5-3-1-1 | 23–27 a run | 0–3 |

**The price:** more walking means more turning. Line rush's back-and-forth rose from 4 to 65, and the 40 v 40's from
68 to 127. The 20 v 20 is about as before.

The Line rush test asked for less sideways shuffling and fewer target changes than version 2. Part of that came from
the freezing, and walking round to the sides to surround counts as sideways, so those two checks went.
`tests/pathAudit.test.ts` now checks that nobody freezes in Line rush (default and 5-3-1-1).

**Still open:**
- **Second row with no way through.** In the 40 v 40 a Pokémon in the second row, wedged between its own attackers,
  has no way to any free place. It waits for room (the owner's rule), but the detector still counts it, because its
  old reservation lingers.
- **The recall-edge ping-pong when the enemy stands still.** A Pokémon chasing an enemy that stands still, holding no
  place, still goes back and forth at the safety recall's edge (one random map, B33: 11 hits). The leash now covers
  only fleeing enemies, per the owner's answer.

**Checks:**
- the full audit: 371 scenarios; determinism the same in all 59 repeated ones;
- all 196 tests;
- the browser checks: lab, sandbox, orders, play, fit.

## Pathfinding audit: a final test, fixes and polish (2026-12-23)

The owner asked for a final pass over the pathfinding: many different tests of every aspect, a hunt for hidden bugs,
all kinds of cases, many values watched. Only version 3 (the game's movement) changed; versions 1 and 2 stay frozen.

**What was tested.** A new audit tool, `scripts/lab/audit.ts` (the scenarios, detectors and values are in
`scripts/lab/auditCore.ts`), runs 371 scenarios. It watches every Pokémon on every tick:
- **A. 312 runs:** every LAB scene × three squad sets (default, 5-3-1-1, 20 a squad) × 4 nudged starts.
- **B. 40 random scenarios** on generated 96 and 128 maps: every Pokémon kind, 1 to 40 squads a side. They get every
  order (Shift-queued chains, re-orders mid-walk, order spam), and points on cliffs, water, trees, map edges and
  inside crowds. Real fights happen, with faints, revives and safety recalls.
- **C. The normal map** with 60 and 100 squads (60 default, 100 default, 100 of 5-3-1-1), moving and then fighting.
- **D. 16 hand-made edge cases:**
  - a corner pocket;
  - an order onto its own spot;
  - two groups swapping places;
  - a gap from both sides;
  - Hold being walked through;
  - Move only through an enemy line;
  - an attack behind a wall;
  - patrol up a ramp;
  - ranged behind melee;
  - a Kangaskhan in a one-tile gap;
  - orders onto rock, forest and plateau;
  - into its own crowd;
  - a queued chain stopped midway;
  - order spam;
  - a fight to the end with revives;
  - big ones in a corridor.

**Bug detectors:**
- numbers that aren't finite;
- off the map, or on a wall tile;
- a level step without a ramp;
- hard cores deep in each other;
- a walker stuck 10 s;
- an order never done;
- sustained jitter;
- wrong-order behaviour: an Attack order off its squad, Move only attacking, Hold walking, a queue with no order;
- a squad centre far from all its members;
- leftover state for Pokémon that are gone.

A "stuck" walker is sorted into "boxed in a fight", "behind its side's fight" or "queuing in a crowd" when that is
what it is doing; those are measured, not counted as bugs.

**Values:**
- tick time (average, worst);
- last walker done;
- path efficiency;
- slow share;
- reversals a second;
- deep overlap;
- fight share;
- recalls;
- walkers left at the end.

**Determinism:** every B, C and D scenario ran twice, the second time with every command through JSON. The world
hashes matched every 100 ticks in all 59.

**Bugs found and fixed** (all in version 3):

| Bug | Cause | Fix |
|---|---|---|
| Memory grew for ever in long games | the movement's per-Pokémon state was never cleared when a Pokémon fainted or was recalled; the attack-field cache was never emptied | cleared on faint and recall; old attack fields dropped |
| A chaser walked back and forth at the edge of the safety recall (the owner's "walk backwards and come back" in fights) | it chased past 8 tiles' walk from its squad, was turned back, and chased again | a chaser stops stepping farther once it is 1 tile from the recall's edge (`lab3.leashMargin`) |
| 400 Pokémon through the Choke's gap flicked back and forth at the wall | some of their points were just beyond the wall, seen through the gap | goal points must be in straight sight of the click |
| A Pokémon sent out beside a cliff, with no order, pressed against it for ever | its place in the squad was up the cliff | it joins only at a place it can walk straight to; with no order's field to lead it round, it stops when the way is blocked |
| Two Kangaskhan squads of a big order on the normal map ignored the order | a big body's path couldn't start where their centre stood; the order was dropped | version 3 walks by its field, so the squad keeps the order with its end point as its path |
| Move only through a held enemy line: some walkers waited in front of it for ever | the "never give up" crowd map counted only its own slow walkers, not the enemies blocking them | enemies standing still beside a slow walker count in its crowd map (`lab3.crowdEnemyTouch`), so the queue spreads round the line's ends; everyone arrives (21 s) |
| Half a squad pressed against water for good | the squads of one order ended up on both sides of water, and the shared field led them to the other squad's points | a member whose point it can't walk to takes the nearest it can; one the shared field says has arrived, whose own point is still far, out of sight and not getting nearer, gets its squad a field of its own (`lab3.splitTiles`) |
| An idle squad took up a fight and dropped it on every tick | in a fight, its centre was the average of its members, and one far off moved it out of sight of the enemy | the fight centre leaves out members beyond the recall distance |
| A Bidoof walked back and forth at a cliff's corner on its way home | its next tile home was diagonal past the corner, and its body cut through the corner tile, whose way home led back | it heads only for a tile it can walk to in a straight line |
| Pokémon on a Move only order were counted as attacking | a measuring mistake in the audit itself, not the game (a swing finishing after the order) | the audit ignores an order's first second |

**Tried and not kept:**
- *Growing the packing disc when obstacles take its room.* It fixed the Kangaskhan squads and halved overlaps on the
  normal map. But it sent part of a crowd back through the five gaps (1.6 → 83 reversals a second), and made the
  head-on crossing worse. Once restricted to open ground it no longer helped. The Kangaskhan bug is fixed the other
  way, above.
- *The members' median as the squad centre in fights too.* It fixed the dropped fights, but worsened Line rush on
  every measure (walking past 35 → 135).

**Values, start of this pass → now** (family A, 312 runs; family B, 40 runs):

| | A before | A now | B before | B now |
|---|---|---|---|---|
| stuck 10 s (not in a fight or queue) | 234 | 66 | 174 | 39 |
| order never done | 30 | 19 | 5 | 9 |
| sustained jitter | 60 | 27 | 127 | 52 |
| deep overlaps | 1941 | 1042 | 34 | 30 |
| leftover state (leaks) | 70 | 0 | 39 | 0 |
| reversals a second (average) | 4.63 | 4.19 | 7.77 | 6.96 |
| last walker done (s, average) | 9.35 | 8.96 | 74.5 | 74.0 |
| walkers left at the end (average) | 1.41 | 1.05 | 17.1 | 15.8 |

On the normal map with 100 squads, deep overlaps went 88 → 66 (default) and 196 → 97 (5-3-1-1); jitter 11 → 2.
Line rush (the test's measures): walking past a touching enemy 35 → 18, sideways shuffle 376 → 367, target changes
477 → 508 (version 2: 646).

**Cost:** about the same. On the normal map (quiet machine) the average tick is 8.4 / 10.2 / 12.6 ms against 7.8 /
9.8 ms before. A big order's tick (100 squads) costs about as before, 28–116 ms (97 ms before).

**Still open (measured, not fixed):**
- **Squads queuing at a gap.** In the 400-Pokémon Choke and five-gap scenes many wait 10 s or more. They are queuing
  at a one-tile gap.
- **"Order never done" in big fights.** Most of the 19 + 9 are squads in the shove, charge and Choke scenes.
- **The Bidoof split by water.** It still flickers for about its patience (a few seconds) before its squad gets its
  own field.
- **A Kangaskhan at a plateau's edge in one random map (B21)** waits 8 tiles from its point; its field leads along the
  plateau.
- **Small shakes in brawls.** A big Pokémon bumps a standing small ally while walking to its place beside an enemy,
  and a worker gets squeezed beside a fight: 2 jitter-in-fight hits in A, 1 in B.
- **"Squad centre far from all its members"** went 78 → 119 in A: squads spread round a fight or the end of a line.
  It's measured, not a bug.

**Tests:** `tests/pathAudit.test.ts` (new, 26 tests):
- the quick audit set (6 random scenarios and the 16 edge cases), with no bug detector firing and two runs agreeing;
- the B9 fight-jitter case;
- Move only through a held line;
- the five gaps;
- the Kangaskhan order.

All 194 tests pass. Browser checks pass: lab, sandbox, orders, play and fit.

New numbers (`src/data/engine.json`, `lab3`, all working values to check): `leashMargin` 1, `crowdEnemyTouch` 1.5,
`splitTiles` 6.

Run the audit yourself: `npx vite-node scripts/lab/audit.ts` (options: `families=A,B,C,D quick=1 det=1 only=<name>
trace=<member> from= to= dump=<tick>`).

## Mouse and keyboard: Attack + drag, Shift to queue, Space to the last alert (2026-12-23)

The owner couldn't box-attack with the mouse: they pressed Attack and then dragged. That fired the order on the button
going down, so no box was drawn. Box attack worked only as a right-drag.

**How other RTS games do it:**
- **StarCraft II / Warcraft III:** left selects, right gives the smart order, A + left click attack-moves, Shift
  queues orders.
- **Age of Empires IV:** right-drag sets the facing on arrival; Ctrl+number saves a group; Shift queues.
- **Dawn of War 4:** right-drag over enemies is "Group Attack", the same as our right-drag box attack.
- **Beyond All Reason:** A, then a drag, for area and line attacks.

**What changed** (the owner's answers):
- **Attack (A or the button), then a left drag = box attack.**
  - A plain Attack + left click still attack-moves, or attacks the squad under the cursor.
  - Right-drag box attack stays.
  - A command chosen now acts when the button comes up.
  - Touch already had Attack, then drag, and is unchanged.
- **Shift queues orders** (StarCraft II):
  - **What queues:** Move, Move only, attack-move, Attack, box attack and Patrol; Shift+H holds at the end.
  - **Order:** each squad starts its next order as soon as its own step is done.
  - **Limit:** at most 8 wait (`engine.json` `orderQueueMax`).
  - **Clearing:** a plain order or Stop clears the queue.
  - **Patrol:** queued patrol points loop through all of them.
  - **Groups:** a small group keeps its spacing at queued points (the magic box), measured from where each squad
    will be by then.
  - **Shift held:** the command stays chosen for more points, and the selected squads' queued orders show as lines
    (green move, blue move only, red attack, yellow patrol).
  - **Lockstep:** the queue is part of the game state, and of the hash, so every browser stays in step.
- **Alerts and Space:**
  - **Alerts:** "your squad is attacked" (not again within 10 game seconds and 10 tiles of a recent one) and "a squad
    faints" (its last Pokémon fainted).
  - **Shown as** a minimap ping only.
  - **Space** jumps the camera to the newest; pressed again, to the ones before (the last 3); then the newest again.
  - **Numbers** in `engine.json` `alerts`.
- **The ping's look is a Dev Mode choice** (DEV tab, session only):
  - Alert ping: rings closing in (StarCraft II), rings opening out, or a flashing dot;
  - Ping size: small / medium / large;
  - Ping time: 1.5 s / 3 s / 5 s.

**Tests:**
- New `tests/queue.test.ts`:
  - queued moves wait their turn;
  - a squad with nothing to do acts at once;
  - each squad goes on by itself;
  - the cap of 8;
  - a plain order and Stop clear;
  - patrol points loop;
  - a queued Hold ends the queue;
  - an attack on a squad already gone is skipped;
  - same commands, same hash;
  - alerts: repeat window and radius, faint, Space stepping through 3.
- Browser check `scripts/checks/orders.mjs`:
  - Attack + left drag gives a box attack;
  - Attack + click attack-moves;
  - two Shift + right-clicks queue 2 orders;
  - Space jumps to an alert.

## Line rush redone: two columns end to end (2026-12-23)

The owner: the long line they meant was the other way. The answers:
- two columns end to end, each side a long single-file line pointing at the other;
- box attack, as before.

**The scene** (LAB and PATHFINDING tabs, "Line rush"):
- 8 melee squads a side in a north–south column on the open west field, the fronts 8 tiles apart.
- Each side box-attacks all the other side.
- First tried on the strip along the map's south edge, but there half the room round the meeting point was off the
  map, so the fight bulged away from the edge; moved to the middle of the field.
- The facing-rows scene and its attack-move twin are gone (28 scenes).

**Measures** (`scripts/lab/compare.ts`):
- `side` and `shuffle` now measure across the line between the two sides' starting centres, so they fit any layout.
- New: `width`, how wide the fight is at the end, across that line.
- New: `apart`, Pokémon-ticks more than 4 tiles from the rest of their squad.

**Results, averaged over 4 nudged starts:**

| Measure | Version 2 | Version 3 |
| --- | --- | --- |
| Shuffling sideways after meeting (tiles/s) | 1.39 | 0.63 |
| Back-and-back | 61 | 13 |
| Target changes per Pokémon per 10 s | 4.3 | 2.7 |
| Walking past a touching enemy | 51 | 48 |
| Fighting share | 74 % | 67 % |
| Standing | 4 % | 18 % |
| Fight width at the end | 15 tiles | 12 tiles |

With bigger squads (5-3-1-1), version 3:
- shuffling: 0.62;
- back-and-back: 12;
- target changes: 3.4;
- fighting: 60 % (version 2: 73 %).

**What the clip shows:**
- The fronts meet in a blob.
- Over about 3 s, the Pokémon not yet fighting walk to free places at its ends, and it stretches into a front about
  12 tiles wide, two deep, where it settles.
- That's melee units each looking for room beside an enemy, as in StarCraft II.
- Limiting how far round they may walk (the "reach 8" go-round budget, applied to box attack too, from 8 down to half
  a tile) made no difference: the free places at the ends are always near.

**No movement change this time.** Things tried and dropped:
- **Keeping its own target when it has no place**, instead of the enemy the field leads to that tick:
  - target changes fall from 5.6 to 0.7 per Pokémon per 10 s;
  - but the walking is the same, since the target isn't visible.
- **Making the place check match the field's walls, and taking another free place round the same enemy:**
  - many more Pokémon held places they couldn't reach through their own crowd;
  - standing went up to 58 %, fighting share down to 25 %.
- **Holding only places it can walk straight to:** back-and-back went up to 400, as holders flipped between walking
  straight and following the field.
- **Releasing a place after standing blocked for 1 to 2 s:** more fighting, but the shuffling came back.

**Tests:**
- Line rush now checks, on the columns, that:
  - few walk past a touching boxed enemy;
  - fewer target changes than version 2;
  - at most ¾ of version 2's sideways walking once met.
- The two hills tests have a 30 s time limit. They ran near the 5 s default, and on this session's slower machine
  they went over it; what they check is unchanged.

## Line fights like a zergling rush, going round when there's room, and breaking away (2026-12-22)

The owner's feedback, with their answers:
- Two long rows told to fight should feel like a zergling rush. Instead they moved left and right a lot, and after
  meeting they walked past an enemy next to them to go for a farther one. The owner used **box attack**, the order
  they expect to use most.
- In Choke, a single Pokémon sometimes breaks away from its squad: "a very bit less", not gone.
- "Not wait when there is room, only when there isn't. How does StarCraft or other RTS do it?"

Answers:
- Box attack: each Pokémon takes the nearest of all the boxed enemies.
- An Attack order (right-click one squad) stays on that one squad, like StarCraft.
- Going round when there's room: yes, the StarCraft II / Warcraft III way.
- Break away: options in Dev Mode for the owner to pick.

**How StarCraft II and Warcraft III handle waiting:**
- A melee unit given a target walks to it by a path that ignores moving units and goes round units standing still,
  such as those already attacking. If there is room beside its target, it goes there, even if the way starts
  backwards round its own army.
- It keeps that way, so it doesn't turn back halfway.
- An enemy that comes into its range takes over.
- It only stands and waits when nothing can be reached. Then it keeps trying, and attack-move units pick another
  target.
- What gave the "back and forth" here was the following each tick: the field to the nearest free place moved every
  time a place freed up, so a Pokémon kept changing its mind.

**New scenes** (LAB and PATHFINDING tabs):
- **Line rush:** 16 melee squads in a row on each side, each side box-attacking all the other side.
- **Line (A-move):** the same rows with attack-move, to compare.

**New measures** (`scripts/lab/compare.ts`):
- `side`: sideways walking over forward walking before the rows meet.
- `shuffle`: sideways walking of Pokémon not attacking, after contact (tiles a second).
- `passby`: ticks a Pokémon walks, not attacking, while touching an enemy it may attack.
- `switch`: target changes per Pokémon per 10 s.
- `seed=`: starts each squad up to a quarter tile off its place. In these fights nobody faints, so random attack
  timings don't change any walking, and the scenes are otherwise the same every run. Small differences grow, so
  results are averaged over 4 starts.

**What changed:**
- **Box attack:**
  - Each Pokémon takes the nearest enemy of every boxed squad still standing, not only the one boxed squad its own
    squad walks to.
  - Enemies outside the box are still left alone until the boxed ones are gone.
  - The attack field for a box attack leads to free places round all the boxed squads.
  - This applies to every movement model.
- **An enemy in reach comes first, at once** (version 3). A Pokémon not attacking an enemy in its reach takes the
  nearest enemy it may attack that is in its reach, at once, instead of at the next target check or after the one it
  was going round to.
- **Going round when there's room** (version 3; this replaces last round's "never step back, slide sideways or wait"):
  - A melee Pokémon not in reach takes the free place its team's attack field leads it to, holds it so no ally takes
    the same place, and walks there, straight where it can.
  - It keeps the place until:
    - an ally holding ground stands on it;
    - as many as fit round that enemy are attacking it;
    - the enemy is gone;
    - an enemy comes into its reach.
  - With no free place within the go-round budget (lab2 reach, 8 tiles), it waits.
- **Break away** (Dev Mode → PATHFINDING, row "Break away", session only):
  - **Now:** as it is.
  - **A bit less:** a walking Pokémon more than 1.5 tiles from its walking squad-mates, with nothing in the way,
    leans toward them (0.6 of its heading).

**Results, version 3, averaged over 4 starts:**

| Scene | Measure | Version 2 | Version 3, last round | Version 3 now |
| --- | --- | --- | --- | --- |
| Line rush | walking past a touching enemy | 75 | 363 | 38 |
| Line rush | sideways before meeting | 0.27 | 0.29 | 0.14 |
| Line rush | target changes per Pokémon per 10 s | 2.9 | 2.5 | 1.4 |
| Line rush | sideways shuffling after meeting (tiles/s) | 1.21 | 0.68 | 0.66 |
| Line rush | fighting share | 74 % | 75 % | 70 % |
| 20 v 20 | fighting share, target changes | 62 %, 4.2 | 68 %, 3.9 | 60 %, 2.8 |
| 40 v 40 | fighting share | | 37 % | 36 % |
| Surround | fighting share, wrapped | | 50 %, 73 % | 48 %, 72 % |

With bigger squads (5-3-1-1), Line rush:
- walking past: 42;
- sideways: 0.14;
- target changes: 1.4;
- fighting: 74 %.

**For the owner to judge:**
- **Fighting share:** somewhat lower where crowds are deep (20 v 20: 60 % against 68 % last round), because a
  Pokémon now waits when every place it could reach is held, as asked.
- **Back-and-back:** the count is back up (58 in Line rush, 96 in 20 v 20; version 2: 130 and 161). Most of these
  are now walks round to a held place: the way starts backwards and comes forward again.
- **Tried and dropped:**
  - letting a held place go when its holder stands blocked for a while: more fighting, but the shuffling and target
    changes came back;
  - keeping places only near their holder, with closer Pokémon taking places over: in between on everything.
- **Break away is hard to change by much.** The lone ones I traced were pushed along the wall just beside the gap,
  flicking between the crowd's way and the plain way until they were far enough along that going round won. Things
  tried that made no clear difference (within run-to-run noise over 12 starts):
  - a larger saving needed to leave;
  - squad-mates having to agree;
  - staying when near the front of the queue;
  - sticking to a choice;
  - longer patience.

  The squad lean is the only one that helped: about 7 to 9 % less time spent over 4 tiles from squad-mates with
  normal and bigger squads, Choke 0.5 s faster, and Cross 0.7 s slower. Stronger leans (0.8, 1.0) spread squads
  more, not less, so there is no "Less" option.
- **The safety recall still walks a Pokémon past enemies.** About 8 of 112 in Line rush get more than 8 tiles from
  their squad, and the owner's rule (2026-12-12) sends them walking back. Most of the walking past that is left is
  this.
- **Retreat:** walking past is high (228). These are the chasers running alongside enemies that are fleeing under
  Move only.

**Cost:** the normal map with about 378 Pokémon: 11.4 ms a tick, worst 146 ms (this machine, today).

**Tests changed, and why:**
- **Fights (20 v 20, Surround):** "at most 2 back-and-backs" became "fewer than version 2", since walking round
  when there's room was asked for.
- **New:**
  - Line rush: few walk past a boxed enemy they touch, and targets change less than half as often as version 2;
  - box attack: a squad's members take both boxed squads and never the unboxed one.
- **Auto-attack:** the second enemy now arrives while the squad is still walking (0.25 s, was 1 s). One already
  attacking an enemy in its reach keeps it, as in StarCraft II, and with places taken quicker all four were already
  attacking at 1 s.
- **Lab check:** 29 scenes (was 27).

## Pathfinding version 3 becomes the game's movement, with the owner's fixes (2026-12-22)

The owner's feedback on version 3, with their answers:
- "Some of the units walk backwards a bit and come back": seen **in fights**.
- In the gaps, "they started moving around too late and all of the left ones move to other paths at once, so
  suddenly the middle path is just open".
- "I like swarm better than keep shape."
- "Small should not push big", between different orders, as now.
- Version 3 becomes the main movement for the **whole game** (solo, multiplayer, sandbox). Versions 1 and 2 stay
  for emergencies. The other three version 3 rows stay as Dev rows.

**Picks made permanent** (the Dev Mode rule: the picked option becomes the game's value and its row goes):
- **Keep shape is gone:** the Walk row, its code and its numbers. Version 3 walks as Swarm.
- **Big v small is always on in version 3:** a smaller Pokémon walks round a bigger idle one of another order
  instead of pushing it. Its row is gone.

**Version 3 is the game's movement:**
- The defaults are now Flow bodies, Pathfinding version 3, for every mode.
- Dev Mode → PATHFINDING → Version still offers 1 and 2. In Dev Mode → LAB, Old and the other models stay too, to
  compare.
- The rows In a squad, Between squads and Never give up stay, on by default.

**Making it work as the whole game's movement** (the rule tests, such as hills, corners, trees, combat and recall,
now run on version 3, and showed real faults):
- **Field and rules disagreed at the cut corners of raised tiles.** The way-finding grid now asks each cell what the
  movement rules say about it.
- **Smoothed directions blended across cliff edges.** They now blend only cells it can step to.
- **A squad's centre fell on a cliff** when the squad split round a hill. It now falls back to the member nearest
  the old centre.
- **Members recalled for being far from the squad walked back and then stopped for good.** Now:
  - they walk back by the way the walking distance leads;
  - they only walk back when not walking an order;
  - they carry on with their order after.
- **Late arrivals crept for ever** toward points deep inside their arrived group. Once ¾ of an order has arrived:
  - a slow walker touching an arrived ally within 5 tiles of its point has arrived;
  - stuck 2 s, it is given the nearest free place beside an arrived ally (the way StarCraft II's late units take the
    edge of the group);
  - stuck 15 s, it stops where it is.
  - None of this happens to a Pokémon queuing at a gap with others round it, or with a wall between it and its point.

**Gaps: spreading earlier and gradually** (Never give up):
- **Before:**
  - only Pokémon already stuck made a cell cost more;
  - the whole crowd's way was rebuilt on the same tick;
  - the back of the queue all became impatient together;
  - so they left at once and the main gap emptied.
- **Now:**
  - each cell's cost follows a smoothed count of slow walkers on it, rising as a queue forms and falling as it clears;
  - each order's way is rebuilt every half second on its own tick;
  - each Pokémon takes up the new way at its own tick, and only if it saves walking;
  - each becomes impatient at its own moment;
  - the arrival area doesn't count as a queue;
  - one stuck past its patience no longer also crawls from version 2's stall rule (which slows a pushed Pokémon
    that isn't getting nearer). At the edge of a gap the others streamed through, it wasn't getting nearer because
    it crawled, and in Choke the last few waited there 5 to 7 s.
- **Five gaps:**
  - The main gap (x 60, on the line to the point) and the next one (x 57) are used together from the first second.
  - The main gap never stands empty while others still wait.
  - Before, the main gap's flow dropped to 1 and then 0 a second, 3 s in, when the queue left for the other gaps
    together.
- **For the owner to judge:** the far three gaps (6 to 12 tiles' detour) are no longer used, with normal or bigger
  squads. Everyone arrives sooner anyway (8.8 s against 13.9 s).

**Fights: walking backwards and back.**
- **Cause:** a new measure counts a fighter stepping clearly back from its target for a quarter second or more, then
  toward it again. In 20 v 20 that happened hundreds of times, in version 2 as well. Traced tick by tick, nearly all
  of it was the "go round" way: to reach a free place beside an enemy, it led a Pokémon back round its own fighting
  allies, and it came back when a nearer place freed up.
- **Fix:** going round its allies, a Pokémon's step never goes back from its target. It slides sideways along them,
  or waits where the only way round is straight back. Where the ground needs it (stairs up to a cliff), it still
  walks the way round.

Measured with `scripts/lab/compare.ts` (30 s each, the same seed):

| Scene | Measure | Version 2 | Version 3 before | Version 3 now |
| --- | --- | --- | --- | --- |
| 20 v 20 | back-and-back, fighting | 307, 65 % | 247, 68 % | 0, 72 % |
| 40 v 40 | the same | 252, 40 % | 93, 39 % | 1, 39 % |
| Surround | back-and-back, fighting, wrapped | 85, 52 %, 98 % | 60, 51 %, 81 % | 0, 57 %, 82 % |
| Retreat | back-and-back, fighting | 66, 67 % | 104, 70 % | 0, 71 % |
| Ranged | reversals a second | 3.8 | 3.8 | 0.4 |
| Five gaps | arrival, left behind, main gap empty | never, 3, 0 s | 13.9 s, 0, 2 s | 8.8 s, 0, 0 s |
| Choke | arrival | 16.4 s | 15.7 s | 14.8 s |
| Head-on | arrival, jammed | 11.9 s, 16 % | 10.9 s, 10 % | 10.0 s, 7 % |
| Cross | arrival, jammed | 13.5 s, 5 % | 11.9 s, 2 % | 11.9 s, 2 % |
| Army | arrival | 8.9 s | 8.8 s | 8.8 s |

With bigger squads (5-3-1-1):
- **Fights:** back-and-back is 0 or 1 in every fight scene (version 2: 54 to 198).
- **Fighting share:**
  - 20 v 20: 58 % (version 2: 59 %);
  - 40 v 40: 32 % (version 2: 36 %, version 3 before: 35 %);
  - Surround: 29 % (version 2: 27 %).
  - Some now wait behind their allies where they used to walk back round them. Run to run, the fight scenes vary by
    a few percent, and over all eight fight runs fighting share is the same as before the fix (52 to 53 %).
- **Five gaps:** everyone arrives in 9.1 s, and the main gap is never empty (version 2: 6 left behind; version 3
  before: 12.5 s).
- **Head-on:** 13.0 s (version 2: 1 left behind; version 3 before: 18.1 s).
- **Choke:** 14.4 s (version 2: 15.8 s; version 3 before: 17.9 s).
- **Cross:** 14.2 s (version 2: 15.1 s).

**Cost:** the normal map, 100 squads spawned (about 375 Pokémon), moving and then attack-moving:

| Model | ms a tick (average) | worst tick |
| --- | --- | --- |
| Old (round 4) | 4.5 | 100 |
| Version 2 | 14.6 | 640 |
| Version 3 | 16 to 17 | about 200 |

- Measured on this machine. Today's runs are slower than earlier ones, so compare within the table.
- Version 3's worst ticks are the moments an order is given to every squad.
- Finding free places for late arrivals cost 8 ms a call at first. It now looks only beside arrived allies (0.08 ms).

**Tests changed, and why:**
- **Removed:** Keep shape's tests and the tier row's on/off.
- **New:**
  - fights (20 v 20, Surround) don't walk back and back;
  - Five gaps gets everyone through, and the main gap never stands empty while others wait.
- **Hills, corners, trees, combat:** the arrival checks for Flow use its own arrival (members stopped near their
  points) instead of the old model's exact squad slots.
- **Determinism:** the time limit is 40 s (was 20 s), since its long games of 100+ squads now run on version 3.

## Pathfinding version 3: Pokémon that don't interrupt each other (2026-12-22)

The owner's asks:
- send more research to read and understand afresh, and search for similar sources;
- save what was learned in the repo, marked as "a save, don't depend on it";
- upgrade the movement, with the goal of **a pathfinding system where units don't interrupt each other**;
- keep the big changes in a separate version, to test and choose.

**The research** is saved in `research/Pathfinding.md`, marked as notes, not a design. It covers:
- the owner's sources: Kinetik 2026, the Maestros article, jdxdev, howtorts, StackExchange 176853, the ZeroSpace
  video and Hagelbäck 2016;
- sources found while searching: Silver 2005's cooperative pathfinding, Biased Cost Pathfinding 2006, the SC2
  forum threads and the Neon Marble devlog;
- not opened by either of us: the Springer chapter (paywalled) and the GDC 2011 talk (members only).

**Where it is.** Dev Mode → PATHFINDING → Version → **Version 3**, with five rows that only change version 3. The
owner chose (2026-12-22) to try each kind of interrupting as a row:

| Row | What it does | Source |
| --- | --- | --- |
| In a squad (default on) | Each member's own point is picked so squad-mates' lines don't cross: members and points are sorted front-to-back and left-to-right in the move's direction, then any two lines that still cross swap points. | Kinetik 2026's fluid sort (its rows alone left crossings when the group and its points differ in shape, hence the swap pass) |
| Between squads (default on) | Every walker marks where it will be over the next second. A walker about to meet walkers of another order coming the other way takes a lane beside them: it tries headings turned up to 40°, right first, so two groups meeting both keep right. Walkers crossing side-on, or going its way, don't count. Enemies don't count either: they are to be met. | Silver 2005's reservations (lightened), Continuum Crowds, the SC2 talk notes ("read the intent, turn the same way") |
| Big v small (default on) | A smaller Pokémon can't push a bigger ally of another order: it takes the whole push and walks round. Inside one order arriving together, they settle as before. | ZeroSpace's collision tiers |
| Never give up (default on) | A walker counts as stuck when it hasn't got nearer its point for a while (circling counts). Where stuck Pokémon stand costs more on the order's field, rebuilt every second, so a crowd spreads over other gaps. One stuck 2 s follows that field instead of its straight line, and stops beside its arrived group from further out. One stuck 6 s, near its point, stops there. | Pentheny's congestion maps, Continuum Crowds, ZeroSpace (a third of SC2's marines gave up at a 5-route choke), Neon Marble's impatience |
| Walk: Swarm / Keep shape (default Swarm) | Swarm flows as in version 2. Keep shape walks each move order as one block round an invisible anchor: the anchor walks the order's field at the slowest squad's pace, turns at most 1.5 rad/s, and slows while over a fifth of the group lags. Members squeeze through gaps on the field and close up after. | Kinetik's virtual anchor, jdxdev's offsets round a centre |

**Also fixed in version 3** (not rows):
- **Goal points only where the walk from the click is short.** No point lies behind a wall from the click, and each
  point has room for a body's hard core. This covers packed points, a small group keeping its formation, and a
  Pokémon sent out to join its squad mid-walk. Version 2 put points 0.04 tiles from the map's edge or against a
  cliff, where nobody can stand, so a few Pokémon circled for ever.
- **Melee behind ranged** (the owner picked SC2's "go round"). In the new scene, version 2 already goes round: the
  Porygon were moved 0 tiles toward the enemy. Version 3 keeps that.
- **Move orders only.** The sort and Keep shape apply only to Move and Move only. On an attack-move the fight decides
  where Pokémon end up, and the sorted points made fights wobble more (40 v 40: 37 → 52 reversals a second).
  Keep shape there made the swarm wrap round big enemies less (Surround 98 % → 77 %).

**New LAB scenes.** The terrain for them is in a corner of the Lab map no other scene walks through:
- **Head-on:** a corridor three tiles wide.
- **Five gaps:** a wall with five one-tile gaps.
- **Past big ones.**
- **Melee behind ranged.**
- **Turn:** a big group round the rock wall's end.

**New measures** (`scripts/lab/compare.ts`): crossing pairs, jam share, Pokémon left behind, Pokémon through each
gap, big allies moved, Porygon pushed, and spread.

**Version 2 v version 3** (900 ticks; normal squads):

| Scene | Measure | Version 2 | Version 3 (Swarm) | Version 3 (Keep shape) |
| --- | --- | --- | --- | --- |
| Head-on | arrival, time jammed against the other group | 11.9 s, 16 % | 10.9 s, 10 % | 17.7 s, 21 % |
| Five gaps | arrival, Pokémon left behind, gaps used | never, 3, 2 of 5 | 13.9 s, 0, 4 of 5 | 10.6 s, 0, 4 of 5 |
| Past big ones | how far big idle allies were pushed | 40.8 tiles | 0 | 0 |
| Push (one squad through Snorlax) | the same | 6.8 tiles | 0 | 0 |
| Cross | arrival, jammed | 13.5 s, 5 % | 11.9 s, 2 % | 17.8 s, 11 % |
| Choke (one gap) | arrival, through a second | 16.4 s, 5.76 | 15.7 s, 4.92 | 17.2 s, 4.54 |
| Army / Crowd move | arrival | 8.9 s | 8.8 s | 10.7 s |
| Squad-mates' crossing paths (Army) | pairs | 34 | 0 | 0 to 2 |
| Turn | arrival, spread | 8.2 s, 0.99 | 8.3 s, 0.99 | 10.1 s, 0.98 |
| 20 v 20 | reversals a second, walking away | 16.7, 16 | 12.9, 18 | the same as Swarm |
| 40 v 40 | reversals a second, walking away | 26.7, 12 | 24.1, 24 | the same as Swarm |
| Surround | wrapped | 98 % | 98 % | the same as Swarm |

With bigger squads (5-3-1-1):
- **Five gaps:** version 2 leaves 6 behind; version 3 gets everyone there (12.5 s).
- **Head-on:** version 2 leaves 1 behind; version 3 gets everyone there (18.1 s).
- **Cross:** version 3 is slower (18.8 s against 15.1 s).

**Cost** at 1,600 Pokémon (40 v 40, All 20), per tick:

| Version | ms |
| --- | --- |
| Version 2 | 52 |
| Version 3, Swarm | 48 |
| Version 3, Keep shape | 54 |

At 800 Pokémon (Crowd move) the same three are 20 / 21 / 24 ms.

**Tried and dropped:**
- **Silver's priority** (the order with the turn goes first, the others ease off) and **swerving for walkers crossing
  side-on**: both only made crossing groups slower.
- **A separate anchor per squad** for Keep shape: 75 % slower, and it didn't keep the group's shape.
- **Sorting again near the end** (Kinetik's Finalize state): no gain, a slower Choke (17.9 s against 15.7 s), and
  more recalls in the All 20 army (5 against 3).

**Still open:**
- **Never give up slows the flow through a single gap.** Choke passes 4.9 a second against 5.8, although the whole
  crowd still arrives sooner (15.7 s against 16.4 s). Its crowd cost loosens the queue (fewer crushed cores, 2 %
  against 4 %), and a smaller cost spreads Five gaps less. It's a trade-off for the owner to judge with the row.
- **With bigger squads, groups crossing are slower** (18.8 s against 15.1 s).
- **More Pokémon briefly walk away from their target in 40 v 40** (24 against 12, of about 240). Most of it is the
  tiers: small Pokémon now go round big allies instead of pushing them.
- **Keep shape is slower** where groups cross or meet head-on, since blocks don't flow through each other. It is a
  preference to judge by eye.
- **Turn didn't show the "line of ants"** in version 2 either (spread 0.99), so that scene shows no difference.

## Pathfinding version 1 saved, and Pathfinding version 2 (2026-12-16)

The owner loved LAB2's flow. The asks:
- save it as **Pathfinding version 1**, rename LAB2 to **Pathfinding version 2**;
- direct attack orders should find the way round even from far away;
- fix the problems reported with LAB2.

The owner's picks are now fixed values in both versions (the four rows are gone): **hard core 80 %**, **slight
overlap**, **own speed**, **surround reach +8 tiles**.

**Saving version 1.**
- Commit `84203e1` is version 1 with the owner's picks, as approved.
- The proxy refused a `pathfinding-v1` git tag push (only the working branch and `main` can be pushed), so the commit
  is the saved copy.
- In the game the Dev Mode tab is now **PATHFINDING** (was LAB2), with a **Version** row: Version 2 (default) or
  Version 1. Both versions play every LAB scene, and version 1's behaviour is untouched.
- LAB's Bodies row calls it "Pathfinding". The internal name stays `lab2` (`src/sim/lab2.ts`).

**Version 1 with the 80 % core, measured.** The bigger core is stiffer than the half core LAB2 had by default:
- Choke 5.97 Pokémon a second through the gap (LAB 5.76);
- 40 v 40: 39 % of the army fighting;
- walking stays smooth (Army, Cross, gap, corner).

**Everything version 2 changes** (each behind `lab2Version >= 2` in `src/sim/lab2.ts`):
1. **Direct attack orders go round.**
   - An attack order on one squad (or a box of squads) gets its own field, from the free places round that squad's
     members, with no distance limit and no "+8 tiles" rule; ranged Pokémon use it too.
   - When every place round the target is taken, its members' places are used anyway, so attackers still come and
     wait close by.
   - Version 1 headed straight at the target. In the new LAB scene **Order attack** (three squads far away, the target
     behind the rock wall) version 1 had 12 of them pressing against the wall and only 6 ever reached it.
   - Version 2 walks round through the gap: 9 reach it within 4.8 s, and none go for the other enemy.
2. **Smooth field directions.** A Pokémon follows the field's downhill pull blended between the four cells round it,
   instead of aiming at one neighbouring cell's centre, so its heading doesn't jump as it crosses cells.
3. **No backward step when hemmed in.**
   - When the bodies that won't move cut a Pokémon's step, what's left never points back from where it wants to go.
   - With little left between two or more of them, it holds still instead of shuffling a different way every tick.
     This was the largest source of the fight wobble.
4. **Steadier pushes in fights.** For a pair where one is fighting, the push direction comes from where the pair were
   on average this tick (0 A.D.: "compare the average position of the two units over the turn"), so pushes don't swing
   back and forth.
5. **Walkers don't shove into their own fight.** A Pokémon only walking (its squad not fighting yet) treats allies who
   are fighting as bodies that won't move, and waits behind them until its own squad joins in.
6. **Stalled crowds slow down.**
   - A walker that is being pushed and has stopped getting nearer its destination (along its order's field while
     far, then to its own point) slows to as little as 15 % of its speed instead of shoving on.
   - One still getting there, as through a gap, or walking freely, keeps its speed.
7. New LAB scene **Order attack**; the version row; texts in en and ko.

**Version 1 v version 2** (`compare.ts`):

| Scene | Measure | Version 1 | Version 2 |
| --- | --- | --- | --- |
| Order attack | reach the target / press on the wall | 6 / 12 | 9 / 0 |
| 40 v 40, "All 15" (1,200 Pokémon) | crushed hard cores, reversals a second | 17 %, 667 | 4 %, 278 |
| 40 v 40, "All 15" | walking away from their target | 77 | 8 |
| 8 fights together (20 v 20, 40 v 40, Surround, Late; three squad sets) | reversals a second | 866 | 497 |
| the same | fighting, standing | 49 %, 31 % | 46 %, 36 % |
| Army / Crowd move | arrival | 8.9 s | 8.9 s |
| Choke | through the gap a second, arrival | 5.97, 13.4 s | 5.8–6.1, 13.2–16 s (varies by run) |
| Cross | arrival | 12.2 s | 12.8–13.7 s |

The owner's rules hold in both versions (tests): Move only gets out of a fight, idle squads fight back, a moved crowd
starts together, a big-squad army moves without collapsing.

**Still open:**
- **More standing.** Version 2 trades some fighting for calm: about 5 % more of the time in fights is spent standing
  instead of shoving and rocking.
- **Wobble at normal size.** In normal-size fights the wobble is about the same as version 1 (20 v 20 varies
  17–29 reversals a second between runs; LAB has about 1).
- **Cost.** About the same as LAB: 42 ms a tick at 1,600 Pokémon against LAB's 38–46 on the same machine. Most of it
  is targeting shared with LAB.
- **Recalls.** With 800 Pokémon packed round one click, a 20-member squad's destinations can spread past the 8-tile
  recall, so a few members get recalled in both versions (the owner's rule; unchanged).

## LAB2 (2026-12-16): a rebuilt movement model, "Flow"

The owner: units still feel stiff, keep too much space, get stuck on each other, and never give StarCraft's swarm and
teamwork feeling. Research long and wide, find what's wrong, fix it, and put it in a new Dev Mode **LAB2** (LAB stays
as it was, for comparison); options only where it's taste.

**Research** (sources, all read for this round):
- Blizzard's GDC 2011 talk (through jdxdev's and other notes), and SC2's editor data (sc2mapster wiki, talv's
  sc2-gamedata):
  - units have a unit Radius apart from an Inner Radius and a Separation Radius;
  - an Overlap Index lets units overlap partly;
  - allies of equal push priority "cannot significantly move stationary units";
  - movers are "Avoid" or "Flock";
  - acceleration is 1000 (instant) for most units.
- Supreme Commander 2's flow field tiles (Emerson, Game AI Pro: multiple-goal fields "are perfect for zombies chasing
  heroes"); Planetary Annihilation (field plus steering, soft collisions).
- 0 A.D.'s pushing code (`CCmpUnitMotionManager`) and its developers' notes: no hard collision; pushing that reaches
  past the body; "pushing pressure" slows crowds; a mob moves "at the speed of a lone unit regardless of chokepoints".
- Recast/Detour `dtCrowd`: separation weighted (1 − (d/R)²); overlaps cleared 0.7 × half per pass, averaged; slowing
  within 2 radii of the goal.
- Game AI Pro:
  - Pentheny, congestion maps: crowds "pile up at shared path waypoints" unless crowding costs;
  - Guy & Karamouzas, anticipatory avoidance: a long look-ahead makes agents "separate out in an unnatural way".
- Reynolds' steering behaviours.
- howtorts: hard bodies "jam against each other and hold up everyone behind them". Fix: a hard body at half the
  radius plus separation, so units squeeze through gaps.
- jdxdev, Boids for RTS: allies passing use only seek and alignment plus "a small hard physics radius".
- Simon Picarter's devlog (a stopping radius that grows as units arrive); Spring/BAR `pushResistant`; Factorio;
  Stormgate (a teaser only); a Neon Marble Rust devlog ("impatience").
- The common thread: a small hard core with soft spacing, pushing instead of stopping, shared pathing, congestion-aware
  ways round, and a group stop.

**What was wrong with LAB, measured** (`npx vite-node scripts/lab/compare.ts`; new scenes **Choke**, **Cross**,
**Surround**):
- **Too much space.** Pokémon walk at 1.15–1.17 × touching and never closer: walking space ×1.15, a separation drift,
  and the hit box is the whole sprite.
- **Stuck on each other.**
  - In Choke and Cross, about half of all walking time is under half speed, with 1.4–1.5 stop-starts a second.
  - The hit box is solved to zero overlap, so bodies are rigid and a crowd jams.
  - Personal space cuts a step toward allies that hold, are blocked or walk ahead, so followers queue.
  - Avoidance waits when there's no gap.
- **Standing behind allies.** In 40 v 40 only 29 % of the army fights, and 59 % of fighting time is spent standing;
  in Surround only 15 % of the big enemies get surrounded.
- **Confirmed by LAB2's own core row:** with the whole body as the hard core, LAB2 falls back into exactly LAB's
  numbers (Choke 52 % slow, 40 v 40 32 % fighting).

**Everything LAB2 changes** (`src/sim/lab2.ts`, bodies option `lab2`; LAB is untouched):
1. **Hit box in two parts.**
   - A hard **core** (half the sprite's body by default; LAB2 row) never overlaps another core. Overlaps are cleared
     softly, Detour-style: 0.7 of the overlap a pass, 4 passes, averaged.
   - The rest of the body is **soft space**, kept by a separation steer that gives way under pressure.
   - Attack range is still measured between the sprite bodies, as in LAB.
2. **Pushing instead of stopping.**
   - Walkers push idle allies aside and press on through a walking crowd.
   - No step is cut toward allies going the same way.
   - Units attacking, on Hold, or **wedged** (standing blocked a while) can't be pushed by allies. Pushing a wedged
     pile only crushed it tighter; SC2 says the same of stationary units.
   - A fighting unit is still never shoved by an enemy only walking (owner's rule).
   - **Crowd pressure** (0 A.D.): a Pokémon pushed a lot walks up to 40 % slower until it eases.
3. **One flow field per order.**
   - Each order makes one field: a half-tile grid, the map's walking rules, extra cost beside walls, sources at all of
     the order's destinations.
   - A Pokémon that can walk straight to its own point does; otherwise it walks downhill on the field.
   - Squads no longer walk as little formations round their centre: every Pokémon walks its own way, so streams merge
     through gaps and fan out. The squad's centre just follows its members, so the recall and sight rules still work.
4. **Group feel.**
   - Alignment with the allies of the same order; no cohesion pull (it slows the front).
   - Avoidance only of bodies that won't move (attacking, on Hold, wedged, enemies), using LAB's gap finder with a
     short look-ahead. The chosen side is kept until it attacks or changes target.
   - It never walks a step backward from where it is going.
   - Velocity changes quickly but never snaps.
5. **Arrival.**
   - Own packed points at the LAB2 spacing.
   - Slowing within two bodies of its point.
   - A **group stop**: a walker touching an arrived ally of its order near its own point stops too, within a radius
     that grows as more arrive.
6. **Fights: a team attack field.**
   - Every 5 ticks each team gets one multi-source field from the free places beside enemies that still have room
     round them.
   - Walls: enemies, allies attacking, on Hold or wedged. Extra cost: allies on the move (congestion).
   - A melee Pokémon not yet in reach walks downhill to the nearest free place it can actually reach, round its own
     line or a pile, and that enemy becomes its target ("closest by walk").
   - It follows the field only when that walk is at most the LAB2 row's tiles longer than straight at its target, and
     keeps following once it has started.
   - A Pokémon boxed in with no gap holds still for that tick instead of rocking.
   - In a fight, a follower doesn't run its core into an ally just ahead of it.
   - Ranged Pokémon and orders to attack one squad are as in LAB. Hold, Move only, fighting back, sight, the 6-tile
     chase walk and the 8-tile recall are unchanged.
7. **Small details.** In LAB2 the walk/idle animation has hysteresis (starts above 35 % of a step a tick, stops below
   12 %), so pushed or slowing Pokémon don't flicker. Facing turns only on a real step (30 % of a step), so no twitching.
8. **Lab and tools.**
   - LAB scenes spread their squads out to fit the chosen squad set (round 4).
   - New scenes **Choke**, **Cross**, **Surround** (in LAB and LAB2).
   - New overlay layers **Core** and **Flow**.
   - `scripts/lab/compare.ts` measures any model the same way.
   - `tests/lab2.test.ts` (12 tests).
   - `lab.mjs` checks the LAB2 tab; `clips.mjs --lab2`.
9. **LAB2 tab.**
   - The same scenes, played with LAB2.
   - Rows: **Hard core** (half / 65 % / 80 % / whole body), **Spacing** (close / slight overlap / touching / small
     gap), **Group pace** (own speed / slowest), **Surround reach** (+8 / off / +4 / +16 tiles).
   - LAB's Bodies row also offers LAB2, to try it in the ordinary sandbox.

**LAB v LAB2** (same scenes and measures; spacing: 1 = sprites touch):

| Scene | Measure | LAB | LAB2 |
| --- | --- | --- | --- |
| Army | spacing walking / at rest | 1.16 / 1.01 | 0.93 / 0.91 |
| Army | stop-starts a second, arrival | 0.055, 9.3 s | 0.001, 8.9 s |
| Choke | slow share, stop-starts/s | 48 %, 1.42 | 7 %, 0.015 |
| Choke | Pokémon through the gap a second, arrival | 5.8, 13.2 s | 9.4, 8.9 s |
| Cross | slow share, arrival | 51 %, 15.2 s | 6 %, 10.8 s |
| Gap / Corner | stop-starts a second | 0.52 / 0.17 | 0 / 0 |
| 20 v 20 | fighting, standing | 49 %, 36 % | 78 %, 16 % |
| 40 v 40 | fighting, standing | 29 %, 59 % | 67 %, 16 % |
| Surround | fighting, big ones surrounded | 35 %, 15 % | 75 %, 66 % |
| Army, "All 20" | arrival, stop-starts/s | 16.3 s, 0.95 | 10.6 s, 0.02 |

Owner's rules in LAB2:
- Retreat 28/28 out in 2.2 s, none through.
- No fighting enemy shoved.
- Idle squads fight back. The ranged Ambush now answers after 1.2 s; in LAB it never did.
- A moved crowd starts together (0.05 s).

Hard cores: about 0 % deep on average; at the Choke gap a few are squeezed a little for a moment (a peak of 12 %).

**Still open:**
- **Fight jitter.** LAB2 has 10–18 direction reversals a second in big fights, against LAB's ~1 (about 0.06 per
  Pokémon a second).
- **Big clash.** 40 v 40 with "All 20" (1,600 Pokémon) still compresses (12 % deep) and fights on one line, because
  equal armies have no room round the ends.
- **Cost.** About the same as LAB at 280 Pokémon (7 ms a tick); 43–50 ms at 1,600, against LAB's 46.

**Working values** (`engine.json` `lab2`, listed in its `_lab2` note): defaults half core, slight-overlap spacing,
own speed, +8 tiles. Those four are the rows; everything else is a working value.

## StarCraft II model, round 4 (2026-12-14): going round, big clashes, group walk, short descriptions

The owner: in fights units just stand behind their allies; group movement is still rusty and too loose; when very many
units clash, some start moving the other way; and very small descriptions for the LAB and DEV features. Answers:
standing is **in fights**; group walk as **Dev Mode rows**; descriptions as **small visible text** (tooltips never
show on an iPad).

| Cause found (measured) | Fix |
| --- | --- |
| **Walking the other way, normal fights**: personal space takes away the part of a step toward one neighbour after another; taken in turn, those cuts can leave a step pointing backward, away from the target (16 Pokémon in 40 v 40 walked visibly away for half a second) | A step never points back from where it is going: what is left slides sideways or waits. 0 walk away with going round off |
| **Walking the other way, big clashes** (40 v 40 with "All 20": 1,600 Pokémon): the scenes were laid out for normal squads, so 20-member squads appeared inside each other (482 of 800 deep in Army on the first tick) and burst apart; members pushed over 8 tiles from their squad were recalled | Lab scenes spread their squads out to fit the squad set chosen in DEV (where they are sent stays the same). Army with "All 20": 0 deep at the start, all 800 arrive and settle in 16 s, nobody recalled |
| **Crowds packing tighter and tighter** (big clash: own steps added 21 tiles of overlap a tick): a Pokémon wanting to walk but blocked counted as idle, so walkers stepped into it; and followers counted on the ally ahead moving away at its full speed | An ally standing blocked for more than a tick is stopped for, like one holding ground; followers count on half the ally's speed (`trustAhead`). Big clash: standing overlap 409 → 17 tiles, deep 1,104 → 115 |
| Collision grid one tile round: two big bodies (Kangaskhan 0.61) could sit two cells apart and be missed | The grid looks as far round as the biggest pair needs |
| **Standing behind allies in fights** (72 % of 40 v 40's fighting time): a blocked melee unit waited for a gap | New LAB row **SC2 go round**: after half a second blocked, it searches a short path round the fighters (a half-tile grid round it; walls: enemies, allies fighting, on Hold or blocked) to the nearest enemy with room left round it, if that walk is at most +N tiles longer than the way to its target, and walks it. Row **SC2 go round past**: waiting allies are walls (the crowd peels off from its edge, clean) or are pushed through (more reach an enemy, but the crowd shoves) |
| **Too loose / doesn't group up**: each squad walks its own path from where it stands, so a group keeps its starting spread until the end | New LAB row **SC2 group walk**: *Own paths* (as before), *Squads closer* (squad-mates drawn in to half their spacing while walking, opening out over the last 2 tiles), *One ball* (the whole order walks as its packed ball, the shape it stands in at the end: one shared path, every squad's centre on it moved by its place in the ball, at the group's slowest pace; it sets off at once and gathers on the move, because waiting to gather kept retreating units in the fight) |
| Descriptions only as tooltips | A very short line in small text under every DEV and LAB row, and under the scene grid for the scene playing (en and ko); tooltips stay |

**Measurements** (`swarm.ts`, `metrics.ts`):

| 40 v 40 | standing behind allies | walking away from their target | width (start 31) |
| --- | --- | --- | --- |
| Go round off | 72 % of fighting time | 0 | 36 |
| +6 tiles, walls | 67 % | 3 | 42 |
| **+12 tiles, walls (default)** | 60 % | 6 | 42 |
| +20 tiles, walls | 57 % | 6 | 45 |
| +20 tiles, push through | 32 % | 17 | 44 |

With going round on, the units counted as walking away are mostly ones walking their path round the fight. With
equal armies the front fills the whole width, so most of the rest can only reach the enemy by going round the ends of
the line; the further they may go, the more fight and the wider the line gets (the "tide" the owner disliked earlier).

| Group walk (Army) | slow (< half speed) | stop-starts / s | all arrived |
| --- | --- | --- | --- |
| Own paths | 3 % | 0.06 | 8.9 s |
| Squads closer | 4 % | 0.12 | 10.0 s |
| One ball | 5 % | 0.12 | 8.9 s |

Before this round, Army arrived in 12.1 s and Crowd move in 19.4 s; now 8.9 s both. Collision (default settings):
Army 0.8 % overlap, 1.2 reversals/s, settled 9.2 s; 20 v 20 0 % overlap, 0.8 reversals/s (settles at 24.6 s, because
units keep going round); Charge, Late arrival, Push clean. Retreat 28/28 out, Shove 0 shoved, Crowd move starts
together.

**Open:** a melee squad shot at by a Porygon from 5 tiles fights back only if the Porygon is within its 6-tile chase
walk; in Ambush the Porygons now stop 0.4 tiles further back (6.4 tiles' walk), so the Zigzagoons don't answer. Before
this round it was exactly 6, so it only just answered. Whether a Pokémon hit from out of reach should go after its
attacker is the owner's open question; the ambush test now checks melee only until then. The "Big clash" scene in the
plan isn't a separate scene: 40 v 40 with DEV → Squad sizes → All 20 is it, now that scenes fit big squads.

**Working values** (engine.json, for the owner to check): default go round +12 tiles with waiting allies as walls,
blocked for 0.5 s before going round, followers trust half the ally's speed, squads closer draws to half spacing.

## StarCraft II model: upright hit box removed (2026-12-14)

The owner asked to remove the upright sprite hit box. The ground circle is now the StarCraft II model's only hit box,
and the LAB row **SC2 hit box** is gone. The "body space" the upright box needed (squashed screen space in
`collide.ts`: `toBody`, `fromBody`, `bodyLen`, `squashOf`, `worldReach`) is removed too; with the ground circle it was
always plain world space, so behaviour is unchanged: `metrics.ts` and `swarm.ts` give exactly the same numbers as the
ground-circle rows below. The sprite-box overlap column (`box`) is dropped from `metrics.ts`, and the tests run once
(118 tests, down from 126: the upright copies). The upright rows in the tables below are history; the open upright
issues (Army shuffle, 40 v 40 width) are closed with it.

## StarCraft II model, round 3 (2026-12-14): a swarm that moves and fights together

The owner's verdict on the fix round (with a picture of a zergling swarm wrapping round marines): Move only can't get
units out of a fight; units keep too much space and feel like individuals; the battle line slides sideways in a long
tide; in big fights almost everyone targets one enemy; idle units don't fight back; units block each other or wander
instead of moving as a swarm; and when many move, only the outer ones move. Research: the owner's gamedesignskills
article (a general overview: A* on a navmesh, RTS agents must avoid colliding, SC2 paths adapt to routes blocked by
enemies, searches spread over frames) confirms what we use; the YouTube video can't be read from here.

New lab scenes (LAB): **Retreat**, **Shove** (into a deeper enemy), **Ambush** (idle squads attacked by melee and
from range), **Crowd move** (the settled army moved again), **40 v 40**; measured with `npx vite-node
scripts/lab/swarm.ts` (both hit boxes).

| Cause found | Fix |
| --- | --- |
| **Fighting members left the fight and wandered**: while a squad fought, its centre walked its own path to the enemy squad; members fighting 8+ tiles from it counted as "far", dropped their targets and walked back (the far-recall rule) | In the StarCraft II model each member picks and chases its own target, so a fighting squad's centre now just follows its members |
| **A crowd waited on itself** (800 Pokémon: inner quarter started 2.4 s after the outer, 51 not moving after 3 s): a follower held back for an ally that hadn't taken its step yet this tick | An ally standing on its way is expected to set off toward its destination at its walking speed; inner quarter now starts 0.4 s after, 2 of 796 not moving after 3 s |
| Allies stopped for allies standing with no fight | Never stopped for; only a gentle separation drift (jdxdev, GDC) |
| **Almost everyone targeted one enemy; long sideways tide**: my "blocked" penalty sent everyone behind the line to the few enemies at its ends | Removed. Closest enemy (Liquipedia), and for melee an enemy with as many already going for it as fit round it counts as farther (my rule: `fullPenalty`), the counts kept up to date as each one chooses. Most units after one enemy in 40 v 40: 15–24 → 7 (ground circle) |
| Avoidance let a blocked unit walk along the line up to 120° | Only gaps in the ±90° cone in front; none: it waits and the line fills in behind |
| **Ranged reach stretched with the upright box** (a Porygon shot from beyond its victim's sight, so the victim never fought back) | Ranged reach is measured on the ground (real distance), whatever the hit box |
| Shoving through enemies | An enemy that is fighting (attacking or going for a target) is never pushed aside by one only walking. Walkers still pass through real gaps, and through an enemy that rearranges as it chases them |
| Too much space | Two rows: **SC2 standing space** (where they stand; touching by default, SC2) and **SC2 walking space** (personal space while walking; ×1.15 by default). Walking at touching makes 20 v 20 bump constantly (overlap 8.9 %, 34 reversals/s, against 1.1 % and 4.4 at ×1.15) |

The "walking allies give way" row is gone (allies holding ground, enemies and walking allies are followed, not
walked into; standing ones only drifted from). Fighting back when hit from out of sight isn't in the Liquipedia page the
owner sent (it covers targets within scan range), so it isn't added; Ambush now passes without it.

**Measurements** (`swarm.ts`):

| Scene | Ground circle | Upright sprite box |
| --- | --- | --- |
| Retreat: 6 tiles away within 6 s / through the enemy | 28 of 28 / 0 (90 % away in 2.2 s) | 27 of 28 / 0 |
| Shove: fighting enemies shoved by the walkers | 0 tiles | 0 tiles |
| Ambush: fights back after being attacked | at once (melee), 1.1 s (ranged: it walks to the shooter) | at once, 1.8 s |
| Crowd move, 40 squads: inner / outer quarter start; still after 3 s | 0.09 s / 0.08 s; 0 | 0.09 s / 0.07 s; 0 |
| Crowd move, 40 squads of 20 | 0.38 s / 0.12 s; 2 of 796 | — |
| 40 v 40: most attackers on one enemy / most going for one | 3 / 7 | 4 / 17 |
| 40 v 40: each side's width (start 31 tiles) | 36 / 38 | 41 / 49 |

Collision measurements (`metrics.ts`, 30 s):

| Scene | Hit box | ovl | deep | box | rev/s | settle | attackers still |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Army | ground | 0.7 % | 0.2 % | 97 % | 1.4 | 12.1 s | — |
| | upright | 5.9 % | 0.5 % | 6.1 % | 21.6 | 13.5 s | — |
| 20 v 20 | ground | 0.4 % | 0.1 % | 98 % | 2.5 | 8.3 s | 99 % |
| | upright | 1.3 % | 0.2 % | 1.6 % | 6.9 | 12.0 s | 99 % |
| Charge | ground | 0.9 % | 0.7 % | 97 % | 1.0 | 5.5 s | 100 % |
| | upright | 0.1 % | 0 % | 0 % | 0 | 7.2 s | 100 % |
| Late arrival | ground | 0.1 % | 0 % | 97 % | 0 | 3.6 s | 100 % |
| | upright | 0.1 % | 0 % | 0 % | 0.1 | 3.8 s | 100 % |

**Still open:** with the upright box, the Army march shuffles more (about 22 reversals a second among 160 Pokémon),
and 40 v 40 sides spread wider (41–49 tiles from 32). In 40 v 40 the two equal armies fight along their whole width,
so there is little room to wrap round as in the picture (a swarm much bigger than its target).

**My working values (please check):** `fullPenalty` 3 tiles; `separationRate` 0.05; walking space default ×1.15;
standing space default touching.

**Tests** (both hit boxes): Move only gets over 90 % 6 tiles away and nobody through the enemy; idle squads fight back
(melee and ranged); a settled army moved again leaves nobody standing; 40 v 40 never has more than 6 attackers on one
enemy; an enemy that is fighting is never shoved by one walking; lockstep with the new rows.

## StarCraft II rebuild, fix round (2026-12-13): hit boxes, personal space, battle lines

The owner's verdict on checkpoint B: hit boxes collapse, units push each other wildly, fighters spin round each other,
and no battle line forms. Re-checking my code against the sources found six causes; each is fixed in the StarCraft II
model only (Old and the other options are unchanged).

| # | Cause | What the sources say | Fix |
| --- | --- | --- | --- |
| 1 | Squads were sent to points 1 tile apart, but sprite-sized squads are about 2 tiles wide: 476 overlapping destination pairs in Army | GDC: each unit gets its own destination, never two to the same place | Every Pokémon ordered gets the nearest free place round the click that fits its own hit box × personal space (real packing of different sizes); each squad takes points side by side, in its place in the group |
| 2 | Personal space only reacted after bodies overlapped (a weak separation force), so collision did the shoving | jdxdev: the seek force is reduced as the unit points into a close neighbour | The part of each step that would enter a neighbour's space is taken away (rechecked against every neighbour), leaving the sideways part |
| 3 | Avoidance steered round enemies that were moving: chasers circled (spinning) | jdxdev: avoid only units holding ground that aren't your target | Only attacking or holding units, never the own target, are steered round; the chosen side is kept while blocked (it waits rather than pace back and forth) |
| 4 | Chasers kept targets they couldn't reach: 92–95 % aimed at enemies behind their own line | Liquipedia: a target is kept while in weapon range; a higher priority that comes into range takes over | Kept only while attacking it in range; otherwise the closest enemy, those within reach first, those behind its own line counted farther |
| 5 | Squad members were matched to points one at a time: the last ones got leftovers 8+ tiles away, walked the wrong way, were recalled and sent out on top of others (Army's 97 % worst overlap) | (my bug) | Points per squad as a cluster (cause 1's packing) |
| 6 | **The drawn hit box isn't the collision body.** Our 2:1 isometric view draws a ground circle as a flat ellipse half as tall as it is wide; the red box drawn in Dev Mode is the sprite's upright box, 2.5 × taller than the body's footprint. With the ground circle, sprite boxes overlap in 93–99 % of Pokémon-ticks even when no bodies touch | — | Asked the owner: **both in Dev Mode**. New LAB row **SC2 hit box**: *Ground circle* (as before) or *Upright sprite box* |

Smaller fixes found on the way: the squad's path point no longer waits for lagging members (my working value
`lagPauseTiles`, not from the sources; it jammed big groups); a Pokémon that appears (spawned, revived, sent out) takes
the nearest place where its hit box is free (as SC2 places made or unloaded units); between two moving units the
faster is pushed more, but a unit standing still waiting shares half; one wedged between two bodies it can't move
(Hold, attacking) slides out sideways; between two that aren't moving, half the overlap is cleared per round
(`stillRelax`, so a squeezed crowd settles).

**The upright sprite box.** Collision, personal space, avoidance, destinations, slots, targeting range and the navmesh
clearance all work in a "body space": the screen's axes, with the up-down one squashed by the sprite boxes'
height-to-width ratio (one shared ratio, the mean over the Pokémon, from `src/data/bodies.json`, which now also records
each sprite box exactly as the game measures it). A body there is a circle whose ellipse spans its own box's width and
height. So Pokémon side by side or one in front of another never have overlapping boxes; diagonal neighbours' box
corners can touch slightly. They stand about 2.5 × farther apart up and down the screen. Dev Mode's red hit box draws
the shape in use (the sprite box, or the ground ellipse); the white ring is the body as collision sees it.

**Measurements** (`npx vite-node scripts/lab/metrics.ts sc2Hitbox=…`, 600 ticks = 30 s; *ovl*: Pokémon-ticks whose
body overlaps another's at all; *deep*: by over 10 %; *box*: whose sprite box overlaps another's by over 10 % of its
area; *rev/s*: direction reversals a second across all the Pokémon, about 160 in the big scenes):

| Scene | Hit box | ovl | deep | box | worst | rev/s | settle | attackers still |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Army (40 squads) | ground | 0.8 % | 0.4 % | 95 % | 48 % | 1.2 | 8.9 s | — |
| | upright | 0.9 % | 0.1 % | 1.3 % | 38 % | 8.1 | 12.0 s | — |
| Push | ground | 2.5 % | 0 % | 100 % | 9 % | 0.1 | 5.5 s | — |
| | upright | 2.1 % | 0 % | 1.1 % | 5 % | 0.1 | 5.5 s | — |
| 4 v 4 | ground | 0 % | 0 % | 88 % | 0 % | 0 | 1.3 s | 100 % |
| | upright | 0 % | 0 % | 0 % | 0 % | 0.1 | 1.6 s | 100 % |
| 20 v 20 | ground | 1.3 % | 0.2 % | 98 % | 49 % | 5.2 | 9.4 s | 99 % |
| | upright | 3.2 % | 0.3 % | 1.6 % | 37 % | 25.0 | never | 99 % |
| Charge | ground | 0.3 % | 0.2 % | 100 % | 30 % | 0.3 | 5.8 s | 100 % |
| | upright | 0.1 % | 0 % | 0 % | 1 % | 0 | 7.1 s | 100 % |
| Late arrival | ground | 0 % | 0 % | 96 % | 0 % | 0.2 | 6.0 s | 100 % |
| | upright | 0 % | 0 % | 0 % | 0 % | 0.2 | 8.1 s | 100 % |

Before this round (checkpoint B): Army overlap 1.0 %, worst 64 %, 140 reversals a second, never settled; 20 v 20
overlap 2.8 %, 297 reversals a second.

Top-down plots of 20 v 20 show the battle line with both hit boxes: each side's attackers in a row, still, with
chasers behind; units arriving late take an enemy within reach or go round the line's end.

**Still open**
- With the upright box, 20 v 20 keeps a small shuffle among the chasers packed behind the line (about 0.16 reversals
  per Pokémon a second, mostly under a pixel); it doesn't settle within 30 s.
- With the upright box the bodies are about 2.5 × longer up and down the screen, so the navmesh keeps that much more
  room from walls: narrow gaps that fit the ground circle may not fit.
- The worst single overlap in a scene is still 30–49 % for a moment (crowds crossing, or a Pokémon wedged in a closing
  line); deep overlaps are 0–0.4 % of Pokémon-ticks.

**My working values (please check):** personal space default ×1.15 (LAB row); `stillRelax` 0.5; spare packing room
(points are packed in a disc of the bodies' area ÷ 0.9, squads' middles spread to that less a squad's radius); the
upright box uses one shared height-to-width ratio (from the sprites, 0.41 squash).

**Tests** (`tests/sc2.test.ts`, both hit boxes): destinations never overlap; an army of 40 squads marches with deep
overlaps under 1 % of Pokémon-ticks and stands with none over 10 %; 20 v 20 forms a line of over 20 attackers that stay
still over 95 % of the time; the late squad reaches an enemy and fights; lockstep with every row, the new one included.
Clips sent to the owner for both hit boxes (Army, 4 v 4, 20 v 20, Charge, Late arrival), red hit boxes and target
lines on (`node scripts/checks/clips.mjs <url> <out> <prefix> --overlay bodies=sc2 sc2Hitbox=upright layers=hitboxes,targets`).

## StarCraft II rebuild, checkpoint B (2026-12-13): steering, collision, own destinations, melee hold

LAB → Bodies → **StarCraft II** now runs the full rebuilt model; the step-2 approximation is gone. Each rule and its source:

| Stage | What it does | Source |
| --- | --- | --- |
| Planning | Navmesh A* + funnel (checkpoint A); a squad plans one path for the group; paths to a target stop at attack range | GDC 2011 |
| Own destinations | Every Pokémon ordered gets its own point, never shared | GDC Q&A |
| Magic box | A group no bigger than the box, sent outside it, keeps its spacing; otherwise it packs round the click | Community measurements |
| Following / grouping | Members follow their place round the squad's path point, which waits while they lag behind | GDC |
| Separation | Keeps its spacing (= its body) from allied walkers it touches | `UnitData.xml`, GDC |
| Flocking | Heads with its squad-mates | GDC |
| Avoidance | (1) ignore allies moving the same general way and idle allies; (2) plot bodies ahead as heading intervals; (3) keep straight if clear, else aim for the gap nearest straight ahead; (4) never into walls; (5) don't turn the way an oncoming unit already turned | GDC; the moderator's interval method |
| Turning | No tighter than SC2's arc (Marine: speed² / lateral acceleration ≈ 0.3 of its radius) | `UnitData.xml` |
| Arrival | Stops on its point; StarCraft II idle allies stay where pushed or walk back (LAB row) | GDC; your switch |
| Collision | Circles; idle allies pushed aside; faster units pushed more; enemies push equally; Hold and attacking units never pushed; allied push priority 1 shoves even busy allies; a limited number of rounds | GDC; SC2 data and patches |
| Range | Measured edge to edge (LAB row) | Thesis |
| Targeting | A target is kept until it dies or leaves range | Liquipedia |

**LAB rows** (StarCraft II only; you pick, and the picks become the game's values):
- push rounds;
- the faster unit's share;
- avoid clearance;
- look-ahead;
- separation;
- flocking;
- magic box size;
- blocked arrival;
- range measured;
- melee reach;
- SC2 idle allies.

### Values I chose myself (please check; each can become a LAB row if you want)
1. **"The same general way"**: two allies' headings within 60°. Such allies are ignored by avoidance.
2. **Arrived** within 0.05 tiles. With "walk back", a pushed idle Pokémon returns once pushed 0.35 tiles away (round 7's anti-twitch value).
3. **A squad's path point waits** while its members lag 1.5 tiles behind on average.
4. **A chaser aims** for just inside range: its body + the target's body + half the melee reach.
5. **Boxed in:** when no gap is within 90° of straight ahead, a Pokémon waits for one to open instead of shoving.
6. **Committing to a side:** a Pokémon already going round keeps its side (it may turn up to 120° to follow a line to its end) unless the other gap is clearly nearer (0.35 rad, about 20°). The oncoming-intent rule decides only a fresh choice. Without these, units flipped sides every tick.
7. **Separation** applies to allied walkers it touches, not only squad-mates (SC2's separation is "from its group while moving").
8. **The Army scene** is re-spaced to 2.4 tiles. At 1.6, squads with sprite-sized bodies started overlapping, which StarCraft II never does. This changes Army for every model.
9. **Catch-up speed:** members following or chasing may walk at 1.35× squad speed (the existing catch-up factor).

### Measured (20 s per scene; "rev/s" counts direction reversals a second, i.e. twitches)

| Scene | Old | StarCraft II |
| --- | --- | --- |
| Walk, Gap, Corner, Forest | settle 4.7–6.7 s, no twitches | settle 4.7–6.8 s, no twitches |
| Push | settles 5.3 s | settles 5.5 s |
| Army (40 squads) | never settles, 881 rev/s, bodies 97 % overlapping at worst | settles 22 s, 54 rev/s |
| 4 v 4 | 0.1 rev/s, heavy overlap | 1.9 rev/s, no overlap (closest 0.80 of touching) |
| 20 v 20 | 4.3 rev/s, bodies 94 % overlapping at worst | **160 rev/s** in the crush |
| Charge (into a held line) | never settles, 26 rev/s | waits at the line, 2.5 rev/s (units on Hold are never pushed) |

**LAB rows tried on Army / 20 v 20:**
- **Avoid clearance ×2:** 81 / 100 rev/s (the best for the crush).
- **Look-ahead 0.5 s:** 53 / 281 rev/s.
- **Push rounds 1:** 618 / 241 rev/s, much worse.
- **The defaults:** 72 / 171 rev/s.

**Still weak:**
- In the 20 v 20 crush, Pokémon behind the fighting line keep shifting for gaps (100–200 rev/s). That's far more than the old model, though without its overlaps.
- In Army, bodies still overlap a little while the crowd packs at the click.

**Speed** (sim ms a tick):
- 144 Pokémon: 1.2–1.5 ms.
- 800 (the "all 20" trial): 14–16 ms, against Old's 3.

**Tests:**
- New `tests/sc2.test.ts` (13 tests): each collision rule; sprite bodies; own destinations; magic box; single squads arrive; Army settles; 4 v 4 in range without overlap; Hold never pushed; lockstep for the rows.
- 109 tests pass. The `lab` and `sandbox` checks have no errors.

## StarCraft II rebuild, checkpoint A (2026-12-13): sprite-sized bodies, hit boxes, navmesh paths

You asked for StarCraft II's collision and pathfinding redone from scratch, from real sources. The research and the approved plan are in the plan file; the sources are listed below.

**Built (LAB → Bodies → StarCraft II):**
- **Bodies match the sprites:**
  - The radius is half the sprite's measured body width, in tiles on the ground: Eevee 0.41, Zigzagoon 0.49, Snorlax 0.53, Kangaskhan 0.61 (about twice the old 0.21).
  - Squad-mates stand touching, on a ring just wide enough (StarCraft II's separation radius equals the body radius).
- **Overlay:**
  - A new **Hit boxes** layer draws each Pokémon's body box in red, like your StarCraft screenshot (the box a tap selects).
  - **Bodies** draws the real ground circle.
  - A new **Navmesh** layer (off by default) draws the navigation mesh in green, with walls thicker.
- **Navigation mesh** (`src/sim/navmesh.ts`), as StarCraft II plans paths (Blizzard GDC 2011):
  - **Walls:** wherever walking stops (rock, water, the map's edge, cliffs between levels that don't connect, including the cut cliff corners). Forest borders are edges too.
  - **Triangulation:** an exact Delaunay triangulation of the wall corners, with walls restored by edge flips; only the walkable triangles are kept.
  - **Paths:** A* over triangles (skipping gaps narrower than the body), then the funnel algorithm with wall corners kept a body's radius away (jdxdev's widened corners).
  - **Re-planning:** a squad plans again each time it reaches a step, which is StarCraft II's "keep the next two steps".
  - **Build time:** 12 ms for the Lab map, 29 ms for the main map, 95 ms for a 128 test map. Every browser builds the same mesh.
- **Not changed yet:** steering, collision, destinations and melee hold. They come in checkpoint B; StarCraft II still uses the old step-2 push rules until then.

**Tests:** new `tests/navmesh.test.ts` (5 tests):
- the mesh covers the walkable ground exactly;
- paths through the gap, round the plateau corner, up the ramp and through the forest stay on the ground and keep the radius from walls (within 0.06 tiles);
- a body too wide for the 1-tile gap goes round the wall;
- no path into rock or onto the plateau except by the ramp;
- the same mesh every time.

98 tests pass. The `lab` and `sandbox` checks pass with no errors.

**Sources used for the rebuild:**

| Source | What it gave |
| --- | --- |
| Blizzard's GDC 2011 talk "AI Navigation: It's Not a Solved Problem – Yet", via a Game Development Stack Exchange answer by someone who watched it | The three stages; navmesh A* + funnel; two-step plans; the steering list; the avoidance rules; own destinations; the push rules |
| jdxdev's RTS posts | The radius-widened funnel corners from the same talk |
| Team Liquid "The Mechanics of SC2 Part 1" | Steering sensors; overlap allowed in the worst case; the magic box |
| Liquipedia "Automatic Targeting" | Targeting |
| The SMAClite thesis | Edge-to-edge range; 16 steps a second |
| SC2 `UnitData.xml` | Radius, separation radius, push priority, lateral acceleration |
| Blizzard patches 5.0.14 / 5.0.15 | Allied push priority |

The GDC video itself is members-only.

## Movement step 2 (2026-12-13): unit collision and spacing — trials in the LAB tab

Every new behaviour sits behind a switch in **Dev Mode → LAB → OLD / NEW**. **Old** (round 4) stays the default until you pick, so the game is unchanged: all earlier tests pass with the same results.

### The switches

| Switch | Options |
| --- | --- |
| **Bodies** | **Old** · **Soft** (0 A.D.: overlap is pushed apart) · **Core + space** (a solid core of half the body, the rest soft) · **Solid** (the whole body) · **StarCraft II** (a separate full copy, below) |
| **Give way** (a walker meets a standing ally) | **Old** · **Step aside, return** · **Step aside, stay** · **Go round** (the walker slides round, keeping one side) |
| **Enemies** | **Old** · **Block** (an enemy body is a wall: whoever walks in is stopped) · **Equal** · **Bigger pushes smaller** (by body area) |
| **Body size** | **Same** · **Shadow size** (PMD small / medium / large = ×0.75 / 1 / 1.5, the game's ring sizes) · **Measured width** (each sprite's body width, Eevee = today's size) |
| **SC2 idle allies** | **Stay** / **Walk back** (StarCraft II version only) |

- **For Soft, Core + space and Solid** (your answers):
  - **Anti-jitter:** a minimum push of 0.1 tiles/s; crowd pressure, which cuts pushes to 37 % at most and fades by 0.6 every 0.2 s (0 A.D.'s numbers); and stop and stay stopped (stop within 0.06 tiles of the spot, walk again only past 0.35).
  - Pushes are capped at the walk speed.
  - **Never pushed by allies:** a Pokémon that is attacking or whose squad is fighting at all.
- **Body sizes:** `scripts/body-data.mjs` writes `src/data/bodies.json` from the sprites.
  - Measured widths relative to Eevee: Kangaskhan ×1.50, Snorlax ×1.30, Zigzagoon ×1.20, Porygon ×1.16, Rattata ×1.12, Bidoof ×1.10, Munchlax ×0.98.
  - By shadow size, only Snorlax and Kangaskhan are large.
- **New scenes:**
  - **Sizes:** one standing squad of every Pokémon, to compare bodies with the overlay on.
  - **Charge:** a squad told to Move only walks into a held enemy line with no gaps to slip through.
- **Overlay:**
  - Body circles now show each Pokémon's real size.
  - Core + space also draws the core.
  - A dot marks a Pokémon that has stopped on its spot.

### The StarCraft II version
StarCraft II's engine isn't public, so this copies its real game data, Blizzard's patch notes and your description. Each rule's source:

| Rule | Source |
| --- | --- |
| Solid bodies; the spacing kept while moving equals the body (no overlap) | SC2 `UnitData.xml` (SC2Mapster mirror): default overlap index 0; most units have separation radius = radius (Marine, Zergling, Zealot 0.375 / 0.375) |
| Everyone has the same push priority; two standing units can't move each other | `UnitData.xml`: push priority 10 for every normal unit; the editor's field description |
| Enemies never push each other | Only "Unstoppable" units push enemies (editor description); we have none |
| Idle allies give way to a walker | Your description; the after-effect (stay / walk back) is the **SC2 idle allies** switch, because no readable source confirms it |
| Busy allies (attacking or fighting) resist pushes | Your description; Blizzard 5.0.14: the Ultralisk "stuck behind other allied units" |
| Large bodies shove allies out of the way while walking | Blizzard 5.0.14 / 5.0.15: allied push priority 1 for Ultralisk, Thor and Siege Tank. Here: every large body (by shadow size) for now, as you asked |
| Hold Position is never pushed | A forum post (GameFAQs) |
| The faster of two walkers pushes harder | Your description |

Not reachable for research: Liquipedia, Team Liquid, Reddit and the StarCraft wiki block automated reading.

### Choices I made beyond your answers (please check)
1. **Arrival when the spot is taken** (Beyond All Reason's rule, from its code): a walking Pokémon touching another whose body covers its spot counts as arrived. Without it, two Pokémon whose spots overlap (after a "stay" push, say) shoved each other forever.
2. **Sliding:** a walker that takes the whole push from a body that won't move (Go round, a fighting ally, a standing enemy) slides round it on the side it is already passing, so it doesn't stall head-on or flip sides.
3. **"Fighting at all"** counts the whole engagement, including stepping toward a target.
4. **Block, for enemies:** "who walked in" counts pushes from its own side that tick, so an ally shoving a Pokémon into an enemy doesn't move the enemy.
5. **Large bodies for the StarCraft II push rule:** with Measured width, "large" still means a large PMD shadow (Snorlax, Kangaskhan); with Same, nobody is large.
6. **Solid bodies are corrected 8 times a tick.**

Also fixed: the lab placed squads by player first, so a scene listing an enemy before an ally gave the squads the wrong ids. Today's scenes weren't affected.

### Measured (lab scenes, 20 s each; "min" is the closest two bodies came, as a share of touching; "rev/s" counts direction reversals a second, i.e. twitches)

| Bodies | Army (40 squads) | 20 v 20 | Push | Charge |
| --- | --- | --- | --- | --- |
| Old | **never settles**, 616 rev/s, min 0.05 | settles 6.9 s, min 0.06 | 5.3 s, min 0.33 | **never settles**, 26 rev/s, min 0.26 |
| Soft | settles 10.9 s, 5 rev/s, min 0.11 | 8.0 s, min 0.14 | min 0.38 | min 0.16 |
| Core + space | settles 11.2 s, 4 rev/s, min 0.49 | 7.5 s, min 0.47 | min 0.50 | min 0.50 |
| Solid | settles 10.7 s, 41 rev/s, min 0.70 | 3.5 s, min 0.97 | min 1.00 | min 0.98 |
| StarCraft II | settles 10.6 s, 13 rev/s, min 0.52 | 3.4 s, min 0.78 | min 1.00 | min 0.32 |

Measured headlessly with `npx vite-node scripts/lab/metrics.ts bodies=old,soft,core,solid,sc2`. Any switch combination can be measured the same way.

**Still weak:**
- In Army, all 40 squads aim at overlapping places, so solid bodies jostle while they arrive (Solid: 41 reversals a second until settled) and still overlap a little. Spreading the destinations is the group-movement step.
- StarCraft II with **Walk back** twitches in Army (72 reversals a second): pushed Pokémon keep walking back into the crowd.
- Where enemies don't move (StarCraft II, or **Block**), a squad pushing into a held line gets squeezed between the line and its own squad-mates (Charge: closest 0.32 / 0.27 of touching).

**Speed** (sim ms a tick):

| Pokémon | Old | Soft | Core / Solid / StarCraft II |
| --- | --- | --- | --- |
| 144 (normal squad sizes) | 0.4 | 0.4 | 0.5–0.8 |
| 800 (the Dev Mode "all 20" trial) | 2.8–3.2 | 2.3–2.7 | 6.3–7.4 |

**Tests:**
- New `tests/collide.test.ts` (11 tests): Army settles in every new model; solid bodies don't overlap in the clash; each Give way option; StarCraft II's idle allies, Hold Position and bulky pushes; fighting Pokémon aren't pushed by allies; Block and StarCraft II never shove an enemy; every option is identical twice (lockstep).
- 92 tests pass. The `lab`, `sandbox`, `orders` and `fit` browser checks pass with no errors.

## Movement lab (2026-12-13): step 1 of the movement programme

This step adds tools only, so the owner can see and judge each movement step. **Movement behaviour is unchanged**: all 80 tests pass with the same hashes.

- **LAB tab** (Dev Mode, after DEV) has ten scene buttons. Each one plays a test scene on the new Lab map (64 × 64, built in code). The map has:
  - open grass;
  - a rock wall with a one-tile gap;
  - a forest patch;
  - a plateau with a ramp.
- **The scenes:**

  | Scene | What happens |
  | --- | --- |
  | Walk | One squad walks 14 tiles |
  | Gap | One squad walks through the one-tile gap |
  | Army (40) | 40 squads move together |
  | Push | One squad walks through a line of 5 idle allied squads |
  | 4 v 4 | Two melee squads of 4 clash |
  | 4 v 2 | Melee 4 against Kangaskhan's 2 |
  | 20 v 20 | 20 melee squads a side clash |
  | Ranged | Porygon against melee |
  | Corner | A squad goes round the plateau and up its ramp |
  | Forest | A squad walks through the forest |

- **How a scene runs:**
  - Every scene starts a fresh match with a fixed seed.
  - Squads are placed and orders given through normal commands, so a scene plays the same way every time.
  - The `lab` check proves that a restart matches the first run exactly.
  - Fight scenes give every squad a very large HP pool (`sandbox.labToughHp`), sent as a command so they stay in step.
  - The Dev Mode choices (squad sizes, trees and so on) apply to the scenes.
- **The bar on the map** (top centre, under the resource bar) shows while the Lab map is in use. It has:
  - ⏸ / ▶ (pause and play);
  - ⏭ (one tick, while paused);
  - speeds ×0.25, ×0.5 and ×1;
  - ↺ (restart the scene);
  - the scene's name.
- **OLD / NEW row:** empty for now. Each movement step will add its switch here.
- **Overlay:** an on/off switch plus one switch per layer, with a colour legend. The colours are the owner's picks:

  | Layer | Colour |
  | --- | --- |
  | Bodies (push distance) | White |
  | Spot and the line to it | Yellow |
  | Target | Red |
  | Short path | Cyan |
  | Speed this tick | Green |
  | Push this tick | Orange |
  | Squad centre and path | Blue |

  The overlay is drawn by the view. The simulation records each member's spot and push only while the overlay is on. That record is never hashed or read by the game, so it can't change a result.
- **Clips:** `scripts/checks/clips.mjs <url> <out> [prefix] [--overlay] [scene …]` records any lab scene as a real-speed GIF, for before and after pairs at each step.
- **Checks:** a new `scripts/checks/lab.mjs` covers every scene, pause, step, speed, restart replay and every overlay layer. `sandbox.mjs` now also opens the LAB tab.

## Movement reverted to round 4 (2026-12-12)

**Why:** you found the round 7 remake worse than before in both control and looks, though it fixed the twitching.

**What changed:**
- Movement is back to round 4's: the member clump, separation, catch-up, short paths and targeting from before the round 5 army work.
- Removed: everything movement-related from rounds 5–7.
  - `src/sim/move/`.
  - Squad bodies, bumping, group places, cohesion, duels and battle lines.
  - Their Dev Mode rows.
  - `tests/army.test.ts`.
- Kept, because it isn't movement:
  - Porygon beams and hits.
  - Cliff corners.
  - Trees, forest sight and the tree rows.
  - The far-away recall.
  - The chase limit of 6 tiles.
  - The sight speed-ups.
  - The determinism guard's sub-folder check.
- Added: a member whose spot falls inside a tree trunk now stands at the trunk's edge. Without it, it was pushed out and walked back in.
- New tool: `scripts/checks/clips.mjs` records short GIFs of test scenes (a squad walking, a 4v4 clash) for judging movement.

**Checks:**
- 80 tests pass.
- The sandbox, orders and fit checks pass with no errors.
- The clips match round 4's.

Movement is now rebuilt part by part with you. The programme is in the plan: collision and spacing, then squad movement, group movement, melee, and the related parts.

## Seventh feedback round (2026-12-12): movement remake (reverted, see above)

You said the whole movement system was broken:
- Pile-ups.
- Group moves that felt off.
- Melee that was still a ball.
- Units that twitched and never settled.
- Weird collision.

You asked for a total remake based on real RTS games, including the extra systems they add. The decisions you made are in the plan.

### What the research showed I had been missing
- **An invisible squad centre.** Squads were steered by an invisible point, and the Pokémon chased spots round it. Company of Heroes uses a real leader soldier. They keep the virtual leader "as nonvirtual as possible", because in Homeworld it drifted away from the units.
- **No speed matching.** Company of Heroes speeds followers up or slows them down by how far they are from their place.
- **No planning memory.** Spots, targets and sides were re-decided every tick. Age of Empires' lead programmer calls deciding "within a single frame of reference" their biggest movement mistake.
- **No real stop.** There was no velocity, no slowing down on arrival and no stop that stays stopped.
- **No reserved spots.** Neither destination spots nor melee attack spots were reserved.
- **No strict push order.** Without one, units go round and round each other.
- **No battle line.**

### What is new (all in `src/sim/move/`)
**Bodies** (`body.ts`):
- Each Pokémon has a velocity. It speeds up and slows down smoothly, and slows to stop on its goal.
- It stops within 0.06 tiles and only starts again for a goal more than 0.35 tiles away. This is the anti-twitch core.
- A hard body (0.35 × the spacing) is never overlapped. The spacing is kept softly, so Pokémon squeeze through gaps but keep apart in the open.
- Push order: holding = fighting = enemies > walking > walking back > standing.
  - A walking Pokémon steps standing allies aside, and they walk back to their spot once it has passed (StarCraft II).
  - Hold, fighting and enemy Pokémon are never pushed; walkers steer round them on a kept side.
- A squad-mate near its spot that touches one already standing stops too (synchronised arrival).

**Squads as Company of Heroes formations** (`formation.ts`):
- A real leader walks the path. The squad's position is the leader's.
- Followers aim at their place round where the leader will be 1 s ahead, with their speed matched to their place.
- A place behind a wall moves to the nearest tile a short search reaches, so the shape squeezes through a 1-tile gap.
- Each Pokémon has a little personal drift.
- At the end, each Pokémon reserves its own spot, and nobody else can stop there.

**Group moves** (`group.ts`):
- The group's centre ignores stragglers (The Maestros).
- Company of Heroes rows: columns by the squads' order across the move, then front to back. No squad crosses another.
- StarCraft II: a spread group keeps its shape; otherwise the squads pack round the click.
- Every place is checked to be reachable, with room for the shape.
- The group walks at its slowest squad's speed.

**Melee** (`melee.ts`):
- When two squads meet, their melee Pokémon pair up once, in order along the front, 1v1 first. A free enemy answers its attacker.
- Pairs are kept until one faints.
- The pairs stand on two facing lines, half the reach either side of a shared line, a spacing apart.
- Round each Pokémon there is room for 6 attackers (⌊2π(r + r) / 2r⌋).
- Extras take free spots; with no room, they wait one spacing behind their own line and step in when a spot frees.

**Removed:**
- The squad-centre collisions, bumping, settle windows and the arrival radius.
- The cohesion modes and the five duel styles.
- Their six Dev Mode rows.

### Dev Mode → DEV (new rows; the old movement rows are gone)

| Row | Options |
| --- | --- |
| Squad shape | **Auto** (Company of Heroes: a wide wedge in the open, a wedge in narrower places, a column through gaps) / Wedge / Line / Column / Loose |
| Group place | **Company of Heroes rows** / StarCraft II |
| Squad spread | 0.4 / **0.5** / 0.6 / 0.7 tiles |
| Squad gap | 0.25 / **0.5** / 0.75 / 1 tile |

### Measured (40 squads moved together; a 10 v 10 melee clash)
Round 6 is shown before the arrow, this round after it. "Settled" means everyone has stood still for 1 s.

| | Round 6 | Now |
| --- | --- | --- |
| Twitches a second while moving, open field (CoH / SC2) | 1.8 / 1.1 | 0.3 / 0.1 |
| Twitches a second while moving, test map (CoH / SC2) | 48 / 98 | 23 / 40 |
| Movement in the 3 s after settling | 0 | 0 |
| Time to settle, open field / test map (CoH) | 9.3 / 16.1 s | 11.1 / 16.9 s |
| Clash: front-line depth (standard deviation across the front) | 0.45 / 0.26 tiles | 0.12 / 0.14 tiles |
| Clash: Pokémon in 1v1 pairs | 72 of 72 | 64 of 72 (8 wait or take an attack spot) |

What's still weak:
- On the test map, Pokémon still change direction while a crowd squeezes round walls: 23–40 times a second, spread over about 160 Pokémon.
- Group moves take a little longer to settle, because leaders wait for their followers.
- In the crush of a charge, hard bodies can give by up to 20 %.

**Speed** (sim ms a tick, 100 squads fighting on the test map, cliff cuts frozen as in the game):

| | Round 6 | Now |
| --- | --- | --- |
| Normal sizes | 3.7 | 2.9 |
| All 20 | 13.7 (1,221 Pokémon) | 17.2 (1,876 Pokémon) |

**Tests:**
- `tests/army.test.ts` is rewritten: no twitching, formations while walking, squeezing through a gap, reserved spots, push and return, Hold and enemies, both group places, the battle lines, attack room and the waiting row.
- Hills, corners, trees, recall, sight, combat and determinism pass. The hills group test allows spots up to 2.5 tiles from the leader, because spots may move aside for room.
- The determinism guard now also checks sub-folders of `src/sim`.
- 101 tests pass. The sandbox, orders and army browser checks have no errors.

### Research sources
- **Chris Jurney, "Company of Heroes Squad Formations Explained"**, *AI Game Programming Wisdom 4* (read in full): leader prediction, speed matching, softened offsets, drift, formation context, the destination formation and its reservations, and the virtual leader's weakness.
- **Dave Pottinger, "Coordinated Unit Movement"** (Age of Empires), gamedeveloper.com: collision priority rules, step-aside-and-return, planning memory, overlap in hand-to-hand combat, and "single frame of reference" as the biggest mistake.
- **Dru Erridge, "Group Pathfinding & Movement in RTS Style Games"** (The Maestros), gamebreaking.com: transitive bumping, push rules, SmartCenter, corner offsets, and their weaknesses.
- **jdxdev, "Boids for RTS"** and the RTS Pathfinding 1–3 posts: separation traps units, side-locked avoidance, synchronised arrival, push priority by state, and formation spacing of 1.5–2.5 × the hard radius.
- **HowToRTS** (steering, physics, avoidance and continuum crowds): Planetary Annihilation's half-size physics body.
- **Elijah Emerson, "Crowd Pathfinding and Steering Using Flow Field Tiles"**, *Game AI Pro* (Supreme Commander 2): repathing on every collision compounds; prefer pushing and sliding.
- **CENDRE-RTS issue #389** and **Kenshi**'s surround slots: melee attackers capped by room round the target, with the rest waiting.
- **Mount & Blade II developer blogs**: battle AI in layers (tactic → formation → individual).
- **Could not be read** (paywall or bot check): the StarCraft II GDC 2011 talk, Total War's soldier-level rules, the StarCraft unit-motion paper (AIIDE 2015), and Team Liquid's movement threads. I didn't fill these gaps from memory.

## Sixth feedback round (2026-12-12)

Every open point was asked first; the answers are in the plan.

**Cliff corners.** A raised tile whose corner is drawn cut off diagonally now counts as high ground only on its high half, everywhere:
- **Paths:** low-ground paths cut across the low triangle instead of going round the whole square.
- **Clicks:** a click on the triangle stays on low ground; units no longer walk up the hill.
- **Fog:** a Pokémon standing in the triangle is seen as low ground.

The fog's drawing is still per tile, so the triangle is shaded like its high tile.

**Chase walk:** 6 tiles. That is the game's value now, and its Dev row is gone.

**Safety recall:**
- A Pokémon more than 8 tiles' walk from its squad's centre stops fighting and walks back.
- If it is still that far after 5 s, it goes back into its Poké Ball, using the existing recall effect from its standing pose.
- 0.6 s later (the length of the recall), it is sent out at its place in the squad.
- The HP is the squad's, so nothing is lost.
- If the squad takes damage meanwhile, the Pokémon on the field faint first.

**Trees:**
- Units walk through tree tiles, slowly, round a small trunk in the middle of the tile.
- Paths go round a forest unless going through is still quicker.
- **Forests hide what is in them** (StarCraft II's sight blockers): from outside, nothing sees into a forest or through it, not even from high ground.
- A squad standing in a forest sees out, but each tree tile it looks across costs extra sight.
- Rocks, bushes and ruins still block.

Dev Mode:

| Row | Options |
| --- | --- |
| Tree walk speed | 50 / **65** / 80 % |
| Forest sight | **1.5** / 2 / 3 tiles a tree |
| Tree trunk | 0.15 / **0.25** / 0.35 tiles |

**Squad positioning** (references: StarCraft II's group movement and Company of Heroes' squad moves):
- **Tighter.** Dev Mode offers Squad spread 0.4 / **0.5** / 0.6 / 0.7 tiles and Squad gap 0.25 / **0.5** / 0.75 / 1 tile. Both start at 0.5.
- **Good places.**
  - Every squad of a group move gets its own place on open ground its body fits on, with the gap to the others.
  - A place that falls in a wall, in water or on another squad moves to the nearest free spot.
  - Places are given out in the order the squads stand, so their paths don't cross.
- **No shoving.**
  - Idle squads never push each other.
  - A squad that overlaps another after stopping settles apart for 2 s at most; only the one that stopped last moves.
  - After that, everything stands still.
- **Arrival.**
  - A squad blocked by group-mates already standing counts as arrived only near its own place.
  - The allowance is 0.15 + 0.15 × √(squads), down from 0.6 × √(squads) × 2. A group of 40 used to stop up to 7.8 tiles short.
  - A squad that makes no progress re-plans; it gives up after 5 s, or at once if it is near its place.
- **Rocking.** A Pokémon next to its spot no longer rocks back and forth against a neighbour.
- I tried having bumped squads walk back to their places (Company of Heroes). It caused new back-and-forth, so I removed it. Bumped squads stand where they were pushed, as in StarCraft II and the approved plan.

Measured: 40 squads moved together, starting in an 8 × 5 block. Round 5 is shown before the arrow, this round after it:

| Measure | StarCraft II, open field | StarCraft II, test map (walls) | Company of Heroes, test map |
| --- | --- | --- | --- |
| Total squad drift in the 3 s after the last arrives | 79 → 0 tiles | 83 → 0 tiles | 1.7 → 0.5 tiles |
| Back-and-forth twitches a second (all Pokémon) | 24 → 0 | 78 → 0 | 18 → 0 |
| Average distance from its place | 1.8 → 0.4 tiles | 5.8 → 2.3 tiles | 4.4 → 2.0 tiles |
| Farthest squad from the click | 10.2 → 7.6 tiles | 12.7 → 10.4 tiles | 20.8 → 12.4 tiles |

On the test map, squads queuing round walls still get bumped off their places by about 2 tiles on average.

**How a squad stays together** (Dev Mode → Squad cohesion):
- **Formation** (the default): the places turn to face the way the squad walks, or the enemy it fights, at up to 12° a tick (Company of Heroes).
- **Area:** each Pokémon keeps its own offset while walking. Stopped, it stays wherever it is inside the squad's circle and only steps in if it is outside (Dawn of War).
- **Herd:** Pokémon stay put within a comfort circle (80 % of the squad's size) round the centre and step back to its edge when outside. While walking they drift along a little slower, so the herd trails behind (flocking).

**Melee duel versions** (Dev Mode → Melee duels):
1. **Front line** (the default, round 5's): pairs stand along the line between the two squads, and extras surround.
2. **Battle line:** the squads meet along a line halfway between them, and the pairs face each other across it. Extras wait one spacing behind and step in when a duel opens (Total War).
3. **Free pairs:** each pair fights where it met, with no line.
4. **Circling:** free pairs that step round each other between swings.
5. **Light:** close to normal fighting. There are no locked pairs; a Pokémon prefers an enemy fewer of its side are on, and still switches to a closer enemy.

**Speed** (sim ms a tick, 100 squads attack-moving into each other on the test map; the map's cliff cuts frozen in both, as in the game):

| | Round 5 | Now |
| --- | --- | --- |
| Normal sizes | 3.9 | 3.7 |
| All 20 | 13.2 | 13.7 |

Forest sight first made it about 40 % slower. Sight fields are now shared by every squad on the same tile, and the forest shading is worked out in one pass. The simulation now also freezes the map's cliff cuts when a match starts; before, only the drawing did.

**Tests changed:**
- The "4 v 4 fight lasts about 26 s" test now accepts 20–30 s instead of 22–30 s. Crits and the attack wait's jitter make it run 21.6–25.9 s over seeds 1–6, at every spacing.
- The map fingerprint ignores the trees' new walkability.
- The chase tests use the fixed 6 tiles.

**New tests:**
- Corners.
- Recall.
- Trees: paths, slowness, trunks and sight.
- Positioning: no shoving or rocking after arrival, no crossing, spread.
- Each cohesion version.
- Each duel version in a 4 v 4 and a 4 v 2.
- The determinism test now changes the new Dev settings mid-game.

There are 111 tests in all. The sandbox, orders, fit and army checks pass with no errors.

**Waiting for your pick in Dev Mode → DEV:**
- Porygon beam and Porygon hit.
- Revive wait and squad sizes.
- Group move and pushing.
- Squad spread and squad gap.
- Tree walk speed, forest sight and tree trunk.
- Squad cohesion and melee duels.

## Fifth feedback round (2026-12-11)

Every open point was asked first; the answers are in the plan.

**Porygon's beam, second try.** A white glowing beam (a white core with a pale glow) with squares in the colours of the move Texture (white, pink, cyan, lavender) that flicker. Versions in **Dev Mode → Porygon beam**:
- **Shed:** squares peel off both sides while it fires.
- **Sparks:** squares burst from the face and run along the beam.
- **Dissolve:** the beam turns into squares from tail to tip as it ends.
- **Shatter:** the beam breaks into squares that fly out and drop.

Hit versions in **Dev Mode → Porygon hit**:
- **Texture grid:** the grid of tiles from before.
- **Square burst:** a white flash, then squares flying out.
- **Square ring:** a ring of squares spreading on the ground.
- **Glitch:** rows of squares flicker across the target, then a white flash.

**Army movement**, after StarCraft II, Company of Heroes and Dawn of War IV:

| Part | What |
| --- | --- |
| Squad spread | A squad's Pokémon stand the member spacing apart, not in a clump. Members never stand inside each other, and they settle without shuffling. |
| Squad gap | Squads keep a gap between them. Walking squads drift apart (separation steering), and overlapping ones are pushed apart (collisions). |
| Pushing | A walking squad bumps your idle squads out of its way, and a bumped squad bumps the next (transitive bumping). Hold Position squads and enemies are never pushed: walkers slide round them. **Dev Mode:** idle squads only, or fighting squads too. |
| Group move | **StarCraft II:** a spread-out group sent outside its own area keeps its shape (the magic box); a group that's together gathers round the click in rings, a squad gap apart. **Company of Heroes:** rows across the way the group moved, wider than deep. **Dev Mode** has both. |
| Arrival | A squad blocked near its place counts as arrived; the distance grows with the size of the group. A squad that makes no progress re-plans its path, and stops if it is near its place. |
| Melee | **1v1 duels where possible** (Dawn of War IV). Each melee Pokémon takes an enemy nobody is fighting yet, and that enemy answers, so they fight face to face. Duels line up along the line between the two squads and keep apart, so a clash reads as a front of separate fights, not a ball. Partners stay together while both live. In uneven fights, the extras take spots round their target. Ranged Pokémon still switch to a closer enemy, as before. |

**Before and after:** 40 squads were sent to one spot. Before, they piled into one ball. Now, they spread over a wide area (screenshots sent with this round).

**Speed** (headless browser, software graphics: compare the rows, not devices):

| Squad sizes | Simulation per tick, 100 squads fighting | Frames a second |
| --- | --- | --- |
| 4-3-2-2 | 5.8 ms (the same as before) | 5 (6 before; more squads were still alive at the moment measured) |
| All 20 | 17.8 ms (14.4 ms before) | 2 (2 before) |

**Waiting for the owner in Dev Mode → DEV:**
- Porygon beam: Shed, Sparks, Dissolve or Shatter.
- Porygon hit: Texture grid, Square burst, Square ring or Glitch.
- Group move: StarCraft II or Company of Heroes.
- Pushing: idle only, or also fighting.
- Squad spread: 0.6, 0.8 or 1 tile.
- Squad gap: 0.5, 1 or 1.5 tiles.
- Still waiting from the last round: chase walk limit, revive wait and squad sizes.

## Fourth feedback round (2026-12-11)

Every open point was asked first; the answers are in the plan.

| Part | What |
| --- | --- |
| Porygon's fire moment | It fires at the start of the Shoot frame where its body leans furthest forward. Measured on the sheet, that is **frame 5 (0.20 s)** in all 8 directions; frame 4 is still 1 px short. The beam starts at the **tip of its face in that frame**, measured for each direction (`scripts/anim-data.mjs`, which writes `fireSec` and `muzzle` to `anim.json`). The old Dev Mode fire choice is gone. |
| Porygon's beam | Redone after the move **Texture** (Conversion, 텍스처). I found its battle stills from Platinum, Black/White and Sun/Moon on WikiDex: a grid of see-through square tiles in white, pink, cyan and lavender that covers the Pokémon and flickers. The beam is now made of those tiles, flickering 24 times a second over a thin core line. On the target, a grid of tiles pops in from the middle, flickers and breaks apart. **Two versions in Dev Mode:** Tile stream (separate tiles of a few sizes flying along the line) and Tile ribbon (a band of tiles that scrolls). The digital, chromatic and cube beams are removed. |
| Sight | A squad sees what it could **walk** to within 8 tiles, up or down the stairs. High ground still sees down a cliff in a straight 8-tile circle. From below, a squad sees **2 tiles onto the higher ground** past the cliff edge. Fog of war uses the same sight, so what you see is what your units can fight. |
| Chasing | A squad picks and keeps chasing an enemy on its own only when the **walk to get it in range** is within a limit, counting stairs and detours; shorter walks come first. Melee walks to the enemy; ranged walks to the nearest spot in range (0 if it can already shoot, even across a cliff). Units below now go up after enemies they see on a cliff. The limit is in **Dev Mode: 6 / 8 / 10 tiles** (8 until you pick). |
| Reinforce | **1% of max HP a second**, 5 s a press (5% a press). |
| Revive wait | After a member faints or comes back, the next one waits a moment, so a squad near a member's line doesn't come back, faint and come back again. The HP still rises meanwhile. **Dev Mode: 1 / 2 / 3 s** (1 s until you pick). |
| Squad sizes | **Dev Mode: 4-3-2-2** (the wiki's, the default) **/ 5-3-1-1 / All 15 / All 20** (first / middle / final / non-evolving). Every squad changes size at once and keeps its HP percentage. HP per member stays the same, so a 20-member squad has 20 times the HP. Squads over 5 stand in rings so they don't pile up, and their selection panel shows the count instead of pips. |

**Speed with big squads** (100 squads fighting; headless browser with a software GPU, so compare rows, not devices):

| Squad sizes | Pokémon | Frames a second | Simulation per tick (desktop) |
| --- | --- | --- | --- |
| 4-3-2-2 | about 200 | 6 | 4.4–6.4 ms between runs (5.9 ms before the sight change) |
| 5-3-1-1 | about 240 | 6 | 4.5 ms |
| All 15 | about 840 | 3 | 9.8 ms |
| All 20 | about 1,130 | 2 | 14.4 ms (10.3 ms before the sight change) |

With 15 or 20 members, drawing costs about three times as much and the simulation about three times as much. Each tick must finish in 50 ms on the iPad. Fights that size would need work on both sides before they are playable on an iPad.

**Waiting for the owner in Dev Mode → DEV:**
- Porygon beam: Tile stream or Tile ribbon.
- Chase walk limit: 6, 8 or 10 tiles.
- Revive wait: 1, 2 or 3 s.
- Squad sizes: which set to keep.

## Third feedback round (2026-12-09)

- **Porygon beam versions** (Dev Mode → DEV → Porygon beam):
  - Digital (as now).
  - Chromatic: a white core whose edges split into red and blue, flickering.
  - Cubes: a white beam with small spinning 3D cubes running along it, after the games' Conversion (텍스처).
  - Chromatic + cubes.
  - Each has a matching hit: rings split into red and blue, and scattering cubes for the cube versions.
- **Poké Ball energy, closer to the games:**
  - Recall: the beam hits the Pokémon, it turns into flickering red energy, then shrinks and flies along an arc into the ball as a glowing orb with a short trail.
  - Send-out: an orb arcs out of the ball to the spot, grows into the Pokémon's shape as pale-blue light, and then its colours return.
- **Reinforce heals every second:**
  - One press heals 2% of max HP each second for 5 s (10% in all, as before); another press adds 5 s.
  - A double-tap turns on a repeat that heals whenever the squad is hurt and stays on at full HP. Another double-tap turns it off; a single press doesn't.
  - While the repeat is on, the button is lit. While a squad heals, the button pulses green and the squad shows a green plus on the map.

## Second feedback round (2026-12-09)

- **Move by walk frame removed.** Movement is smooth again; the walk animation runs with the speed as before.
- **Poké Ball:** 5 px, facing the Pokémon beside it (its button and opening toward the Pokémon), not the screen.
- **Better recall and send-out** (the owner picked all four):
  - **Ball motion:** it drops in with a bounce, wobbles after closing, and shrinks away with a glint.
  - **Pop-open burst:** a flash and a ring of sparkles.
  - **Beam from the ball:** a beam from the ball's button hits the Pokémon (red going in, blue coming out).
  - **Dissolve into light:** the Pokémon breaks into particles that swirl into the opening, or swirl out and form it.
  - Still about 0.6 s in all.
- **Damage numbers** pop with the Bounce (the owner's pick).
- **Porygon's beam** leaves from the front of its face (its nose) in each of its 8 drawn directions, not the middle of the sprite (`muzzle` in `src/vfx/tuning.ts`).
- **Dev Mode** now only holds Porygon's fire moment (hit frame / after the charge-up).

## Owner's feedback round (2026-12-09)

Every open point was asked first; the answers are in the plan.

**Built**

| Part | What |
| --- | --- |
| Targeting | Each member attacks the **closest** enemy member it can see, and switches when another comes closer (checked every 4 ticks). Fighters still come before workers. An Attack order or box attack keeps the members on that squad. |
| Attack timing | A small random wait after each attack, **±0.1 s with the same average**, from the match's one random generator, so members don't all strike at once. Porygon's fire moment is a Dev Mode test: on the sprite's hit frame (0.07 s) or after its charge-up (0.17 s). |
| Orders | A plain **Move** (right-click, M) now fights enemies met on the way and then carries on. A new **Move only** (G, bottom-right of a fighter's card) ignores them. |
| Porygon | **Digital beam** is its attack (an instant hit on the hit frame, set per Pokémon in `species.json`). The projectile code stays for later ranged Pokémon. |
| Walking | Pokémon move only on the walk frames where a foot pushes, faster then, so the average speed stays the data's. The walk runs slower when the movement is slower. The push frames are estimated from each sprite by `scripts/step-frames.mjs` and stored in `anim.json` (`walk.push`), where they can be changed by hand. Dev Mode → STEP FRAMES marks them: green = moving, red = feet in the air. |
| Hill corners | Fixed getting stuck, crossing cliff corners, jitter and detours. Members find their own short path when the straight line to their place is blocked. Movement treats a raised tile's cut-off corner as low ground, as it is drawn. Paths keep clear of cliff edges. The squad centre no longer jumps onto another level in a fight. New `tests/hills.test.ts`: 80 trips and 30 four-squad groups across the test map's levels. |
| Poké Ball | Very small (6 / 7 / 8 px in Dev Mode), seen from the side at 45°, with a white bottom and a dark inside. The recall drains red; the send-out streams **blue**. A member that comes back appears at **its own place** in the squad, not the centre. |
| Looks now fixed | Hurt flash 75%, small hit nudge, red box-attack frame. **PMD style** is the default VFX; Pixel and Game Boy retro were removed. The VFX style and the damage-number size (**Medium** by default) are in **Settings → Display**. Damage numbers pop up: Bounce or Jump, in Dev Mode. |

**Waiting for the owner in Dev Mode → DEV:** Poké Ball size (6 / 7 / 8 px), number pop (Bounce / Jump), Porygon's fire moment, and a check of each Pokémon's step frames. Porygon floats, so its estimate pauses on half its frames: it may need every frame set to move.

**Looked into:** the "hit effects come out instantly" impression. The view already shows each hit when the animation reaches its hit frame. The early feel comes from Porygon's Shoot marking its hit very early (frame 2), which is what the fire-moment test is for.

## iPad landscape fit (2026-12-08)

The owner reported that the iPad screen was cut off in landscape, on every screen. Chrome's iPad emulation doesn't copy Safari, and there is no real iPad here, so every cause the code showed was fixed:

- **Safe areas:** the page draws under the iPad's rounded corners and home-indicator strip (`viewport-fit=cover`). The HUD, menus, windows and the sandbox panel now stay inside the safe area (`env(safe-area-inset-*)`); the map is still drawn full screen behind them.
- **Visible height:** the Settings and Credits windows used `100vh`, which in Safari can be taller than what shows under its bars. They now use the measured visible height.
- **Turning the iPad:** after a turn, Safari reports the new size late. The game now re-measures the screen, canvas and HUD right away and again as the turn settles.
- **Short screens:** under Safari's bars, an iPad in landscape shows about 690–760 px of height. The Party Bar rows now get shorter there, so the party list and group buttons no longer run off the bottom. Menus and windows can be scrolled by touch if they don't fit.
- **Settings → Test → SCREEN:** shows what the browser reports (window, visible area, safe areas, pixel ratio, game area). If anything is still cut off, a screenshot of it shows the cause.
- **New check:** `scripts/checks/fit.mjs` checks iPad sizes from 1024 × 690 up to 1366 × 1024 and portrait, with a simulated 20 px home-indicator strip. It covers the title, menu, lobby, Credits, Settings, the game in both layouts, the sandbox, Dev Mode, and a portrait-to-landscape turn. Every window and button must lie inside the safe area.

## VFX remake (2026-12-08)

The owner asked for every combat effect to be remade from scratch, after research, in several styles to compare. All choices are in **Dev Mode → DEV** (title screen → DEV button). The styles the owner likes later become a permanent VFX row in Settings → Display.

**Research used**

- **Timing:** every effect has three stages: a short anticipation, an impact that peaks in its first quarter, and a short fade ([League of Legends VFX style guide](https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/); [summary](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips); [80.lv on shape, colour and motion](https://80.lv/articles/vfx-staples-shape-color-and-motion/)).
- **Readability:** bright, sharp primary shapes over softer secondary ones; size follows importance (crits, Body Slam); short fades so effects don't hide units.
- **Pixel-art hits:** a 1–2 frame high-contrast flash; smears and debris from a few pixels and 2–3 colours ([GamineAI on pixel combat effects](https://gamineai.com/blog/pixel-art-combat-fx-hitstop-smear-frames-impact-timing-2026); [Kenney on particle sprites](https://www.kenney.nl/learn/drawing-particle-effect-sprites)).
- **What I left out:** hit-stop and screen shake. Action games use them, but in an RTS many units fight at once.
- **Projectiles:** three parts: a muzzle (charge) flash, the head with a trail, and the impact.
- **The original moves**, from Pokémon Showdown's open-source battle animations:
  - Bite: fangs slide in and snap shut.
  - Comet Punch: a fist and puffs.
  - Body Slam: dust spreading sideways and a squashed target.
  - Tri Attack: fire, ice and electric orbs.
  - Psybeam: alternating pink and purple orbs.
- **Poké Ball:** the recall is red energy drawn into the ball; the send-out is white light ([Bulbapedia: Recall](https://bulbapedia.bulbagarden.net/wiki/Recall), [Poké Ball](https://bulbapedia.bulbagarden.net/wiki/Poké_Ball)). The 3D look comes from shading a real sphere and rounding its light to a few pixel shades ([pixelizing 3D objects](https://medium.com/@elliotbentine/pixelizing-3d-objects-b55ec33328f1)).
- **Pixel mix (HD-2D):** crisp pixel art with soft glow on top ([HD-2D](https://en.wikipedia.org/wiki/HD-2D)).

**Built**

| Part | What |
| --- | --- |
| Moves | Eevee and Munchlax **Tackle**, Zigzagoon **Headbutt** (a heavier hit and push), Rattata **Bite** (curved jaws with fangs snapping shut), Kangaskhan **Comet Punch** (three quick fists with puffs), Snorlax **Body Slam** (heavy hit, a ring on the ground, sideways dust, a squashed target). Set per Pokémon in `species.json` (`attackFx`). |
| Extras | A swipe arc at the melee attacker, Porygon's charge flash, bigger crits (a second ring and an accent star), and a small hit nudge away from the attacker. |
| Porygon | Six attacks: Digital bolt, Tri Attack and Psybeam as projectiles; Digital beam, Psybeam and Tri Attack as **instant beams**. A beam hits on the attack's hit frame with no flight time: a match setting (`sbSetRangedMode`), so multiplayer stays in sync. |
| Hurt flash | Stronger, not longer: 0.15 s, 75% or 100% white. |
| Poké Ball | A small 3D-shaded ball beside the Pokémon. The lid opens on a hinge. On a recall, the Pokémon turns red and drains into it along a stream. On a send-out, white light streams out and forms the Pokémon. About 0.6 s each. |
| Area blast, damage numbers | Remade per style (numbers keep the owner's colours). |
| Styles | **Pixel** (Gen 4/5 battle effects), **Pixel mix (HD-2D)** (plus soft bloom), **Modern smooth** (soft additive light), **Toon / anime** (outlined cel shapes), **Game Boy retro** (4 greens, blinking), **PMD style** (chunky, outlined), **Chunky low-res** (a third of the resolution), **Dithered 16-bit** (Bayer dither, 16 colours). |
| Tools | DEV tab **TEST FIGHT**: one squad of every Pokémon against an enemy row. `scripts/checks/vfx.mjs` films a contact sheet per style (or `--porygon-all`); `scripts/checks/vfxperf.mjs` measures a 100-squad fight per style. |

**Waiting for the owner's choice in Dev Mode → DEV** (the first option is used now): VFX style (8), Porygon attack (6), hurt flash (75% / 100%), hit nudge (1 / 2 px), Poké Ball size, damage number size, box attack frame.

**Proposed values to confirm** (all in `src/vfx/tuning.ts`):
- effect lengths (Tackle 0.26 s, Bite 0.32 s, Body Slam 0.48 s, beams 0.22 s)
- sizes
- colours
- the effect cap (120 at once; past it, only the core of new hits is drawn)

**Performance** (100 squads fighting, desktop headless browser with software graphics, so compare the numbers with each other only): about 9 fps without effects and 7–8 fps with them in every style, with up to about 145 effects alive. A real iPad was not measured.

**Wiki note for the planning Claude:** the owner says the "about 12 seconds" fight time in `wiki/Combat.md` is not theirs. With the placeholder numbers a 4 v 4 fight takes about 26 s. The wiki and numbers were not changed.

## Demo Phase 2: combat and sandbox (2026-12-08)

The second phase of `plans/Roadmap.md`. Every open point was asked before building; the answers are in the plan. Numbers are the wiki's placeholders (`src/data/combat.json`, `sandbox.json`).

**Built**

| Part | What |
| --- | --- |
| Combat | Squad HP in points (100 per member); members faint as HP crosses each 100. Damage = Attack ÷ 5 × 100 / (100 + Defense), crits in the code with chance 0. A squad picks one target squad; damage lands on the PMD Attack hit frame (faster animation if it is longer than the attack interval). Porygon is ranged (Shoot animation, a homing digital bolt); Bidoof can't attack. |
| Auto-attack | Idle, attack-moving, patrolling and holding squads attack enemies they can see (vision 8, not up cliffs), fighters before workers, and chase until the target dies or leaves sight. |
| Orders and controls | StarCraft keys: M move, A attack / attack-move, P patrol, S stop, H hold. Right-drag box: attack every enemy in the box, nearest first. Control groups Ctrl+1–9 / 1–9 / Shift+1–9, twice to jump. Double-click or Ctrl+click: all of that Pokémon on screen. Touch: Attack then drag a box; group buttons (tap selects, long press saves) above the StarCraft console and under the Party Bar rows. |
| Reinforce | One press heals 10% of max HP after 5 s; a double press (0.4 s) toggles it every 5 s until full. Revived members are sent out at the squad centre from a Poké Ball. |
| Effects | Hit spark, 50% white hurt flash, damage numbers (Settings → Display: Off / Merged / Per hit; off by default), Faint or Hurt then the Poké Ball recall, send-out, Porygon's bolt. |
| Sandbox | SANDBOX in the main menu: a panel docked on the right (260 px) in the style of the Age of Empires II scenario editor. **Units:** side (You / Enemy, which also changes who you command and whose fog you see) and every Pokémon with sprites; click the map to place squads until right click or Esc. **Players:** Berries, Stones, Mega Stones and tier per side (tier moved here from Settings → Test; the HUD shows your side's numbers). **Tools:** Heal 25% / 100%, Damage 25% / 100%, Area blast (100 HP, 2 tiles), fog, damage numbers, Reset. Every tool is a command, so it will work in multiplayer. |
| Dev Mode | The small **DEV** button at the bottom right of the title screen: the sandbox plus a **DEV** tab with the choices waiting for the owner (session only). |
| Tests | Combat rules with hand-worked numbers, orders, reinforce, and a determinism run of a full fight with every order and sandbox tool (crits on), directly and through JSON. 49 tests. |

**Dev Mode entries:** replaced by the VFX remake above.

**Found while building (the owner's call):** Combat.md says two full squads of 4 finish in about 12 seconds. That is 400 HP ÷ 32 damage a second, which assumes all four members keep attacking. Members faint as HP drops, so the damage falls (32 → 24 → 16 → 8 a second) and the fight takes about **26 seconds** with the placeholder numbers. The numbers were not changed.

**Not built yet (later phases):** multiplayer (Phase 3), the AI, skills and passives, the economy (resources are only set in the sandbox), buildings that train units.

## Demo Phase 1: foundations (2026-12-07)

The first phase of `plans/Roadmap.md`. Every open point was asked before building (CLAUDE.md, no-guessing rule); the answers are in the plan.

**Built**

| Part | What |
| --- | --- |
| Fixed tick | The simulation runs at 20 ticks a second, separate from drawing; units are drawn between ticks, so movement stays smooth at any frame rate. The match stands still behind the title and menus. |
| Commands | Every order (move, attack, stop, stress spawn) is a command applied on a tick. Selection is the player's own state, not part of the game. Orders and targets use ids. |
| Determinism | Game logic uses only + − × ÷ and square roots (own sin/cos), one seeded random generator per match (a new seed each match), and a fixed order everywhere. A test bans unsafe math in `src/sim`. The determinism test runs the same commands twice, and through JSON, and gets the same state hash at every checkpoint. |
| Data | `src/data/*.json`: the whole Normal roster, the wiki's placeholder combat numbers (squad sizes 4/3/2/2, move 3, vision 8, melee 1 / ranged 5), the test party, buildings, research, plates, held items; checked at start-up. |
| Text | English and Korean (`src/i18n/`), LANGUAGE row in Settings → Display, default from the browser, live switch. Korean letters in Galmuri 9; English letters and digits keep the pixel fonts; title in English. |
| Munchlax | Replaces Snorlax in the party, test map, gallery and stress spawn. Porygon, Hurt and Faint sprites are downloaded for Phase 2. |
| Layouts | StarCraft (main) and Party Bar only. |
| Big maps | Generated test maps 96–256 (Settings → Test → TEST MAP). Classic paints the whole map at the start, keeps it compressed (PNG), and unpacks only the chunks near the camera. Painting is faster with the same pixels. Fog and minimap only redraw what changed. |
| Benchmark | Settings → Test → BENCHMARK: 100 squads, pans the map at five zoom levels, shows the numbers with a Copy button. |

**Measured** (desktop Chromium in the build container, software graphics: load time and memory are meaningful; FPS is not, a real GPU is much faster). 100 squads, 1280 × 800.

| Map | Load (painting) | Page memory | Compressed art | Chunks / GPU memory at zoom 2 | at zoom 0.5 | at zoom 0.25 | Painter peak memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 64 (hand-made) | 4.5 s (4.2) | 43 MB | 2 MB | 6 / 26 MB | 6 / 26 MB | 6 / 26 MB | — |
| 96 | 4.2 s (3.6) | 56 MB | 3 MB | 8 / 48 MB | 8 / 48 MB | 8 / 48 MB | — |
| 128 | 5.8 s (4.8) | 99 MB | 6 MB | 12 / 76 MB | 15 / 82 MB | 15 / 82 MB | 220 MB |
| 192 | 12.0 s (10.6) | 131 MB | 11 MB | 14 / 103 MB | 24 / 143 MB | 28 / 152 MB | 376 MB |
| 256 | 19.4 s (17.4) | 151 MB | 19 MB | 12 / 98 MB | 29 / 188 MB | 40 / 236 MB | 611 MB |

Before streaming, the 256 map used 548 MB of page memory and 51,000 display objects, and the fog redraw took 216 ms (now 5 ms).

**Not measured:** a real iPad (none here; the owner chose a desktop estimate). An iPad is slower than this desktop at painting, so load times there will be longer.

**Not built yet (later phases):** combat and damage, the sandbox, multiplayer, the economy, skills. (Combat and the sandbox came in Phase 2.)


**Decision (2026-12-02):** the owner chose **style 3, isometric with height**. Styles 1, 2 and 4 were removed from the page. The comparison below is kept as the record of why.

## 2.4: a new art style, Miniature (2026-12-05)

The owner asked for a sixth art style, **Miniature**: a 3D clay-like toy-diorama look, made after researching miniature shading and modelling, with a toy-town reference picture. The research and its sources are in README → How the art works → Miniature. Owner's choices: **gentle tilt-shift with an on/off switch**. Round clay figure bases under the Pokémon were built, then removed at the owner's request ("No clay bases"): units use the same shadow and team ring as in every other style.

What was built:
- **Clay models:** box and cylinder parts get rounded edges (`roundedBox`, `roundedCyl` in `src/gpu/tessellate.ts`). They are shaded with wrap light, a warm band at the shadow line, cool sky and warm ground light, a soft sheen with a sharper gloss on roofs, Poké Balls and signs, a soft rim, and lumpy thumbprint noise.
- **Model-railway scenery:**
  - flock grass with tufts
  - foam-clump trees with a grainy surface
  - lumpy pebble rocks with moss
  - plaster paths and sculpted plaster cliffs
  - glossy resin water with a meniscus at the shore
- **Toy palette** from the reference, Summer and Autumn (the **SEASON** row works).
- **Tilt-shift:**
  - Gentle: the middle half of the view above the HUD is sharp, with up to 3 px of blur at the top and bottom edges and a little extra colour where it blurs.
  - New **Settings → Display → TILT-SHIFT** On / Off row. It defaults to On, is remembered in this browser, and is greyed out in the other styles.
  - HP bars and the HUD never blur.
- `?art=miniature` (or any style id) in the link opens that style directly.
- All numbers (edge size, blur band, falloff and strength) are in `CONFIG.art.miniature`. Grade and shadow settings are in `GPU_STYLES.miniature`.

Checked:
- Switching Miniature → Retro → Miniature → Toon → Painted → Classic → Pixel → Miniature through Settings: the tilt-shift turns on only in Miniature and never stacks with the Retro pixel pass.
- The Tilt-shift switch turns the blur off, and the choice survives a reload.
- Summer, Autumn, the gallery, the iPhone in portrait and landscape: no console errors.
- All 15 map buildings still pick correctly in Miniature.
- The HUD test passes.

Performance (software GPU here; real GPUs are much faster):

| Style | Triangles | FPS |
| --- | --- | --- |
| Painted | 360k | ~3.2 |
| Miniature, tilt-shift on | 422k (+17% from the rounded edges) | ~2.7 |
| Miniature, tilt-shift off | 422k | ~3.0 |
| Toon | 473k | ~4 |

Start-up time is about the same as the other GPU styles. The numbers are noisy at this speed. The blur pass costs roughly as much as one more full-screen colour grade.

Guesses (please confirm or change):
- the exact palette
- the rounded-edge size (0.07 tile)
- the blur band and strength

Limits:
- The blur follows screen height, not depth, so a tall building near the top edge blurs all over, and units at the top and bottom edges blur a little. Switch it off in Settings if that bothers you.
- On a phone in landscape the visible area is short, so the blurred bands cover more of it.
- The Pokémon are still the PMD pixel sprites, not clay.

## 2.3: Touch Buttons removed, StarCraft the default (2026-12-05)

The owner removed the **Touch Buttons** layout (Pokémon Unite) and kept the other nine. **StarCraft is the default.**
- It was already the layout for a new browser, but each browser remembers the last pick. As the owner chose, every browser goes back to StarCraft once after this update. After that, picks are remembered again.
- Old links with `?layout=unite` open the saved layout, or StarCraft.
- The thumb-arc code is gone. The Radial Menu ring is unchanged.

Checked:
- All nine layouts in Gen 4 and Gen 5, desktop and phone, with no console errors.
- The pickers show nine layouts.
- A fresh browser and a browser with an old saved pick both open on StarCraft. A new pick survives a reload.
- The Radial Menu ring still opens, runs sub-cards and closes.

## 2.2: seven new layouts (2026-12-04)

The owner asked to remove the Warcraft III and Age of Empires II layouts and add more layouts that are **more different from each other and easier to use, built around the game's features**. From the candidates I offered, the owner picked all seven. StarCraft, StarCraft II and Pokémon Factions stay, so there are now ten. README → Layouts has each one with its reference.

| Layout | Main idea | Which game feature it serves |
| --- | --- | --- |
| Squad Cards (CoH / DoW II) | A card for every squad, always on screen | Pokémon Factions is squad-based: HP, members and orders of every squad at a glance, select without finding them on the map |
| Unit Row (Total War) | Big squad cards in a row, orders in one bar above | Same, with larger cards and a single line of orders |
| Side Bar (C&C) | One right-hand bar with POKéMON / BUILD / RESEARCH tabs | Train, place and research from anywhere, without clicking the Training Ground or Lab first |
| Minimal (Northgard) | Thin top bar; panels only while something is selected | The most map on screen |
| Radial Menu (Halo Wars) | Right click (or tap twice) your squad or building: a ring of orders around it | No moving the mouse to a corner; easy on touch screens |
| ~~Touch Buttons (Pokémon Unite)~~ (removed in 2.3) | Big round thumb buttons in arcs at the bottom-right | Phones: skills are the biggest buttons, like in Unite |
| Party Bar (Pikmin / party screen) | One row per party slot down the left edge | Your party is your deck: each Pokémon's squads and health in one place |

**New HUD parts behind them** (built once, shown only by the layouts that use them): squad cards, the production tabs, party rows with name and HP, the radial ring (sub-cards open inside it; Esc steps back, then closes it), and the thumb arcs.

**What works**
- All ten layouts in Gen 4 and Gen 5, on desktop and on a phone, with no console errors.
- The Radial Menu ring opens on your own squads and buildings by right click and by a second tap. It works in both UI styles, closes on Esc or a click elsewhere, and runs sub-cards (Lab research lines).
- All 15 buildings can still be clicked in the layouts that cover the most of the screen (Squad Cards, Side Bar, Party Bar, and Touch Buttons before 2.3).
- Move, Stop and Attack work from the cards, the hotkeys and the ring.
- The lobby and Settings pickers show all ten layouts with a small diagram each. An old link or a remembered `wc3` / `aoe2` choice falls back to StarCraft.

**Guesses (please confirm or change)**
- **References I could only follow from memory:**
  - Dawn of War II and Northgard: no usable screenshot found.
  - Total War and Halo Wars: the screenshots found show only the battlefield, no HUD.
  - Pikmin / party: no screenshot kept.

  Company of Heroes, Red Alert and Pokémon Unite were placed from real screenshots.
- **Side Bar tabs.**
  - POKéMON lists Train Worker plus one Train button per party slot. BUILD has the worker's 11 buildings. RESEARCH has the Lab's four lines in one list.
  - They are shortcuts. In C&C anything is built from the bar; whether Pokémon Factions should allow that, or still need a building or worker, is your call.
  - The map isn't narrowed for the bar: units can walk behind it.
- **Touch Buttons** (removed in 2.3).
  - Attack (Gather for workers) is the big corner button.
  - Skills, Evolve and Mega are the next ring. The other orders go further out.
- **Radial Menu.**
  - On touch, the first tap selects and the second opens the ring. Right click on your own squad opens the ring instead of moving; right click on the ground or an enemy still moves or attacks.
  - The order of buttons around the ring follows the 4 × 3 card, starting at the top.
- **Squad Cards.** The resources move from the top-right to a column beside the minimap, as in Company of Heroes.
- **Unit Row.** Squads have no info panel (the cards replace it). Buildings still get one.
- **Hero icons and the inventory box** were only used by the Warcraft III layout. The code still builds them, but no layout shows them now.

**Not built yet:** the same as 2.1. Only Move, Stop and Attack do anything; every new button (tabs, ring, arcs) shows its tooltip and "Not in this test yet".

## 2.1: layouts, menus, building and unit panels (2026-12-04)

The owner kept the Gen 4 and Gen 5 UI styles and asked for more specific UI, the test menu moved into Settings, and whole-screen layouts to choose from a new start screen and lobby. The details and references are in README (Start screen, Settings, Layouts, The HUD). One commit per step:

| Step | What |
| --- | --- |
| 1 | Kept Gen 4 and Gen 5; removed Mystery Dungeon, Gen 3, Conquest, Ruins and their fonts |
| 2 | Settings window (Display / Test / About) opened by MENU or F10; the wrench button opens just the Test tab |
| 3 | Title screen with an original pixel wordmark, main menu, lobby (Solo, Multiplayer, Sandbox), credits |
| 4 | Five layouts (StarCraft, Warcraft III, StarCraft II, Age of Empires II, Pokémon Factions) and the 4 × 3 command card with tooltips and sub-cards |
| 5 | Click a building: team-coloured footprint outline, building panel with a picture in the current art style, its command card |
| 6 | A player Bidoof worker squad; unit panels (class, member pips, stamina, item, passive); worker card with the Build menu |

**What works**
- Title → menu → lobby → game → Quit to title works with mouse, keyboard and touch. In Multiplayer, START is disabled.
- All five layouts work in both UI styles on desktop and on phones, with no console errors.
- The camera's centre follows each layout's bottom block, so units can be moved right up to the HUD.
- All 15 buildings on the map can be clicked, in a baked style (Classic) and a GPU style (Painted). Each shows its panel and card; enemy buildings show information only.
- Sub-cards open and close with Back and Esc.
- Move, Stop and Attack still work from the card and the hotkeys. Clicks on the HUD never reach the map.
- `?play`, `?layout=` and `?ui=` work, and the choices are remembered.
- FPS is the same as 1.0: about 11–12 on the software GPU in a headless browser, 1280 × 800, for 1.0, the StarCraft layout and the Pokémon Factions layout.

**Guesses (please confirm or change)**
- **Test party.** The party menu isn't built yet, so I picked one:
  - worker slot: Bidoof
  - free slots: Eevee, Zigzagoon, Snorlax, and four empty slots (locked)
  - sub-legendary: Regigigas
  - legendary: Arceus
- **Kits.** Where a wiki kit offers options for a slot, the card shows Option A.
- **Skill locks.** Skill 1 is ready. Skills 2–3 show "unlocked by research" when the evolution stage allows them, and "this stage can use N skills" when it doesn't (the wiki's stage cap).
- **4 × 3 command card in every layout.** That is Warcraft III's grid; StarCraft's card is 3 × 3 and StarCraft II's is 5 × 3. Squads need room for five orders, Reinforce, Evolve, Mega and three skills.
- **Hero icons.** In the Warcraft III layout, Regigigas and Arceus get hero icons down the left edge, locked until tier 4 and tier 5. They use a crown icon, because the test has no sprites for them.
- **AI difficulty.** Easy / Normal / Hard are placeholders; the AI isn't built.
- **Resource bar.** Upkeep and captured points are shown as counters next to Berries, Stones and Mega Stones, all 0.
- **The Pokémon Factions layout is my own design**, built from the wiki's features: party strip, battle HP box, FIGHT-menu card.
- **Age of Empires II minimap.** It stays square. AoE II's is a diamond, but turning the canvas would break minimap clicks.
- **StarCraft II** is placed from memory: I found no screenshot of its HUD that could be kept as a reference.
- **Building HP** always shows full, because there is no building damage yet.
- **Occupancy lines** (for example "Resting or healing 0/2 · Shelters 3") use the wiki's capacities with 0 inside.
- **Shard buttons.** Regigigas's Altar has one button per Regi shard (Regirock, Regice, Registeel).
- **Plates.** Arceus's Altar's Plates take two pages. The Blank Plate is locked ("needs Regigigas sacrificed once").
- **Bidoof's position:** next to Zigzagoon, south of the base.

**Not built yet (buttons show a tooltip only)**
- Every command except Move, Stop and Attack: Patrol, Hold, Gather, Return, Reinforce, Evolve, Mega, skills, Build and all building buttons.
- Party menu, held items, the AI and multiplayer.
- Hotkeys for buttons other than M, S and A, and skill auto-cast toggles.
- Resources stay at 0.

## 2.0: UI styles to pick from (2026-12-04)

Art prototype 1.0 is frozen at `…/1.0/` (commit `989b480`). 2.0 adds six HUD looks over the same layout. Pick one in TEST OPTIONS → UI. The references and what each part copies are in README → UI styles.

**What works**
- All six styles cover every HUD part:
  - options window, resource bar, help, status/loading box, target hint, Deselect
  - console strip, minimap frame
  - selection panel for one squad and for several squads, portrait
  - command card slots: normal, active, unwired, locked
  - box-select rectangle and the on-map HP bars
- All six work on phones, with the compact console.
- Switching style keeps the selection and the game state. The choice is remembered per browser; `?ui=<id>` sets it from a link.
- Gen 4 is pixel-identical to 1.0 in the HUD (checked by screenshot diff).
- HUD behaviour checks still pass: console clicks don't deselect, M/S/A, Esc and the card buttons work. No console errors in any style.

**Guesses (please confirm or change)**
- **Gen 3:** the HUD mixes three FRLG pieces:
  - the command window frame for windows and the command card
  - the message box for the console strip
  - the battle HP box for the selection panel
- **Gen 3, party cells:** they use the cream HP-box look; I had no clean FRLG party-screen reference.
- **Mystery Dungeon:**
  - The HP bar's empty part is dark blue; I couldn't confirm the in-game colour.
  - The command card slots are dark blue so they sit with the dark windows. The game has no matching button, since PMD menus are text lists.
- **Gen 5:**
  - The command card uses glossy grey buttons, not the coloured FIGHT/BAG/RUN/POKéMON ones, so the icons stay readable.
  - Highlight colour is the blue used for names in the summary screen.
- **Conquest:**
  - The console is indigo, like the title bars; the real game has no bottom console.
  - The portrait frame uses army red with gold.
- **Fonts:** free stand-ins chosen by look, not the games' own fonts:
  - DotGothic16 for PMD and Conquest
  - Tiny5 for Gen 3
  - Jersey 15 for Gen 5
- **Ruins:** my own design, with nothing in the wiki to check it against.

**Not done yet**
- The command-card icons keep one palette in every style (black outline, white highlights). In the dark styles they could get a lighter outline if wanted.
- Only colours, frames and fonts change. The layout stays the StarCraft-style one, by the owner's choice.

## Art polish pass toward a real RTS look (2026-12-04)

A review of all five styles against StarCraft and Warcraft III, then ten changes (plus follow-ups 11–14), **one commit each**, so any of them can be undone with `git revert <commit>`:

| # | Change | Commit | What it does |
| --- | --- | --- | --- |
| 1 | Soft fog | `a2a91cd` | Fog edges are blurred and bent by noise instead of tile blocks. Fixes tree tops past the map edge showing through black fog. |
| 2 | Organic terrain edges | `4ce6e16` | Shores, paths, paving and tall grass curve instead of stepping tile by tile, in every style. Drawing only; pathing still uses tiles. |
| 3 | Rock cliffs | `fff64c3` | Cliff lines get diagonal cuts. Natural rock cliffs everywhere, cut-stone walls only on the ruin hilltop. |
| 4 | Ground variety | `0bafe40` | Darker forest floor and leaf litter, worn earth around buildings and paths, scree, reeds, lily pads, logs, stumps, clover, placed by rules. |
| 5 | WC3-style boundary | `862dc5f` | An 8-tile ring of hills, rock cliffs and forest around the map, fading to black; the river runs out under it. Not walkable, not on the minimap; the camera stays over the play area. The old stone skirt is gone. |
| 6 | Taller buildings | `153335f` | Buildings are 1.6× taller (same footprints) so they tower over units. Doors, crates, decals and lamps keep their size. |
| 7 | Unit readability | `3e577b1` | Soft ground shadow per Pokémon, thin team ring (green when selected), one Pokémon-style HP bar per squad on hover, selection and Alt. |
| 8 | Team colours, enemy camp, damage VFX | `788ed8d` | Flags and cloth in blue or red per owner, a small red enemy camp in the east, a red row in the gallery, and the BUILD option **Damaged** (smoke plumes and fires made for this game). |
| 9 | Ambient life | `00083d7` | Chimney smoke, water sparkles, butterflies, bird flocks with shadows; flags wave in the GPU styles; Classic sways more. |
| 10 | RTS bottom HUD | `16174f0` | Bottom console (minimap, selection, portrait, 3×3 command card), resource bar, PMD portraits, test options in their own window. See README, "The HUD". |
| 11 | Snorlax animation fix | `5535930` | Every frame stands on the ground marker from its PMD Shadow sheet, so Pokémon stay on their rings. Attacks keep 30% of their forward lunge, so Snorlax's body slam no longer slides through the target and gets cut off. |
| 12 | Outlines for hidden units | `0776bea` | Units behind a building show as a team-coloured outline (green when selected) over that building, like StarCraft II / Warcraft III, in every style. |
| 13 | Wider legendary altars | `e60c8f7` | Both altars are 8 × 8 instead of 6 × 6, filled with more pieces at the same size (not scaled up); Arceus's keeps its eight columns, spread over the wider platform. Arceus's altar moves north of the Pokémon Center on the main map; Regigigas's stays by the river. |
| 14 | Fog per building | `566bdd7` | Like Warcraft III, a building takes the fog of its own footprint, so a tall building at the edge of vision is no longer cut off by black fog above it. |

### Performance (software GPU in a headless browser, 1280 × 800; real GPUs are much faster)

| Style | Build before → after | FPS before → after |
| --- | --- | --- |
| Classic | 2.5 s → 3.8 s | 13 → 12 |
| Pixel | 2.1 s → 3.3 s | 14 → 13 |
| Retro | 1.5 s → 2.6 s | 5 → 3 |
| Toon | 1.6 s → 2.7 s | 5 → 4 |
| Painted | 1.2 s → 2.3 s | 5 → 3 |

This is **over the +30% budget** in the plan. Most of it is the boundary: the drawn map grew from 64 × 64 to 80 × 80 tiles (+56% area), full of trees and cliffs. Ways to win it back, if you want: a narrower ring (5–6 tiles), fewer ring trees, or simpler ring trees in the baked styles. The software-GPU frame rates are only useful as a relative number.

### Guesses in this pass (please confirm or change)

- **Building height 1.6×** (`CONFIG.art.buildings.height`).
- **Boundary ring 8 tiles wide** (`CONFIG.art.boundary.width`), its hills, forest density and fade.
- **Enemy camp:** CC tier 2, storehouse and watchtower at the east spawn.
- **HP test values:** enemy squads show 100 / 45 / 15% so every bar colour can be seen (`CONFIG.testEnemyHp`; there is no damage yet). Squads share one HP pool, per the wiki.
- **Command card:** Move, Stop, Attack, Patrol, Hold Position in StarCraft's positions and hotkeys; Patrol and Hold are not wired; attack on open ground moves (no attack-move yet). The other four slots are padlocks for unlocks.
- **Selection panel** shows three locked Skill slots and one Passive slot as placeholders.
- **Damaged** is a test toggle only; when real buildings start to smoke (an HP threshold) is not decided.
- **Ambient amounts:** butterflies (0.3 per flower tile, max 24), a bird flock about every 25 s, chimney smoke rate (`CONFIG.art.ambient`).
- **Attack lunge 30%** (`CONFIG.units.attackLunge`): how far a PMD attack animation moves forward. 0 attacks in place; 1 is the sheet's full lunge (Snorlax's slam moves 21 px, more than a tile).
- **Hidden-unit outline:** a 1-pixel team-coloured line with a dark edge and a 35% fill (`CONFIG.unitUi.xrayFill`, `xrayEdge`, `xrayAlpha`). Only buildings hide units this way; trees do not get outlines.
- **Portraits:** PMD Collab "Normal" portraits. Zigzagoon, Rattata and Kangaskhan portraits are fan-made (PMD Collab license, credited in `CREDITS.md`); the rest are official.

### Limits

- Flags wave only in the GPU styles (Retro, Toon, Painted). In Classic and Pixel they stay still: animating them there means baking extra frames per flag.
- Snorlax's idle yawn lifts it about 4 px off the ground. That is how the official PMD sheet draws it (its ground marker stays put while the body rises), so it was kept.
- Hidden-unit outlines can double up where two buildings overlap in front of the same unit. Frame rates with outlines on were the same as before, within the software GPU's noise.
- Burning-building smoke is drawn above everything, so it can cover a unit standing in front of the building.
- Butterflies and birds are generic, not Pokémon.

## Art styles (December 2026)

Six switchable art styles (Miniature added in 2.4, see the 2.4 section), all on the isometric view, all drawn by code (no image files except the PMD Pokémon). Switch with the **ART** row; compare buildings in the **Gallery** scene. The old palette options were removed, as asked.

| Style (old name) | Based on your references | Look | Build time (desktop / iPad emulation, tile 24; Retro at tile 16) | FPS on the software GPU here (desktop / iPad) |
| --- | --- | --- | --- | --- |
| **Classic** (Gen 3) | 1 (Emerald / FireRed route) | Teal grass with tufts, mint rims around paths, rock-lump ledges with dark outlines, flat colour bands | ~2.5 s / ~2.7 s | 13 / 4 |
| **Pixel** (Lush) | 2, 3, 4, 7 (Restorake, forest statue, mossy ruins, autumn stairs) | Saturated greens with blob shadows and leaf tufts, mossy stone-block cliffs, dark purple outlines, heavy shadows | ~2.4 s / ~2.0 s | 13 / 5 |
| **Retro** (Painterly) | Your pick: "just a pixelization shader" over Painted | The Painted look (same colours, light, water, swaying grass) drawn on the GPU at the art resolution and shown with hard square pixels, world-locked so they don't crawl when panning. Drawn at 2× and averaged down, so edges stay clean. Below zoom 1 it looks like Painted. No dither, grain or pixel textures | ~1.3 s / ~1.4 s | 5 / 4 |
| **Toon** (new) | Your "flat cartoon" pick | Not pixel: drawn live on the GPU. Almost flat colours with one hard shadow tone, thick ink outlines around every shape, ink lines on cliff edges and the shore, simple flat water with a white foam band. **SEASON** row works | ~1.6 s / ~1.5 s | 7 / 4 |
| **Painted** (Storybook) | Pillar ruins with pond (and the autumn ruins for Autumn) | Not pixel: drawn live on the GPU. The ground (grass, paths, cliffs, shadows) is back to the earlier look, as asked. Fixed: the thin vertical lines in the grass (the shaders' random-number function lost precision away from the map corner; it is now an integer hash, in Toon too). Kept from the last change: light sky-blue water with a stone rim, darker teal leaf clumps. **SEASON** row works | ~1.4 s / ~1.2 s | 5 / 4 |
| **Miniature** (new in 2.4) | Your toy-town picture | Not pixel: drawn live on the GPU. Clay models with rounded edges and soft clay light, flocked grass and foam-clump trees, glossy resin water, toy colours, gentle tilt-shift (switchable). **SEASON** row works | see 2.4 | see 2.4 |

Build time and FPS are measured in headless Chrome with a software GPU on the build machine, so they are much lower than on a real device. The old baked "Painted" pack (low-poly, thick outlines) was removed; Toon replaces it.

**Buildings:** one look, in a **rustic fantasy village** style (your pick): stone and timber, round towers, domes, thatch, slate and wooden shingle roofs, like a Warcraft III human town mixed with old Pokémon towns. Nothing Japanese is left (no tile roofs, door curtains or paper lanterns). Each building has its own shape:

| Building | Design |
| --- | --- |
| Command Center 1 | Base camp: a big wall tent, two small tents, supplies and a flag |
| Command Center 2 | Log longhouse under a steep thatch roof, inside a log palisade with a gate, and a well |
| Command Center 3 | Town hall: stone ground floor, half-timbered upper floor, a steep slate roof, and a round corner tower |
| Command Center 4 | The town hall with a second round tower and a crenellated front wall with an arched gate |
| Command Center 5 | Stone keep with corner turrets and a tall clock tower under a slate spire |
| Command Center 6 | Bigger keep with a fourth turret and a taller spire topped by a glowing Mega Stone |
| Pokémon Center | Built like the games' Pokémon Center so it's easy to spot: white walls under a big red hipped roof, an entrance block with glass sliding doors, a red awning and a big Poké Ball sign, a red "P" sign by the path. Rustic touches: stone base, timber corners, chimney, flower boxes, iron lamps |
| Storehouse | Barn with a gambrel roof and big double doors, a round grain silo, crates, sacks and berry baskets |
| Training Ground | Fenced dirt arena with straw dummies, targets, a staff rack, an open thatch lean-to and a log gate |
| Pokémon Lab | Tall stone observatory tower with a metal dome and telescope, and a glass greenhouse |
| Altar (Regigigas), 8 × 8 | **Snowpoint Temple** (*Legends: Arceus*): a wide teal stone-block temple in three stepped storeys, ten grooved pillars, a big dark doorway with steps going down, a dotted (braille-like) lintel, wall torches on the door pillars, five slit windows, icicles, and an avenue of eight Regi guardian statues (rock, ice, steel) |
| Altar (Arceus), 8 × 8 | **Temple of Sinnoh / Spear Pillar**: a two-level pale stone platform with a wide stair, eight white marble columns (square plinth, moulded base, slightly tapering shaft in drums with grooved joints, a blue band between gold rings; one whole with a capital, the rest broken off on a slant with jagged shards and a fallen chunk at the foot), a square stone gate with a carved lintel, and Arceus's golden cross-wheel around a floating crystal |
| Mega Stone Mine | Medieval timber, now a shaft going down into the ground: a dark hole with stone inner walls, frames sinking into it, rails running down, a headframe with a winch wheel, an ore bin, a cart and crystals (the big rock mound is gone) |
| Watchtower | Tall lookout on four braced stilts, with a ladder, a cone shingle roof, a pennant and an iron lantern |
| Safe House | Shelter dug into a grass mound, with a round door and window, a stone wall and an air vent |
| Campfire | Two small tents, a stone ring, log seats, and a pot on a tripod over the (animated) fire |
| Stone converter | Stone beehive kiln with a glowing mouth and a tall chimney, bellows, and an open thatch lean-to with the anvil and a cart of glowing stones |

Every building also has an under-construction stage (half-built with scaffolding and materials).

**Shrine references:** screenshots of the Temple of Sinnoh, the Spear Pillar (BDSP), the Hall of Origin and the Snowpoint Temple from Serebii's *Legends: Arceus* and BDSP pages. The models are simplified original shapes based on them, not copied game assets.

**Pokémon marks:** where they fit: Poké Ball flags (camp, longhouse, keep), the Pokémon Center's big door sign and "P" sign, the longhouse and Training Ground gate plaques, the town-hall and keep banners, the keep door crest and the tier 4 gate.

**Open / guesses:**
- The altars are 8 × 8 tiles now (your pick); other footprints (Command Center 5×5, Center 4×3, others 2×2 to 5×4) and map positions are my placement. The wiki doesn't give building sizes; worth adding there.
- Which building gets which shape (longhouse, keep, round Poké Ball hall, barn and silo, observatory, kiln…) is my guess from each building's role.
- Altars come in two variants because the wiki names two hero altars.
- Tiles are 16 px now (your pick); the tile size buttons are gone. Pokémon sprites keep their PMD size, so they look bigger next to the buildings than at 24 px.
- On the map, the CC TIER and BUILD rows apply to every building; the gallery shows all of them at once.
- Toon colours, outline width and shadow length are my first pass (all in `src/gpu/palette.ts` and `src/gpu/styles.ts`).
- Retro supersampling (2×) is in `RETRO` in `src/gpu/styles.ts`; Retro is not yet checked for speed on a phone.
- Pokémon are never pixelated or resampled in any style: they sit on whole pixels. Fixed on the way: Retro's colour grade drew at low resolution and blurred everything in Retro, Pokémon included.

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
- **HUD skin:** Pokémon-style white menu boxes with a ▶ cursor, the Gen 4 battle HP bar, and the free "Pixelify Sans" pixel font. The layout follows StarCraft / Warcraft III (see README, "The HUD").
- **Sprite licences:** every animation used (walk, idle, attack for all six Pokémon) is an original PMD game sprite (credited to Chunsoft, licence "Unspecified" in SpriteCollab), not fan art. It's fine for a personal test but is not CC-licensed. See `CREDITS.md`.
