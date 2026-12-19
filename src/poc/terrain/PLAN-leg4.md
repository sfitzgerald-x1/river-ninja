# Leg 4 — the snow road to the Shogun's temple (journey layout) — PLAN

Status: RE-DERIVED 2026-12-19 11:15 UTC from the lead's standing rulings (the approved 07:58 text was lost to two
compactions); APPROVED by the lead 11:08 UTC with the rulings below. Coordinates are the JOURNEY layout's (after the leg
shifts `{3: dz +216, dy +6}, {4: dz +156}`), m, +Y up. Z0 = A4 pad's south edge, Y = A4's floor.

## Held fixed (lead's rulings)
- A3's exit and the great stair: (46, 52, 521) → (40, 53, 532) → (40, 53, 538) → (22, 68, 562); A3's seal on that stair
  at z 538–544. A3's line and margins unchanged.
- A4's court: pad x −22…22, Z0…Z0+56, floor Y; the annex x 22…30, Z0…Z0+10; the DOORWAY on the annex side at
  (26, Y, Z0+14) pad-relative (layouts only translate a leg whole). **Z0 = 806, Y = 78** (pad z 806…862).
- Template forest → village → platforming → boss. Phase is in the kit for the whole leg: every line and lip judged
  with `KIT_PHASE`.
- Per-leg caps: decor ≤ 7,500, solids ≤ 1,300, zones ≤ 160.

## Beats (south → north)
| # | Beat | z | Road y | What |
|---|---|---|---|---|
| 1 | Great stair top | 562 | 68 | a torii at the top; the snow road begins |
| 2 | Snow road + bamboo forest | 562 → 640 | 68 → 65 | snow bamboo to the road; FIGHT CLEARING 12 × 12 m level (≈ x −2…10, z 594…606) |
| 3 | Frozen stream | ≈ 624 | 65.5 | a side brook off the west valley side, ≤ 0.3 m deep, stepping stones dry at both ends, a plank bridge beside |
| 4 | Mountain village | 640 → 678 | 64 / 63 / 62 | three terraces stepping east toward the river (west 64: entry torii + VILLAGE SHRINE 4 × 4 + well; middle 63: FIGHT GROUND 12 × 12 + 2 houses; east 62: 2 houses + watchtower over the road); 5 houses; north edge z 678 = Z0 − 128 |
| 5 | The climb | 678 → 718 | 62 → 68 | the 40 m stand-off: the road climbs in two flights with a FIGHT LANDING 12 × 12 at ≈ 65 (z ≈ 694…706) |
| 6 | Forecourt (temple walls begin) | Z0−88 … Z0−62 = 718 … 744 | 68 | x 12…56; the south gate at Z0 − 88 |
| 7 | Garden (west of the gorge) | Z0−62 … Z0 = 744 … 806 | 68 | x −22…46.8; 10 m under the court: no way up (> 7.5 m, > 4 m rise) |
| 8 | **Slot gorge** (required) | see below | Y | x 50, 4.0 m wide, 46 m dry flat pit |
| 9 | Far deck → doorway | Z0+10 … Z0+18 = 816 … 824 | 78 | x 22…53.2: the road west to the doorway (26, 78, 820) |
| 10 | A4's court | 806 … 862 | 78 | as fixed; map edge z 890 (the map −460 … 890: **300 × 1,350 m**) |

