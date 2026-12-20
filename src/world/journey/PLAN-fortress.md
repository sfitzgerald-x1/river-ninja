# Leg 4: the Shogun's fortress and the upper valley — a LAYOUT STUDY (nothing built until the user approves)

The user, verbatim: *"We need to clean up the valley at the top of the map: 1. Its devoid of enemies near the top 2. Extend
the bamboo forrest and add more white ninjas, they should also never stop pursuing you once detected. 3. The valley ends in
such a way that you can go the edge. We should make the Shogun's shrine a proper fortress that you have to fight through in
close quarters. The fortress walls would block going up the valley further (and going off map). 4. This fortress can be
entered from the parkour platforming path, but I want to see some actual depth to the fortress design that requires some
exploring to find the path to the top, where the shogun's shrine is. 5. We should make sure we generate the valley far
enough up that you do not see its edge from the fortress shrine."*

Journey structures (layout lead for this study), with the world coder's kit answers, the enemies coder's garrison
proposal (with the Mechanics Lead) and the terrain coder's answers (pending: its view decides every brown-hatched area).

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
fight stay exactly as they are. An **outer curtain** crosses the valley's head along z ≈ 716, from the west rim to the
gorge's east side, with **the existing sanmon as its main gatehouse**; behind it, four tiers climb the hill to the hall:
**W1** the outer ward (the old forecourt, 68), **W2** the garden ward (the frozen lake, the sakura island and the pagoda
kept, 68), **W3** a new west terrace (73), **W4** the hall's own court (78). The **main way** is all walking and fighting,
and its obvious steps are shut: the inner gate from W1 is **barred**, the grand stair from the garden to the hall is
**collapsed**. The real way is found: **a postern behind the barracks** onto the frozen lake, **the west stair** up to
the terrace, **a stair to inner gate 2** onto the hall's court. The **parkour entry** is the slot gorge as it is: an
**inner moat** crossed by the wall-run chain into an **upper ward** (the far deck), which skips W2 and W3's fights and
joins the hall's court by the doorway. The **terrain coder** ends the river valley in a cliff, closes the valley's head
rim to rim and extends the map north so no edge shows from the hall. The forest grows a western loop with two more
ambushes. **Three shrines**: the Village shrine, a **Gate shrine** outside the walls, a **Mid shrine** at the west
terrace; the Temple walk shrine stays the resume for his fight.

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
above it) to the **west stair** (x −27…−23, z 784…800, 68 → 73) → **W3**, the west terrace (the Mid shrine at its south
end) → past the **storehouse** to the **stair 73 → 78** (x −31…−27, z 808…822) → **inner gate 2** (x −25…−21, z 820…826, a
heavy) → **W4**, the hall's court → **his door** (0, 836.25). About 260 m from the Gate shrine.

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

- **The outer curtain** (dark red): along z ≈ 716 from the **west rim** (x ≈ −46, where the ground stands at 78 and rises
  to 93 by x −50) to x 64, then north along x 64 to the river cliff the terrain coder is asked for (z ≈ 742). About 140 m,
  with **towers every ≈ 25 m** (each under 3.73 m wide, so the long faces are broken against wall runs).
- **Its top is out of reach**: every solid is a flat-topped box (the world coder), so reach is closed by **height**: from
  the landing (65) at 10–20 m Phase's lip is 6.7 → top ≥ 65 + 6.7 + 1.5 + 0.8 = **74.0**; drawn at **≥ 80** (12 m over the
  approach). The approach ground within 3–4 m of the top anywhere must be cut or the top raised. No walk on the curtain;
  **ramparts a player walks are inner walls** (inner wall 1, 74; rampart 2, 78), each 2.5 m wide with a 1 m parapet.
