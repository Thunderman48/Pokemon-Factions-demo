# Pathfinding and crowd movement: research notes

> **A save of the research (2026-12-22), so it isn't forgotten.** These are notes, not a design: don't depend on
> them too much. The wiki and the owner decide how the game works. The sources describe other games and other
> engines. Read them as ideas to try and measure, not rules to copy. Numbers here are the sources' numbers, not
> ours.

Written for Pokémon Factions' movement work (Dev Mode → PATHFINDING). Our setup, for context:
- deterministic lockstep at 20 ticks a second;
- a tile map with a half-tile flow-field grid;
- Pokémon in squads;
- hard cores plus soft spacing.

## 1. The big picture

**Pathfinding v crowd simulation** (ZeroSpace video, Neon Marble devlog, SC2 talk notes).
- *Pathfinding* finds a way from A to B round static things: terrain, cliffs and buildings. It uses a navmesh or a
  grid, with A*, Dijkstra or flow fields.
- RTS units don't pathfind round *each other*. The map can't be rebuilt every tick for moving units, and the
  faster units move, the less sense it makes.
- *Crowd simulation* is how units deal with each other using only what is near them: separation, avoidance,
  pushing, flocking, RVO, local flow. The ZeroSpace developer says crowd simulation shapes "the feel" more than
  pathfinding does.
