// THE WATER DATA RULE (validateWater): no river record folds over a fall (≤ 10° per segment, never rising), still water
// is flat, no two records overlap in plan at different heights, and every fall between two reaches has exactly one
// waterfall record at the right heights. Mutation tests on a small two-reach river, then the ascent preview on seeds 1–3.
import { describe, expect, it, vi } from 'vitest';
import type { Level, River } from '../core/contract';
import { box3 } from '../core/math';
import { buildAscentPreview } from './relief';
import { ascent1ADraft } from './relief.draft';
import { maxRiverSlope, validateWater, withFalls, type Fall } from './water';

vi.setConfig({ testTimeout: 120_000 });

/** Two reaches split at a 6 m fall at z = 0 (flowing toward +z), and its record. */
function twoReaches(): { level: Level; falls: Fall[] } {
  const upper: River = { points: [{ x: 0, y: -40 }, { x: 0, y: -20 }, { x: 0, y: -3.3 }], widths: [6, 6, 6], surfaceY: [8, 7.5, 7], flow: 1 };
  const lower: River = { points: [{ x: 0, y: 4 }, { x: 0, y: 20 }, { x: 0, y: 48 }], widths: [6, 6, 6], surfaceY: [1, 0.8, 0.5], flow: 1 };
  const level = { rivers: [upper, lower], bounds: box3(-50, -20, -50, 50, 40, 50) } as unknown as Level;
  return { level, falls: [{ lip: { x: 0, y: 7, z: 0 }, foot: { x: 0, y: 1, z: 1.5 }, dir: { x: 0, z: 1 }, halfWidth: 3, drop: 6 }] };
}

describe('the water data rule', () => {
  it('a clean split passes; the mutations are caught', () => {
    const ok = twoReaches();
    expect(validateWater(ok.level, ok.falls)).toEqual([]);
    // an interpolated fall: one record over the step
    const folded = twoReaches();
    const [u, l] = folded.level.rivers;
    folded.level.rivers = [{ points: [...u.points, ...l.points], widths: [...u.widths, ...l.widths], surfaceY: [...u.surfaceY, ...l.surfaceY], flow: 1 }];
    expect(validateWater(folded.level).some((m) => /a fall folded into a record/.test(m))).toBe(true);
    // a rising surface
    const rising = twoReaches();
    rising.level.rivers[1].surfaceY = [1, 1.4, 0.5];
    expect(validateWater(rising.level, rising.falls).some((m) => /rises/.test(m))).toBe(true);
    // overlapping reaches: the pool's reach poking back under the upper one
    const overlap = twoReaches();
    overlap.level.rivers[1].points[0] = { x: 0, y: -6 };
    expect(validateWater(overlap.level, overlap.falls).some((m) => /overlap/.test(m))).toBe(true);
    // a fall without its record, and a record with no reach ending at it
    const missing = twoReaches();
    expect(validateWater(missing.level, []).some((m) => /neither a fall's lip, a join nor the level's edge/.test(m))).toBe(true);
    const stray = twoReaches();
    expect(validateWater(stray.level, [...stray.falls, { lip: { x: 30, y: 5, z: 30 }, foot: { x: 30, y: 1, z: 31 }, dir: { x: 0, z: 1 }, halfWidth: 2, drop: 4 }]).some((m) => /no reach ends at its lip/.test(m))).toBe(true);
    // a slanted "fall" (lip → foot 6 m across) and a wrong foot height
    const slant = twoReaches();
    slant.falls[0].foot = { x: 0, y: 1, z: 6 };
    expect(validateWater(slant.level, slant.falls).some((m) => /near-vertical/.test(m))).toBe(true);
    const foot = twoReaches();
    foot.falls[0].foot.y = 3;
    expect(validateWater(foot.level, foot.falls).some((m) => /foot 3\.00/.test(m))).toBe(true);
    // water hanging over a drop: a flat 4 × 4 heightfield at −10 under the reaches
    const hang = twoReaches();
    (hang.level as { terrain?: unknown }).terrain = { originX: -60, originZ: -60, cellSize: 40, cols: 4, rows: 4, heights: new Array(16).fill(-10) };
    expect(validateWater(hang.level, hang.falls).some((m) => /hanging over a drop/.test(m))).toBe(true);
    // still water that is not flat
    const pond = twoReaches();
    pond.level.rivers.push({ points: [{ x: 30, y: 30 }, { x: 40, y: 30 }], widths: [8, 8], surfaceY: [5, 5.3], flow: 0 });
    expect(validateWater(pond.level, pond.falls).some((m) => /still water is not flat/.test(m))).toBe(true);
  });

  for (const seed of [1, 2, 3])
    it(`the ascent preview, seed ${seed}: every record passes; one Fall record per fall`, () => {
      const p = buildAscentPreview(ascent1ADraft(), seed);
      const wf = withFalls(p.level).falls ?? [];
      const problems = validateWater(p.level, wf);
      console.log(`water seed ${seed}: ${p.level.rivers.length} records (${p.level.rivers.filter((r) => r.flow > 0).length} reaches + still water), ${wf.length} falls, steepest segment ${maxRiverSlope(p.level).toFixed(1)}°; ${problems.length} problems`);
      const gaps = wf.map((f) => {
        const next = p.level.rivers.filter((r) => r.flow > 0).map((r) => Math.hypot(r.points[0].x - f.foot.x, r.points[0].y - f.foot.z)).sort((a, b) => a - b)[0];
        return `(${f.lip.x.toFixed(0)}, ${f.lip.z.toFixed(0)}) ${f.drop.toFixed(1)} m: pool reach starts ${next.toFixed(1)} m from the foot`;
      });
      console.log(`  ${gaps.join(' · ')}`);
      expect(problems).toEqual([]);
      expect(wf.length).toBe(p.water.falls.length);
      expect(maxRiverSlope(p.level)).toBeLessThanOrEqual(10);
    });
});
