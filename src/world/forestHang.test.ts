// NOBODY HANGS IN THE AIR in the new valley's south-west, beside the old run gap (the forest owner, 2026-12-22: `runGapCrease.test.ts` found four bodies in
// the air near (-39, 577), its recovery switched off): the LEVEL AS PLAYED, seed 1, the real player let fall every 0.5 m over x -48 … -30, z 566 … 612,
// 16 headings, a jump, letting go (`bodySurvey`): never stuck.
import { describe, expect, it } from 'vitest';
import { buildJourney } from './ascent/journey';
import { bodySurvey } from './bodySurvey';

describe("the new valley's south-west", () => {
  it('seed 1: a body let fall anywhere there gets away', { timeout: 1_800_000 }, () => {
    const s = bodySurvey(buildJourney(1), { x0: -48, x1: -30, z0: 566, z1: 612 }, 0.5);
    console.log(`FOREST HANG seed 1: ${s.drops} drops, stuck ${s.stuck.length}${s.stuck.length ? `: ${s.stuck.slice(0, 12).map((q) => JSON.stringify(q)).join(' ')}` : ''}`);
    expect(s.drops).toBeGreaterThan(1000);
    expect(s.stuck.slice(0, 12)).toEqual([]);
  });
});
