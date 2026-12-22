# Hops the real player has made, against the reach model

Main `11cf012e`. The model (`src/world/ascent/closure.ts`) has no air spin, so its limits are the same with and without #493; only which hops the player can still make changes.
Probe: `realHops.probe.test.ts`. Data: `realHops.json`. Proposed fix, UNRUN: `proposed-reach.diff`.

`Spin`: **new** = made with #493's change in; **today** = made with the spin's lift, to be re-measured; **none** = no sword used.
`Short by`: how far the gap exceeds the model's limit (negative = room to spare).

## Flat gaps, edge to edge
| Hop | Gap | Landing height | Onto | Phase | Spin | Crossed | Model's limit | Short by | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| L4 3 x 3 m pier from rest | 26 | +0 | built edge | no | new | 36/160 | 25.67 | +0.33 | **REFUSED** |
| L4 3 x 3 m pier from rest, landing 1 m lower | 27 | -1 | built edge | no | new | 28/160 | 26.54 | +0.46 | **REFUSED** |
| L4 3 x 3 m pier from rest | 37 | +0 | built edge | yes | new | 5/160 | 36.74 | +0.26 | **REFUSED** |
| L1 open trail at a sprint | 27.5 | +0 | built edge | no | new | 84/160 | 25.67 | +1.83 | **REFUSED** |
| L1 open trail at a sprint, landing 1 m lower | 29 | -1 | built edge | no | new | 4/160 | 26.54 | +2.46 | **REFUSED** |
| L1 open trail at a sprint | 38 | +0 | built edge | yes | new | 2/160 | 36.74 | +1.26 | **REFUSED** |
| L2 8 m stub after a 90 degree turn | 27 | +0 | built edge | no | new | 2/160 | 25.67 | +1.33 | **REFUSED** |
| L2 8 m stub after a 90 degree turn, landing 1 m lower | 28 | -1 | built edge | no | new | 2/160 | 26.54 | +1.46 | **REFUSED** |
| L2 8 m stub after a 90 degree turn | 38.5 | +0 | built edge | yes | new | 15/160 | 36.74 | +1.76 | **REFUSED** |
| L3 4 m stub after a 90 degree turn | 25 | +0 | built edge | no | new | 71/160 | 25.67 | -0.67 | accepted |
| L3 4 m stub after a 90 degree turn, landing 1 m lower | 26 | -1 | built edge | no | new | 62/160 | 26.54 | -0.54 | accepted |
| L3 4 m stub after a 90 degree turn | 37 | +0 | built edge | yes | new | 1/160 | 36.74 | +0.26 | **REFUSED** |
| L5 open trail, landing 7 m LOWER | 33.5 | -7 | built edge | no | new | 38/160 | 31.8 | +1.70 | **REFUSED** |
| L5 open trail, landing 7 m LOWER | 42 | -7 | built edge | yes | new | 65/160 | 42.1 | -0.10 | accepted |
| L5 open trail, landing 3 m LOWER | 30.5 | -3 | built edge | no | new | 15/160 | 29.17 | +1.33 | **REFUSED** |
| L5 open trail, landing 3 m LOWER | 41 | -3 | built edge | yes | new | 19/160 | 39.81 | +1.19 | **REFUSED** |
| L5 open trail, landing 12 m LOWER | 37 | -12 | built edge | no | new | 28/160 | 36.18 | +0.82 | **REFUSED** |
| L5 open trail, landing 12 m LOWER | 45 | -12 | built edge | yes | new | 78/160 | 45.94 | -0.94 | accepted |
| F8 8 m deck out of the bamboo | 27 | +0 | built edge | no | new | 9/160 | 25.67 | +1.33 | **REFUSED** |
| F8 8 m deck out of the bamboo, landing 1 m lower | 28 | -1 | built edge | no | new | 2/160 | 26.54 | +1.46 | **REFUSED** |
| F8 8 m deck out of the bamboo | 38.5 | +0 | built edge | yes | new | 5/160 | 36.74 | +1.76 | **REFUSED** |
| F4 4 m deck out of the bamboo | 28 | +0 | built edge | no | new | 1/160 | 25.67 | +2.33 | **REFUSED** |
| F4 4 m deck out of the bamboo, landing 1 m lower | 29 | -1 | built edge | no | new | 3/160 | 26.54 | +2.46 | **REFUSED** |
| F6 6 m deck out of the bamboo | 27.5 | +0 | built edge | no | new | 31/160 | 25.67 | +1.83 | **REFUSED** |
| F6 6 m deck out of the bamboo, landing 1 m lower | 28.5 | -1 | built edge | no | new | 32/160 | 26.54 | +1.96 | **REFUSED** |
| F12 12 m deck out of the bamboo | 29.5 | +0 | built edge | no | new | 1/160 | 25.67 | +3.83 | **REFUSED** |
| F12 12 m deck out of the bamboo, landing 1 m lower | 30 | -1 | built edge | no | new | 3/160 | 26.54 | +3.46 | **REFUSED** |
| pier, standing, lip +3 m | 21 | +3 | bare earth | no | today | 34/240 | 18.86 | +2.14 | **REFUSED** |
| pier, standing, lip +3 m | 25 | +3 | built edge | no | today | 3/240 | 22.82 | +2.18 | **REFUSED** |
| pier, standing, lip +3.5 m | 21 | +3.5 | bare earth | no | today | 41/240 | 17.44 | +3.56 | **REFUSED** |
| pier, standing, lip +3.5 m | 26 | +3.5 | built edge | no | today | 16/240 | 21.95 | +4.06 | **REFUSED** |
| pier, standing, lip +2.5 m | 25 | +2.5 | bare earth | no | today | 6/240 | 21.17 | +3.83 | **REFUSED** |
| pier, standing, lip +2.5 m | 24 | +2.5 | built edge | no | today | 36/240 | 23.92 | +0.08 | **REFUSED** |
| pier, standing, lip +4 m | 19 | +4 | bare earth | no | today | 32/240 | 0 | +19.00 | **REFUSED** |
| pier, standing, lip +4 m | 25 | +4 | built edge | no | today | 4/240 | 20.85 | +4.15 | **REFUSED** |
| pier, standing, lip +4.5 m | 17 | +4.5 | bare earth | no | today | 2/240 | 0 | +17.00 | **REFUSED** |
| pier, standing, lip +4.5 m | 23 | +4.5 | built edge | no | today | 26/240 | 20.85 | +2.15 | **REFUSED** |
| stub, sprinting, lip +3 m | 21 | +3 | bare earth | no | today | 13/240 | 18.86 | +2.14 | **REFUSED** |
| stub, sprinting, lip +3 m | 27 | +3 | built edge | no | today | 8/240 | 22.82 | +4.18 | **REFUSED** |
| stub, sprinting, lip +3.5 m | 22 | +3.5 | bare earth | no | today | 1/240 | 17.44 | +4.56 | **REFUSED** |
| stub, sprinting, lip +3.5 m | 25 | +3.5 | built edge | no | today | 24/240 | 21.95 | +3.06 | **REFUSED** |
| stub, sprinting, lip +2.5 m | 25 | +2.5 | bare earth | no | today | 1/240 | 21.17 | +3.83 | **REFUSED** |
| stub, sprinting, lip +2.5 m | 27 | +2.5 | built edge | no | today | 19/240 | 23.92 | +3.08 | **REFUSED** |
| stub, sprinting, lip +4 m | 21 | +4 | bare earth | no | today | 2/240 | 0 | +21.00 | **REFUSED** |
| stub, sprinting, lip +4 m | 24 | +4 | built edge | no | today | 42/240 | 20.85 | +3.15 | **REFUSED** |
| stub, sprinting, lip +4.5 m | 17 | +4.5 | bare earth | no | today | 7/240 | 0 | +17.00 | **REFUSED** |
| stub, sprinting, lip +4.5 m | 25 | +4.5 | built edge | no | today | 1/240 | 20.85 | +4.15 | **REFUSED** |
| rock lip +3 m | 20 | +3 | bare earth | no | new | 3/400 | 18.86 | +1.14 | **REFUSED** |
| rock lip +3 m, two jumps and dash, no sword | 17.3 | +3 | bare earth | no | none | best | 18.86 | -1.56 | accepted |
| rock lip +2.5 m, two jumps and dash, no sword | 18.3 | +2.5 | bare earth | no | none | best | 21.17 | -2.87 | accepted |
| rock lip +3 m, two jumps, dash and one Phase step | 22.6 | +3 | bare earth | yes | none | best | 27.7 | -5.10 | accepted |
| a built edge 6.6 m above the take-off, beside it | 0.5 | +6.6 | built edge | no | today | stood on | 4 | -3.50 | accepted |

