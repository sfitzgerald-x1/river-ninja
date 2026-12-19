// v5.1: the air reach WITH the Ronin's reward — two free Phase steps per airborne period. MEASURE re-measures both
// tables (airPhase: the longest gap from a 2 m run-up by rise; lipPhase: the highest lip by distance); the always-on
// pins re-fly the best try of representative cells.
import { describe, expect, it } from 'vitest';
import { fly, measureAirPhase, measureLipsPhase, LIP_LAUNCH, LIP_PHASE_DIST, PHASE_RUN_UP, type AirScript, type Onto } from './airReach';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;

/** The measured best try (a coyote take-off 0.8 m past the edge, double jump at 36, air dash at 70, air steps at 20
 *  and 70 ticks after the jump) and three representative cells' measured max (m, edge to edge). */
const BEST: AirScript = { d: -0.8, dj: 36, dash: 70, yaw: 0, steps: [20, 70] };
const PINS: [number, Onto, number][] = [
  [0, 'solid', 34.99],
  [2, 'solid', 33.95],
  [-1, 'terrain', 34.95],
];

describe('v5.1 air reach with two air steps', () => {
  for (const [rise, onto, max] of PINS)
    it(`pinned: rise ${rise} m onto ${onto} — the best try crosses ${max} m (± 5 %), and not 5 % more`, () => {
      expect(fly(PHASE_RUN_UP, BEST, onto, rise, max * 0.95).ok).toBe(true);
      expect(fly(PHASE_RUN_UP, BEST, onto, rise, max * 1.05).ok).toBe(false);
    });
  it('the same try WITHOUT the air steps falls short of the level gap by > 9 m (a step adds reach, not height)', () => {
    expect(fly(PHASE_RUN_UP, { ...BEST, steps: [] }, 'solid', 0, 34.99 - 9).ok).toBe(false);
  });
  it.skipIf(!MEASURE)('MEASURE: airPhase (2 m run-up) and lipPhase', () => {
    const a = measureAirPhase(true);
    console.log('AIRPHASE ' + JSON.stringify({ rise: a.rise, solid: { max: a.solid.max, comfortable: a.solid.comfortable }, terrain: { max: a.terrain.max, comfortable: a.terrain.comfortable } }));
    console.log('AIRPHASE_BEST ' + JSON.stringify({ solid: a.solid.best, terrain: a.terrain.best }));
    const l = measureLipsPhase();
    console.log('LIPPHASE ' + JSON.stringify({ launch: LIP_LAUNCH, dist: LIP_PHASE_DIST, H: l.map((row) => row.map((c) => c.H)) }));
    console.log('LIPPHASE_BEST ' + JSON.stringify(l.map((row) => row.map((c) => c.best.steps))));
    expect(a.solid.max.length).toBe(a.rise.length);
  }, 3_600_000);
});
