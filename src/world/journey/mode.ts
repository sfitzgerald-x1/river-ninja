// The journey's test mode: COMPOSED (each leg applied on the terrain coder's preview — the default) or FINISHED (the real
// `buildJourney`, every assembly pass run). A `*.finished.test.ts` sets it, then imports the shared test body, so the same
// tests run on both (the lead: a gorge or gap proof runs on the finished level — a clean-up pass once dropped a face every
// composed-leg test still saw). Module state, per test file (vitest isolates modules per file).
let finished = false;
let seed = 1;
/** `on`: the finished level; `baseSeed`: the seed the suites' single-seed proofs (`base`, the gorge matrices) use — on the
 *  finished level the assembly's planting and rock passes differ per seed, so those proofs run on seeds 1, 2 and 3. */
export const setFinishedMode = (on: boolean, baseSeed = 1): void => {
  finished = on;
  seed = baseSeed;
};
export const finishedMode = (): boolean => finished;
export const baseSeed = (): number => seed;
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** THE LONG FORM (`JOURNEY_LONG=1`; the lead's gate runs it on every level pick): every finished suite on seeds 1, 2 and 3.
 *  By default (`npm run check`, CI) seed 1 — the seed the game ships — runs every finished suite, matrices included, and
 *  seeds 2 and 3 run the cheap checks only. */
export const longForm = (): boolean => !!env.JOURNEY_LONG;
/** the finished level on seed 2 or 3 without the long form: the heavy real-player tries are skipped (visibly) */
export const cheapOnly = (): boolean => finished && seed !== 1 && !longForm();
/** the seeds a suite's per-seed loops run: 1–3, but not again in a seed-2 / seed-3 finished file (its seed-1 file runs them) */
export const loopSeeds = (): number[] => (finished && seed !== 1 ? [] : [1, 2, 3]);
