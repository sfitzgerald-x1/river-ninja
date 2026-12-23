# Journey leg 3 — structures plan (short, for the lead's go)

Frame: +Y up, **−X is EAST**. On the terrain coder's leg 3 ground (`rn/terrain` 4eff9fa / 67f8011, merged on `rn/journey`
423beb5): `LEG3_ROAD` (≈ 414 m), `LEG3_STOPS`, `LEG3_RIVER`, `LEG3_STREAM`. The slot gorge per the lead's ground plan
(the terrain coder is building it; I take its constants when they land).

## Measured ground (seed 1)
| | value |
|---|---|
| leg 3 relief + planting | **730 solids** (614 trunks, 97 rock, 14 runnable, 4 stones, 1 seal), **8 zones**, **6,321 decor** (trees ≈ 650) |
| my headroom | **≈ 570 solids**, **≈ 150 zones**, **≈ 1,180 decor** |
| gate clearing | 14 × 14 m flat 41.5 (x 20…34, z 304…318) |
| waystation shelf | flat 43.5, x 30…62, z 366…394; the road (46, 364) → (58, 392) runs up its west half |
| switchback 2 | flat 47.7–47.9 from z 408 to 420 (x 20…52): a full 12 × 12 m fight ground round the 8 × 8 landing |
| runnable slabs | x 24…44, z 406.3…408.4 (top 47.9) and x 26…46, z 420.3…422.4 (top 51.0): each a band's face, 20 m |
| terrace | flat 54.5, x 30…62, z 472…484; the bowl walk (14, 450) → (36, 476) at 54.5 |
| A3 (world coder) | keep-out x 28.1…63.9, z 487.1…523.3; gate x 39…43 at z 489; the stair's last treads only within x 39…43 |

## Layout, south → north
- **The thousand gates (s 0–96)**: a TORII TUNNEL on a 2.6 m `stone` path. World Art: one `torii` decor tagged `tunnel`
  per gate (scale 1: posts ±2.09, Ø 0.46, 4.76 m), one `torii-post` cylinder per post (no invisible wall in the 1.14 m
  gaps); the 1–2 draws are World Art's rendering task (asked). A gate every **1.6 m**; lanterns (`stoneLantern`) on the
  verges every 8 m. **Containment**: a post top is a standable surface — no gate where `containD` ≤ 30 m unless the A2
  line's top (41) is ≥ 8.2 m above the post's top; the first gates near the A2 exit therefore start where that holds
  (≈ z 270; the tunnel then runs ≈ 60 m to the clearing and 10 m past it: ≈ 44 gates, 88 posts).
