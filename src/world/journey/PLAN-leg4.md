# Journey leg 4 — structures plan (no build)

> **APPROVED by the lead (2026-12-19, on b538d67), with rulings** — build when leg 4's ground exists:
> 1. **Roster: Option B** — L1 at the bamboo clearing (2 phantoms + 1 archer in the hunter's blind), the watchtower archer
>    alone, L2 on the climb's landing (1 heavy + 1 phantom + 1 blade); nothing in the forecourt, nothing after the gorge.
>    Conditions as leg 3: L1's phantoms visible ≥ 1.0 s before they can strike; the blind archer reached by a route ending
>    within 15 m; the tower archer by the roof line only; L2's ground kerbed. Today's group 8 (below the Shogun) does not
>    exist on the journey (told the world coder).
> 2. **The 40 m rule is for ENEMIES, from the protected side:** A4's court walls and the far deck. **New: no group's fight
>    ground or patrol within 30 m of the gorge's stair, entry deck or way-back ramp** (the gorge is attempted in peace).
>    The retaining wall and the faces count for structures through the `KIT_PHASE` perch rules. **A4 has no ward** (the
>    hall is sealed by its doors): §5's line is the court's wall line; the shrine's 25 m is from the doorway.
> 3. **Village: 4 houses + the watchtower.**
> 4. **Forecourt:** the sanmon to the south gate at z 718; the cliff + vine dropped; the gate archer's platform dropped. **The
>    pagoda** stays as the garden's landmark WITH a collider; the `KIT_PHASE` perch rule places it (top ≈ court + 6 m → air
>    reach ≈ 40 m): **≥ 50 m from the court, the annex and the far deck, its roofs non-standable or out of lip reach from
>    the garden** — else it stands outside the garden as unreachable distant scenery.
> 5. **Phase drivers:** the movement coder's test-only pick is scheduled before leg 4's ground is finished.
> **THE WATCHTOWER (settled 11:39, the lead's preference 1 — moved, not raised):** World Art's 4.5 × 4.5 m bell-tower straight
> on the lower terrace (62) at the terrain coder's spot **x 51…55.5, z 651…655.5** (`LEG4_JOURNEY.village.tower`; my first
> spot at x 46…50.5, z 645…649.5 fell 0.93 m inside Phase's lip from the forest floor), a 7.2 m body + five 0.38 m courses:
> the archer on the top course at **71.1**. Every ground within 38 m is ≥ 0.86 m beyond Phase's lip + 0.8 (worst: the
> brook's floor at (48, 626), 63.67). The way up: the lodging (2 m off, ridge ≈ 68.2) on the roof line teahouse → lodging →
> tower. No 14 m post; no 68.5 roof cap needed.
> 6. **Assert per seed:** the pit → far deck margin (8 m vs lip 6.70: 1.3 m); the entry deck and the stair's top against
>    the annex and the court with the air table (the terrain states 40.2 m against 38.7 m).

The lead's brief (2026-12-19, request 7dc60ab9), on **the terrain coder's approved leg 4 frame** (its
`src/poc/terrain/PLAN-leg4.md`, landing with its first leg 4 commit; the lead moved the gorge to x 50). Absolute journey
coordinates. Everything reads from the terrain's constants when they exist; where a pad's exact numbers come with a later
terrain step (the village, the watchtower), the rule is stated and the numbers follow.

**Frame.** A4's pad x −22…22, z 806…862, floor **78** (Z0 = 806); annex x 22…30, z 806…816; **the doorway at
(26, 78, 820)**. Start: A3's exit and the great stair to **(22, 68, 562)**, A3's seal at z 538–544 (held fixed).

**The kit on this leg is Phase** (`kitForLeg(4) = KIT_PHASE`, measured on my branch):

| distance (m) | 0–10 | 12 | 15–20 | 25–38 | 40 |
|---|---|---|---|---|---|
| lip reach (rise grabbed) | 6.70 | 6.69 | 6.57 | **5.24** | — |

Air reach (to a solid): 34.99 m level, 37.91 m at −4, 40.83 m at −8; base kit 24.45 m level. **Every top I build stands
below `protected − lip(d)` for each protected surface within 38 m** (§7): the court and annex at 78, the far deck and its
extension at 78, the gorge faces' tops at 86.5.

---

## 1. The road, beat by beat (south → north)

| beat | where | what I build |
|---|---|---|
| **Snow road + bamboo forest** | z 562 → 640, road 68 → 65 | Snow lanterns every ≈ 25 m (`stoneLantern`), a snow torii where the road leaves the great stair (≈ z 568), a roadside jizō shrine (decor). The **12 × 12 clearing** x −2…10, z 594…606: fallen-cane cover on its edges, L1's fight ground (§6). |
| **The brook** | z ≈ 624, ≤ 0.3 m deep | A **plank bridge** (one axis-aligned deck, dry bearings) and the **stepping stones** beside it (both banks dry). |
| **The mountain village** | z 640 → 678, three terraces stepping east | §2. |
| **The climb** | z 678 → 718, 62 → 68, two flights, a 12 × 12 landing at ≈ 65 | Treads on both flights (`temple-step`, 0.18 m risers), a **stone kerb 0.6 m** on the landing's downhill edge (as leg 3's: a knockback does not shove the player off). |
| **The forecourt** | x 12…56, z 718…744 at 68; the temple's south gate at z 718 | §3. |
| **The garden** | x −22…46.8, z 744…806 at 68, 10 m under the court | §3 (low only: §7). |
| **The gorge stair** | x 48…52, z 744…764, 68 → 78, four 2.5 m flights | 56 treads, 4 m wide (`temple-step`), stone balustrade kerbs. |
| **The slot gorge** | x 50, z 764 → 816 | §4: the only way on. |
| **Far deck → doorway** | x 22…53.2, z 816…824 at 78 → (26, 78, 820) | Its paving; the fallen bridge's far stumps (§4). |
| **The resume shrine** | the far-deck extension x 47…56, z 824…852; the shrine's 6 × 6 at x 48…54, z 844…850 | §5. |

