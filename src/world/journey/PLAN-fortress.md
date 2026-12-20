# Leg 4: the Shogun's fortress and the upper valley — a LAYOUT STUDY, r2 (nothing built until the user approves)

**r2** (the Mechanics Lead's engineering points): the forest's loop is the road itself (§ 8); the hall's seal and the slack
of every new top within reach of the hall, the pagoda and the gorge's faces (§ 5a); the last shrine before his door on both
ways (§ 6); nobody within 8 m of the parkour landing, no archer on it (§ 7); pursuers hold at the gate (§ 7, § 8); the
replay cost with what respawns (§ 6); the five stairs wall to wall (§ 5b); the terrain coder's accepted ground (§ 5, § 11).

The user, verbatim: *"We need to clean up the valley at the top of the map: 1. Its devoid of enemies near the top 2. Extend
the bamboo forrest and add more white ninjas, they should also never stop pursuing you once detected. 3. The valley ends in
such a way that you can go the edge. We should make the Shogun's shrine a proper fortress that you have to fight through in
close quarters. The fortress walls would block going up the valley further (and going off map). 4. This fortress can be
entered from the parkour platforming path, but I want to see some actual depth to the fortress design that requires some
exploring to find the path to the top, where the shogun's shrine is. 5. We should make sure we generate the valley far
enough up that you do not see its edge from the fortress shrine."*

Journey structures (layout lead for this study), with the world coder's kit answers, the enemies coder's garrison
proposal (with the Mechanics Lead) and the terrain coder's proposal, ACCEPTED as the study's ground (r2: every brown-hatched area is its).

## 0. Leg 4 as it is (main 27ed5eb, `buildJourney(1)`)

![leg 4 as built](../../../study/leg4-as-built.png)

- **The road**: 442 m from the great stair's top (22, 68, 562) to the hall's floor: the snow road and the bamboo forest
  (z 562…617, two narrows, two clearings, 31 thickets), the brook (z 617…631), the village (three terraces at 64 / 63 / 62,
  z 640…678), the climb and its landing (z 680…718, the landing at 65), the forecourt and sanmon (68, z 718…744), the
  garden (68, z 744…804) with the frozen lake, the sakura island and the pagoda, the gorge stair (68 → 78), the slot gorge
  at x 55 (the pit z 770…816), the far deck (78), the Shogun's pad (78, z 806…862) and his hall (fort 4, x −19…19, z 835…861;
  door (0, 836.25)); the Temple walk shrine (56, 78, 847).
- **Enemies**: the forest's three ambushes (9 phantoms), the watchtower archer, the landing's L2 (heavy, phantom, blade).
  **179 m of road with no enemy within 30 m**, from the forecourt (z 730) to the hall's floor. That is item 1.
- **The parkour platforming path**: the slot gorge, the wall-run chain from the entry deck (z 770) to the far deck (z 816).
  It is the only way to the hall today.
- **The edge** (item 3, the terrain coder's facts): it SHOWS from the Temple walk shrine's north-east (the river valley's
  head, 52–74 m away) and from the hall steps' north-west (the west valley's head, ≈ 100 m); the side mountains' cut at
  x ±150 forms the skyline at many bearings. Bounds z ≤ 890, the hall's back 29 m from it. A player **walks** off the map today, no jump, by
  two valleys at ground 68–69: the **river valley** east of the gorge (x 62…114, north along x ≈ 76) and a **west valley**
  (x −66…−30, from the garden north to (−60, 70, 880)). Both are reached from the village or the garden without the gorge or the hall.

## 1. The proposal in one paragraph (Variant A, recommended)

