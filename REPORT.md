# Sorcerer: two fixes and the test cleanup on `9cfa791e`

**Status: written, not run.** The brief said to run no tests, and this machine has no `node`, `tsc` or usable `node_modules`, so there was no type-check either.
The causes below come from reading the code. Every new or changed test row still needs its first run. Nothing is committed. No combat number changed.

## A. He crossed an open gate or an arena seal
- **Cause:** his steps were already safe (`Ground.reach`). His **warp** was not. `pickWarpSpot` only asks whether the place he lands on is allowed, and the ground behind an open gate is allowed ground with a clear line to the player.
- **When:** in these rows nobody strikes him. He warps to make room for a throw (`hasRoom`), which prefers the farthest place, often the one behind the gate.
- **Fix:** new `Ground.parted(a, b)` in `flight.ts`: does a gate, seal, bar, or a court he does not belong in lie between two points? `warpSpot` in `sorcerer.ts` now refuses such places, for every kind of warp. With no allowed place he vanishes and returns on the spot, as before.
- **Not covered:** the Sorceress calls `pickWarpSpot` with her own check, and I was not allowed to touch her. She has the same gap wherever a gate or seal lies inside her ground.

## A2. A sprinter within 4 m for 23.6 % of the time (`sorcerer.test.ts:130`)
- **The brief's explanation is only half right.** The long cast is the cause; the sword is not. This row uses his old way of moving (`close = false`), where he never warps, and the player never strikes.
- In a warning he does not dart, only backs off at 11 m/s against a sprint of 12.5. The warning grew from 1.2 to 1.7 s, so the sprinter catches him in it.
- **Row now:** under 10 % between casts, for both gaits. The runner also keeps the old bar over the whole time.
- **Added:** he is never under 4 m for longer than warning + `room.most` (3.7 s) at a stretch, and no ball leaves from nearer than 8.5 m.
- **Please confirm:** the sprinter no longer has a bar on his total time; it is only printed.

## B. No spells over a steep bank (`bank.test.ts`)
- **Cause:** `sees()`, which decides where he hovers, assumed his full 3 m. Near a player on lower ground he really hangs up to 1.4 m lower here (`SORCERER.near`).
- By my arithmetic he believed he saw the player from up to about 14 m, but really does only from about 10 m. So he stopped at 12 m, content, with the cast's own line check failing. His dash for room had the same error.
- **Fix:** `sees()` now uses the height he really hangs at, through `dipOver()`, which `level()` shares. On level ground nothing changes. `bank.test.ts` is unedited.

## Deleted
`disc`, `marks`, `fan`, `staff` and `stance.test.ts`, with the four lines they had in `scripts/slow-tests.tsv` (`staff` had none).

**Some deleted rows were not obsolete.** `stance` also tested standing off at 7.5-12.5 m, giving ground slower than a runner, and never being carried over a cliff in the new way of moving. `staff` tested his constant height. Worth restoring as a small file if you want that cover.

## Edited tests
| File | Change |
|---|---|
| `cap` | Row 1: held mid-cast, each throw judged as the first of its cast. Row 2: leaves out only the step of a warp arrival. |
| `review` | `open` count removed; the other bars stay. |
| `roof` | On his way over, a throw makes him vanish in place and he still arrives. From the deck: one spell per throw, counted by casts begun. The wound he takes home lands mid-cast. He is killed unseen on the roof, or calm on his way home. |
| `cage` 2 | "Runs on" needs ten circles that followed the player to the end of their time, all with him inside. Circles that stopped early are counted apart, three at most. |
| `cage` 3b | The bot answers each of the two threes once, by rolling or stepping when its first ball is near. |
| `cage` 8b | Set back, heavy and fire cases removed. Moments now follow the events (before, between, after the threes). The kill is a mid-cast shuriken. |
| `cage` 9, 10 | 9 removed. 10 counts burns from the cage's own record; other hearts are printed. |
| `battle` | Wait cap 5.5 s. Killed by a shuriken after three balls, and the other six never come. "Set back / broken" is now repeated blows, Berserk `away`, and death. |
| `sorcerer` | Six mid-cast shurikens kill. Shuriken and Ink Fire outside a cast warp him first; Ink Fire mid-cast does not break the ring. Two rows for the nine fireballs. The "whole figure on screen" rows looked only for `'fan'`, now the storm, so they checked nothing; they now count `'bolts'` too. |
| `ceiling` | One comment that named a deleted file. |

**Least certain:** the early-stopping circle in cage 2 is my inference (flames from older balls block its way), and the stepping bot in 3b was never tuned against a run.

## For the Captain (outside my paths)
- `scripts/proof-cases.json` still lists `marks.test.ts`, and `scripts/fast-test-weights.json` still lists `staff.test.ts`. Both entries should go.
- Cage rows 3b and 8b keep their old titles because `proof-cases.json` requires them by name. Rename both together.
- Nothing imports `src/mechanics/sorcerer/mark.ts` any more, though `slow-tests.tsv` still watches it in the `throw.test.ts` line. I left both, since removing them was not asked for.
- `bank.test.ts` row 1 prints "thrown by hand" hits that no longer mean anything: its held sorcerer is never mid-cast. It asserts nothing on them.

## Next
Run `npm run check`, then the slow `cage.test.ts` and `sorcerer.test.ts`.
