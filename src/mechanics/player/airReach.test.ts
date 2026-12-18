// AIR_REACH_MEASURED cannot drift from the motor silently: six representative cells are re-verified always (their best
// tries, ± 5 %); the whole grid with the comfortable values behind MEASURE=1 (one worker: ≈ 1 min).
import { describe, expect, it } from 'vitest';
import { LIP_DIST, LIP_LAUNCH, measureAir, measureLips, verifiedMax, type AirScript, type Onto } from './airReach';
import { AIR_REACH_MEASURED as T, airReach } from './airReachTable';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const near = (got: number, want: number, what: string) => expect(Math.abs(got - want), `${what}: measured ${got}, table ${want}`).toBeLessThanOrEqual(Math.max(0.05, 0.05 * Math.abs(want)));
const at = (runUp: number, rise: number, onto: Onto) => {
  const A = T.air;
  return (onto === 'solid' ? A.maxSolid : A.maxTerrain)[A.runUp.indexOf(runUp)][A.rise.indexOf(rise)];
};
// the six pinned cells with the try that set each max
const PINS: [number, number, Onto, AirScript][] = [
  [14, 0, 'solid', { d: -1.2604465570766479, dj: 38, dash: 78, yaw: 0.007077661957591772 }],
  [0, 0, 'solid', { d: 0, dj: 44, dash: 79, yaw: -0.0009642769489437326 }],
  [4, 2, 'solid', { d: -1.2, dj: 36, dash: 70, yaw: 0 }],
  [14, -2, 'solid', { d: -1.2, dj: 44, dash: 80, yaw: 0 }],
  [8, 0, 'terrain', { d: -1.2, dj: 36, dash: 70, yaw: 0 }],
  [4, 3, 'terrain', { d: -1.2, dj: 44, dash: 30, yaw: 0 }],
];

describe('AIR_REACH_MEASURED matches the motor', () => {
  for (const [runUp, rise, onto, s] of PINS)
    it(`run-up ${runUp} m, rise ${rise} m, onto ${onto}: the max gap (its best try re-verified on the real fixture)`, () => {
      const want = at(runUp, rise, onto);
      near(verifiedMax(runUp, s, rise, onto, want), want, `air ${runUp}/${rise}/${onto}`);
    }, 120_000);
  it('the safe lookup: max takes the larger run-up / lower rise, comfort the smaller / higher; above 4 m rise → 0', () => {
    expect(airReach(3, 0.5, 'solid', 'max')).toBe(at(4, 0, 'solid'));
    expect(airReach(3, 0.5, 'solid', 'comfort')).toBe(T.air.comfortSolid[1][T.air.rise.indexOf(1)]);
    expect(airReach(14, 4.5, 'terrain', 'max')).toBe(0);
    expect(airReach(20, -5, 'solid', 'max')).toBeGreaterThan(at(14, -4, 'solid'));
  });
  it.skipIf(!MEASURE)('MEASURE: the whole grid, comfortable values included', () => {
    const got = measureAir(true);
    for (const onto of ['solid', 'terrain'] as Onto[])
      for (let i = 0; i < got.runUp.length; i++)
        for (let j = 0; j < got.rise.length; j++) {
          const A = T.air;
          near(got[onto].max[i][j], (onto === 'solid' ? A.maxSolid : A.maxTerrain)[i][j], `max ${onto} ${got.runUp[i]}/${got.rise[j]}`);
          near(got[onto].comfortable[i][j], (onto === 'solid' ? A.comfortSolid : A.comfortTerrain)[i][j], `comfort ${onto} ${got.runUp[i]}/${got.rise[j]}`);
        }
    near(got.runUpToFullSprint, T.air.runUpToFullSprint, 'run-up to full sprint');
    console.info(`AIR_REACH measured:\n${JSON.stringify({ ...got, solid: { max: got.solid.max, comfortable: got.solid.comfortable }, terrain: { max: got.terrain.max, comfortable: got.terrain.comfortable } })}`);
  }, 3_600_000);
  it.skipIf(!MEASURE)('MEASURE: the highest lip landed on by distance and launch height (the hard lines)', () => {
    const t = measureLips();
    const rows = LIP_LAUNCH.map((L, i) => `  launch ${L >= 0 ? '+' : ''}${L} m: ${t[i].map((c, j) => `${LIP_DIST[j]} m → ${c.H}`).join(' · ')}`);
    console.info(`LIPS (highest top above the foot landed on, by launch height and distance):\n${rows.join('\n')}\n${JSON.stringify(t)}`);
  }, 3_600_000);
});
