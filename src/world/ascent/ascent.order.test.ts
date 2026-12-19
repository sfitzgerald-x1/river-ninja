import { describe, expect, it } from 'vitest';
import { ascentOf } from './memo';
import { ascentOrder } from './validate';

// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('THE WHOLE-MAP ORDER (containment re-review): the closure over the whole level, every seal closed, from the spawn / past seal 1 / past seal 2 reaches nothing past the next seal (seeds 1, 2, 3, 7, 42)', { timeout: 900_000 }, () => {
    for (const seed of [1, 2, 3, 7, 42]) {
      const r = ascentOrder(ascentOf(seed));
      console.log(`order (seed ${seed}): ${r.stages.map((st) => `from ${st.from} → past seal ${st.past}: ${st.reached ? `REACHED ${st.reached}` : 'not reached'} (${st.surfaces} surfaces, ${st.seconds.toFixed(1)} s)`).join(' | ')}`);
      expect(r.problems, `seed ${seed}`).toEqual([]);
    }
  });
});
