// CEILING GORGE (lead request): does a ceiling over a gap make the wall run REQUIRED? MEASURE=1 prints the tables
// (one worker); the always-on part pins a few cells of the answer.
import { describe, expect, it } from 'vitest';
import { attachFails, CEILING_H, ceilingGorge, gorgeReach, jumpUnder, missWatch } from './ceilingReach';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const ONLY = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CEIL_H;

describe.skipIf(!MEASURE)('CEILING GORGE: the measurement (MEASURE=1)', () => {
  const Hs = ONLY ? ONLY.split(',').map(Number) : CEILING_H;
  for (const H of Hs)
    it(`clearance ${H} m`, { timeout: 3_600_000 }, () => {
      const t0 = Date.now();
      const jump = jumpUnder(H, [0, -2, 1]);
      const row: Record<string, unknown> = { H, jump };
      for (const rel of [0, -2, 1]) {
        const w: Record<string, unknown> = {};
        for (const entry of ['sprint', 'run', 'jump'] as const) {
          w[`${entry}.run`] = gorgeReach(H, entry, false, rel, rel === 0 || rel === 1);
          w[`${entry}.full`] = gorgeReach(H, entry, true, rel, false);
        }
        row[`wall${rel}`] = w;
      }
      row.attachFails = { sprint: attachFails(H, 'sprint'), run: attachFails(H, 'run'), jump: attachFails(H, 'jump') };
      row.miss = missWatch(H);
      row.seconds = Math.round((Date.now() - t0) / 1000);
      console.info(`CEIL ${JSON.stringify(row)}`);
    });
});

describe('CEILING GORGE: a miss under a ceiling ends in the pit (always on)', () => {
  it('2.6 m clearance, a sprint-entry run with nothing to land on: no wedge, no embed, he reaches the pit floor', () => {
    const g = ceilingGorge(38, 2.6, 'sprint', false, 0, undefined, true, 22);
    expect(g.ran).toBe(true);
    expect(g.embedded).toBe(0);
    expect(g.stuckRun).toBeLessThan(10);
    expect(g.reachedFloor).toBe(true);
  });
});
