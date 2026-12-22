# Coverage of the level checks

**Measured since (journey, the +100 m stretch off = the level as main has it). The table further down is the first pass, by reading.**

## `ascentOrder`, by the journey's own path and bounds (order.journey.probe.test.ts, seeds 1, 2, 3 alike)
| Seal | Probe points made / over standing ground | Reached | Control: same points, seal open | Main's check: points / over standing ground |
|---|---|---|---|---|
| 1 the King | 20 / 20 | 0 | 20 | 20 / 20 |
| 2 the Empress | 20 / 20 | 0 | 20 | 3 / 0 |
| 3 the Ronin | 20 / 20 | 0 | 20 | 0 / 0 |

Also 0 reached of the whole path up to the next seal (218, 223, 213 standing points) and of the drawn road (315, 326, 303).

## `lineProblems` (lines.journey.probe.test.ts, seeds 1, 2, 3)
0 routes, 0 moves, 0 seal tests on the journey AND on `buildAscent`: NOT CHECKED on either. On the journey the legs' routes are added by
`opts.extend` (build.ts L1996) and overwritten by `attachLines` (L2005) with the ascent's own list, which is empty (`buildLines` builds none).

## The `validateAscent` rules on the journey (rules.journey.probe.test.ts, seeds 1, 2, 3): 37–47 s a seed, build included
| Rule | Looked at (seed 1) | Findings, seeds 1 / 2 / 3 |
|---|---|---|
| `arenaProblems` | 4 arenas | 10 / 10 / 10 |
| `ascentClosure` | 3 sealed arenas | 4 / 4 / 4 |
| `sectionQuietProblems` | 28 debug starts | 1 / 1 / 1 |
| `heavyProblems` | 5 heavies | 0 / 0 / 0 |
| `watchProblems` | 8 archers, 8 with watch points | 6 / 6 / 6 |
| `gateLeafProblems` | 3 gates | 0 / 0 / 0 |
| `roofProblems` | 2 roofed solids | 1 / 1 / 1 |
| `coplanarProblems` | 2073 solids | 71 / 62 / 69 |
| `validateLevel` | 2073 solids, 73 enemies, 21 checkpoints | 153 / 148 / 148 |
| `ascentSealProblems` | 2 of 3 seals (it skips a fort with no gate) | 1 / 1 / 1 |
| `shrineProblems` | 8 shrines, 2 approaches | 9 / 9 / 9 |
| `shrineResumeProblems` | 8 shrines | 0 / 0 / 0 |
| `lineProblems` | 0 routes | 0 / 0 / 0 |
| `spawnProblems` | 1 spawn | 1 / 1 / 1 |
| `grovePathProblems` | 1 groves | 0 / 0 / 0 |
| `campfireProblems` | 9 campfires | 0 / 0 / 0 |
| `restingProblems` | 19061 decor | 8 / 8 / 8 |
| `validateWater` | 22 rivers, 11 falls | 0 / 0 / 0 |
| `validateRocks` | 1297 rocks | 7 / 9 / 9 |
| `reliefShapeProblems` | relief info true | 0 / 0 / 0 |
| `legProblems` | 19061 decor | 9 / 9 / 9 |
| `pathShapeProblems` | today's paths only (takes no level) | 0 / 0 / 0 |
| `sectionProblems` | 28 sections | 18 / 18 / 18 |
| `pathWaterProblems` | 54 paths | 5 / 5 / 5 |
| `bridgeProblems` | 7 bridge decks | 0 / 0 / 0 |
| `crossingProblems` | 54 paths | 0 / 1 / 0 |
| `waterZoneProblems` | 285 zones | 2 / 2 / 2 |
| `pathCoverProblems` | 54 paths | 8 / 8 / 8 |
| `structureProblems` | 2073 solids | 8 / 8 / 8 |
| `boundaryZoneProblems` | 285 zones | 0 / 0 / 0 |
| `ascentWaterRunProblems` | 22 rivers | 1 / 1 / 1 |
| `pondMouthProblems` | the pond | 0 / 0 / 0 |
| `wetRockProblems` | 2073 solids | 0 / 0 / 0 |
| `curtainThrough` | 11 falls | 0 / 0 / 0 |
| `teachingHeavyProblems` | 1 lone heavy | 0 / 0 / 0 |
| `fortProblems` | 4 forts | 0 / 0 / 0 |
| `legBudgetProblems` | 2073 solids | 0 / 0 / 0 |
| `stairWedgeProblems` | 230 treads | 0 / 0 / 0 |

## The climb that gets past each seal (climb.journey.probe.test.ts, seed 1): the reach model plus ONE wall-free lift per flight
Heights tried: 5, 5.5, 6, 6.34, 6.7, 7.5, 8.5, 10 m; the figure is the first that gets past, by how far the lift may carry.

| Seal | Case | ≤ 4 m across | ≤ 8 m across | ≤ 12 m across | ≤ 16 m across | ≤ 20.9 m across |
|---|---|---|---|---|---|---|
| 1 | open | 10 | 10 | 10 | 6 | 5.5 |
| 2 | open | 10 | 8.5 | 8.5 | 8.5 | 8.5 |
| 2 | round the court | 10 | 8.5 | 8.5 | 8.5 | 8.5 |
| 2 | inside the fight | 10 | 10 | 10 | 10 | 10 |
| 3 | open | 8.5 | 7.5 | 7.5 | 7.5 | 7.5 |
| 3 | round the court | 8.5 | 7.5 | 7.5 | 7.5 | 7.5 |
| 3 | inside the fight | > 10 | > 10 | 10 | 8.5 | 8.5 |

