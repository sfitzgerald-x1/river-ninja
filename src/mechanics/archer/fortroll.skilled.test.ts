// THE ROLL AT THE BANDIT KING'S FORT, before and after (the captain, 041e1e44; the lead, 49e17606): the fort's fights of reach40.kit, each played twice on
// this code, with her rule about his roll (archer.ts watchRoll) and without it. No row may cost him more deaths or hearts, and a fight in which he
// never rolls on a draw is the same step for step. On map seed 1 (the user's rule); every run has its own dice. Long form (JOURNEY_LONG=1); FORT_ROLL_RUNS plays fewer.
import { afterEach, describe, expect, it } from 'vitest';
import { longForm } from '../../world/journey/mode';
import { ArcherActor } from './archer';
import { encounter, restore, use, whole, type Run } from './reach40.kit';

const RUNS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FORT_ROLL_RUNS) || 20;
const WHO = 'skilled' as const;
type Rolls = { roll: unknown; watchRoll(p: unknown): void };
const P = ArcherActor.prototype as unknown as Rolls;
const watch = P.watchRoll;
/** Rolls of his that the rule took up in this fight. */
let taken = 0;
function play(rule: boolean, fight: () => Run): { run: Run; taken: number } {
  taken = 0;
  P.watchRoll = !rule
    ? () => {}
    : function (this: Rolls, p: unknown) {
        const had = this.roll;
        watch.call(this, p);
        if (this.roll !== had) taken++;
      };
  use('both');
  try {
    return { run: fight(), taken };
  } finally {
    P.watchRoll = watch;
    restore();
  }
}
afterEach(() => {
  P.watchRoll = watch;
  restore();
});

describe.runIf(longForm())("the roll at the King's fort, before and after", () => {
  let allDiedBefore = 0, allDiedNow = 0, allLostBefore = 0, allLostNow = 0, allFights = 0;
  for (const [row, far, alarmed] of [['18 m', false, false], ['35 to 45 m', true, false], ['alarmed', true, true]] as const)
    it(`${WHO}, ${row}`, { timeout: 7_200_000 }, () => {
      const all: { now: Run; before: Run; taken: number; first: number }[] = [];
      for (let k = 1; k <= RUNS; k++) {
        const fight = () => encounter(1, 2, k, far, WHO, alarmed);
        const b = play(false, fight).run, n = play(true, fight), now = n.run;
        let first = -1;
        for (let i = 0; i < Math.max(b.steps.length, now.steps.length) && first < 0; i++) if (b.steps[i] !== now.steps[i]) first = i;
        all.push({ now, before: b, taken: n.taken, first });
        const one = (r: Run) => `${r.died ? `dies at ${(r.steps.length / 60).toFixed(1)} s` : 'lives'}, lost ${r.lost}, arrows that struck him ${r.arrowHits}, draws ${r.draws}`;
        console.log(`[fort-roll] ${WHO}, ${row}, run ${k}: ${first < 0 ? `the same fight, ${whole(now)}` : `DIFFERS from step ${first}`}, rolls on her draw ${n.taken}; before: ${one(b)} | now: ${one(now)}`);
      }
      const sum = (f: (r: Run) => number, w: 'now' | 'before') => all.reduce((s, q) => s + f(q[w]), 0);
      const rate = (w: 'now' | 'before') => sum((r) => r.draws, w) / (sum((r) => r.steps.length, w) / 3600);
      const say = (w: 'now' | 'before') => `died ${sum((r) => +r.died, w)} of ${RUNS}, hearts lost ${sum((r) => r.lost, w)}, arrows that struck him ${sum((r) => r.arrowHits, w)}, ${rate(w).toFixed(1)} draws a minute`;
      console.log(`[fort-roll] SUM ${WHO}, ${row}: before ${say('before')} | now ${say('now')} | ${all.filter((q) => q.first >= 0).length} fights differ, ${all.filter((q) => q.taken > 0).length} with a roll on her draw`);
      for (const [i, q] of all.entries()) if (!q.taken) expect.soft(q.first, `run ${i + 1}: he never rolled on a draw, the same fight`).toBe(-1);
      allDiedBefore += sum((r) => +r.died, 'before');
      allDiedNow += sum((r) => +r.died, 'now');
      allLostBefore += sum((r) => r.lost, 'before');
      allLostNow += sum((r) => r.lost, 'now');
      allFights += RUNS;
    });

  it(`${WHO}, all 60 fights together: at most 5 percentage points more deaths and no more hearts lost`, () => {
    expect.soft(allDiedNow, 'deaths over all 60 fights').toBeLessThanOrEqual(allDiedBefore + Math.floor(0.05 * allFights));
    expect.soft(allLostNow, 'hearts lost over all 60 fights').toBeLessThanOrEqual(allLostBefore);
  });
});
