# Journey leg 2 — structures plan (no code yet)

Frame as everywhere: +Y up, **−X is EAST**. All coordinates are on the terrain coder's `ascentJourneyDraft()` /
`LEG2_FEATURES` (rn/terrain 7f66d07), measured on `buildAscentPreview(journey, seeds 1–2)`.

## Measured ground (what I build on)

| | value (seed 1; seed 2 the same unless noted) |
|---|---|
| leg 2 relief + planting | **923 solids** (862 tree trunks, 31 rock, 12 stepping stones, 11 runnable, 6 outcrop, 1 seal), **40 zones** (paddy grass), **6,473 decor** (5,180 grass, 998 trees, 288 reeds) |
| my headroom | **377 solids**, **120 zones**, **≈ 1,027 decor** (trees 998 / 1,500, canes 0 / 3,000) |
| road (pond crossing's end → court) | ≈ 295 m in my scope (s = 0 at (−30, −15.5)); forest s 0–106, hamlet s 106–181, north + cliff road s 181–253, spur s 253–279, court approach s 279–295 |
| hamlet yard (8…48, 88…116) | flat 23.50; 0 trunks in the yard; 16 trunks + 282 grass/fern decor in the band around it |
| ford (road crosses at −14, 42) | water z 33.7–47.3 on the road line (≈ 14 m), **deepest 0.39 m** (LEG2_FEATURES says 0.25) |
| mill brook at the lane (x 36) | 3 m wide (z 119.5–122.5), 0.30 m deep, surface 23.33, banks 23.5 |
| court approach | the river crosses it at z 200–209 (surface 28.08, ≤ 0.98 m deep); banks 29.5 at z 196, 29.6 at z 214 |
| cliff road gap | road 24.40 to z 157.4, back at 24.40 at z 174.0 → **≈ 16 m lip to lip on the road line** (declared 12 m: the lips slope away), pool surface 21.30, 1.3–1.7 m deep; the way back (−38, 151.5) → (−29.5, 152.5) is a ≤ 18° terrain ramp |
| hard lines | only A1's (z ≈ −108) and A2's exit seal (z 251–254, top 41); `containD` ≥ 34 m on all of my road but the A2 floor |
| fight grounds (12 × 12 m) | hamlet square (28, 103) flat 0°; north-road bend (−8, 144) 24.05–24.30, ≤ 3°; spur top flat 29.5; ford far bank (−6, 54) 20.3–21.9, ≤ 20° (2 trunks); pond camp 20.7–21.5, ≤ 27° |

## Layout, south → north

### Forest beat (s 0–106), with the pond clearing
- **Pond camp** (side stop at (−66, −52), y 21.5, by the 14.4 m fall): a fisherman's hut (`storehouse`, 6 × 4.5 × 3.6) at the
  pad's east edge, a camp fire, two seated blades (optional group F0, see Enemies). Keeps the fall's view cone clear (the
  terrain coder's `clearFallCone`).
- **Forest gate**: a torii over the forest road at s ≈ 4 (−29.8, −11.5), `torii()` from `ascent/kit.ts` (toriiScale(3.6)).
- **The ford** (−14, 42): the road wades the paved bed (the terrain coder fixes it to 0.25 m). The road crosses the river
  at ≈ 45°, so a footbridge along it cannot be one axis-aligned box; the dry way is a line of **stepping stones** 3 m
  upstream of the road (round rocks, 1.2 m, ≤ 1 m apart edge to edge, tops 0.25 m over the water, both end stones on dry
  ground: the world coder's `crossingProblems`). ≈ 12 solids.
- **The two forest flights** (rise 1.0 m and 1.5 m): plain terrain ramps (10° and 13°), no treads — agreed with the
  terrain coder (they are diagonal; `stairs()` builds axis-aligned treads only).
- **The ford ambush clearing** (−6, 54): I clear the 2 trunks and the grass decor in a 12 × 12 m square (fight room), and add
  two `grass` zones (tall grass) where the ambushers hide, 3 m off the road.
- **The cedar tor** (−2.2, 81, top 26.7, 4.7 m over the path): left as the player's **survey stand** over the paddies and
  the hamlet — no enemy on it (it is 14 m from the hamlet shrine, below).

### Hamlet (s 106–181): yard 40 × 28 m, the lane on the diagonal (13, 78) → (36, 124)
Kit (World Art's answers, #215): body (home tag, wood, 0.13 m buried) + `porch` (1.36 × 0.28) + 5 `village-roof` courses
(0.38 m each; depth × (1 − 0.217 j) of the first, length − 0.56 j) sharing leg + group; door marker `village-front` for the
storehouse / bell tower. My props stay ≥ 0.2 m beyond World Art's measured projections (eaves 0.85 / 0.8 m, facade details
≤ 0.12 × body depth).

| # | building | tag | footprint (W × D × H) | centre (x, z) | door faces | solids |
|---|---|---|---|---|---|---|
| H1 | teahouse at the south gate | teahouse | 8 × 6 × 3.7 | (14, 94) | the lane (+x) | 7 |
| H2 | farmhouse | farm-thatch | 7.5 × 6 × 3.65 | (17, 104) | the lane | 7 |
| H3 | farmhouse | farm-tile | 8.5 × 6 × 3.8 | (22.5, 112.5) | the lane | 7 |
| H4 | lodging (two storeys) | lodging | 10 × 7 × 5.6 | (38, 94) | the lane (−x) | 7 |
| H5 | **the barn** | storehouse | 11 × 6 × 4.2 | (43, 107) | the lane (marker) | 6 |
| H6 | bell tower | bell-tower | 4.5 × 4.5 × 7 | (28.5, 91) | south (marker) | 6 |
| M | **the mill** house + wheel | farm-thatch + waterwheel | 7.5 × 6 × 3.65 (z 112–118, 1.5 m short of the brook); wheel 0.86 × 3.8 × 3.8 in the brook's 1.8 m drop at (9, 121.5), axle ±x, paddles in the water | (12.5, 115) | south | 8 |
| | well, yard fences (6 runs ≤ 1.1 m), brook footbridge (x 36, z 117.5–124.5, deck 23.6) | well / village-fence / bridge | | | | 1 + 6 + 1 |

- **The square**: (23…35, 98…110) stays open (the 12 m fight room; the lane crosses it); the well at its north-east
  corner. Clearances checked on paper: every body ≥ 3 m off the lane's edge, ≥ 1.75 m between bodies, roofs ≥ 0.9 m
  apart (the eaves' 0.8 m counted).
- **Roof line (stealth)**: H1 → H2 → H3 along the east side of the lane with roof-to-roof gaps ≤ 3.5 m (a plain jump at
  the course tops, y ≈ 29.1), the barn and lodging on the west. All roofs are ≥ 90 m from a line (`containD` ≥ 120).
- **Paddies (stealth)**: the terrain coder's 4 terraces (rice rows = grass zones) run from the river up to the yard's
  east edge behind H1–H3: the sneak route in.
- **Terrace walls**: bare terrain risers (World Art: no wall tag; the terrain coder owns them).
- **Hamlet shrine**: (11.5, 23.5, 80.5) at the top of flight 2, 2 m left of the lane, `stoneLantern` marker tagged
  `resume-shrine`. H1 screens the yard; the nearest enemy spawn and patrol point ≥ 30 m. Proven with the world coder's
  `shrineSpotProblem` (quiet: unaware vision + 4 m, no sight line within 30 m) and my tighter ≤ 2.5 m-from-road rule. If
  it fails, `Checkpoint.activateZones` (PR #269) on the lane at the same spot.
- Decor: 4 `village-lamp`, 3 `laundry`, the camp fire at H1's kitchen is World Art's (from the solid). ≈ 20 decor.

### Cliff road (s 181–253): the placeholder
- The north road (36, 124) → (−27.5, 152.5) is open ground beside the river terraces: no structures but a roadside
  `stoneLantern` pair and the north-road fight ground (−8, 144).
- **The washed-out bridge** over the gap: two `broken-bridge` stubs (2.8 wide, 0.47 thick) on the lips, `porch` posts
  under their ends (World Art's study recipe), `routeMarker` flags across.
- **`GapSpec` (a placeholder — the lead: no ceiling; a slot-canyon geometry is still being measured)**: `{ length: 14–18
  (the stubs' overhang sets it on the ≈ 16 m ground gap), face?: { side: 'east', x: −36.6, thickness: 1.4, topAbove: ≥ 3.7,
  leadIn: 2, runOut: 2 }, floor: 'water' }`.
  - Default = **the natural line**: no face, no ceiling; the ≈ 16 m gap is the jump kit's (movement: 15.6 m standing,
    24.4 m with a 2 m run-up; the sprint lane gives 7.8 m).
  - **Face option**: a straight `run-rock` box along the gap's east side, set into the hill (terrain coder: fine), from
    2 m before the near lip to 2 m past the far one, top 24.4 + 3.9 = 28.3, 1.4 m thick; a `routeMarker` banner on it.
    Its top is standable (a mantle at road + 3.9 m): new ground, but 80 m from any line.
  - **No ceiling** (ruled: movement measured that a ceiling never makes a wall run necessary).
  - **Floor**: the pool (water, never hurts) + the terrain's ramp back to the road. No extra solids needed.
- Solids: 2 stubs + 2 posts (+ 1 face) = 4–5.

### Spur and the Empress's approach (s 253–295)
- **The spur stair** (−30.5, 24.4, 175) → (−30.5, 29.5, 184) (the terrain coder makes it one axis-aligned leg in its
  next leg 2 commit), rise 5.1 m: 29 `temple-step` treads (`stairs()`), a torii at its foot.
- **Spur top** (−32…−16, 184…197, y 29.5): the **A2 approach shrine** ("Spur shrine") at (−22, 29.5, 189.5), so a death
  at the Empress never repeats the gap (the terrain coder's advice). It replaces the world coder's "Pond shrine" on A2's
  approach: **needs the world coder's yes** (their `shrines.ts` places one per arena approach).
- **The court bridge**: the river crosses the approach at z 200–209 → a plank bridge x −22.8…−19.2 (3.6 m), z 196 → 214
  (18 m), deck 29.55 → 29.65, bearing on the banks (29.5 / 29.6), `bridge`/wood. 1 deck + 2 rails (rails 0.9 m, never
  standable above 1.1 m).

## Solids against the 377

| structure | solids |
|---|---|
| hamlet buildings (6 + mill) | 48 |
| well, fences, brook footbridge | 8 |
| pond camp hut | 6 |
| forest torii + spur torii (kit: 2 posts + 2 beams each) | 8 |
| ford stepping stones | 12 |
| spur stair (29; the forest flights are ramps) | 29 |
| cliff road (stubs, posts; face) | 4–5 |
| court bridge (deck + 2 rails) | 3 |
| **total** | **118–119** (≈ 258 to spare) |

Decor: ≈ +40 (lamps, laundry, lanterns, markers, flags) and ≈ −300 grass cleared under footprints and fight grounds →
net negative. Zones: + 4 (ambush grass, maybe 2 `shadow` under the lodging's eaves) → 44 / 160.
Village draws (World Art's batching): facades-2, porch, tiles, straw, waterwheel, mill-frame, well, village-fence, bridge,
run-rock?, broken-bridge, rice, shadow ≈ 13 ≤ 25. Triangles (World Art's measured counts): bodies ≈ 22.6 k, roofs
5 × (684 | 1,428) × 7 ≈ 38 k, porches 0.8 k, wheel 2.4 k, rice (existing) → ≈ 65 k + rice ≤ 300 k. World Art will run
its renderer test on the real leg; mine asserts the solid/decor/zone budgets.

## Enemies (proposal — you rule)

| group | where (road s) | members | set-up | the player sees it |
|---|---|---|---|---|
| F0 (optional) | pond camp (−66, −52), 50 m off the road | blade × 2, seated at the fire | stealth: approach through the bamboo; the fall's noise | from the pond's first sight, ≥ 40 m |
| J1 "the ford ambush" | far bank (−6, 54), s ≈ 75 | blade × 3: one standing on the road facing the ford, two hidden in tall grass (ambush at (−9, 51), r 5) | deliberate ambush; the standing one is the bait; a sneak through the cedars finds the hidden pair | the standing blade from the south bank, 22 m |
| J2 "the hamlet" | the square (29, 104), s ≈ 130–145 | blade × 3 (two on a patrol loop round the square and up the lane to the barn, one seated at H1's kitchen fire) + archer × 1 on the barn's top course (watch: the lane's south end, the paddies' top terrace) | stealth: the paddies' rice rows, the roof line H1 → H3, the patrol to read | the archer and the patrol from the shrine's step, 30–35 m, through the gap between H1 and H6 |
| J3 "the road north" | the bend (−8, 144), s ≈ 208 | heavy × 1 + blade × 1 | the last fight before the gap; a heavy on level ground (2–3°), 12 × 12 clear after I drop 2 trunks | from the north road's curve at (18, 138), 27 m |
| (A2) | the arena | the world coder's Empress's guard | — | — |

Spacing: F0 → J1 > 80 m, J1 → J2 ≈ 55 m, J2 → J3 ≈ 63 m, J3 → the gap 30 m, J3 → the spur shrine 75 m.
No heavy before J3 (the toll-road keeper teaches the class on leg 1). Alternative for the heavy pair: on the spur top
instead (closer to "the Empress's approach") — but then the spur top cannot hold a quiet shrine, and the shrine moves
before the gap.

## Paths, checkpoints, sections
- Paths: the terrain's `LEG2_ROAD` drawn as is (the world coder converts layout paths); I add `boards` paths for the 3
  bridges and `stairs` for the flights.
- Shrines: **Hamlet shrine** (11.5, 80.5), **Spur shrine** (−22, 189.5). SHRINE_GAP ≥ 40 m holds (≈ 190 m apart).
- Plain checkpoints (hazard returns, debug): the forest gate (−29.5, −10), the ford's far bank (−10, 51), the cliff road
  start (−27.5, 153), the pool's ramp top (−30, 152.4).
- Sections (debug starts): `leg2-forest`, `leg2-ford`, `leg2-hamlet`, `leg2-cliff`, `leg2-spur`.
- Parkour routes: `lesson` the roof line H1 → H3 (optional); `entry` none; the gap as a `gap` move, `mandatory` (5 / 5
  jittered passes) with mode `doubleJump` (natural line) or `wallRun` (if ruled).

## The plug-in interface (for the world coder's yes / no)

```ts
// src/world/journey/index.ts
export interface JourneyCtx {
  layout: AscentLayout;                 // the journey layout in the level's frame (after shiftLegs)
  terrain: TerrainData;                 // final heights (after landforms)
  info: Pick<ReliefInfo, 'containD' | 'grid' | 'keepOut'>;
  seals: Box3[];                        // sealBoxes(layout, info)
  ground: Pick<Level, 'solids' | 'rivers' | 'decor' | 'zones'> & { falls: Fall[] }; // what relief/water/rocks/forest built (read only)
  seed: number;
  gap?: GapSpec;                        // the cliff road's gap (default: the natural line)
}
export interface LegStructures {
  leg: LegId;
  solids: (Omit<Solid, 'id' | 'leg'> & { key?: string })[];   // keys name solids for routes / checks
  zones: Omit<Zone, 'id' | 'leg'>[];
  decor: Omit<Decor, 'id' | 'leg'>[];
  squads: { key: string; members: (Omit<EnemySpawn, 'id' | 'groupId' | 'leg'>)[] }[];
  checkpoints: Omit<Checkpoint, 'id' | 'leg'>[];
  paths: LevelPath[];
  routes: (Omit<ParkourRoute, 'id' | 'leg' | 'moves'> & { moves: (ParkourStep & { solidKey?: string })[] })[];
  sections: NonNullable<Level['sections']>;
  /** ground items to remove first: trunks, grass / fern decor, thicket and grass zones under footprints and fight grounds */
  clear: { box: Box3; trees: boolean; undergrowth: boolean; zones: boolean }[];
  /** the walked line (route points, gap legs declared) for checkRoute and the motor drive */
  drive: RoutePoint[];
  /** validator inputs: buildings, bridges, fight grounds, faces, shrines */
  checks: JourneyChecks;
}
export function journeyLeg2(ctx: JourneyCtx): LegStructures;      // pure; deterministic per seed
export function applyLeg(level: Level, s: LegStructures, ids: { solid: number; zone: number; decor: number; ninja: number; group: number; checkpoint: number; route: number }): void; // clears, then appends with ids from the given bases, stamps `leg`
export function journeyProblems(level: Level, s: LegStructures, ctx: JourneyCtx): string[]; // my rules (below)
```
The assembly calls `applyLeg(level, journeyLeg2(ctx), ids)` after planting and before its shrine / route / validation
passes, and appends `journeyProblems` to `validateAscent`. **ID ranges I ask for**: groups 200–299, ninjas 2000–2999
(< 10000), solids / zones / decor / checkpoints from the level's max + 1.

## My validator rules (`journeyProblems`) and tests
1. **Budgets**: `legBudgetProblems(level)` empty; my additions ≤ 377 solids, ≤ 120 zones, net decor ≤ +1,000.
2. **Complete buildings**: body + 5 courses + porch or front marker, one group, same leg; every corner buried ≥ 0.13 m;
   ≥ 2.2 m clear under the eaves' corners (World Art's rule); footprint ground spread ≤ 0.3 m.
3. **Clear of the road and the water**: no building within road half-width + 1 m; none within 1 m of water (the wheel
   and trestles excepted); no solid of mine within 1 m of a trunk; nothing I build uses a tree.
4. **Bridges**: the world coder's `bridgeProblems` / `crossingProblems` on my decks (each end ≥ 0.75 m on dry bank + 0.5 m
   clear, the bank within a step); deck within 0.3 m of the path's height at its ends.
5. **Containment**: every standable or runnable top of mine has `containD` > 30 m, or the line's top ≥ 8.2 m above it
   (roof ridges counted at height + 4.7 as launch points); and the terrain coder's `containmentReport` / `bypassAnalysis`
   on the composed level equal those without my structures.
6. **Shrines**: `shrineSpotProblem` (quiet, return pose), ≤ 2.5 m from the road, `SHRINE_GAP`, no plain checkpoint within
   8 m.
7. **Enemies**: classes blade / archer, heavy only in J3; ≥ 25 m of road between groups; each fight ground 12 × 12 m,
   ≤ 10° and free of solids and water; a sight line from a road point 20–30 m before each non-ambush group to a member's
   chest; no spawn in water or on > 30°.
8. **Faces** (if ruled): WALL_RUN_DESIGN.face — straight box, ≥ 1.2 m, top ≥ approach + 3.7, lead-in / run-out 2 m, no
   pilaster or inside corner on the run line.
9. **Water**: margins ≤ 0.3 m within 1 m of a low bank where I put a bank-side structure; stepping stones / ramps reach
   dry ground.

Tests (`src/world/journey/*.test.ts`, seeds 1–3): deterministic; `journeyProblems` empty; `validateLevel` clean for my
checkpoints and sections; budgets; one **mutation per rule** (a house on the road, a deck shortened 1.5 m, an enemy 10 m
from the shrine, a roof raised to a line in a synthetic level, a heavy in J1, a 300-solid overflow, a face with a
pilaster); **the real-motor drive**: the world coder's `driveRoute` (src/poc/world/routeDriver.ts, movement's pointer)
from the forest gate to the A2 floor, enemies ghosted, the gap crossed with movement's `longJump` (or `wallRun`) from
`jumpkit.ts` with `jitter: { ticks: 3, yaw: 0.1 }`, 5 / 5; reaching both shrines in order; and the pool's way back driven
from the water to the road.

## What I need
- **Terrain coder** (all agreed, in its next leg 2 commit): the spur as one axis-aligned leg at x −30.5; the ford's bed
  back to 0.25 m; forest flights 1–2 stay ramps.
- **World Art**: answered (tags, sizes, projections, triangle counts); a renderer test on the real leg once it lands.
- **World coder**: yes / no on the interface, the ID ranges, and moving A2's approach shrine to the spur top; whether a
  new `driveRoute` leg kind is needed for the gap (or I splice `longJump` between two drives).
- **You**: the roster (F0 optional, J1–J3, the heavy pair's place), the shrine spots, the gap (natural line / face; no ceiling —
  ruled).

## What I could NOT fit, or left out on purpose
- No new trees (998 / 1,500 is the relief's; the forest beat is the terrain's planting).
- No interiors (bodies are solid; World Art's kit has none).
- No second village or farmsteads on the north road (fits the budget: 7 solids each; say if you want two).
- No required wall run (no measured case makes one necessary; see the gap options).
- No terrace walls as solids (terrain risers).

## Rulings and what was built (the lead, 2026-12-19; `rn/journey` 8505f4a → 423beb5)
- **Approved** with the rulings below; built and validated (`journeyProblems` 0 on seeds 1–3; the real-player drive 26/26
  legs to the gap, the gap, 5/5 on to the court bridge, both shrines in order; the gap 5/5 jittered; the pool's way back).
- **Roster**: F0 (two seated blades at the pond camp, on the terrain coder's 16 × 14 m pad from 67f8011: the hut 6 × 3.3
  at the pad's west end, the fight square at (−66.6, −53.5)), J1, J2, J3 as planned.
  - J1 made fair: the bait at (−5.5, 55.5) facing up the road (seen from the near bank; ≥ 30 m from the Hamlet shrine);
    the trigger (−1.5, 57) r 3.5 on the far bank's fight ground (1, 63), ≥ 6 m from water; both hides ahead of it and ≥
    6 m from every point of it (+ the AI's 0.8 s no-strike ⇒ ≥ 1.0 s visible before a strike).
  - J2's archer on **H3's ridge** (the end of the east roof line H1 → H2 → H3, eaves 0.55 m apart, H1's eave a 4.1 m
    jump-grab), the mill's roof declared a second way up (approved).
  - J3 one heavy + one blade at (−8, 145).
- **The north road**: two farmsteads off the road on the river-terrace side — A (8, 131) and B (−7.5, 134.5) with the
  tall-grass patch (x −3…3, z 133…139) toward J3.
- **Shrines**: Hamlet (11.5, 80.5) and Spur (−22, 189.5) = A2's approach shrine on the journey layout (the world coder
  skips its own there).
- **The gap**: the natural line 13–14 m (default 13.5: the stubs' overhang on the ≈ 16.6 m ground gap); the runnable FACE
  built in the default (straight `run-rock`, 1.4 m, top road + 3.9, 2 m lead-in / run-out, World Art's banner cue). No
  ceiling (movement: a ceiling never makes a wall run necessary).
- **The forest flights**: plain ramps; **the spur**: one axis-aligned leg at x −30.5 (29 treads), its torii at the top.
- **The ford's dry way**: stepping stones 3 m upstream (a footbridge along a 45° crossing cannot be one box).
- **Rules approved**: the perch rule (no top of ours higher than an archer's feet − 1 m within 15 m bar its roof lines;
  none within 30 m of the court; none within 1.5 m outside its ward line); house ground spread ≤ 0.6 m, bodies buried
  0.13 m (tighten if World Art's renderer test shows a plinth gap).
- **Interface**: the world coder's YES (applyLeg after planting, before its finished-level passes; ids 200–299 /
  2000–2999; the Spur shrine; jumpkit spliced between `driveRoute` calls); its entry point `buildJourney(seed)`.
- **Open**: the court bridge is 7.3 m wide while the approach crosses the river on the diagonal (asked the terrain coder
  for a straight crossing); the wall-run crossing of the gap (5/5) once movement's `wallRun` is on main.
