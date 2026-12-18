// M-WATER on the real level: the A2 river just below the falls (five points, both banks), the pond ↔ river seam, and
// the seam's positive controls, sprinted with the real player. The MOTOR's part is asserted (no footing loss, stop,
// airborne tick at a join within tolerance, missed entry, drift or timeout); the LEVEL's part (a boundary-water return,
// a bank) is reported. Seed 1 always; 2, 3, 7, 42 under MEASURE. A NEGATIVE control proves the harness can fail.
import { describe, expect, it } from 'vitest';
import { buildAscent } from '../../world/ascent';
import { LOCAL } from './motor';
import { a2SeamControls, a2Trials, MOTOR_FAILURES, waterTrial, type WaterTrialResult } from './waterRuns';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
/** Trials the world blocks on purpose (none today): a 'noEntry' there is not a motor failure. Name them one by one. */
const WORLD_BLOCKED = new Set<string>();

const motorFailures = (res: WaterTrialResult[]) =>
  res
    .filter((r) => (MOTOR_FAILURES.includes(r.end) && !(r.end === 'noEntry' && WORLD_BLOCKED.has(r.name))) || r.airAtJoin > 0)
    .map((r) => `${r.name}: ${r.end}${r.airAtJoin ? ` (+${r.airAtJoin} airborne at a join)` : ''} ${r.detail}`);
const show = (seed: number, res: WaterTrialResult[]) =>
  console.log(`WATER seed ${seed}\n` + res.map((r) => `  ${r.end.padEnd(10)} ${r.name} ${r.detail}${r.joins.length ? ` joins ${r.joins.map((j) => `${j.from}→${j.to} ${j.dy >= 0 ? '+' : ''}${j.dy.toFixed(3)}${j.skimmedThrough ? '' : ' (air)'}`).join(', ')}` : ''}`).join('\n'));

function level(seed: number) {
  const L = buildAscent(seed);
  L.spawns.enemies = [];
  return L;
}
function check(seed: number) {
  const L = level(seed);
  const res = [...a2Trials(), ...(seed === 1 ? a2SeamControls() : [])].map((t) => waterTrial(L, t));
  show(seed, res);
  expect(motorFailures(res)).toEqual([]);
}

describe('M-WATER on the ascent (A2): no footing loss / stop the motor causes', () => {
  it('seed 1', () => check(1), 60_000);
  for (const seed of [2, 3, 7, 42]) it.skipIf(!MEASURE)(`seed ${seed} (MEASURE)`, () => check(seed), 120_000);
});

describe('the seam positive controls (seed 1): a real upward join, run through without a break', () => {
  // (the game steps at a fixed 60 Hz; at 30 Hz the first water a control touches can already be the raised river)
  for (const hz of [60])
    it(`at ${hz} Hz: each control crosses pond → raised river with a skim on both sides of the join`, () => {
      const L = level(1);
      for (const t of a2SeamControls()) {
        const r = waterTrial(L, t, { hz });
        const up = r.joins.find((j) => j.dy > 0.05);
        expect(up, `${t.name}: ${r.end} ${r.detail} joins ${JSON.stringify(r.joins)}`).toBeDefined();
        expect(up!.dy).toBeLessThanOrEqual(0.15);
        expect(up!.skimmedThrough, t.name).toBe(true);
        expect(r.airAtJoin, t.name).toBe(0);
        expect(MOTOR_FAILURES.includes(r.end), `${t.name}: ${r.end} ${r.detail}`).toBe(false);
      }
    }, 60_000);
});

describe('NEGATIVE control: the harness can fail', () => {
  it('with the join allowance forced to 0 (test-only), the seam controls are reported as motor failures', () => {
    const L = level(1);
    const keep = LOCAL.waterRunStep;
    try {
      (LOCAL as { waterRunStep: number }).waterRunStep = 0;
      const res = a2SeamControls().map((t) => waterTrial(L, t));
      show(1, res);
      expect(motorFailures(res).length).toBe(res.length);
    } finally {
      (LOCAL as { waterRunStep: number }).waterRunStep = keep;
    }
  }, 60_000);
});
