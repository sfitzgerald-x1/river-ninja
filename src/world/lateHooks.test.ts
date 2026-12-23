// EVERY GROUND EDIT WITH A SWITCH REALLY RUNS. The edits hang on one line each in the assembly (`relief.ts`). A merge that takes one side's file whole
// drops such a line without a word: the switch stays on, the build goes through, and the ground is the uncut one. A merge once
// lost two of them that way: two hours of builds with a wall he could leap from the hillside.
//
// So each switch is turned off by itself, on seed 1, and the heights that change are counted: how many points, and the largest change. BOTH have a least of
// their own, so that half an edit is a fault as well (the Mechanics Lead). A NEW EDIT GETS ITS FILE, `lateHooks/<edit>.ts`, with the numbers this test prints:
// the row 'every switch in LATE_EDITS has its row' holds that every switch in `LATE_EDITS` has one.
import { afterAll, describe, expect, it } from 'vitest';
import type { TerrainData } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { GATEKEEPERS_ON } from './journey/gatekeepers';
import { FORTRESS_GROUND_ON, LATE_EDITS } from './relief';
import { collectRows, type LateHookEntry } from './switchRows.testkit';

/** `points`: the least that must change; `by`: the least of the largest change, m */
// (`points` and `by`: about three quarters of what each moves on seed 1, measured 2026-12-23, so that half an edit is red as well; the palace's crease is
// two points and 35 cm in all.)
const EDITS = collectRows(import.meta.glob<{ default: LateHookEntry }>('./lateHooks/*.ts', { eager: true }));
/** as many as there were when the list became files: a glob that finds nothing, or less, is red. Lower it only when an edit is taken out */
const EDITS_LEAST = 18;

const were = EDITS.map((e) => e.on.on);
afterAll(() => EDITS.forEach((e, i) => (e.on.on = were[i])));
/** the level's ground with every edit on but `off` */
function ground(off?: { on: boolean }): TerrainData {
  for (const e of EDITS) e.on.on = e.on !== off;
  // (the guards of the fortress's main gate move no ground, and without the fortress's there is no such gate: the build throws)
  const guards = GATEKEEPERS_ON.on;
  if (off === FORTRESS_GROUND_ON) GATEKEEPERS_ON.on = false;
  try { return buildJourney(1).terrain; } finally { GATEKEEPERS_ON.on = guards; }
}
let whole: TerrainData | null = null;

describe('every ground edit with a switch really runs', () => {
  it('every edit in lateHooks/ is found, each once', () => {
    console.log(`LATE HOOKS: ${EDITS.length} edits: ${EDITS.map((e) => e.name).join(', ')}`);
    expect(EDITS.length).toBeGreaterThanOrEqual(EDITS_LEAST);
    expect(new Set(EDITS.map((e) => e.name)).size, 'a name stands twice').toBe(EDITS.length);
    expect(new Set(EDITS.map((e) => e.on)).size, 'a switch stands twice').toBe(EDITS.length);
  });

  it('every switch in LATE_EDITS has its row', () => {
    expect(LATE_EDITS.flatMap((q, i) => (EDITS.some((e) => e.on === q) ? [] : [`LATE_EDITS[${i}] has no row`]))).toEqual([]);
  });

  for (const { name, on, points, by } of EDITS)
    it(name, () => {
      whole ??= ground();
      const without = ground(on);
      expect(without.heights.length, 'the same grid').toBe(whole.heights.length);
      let [n, most, at] = [0, 0, 0];
      whole.heights.forEach((h, i) => {
        const d = Math.abs(h - without.heights[i]);
        if (d <= 0.005) return;
        n++;
        if (d > most) [most, at] = [d, i];
      });
      const { originX, originZ, cellSize, cols } = whole;
      console.log(`LATE HOOK ${name}: ${n} points, by up to ${most.toFixed(2)} m, at (${originX + (at % cols) * cellSize}, ${originZ + Math.floor(at / cols) * cellSize})`);
      expect(n, `${name}: points it moves`).toBeGreaterThanOrEqual(points);
      expect(most, `${name}: its largest change, m`).toBeGreaterThanOrEqual(by);
    }, 240_000);
});
