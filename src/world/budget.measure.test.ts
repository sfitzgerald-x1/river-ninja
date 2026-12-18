// Strict wall-clock budgets of the river valley (opt-in benchmark; the normal suite runs the best-of-N smoke test in
// riverValley.test.ts). Run it alone, single worker, on a quiet machine:
//   MEASURE=1 npx vitest run src/world/budget.measure.test.ts --no-file-parallelism
// It warms up, then enforces the MEDIAN over a fixed seed set: build ≤ 200 ms, default validateLevel ≤ 20 ms,
// the fine water pass ≤ 300 ms.
import { describe, expect, it } from 'vitest';
import { buildRiverValley, RIVER_HAZARD } from './riverValley';
import { validateLevel } from './validate';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe.runIf(env.MEASURE === '1')('world budgets (MEASURE=1, single worker)', () => {
  it('median over 11 seeds: build ≤ 200 ms, validate ≤ 20 ms, fine validate ≤ 300 ms', () => {
    for (let i = 0; i < 3; i++) validateLevel(buildRiverValley(100 + i)); // warm the JIT
    const build: number[] = [];
    const val: number[] = [];
    const fine: number[] = [];
    for (const s of SEEDS) {
      let t = performance.now();
      const l = buildRiverValley(s);
      build.push(performance.now() - t);
      t = performance.now();
      validateLevel(l);
      val.push(performance.now() - t);
      t = performance.now();
      validateLevel(l, { fine: true, hazardStretch: RIVER_HAZARD });
      fine.push(performance.now() - t);
    }
    console.log(`MEASURE world: build median ${median(build).toFixed(1)} ms, validate median ${median(val).toFixed(1)} ms, fine median ${median(fine).toFixed(1)} ms (${SEEDS.length} seeds)`);
    expect(median(build)).toBeLessThanOrEqual(200);
    expect(median(val)).toBeLessThanOrEqual(20);
    expect(median(fine)).toBeLessThanOrEqual(300);
  }, 120000);
});
