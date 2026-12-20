// THE HOLLOW RONIN's CEMETERY: THE REAL-BODY SURVEY (the world coder's `bodySurvey`: a real player body dropped on a grid,
// at rest, then 16 walking headings, a jump on four, letting go of a hang, a held heading: stuck = it cannot move 0.5 m by
// any). The lead: "the real-body survey is the judge, not the pair count". The whole field (x −13.5…26.45, z 481…522):
//  - DEFAULT (every PR, the 35 s budget): seed 1 at 0.7 m (≈ 3,300 drops, ≈ 25 s here);
//  - LONG FORM (`JOURNEY_LONG=1`): seeds 1–3 at 0.5 m (≈ 6,500 drops, ≈ 50 s each here); `CEMETERY_FINE=1` makes it 0.25 m
//    (≈ 26,000 drops, ≈ 3.5 minutes each).
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../ascent/journey';
import { bodySurvey, type SurveyArea } from '../bodySurvey';
import { CEMETERY } from './cemetery';
import { longForm } from './mode';

const C = CEMETERY;
const field: SurveyArea = { x0: C.field.x0, z0: C.field.z0, x1: C.field.x1, z1: C.field.z1 };
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const fine = !!env.CEMETERY_FINE;
const T = { timeout: 3_600_000 };
const survey = (seed: number, step: number) => {
  const t0 = Date.now();
  const r = bodySurvey(buildJourney(seed), field, step);
  console.log(`CEMETERY SURVEY seed ${seed} at ${step} m: ${r.drops} drops in ${((Date.now() - t0) / 1000).toFixed(1)} s; stuck ${r.stuck.length}${r.stuck.length ? ':\n  ' + r.stuck.slice(0, 12).join('\n  ') : ''}`);
  return r;
};

describe("the Hollow Ronin's cemetery: the real-body survey over the whole field", () => {
  if (!longForm()) it('seed 1 at 0.7 m: no body is ever stuck', T, () => expect(survey(1, 0.7).stuck).toEqual([]));
  else
    for (const seed of [1, 2, 3])
      it(`seed ${seed} at ${fine ? 0.25 : 0.5} m: no body is ever stuck (long form)`, T, () => expect(survey(seed, fine ? 0.25 : 0.5).stuck).toEqual([]));
});