The fortress is **the approach to the Shogun's hall, not a new arena**: his hall, its doors and seal, its position and his
fight stay exactly as they are. An **outer curtain** (≈ 115 m) crosses the valley's head along z ≈ 716, from the west rim
at (−48, 716) to the terrain coder's new cliff at (66, 736), with **the existing sanmon as its main gatehouse**; behind
it, four tiers climb the hill to the hall: **W1** the outer ward (the old forecourt, 68), **W2** the garden ward (the
frozen lake, the sakura island and the pagoda kept, 68), **W3** the west terrace (73), **W4** the hall's own court (78).
The **main way** is all walking and fighting, and its obvious steps are shut: the inner gate from W1 is **barred**, the
grand stair from the garden to the hall is **collapsed**. The real way is found: **a postern behind the barracks** onto
the frozen lake, **the west stair** up to the terrace, **a stair cut into the terrace wall** to **inner gate 2**, a gap in
the court's west wall. The **parkour entry** is the slot gorge as it is: an **inner moat** crossed by the wall-run chain
into an **upper ward** (the far deck), which skips W2 and W3's fights and joins the hall's court by the doorway. **The
terrain coder's accepted ground** closes the river valley with rock (x 69…120 from z 740; the river springs from a fall at
(78, 70, 736)), closes the west valley's head (the summit carried west, x −90…−44, z 840+), carries the valley north to
z 1,050 behind a ridge at z 960–1,000 (150–190 m) so no edge shows, and moves the side crests in to x ± 125–130. **The
forest's snow road itself runs a western loop** (+ 86 m) with two more ambushes. **Shrines**: the Village shrine, a
**Gate shrine** outside the walls, a **Mid shrine** on the terrace, and the Temple walk shrine, still the resume for his
fight, with a second activate zone across his court so **both ways** arm it before his door.

![Variant A](../../../study/fortress-A.png)

![Section S1](../../../study/section-S1.png)

![Section S2](../../../study/section-S2.png)

## 2. How it uses what is there (brief a)

| What exists | Becomes |
|---|---|
| The sanmon (forecourt, z 718) | The **main gatehouse** in the outer curtain (opening 4 m, the road's width) |
| The forecourt (68, x 14…60) | **W1, the outer ward**, extended west to x −22 (a barracks yard), its north wall the first inner wall |
| The temple garden, the **frozen lake**, the **sakura island**, the **pagoda** | **W2, the garden ward**: all three kept, inside the walls; the lake is the ward's open floor, the island and the pagoda its cover |
| The slot gorge (x 55), its stair, decks, faces and spans | **The parkour entry**, unchanged: the inner moat crossed by the wall-run chain. No solid of the fortress within the gorge's proofs |
| The far deck (78) and the Temple walk shrine | **The upper ward**, where the parkour entry lands; the shrine stays the resume for his fight |
| The Shogun's pad (78) south of the hall | **W4, the inner ward**: the hall's court, his door at its north side |
| The hall, its seal, doors, braziers, fort box | **Untouched** (the world coder's rules: no new top within 30 m with less than + 1.5 m of lip slack to the roof 87.2 or the wall tops ≈ 81; `hallSealed`; the door's gate-approach rule) |

## 3. The two ways in (brief b)

**The main way** (blue on the map; walkable, every enemy ignored, no parkour needed):
Gate shrine (−6, 66, 708) → the **gatehouse** (x 24…32, z 716) → **W1**: the inner gate at (30, 745) is barred; behind the
**barracks** at the yard's west end (x −8…4, z 733…742) a **postern** in the north wall (x −3…1) opens onto **W2**, the
frozen lake's south shore → across the garden (the grand stair at x −6…6, z 798…806 is collapsed, the hall in plain view
above it) to **stair S3** (x −27…−23, z 784…800, 68 → 73) → **W3**, the west terrace (the Mid shrine at its south end) →
past the **storehouse** to **stair S4, 73 → 78**, cut into the terrace wall (x −34…−23, z 808…812) → **inner gate 2**, a 3 m
gap cut in the court's existing west wall at z 809…812 (no lintel, no new top; a heavy inside) → **W4**, the hall's court,
across the Temple walk shrine's second activate zone → **his door** (0, 836.25). About 260 m from the Gate shrine.

**The parkour entry** (orange dashed): from **W1**'s north-east corner, the gorge stair (open) → the entry deck → the
wall-run chain across the slot gorge → **the far deck**, the upper ward → the doorway (26, 820) → **W4** → his door. It
skips W2 and W3 and their fights; it costs the chain. **Neither way skips the Shogun**: both end at his door, and his hall
is sealed as today.