- **The rules every wall keeps** (the lead's and the world coder's): + 1.5 m of lip slack to every protected top; **no
  chimney** (two faces 1–3.5 m apart); **no gap of 0.5–1.4 m**; **no wedge beside a stair** (the world coder's new stair rule
  and test: walkable ground or a flush cheek beside every tread run, posts ≥ 0.75 m inside a tread edge; its test name
  comes when it lands).
- **The back of the fortress is the mountain**: the ridge behind the hall (≈ 115 from z 868) carried rim to rim by the
  terrain coder (the west valley closed above z 834, the river valley ended at z ≈ 742), and **the map extended north to
  z ≈ 1080** so no edge shows from the hall's court, its roof line or the Temple walk shrine (item 5).
- **Inner wall 1 jogs round the pagoda** (z 738 west of x −8): it then stands 2.7 m from the pagoda's eaves; the pagoda
  stays climbable to its cap as today, and its top must stay out of reach of every protected top (it is 50.7 m from the
  court today; unchanged).

## 6. Shrines (brief e)

- **Gate shrine** at (−6, 66, 708), outside the curtain on open ground (≥ 3 m clear), 31 m from L2's fight on the landing.
  A death in the fortress no longer sends the player back to the village.
- **Mid shrine** at (−44, 73, 764), the west terrace's south end: the main way from the Gate shrine is ≈ 260 m with five
  fights (≈ 4–5 minutes); with the Mid shrine no death costs more than ≈ 2.5 minutes of replay.
- **Temple walk shrine** (56, 78, 847) unchanged: the resume for his fight (reached from W4 across the plateau, or straight
  from the parkour entry).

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
| W3 west terrace | x −56…−24, z 760…834 (73) | the west stair; the stair to inner gate 2 | storehouse (x −52…−40, z 790…800) | G4: 2 blades + a phantom; nobody within 15 m of the Mid shrine |
| Rampart 2 | x −26…−22, z 760…834, top 78 | from W3 | parapet | archers over W2 |
| Inner gate 2 | x −25…−21, z 820…826 (opening 3 m) | W3 → W4 | the gate | G5: a heavy |
| W4 inner ward | x −22…22, z 806…835 (78) | inner gate 2; the doorway | braziers (the hall's) | G6: 2 archers on the court's wall tops + 2 blades; nobody in the hall or on his door line |
| Upper ward | x 22…60, z 816…860 (78) | the far deck (parkour) | the far deck's rock | U4 / G3: a blade + an archer where the parkour route lands |

Every fight ground keeps `fightGround`'s grade (≤ 1 : 6); in each ward **no more than five enemies can reach or shoot the
player at once** (groups ≥ 28 m apart or walled off; a group presses with 2 melee + 1 thrower).

**The enemies coder's garrison proposal for Variant A** (on the map; one group per ward, archers + throwers ≤ 2 per ward,
a heavy at each gate with ≥ 5 m behind him, 15 m clear round each shrine, nobody on his door line):

