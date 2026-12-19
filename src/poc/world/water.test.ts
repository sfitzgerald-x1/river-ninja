// WATER A RUNNER MEETS, on the assembled ascent (the lead, 17:01 / 18:40 / 18:51; the terrain coder's water-run rules):
// no kerb outside a declared fall, no ambiguous bank, no solid standing out of runnable water (bridges are the crossings
// by design); the river meets the pond at its shore at the pond's level; the only deep-water zone is a BOUNDARY that
// stops a runner (bed → ≥ 0.5 m over the surface, bank to bank) — playable water carries none.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from '../../world/ascent';
import { ascentWaterRunProblems, boundaryZoneProblems, pondMouthProblems, waterZoneProblems } from '../../world/ascent/validate';
import { waterRunProblems, withFalls } from '../../world/water';

const SEEDS = [1, 2, 3, 7, 42];
const pondReach = (l: Level) => l.rivers.findIndex((r) => r.points.some((q) => Math.hypot(q.x + 0.2, q.y + 35.6) < 0.5));

describe('water a runner meets (the assembled ascent)', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: runnable everywhere but at declared falls; one boundary zone, surface-reaching`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      const phys = new PhysicsWorld(l);
      expect(ascentWaterRunProblems(l, phys)).toEqual([]);
      expect(pondMouthProblems(l)).toEqual([]);
      expect([...waterZoneProblems(l, phys), ...boundaryZoneProblems(l, phys)]).toEqual([]);
      const zones = l.zones.filter((z) => z.kind === 'deepWater');
      console.log(`seed ${seed}: deep-water zones ${zones.map((z) => `${z.id} '${z.tag}' top ${z.box.max.y.toFixed(2)}`).join(', ')}`);
      expect(zones.map((z) => z.tag)).toEqual(['boundary:edge']);
      // RESIDUALS (the terrain coder's, its bed — a ratchet that may only shrink): shallow bars at the pond's inflow
      // shelf and before the spill
      const bars = waterRunProblems(l, (x, z) => phys.waterAt(x, z), (x, z) => phys.terrain.height(x, z), withFalls(l).falls ?? []).filter((m) => /bar\(s\)/.test(m));
      const n = bars.reduce((a, m) => a + Number(/(\d+) bar/.exec(m)?.[1] ?? 0), 0);
      console.log(`seed ${seed}: bars ${n} ${bars.join(' ').slice(0, 300)}`);
      expect(n).toBeLessThanOrEqual(4);
    });

  it('the rules bite: a submerged zone over the pond, a reach raised 0.3 m at its mouth, a reach run 4 m into the pond', { timeout: 120_000 }, () => {
    const l = buildAscent(1);
    // a deep-water zone over playable water, its top under the surface
    const z1 = structuredClone(l);
    z1.zones.push({ id: 99901, kind: 'deepWater', box: box3(-10, 18, -44, -2, 19.7, -40), tag: 'boundary:fall' });
    const p1 = new PhysicsWorld(z1);
    expect([...waterZoneProblems(z1, p1), ...boundaryZoneProblems(z1, p1)].join(' ')).toMatch(/submerged/);
    // the reach into the pond, raised 0.3 m at its mouth: a kerb on the seam
    const k = pondReach(l);
    expect(k).toBeGreaterThanOrEqual(0);
    const z2 = structuredClone(l);
    const r2 = z2.rivers[k];
    const end = r2.points.findIndex((q) => Math.hypot(q.x + 0.2, q.y + 35.6) < 0.5);
    r2.surfaceY[end] += 0.3;
    expect(ascentWaterRunProblems(z2, new PhysicsWorld(z2)).join(' ')).toMatch(/kerb/);
    // the reach run 4 m on into the pond
    const z3 = structuredClone(l);
    const r3 = z3.rivers[k];
    const e3 = r3.points.findIndex((q) => Math.hypot(q.x + 0.2, q.y + 35.6) < 0.5);
    const prev = r3.points[e3 === 0 ? 1 : e3 - 1];
    const q = r3.points[e3];
    const L = Math.hypot(q.x - prev.x, q.y - prev.y);
    q.x += ((q.x - prev.x) / L) * 4;
    q.y += ((q.y - prev.y) / L) * 4;
    expect(pondMouthProblems(z3).join(' ')).toMatch(/inside the pond's outline/);
  });
});