## 4. Depth that needs exploring (brief c), with no new mechanic

- **The obvious way is shut**: W1's inner gate is **barred** (a gate leaf solid in the opening, no gap of 0.5–1.4 m
  beside it); the garden's **grand stair is collapsed** (the world coder's broken-stair pattern without the last treads: a
  gap no jump closes, below a wall top out of reach). The hall stands in plain view above both.
- **The real way is found**: the **postern behind the barracks** (out of sight from the gate yard); the **west stair**
  along the garden's west wall; the **terrace** that loops back **above the garden** (rampart 2, 78, runs along its east
  edge overlooking W2: archers there, and the player sees where he came from); the **stair to inner gate 2** behind the
  storehouse.
- **Tiers**: W1 68 → W2 68 (beyond the rampart) → W3 73 → W4 78 → the hall. W1, W3 and W4 are close-quarters spaces of
  roughly 20–30 m with buildings breaking them into 12–20 m cells; W2 is the garden's open floor (the lake), its cover the
  island, the pagoda and the lanterns. From each tier the next goal shows: the hall's roof from W1, the hall and the
  rampart from W2, inner gate 2 from W3.

## 5. The walls seal the valley's head (brief d)

- **The outer curtain** (dark red): along z ≈ 716 from the **west rim** at (−48, 716) to the gatehouse and on to x 64, then
  north-east to **the terrain coder's new cliff at (66, 736)** (the river valley closed with rock from z 740). **About
  115 m**, with **towers every ≈ 25 m** (each under 3.73 m wide, so the long faces are broken against wall runs).
- **Its top is out of reach**: every solid is a flat-topped box (the world coder), so reach is closed by **height**: from
  the landing (65) at 10–20 m Phase's lip is 6.7 → top ≥ 65 + 6.7 + 1.5 + 0.8 = **74.0**; drawn at **≥ 80** (12 m over the
  approach). Approach ground within 3–4 m of the top anywhere must be cut or the top raised. No walk on the curtain;
  **ramparts a player walks are inner walls** (rampart 1, 74; rampart 2, 78), each 2.5 m wide with a 1 m parapet.
- **The rules every wall keeps**: + 1.5 m of lip slack to every protected top; **no chimney** (two faces 1–3.5 m apart);
  **no gap of 0.5–1.4 m**; the stairs **wall to wall** (§ 5b).
- **The back of the fortress is the mountain** (the terrain coder's accepted proposal): the ridge behind the hall (≈ 115 from
  z 868); the west valley's head closed by carrying the summit west (x −90…−44, z 840+); the river valley closed with rock
  (x 69…120 from z 740); **the valley carried north to z 1,050 behind a ridge at z 960–1,000 (150–190 m)** and the side
  crests moved in to x ± 125–130, so no edge shows from the hall's court, its roof line or the Temple walk shrine (today the
  edge is the skyline on 41 of 72 bearings from the shrine).
- **Inner wall 1 jogs round the pagoda** (z 738 west of x −8), 2.7 m from its eaves; the pagoda stays climbable to its cap
  as today (it is not a protected top) and its cap stays ≥ 50 m from the court and the far deck.

### 5a. The hall's seal and the slack of every new top (r2)

**What seals the hall today** (from the level): its walls rise to the roof slab (walls 77.4 … 86.6, the roof 86.6 … 87.2
over all of x −19…19, z 835…861); the only opening is the door gap (x −5…5) under a beam at 84 … 86.6, shut by fort 4's seal
in his fight (`hallSealed`). **The tops at ≈ 81 are the COURT's walls round the pad**, not the hall's. W4's floor (78)
stands beside the hall's walls today, and what protects the hall from it is **height**: Phase's lip from 78 within 10 m
reaches 84.7, 2.5 m under the roof (+ 1.0 over the 1.5 rule). The same protects every new top that stays low enough: **a
new top T within 38 m of the hall needs T ≤ 87.2 − 1.5 − lip(d): 79.0 within 10 m, 79.13 within 20 m, 80.46 within 38 m**
(Phase's lip 6.70 / 6.57 / 5.24). Hence two r2 changes: **rampart 2 ends at z 800** (its parapet, 79, would sit exactly at
the limit if it ran on to z 834 beside the hall), and **inner gate 2 is a gap cut in the court's existing west wall** (no
lintel, so no new top).