- Crowd simulation only sees a little ("3 feet in front of you", in the video's words), because looking further
  costs too much. So walls of allies can trap units that could get round if they could see past them.
- Most problems players blame on "bad pathfinding" are crowd-simulation problems:
  - jams;
  - units giving up;
  - units pushing each other the wrong way;
  - a crowd squeezing into one line.

**What "units interrupting each other" means across the sources.**
1. **Fighting over the same place.** Many units sent to one point compete for it forever (StackExchange 176853).
   The fix everyone gives: never send two units to the same point. Give each its own destination (offsets, slots).
2. **Crossing paths inside a group.** If unit i always gets slot i, units cross each other's paths on turns, and
   when the group moves backwards or sideways (Kinetik 2026). Fix: assign slots so paths don't cross.
3. **Squads bumping into other squads.** Head-on or crossing groups shove, stall or deadlock (Silver 2005, Biased
   Cost 2006, howtorts avoidance). Fixes:
   - plan with each other's intentions (reservations);
   - add cost where others will be;
   - turn to the same side;
   - form lanes (Continuum Crowds).
4. **Small units shoving big ones out of place** (ZeroSpace collision tiers).
5. **Units giving up or being left behind.**
   - SC2 marines stop trying when blocked. At a choke with five routes, a third gave up and the rest crowded into
     the middle lane (ZeroSpace video).
   - With RVO in big masses, zerglings were left behind and never moved again (ZeroSpace video).
6. **Pushing the wrong ally the wrong way.** In AoE4, archers coming into range push the front archer forward,
   into the enemy. SC2's shorter-range units walk *around* longer-range ones instead (ZeroSpace video).
7. **A crowd collapsing into a single file at a corner**: "a line of ants" (jdxdev 2020; the Maestros' "8 lanes of
   the freeway collapsing into one").

## 2. Sources

### 2.1 Kinetik 2026: "Scalable multi-agent formation control in RTS games: a virtual anchor and fluid-based allocation"

Athaillah & Kholil, *Kinetik* vol. 11 no. 3 (Aug 2026), pp. 513–526, doi:10.22219/kinetik.v11i3.2643.
Unity, Job System and Burst.

- **Virtual anchor.** An invisible point plans one NavMesh A* path for the whole group, instead of one path per
  agent or a real leader unit, so a "dead leader" can't break the group.
  - The anchor starts at the group's front, projected from the group's average position toward the outermost
    agent along the move direction.
  - It sets the path, the speed profile and the orientation for everyone.
- **Slots.** Agent i's place is `P_i = R(θ) · G_i + C_anchor + O`:
  - G_i is a local grid coordinate (row 0 = front, column 0 = left flank);
  - R(θ) is the anchor's rotation (current, or the target rotation);
  - O is an optional pivot offset (default 0,0).
- **Fluid-based allocation ("Fluid Move"), the key idea for not interrupting:**
  1. D = normalize(target − start). Rotate both the agents' positions A and the target slots B by the inverse
     rotation Q⁻¹, so the move runs along −z.
  2. Sort agents and slots by z (front to back), using insertion sort, which is stable.
  3. Cut the sorted lists into rows of width P_col (the formation's column count). Sort each row by x.
  4. Agent n gets slot n.

  This works like streamlines in a laminar flow. Front agents take front slots and left agents take left slots,
  so paths don't cross.
  - It is deterministic, which suits lockstep.
  - It is O(n²) worst case, but cheaper than the Hungarian algorithm (O(n³)) and "good enough" rather than
    optimal.
  - Static i→i mapping causes crossings when the group moves backwards or sideways. Rotating the whole formation
    first was rejected as too slow to start.
- **Seven-state flow:**

  | State | What happens |
  | --- | --- |
  | 0 Idle | Waits for an order. |
  | 1 Init | Plans the path and starts Fluid Move. |
  | 2 Sync | Assigns slots; agents start moving. |
  | 3 Navigate | Agents follow anchor + slot; updates are interval-scheduled. |
  | 4 Steer | Slows down and turns gradually when the heading changes. |
  | 5 Finalize | Near the goal, Fluid Move runs again for the final slots. |
  | 6 Complete | Agents settle on their final slots. |

- **Dynamic speed.** Each agent's speed depends on its distance to its slot: laggers speed up and catch up. The
  anchor slows on sharp turns.
- **Results (256 and 1,024 agents):**
  - 0 overlaps;
  - 93.8–98.4 % of agents in their slot within 0.5 units when the anchor arrives;
  - formation back together 1.8–4.2 s after an obstacle;
  - Crowd (walking through another group) is the worst case.
  - Logic for 4,096 agents took 8.4 ms (rendering is the real limit). Unity NavMeshAgent struggles past about 500
    independent agents.
- **Limits.**
  - One path for the group: it can't split round both sides of an obstacle (the Split test kept the group whole on
    one side).
  - Rigid by design.
  - No standard benchmark.
- **For us:**
  - The sort is cheap and deterministic, and fits our `packGoals` (own goal per Pokémon).
  - Re-sorting near the goal fixes order mixed up in a choke.
  - The anchor and slot idea is one way to "keep shape" while walking.

### 2.2 Silver 2005: "Cooperative Pathfinding" (AIIDE 2005, pp. 117–122)

- **Problem.** Agents need non-colliding routes, knowing each other's planned routes.
  - Centralised planning is PSPACE-hard.
  - Decoupled planning (one agent at a time) is practical.
- **Local Repair A\*** (the industry standard then): plan alone and replan when blocked.
  - It causes bottlenecks, deadlocks and cycles. Units "mill around aimlessly".
  - An "agitation" level adds noise to escape loops.
- **Cooperative A\* (CA\*).** Search in space-time (x, y, t), with a *wait* move.
  - Each planned route is written into a **reservation table**: a sparse 3D grid, which can be a hash of
    (x, y, t).
  - Later agents treat reserved cells as blocked.
  - It is sensitive to agent order, and some problems are unsolvable with a fixed order.
- **Hierarchical CA\* (HCA\*).** The heuristic is the true distance on the map without agents, computed on demand
  by a Reverse Resumable A* from the goal.
- **Windowed HCA\* (WHCA\*).**
  - Cooperate only for the next w steps. After w steps a "terminal edge" jumps to the goal with the abstract
    distance as its cost.
  - Replan when half the window is used.
  - Windows are staggered across agents, so only 2n/w searches happen per turn.
  - The cooperative search continues after an agent arrives, so agents can **step off their goal to let others
    pass**.
  - Priority order changes over time, so every agent gets top priority for a while.
- **Results** (32×32 mazes, 20 % walls, up to 100 agents):
  - LRA* had about 20 % failures; WHCA*(16) under 2 %.
  - LRA* paths were more than twice optimal; CA*/HCA* about 20 % over.
  - LRA* had more than 10× the cycles.
  - WHCA*(16): 100 agents set up in under 100 ms, then about 50 ms a turn at most (1.2 GHz P4, 2005). Under
    0.6 ms per agent ongoing.
- **Window size.** It is a dial between Local Repair (small) and HCA* (large). "The window should be the length of
  the longest bottleneck": for a group moving together, about **the number of units in the group**.
- **For us:**
  - Full space-time A* per Pokémon is too heavy for 1,600 Pokémon on an iPad.
  - The ideas carry over: share *intentions* a short time ahead; let the one with priority go and the other
    yield or wait; rotate priority; let arrived units step aside.

### 2.3 Geramifard, Chubak & Bulitko 2006: "Biased Cost Pathfinding" (AIIDE 2006)

- **Method.**
  1. Plan every unit alone (A*), with a length limit k.
  2. Put every planned (position, time) into a hash table (CollisionDetector) and find the collisions.
  3. At each collision, every colliding unit *except the highest-priority one* gets a **virtual cost**: a
     Gaussian centred on the collision point, with spread σ = the number of colliding units. It is added to that
     unit's heuristic (h″ = h + h′).
  4. Replan everyone; repeat while time allows. Return the set with the fewest collisions.
- **Enhancements.**
  - Trim each Gaussian at 2σ.
  - Only the first collision per unit counts.
- **Results.**
  - "Rescue the hero" (a high-priority hero retreats through nine allies coming the other way): the hero passes
    straight through as the allies drift aside. The hero's death rate falls from about 90 % to about 0 % after
    5 iterations.
  - Two groups passing through each other take up to about 15 % fewer total steps than A*.
  - First-move delay was 236–543 ms (2006).
- **For us.** "Priority units go straight, others plan round the point where they'd meet" is the same idea as
  Silver's priority, done with costs instead of a blocked table. It is cheap as a soft cost on a field.

### 2.4 Hagelbäck 2016: "Hybrid Pathfinding in StarCraft"

IEEE T-CIAIG 8(4), pp. 319–324, doi:10.1109/TCIAIG.2015.2414447.

- **Hybrid.** Use A* when no enemy unit or building is in sight range. Switch to local rules when one is: either
  potential fields or boids.
- **Boids rules, own squad only** (other squads are ignored). Weights were set by trial and error:
  - cohesion: toward the average position, ÷100;
  - alignment: toward the average heading, ÷5;
  - goal: ÷100, weak, since A* does the real navigation;
  - separation from own agents within rA + rB + 2, ÷5;
  - **separation from enemies** (the most important rule), keeping each unit at about its own max shooting range:
    - if it can attack: its weapon range;
    - if only the enemy can attack it: the enemy's range plus its own radius;
    - otherwise: its radius + 10;
  - separation from terrain, ÷10.
- Shooting comes before moving: a unit too close only backs off while its weapon is cooling down.
- **Results.**
  - Win rate against the built-in AI: A* only 79 %, potential fields 88 %, boids 89 %.
  - Potential fields beat boids 55 % to 45 % head to head.
  - **Cost:** boids 0.063 ms on average, potential fields 7.7 ms (peak 20.3 ms), so boids are about 100× cheaper.
- **For us.**
  - Separate "travel" (field/A*) from "fight" (local positioning).
  - Keep ranged Pokémon at their range.
  - Local rules can be very cheap.

### 2.5 Erridge 2018: "Group Pathfinding & Movement in RTS Style Games" (The Maestros, Game Developer)

- **Stopping.** "Transitive bumping": the first unit to arrive marks itself arrived. A unit with the same
  destination that touches an arrived unit is arrived too, and it spreads. It fails for units in a line.
- **Blocking.** Units push each other with forces. The rules ended up as "about 10 unique clauses with various
  levels of nesting" (push allies not enemies, idle units not attacking ones…). SC2's "step aside and come back"
  was the other option.
- **Lanes.** Everyone taking the same shortest route is "8 freeway lanes collapsing into one". Fix: offsets from
  the group centre.
- **SmartCenter.**
  1. Take the average position.
  2. Drop units more than 1 standard deviation away, then average again.
  3. If the click is within 1 standard deviation of that centre, units move independently and collapse onto it.
  4. If the spread is bigger than the sum of the units' radii, there is no real cluster, so units go
     independently.
  5. Outliers get a destination 1 standard deviation from the centre, on their side, so they collapse in.
- **Corners.** Push each path corner away from its obstacle by a bit more than 1 standard deviation: the axis is
  cross(A + B, up), using the segment vectors either side of the corner. Then apply the offsets. About 90 % of
  traffic jams were gone.
- **Lesson.** A* is "easily less than a hundred lines"; the hard part is the number of multi-unit situations
  players have expectations about.

### 2.6 jdxdev 2020: "RTS Pathfinding 1 – Flowfields"

- **Why flow fields.** They scale to hundreds or thousands of agents, and the grid also stores costs, heights and
  island ids. A NavMesh was fast to query but slow to update for dynamic obstacles.
- **A full RTS flow field needs more than the basics:**
  - field tiles;
  - hierarchical A* between tile portals;
  - caching;
  - an **Eikonal solver** (smoother, round cost spread instead of Dijkstra's diamond patterns);
  - **more than 8 directions** (up to 16);
  - line-of-sight flags;
  - parallel generation.
- **Numbers.** A 500×500 map in 50×50 tiles; a 50×50 field takes about 0.3 ms. Branchless neighbour code gave
  about 10× speed-up; walk arrays in memory order.
- **Main lesson.** About 100 units moving round a corner to one destination "cluster quickly and end up forming a
  single/double file line, like a line of ants", not SC2's group turning round a centre as one. Boids forces
  helped but didn't fix it.
  - The author went back to grid A* with **path corners (waypoints) and per-unit offsets sized by the group**, to
    keep relative places.
  - Flow fields were kept for swarms and many-goal fights.

### 2.7 howtorts (Dave Leaver, 2014)

**Basic flow fields.**
- Dijkstra from the goal, then each cell points at its lowest neighbour (8 directions).
- Units read the **bilinear blend** of the four cells round them; desired velocity = direction × max speed;
  steering force = (desired − velocity) × maxForce / maxSpeed.

**Improvements.**
- **Corners:** allow a diagonal only if both straight cells beside it are free.
- **Ties:** grid resolution at least 2× the smallest obstacle and no coarser than the smallest unit.
- A "lowestCost" steer toward the lowest of the 4 nearby cells, breaking ties toward the current heading.

**Line of sight.**
- Mark cells that can see the goal during the same flood. Use a dominant-axis rule: a cell has LOS if its
  neighbour toward the goal and the diagonal toward it do.
- Units with LOS walk straight.

**Avoidance.**
- Ray ahead, with length set by speed.
- **If the other unit is already turning, turn the same way**; otherwise pick a side. Steer harder the nearer
  the collision.
- Ignore units going the same way that aren't avoiding.
- Works for one-on-one and small groups, worse at big angles or with big groups.
- Head-on bumps should push **sideways**, not backwards.

**Continuum Crowds** (Treuille et al. 2006).
- Per tick, splat units into a density grid and a velocity grid.
- The cost of moving into a cell grows when its flow goes **against** you.
- An Eikonal solve per goal group gives a flow field. Opposite groups form lanes in tunnels.
- It is expensive (rebuilt every tick); commercial games likely use cheaper bits:
  - collision prediction;
  - discomfort fields;
  - binning.

**Literature review: SC2 talk notes.**
- Navmesh plus A*; steering and collision handle unit contact; no dynamic memory.
- Behaviours: following, flocking, grouping, separation, avoidance, arrival.
- **Ignore units walking your way and idle ones (they get pushed).**
- **Look ahead and aim for the gap nearest the centre.**
- **Read oncoming units' intent and turn the same way.**
- Walk round static groups; many rules about who pushes whom.

**Planetary Annihilation (from the review).**
- Tiled, cached flow fields.
- Soft separation: units squeeze into gaps narrower than they are.
- Units walk straight first, then switch to the field.

### 2.8 ZeroSpace video: "RTS Pathfinding Explained (and Why It Feels So Good When It Works)" (Marv, PlayZeroSpace)

**Pathfinding v crowd simulation.** As in section 1. Forms of crowd simulation named: RVO, flocking, flow fields.

**StarCraft II's good parts.**
- Shorter-range units go **around** longer-range ones (marines round siege tanks) instead of pushing them.

**StarCraft II's edge cases.**
- Marines blocked by allies **give up attacking**, even when moving a little higher would get them round.
- Forming a wall of marines takes a long time.
- At a choke made of pylons with five routes, units mostly use the middle routes, then only the middle lane. They
  "second-guess" and **give up**: a third never got through.
- **A big unit gets pushed out of its place by small ones** walking round it (hydras or marines round an
  ultralisk), and it doesn't go back.

**AoE4.**
- Units coming into range **push the unit in front forward**, so the front archer can be pushed into catapult
  fire or a melee line.
- AoE4 relies on formations that pre-sort units (knights in front, archers behind) so this doesn't happen.
- AoE4 turns units only about every half second; each turn itself is smooth.

**RVO.** Works for a few units passing each other. In masses it breaks down: units are left behind and never
reach their destination, for example two armies ordered opposite ways.

**ZeroSpace's own answers.**
- **Collision tiers:** bigger units can't be moved by smaller ones. This needs good avoidance so small ones get
  round, or they snag on the big ones.
- **Line drag:** right-drag sets a line formation, for attacks too.
- Traffic jams are handled.
- Body blocking feels like Warcraft III.
- Vehicles accelerate.
- Units go to the **exact middle of the click**.
- A **magic box** keeps formation when the clump is small enough.
- One-pixel moves work.

**Performance.**
- SC2 at about 23 ticks/s drops under 30 fps at about 1,000 marines attacking (2.4 GHz).
- ZeroSpace handles about 1,500 units at 80 ticks/s on one core.

**Later plans.** Formations ("a Roman legion look"), and network prediction (rollback).

### 2.9 StackExchange gamedev 176853: "RTS Pathfinding without collision between units – options" (2019)

- The question: units sent to the same location "fight for the same spot". Unity; the asker looked at flow fields.
- The answers are comments only:
  - "Don't make them go to the same spot… use offsets and put each unit to the goal location with its offset."
  - "Search for boids, swarm pathfinding."

### 2.10 Forums and devlogs

**gamedev.net: "what's StarCraft 2's pathfinding tech?"** (2010).
- Guesses: one A* path for the group plus attraction to the path and separation.
- Units push through their own allies rather than repath; incoming units push aside those in their "bounding
  sphere"; the crowd "compresses toward a stream".
- The first units to arrive get pushed outward by later ones.

**gamedev.net: "does SC2 use navmesh or grid A\*?"** (2012).
- A navmesh plus a lot of steering; the grid is for building placement.
- The navmesh regenerates when buildings change (editor Ctrl+Alt+H).

**gamedev.net: "moving units out of the way"** (2010).
- Don't stop on contact. Push both along the overlap vector C:
  - V1 + C·W2 and V2 − C·W1;
  - weights 1/0 mean one shoves through;
  - 0.5/0.5 means they slide past each other.
- Or send the blocker to an "out of the way" spot.

**Neon Marble Rust devlog.**
- Units take up space by design. Optimal multi-agent pathfinding is NP-hard, and "players want predictable
  agents, they don't need optimal agents".
- Method:
  1. Follow precomputed per-node flow fields.
  2. On collision, look for open space nearby.
  3. If that fails, **impatience** builds; past a limit, do a real pathfind.
  4. Don't re-optimise once rerouted (stops exploits and flip-flopping).

### 2.11 Sources that could not be opened

- **Xu & Zou 2011, "An Improved Pathfinding Algorithm in RTS Games"** (Springer CCIS, pp. 1–7): paywalled for
  both of us. Its references are on A* optimality, Bourg & Seemann *AI for Game Developers*, generic pathfinding,
  spiking neural networks and D* (Stentz 1994), so it is probably an A* or D*-style improvement.
- **GDC 2011 AI Summit, "AI Navigation: It's Not a Solved Problem – Yet"** (James Anhalt, Blizzard, on SC2; with
  Kring and Sturtevant): the GDC Vault is members-only, so only second-hand notes are available (2.7, 2.10).

### 2.12 From earlier rounds (already used in Pathfinding v1 and v2)

Short reminders; see `REPORT.md` for how each was used.
- **SC2:**
  - editor data and community measurements: the magic box, each unit's own destination, push priority;
  - units walking your way and idle units are pushable.
- **0 A.D. pushing code:**
  - pressure that slows pushed units;
  - the average position of the two units over the turn, for the push direction.
- **Detour dtCrowd:**
  - collision resolved at 0.7 per pass over several passes, averaged.
- **SupCom2 and Planetary Annihilation:** flow fields (Emerson, Game AI Pro ch. 23).
- **Game AI Pro:**
  - Pentheny: congestion maps, adding cost where units are stuck;
  - Guy: anticipatory avoidance.
- **Reynolds:** steering behaviours.
- **Picarter:** a flow field write-up.

## 3. Push rules seen across the sources

| Rule | Where |
| --- | --- |
| Push allies, not enemies | Maestros, SC2 notes |
| Push idle units, not attacking or holding ones | Maestros, SC2 notes, our v1/v2 |
| Ignore allies walking your way (no avoidance needed) | SC2 notes, howtorts |
| Bigger units aren't moved by smaller ones | ZeroSpace tiers |
| A short-range unit walks round a long-range one instead of pushing it into range | SC2 (ZeroSpace video) |
| Push sideways, not backwards, in a head-on bump | howtorts |
| Turn the same side as the other unit | howtorts, SC2 notes |
| Priority unit goes straight, others yield | Biased Cost, Silver |
| Arrived units step aside for others, then come back | Silver (WHCA*), SC2 |
| Pushed units slow down (pressure) | 0 A.D. |

## 4. Performance numbers quoted

| What | Number | Source |
| --- | --- | --- |
| SC2 tick rate | about 23 a second (22.4 in "faster") | ZeroSpace video |
| SC2 with about 1,000 marines attacking | under 30 fps (2.4 GHz) | ZeroSpace video |
| ZeroSpace | about 1,500 units at 80 ticks a second, one core | ZeroSpace video |
| WHCA*(16), 100 agents | under 100 ms to set up, about 50 ms a turn at most (2005 CPU); under 0.6 ms per agent | Silver |
| Boids v potential fields | 0.063 ms v 7.7 ms (peak 20.3 ms) | Hagelbäck |
| Kinetik formation logic, 4,096 agents | 8.4 ms a frame (Burst, Jobs) | Kinetik |
| 50×50 flow field tile | about 0.3 ms | jdxdev |
| Unity NavMeshAgent | slows past about 500 independent agents | Kinetik |

## 5. Ideas these suggest for us (to try, not decided)

The owner chose (2026-12-22) to try these as Dev Mode rows in Pathfinding version 3:
1. **Inside a squad:** Kinetik's sort for each Pokémon's own goal, so paths don't cross; re-sort near the goal.
2. **Between squads:** share short intentions (Silver's reservations, lightened). Yield to the squad with
   priority, rotate priority, turn the same side, and make walking against opposing flow cost more (Continuum
   Crowds).
3. **Big v small:** collision tiers (ZeroSpace).
4. **Nobody gives up:** add crowd cost on cells where Pokémon are stuck, so chokes spread over every gap
   (Pentheny, Continuum Crowds). Impatient Pokémon take another way (Neon Marble).
5. **Walk style:** Swarm (v2's flow) or Keep shape (Kinetik's anchor and slots, jdxdev's offsets).

Plus, fixed: **melee walks round ranged allies who are shooting** (SC2), instead of pushing them into the enemy
(AoE4).

What was built from these, what helped and what didn't (with measurements), is in `REPORT.md` under "Pathfinding
version 3".

## 6. Fights: moving to an open spot or waiting for room (2026-12-23)

The owner asked how other RTS games handle a melee unit stuck behind its own front line: does it walk round to an
open spot, or wait? The question came from our own fights. Once Pokémon no longer froze behind their front row, they
walked round to open spots. That always starts with a step away from the enemy, and the "walk back and come again"
count rose. Most of what follows is community knowledge: the studios don't document these rules.

**What the games do:**
- **StarCraft II.** A blocked unit doesn't stop: it tries to move round, sliding along or pushing past allies at once,
  and it pushes only allies that aren't busy. Melee units at the back of a blob mostly stand still until there is
  room; players set up surrounds by hand (a move order behind the enemy, then attack-move). Units on attack-move only
  react to enemies they can attack. Sources: the WC3 collision thread below; [TL.net, "SC1 pathing
  better?"](https://tl.net/forum/starcraft-2/160172-sc1-pathing-better?page=6); [Blizzard, Basic Unit
  Controls](https://news.blizzard.com/en-us/article/4552956/game-guide-basic-unit-controls); [GameFAQs, Nova Covert
  Ops guide](https://gamefaqs.gamespot.com/pc/188492-starcraft-ii-nova-covert-ops-mission-pack-3/faqs/72635).
- **Warcraft III and Dota 2.** When its path is cut, a unit deliberately stops briefly before going round. Allies
  stop to let faster allies past. Melee units suffer most from body blocks. Source: [Blizzard forums, "An In-Depth
  Look At WC3 Collision
  Mechanics"](https://us.forums.blizzard.com/en/warcraft3/t/an-in-depth-look-at-wc3-collision-mechanics/1110).
- **Age of Empires.** On aggressive stance, a melee unit whose target can't be reached switches to another enemy
  nearby. On stand ground it keeps its target. Several melee units chasing one target get in each other's way.
  Sources: [AoE forums, "Stand ground for melee units is
  malfunctioning"](https://forums.ageofempires.com/t/stand-ground-for-melee-units-is-malfunctioning/260918); ["Example
  of bad melee pathing because of
  interference"](https://forums.ageofempires.com/t/example-of-bad-melee-pathing-because-of-interference/277347).

**What developers wrote about their own games:**
- **Keep the spot.** Each melee attacker keeps its spot round the target (an angle) until the fight changes: another
  target, or an attacker joins or leaves. Re-picking every frame "made big fights jitter and re-path all the time". A
  troop already closer than its spot "keep[s] that distance instead of stepping back". Source: [albertgras345/RTS
  PR #39](https://github.com/albertgras345/RTS/pull/39).
- **One spot each.** Attackers on one unit get "deterministic walkable approach slots inside their real attack
  range", which "reduces combat stacking/jitter". Source: [aeo2 PR
  #364](https://github.com/oktayaydogan/aeo2/pull/364).
- **No spot, another target.** The attackers are limited by the free spots round the target. Those without one "would
  look for another target nearby within their line of sight. If there was no target, they would remain idle".
  Source: [Pearce, "RTS
  Combat"](https://www.pearceprogramming.co.uk/post/2018/03/30/rts-combat).
- **Local avoidance doesn't route.** Local avoidance "is just that: local": use it to spread units, not to find the
  way round. Source: [Aron Granberg forum, "Pathfinding Solution for a Clash Royale-style RTS
  Game"](https://forum.arongranberg.com/t/pathfinding-solution-for-a-clash-royale-style-rts-game/18892).

**Flow-field back-and-forth (two equal ways):**
- With two ways of equal cost, the field balances between them and units dither. Source: [Coenen, steering behaviours
  paper](https://simoncoenen.com/downloads/ai_paper.pdf).
- Fixes suggested elsewhere: steer a few cells ahead rather than at the cheapest neighbour ([Wildfire Games forum,
  "Flow Fields for
  Pathfinding"](https://wildfiregames.com/forum/topic/17161-flow-fields-for-pathfinding/)); blend toward the field
  instead of snapping; and commit to a side until the other is clearly better.
- A crowd that never settles gets an arrival hysteresis band. Source: [open-work-work issue
  #2829](https://github.com/saschb2b/open-work-work/issues/2829).

**Not confirmed:**
- SC2's exact retarget and push-priority rules. The GDC 2011 talk "AI Navigation: It's Not a Solved Problem – Yet"
  (Anhalt) is members-only.
- How Total War finds a gap in the line: only player reports were found.

**The owner's picks (2026-12-23):**
- A Pokémon behind its front row slides sideways along it toward a free spot and never steps back. If it can't get
  there that way, it waits close behind and takes the first spot that opens.
- With no reachable spot beside its own target, it switches to another enemy it can reach without stepping back (box
  attack: only the boxed squads). With none, it waits.
- At the safety recall's line, a Pokémon picks an enemy inside the line. With none inside, it stops at the line
  instead of walking out, being turned back and coming again.
