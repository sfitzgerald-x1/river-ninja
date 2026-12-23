// THE TRUCE AND THE DEBT, BY PROPERTY (the Mechanics Lead's e800ec33, replacing `held`): a randomised driver throws every
// kind of hit at a fixture hunt — his blade, a shuriken, Ink Fire direct and a splash killing 1–3 sleepers of the same and
// of different groups on one tick, a silent kill, a third party's hit, a wake from outside the bounds, hits on standers,
// the answerer killed by him and by a third party before its tell, his leaving, his death — and checks the CONTROLLER
// (not an event field) at the end of every one of its steps:
//   · the truce is broken IF AND ONLY IF (time < the latest published `until` OR a debt is outstanding);
//   · 'restored' is published on exactly the first step that is false after being true — never while a debt is
//     outstanding, never before `until`, never on a step the hunt ended or he died (they clear it without 'restored');
//   · at most one debt; a debt ends only told-and-resolved (its holder telegraphed: every hit on him has its full 0.8 s
//     telegraph), by its holder's death passed to a living awake member, or with nobody awake left, or by an end / death;
//   · and no 'broken' carries `held`.
// 2,000 steps × 200 seeds (about 25 s at one worker: the fixture is small).
// The full form (nightly); its driver and rows are in huntfuzz.rows.testkit.ts, the everyday form in huntfuzz.fast.test.ts.
import { describe, it } from 'vitest';
import { driver, splashCases, STEPS } from './huntfuzz.rows.testkit';

const SEEDS = 200;

describe('THE TRUCE AND THE DEBT, BY PROPERTY', () => {
  it(`the randomised driver: ${STEPS} steps × ${SEEDS} seeds — the truce broken iff (before the latest until, or a debt); 'restored' exactly on the first clear step; one debt, discharged, passed on or ended — never dropped while someone can answer`, () => driver({ seeds: SEEDS, activation: () => true }), 600_000);

  it("the reviewer's TWO SPLASH CASES by name: one Ink Fire splash kills two 18 HP sleepers on the same tick — (a) each other's only groupmate: no debt, no restored-while-owed; (b) of different groups, only the second victim's mate survives: that mate owes, the truce stays broken until it resolves", () => splashCases(true), 120_000);
});