| New top | Height | Nearest protected top, distance | Limit | Slack over the 1.5 rule |
|---|---|---|---|---|
| W3 terrace floor (to z 830) | 73 | the hall's roof 87.2, 7.1 m | 79.0 | **+ 6.0** |
| Stair S4's top tread (cut in the wall; its cheeks are the floors) | 78 | the hall's roof, 15.3 m | 79.13 | **+ 1.13** |
| Rampart 2 walk / parapet (ends at z 800) | 78 / 79 | the hall's roof, 35.1 m | 80.46 | **+ 2.46 / + 1.46** |
| Inner gate 2 (a gap in the court wall's existing 81) | — | — | — | no new top |
| Rampart 1's parapet, east end (x 50…53, z 745) | 75 | the gorge's west face top 86.5, 17 m | 78.43 | **+ 3.43** |
| The curtain's top at its cliff end (66, 736) | ≥ 80 | the gorge's east face 86.5, 40.8 m | beyond reach | — |
| Rampart 1's parapet beside the pagoda | 75 | the pagoda is not a protected top | — | — |

**The three tightest**: stair S4's top tread **+ 1.13**, rampart 2's parapet **+ 1.46**, and the court wall's existing
posts (81.1 → the roof, held by the real motor at 0 / 60: the world coder), unchanged.

### 5b. The five stairs, wall to wall (r2; the world coder's stair rule)

Every new stair's treads meet a vertical wall (cheeks flush with the treads) or walkable ground on both sides; no post, rail
end or wall end stands in, or within 0.5 m of, terrain steeper than 50° beside it; no strip of 0.5–1.4 m.
- **S1** rampart 1's east stair (x 49…53, z 739…745, from W1): between the rampart's wall and the gorge stair's west cheek.
- **S2** rampart 1's west stair (x −10…−6, z 739…745, from the barracks yard): between the wall and the barracks' gable.
- **S3** the west stair W2 → W3 (x −27…−23, z 784…800, 68 → 73): cut into the terrace's retaining wall, the wall its cheeks.
- **S4** W3 → W4 (x −34…−23, z 808…812, 73 → 78): cut into the terrace wall, its cheeks' tops the floors.
- **S5** rampart 2's stair from W3 (x −30…−26, z 770…778): between the rampart's wall and the terrace wall.

The world coder's real-body survey (bodies dropped every 0.25 m along both sides, 16 headings, a jump, a hang let go) runs
on all five when built.

## 6. Shrines and what a death costs (brief e), r2

- **Gate shrine** at (−6, 66, 708), outside the curtain on open ground (≥ 3 m clear), 31 m from L2's fight on the landing,
  outside the forest's pursuers' reach (they hold at the gate line; a shrine is a rest). A death in the fortress no longer
  sends the player back to the village.
- **Mid shrine** at (−44, 73, 774), the west terrace's south end (on the terrain coder's terrace, x −58…−24, z 770…830).
- **Temple walk shrine** (56, 78, 847), the resume for his fight; **r2: it gains a SECOND ACTIVATE ZONE across his court in
  front of his door** (x −22…22, z 827…833; outside his fight, clear of every post), so **both ways arm it** before his
  door: the main way, entering W4 by the west gap, and the parkour entry, whose far-deck zone stays. A shrine becomes the
  resume when the player's feet are inside one of its `activateZones` outside any boss fight; the most recent one reached
  is the resume (`src/game/resume.ts`). His fight's own start (the door) does not move; a death to him resumes at
  (56, 78, 847), ≈ 45 m of walking from his door.
