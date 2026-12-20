# Hollow Ronin: stall handling (PARKED — not on the launch code)

The launch code is `rn/enemies-ronin-launch`: the strings (82f5ca1) + the rock-top portal search (5bafa23, approved) + health 520.
Everything below this line on `rn/enemies-ronin-stall2` is parked work: walk-home (6f9e912), its review fixes (cd19dc0) and
an unreviewed rewrite to a "detour toward the same goal" (the PARKED commit). None of it ships tonight; the Mechanics Lead
parked it after five findings across three reads.

## What the stall handling was for

- **Journey kiter seed 13 (phantoms 125/126/127):** he stood behind the fallen torii beam at the court's north edge
  (0.6 m strip between the beam and his arena edge), the player 8 m off on the open floor, idle to the 180 s cap: he walks
  straight at a player he cannot see and stops against whatever stands between them. The beam is dropped from layout 2 for
  launch, which removes the one native pocket traced; the walk itself is unchanged.

## Findings, in order

1. **Walk-home (6f9e912) — the slide could pin him** (review of 6f9e912): the tangent search accepted a line clear for a
   POINT that his 0.8 m body cannot follow; once a slide was set the progress check was skipped; pinned 21 s in a staged
   beam pocket. Fixed in cd19dc0 (three body lines, abandon after 0.1 m in 0.5 s, the other side, a step back).
2. **A hidden, unreachable player reset his health** (review of 6f9e912; pre-existing on 82f5ca1). Fixed in cd19dc0 by
   "no reset inside his ring" — then WITHDRAWN: the reset after 20 s out of reach is the designed cost of a perch he cannot
   come to (review2 B3, review3 S1, review4 S3 pin it). Reverted in the PARKED commit.
3. **Walk-home makes a free seat** (perch rows, cd19dc0): the SE rock (K3) is hidden from his spawn by the south kick deck;
   a sitter (and the thrower: its shurikens do not reach 20.8 m) waited 176 s per fight to the cap — 20/20 timeouts, no
   reset (he could reach the player, he just never saw him). Walk-home withdrawn entirely by the Lead.
4. **The detour retries a walkable escape for ever** (review of cd19dc0, repro `rn-stall3-poUoek`): on a 2 m shelf behind a
   beam with 0.25 m stairs round the rear he stayed 21 s and chose the step back 18 times: `bodyLine` clears the lateral
   line over the drop but `stepOk` refuses to walk it. Needs: footing checked along each candidate (the same guard the
   walk uses), and failed bearings remembered until he has moved.
5. **Both native east-wall segments are climbable and unanswered** (same review): with the gate closed the real player
   mantled onto the 3 m wall top at (61.449, 55.001, 493.8) and (61.449, 55.001, 504.5) on the journey; zero strikes in 24 s
   in both halves, shurikens did nothing, he reset 19.93 s after the mantle. The wall tops lie outside the inset court his
   portals are validated against (`arena3.ts` ≈ 71) though inside the ring. This is a LEVEL question (the Lead is putting
   it to the world coder: the fight-time wards covering the low walls' tops); the launch perch rows report which tops he
   answers.

## The PARKED rewrite (unreviewed)

"He closes on the player as on 82f5ca1; a stalled walk (under 0.1 m moved in 0.5 s) takes the body-checked detour toward
the SAME goal; two step backs with no progress → the walk is spent and he answers with what reaches (portals / the rising
cut, treated as seen for the attack gate), else the unreachable clock and the reset at 20 s." Its `stall2.test.ts` part 2
is 12/14: the beam pocket (he strikes from inside the pocket once the walk is spent — the spent rule is too eager) and the
closed-ring case (the "feel" rule answers before the walk is spent — the fixture is too small) fail. Finding 4 applies to
it unchanged.

## Before any of this ships

- Finding 4: footing along every detour candidate; remember failed bearings until he has moved.
- The spent rule must not fire while a slide on the other side or a reachable bearing remains.
- Perch rows on every standable top inside his ring (sitter and thrower): wins 0, resets 0, first answer well inside 20 s.
- The six journey hashes (decent / skilled seeds 1–3) unchanged against the launch code where no walk is blocked.

## 6. He waits on his phantoms' teleport lock (launch row on b0c87bf1, average seed 2 — NOT fixed for launch)

- **What a player sees:** he stands and looks at you for about 5.5 s (18.3–23.8 s into the fight) with no cooldown running.
- **Trace:** he idles 3.3 m from the player (below the iai's minimum range, so no dash) with a viable portal; phantom 129
  holds the squad's teleport lock (vanish → gone → leap → recover), then phantom 130 takes it straight after. His
  priority claim (`RONIN_AI.priorityMax` 0.5 s) expires before the holder's sequence ends (≈ 1.5 s), he backs off for
  `priorityBackoff` 1.0 s, and in that window the next phantom claims the lock. Two phantoms in turn starve him.
- **The likely fix:** hold the priority claim until the current holder releases the lock (count `priorityMax` from the
  release, not from the claim), or make a phantom never start a new sequence within `priorityBackoff` of his claim
  expiring. Either changes every fight with phantoms in it: a full 120 + 40 re-run and the reviewer, so not tonight.

## 7. His phantoms do not stand down at his reset (review of 354f330 — accepted for launch)

- At his leash reset in the doorway one phantom still had an open portal and his phantoms hit the player three times in the
  first 0.80 s before re-engagement. That is the phantoms' documented reset policy (`phantom.ts` ≈ 872), older than this
  work; the player can hit them back. After launch: the squad stands down with him (abort open portals at bossDisengaged).