## Hops on the level, each as one jump
| Seed | Hop | Phase | Spin | Verdict | Closest single jump the model has |
|---|---|---|---|---|---|
| 1 | gatehouse roof → ledge | no | today | **REFUSED** | 23.36 m across, +1.61 m |
| 1 | ledge → past his seal (search A) | no | today | accepted | 17.44 m across, -4.51 m |
| 1 | ledge → past his seal (search B) | no | today | accepted | 17.44 m across, -4.51 m |
| 100 | gatehouse roof → ledge | no | today | accepted | 22.14 m across, +1.54 m |
| 100 | ledge → past his seal | no | today | accepted | 20.1 m across, -3.92 m |
| 100 | ledge → past his seal | no | new | accepted | 20.1 m across, -3.92 m |
| 100 | rock 1478 → run-rock 1780 | no | new | accepted | 18.73 m across, -12.47 m |
| 100 | run-rock 1780 → the bank | no | new | accepted | 16.6 m across, -4.27 m |
| 100 | the bank → the east bank | no | new | accepted | 19.22 m across, +2.16 m |
| 100 | the east bank → gatehouse roof | no | new | accepted | 19.68 m across, -1.07 m |
| 1 | the King's parapet → the shelf past his seal | yes | today | **REFUSED** | 15 m across, +6.23 m |

## The Ronin's gatehouse roof
| Seed | Started ON the roof: past his seal? | From the order check's own start: onto the roof? |
|---|---|---|
| 1 | yes, 19 of 19 places round the target: (42.5, 64.0, 489.5) gatehouse-lintel 367 → (66.5, 65.5, 490.5) → (68.5, 65.8, 515.5) → (77.5, 61.5, 543.5) → (74.5, 61.6, 546.5) | no; nothing it reaches is within 12 m of being in range |
| 2 | not run | no; nothing it reaches is within 12 m of being in range |
| 3 | not run | no; nothing it reaches is within 12 m of being in range |
| 100 | yes, 32 of 32 places round the target: (42.5, 64.0, 489.5) gatehouse-lintel 369 → (66.5, 65.5, 490.5) → (68.5, 65.8, 515.5) → (72.5, 62.1, 544.5) → (72.5, 62.6, 546.5) | yes: (0.5, 48.5, 420.5) → (-2.5, 75.5, 420.5) rock 1478 → (17.5, 63.0, 450.5) run-rock 1780 → (8.5, 64.5, 472.5) → (32.5, 65.1, 469.5) → (38.0, 64.0, 489.1) gatehouse 367 |