## The slot gorge (lead 10:40, decks LEVEL at Y)
- Moved from x 34 to **x 50**: at x 34 the entry deck's corner stood 36–37 m from the annex and the court at the same
  height — inside Phase's level air reach (34.99 m onto a solid × 1.05 + 2 m = 38.7 m). At x 50 the nearest court
  ground (the annex's corner (30, Z0)) is 40.2 m off, the court's corner 44.4 m.
- Faces: west x 46.8…48, z Z0−42 … Z0+10 (the temple terrace's retaining wall); east x 52…53.2, z Z0−30 … Z0+10;
  tops Y + 8.5 = 86.5; down to the pit floor; both END at the far deck.
- Stair forecourt → entry deck: x 48…52, Z0−62 … Z0−42 (744 … 764), 68 → 78 in four 2.5 m flights.
- Entry deck: x 48…52, Z0−42 … Z0−36 (764 … 770), at Y = 78, 4 m+ of run-in along the east face's line, 2 m of face
  before the lip.
- Pit: x 48…52, Z0−36 … Z0+10 (770 … 816), DRY, flat at Y − 8 = 70 (a fall costs nothing: the movement coder).
- Far deck: Y, its south lip at Z0 + 10; 8 m over the pit floor (Phase lip ≤ 6.69 + 0.8): not mantleable from the pit.
- Way back: the pit opens east into a bay x 53.2…60, Z0−36 … Z0−30 at 70, a ramp x 56…60 down south to the forecourt
  (68) by Z0 − 62 — never within reach of the far deck (≥ 46 m and 8 m under it).
- Far-deck extension x 47…56, Z0+18 … Z0+46 at Y with the RESUME SHRINE 6 × 6 at x 48…54, Z0+38 … Z0+44 (moved with
  the gorge from x 32…38).
- New line `slot4` (KIT_PHASE): flood from the before-gorge ground (forecourt, garden, pit, bay, entry deck, village,
  valley sides) must not reach the far deck or the court; the slot's far end as a launch 4.5 m over the entry deck
  with the full kit + Phase (90.9 m chain) proved against the court's soft edges (nothing beyond: A4 is the last).
- The court's other sides: no ground at 70.5 m or higher within 38.7 m of the court, the annex or the far deck on the
  west and north (the hilltop's lip; the valley side rises beyond); the river on the east at ≤ 66.

## The river
Down the valley's east side (x ≈ 70…90): a fall beside the village (in view from the middle terrace), past the temple
hill's east foot at ≤ 66, on to leg 4's existing 4.3 m and 11.5 m falls down to A3's line (held).

## Budgets (estimates until built)
Leg 4 grows from ≈ 116 m to ≈ 330 m of z. Today leg 4 has ≈ 2,000 decor, 650 canes, 5 solids, 114–130 zones (far
snow-bamboo thickets). Zones are the risk: ≈ 2.5 × the area would be ≈ 300 thicket zones > 160 — the build caps them
(merge harder, or no thicket zone beyond 30 m of a path: they hide no one there). Decor ≈ 5,000 (≤ 7,500), solids
≈ 300 (houses, torii, faces are the journey coder's).

## The lead's rulings (11:08 UTC)
1. The gorge at x 50 as above. The far deck is a 31 m walk along the court's north-of-annex edge: nothing standable on it
   reaches the court's wall top or the hall. Assert the entry deck, the stair's top and the faces' south ends against
   the annex and the court with `KIT_PHASE`; report the margin per seed (40.2 m against 38.7 m today); under 1 m on any
   seed → move the gorge east.
2. Zones: no thicket ZONE more than 30 m from a path — and out there the thicket DECOR goes too (no bamboo that looks
   like cover and is not); bamboo that hides beside the path stays.
3. The brook: a shallow brook (≤ 0.3 m at a low bank's edge), never hurts; ICE IS WORLD ART'S LOOK ONLY — no new
   walkable ice surface.
4. The watchtower is an archer post in waiting: its top's box and height to the journey coder; out of Phase lip reach of
   every roof but the one meant as its way up.
5. Three 12 × 12 m fight grounds (forest clearing, middle terrace, the climb's landing): ≤ 10°, dry.
6. Build order: road + forest + brook → village terraces → climb + forecourt + garden → the gorge and its rims; each
   step's SHA to the journey coder and the lead, containment first.

## The river (as built will follow)
North of z 537 the river can never run under the held 11.5 m fall's lip (61.5): it runs ≈ 61.6 past the village (the
east terrace at 62 is its bank), falls ≈ 7 m beside the climb (≈ z 700), and runs ≈ 68.5 past the temple hill's east
foot (x ≈ 80) — under 70.5 within 38.7 m of the far deck, as the `slot4` line needs; the east valley side stays under
70.5 to x ≈ 95 there. The old 4.3 m fall at z 572 goes.

## AS BUILT (2026-12-19, `rn/terrain`): c11b2870 (frame, road, forest, brook, the hill's low ground), cdb9b274 (village),
7fea8d4c (the hill's first view; the watchtower), 7d9d3c1f (the gorge and `slot4`)
- **The gorge moved again, x 50 → x 55**: at x 50 the east face's south end (52, 776), where the bay opens, stood 37.2 m
  from the annex's corner — −1.54 m against Phase's 38.74 m; at x 55 40.36 m, **+1.62 m** (seeds 1–3). As built: west
  face x 51.8…53, z 764…816; east face x 57…58.2, z 776…816; tops 86.5; stair x 53…57, z 744…764 (68 → 78); entry
  deck z 764…770 at 78; pit x 53…57, z 770…816 at 70; far deck x 22…58.2, z 816…824 at 78; its walk x 52…61,
  z 824…852; RESUME SHRINE x 53…59, z 844…850; bay x 58.2…65, z 770…776 at 70; ramp x 61…65, z 776 → 744, 70 → 68.
  Forecourt x 14…60, z 718…744 at 68; garden x −22…49, z 744…804 at 68.
- The hill's low ground: every vertex within 41 m of the hill's tops (court, annex, far deck, its walk) ≤ 69 (pads
  kept, the gorge excepted); asserted < 70.5 within 38.7 m.
- The watchtower: x 51…55.5, z 651…655.5 on the lower terrace, top 71 (slack 0.19 m against Phase's lip at each
  distance + 0.8, within 38 m); its way up the lower terrace's roofs within 10 m (the journey coder's).
- The hill's first view: a wedge from the middle terrace (23, 64.7, 662) to the court's south edge free of trees, canes
  and standing rocks.
- `slot4` (KIT_PHASE): no crossing, no air pair; lip slack 9.0 / 3.4 / 3.32 m (seeds 1–3).
- Thickets: none (zone or canes) farther than 30 m from a path (`THICKET_REACH`, every layout).
