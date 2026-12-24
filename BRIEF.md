# Brief: Full `src/mechanics/sorcerer/` Test Suite Cleanup + 2 Real Fixes on `9cfa791e`

You are editing ONLY files in `src/mechanics/sorcerer/` (and `scripts/slow-tests.tsv` ONLY to remove entries for deleted obsolete test files, if any). Do NOT touch `src/core/**`, `src/render/**`, `src/mechanics/shared/**`, `src/mechanics/sorceress/**`, or any user-approved combat numbers (`hp = 44`, `fan.threes = 3`, `fan.pace = 2.5`, `fan.turn = 18 deg/s`, `fan.near = 9.3`, `storm` 24 balls / 6 near, `perCast = 1`, `rainMarks`, free warp outside cast, no recharge). Do NOT run git commit.

## Part 1: Fix the 2 Real Bugs Found by the Full Audit (without changing any approved combat numbers!)
1. **`sorcerer.test.ts:165` (`never crosses an open gate` & `never crosses an arena seal`):**
   - Inspect why `s.pos` crossed `z = 16` into an open fort gate / arena seal when pushed against it (check `sorcerer.ts` movement / `warpSpot` / `ground.at` vs `fort.gates` / `fort.seals`). Fix the boundary check so he never steps OR warps across an open gate or arena seal!
   - Also check `sorcerer.test.ts:130` (`a player sprinting at him for 30 s: within 4 m 23.6% > 10%`): understand why he spent 24% within 4 m (likely because `SORCERER.charge = 1.7 s` + `1.6 s` release holds him casting while the player sprints up to him, then sword-warps him!). Keep the invariant honest for the new rule without weakening it.
2. **`bank.test.ts:66` (`left to himself he comes near enough to be locked on to`):**
   - Inspect why a player standing 2 m behind a steep bank for 40 s got **0 spells** (`known === 0`). Fix the real cause (e.g., if `hasRoom()` or `clearLine` at the bank edge refuses to let him close or cast when he can see the player over the bank) so he closes and casts over the bank just as before!

## Part 2: Retire the 5 Obsolete Pre-Rebuild Test Files (delete them + remove any stale entries in `scripts/slow-tests.tsv`)
These 5 files exclusively test removed pre-rebuild mechanics (old 3-bolt aimed fan, old `fireDisc` ground marks, old charge setback/heavy-break, old 1.9 s recharge opening `THE MEASURE`):
- `src/mechanics/sorcerer/disc.test.ts` (old `fireDisc` ground marks — replaced by `warp.test.ts` §8b `rainMarks`)
- `src/mechanics/sorcerer/marks.test.ts` (old `fireDisc` streak/mark contract)
- `src/mechanics/sorcerer/fan.test.ts` (old 3-bolt aimed fan — replaced by `warp.test.ts` §7 9 fireballs)
- `src/mechanics/sorcerer/staff.test.ts` (old light-blow charge setback, heavy-blow break, 1.9 s recharge opening)
- `src/mechanics/sorcerer/stance.test.ts` (old `THE MEASURE` sword jump-attack in removed 1.9 s recharge opening)
Delete those 5 files (`rm`) and remove ONLY their lines from `scripts/slow-tests.tsv` if listed there!

## Part 3: Rewrite Old-Rule Rows in the 6 Kept Test Files (to the user-approved §7e-final rules — never simply relax!)
1. **`src/mechanics/sorcerer/cap.test.ts`:**
   - Row 1 ("every throw reaches him, from 3 to 17 m"): throw while he is **mid-cast** (since outside a cast he warps before impact by the user's new rule!).
   - Row 2 ("no step moves him by more than 0.25 m"): exclude the single step of a warp arrival (`teleport` appear) from the smooth-glide check.
2. **`src/mechanics/sorcerer/review.test.ts`:**
   - Line 88 (`expect(open).toBeGreaterThan(8)`): `open` counted `s.inOpening()` (the removed recharge window). Keep `expect(on).toBe(0)` and `expect(spells).toBeGreaterThan(8)`, and drop the removed `open` assertion.
3. **`src/mechanics/sorcerer/roof.test.ts`:**
   - Rewrite outside-cast shuriken/hit assertions so hits land **mid-cast** (or while unaware/hiding) per the new rule; verify he still crosses over, returns with wounds, and falls off the roof on death!
4. **`src/mechanics/sorcerer/cage.test.ts`:**
   - Row 2 (`sprints, runs on: 9 of 10`): check why 1 of 10 sprint seeds escaped (and fix cleanly if test timing or minor edge).
   - Row 3b: update the dodge bot inside the cage to answer the new 6 chasing fireballs (`3 threes` → `2 threes`).
   - Row 8b: remove obsolete `set back` / `heavy broken` cases; keep `killed`, `retired`, `called off`, `player fallen`, `hazard return` (every tell settled once, nothing left).
   - Row 9: remove duplicate old pre-rebuild duel bench (superseded by `warp.test.ts` §5, which runs 20 fights × 4 combos).
   - Row 10 (`expected 3 <= 2`): count hearts lost to the **cage fire** (≤ 2) separately from chasing fireballs, or test with the sorcerer's bolts silent so it tests the cage burn cap cleanly.
5. **`src/mechanics/sorcerer/battle.test.ts`:**
   - `fair()` line 116: the new 9-ball normal attack takes `1.7 s` charge + `1.6 s` release + `~1.8 s` flight (`~4.0–5.1 s` per turn). Update the turn-length cap in `fair()` from `4.0` to `5.5` (keeping `o.two === 0` and share bars strict!).
   - Line 174 ("killed while his bolts fly"): kill him with a **mid-cast shuriken** (not a sword blow, which now warps him!).
   - Line 203 ("set back / broken by heavy"): rewrite to test **Berserk `away` break** and **death** (the two real ways a cast ends early now).
6. **`src/mechanics/sorcerer/sorcerer.test.ts`:**
   - `struck` (3 rows): shuriken kills in 6 mid-cast hits; outside a cast shuriken & Ink Fire warp him before landing; mid-cast Ink Fire warps him before landing and does not break his charge.
   - `the fan` (2 rows): update to 9 fireballs (`castPattern: 'bolts'`, 3 threes, standing player loses ≤ 2 hearts, runner dodges).
   - Keep every flight/boundary/leash/shrine/glade row strict and green!

Write a short `REPORT.md` explaining the root cause and fix for both real findings (A: open gate / arena seal, B: `bank.test.ts` 0 spells) and every edited/deleted test file.
