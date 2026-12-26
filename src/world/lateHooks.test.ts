// EVERY GROUND EDIT WITH A SWITCH REALLY RUNS. The edits hang on one line each in the assembly (`relief.ts`). A merge that takes one side's file whole
// drops such a line without a word: the switch stays on, the build goes through, and the ground is the uncut one. A merge once
// lost two of them that way: two hours of builds with a wall he could leap from the hillside.
//
// So each switch is turned off by itself, on seed 1, and the heights that change are counted: how many points, and the largest change. BOTH have a least of
// their own, so that half an edit is a fault as well (the Mechanics Lead). A NEW EDIT GETS ITS LINE HERE, with the numbers this test prints:
// the first row holds that every switch in `LATE_EDITS` has one.
import { afterAll, describe, expect, it } from 'vitest';
import type { TerrainData } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { AUTUMN_BANK_ON } from './autumnBank';
import { BANDIT_MOAT_ON } from './banditMoat';
import { CAMPFIRE_GROUND_ON } from './campfireGround';
import { COVE_RIM_ON } from './coveRim';
import { EMPRESS_DEN_ON } from './empressDen';
import { FALLS_HILL_ON } from './fallsHill';
import { FORK_BANK_ON } from './forkBank';
import { KING_ROCK_ON } from './kingRock';
import { GATEKEEPERS_ON } from './journey/gatekeepers';
import { SUMMER_TOWN_ON } from './journey/summerTown';
import { PALACE_CREASE_ON, TEMPLE_COURT_GROUND_ON } from './palaceGround';
import { PALACE_RIM_ON } from './palaceRim';
import { PALACE_SLOPE_ON } from './palaceSlope';
import { EMPRESS_GROUND_ON, FOREST_LOOP_ON, FORTRESS_GROUND_ON, LATE_EDITS, PALACE_GROUND_ON, SPAWN_VALLEY_ON, TEMPLE_SUMMIT_ON, VALLEY_EDGES_ON, VALLEY_HEAD_ON } from './relief';
import { RING_GROUND_ON } from './ringGround';
import { SAKURA_BANK_ON } from './sakuraBank';
import { SAKURA_GROUND_ON } from './sakuraGround';
import { WATCH_CRAGS_ON } from './watchCrags';

/** `points`: the least that must change; `by`: the least of the largest change, m */
// (`points` and `by`: about three quarters of what each moves on seed 1, measured 2026-12-23, so that half an edit is red as well; the palace's crease is
// two points and 35 cm in all.)
const EDITS: { name: string; on: { on: boolean }; points: number; by: number }[] = [
  { name: 'the Dragon Empress’s ground', on: EMPRESS_GROUND_ON, points: 150, by: 10 },
  { name: 'the hill by the falls camp', on: FALLS_HILL_ON, points: 1200, by: 28 },
  { name: 'the ground round the summer ring, with the camp', on: RING_GROUND_ON, points: 620, by: 12 },
  { name: 'the valley’s edges', on: VALLEY_EDGES_ON, points: 5200, by: 11 },
  { name: 'the valley’s head', on: VALLEY_HEAD_ON, points: TEMPLE_COURT_GROUND_ON.on ? 3200 : 4500, by: 50 },
  { name: 'the forest loop', on: FOREST_LOOP_ON, points: 500, by: 9 },
  { name: 'the fortress’s ground', on: FORTRESS_GROUND_ON, points: TEMPLE_COURT_GROUND_ON.on ? 250 : 340, by: TEMPLE_COURT_GROUND_ON.on ? 1.5 : 23 },
  { name: 'the sakura maze’s ground', on: SAKURA_GROUND_ON, points: 39, by: 1.9 },
  { name: 'the bench under the sakura maze’s trail', on: SAKURA_BANK_ON, points: 104, by: 1.0 },
  { name: 'the ring of the campfire’s clearing', on: CAMPFIRE_GROUND_ON, points: 65, by: 2.4 },
  { name: 'the rock by the Bandit King’s road', on: KING_ROCK_ON, points: 19, by: 9.4 },
  { name: 'the moat round the Bandit King’s fort', on: BANDIT_MOAT_ON, points: 236, by: 14.8 },
  { name: 'the clearing for the den', on: EMPRESS_DEN_ON, points: 189, by: 6.2 },
  // (reckoned from the shape, not yet measured: three quarters of the east part's 116 points. With the west part in `buildJourney` about 260 move: then 195)
  { name: 'the crags by the Watch and the waterfall', on: WATCH_CRAGS_ON, points: 87, by: 20 },
  { name: 'the bench under the far bank’s trail', on: AUTUMN_BANK_ON, points: 225, by: 4.3 },
  { name: 'the earth benches under the autumn paths', on: FORK_BANK_ON, points: 160, by: 6.3 },
  { name: "the rocky lip above the Hollow Ronin’s cemetery cove", on: COVE_RIM_ON, points: 60, by: 3.0 },
  { name: 'the spawn valley', on: SPAWN_VALLEY_ON, points: 740, by: 46 },
  { name: 'the temple’s summit', on: TEMPLE_SUMMIT_ON, points: 540, by: 58 },
  { name: 'the palace’s ground', on: PALACE_GROUND_ON, points: 1060, by: 23 },
  // (with TEMPLE_COURT_GROUND_ON on, the garden's ground overwrites the old palace crease and most of the old gorge rim)
  { name: 'the palace’s crease', on: PALACE_CREASE_ON, points: TEMPLE_COURT_GROUND_ON.on ? 0 : 2, by: TEMPLE_COURT_GROUND_ON.on ? 0 : 0.3 },
  { name: 'the palace’s gorge rim', on: PALACE_RIM_ON, points: TEMPLE_COURT_GROUND_ON.on ? 20 : 165, by: TEMPLE_COURT_GROUND_ON.on ? 20 : 23 },
  { name: 'the palace’s west hillside', on: PALACE_SLOPE_ON, points: 350, by: 14 },
];

const were = EDITS.map((e) => e.on.on);
afterAll(() => EDITS.forEach((e, i) => (e.on.on = were[i])));
/** the level's ground with every edit on but `off` */
function ground(off?: { on: boolean }): TerrainData {
  for (const e of EDITS) e.on.on = e.on !== off;
  // (the guards of the fortress's main gate move no ground, and without the fortress's there is no such gate: the build throws)
  const guards = GATEKEEPERS_ON.on, town = SUMMER_TOWN_ON.on;
  if (off === FORTRESS_GROUND_ON) GATEKEEPERS_ON.on = false;
  if (off === FALLS_HILL_ON || off === RING_GROUND_ON) SUMMER_TOWN_ON.on = false;
  try { return buildJourney(1).terrain; } finally { GATEKEEPERS_ON.on = guards; SUMMER_TOWN_ON.on = town; }
}
let whole: TerrainData | null = null;

describe('every ground edit with a switch really runs', () => {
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
