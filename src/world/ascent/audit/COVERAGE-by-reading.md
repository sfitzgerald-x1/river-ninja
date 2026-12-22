# Coverage of the level checks — BY READING ONLY (base 903d627d)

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
