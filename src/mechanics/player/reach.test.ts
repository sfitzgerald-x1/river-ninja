// MOTOR_REACH_MEASURED cannot drift from the motor silently: a cheap subset is re-measured always, the whole table
// (with the 40-run jitter sweeps) behind MEASURE=1; every value must match within 5 % (or 0.05 absolute for small ones).
import { describe, expect, it } from 'vitest';
import { MOTOR_REACH_MEASURED as T } from './reachTable';
import { alongRun, bisectMax, climbSpeeds, jumpAirtime, measureAll, runUp, skimDistance, swimSpeed, tryEave, tryGap, tryLedge } from './reach';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const near = (got: number, want: number, what: string) => expect(Math.abs(got - want), `${what}: measured ${got}, table ${want}`).toBeLessThanOrEqual(Math.max(0.05, 0.05 * Math.abs(want)));

describe('MOTOR_REACH_MEASURED matches the motor', () => {
  it('always-on subset: gaps, ledge grab, wall run, run up, eave, climb, water, jump time', () => {
    near(bisectMax((g) => tryGap('run', g, 0), 0.5, 25, 0.05), T.jump.gap.run['0'].max, 'run gap, level');
    near(bisectMax((g) => tryGap('sprint', g, 0), 0.5, 25, 0.05), T.jump.gap.sprint['0'].max, 'sprint gap, level');
    near(bisectMax((h) => tryLedge(h, false, true), 2.5, 9, 0.02), T.jump.ledgeGrab.jump.max, 'ledge grab, jump');
    near(alongRun(30).length, T.wallRun.length.max, 'along-run length');
    near(bisectMax((h) => runUp(h).topped, 2, 8, 0.02), T.runUp.wallTopped.max, 'run-up wall topped');
    near(bisectMax((e) => tryEave(e, false), 0.2, 2, 0.02), T.eave.runningJump.max, 'eave, running jump');
    near(climbSpeeds(false).up, T.climb.up, 'climb up');
    near(swimSpeed(), T.water.swimSpeed, 'swim');
    near(skimDistance(), T.water.skimDistance, 'skim distance');
    near(jumpAirtime(false), T.times.jump, 'jump airtime');
  }, 120_000);
  it.skipIf(!MEASURE)('MEASURE: the whole table, comfortable values included (40 jittered runs each)', () => {
    const got = measureAll(true);
    const walk = (a: unknown, b: unknown, path: string) => {
      if (typeof b === 'number') near(a as number, b, path);
      else if (b && typeof b === 'object') for (const k of Object.keys(b)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(got, T, 'MOTOR_REACH');
    console.info(`MOTOR_REACH measured:\n${JSON.stringify(got, null, 1)}`);
  }, 3_600_000);
});