# First pass, by reading (base 903d627d)

No count below was taken by running. "Settled" = the code or the test's own asserts fix the number. "To count" = needs the
counting probe. Forts on both layouts: 1 the King (open, no gate), 2 the Empress, 3 the Ronin, 4 the Shogun (roofed, no seal).
Scope: checks that loop over forts, arenas, seals, shrines, legs, gates or checkpoints. The older valley level is left out.

| Check (file) | Claims | Visits on the journey | Visits on `buildAscent` | Status | Verdict |
|---|---|---|---|---|---|
| `validateAscent` (ascent/validate.ts) | every ascent rule | NO CALLER in the repo's tests | seeds 1, 2, 3, 7, 42 | settled | FAULT: rules below marked † have no journey run |
| `arenaProblems` † | every arena's floor, decks, doors, bell, squad, kick pairs | 0 | arenas 1–4 | settled | FAULT (the Ronin's two failing rows) |
| `ascentClosure` † | the hard line of each sealed arena | 0 | arenas 1–3 (4 is roofed, no seal) | settled | FAULT on the journey |
| `ascentOrder` via journey.test.ts | "seals 1, 2 and 3" | 3 stages run; bounds z ≤ 305 and probe points from TODAY's path. Seal 3 (z 538) is outside the bounds | seals 1–3 | stage 3 settled; stage 2 to count | FAULT: the Ronin's stage cannot see its seal; the Empress's probes are on today's path |
| `ascentSealProblems` via ascent.test.ts | every arena's gate seals the way on | 0 | seed 1 only: forts 2 and 3 (`!f.gate` skips fort 1; fort 4 has no next stop) | settled | FAULT: never the King's seal; never the journey |
| `gateLeafProblems` | every arena gate's leaves | 0 | gates 2, 3, 4 (asserted) | settled | FAULT on the journey |
| `shrineProblems` | every resume shrine, one per approach | 0 | all shrines; fort 3's approach is exempt (`SHRINE_PENDING_FORTS`) | settled that it is not called; shrine count to count | FAULT on the journey, partly covered by the next two rows |
| `shrineResumeProblems` | every shrine's resume pose | all shrines, seeds 1–3 (8 named in journey.test.ts) | all shrines, seeds 1, 2, 3, 7, 42 | settled | sound |
| `journeyProblems` (journey/validate.ts) | one leg's structures, shrines, squads | legs 2, 3, 4, seeds 1–3. Leg 1 is not one of its legs | not for this level | settled | sound for its claim; leg 1 has only the rows here |
| `fortProblems` | the King's fort; archers in any fort | forts 1–4 for the archer rule, fort 1 for the rest; seeds 1–3 | the same | settled | sound |
| `teachingHeavyProblems` | the lone heavy on leg 1 | leg 1, seeds 1–3 | leg 1 | settled | sound |
| `legProblems` † | each leg's trees | 0 | legs 1–4, seed 1 | settled | FAULT on the journey |
| `heavyProblems`, `watchProblems`, `sectionQuietProblems` † | every heavy's post, archer's watch, debug start | 0 | all | settled | FAULT on the journey |
| `roofProblems`, `coplanarProblems`, `structureProblems` † | every roof, face pair, structure site | no journey caller found | all | settled | FAULT on the journey |
| `lineProblems` † (lines.ts) | no route crosses any fort's seal | 0 | every seal, per route move | settled | FAULT on the journey; whether the journey has routes is to count |
| `checkAscentRoute` (route.ts) | the route crosses every arena | 0 | forts 1–4 | settled | the journey's equivalent is journeyWalk.test.ts (real player, all four arenas) |
| `validateLevel` | the shared level rules | journeyGaps.test.ts keeps only its ' gap ' lines, pursuitValidate.test.ts only its 'pursuit:' lines | all | settled | FAULT: its other findings on the finished journey are discarded or never asked for |
| reachTable.test.ts pins | the reached sets round forts 1–3 | forts 1–3, seeds 1–3 | forts 1–3, seeds 1–3 | settled | sound; fort 4 is not claimed |
| arena3.test.ts "today and the journey: identical" | the fight did not move | the 11 journey-only pieces cannot be in the comparison: it requires equal solids | — | settled | FAULT: says nothing about those pieces (journeyA3.test.ts pins their boxes) |
| hardLineMotor.test.ts, containment.test.ts (src/poc/world) | the real motor at each hard line | 0 | arenas 1–3 | settled | FAULT on the journey |

## To count when a slot is free
1. `ascentOrder` on the journey: probe points and start surfaces per stage (stages 2 and 3), and how many lie inside the bounds.
2. `shrineProblems` on `buildAscent`: shrines and approaches visited, and what the fort 3 exemption hides.
3. `lineProblems`: seal × route-move pairs on both layouts.
4. The † rules on `buildJourney(1..3)` with the journey layout passed in: what each visits and what it reports.
