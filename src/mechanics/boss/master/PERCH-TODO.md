# The perch rule — parked for after the launch

`rn/boss-perch` (7803403 → 251f960) is **not shipping**. For the launch the hall's inner beams were raised flush under
the ceiling slab (`rn/world-hall-beams`), so there is no standable beam and main keeps its 20 s reset for a truly
unreachable player (none exists in the hall: the brazier tops are answered from the floor). This branch is the start of
"his answer to a perch" for any future hall with standable furniture above his reach.

What the branch does (251f960): a grounded player > 2 m above him whom his step reaches is answered by the step in every
phase (after 1.5 s); he steps down when stranded > 3 m above a grounded player; perch rings 1.4 / 1.15 m only when no
usual ring fits; no 20 s reset inside his hall; bolts (after giving ground to a clear line) where no step fits; thrown
hits cut only for a perched player.

## The boss reviewer's findings (two reads) — the to-do list

Read 1 (7803403; fixed in 251f960, keep the pins in `perch.test.ts`):
1. The reach check used the player's position, the step went to a stale `lastKnown` (11 teleports to a floor point
   16.4 m away). Fixed: a standing perch is answered at the live position.
2. A walkable beam tip with no step spot wiped his progress (322 → 340 reset). Fixed: no reset inside the hall; bolts.
3. Stage 2 changed where it already worked (first crossbeam landing 1.70 → 1.15 m; the search tries bearings before
   radii). Fixed: the usual rings over every bearing first.
4. The thrown-hit cut reached a player on the floor (him stranded). Fixed: for a perched player only.

Read 2 (251f960; OPEN — `rn-perch-recut` repro):
5. Four walkable beam ends still stall — pad (10.52, 33.49), (12.48, 49.57), (33.48, 33.49), (33.48, 49.57): walked to
   and let go, 90 s with no step, cast, hit or reset; he retreats and still cuts shurikens. "Give ground away from the
   player" does not reliably find the clear cast point (another approach route found one at the same perch). The
   original tip also stalled 90 s after a real armour break into stage 2. Needs: an explicit search for a cast point
   with a clear line (not a retreat direction), and the stage-2 path covered.
6. Hopping defeats the rule (`master.ts` thrown-hit cut / perch timer): a jump every 1.5 s keeps the perch timer from
   ever reaching 1.5 s, so neither the step nor the bolts come; at the inner end hopping and throwing took him from 322
   to 234 with the player unhurt in 75 s; shuffling under 1 m back and forth avoided all damage for 75 s. Needs: a perch
   timer that survives short hops / small moves (a perch AREA, not a grounded instant), and the cut keyed to it.
7. A pillar can hide the whole bolt tell (`src/render/vfx/offscreen.ts` ≈ 147, VFX's): all 60 charge frames occluded at
   a normal chase angle, no HUD warning. Needs: VFX's occlusion-aware cue (the reviewer also noted no positional sound).

Before reviving: re-measure with the beams as the hall then has them; the identity check against the shipping rows;
the perch / tip / end / hopper / shuffler rows, 20 fights each: 0 resets, none unharmed to the cap, and no free chip.
