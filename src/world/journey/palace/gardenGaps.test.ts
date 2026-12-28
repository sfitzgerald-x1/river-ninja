// No tree or garden prop may pinch a walkable passage to 0.6..1.0 m (a gap a wide body like the Butcher, 0.84 m, routes into and wedges against).
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../../ascent/journey';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';

function gapXZ(a: { min: { x: number; z: number }; max: { x: number; z: number } }, b: { min: { x: number; z: number }; max: { x: number; z: number } }): number {
  const dx = Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x);
  const dz = Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z);
  return Math.hypot(dx, dz);
}

describe('garden walkable pinch-gap guard', () => {
  const L = buildJourney(1), up = palaceLift(L), fy = GARDEN_PLAN.floor + up;

  it('spring cherry #6356 keeps its id and stands >= 1.5 m clear of cherry-walk-pier #6046', () => {
    const pier = L.solids.find((s) => s.id === 6046 && s.tag === 'cherry-walk-pier');
    const tree = L.solids.find((s) => s.id === 6356 && s.tag === 'garden-tree-spring');
    expect(pier, 'cherry-walk-pier #6046').toBeDefined();
    expect(tree, 'garden-tree-spring #6356').toBeDefined();
    expect(gapXZ(pier!.box, tree!.box), 'pier-to-tree gap >= 1.5 m').toBeGreaterThanOrEqual(1.5);
  });

  it('no garden tree, rock, or lantern pinches a walkable gap into [0.60, 1.00] m', () => {
    const obs = L.solids.filter((s) =>
      s.box.max.x > -56.5 && s.box.min.x < 110 &&
      s.box.max.z > 824 && s.box.min.z < 896.5 &&
      s.box.max.y > fy + 0.25 && s.box.min.y < fy + 1.8 &&
      s.tag !== 'court-floor' && s.tag !== 'court-ice' && s.tag !== 'garden-water' &&
      s.tag !== 'tunnel-stair' && s.tag !== 'stone-lantern' && s.tag !== 'court-wall'
    );
    const isProp = (t = '') => t.startsWith('garden-tree') || t.includes('rock') || t.includes('lantern') || t === 'spring-door-tree';
    const pinches: string[] = [];
    for (let i = 0; i < obs.length; i++) {
      for (let j = i + 1; j < obs.length; j++) {
        const a = obs[i], b = obs[j];
        if (!isProp(a.tag) && !isProp(b.tag)) continue;
        const g = gapXZ(a.box, b.box);
        if (g >= 0.6 && g <= 1.0) {
          pinches.push(`${g.toFixed(2)}m: #${a.id}[${a.tag}] <-> #${b.id}[${b.tag}]`);
        }
      }
    }
    expect(pinches).toEqual([]);
  });
});
