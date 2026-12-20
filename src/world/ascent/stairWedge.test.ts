// NO STUCK SPOT BESIDE A STAIR (the user: "I got stuck in this location, lets fix that" — the pond stair's foot; the
// lead's rule). The pond stair's cut rises 60–75° from inside its treads' outer 0.5 m; the shrine alley walls' end posts
// at its foot stood out 0.66 m past the treads' edge and its six torii posts stood on the outer tread metre: each a
// vertical face in that steep band, a V a sliding body lodged in. On main a real body pressed against the east post's
// face there — at (−34.50, 15.81, −77.75) — slid and could not leave (one per foot, east and west).
// THE FIX (build.ts): `stairFootFillers` (a level fill outside each foot post, top 2 m over the foot, appended last) and
// `stairPostsOutOfSteepBands` (the six torii posts' colliders removed; the drawn torii stays — the clean fix, the
// terrain coder softening the cut's shoulders, is parked).
// PROVED TWO WAYS: the validator's `stairWedgeProblems` (a vertical face in a steep band beside a stair) is empty, and a
// real body surveyed over the ground (`bodySurvey`: 16 headings, a jump, letting go of a hang, a held mantle) is never
// stuck. By DEFAULT the journey on seed 1 — the validator over every stair, and the body over the pond stair's foot,
// both sides, at 0.25 m; in the LONG FORM (`JOURNEY_LONG=1`) both layouts, seeds 1–3, the body along both sides of
// every stair's tread run.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { bodySurvey, stairSideAreas } from '../bodySurvey';
import { longForm } from '../journey/mode';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { stairWedgeProblems } from './validate';

const T = { timeout: 1_800_000 };

describe('beside a stair, no vertical face in a steep band and no place a body is stuck', () => {
  it('the journey, seed 1: the validator finds nothing; it reports the pond stair foot posts without their fills and a torii post put back in the steep band', T, () => {
    const level = buildJourney(1);
    expect(stairWedgeProblems(level)).toEqual([]);
    const bad: Level = structuredClone(level);
    bad.solids = bad.solids.filter((s) => s.tag !== 'stair-foot-fill');
    bad.solids.push({ id: 99990, box: { min: { x: -35.935, y: 14.6, z: -75.755 }, max: { x: -35.425, y: 22.1, z: -75.245 } }, material: 'wood', tag: 'torii-post' });
    const p = stairWedgeProblems(bad);
    console.log(`stair wedge rule on the broken copy: ${p.length} — ${p.join(' | ')}`);
    expect(p.some((m) => m.startsWith('torii-post 99990'))).toBe(true);
    expect(p.filter((m) => m.startsWith('wall-post')).length).toBeGreaterThanOrEqual(2);
  });

  it('the journey, seed 1: a real body at the pond stair foot (the user\'s spot), both sides, 0.25 m: never stuck', T, () => {
    const level = buildJourney(1);
    for (const [side, area] of [['east', { x0: -36.25, x1: -33.25, z0: -78.75, z1: -76.0 }], ['west', { x0: -42.75, x1: -39.75, z0: -78.75, z1: -76.0 }]] as const) {
      const r = bodySurvey(level, area, 0.25);
      console.log(`pond stair foot (${side}): ${r.drops} drops, stuck ${r.stuck.length}${r.stuck.length ? ': ' + r.stuck.join(' | ') : ''}`);
      expect(r.drops).toBeGreaterThan(80);
      expect(r.stuck).toEqual([]);
    }
  });

  if (longForm())
    for (const [lname, build] of [['the journey', buildJourney], ['today', buildAscent]] as const)
      for (const seed of [1, 2, 3])
        it(`${lname}, seed ${seed}: the validator, and a real body along both sides of every stair (0.5 m): nothing`, T, () => {
          const level = build(seed);
          expect(stairWedgeProblems(level)).toEqual([]);
          const stuck: string[] = [];
          let drops = 0;
          for (const { run, area } of stairSideAreas(level)) {
            const r = bodySurvey(level, area, 0.5);
            drops += r.drops;
            stuck.push(...r.stuck.map((s) => `run ${run}: ${s}`));
          }
          console.log(`${lname} seed ${seed}: ${drops} drops beside ${stairSideAreas(level).length / 2} stairs; stuck ${stuck.length}`);
          expect(stuck).toEqual([]);
        });
  else it.skip('both layouts, seeds 1–3, every stair: the long form only (JOURNEY_LONG=1)', () => {});
});
