// NOTHING THROUGH A CURTAIN (the lead's blocker on the seam head: two terrain spikes stood through the white water at the
// spill's foot): in every fall's curtain footprint — past the lip's own column, to where World Art's sheet lands (the
// plunge reach's start) + 1.5 m, across the width + 0.5 m — no terrain vertex and no solid more than 0.1 m above the
// plunge pool; and the curtain's foot lands in water (no water hanging in the air). Every fall, five seeds, both layouts.
import { describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { buildAscentPreview } from './relief';
import { ascent1ADraft, ascentJourneyDraft } from './relief.draft';
import { curtainFrame, curtainProblems, lipProblems, ribbonProblems, withFalls } from './water';

vi.setConfig({ testTimeout: 600_000 });
const SEEDS = [1, 2, 3, 7, 42];

describe('nothing through a curtain', () => {
  for (const [name, L] of [['1A', ascent1ADraft()], ['journey', ascentJourneyDraft()]] as const)
    for (const seed of SEEDS)
      it(`${name} seed ${seed}: every fall's footprint clear, every foot in water`, () => {
        const p = buildAscentPreview(L, seed);
        const W = new PhysicsWorld(p.level);
        const falls = withFalls(p.level).falls ?? [];
        const r = curtainProblems(p.level, falls, (x, z) => W.waterAt(x, z));
        for (const w of r.worst) console.log(`CURTAIN ${name} seed ${seed} ${w.fall}: worst ${w.over.toFixed(2)} m over its pool`);
        for (const h of r.hanging) console.log(`CURTAIN ${name} seed ${seed} hanging: ${h}`);
        expect(r.through).toEqual([]);
        expect(r.hanging).toEqual([]);
        // NO RIBBON OVER AIR (the user's "floating river"; the lead's rule): every record's edges and end caps on their
        // ground (≤ 1.0 m under the surface), the falls' own ground waived by name; and every curtain on its rock
        const rb = ribbonProblems(p.level, falls);
        console.log(`RIBBON ${name} seed ${seed}: ${rb.problems.length} problems; waived ${rb.waived.join(', ')}`);
        expect(rb.problems).toEqual([]);
        // (the lips on the grid are the journey's: the lead's ruling (a) — today's layout and 1A keep main's lips)
        if (name === 'journey') for (const lp of lipProblems(p.level, falls)) expect(lp.problems, lp.fall).toEqual([]);
      });

  it('the rule catches a vertex raised 1 m in a footprint (mutation)', () => {
    const p = buildAscentPreview(ascent1ADraft(), 1, { trees: false });
    const lv = structuredClone(p.level);
    const falls = withFalls(lv).falls ?? [];
    expect(curtainProblems(lv, falls).through).toEqual([]);
    const f = falls.find((q) => Math.hypot(q.lip.x + 12, q.lip.z + 56) < 4)!;
    const c = curtainFrame(f, lv.rivers);
    const t = lv.terrain;
    let k = -1;
    for (let i = 0; i < t.heights.length && k < 0; i++) {
      const x = t.originX + (i % t.cols) * t.cellSize;
      const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
      if (c.inFoot(x, z) && c.along(x, z) > c.lipZone + 0.5 && c.lat(x, z) < f.halfWidth - 1) k = i;
    }
    expect(k).toBeGreaterThanOrEqual(0);
    t.heights[k] = f.foot.y + 1;
    expect(curtainProblems(lv, falls).through.length).toBeGreaterThan(0);
    // and a WALL vertex one cell OUTSIDE the footprint raised: its triangles climb through the sheet's edge (the west
    // cone the 2 m vertex check missed — the rule samples the interpolated ground)
    {
      const lv3 = structuredClone(p.level);
      const t3 = lv3.terrain;
      const fs3 = withFalls(lv3).falls ?? [];
      const f3 = fs3.find((q) => Math.hypot(q.lip.x + 12, q.lip.z + 56) < 4)!;
      const c3 = curtainFrame(f3, lv3.rivers);
      expect(curtainProblems(lv3, fs3).through).toEqual([]);
      let w = -1;
      for (let i = 0; i < t3.heights.length && w < 0; i++) {
        const x = t3.originX + (i % t3.cols) * t3.cellSize;
        const z = t3.originZ + Math.floor(i / t3.cols) * t3.cellSize;
        const a = c3.along(x, z);
        const l = c3.lat(x, z);
        if (!c3.inFoot(x, z) && a > c3.lipZone + 2.5 && a < c3.land && l > c3.half + 0.3 && l < c3.half + 1.7) w = i;
      }
      expect(w).toBeGreaterThanOrEqual(0);
      t3.heights[w] = f3.foot.y + 12;
      expect(curtainProblems(lv3, fs3).through.some((m) => /ground/.test(m))).toBe(true);
    }
    // and a solid standing in it
    const lv2 = structuredClone(p.level);
    const x = f.foot.x + f.dir.x * 1;
    const z = f.foot.z + f.dir.z * 1;
    lv2.solids.push({ id: 99999, box: { min: { x: x - 0.5, y: f.foot.y - 1, z: z - 0.5 }, max: { x: x + 0.5, y: f.foot.y + 1, z: z + 0.5 } }, material: 'rock', tag: 'rock' });
    expect(curtainProblems(lv2, withFalls(lv2).falls ?? []).through.some((m) => /solid 99999/.test(m))).toBe(true);
  });
});
