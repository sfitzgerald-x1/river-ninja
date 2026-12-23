// Wall-clock assertions are opt-in: RN_BENCH=1 enables them (a loaded machine — many agents checking in parallel —
// must not fail a merge gate on timing). Timings are always PRINTED; structural budgets are always enforced.
//   RN_BENCH=1 npx vitest run src/world src/poc/world --no-file-parallelism
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
export const BENCH = env.RN_BENCH === '1';
