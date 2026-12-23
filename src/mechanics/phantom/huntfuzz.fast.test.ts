// THE TRUCE AND THE DEBT, BY PROPERTY — the everyday form of huntfuzz.test.ts: the same driver and steps, 40 seeds instead of 200, and
// both splash cases in full.
// SIMULATED: 40 × 33.3 s + 4 × 33.3 s = 1,467 s. Not at the pause's rate: eight hunters, about 0.3 s of machine a seed on GitHub (61 s for
// 200 and the two cases), so about 13 s.
// NOT HERE: seeds 41 to 200. His death comes about once in 12 seeds: about 3 times here.
import { describe, it } from 'vitest';
import { driver, splashCases, STEPS } from './huntfuzz.rows.testkit';

const SEEDS = 40;

describe('THE TRUCE AND THE DEBT, BY PROPERTY (short)', () => {
  // GUARDS huntController.ts, truceBroken: `(this.owed !== null && !this.owed.waited)` → `false`
  it(`the randomised driver: ${STEPS} steps × ${SEEDS} seeds (activation on for the odd ones, off for the even)`, () =>
    driver({ seeds: SEEDS, activation: (s) => s % 2 === 1, seen: ['debts', 'restored', 'discharged', 'transferred'] }), 120_000);

  for (const activation of [true, false])
    // GUARDS huntController.ts, step 2: `if (this.queuedByHim.has(h)) deadVictimGroups.add(h.groupId);` → removed (case (b): its debt)
    it(`the two splash cases (activation ${activation ? 'on' : 'off'})`, () => splashCases(activation), 120_000);
});
