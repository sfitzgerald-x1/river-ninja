// THE JOURNEY's GAPS (the lead's crease at the gorge beside the Ronin's court): the gap rule (`validateLevel`'s pairs of
// solids leaving 0 < gap < MIN_SOLID_GAP — a body wedges in a gap under 0.8 m) never ran on the journey. It reports the
// crease (run-rock #1768 against the far broken-bridge stub, 0.60 m) as it reports every other pair; but most hits are
// harmless (stepping stones over water, roof courses, 0.1 m seams, cemetery stones a body falls past), so the PROOF is a
// real body: dropped over each hit's gap region (`bodySurvey`: 16 headings, a jump, letting go, a held mantle), never
// stuck. By DEFAULT the journey on seed 1 at the gorge (both creases: the stub's gap, the rock's back against the cliff);
// in the LONG FORM (`JOURNEY_LONG=1`) seeds 1–3, a body in every hit of the gap rule.
import { describe, expect, it } from 'vitest';
import { bodySurvey } from '../bodySurvey';
import { longForm } from '../journey/mode';
import { validateLevel } from '../validate';
import { buildJourney, JOURNEY_PARTS } from './journey';

const T = { timeout: 1_800_000 };
const gapsOf = (l: ReturnType<typeof buildJourney>) =>
  validateLevel(l, { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain' }).filter((m) => / gap \(bodies wedge/.test(m));

describe("the journey's gaps: none holds a body", () => {
  it('seed 1: the gorge beside the Ronin\'s court — the far stub stands 1.4 m off the west run-rock, the rock\'s back is filled; a real body is never stuck there', T, () => {
    const l = buildJourney(1);
    const gorge = (JOURNEY_PARTS.get(l)!.legs.find((s) => s.leg === 3)!.checks as { gorge: { west: { min: { x: number; z: number }; max: { x: number; z: number } } } }).gorge;
    const w = gorge.west;
    const stub = l.solids.find((s) => s.tag === 'broken-bridge' && s.box.min.z < w.max.z && s.box.max.z > w.max.z)!;
    expect(stub.box.min.x - w.max.x).toBeCloseTo(1.4, 6); // (not 0.6: the crease)
    const back = l.solids.find((s) => s.tag === 'run-rock-back')!;
    expect(back.box.max.x).toBeCloseTo(w.min.x, 6);
    expect(back.id).toBe(Math.max(...l.solids.map((s) => s.id))); // (appended last: nothing renumbered)
    for (const [name, area] of [
      ['the stub\'s gap', { x0: w.max.x - 1, x1: stub.box.max.x + 0.5, z0: stub.box.min.z - 1, z1: stub.box.max.z + 1 }],
      ["the rock's back", { x0: w.min.x - 3, x1: w.min.x + 0.5, z0: w.max.z - 8, z1: w.max.z + 1 }],
    ] as const) {
      const r = bodySurvey(l, area, 0.25);
      console.log(`gorge, ${name}: ${r.drops} drops, stuck ${r.stuck.length}${r.stuck.length ? ': ' + r.stuck.join(' | ') : ''}`);
      expect(r.drops).toBeGreaterThan(40);
      expect(r.stuck).toEqual([]);
    }
  });

  if (longForm())
    for (const seed of [1, 2, 3])
      it(`seed ${seed}: a real body in every hit of the gap rule — never stuck`, T, () => {
        const l = buildJourney(seed);
        const stuck: string[] = [];
        const hits = gapsOf(l);
        for (const m of hits) {
          const [, a, b] = m.match(/solids (\d+) .* and (\d+) /) ?? [];
          const A = l.solids.find((s) => s.id === Number(a))!.box, B = l.solids.find((s) => s.id === Number(b))!.box;
          const xs = [Math.max(A.min.x, B.min.x), Math.min(A.max.x, B.max.x)], zs = [Math.max(A.min.z, B.min.z), Math.min(A.max.z, B.max.z)];
          const area = { x0: Math.min(...xs) - 0.75, x1: Math.max(...xs) + 0.75, z0: Math.min(...zs) - 0.75, z1: Math.max(...zs) + 0.75 };
          const r = bodySurvey(l, area, (area.x1 - area.x0) * (area.z1 - area.z0) > 60 ? 0.5 : 0.25);
          stuck.push(...r.stuck.map((s) => `${m}: ${s}`));
        }
        console.log(`seed ${seed}: ${hits.length} gap hits, stuck ${stuck.length}`);
        expect(stuck).toEqual([]);
      });
  else it.skip('seeds 1–3, every gap hit: the long form only (JOURNEY_LONG=1)', () => {});
});