| Group (space) | Who | Most at once |
|---|---|---|
| F1 (gatehouse + W1) | a heavy just inside the gate (28, 68, 724); 3 blades (posts by the guardhouse and the barracks, a patrol across the yard); 2 archers on rampart 1 at its stair ends | 4 |
| F3 (W2 garden) | 2 blades (the island, the west stair's foot), a phantom by the postern, an archer on rampart 2 (−24, 78, 790) | 4 |
| F4 (W3 terrace) | 3 blades by the storehouse and the gate stair's foot, ≥ 15 m from the Mid shrine | 3 |
| F5 (W4, the hall's court) | a heavy ≥ 5 m inside inner gate 2, 2 blades clear of the braziers and the door line, 2 archers on the court's temple walls | 4 |
| F6 (upper ward, the parkour arrival) | a blade at the doorway, an archer behind the annex | 2 |
| U1 (the village, before the gate) | 3 blades + the watchtower archer moved into their group | — |

**23 new enemies; the journey goes from 66 to 89.** The main way meets F1 → F3 → F4 → F5; the parkour entry meets F6 → F5
(it skips 13 enemies, never the hall's court). Walls separate the wards, so a shout never wakes the next one.

## 8. The forest extended (brief g)

- **A western loop**: from the first narrows' end (−18, 578) west through the hollow (ground 61–71, x −56…−26, z 566…628)
  and back to the second narrows (−8, 610): **≈ 90 m more road**, bamboo wall to wall, its thickets sized to the groves.
  The terrain coder re-grades the loop's line (asked).
- **Two more ambushes**: F4 near (−44, 578) and F5 near (−46, 612), 3 phantoms each; `forest.sizes` [3, 3, 3, 2] →
  **[3, 3, 3, 3, 3]** (15 phantoms), spacing 25.5 m as now.
- **The white assassins' new rule** (they never give up once they have seen him) is the boss coder's. Note for it: a
  pursuing group may follow him along the road, and with five ambushes a running player could drag several groups along.
  The enemies coder's "no more than five at once" must hold with pursuit.

## 9. Budgets and what breaks (brief h)

**Its own module**: `journeyFortress(ctx)`, applied after leg 4 in `buildJourney` (the world coder's answer). Its solids
are tagged leg 4 and appended after everything built, so nothing on main renumbers. **Today's layout stays identical**
(journey only).

| Leg 4, seed 1 | Now | Variant A adds | After | Cap |
|---|---|---|---|---|
| Solids | 248 | ≈ 200 (curtain ≈ 20 boxes + 6 towers, gatehouse 6, inner walls + ramparts ≈ 24, barracks / guardhouse / storehouse ≈ 18, stairs ≈ 70 treads, the collapsed stair 6, the barred gate 1, terrace walls ≈ 8, cover ≈ 30) | ≈ 450 | 1,300 |
| Zones | 129 | ≈ 15 (forest thickets ≈ 12, wards ≈ 3) | ≈ 144 | 160 |
| Decor | 5,223 | ≈ 750 (forest canes ≈ 500, fortress dressing ≈ 250) | ≈ 5,970 | 7,500 |
| Journey decor | 21,806 | ≈ 750 | **≈ 22,560** | **22,000: over** |

**The journey's decor cap is the one that breaks**: the forest's canes alone take it over. Either the perf coder raises it
or decor is thinned elsewhere (World Art). **Zones are tight** (≈ 144 of 160; Variant B ≈ 150).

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
| The river valley | **The terrain ends it in a cliff** at z ≈ 742; the curtain ties into rock | **Walled**: the curtain runs to the east rim (x ≈ 122) with a **barred water gate** over the river; the valley inside becomes a closed **east ward** |
| The lake | Inside (W2) | Inside (W2) |
| Parkour entries | One: the slot gorge | Two: the gorge, and **a kick pair up the west terrace wall** from the garden |
| The gorge | Stays where it is | Stays where it is |
| Cost | ≈ 200 solids, ≈ 140 m of curtain | ≈ 330 solids, ≈ 200 m of curtain and a water gate; longer to build and to measure |

![Variant B](../../../study/fortress-B.png)

**Recommendation: Variant A**, with the option of B's second parkour entry (the kick pair up the west terrace wall) if the
user wants two. A is smaller, keeps the landing's fight outside, and puts the sealing where the terrain already rises.

## 11. Open, before anything is built

- **The terrain coder's answers** (asked): the river cliff at z ≈ 742, the valley's head closed and the map extended north
  (z ≈ 1080), the west rim rock for the curtain's end, the west terrace at 73 (its ground or my fill), and the forest
  loop's re-grade.
- **The world coder's stair rule and test** (being written), and its fortress-kit pieces (the barred gate, the broken stair).
- **The enemies coder's garrison**: proposed (section 7); its checks answered (the island and the west stair's foot are
  standable, rampart 2 sees the garden; the plateau archer moves behind the annex).
- **The journey's decor cap** (section 9).
- **The user's choice** of Variant A or B.