- **The gate clearing** (27, 311): open, the first PHANTOM's fight ground (12 × 12 inside the 14 × 14).
- **The crossing**: a plank `bridge` deck over the side stream where the road is wet (derived, as leg 2's; ≈ 4 × 7 m);
  **stepping stones** 4 m downstream (west, +x) as the optional line (5 stones, the same rules as the ford's).
- **The waystation** (shelf 43.5), World Art's hamlet kit:
  | building | tag | W × D × H | centre | door | solids |
  |---|---|---|---|---|---|
  | tea house | teahouse | 12 × 8 × 3.7 | (38, 377) | +x (the road) | 7 |
  | storehouse | storehouse | 7 × 6 × 4.2 | (38, 391) | +x (marker) | 6 |
  | cottage A | farm-thatch | 8 × 6 × 3.65 | (56, 369) | −x | 7 |
  | cottage B | farm-tile | 7 × 6 × 3.65 | (59.2, 376) | −x | 7 |
  | well, entry torii (2 posts), garden fence | | | well (44, 372); torii over the road at (46.5, 366) | | 1 + 2 + 2 |
  - **Kitchen garden**: x 35…41, z 366…370 behind the tea house — tall-grass rows (`grass` zone + `grass` decor tagged
    `tall`; World Art has no garden kit), a low fence: cover for a sneak to the tea house's back wall.
  - **Roof line** tea house → storehouse: bodies 4 m apart (the tea house's north wall to the storehouse: a kick-away of
    4 m ≤ 5.5; eaves 2.3 m apart, also a plain jump); the archer on the storehouse ridge (the payoff).
  - **The village shrine** by the torii, on the road just before it: (43.5, 361) (≤ 2.5 m from the road's edge; the
    terrain's level 4 × 4 spot there — I confirm it on the ground or ask for it). **Quiet**: every village enemy ≥ 30 m
    away (the archer 31 m, the patrol 31.7 m, the seated one 33.5 m) — so the squad keeps to the shelf's north end.
- **The switchbacks**: wall-run cues (`routeMarker` `banner`, inward, 5 cm off) on both runnable slabs at their kick
  points, each slab a declared OPTIONAL route (`ParkourRoute` kind `shortcut`, the climber's line wanted).
- **The ravine: THE SLOT GORGE** (the lead's ground plan; the terrain coder's constants when they land):
  - faces: my `run-rock` boxes, **EAST face** runnable side at x 12.4 (box x 11.0…12.4), z 428…471; **WEST face**
    runnable side at x 15.6 (box 15.6…17.0), z 440…471; tops **≥ 59** (≥ 8 m over the entry deck 51); down to the pit
    floor 46; no pilaster, ledge, sill or inside corner on either run line; both end AT the far deck (z 470).
  - the entry deck z 428…434 at 51 (2 m lead-in and more on the east face before the lip at 434); the pit z 434…470, floor
    46, dry, with the terrain's walk back out of its first 6 m on the west side; the far deck z 470…475 at 51.5.
  - cues: `banner` routeMarkers on BOTH faces at the kick points, alternating: east face at the run's start (z 435),
    the first kick (z ≈ 446) on the east face, the second kick (z ≈ 458) on the west face, the landing run's end on the
    east face (z ≈ 468).
  - nothing standable on or beside the faces within reach: the faces' tops ≥ 59 are 8 m over the deck (no mantle: 6.65 cap);
    no solid of mine within 4 m of either face's outer side above 51 − 1.
  - **THE LESSON** (before the gorge, optional): a SHORT slot on switchback 3's north edge near its west end — two
    `run-rock` faces 3.2 m apart along x, 11 m long (2 m lead-in, a 7 m dip, 2 m run-out), tops 51 + 3.9, over a dip
    2 m deep (the terrain coder cuts it; dry, a ramp out) — one run, ONE kick across, land on the far rim. Signposted
    by banners on both faces at the kick point and a `flags` marker over the dip, set beside the road so it is seen
    on the walk to the gorge's deck; a failed try drops 2 m and walks out.
- **The terrace**: **the leg's resume shrine** after the gorge on the bowl walk at **(26.5, 468)** (level 54.5; 25.6 m
  from A3's gate, the Ronin and his phantoms ≥ 30 m off); the shrine stairs (41, 54.5, 484) → (41, 52, 489): 14 treads
  descending, 4 m wide (x 39…43: within the gate's x as the world coder allows).

## Enemies (proposal)
| group | where | members | set-up |
|---|---|---|---|
| K1 | the gate clearing (27, 311), s ≈ 79 | **phantom × 1, alone** | the first phantom: met alone on flat ground, seen from the tunnel 20–30 m before (through the gates) |
| K2 | the waystation's north end, s ≈ 165–175 | archer × 1 (storehouse ridge, watching the entry and the road north), blade × 2 (a patrol (50, 392) ↔ (58, 393); one seated at a fire (44, 394.5)) | stealth: the garden's grass, the roof line, the patrol to read; fight ground 12 × 12 at (50, 386) |
| K3 | the switchback landing (36, 414), s ≈ 265 | blade × 2 hidden on switchback 3 above (ambush; the trigger on the landing, r 3), an archer standing on switchback 3 (the bait, visible from switchback 2), **phantom × 1** (the first mixed group) | the fair-ambush rules of leg 2: the hides ahead on the road and ≥ 6 m from every point of the trigger |

No heavy. Group spacing ≥ 25 m of road (K1 → K2 ≈ 86 m, K2 → K3 ≈ 90 m). Nothing within reach of the gorge or the
terrace shrine.

## Solids against the ≈ 570
| structure | solids |
|---|---|
| torii tunnel (≈ 44 gates × 2 posts) | 88 |
| crossing (deck + 5 stones) | 6 |
| waystation (4 buildings + well + torii + garden fence) | 32 |
| slot gorge (2 faces) + the lesson slot (2 faces) | 4 |
| shrine stairs (14 treads) | 14 |
| **total** | **≈ 144** (≈ 425 to spare) |
Decor ≈ +150 (44 gate torii, 25 lanterns, banners, grass, markers) − the clears; zones ≈ +6.

## Tests (as leg 2's, plus the gorge)
`journeyProblems` on leg 3 (seeds 1–3, every leg 2 rule) + the GORGE rules: two straight vertical runnable boxes,
parallel, 2.6–4.0 m apart (`WALL_RUN_DESIGN.required.slotGorge`), pit 32–43 m, far deck 0–1 m higher, decks ≥ 4 m deep,
tops ≥ entry + 8, entry lead-in ≥ 2 m, nothing on the run lines, the faces end at the far deck, the pit dry, nothing
standable beside the faces; + mutations. Drives: the road with `driveRoute` (both shrines in order); the gorge with
movement's `slotChain` (2 exchanges) **5 of 5 jittered**; `longJump` **0 of 30** and one-wall `wallRun` + kit **0 of 30**
across it; the lesson slot with `slotChain` (1 exchange) 5 of 5; the pit's walk back.

## What I need
- **Terrain coder**: the gorge's constants (faces' lines, decks, pit, walk back); the lesson slot's 2 m dip on
  switchback 3 (≈ x 22…33 along x, z 429…433); the 4 × 4 spot at (43.5, 361) and the 6 × 6 at (26.5, 468) confirmed.
- **World Art**: the tunnel's instancing (asked: yes, `torii` tagged `tunnel`, one post cylinder per post; the draw
  batching is its task).
- **Movement**: `rn/movement-kits` 66d4708 (wallRun, slotChain) on main — until then I cherry-pick it in a scratch tree.
- **You**: the roster; the terrace shrine's spot (26.5, 468) — ≥ 25 m from A3's gate as for A2 — instead of on the
  terrace proper (z 472…484 is all within 25 m of the gate).
