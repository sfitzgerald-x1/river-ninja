// THE JOURNEY, LEG 2 — the draft structures on the terrain coder's ground (seed 1): what they add against the
// performance worker's per-leg budget, complete buildings (World Art's recipe), squads by class.
import { describe, expect, it } from 'vitest';
import { legBudgetProblems } from '../relief';
import { composeLeg2 } from './compose';
import { journeyLeg2 } from './leg2';

const C = composeLeg2(1);

describe('the journey, leg 2 (draft)', () => {
  it('fits the per-leg budget: ≤ 377 solids, ≤ 120 zones and a net decor change ≤ +1,000 over the relief', { timeout: 120_000 }, () => {
    const { before, after } = C.counts;
    console.log(`JOURNEY leg 2: solids ${before.solids} → ${after.solids} (+${C.structures.solids.length} − ${C.applied.removed.trunks} trunks), zones ${before.zones} → ${after.zones}, decor ${before.decor} → ${after.decor} (removed ${C.applied.removed.decor})`);
    expect(C.structures.solids.length).toBeLessThanOrEqual(377);
    expect(after.zones - before.zones).toBeLessThanOrEqual(120);
    expect(after.decor - before.decor).toBeLessThanOrEqual(1000);
    expect(legBudgetProblems(C.level)).toEqual([]);
  });

  it('every building is complete: a body, five roof courses and a porch or a front marker, one group', () => {
    for (const b of C.structures.checks.buildings) {
      const parts = C.structures.solids.filter((s) => s.group === b.group);
      expect(parts.filter((s) => s.tag === 'village-roof'), b.name).toHaveLength(5);
      const porch = parts.some((s) => s.tag === 'porch');
      const marker = C.structures.decor.some((d) => d.tag === 'village-front' && Math.abs(d.pos.x - (b.body.min.x + b.body.max.x) / 2) < 0.05 && Math.abs(d.pos.z - (b.body.min.z + b.body.max.z) / 2) < 0.05);
      expect(porch || marker, b.name).toBe(true);
    }
    expect(C.structures.checks.buildings.length).toBe(10); // the pond hut, six hamlet houses, the mill, two farmsteads
  });

  it('the squads: blades and archers, one heavy (the road north), every member on the leg', () => {
    const all = C.level.spawns.enemies.filter((e) => e.leg === 2 && e.id >= 2000);
    const by = (c: string) => all.filter((e) => (e.class ?? 'blade') === c).length;
    expect(all.length).toBe(10); // (J1 is the guard and one hidden blade: its second ambusher 2004 retired — the lead)
    expect(by('heavy')).toBe(1);
    expect(by('archer')).toBe(1);
    expect(new Set(all.map((e) => e.groupId)).size).toBe(4);
  });

  it('is deterministic', () => {
    const { applied: _applied, ...again } = { ...C.structures };
    void _applied;
    expect(journeyLeg2(C.ctx)).toEqual(again);
  });
});