---

## 2. The mountain village (z 640 → 678; terraces stepping east)

World Art's kit (`homes`: farm-thatch, farm-tile, storehouse, teahouse, lodging, bell-tower) by its recipe, as leg 2's hamlet:
bodies buried 0.13 m, footprint spread ≤ 0.6 m, porch flush, door marker yaw cardinal. Snow on the roofs is World Art's.

| terrace | the terrain's frame | what I build |
|---|---|---|
| **West, 64** | entry torii, the village shrine's 4 × 4, the well | The entry **torii** over the road; the **well**; the **village shrine** (§5); snow-reed cover along the riser down to the middle terrace (the stealth line). |
| **Middle, 63** | a 12 × 12 fight ground, 2 houses | A **farm-thatch** and a **storehouse** on the ground's north and east; a **kerb** on its downhill edge; reed cover in the house lanes. |
| **East, 62** | 2 houses, a watchtower over the road | A **teahouse** and a **lodging**; the **watchtower** = World Art's **bell-tower** (4.5 × 4.5 × 7 m) over the road, its top an archer post. |

**The roof line:** teahouse → lodging → watchtower top (kick-aways ≤ 5.5 m, as leg 2's). The watchtower's top, 7 m over
its foot, is **beyond the Phase lip from the ground (6.70)**: only the roof line reaches its archer (the payoff), and the
roofs (≤ 5.6 m) are reached from the ground (≤ 6.70). Nothing in the village is within 38 m of a protected surface (the
court is 128 m north): containment is not the village's concern.

**4 houses + the watchtower**, the well, fences, a kerb (the terrain's frame has 4 houses; the lead's brief said 5 — the
fifth fits on the west terrace if the lead wants it, but it crowds the shrine).

---

## 3. The forecourt, its gate and the garden (the world coder's approach pieces today)

| piece (today, `arenaApproach`) | proposal — **all mine in `journeyLeg4`** (the world coder, W2: its `arenaApproach` builds none of A4's approach pieces on the journey layout) |
|---|---|
| **The sanmon** (the great gate) | **KEEP, MOVE** onto the temple's south gate line at z 718 (the forecourt's south edge, where the climb arrives): the player walks through it into the forecourt. Its roof is > 38 m from every protected surface (the court at z 806: 88 m; the entry deck is a walk-up, not protected). |
| **The gate archer's platform** (3.2 m deck) | **MOVE** into the forecourt (its west side, x ≈ 16, z ≈ 728) as L3's archer post if the lead takes L3 (§6); its top 71.2 is 78 m from the court — no reach. |
| **The temple cliff and its vine** | **REPLACED by the gorge.** The vine was the climb onto the temple; the slot gorge is the beat now and the vine would bypass it. Its keep-out goes. |
| **The pagoda** (the valley's landmark) | **KEEP** as scenery in the garden's west half (x ≈ −10, z ≈ 760), decor only (no collider above 68 + 3.3 within 10 m of the platform: a decor landmark has none), seen from the forecourt and the gorge stair. |

**The garden** (x −22…46.8, z 744…806, 68; the court's platform 10 m above its north edge): raked gravel, stone
lanterns (1.8 m), low hedges, two dwarf pines (scenery, never climbed), a koi pond ≤ 0.3 m within 1 m of its edge.
**Height caps (§7):** within 10 m of the platform (z ≥ 796, or x ≥ 36.8 by the west face) nothing above 68 + 3.3; within
20 m nothing above 68 + 3.4; within 38 m nothing above 68 + 4.7. Nothing in the garden is a standable route to anything.

---

## 4. The slot gorge (x 50; the lead approved the frame with level decks)

| part | where | what |
|---|---|---|
| **West face — the ENTRY face** | x 46.8…48.0, z 764…816, top 86.5, down to the pit | **Mine** (the world coder, W1: the platform's outer retaining wall belongs to the leg; arena 4 leaves it out): `rock` / `run-rock`. Runs from the entry deck's start: the first run is on it (runnable side x 48.0, facing +x). |
| **East face** | x 52.0…53.2, z 776…816, top 86.5, down to the pit | Mine, `rock` / `run-rock` (runnable side x 52.0, facing −x). Starts 6 m past the entry lip so the way back opens east. |
| **Entry deck** | x 48…52, z 764…770 at 78 | 6 m of run-in along the west face to the lip at z 770. |
| **Pit** | z 770…816, dry and flat at 70 (46 m) | From the pit the far deck is 8 m up: Phase lip 6.70 → 1.3 m margin. |
| **Far deck** | x 22…53.2, z 816…824 at 78 | |
| **Cues** | | Banners at the kick points, alternating, the first on the west face (≈ z 778 west, ≈ 790 east, ≈ 803 west: the drive measures them). World Art's white strokes live in the rock shader and track the banners. |
| **Fallen bridge** | both lips | As leg 3: a `wood` / `broken-bridge` stub over each lip and two `wood` / `broken-bridge-post` posts each, between the two run lines (x 48.9…51.1, clear of x 48.0…48.5 and 51.5…52.0); the far posts 0.55 m stumps if within 30 m of the court (they are: §7). World Art hangs the rope. |
| **Way back** | east bay x 53.2…60, z 770…776 at 70 → ramp x 56…60 south to the forecourt by z 744 | The terrain's. Never reaches the far deck. |

**No one-exchange reminder** (the lead): leg 3's lesson slot taught the kick.

---

## 5. Shrines

| shrine | spot | rule |
|---|---|---|
| **Village shrine** | the terrain's 4 × 4 on the west terrace (64), at the village's entry | Quiet: no enemy within its detection reach, no line of sight within 30 m; within 2.5 m of the road. **This decides the roster (§6).** |
| **Gorge shrine (resume)** | x 48…54, z 844…850 on the far-deck extension | 32.6 m from the doorway (≥ 25), 25.6 m from the court's east ward line; the Shogun and his guards behind the court's walls. The shrine's lantern is decor. |

---

## 6. The enemy roster (Phase in the kit; heavies v2)

Heavies v2 pivot, close in and punish mid range; an escort never cleaves. **None within 40 m of the temple's walls** —
I read them as A4's court + ward line and the platform's retaining walls (the gorge's west face, the garden's north edge
at z 806): the forecourt's south half (z ≤ 724) is ≥ 40 m from the west face's south end (47.4, 764). The last group before
the gorge; **nothing after it**.

**The frame is compact: ≈ 180 m of road from the great stair's top to the forecourt** for the forest, the brook, the
village and the climb. Three groups 80–90 m apart do not fit with a quiet village shrine at the village's entry. Two
options:

**Option B (recommended) — two groups and the tower archer, 95 m apart:**

| group | where | who | what the player sees | stealth |
|---|---|---|---|---|
| **L1 — the bamboo clearing** | x −2…10, z 594…606 (≈ 38 m of road from the great stair) | **2 phantoms + 1 archer** (on a 2.6 m hunter's blind at the clearing's north edge, facing the road in) | From the road at ≥ 20 m: the archer's lantern in the blind; the phantoms rise out of the bamboo (visible ≥ 1.0 s before a tell). | The bamboo's west edge to the blind's back. |
| **The watchtower archer** | the bell-tower top on the east terrace, facing north over the climb | **1 archer** (alone: a post, not a group) | From the climb: his silhouette against the sky. | The east terrace's roof line to his back (the payoff). |
| **L2 — the climb's landing** (the last) | the 12 × 12 landing at ≈ 65, z ≈ 692…704 | **1 heavy + 1 phantom + 1 blade** | From the first flight's foot (≥ 20 m): the heavy on the landing, the tower archer behind and above. | The tower's roof line drops onto the landing's flank. |

Village shrine → L1 ≥ 34 m (the brook and the bamboo between), → L2 ≥ 50 m; the tower archer faces away and stands
≥ 30 m off (to confirm on the village step's numbers). The forecourt is the calm before the gate and the gorge.

**Option A — three groups ≈ 60–65 m apart (under the 80–90 m):** L1 the clearing; L2 the middle terrace (1 heavy + 2
blades + the tower archer); L3 the forecourt's south half (1 heavy + 1 phantom + the moved gate archer). The village
shrine must then move off the west terrace (it is ≈ 15–20 m from the middle terrace's fight) to a quiet spot the terrain
does not have today.

---

## 7. Validator rules (legs 2–3's, plus Phase)

All of `journeyProblems`: budgets; complete buildings; clear of road and water; bridges; shrines quiet; fight grounds level
and clear (scenery boulders cleared); spacing; archers reachable; faces (runnable, straight, nothing on the run lines,
ending at the far deck); stumps off the run lines; no perch within 30 m of a court or 1.5 m of a ward line; the gorge's
rules with the leg 4 sizes (4.0 m wide, 46 m pit, decks level, 6 m run-in). **New: containment and every perch judged with
`KIT_PHASE`** (`kitForLeg(4)`): lip 6.70 / 6.57 / 5.24 m at 10 / 20 / 38 m, air 34.99 m level.

## 8. Proofs (real motor, seeds 1–3)

- The road drive: the great stair's top → the clearing → the brook (the bridge, and the stones) → the village (its shrine)
  → the climb → the forecourt → the gorge stair → the entry deck.
- **The chain 5 / 5** by two kicks (`slotChain`, exchanges 2) **and** by Phase-step exchanges (Q M1).
- **No chain 0 / 30 each:** long jump + two air steps (Phase); one wall + double jump + dash + Phase.
- **From the pit 0 / 30** at the near and far ends, with Phase; the way back walks out by the bay and the ramp.
- The tower archer reached by the roof line; the blind archer by a route ending within 15 m.
- Far deck → the doorway; the resume shrine reached.

## 9. Budgets (per leg; caps solids ≤ 1,300, zones ≤ 160, decor ≤ 7,500)

| structures | solids |
|---|---|
| village (4 houses, watchtower, well, fences, kerb, torii) | ≈ 45 |
| forest (bridge, stones, blind, cover) | ≈ 12 |
| climb treads (two flights, ≈ 34) + landing kerb | ≈ 36 |
| forecourt (archer platform if A) + garden (lanterns are decor; hedges, pond rim) | ≈ 14 |
| gorge stair (56 treads + 2 kerbs) | ≈ 58 |
| gorge (east face, west face if mine, stumps × 2, posts × 4) | ≈ 8 |
| **total** | **≈ 175** |

Zones ≈ 12; decor ≈ 220. The relief's own count decides the margin (legs 2–3's relief ran 714–944 solids, mostly trunks).

## 10. Needs

**From the terrain coder** (as its steps land): the road's points; the clearing; the brook's crossing (bridge bearings,
stones' banks); the village's three terrace pads and y, the 12 × 12 ground, the shrine's 4 × 4, the watchtower's top box;
the climb's flights and landing; the forecourt and garden pads; `LEG4_SLOT`-style constants for the gorge (decks, pit,
bay, ramp, rims, the face boxes); `KIT_PHASE` confirmed as the leg's judge. For Option A: a quiet shrine spot off the
village.

**From the world coder:**
- **W1:** the gorge's west face is the temple platform's outer retaining wall — arena 4's solid, or mine as a structure the
  arena module leaves out? (On leg 3 the faces were mine and the terrain's stand-ins were replaced by `applyLeg`.)
- **W2:** `arenaApproach` on the journey: the sanmon to z 718, the gate archer's platform into the forecourt (Option A) or
  gone (Option B), the temple cliff + vine removed. Who builds the moved pieces: your approach code or my leg 4 module?
- **W3:** A4's doorway on the annex side (26, 78, 820): its gatehouse and ward are arena 4's; the far deck's road ends at
  its door.
- **W4:** the hook `journeyLeg4(ctx)` as legs 2–3. **Answered:** yes, applied after leg 3 with
  `applyLeg(level, s, idsAbove(level, 260, 2200))` (groups from 260, ninjas from 2200).
- **W1–W3 answered:** the west face, the sanmon, the cliff / vine and the pagoda are mine in `journeyLeg4`; arena 4 owns
  only its pad, court, hall and annex, and the doorway's gatehouse and ward.

**From the movement coder (answered, `slotPhase.ts` on `rn/movement` 990e799):** no-chain best with Phase ≈ **38 m** (jump
kit + two air steps 36.86 m; one wall + kit + Phase 37.65 m at 3.2 m, 37.13 m at 4.0 m) — the 46 m pit leaves ≈ 8 m; the
chain at 4.0 m wide: two kicks 52.0 m, Phase-step exchanges 49.5 m (sprint) / 50.75 m (jump) — both cross, the step chain
with ≈ 3.5 m to spare. **Drivers: not exported yet** — it offers a test-only pick (`slotChain({ exchange: 'kick' | 'phase' })`,
a `phase: [ticks]` option on `longJump` / `wallRun`) **when the lead schedules it** (M1, for the lead).

**For the lead to rule:** Option B or A (§6); the temple's walls for the 40 m rule (§6); 4 houses or 5 (§2); the sanmon
moved to z 718 and the cliff + vine dropped (§3; the world coder: a leg 4 design call); **schedule the movement coder's
Phase-driver pick (M1)** so the gorge's Phase proofs can run.
