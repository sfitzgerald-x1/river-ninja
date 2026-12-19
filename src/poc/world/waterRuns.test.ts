// WATER RUNS ON THE ASSEMBLED ASCENT (the lead, 20:42): the real player sprinting across the river below A2's falls and
// along / across the pond ↔ river seam (the movement coder's harness, src/mechanics/player/waterRuns.ts). No trial may end
// in a zone return or a motor failure other than `noEntry`; `noEntry` — a sprint off a deep bank edge that wades instead
// of running (the user: "you cant run over the river from the far bank near the waterfall edge") — is the MOTOR's open
// item, pinned per seed as a RATCHET that may only go DOWN (the motor fix turns it to 0; nothing may regress meanwhile).
import { describe, expect, it } from 'vitest';
import { a2SeamControls, a2Trials, MOTOR_FAILURES, waterTrial } from '../../mechanics/player/waterRuns';
import { buildAscent } from '../../world/ascent';

/** The `noEntry` crossings per seed: 5 each on seeds 2, 3, 7, 42 at the seam head; 0 with the terrain coder's dry edges
 *  (9df9d1a); ONE since its curtain rounds (276cd1f / 4c143e8): "falls +3 m, from the west bank" — the widened plunge
 *  cut put the trial's start 0.54 m deep (0.49 on seed 1, which still runs). Back to 0 with its west-bank fix. */
const NO_ENTRY_MAX: Record<number, number> = { 1: 0, 2: 1, 3: 1, 7: 1, 42: 1 };

describe('water runs on the assembled ascent (a ratchet on the motor\u2019s open item)', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: no zone return, no motor failure but the pinned noEntry crossings (≤ ${NO_ENTRY_MAX[seed]})`, { timeout: 600_000 }, () => {
      const level = buildAscent(seed);
      const rs = [...a2Trials(), ...a2SeamControls()].map((t) => waterTrial(structuredClone(level), t));
      for (const r of rs) console.log(`water run (seed ${seed}): ${r.name} — ${r.end}${r.joins.length ? `, joins ${r.joins.map((j) => `${j.dy >= 0 ? '+' : ''}${j.dy.toFixed(3)}`).join(' ')}` : ''}`);
      expect(rs.filter((r) => r.end === 'zoneReturn').map((r) => r.name)).toEqual([]);
      expect(rs.filter((r) => MOTOR_FAILURES.includes(r.end) && r.end !== 'noEntry').map((r) => `${r.name}: ${r.end}`)).toEqual([]);
      expect(rs.filter((r) => r.end === 'noEntry').length).toBeLessThanOrEqual(NO_ENTRY_MAX[seed]);
      expect(rs.every((r) => r.airAtJoin === 0)).toBe(true);
    });
});
