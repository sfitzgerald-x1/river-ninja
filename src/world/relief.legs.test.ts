// JOURNEY LEGS (lead 2d5426b3, step 1): the leg origins are a parameter of the relief, the per-leg passes equal the
// whole-map ones, and a leg's planting is its own (seed, leg, pass) — the same level at the old offsets.
// Required in slow PR CI whenever the terrain dependencies listed in scripts/slow-tests.tsv change.
import { describe, expect, it } from 'vitest';
import { Rng } from '../core/math';
import { ascentLegs, ascentRelief, benchRoads, buildAscentPreview, gatePostRims, gradeWalk, legBand, legOfZ, rimRoll, shiftLegs, type ReliefInfo } from './relief';
import { ascent1ADraft } from './relief.draft';
import { TerrainComposer } from './terrain';

const layout = ascent1ADraft();

function baseRelief(seed: number): { tc: TerrainComposer; info: ReliefInfo } {
  const B = layout.bounds;
  const cs = 2;
  const ox = Math.floor(B.x0 / cs) * cs;
  const oz = Math.floor(B.z0 / cs) * cs;
  const tc = new TerrainComposer(ox, oz, cs, Math.ceil((B.x1 - ox) / cs) + 1, Math.ceil((B.z1 - oz) / cs) + 1);
  const info = ascentRelief(tc, layout, new Rng(seed * 2654435 + 101));
  return { tc, info };
}

describe('journey legs', () => {
  it('the legs partition the bounds; shiftLegs with zero origins is the layout unchanged', () => {
    const legs = ascentLegs(layout);
    expect(legs.map((l) => l.leg)).toEqual([1, 2, 3, 4]);
    expect(legs[0].z0).toBe(layout.bounds.z0);
    expect(legs[3].z1).toBe(layout.bounds.z1);
    for (let k = 1; k < legs.length; k++) expect(legs[k].z0).toBe(legs[k - 1].z1);
    expect(shiftLegs(layout, {})).toEqual(layout);
    expect(shiftLegs(layout, { 2: { dz: 0, dy: 0 } })).toEqual(layout);
  });

  it('a leg origin moves that leg and every leg after it; the legs before stay', () => {
    const s = shiftLegs(layout, { 2: { dz: 210, dy: 0.5 } });
    const pad = (L: typeof layout, id: string) => L.stops.find((q) => q.id === id)!.pad!;
    expect(pad(s, 'A1')).toEqual(pad(layout, 'A1'));
    expect(pad(s, 'A2').z0).toBe(pad(layout, 'A2').z0 + 210);
    expect(pad(s, 'A4').z1).toBe(pad(layout, 'A4').z1 + 210);
    expect(s.stops.find((q) => q.id === 'A3')!.y).toBe(layout.stops.find((q) => q.id === 'A3')!.y + 0.5);
    expect(s.bounds.z1).toBe(layout.bounds.z1 + 210);
    expect(s.pond.centre[1]).toBe(layout.pond.centre[1] + 210);
    // (the river keeps its order: still running downhill, never rising)
    for (let k = 1; k < s.river.points.length; k++) expect(s.river.points[k][1]).toBeLessThanOrEqual(s.river.points[k - 1][1] + 1e-9);
  });

  it('the preview with zero origins is the same level, height for height', () => {
    const a = buildAscentPreview(layout, 1, { trees: false });
    const b = buildAscentPreview(layout, 1, { trees: false, origins: { 2: { dz: 0, dy: 0 } } });
    expect(Array.from(b.level.terrain.heights)).toEqual(Array.from(a.level.terrain.heights));
    expect(b.level.solids.length).toBe(a.level.solids.length);
  }, 600_000);

  it('each grid pass run leg by leg (its write band as the clip) equals the whole-map pass', () => {
    const passes: [string, (tc: TerrainComposer, info: ReliefInfo) => unknown][] = [
      ['gradeWalk', (tc, info) => gradeWalk(tc, info)],
      ['rimRoll', (tc, info) => rimRoll(tc, info)],
      ['gatePostRims', (tc, info) => gatePostRims(tc, info)],
      ['benchRoads', (tc, info) => benchRoads(tc, info, [])],
    ];
    // (carveSteps is NOT among them: its fill raises faces' feet while its blade trim lowers ridges, so its result depends
    // on the order it meets the ground — per-leg rounds match on seed 1 but differ by 1.5 m on seed 2 at (−24, 206); it
    // stays a whole-map pass, re-run after a leg changes, like airCaps and containmentRims)
    for (const seed of [1, 2]) {
      const { tc, info } = baseRelief(seed);
      const start = Float64Array.from(tc.heights);
      for (const [name, pass] of passes) {
        tc.heights.set(start);
        pass(tc, info);
        const whole = Float64Array.from(tc.heights);
        tc.heights.set(start);
        for (const L of ascentLegs(layout)) tc.clipped(legBand(layout, L.leg), () => pass(tc, info));
        let worst = 0;
        let at = -1;
        for (let i = 0; i < whole.length; i++) {
          const d = Math.abs(whole[i] - tc.heights[i]);
          if (d > worst) {
            worst = d;
            at = i;
          }
        }
        const where = at < 0 ? '' : ` at (${tc.vx(at % tc.cols)}, ${tc.vz(Math.floor(at / tc.cols))})`;
        console.log(`LEGPASS seed ${seed} ${name}: worst ${worst.toFixed(4)} m${where}`);
        expect(worst, `${name} seed ${seed}${where}`).toBeLessThan(1e-6);
      }
    }
  }, 900_000);

  it("a leg's planting is its own: a leg planted alone plants what the whole build plants there", () => {
    const all = buildAscentPreview(layout, 1, {});
    const legs = ascentLegs(layout);
    for (const leg of [2, 3]) {
      const one = buildAscentPreview(layout, 1, { legs: [leg] });
      const L = legs.find((q) => q.leg === leg)!;
      // (away from the leg's edges: a tree there keeps its spacing from the next leg's planting)
      const key = (d: { kind: string; pos: { x: number; z: number }; tag?: string }) => `${d.kind}:${d.tag ?? ''}:${d.pos.x.toFixed(3)}:${d.pos.z.toFixed(3)}`;
      const inside = (z: number) => z > L.z0 + 6 && z < L.z1 - 6;
      const A = all.level.decor.filter((d) => inside(d.pos.z) && legOfZ(legs, d.pos.z) === leg).map(key).sort();
      const B = one.level.decor.filter((d) => inside(d.pos.z) && legOfZ(legs, d.pos.z) === leg).map(key).sort();
      console.log(`LEGPLANT leg ${leg}: ${A.length} decor in the whole build, ${B.length} planted alone`);
      const sa = new Set(A);
      const sb = new Set(B);
      console.log('LEGDIFF only-whole', A.filter((k) => !sb.has(k)).slice(0, 8).join(' | '), ' only-alone', B.filter((k) => !sa.has(k)).slice(0, 8).join(' | '));
      expect(B).toEqual(A);
      // (every decor item carries its leg)
      for (const d of all.level.decor) expect(d.leg).toBe(legOfZ(legs, d.pos.z));
    }
  }, 900_000);
});
