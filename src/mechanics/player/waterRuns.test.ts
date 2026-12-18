// M-WATER on the real level: the A2 river just below the falls (five points, both banks) and the pond ↔ river seam,
// sprinted with the real player. The MOTOR's part is asserted (no footing loss, no stop on continuous water); the
// LEVEL's part (a boundary-water zone over runnable water, a bank) is reported. Seed 1 always; 2, 3, 7, 42 under MEASURE.
import { describe, expect, it } from 'vitest';
import { buildAscent } from '../../world/ascent';
import { a2Trials, waterTrial } from './waterRuns';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;

function check(seed: number) {
  const L = buildAscent(seed);
  L.spawns.enemies = [];
  const res = a2Trials().map((t) => waterTrial(L, t));
  console.log(`WATER seed ${seed}\n` + res.map((r) => `  ${r.end.padEnd(10)} ${r.name} ${r.detail}`).join('\n'));
  const motor = res.filter((r) => r.end === 'footing' || r.end === 'stop');
  expect(motor.map((r) => `${r.name}: ${r.end} ${r.detail}`)).toEqual([]);
}

describe('M-WATER on the ascent (A2): no footing loss / stop the motor causes', () => {
  it('seed 1', () => check(1), 60_000);
  for (const seed of [2, 3, 7, 42]) it.skipIf(!MEASURE)(`seed ${seed} (MEASURE)`, () => check(seed), 120_000);
});