- **What a death costs** (the captain, from `src/game`): **road enemies never reset** (killed ones stay dead, living ones
  stay where they are); only unbeaten fort groups (a boss, his guards) come back fresh. The fortress garrison is road, so a
  death inside replays only **the walk back from the last shrine past the cleared wards**: from the Gate shrine to his door
  ≈ 260 m (≈ 1 minute at a run); from the Mid shrine ≈ 110 m; from the Temple walk shrine ≈ 45 m.

## 7. Enemies: places only (brief f)

Marked on the map as dashed circles; **the enemies coder's proposal is with the Mechanics Lead** (U1–U4 in the upper
valley, 9 enemies; G1–G6 in the fortress, 15). The places it needs from this plan:

| Place | Floor (box, height) | Ways in / out | Cover | Posts |
|---|---|---|---|---|
| Upper valley | the village and the climb | the road | houses, the landing's kerbs | U1 village, U2 at the sanmon, L2 stays |
| Gatehouse | x 24…32, z 716…722 (68) | the road; W1 | the gate's posts | G1: a heavy in the gate (≥ 5 m of floor inside), an archer on its gallery |
| W1 outer ward | x −22…53, z 719…744 (68) | the gatehouse; the postern; the gorge stair | barracks (x −8…4, z 733…742), guardhouse (x 34…40, z 725…733) | G2: 3 blades |
| Inner wall 1, rampart | z 744…747, x −8…53, top 74, walk 2.5 m | stairs at its ends | parapet | archers above W1 |
| W2 garden ward | x −22…38, z 748…804 (68; ice 67.7) | the postern; the west stair | island, pagoda, lanterns | G3: a group by the lake |
| W3 west terrace | x −58…−24, z 770…830 (73; the terrain coder's terrace) | the west stair; stair S4 to inner gate 2 | storehouse (x −52…−40, z 790…800) | G4: 2 blades + a phantom; nobody within 15 m of the Mid shrine |
| Rampart 2 | x −26…−22, z 770…800, top 78 (r2: ends at z 800) | from W3 | parapet | archers over W2 |
| Inner gate 2 | a gap in the court's west wall, x −22, z 809…812 (opening 3 m, no lintel) | W3 → W4 by stair S4 | the wall's ends | G5 / F5: a heavy ≥ 5 m inside |
| W4 inner ward | x −22…22, z 806…835 (78) | inner gate 2; the doorway | braziers (the hall's) | G6: 2 archers on the court's wall tops + 2 blades; nobody in the hall or on his door line |
| Upper ward | x 22…60, z 816…860 (78) | the far deck (parkour) | the annex | F6 (r2): 2 blades, at the doorway (30, 78, 821) and in the annex (27, 78, 811); **nobody within 8 m of the landing** (x 53…55, z ≈ 819); **no archer** able to shoot a player on the wall-run chain or near its landing |

Every fight ground keeps `fightGround`'s grade (≤ 1 : 6); in each ward **no more than five enemies can reach or shoot the
player at once** (groups ≥ 28 m apart or walled off; a group presses with 2 melee + 1 thrower).

**The enemies coder's garrison proposal for Variant A** (on the map; one group per ward, archers + throwers ≤ 2 per ward,
a heavy at each gate with ≥ 5 m behind him, 15 m clear round each shrine, nobody on his door line):

| Group (space) | Who | Most at once |
|---|---|---|
| F1 (gatehouse + W1) | a heavy just inside the gate (28, 68, 724); 3 blades (posts by the guardhouse and the barracks, a patrol across the yard); 2 archers on rampart 1 at its stair ends | 4 |
| F3 (W2 garden) | 2 blades (the island, the west stair's foot), a phantom by the postern, an archer on rampart 2 (−24, 78, 790) | 4 |
| F4 (W3 terrace) | 3 blades by the storehouse and the gate stair's foot, ≥ 15 m from the Mid shrine | 3 |
| F5 (W4, the hall's court) | a heavy ≥ 5 m inside inner gate 2 (r2: the gate moved to z 809…812, ≈ (−16, 78, 811)), 2 blades clear of the braziers, the door line and the shrine's zone, 2 archers on the court's walls (the west one north of the gap, ≈ (−21.7, 81, 826)) | 4 |
| F6 (upper ward, the parkour arrival) | r2: 2 blades, at the doorway (30, 78, 821) and in the annex (27, 78, 811); no archer; nobody within 8 m of the landing | 2 |
| U1 (the village, before the gate) | 3 blades + the watchtower archer moved into their group | — |

**PURSUIT STOPS AT THE GATE** (r2): the white assassins will pursue without giving up (the boss coder's rule to come);
pursuers from the forest **hold at the outer curtain's gate line and never enter a ward** (or the one-group-per-ward cap
breaks), and the Gate shrine's clear ground lies outside their reach (a shrine is a rest).

**23 new enemies; the journey goes from 66 to 89.** The main way meets F1 → F3 → F4 → F5; the parkour entry meets F6 → F5
(it skips 13 enemies, never the hall's court). Walls separate the wards, so a shout never wakes the next one.

## 8. The forest extended (brief g), r2

**Option (i), recommended: THE SNOW ROAD ITSELF RUNS THE LOOP.** From the second narrows' end (−8, 610) the road goes west
through clearing 2 (−14, 609), out along z ≈ 606–608 to a bench at the loop's west turn (−54, 614) and back east along
z ≈ 626–628 to the brook bridge (1, 617): (−8, 610) → (−14, 609) → (−30, 608) → (−46, 606) → (−54, 614) → (−46, 626) →
(−28, 628) → (−12, 624) → (1, 617). **The old short stretch** ((−8, 610) → (−12, 616) → (1, 617), 26 m) **is closed wall
to wall**: a bamboo palisade (solid, sheer, ≥ 2.5 m, no step, no gap) under the canes, not a way over. **The forest's road
grows from 135 m to 221 m** (+ 86 m) from the great stair's top to the bridge. The terrain coder's ground for it: **a bench
cut at x −60…−44 and the ditch at x −38 filled.**

**Five ambushes on the one road** (`forest.sizes` [3, 3, 3, 3, 3], 15 phantoms; ≥ 25.5 m of road apart): F1 at the first
bend (road ≈ 43 m, as today); F2 at clearing 1 (≈ 86 m, as today); **F3 at clearing 2** (≈ 118 m; its hides move off the
loop's outbound road, south and west of the clearing); **F4 at the loop's west turn** (≈ 150 m; its fight square on the
bench, **clearing 3** at (−54, 614)); **F5 on the return leg** (≈ 185 m, near (−40, 627); 38 m from the Village shrine,
≥ 30.5). Spacing 43 / 32 / 32 / 35 m.

**Option (ii)**: r1's side loop (dotted on the map). The short road stays, so F4 and F5 can be skipped. Not recommended.

**The white assassins' new rule** (they never give up once they have seen him) is the boss coder's: a pursuing group may
follow him along the road, and with five ambushes on one road a running player can drag several groups behind him. **They
hold at the outer curtain's gate line** (§ 7) and never pass the Gate shrine's clear ground; the enemies coder's "no more
than five at once" must hold with pursuit along the forest road.

## 9. Budgets and what breaks (brief h)

**Its own module**: `journeyFortress(ctx)`, applied after leg 4 in `buildJourney` (the world coder's answer). Its solids
are tagged leg 4 and appended after everything built, so nothing on main renumbers. **Today's layout stays identical**
(journey only).

| Leg 4, seed 1 | Now | Variant A adds | After | Cap |
|---|---|---|---|---|
| Solids | 248 | ≈ 200 (curtain ≈ 16 boxes + 5 towers (≈ 115 m), gatehouse 6, inner walls + ramparts ≈ 24, barracks / guardhouse / storehouse ≈ 18, stairs ≈ 70 treads, the collapsed stair 6, the barred gate 1, terrace walls ≈ 8, cover ≈ 30) | ≈ 450 | 1,300 |
| Zones | 129 | ≈ 15 (forest thickets ≈ 12, wards ≈ 3) | ≈ 144 | 160 |
| Decor | 5,223 | ≈ 750 (forest canes ≈ 500, fortress dressing ≈ 250) | ≈ 5,970 | 7,500 |
| Journey decor | 21,806 | ≈ 750 | **≈ 22,560** | **22,000: over** |

**The journey's decor cap is the one that breaks**: the forest's canes alone take it over. **An open item for the perf
coder, measured with the build** (the lead). **Zones are tight** (≈ 144 of 160; Variant B ≈ 150).

**Tests, walks and proofs touched**:
- leg 4's road (`checks.road`): the forest loop and the new main way. The road drive, the forest's placement
  (sizes, spacing) and the boss coder's bot walk on seeds 1–20 all measured again.
- `journeyWalk`: start → the hall still crosses by the gorge; **a new walker** for the main way (enemies ignored)
  from the Gate shrine to his door.
- `finished.default` / `journeyProblems`: **new rules** for the curtain (top out of reach, no chimney, no gap, towers
  < 3.73 m), the barred gate and the collapsed stair (no way through), the postern, the stairs (the world coder's wedge
  test), the new shrines.
- **Untouched**: the gorge and every gorge proof, the lake and the pagoda's tests (the pagoda's eaves vs inner wall 1
  measured again), the watchtower margin, the hall (`hallSealed`, his door's gate-approach rule).
- **Measured again by others**: the movement coder's wall-run and lip rows on the curtain and the ramparts; the world
  coder's containment closure with the new walls; the enemies coder's "five at once" per ward; the boss coder's Shogun
  approach (his hall unchanged, but G6 stands in his court).

## 10. Options for the user (brief i)

| Choice | Variant A (recommended) | Variant B |
|---|---|---|
| How big | Compact: the curtain at z 716 (the sanmon), four tiers | Larger: the curtain at z 690, the climb and its landing inside as a **barbican** (W0) |
| The river valley | **Closed with rock by the terrain** (accepted: x 69…120 from z 740); the curtain ties into the cliff at (66, 736) | **Walled**: the curtain runs to the east rim (x ≈ 122) with a **barred water gate** over the river; the valley inside becomes a closed **east ward** |
| The lake | Inside (W2) | Inside (W2) |
| Parkour entries | One: the slot gorge | Two: the gorge, and **a kick pair up the west terrace wall** from the garden |
| The forest's loop | **(i) the snow road runs it** (the old stretch closed; recommended) | (ii) a side loop (skippable) |
| The gorge | Stays where it is | Stays where it is |
| Cost | ≈ 200 solids, ≈ 140 m of curtain | ≈ 330 solids, ≈ 200 m of curtain and a water gate; longer to build and to measure |

![Variant B](../../../study/fortress-B.png)

**Recommendation: Variant A**, with the option of B's second parkour entry (the kick pair up the west terrace wall) if the
user wants two. A is smaller, keeps the landing's fight outside, and puts the sealing where the terrain already rises.

## 11. Open, before anything is built

- **The terrain coder's proposal: ACCEPTED as the study's ground** (r2; folded into § 1, § 5, § 8 and the maps): the valley
  carried north to z 1,050 behind a ridge at z 960–1,000; the side crests at x ± 125–130; the river valley closed with rock
  (x 69…120 from z 740, the river from a fall at (78, 70, 736)); the west valley's head closed (the summit carried west,
  x −90…−44, z 840+); the curtain ≈ 115 m from (−48, 716) to (66, 736); the west terrace at 73 (x −58…−24, z 770…830) its
  ground to grade; the forest's bench cut (x −60…−44) and the ditch at x −38 filled.
- **The world coder's stair rule and real-body survey** (landing on `rn/world-stair-wedge`): applied to S1–S5 (§ 5b).
- **The enemies coder's garrison** (§ 7): r2 moves F6 (2 blades, nobody within 8 m of the landing) and F5's heavy and west
  archer for the moved inner gate 2.
- **The journey's decor cap**: open for the perf coder, measured with the build.
- **The user's choice**: Variant A or B, and the forest's option (i) or (ii).
