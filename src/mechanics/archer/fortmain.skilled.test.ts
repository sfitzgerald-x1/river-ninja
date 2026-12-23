// THE COUNTER-CHECK (this branch is never merged): the fights at the King's fort with MAIN's own archer.ts, everything else the 40 m package's.
// Each line's hash against `[seeds] HASH … new` of the package's run: the same fight or not. Long form.
import { afterEach, describe, expect, it } from 'vitest';
import { longForm } from '../../world/journey/mode';
import { encounter, restore, use, whole } from './reach40.kit';

afterEach(restore);
const RUNS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.REACH40_RUNS) || 20;

describe.runIf(longForm())("the King's fort with main's own archers", () => {
  for (const [row, far, alarmed] of [['18 m', false, false], ['35 to 45 m', true, false], ['alarmed', true, true]] as const)
    it(`skilled, ${row}`, { timeout: 3_600_000 }, () => {
      for (let k = 1; k <= RUNS; k++) {
        use('old');
        const r = encounter(((k - 1) % 3) + 1, 2, k, far, 'skilled', alarmed);
        console.log(`[fort-main] skilled, ${row}, run ${k}: begun ${r.began.toFixed(2)} m off, ${r.steps.length} steps ${whole(r)}; ${r.died ? 'dies' : 'lives'}, lost ${r.lost}, arrows ${r.arrowHits}, draws ${r.draws} (${r.far} far)`);
        expect(r.steps.length).toBeGreaterThan(0);
      }
    });
});
