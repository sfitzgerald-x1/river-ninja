// NAV GROUND DOMINANCE (Captain + Mechanics Lead, 24 Dec): triangle-inequality pruning in NavGraph.relax() skips
// re-expanding all GROUND links after dropping back to GROUND when the query started on GROUND (cost >= direct walk).
// Fixes K3 route exhaustion (#746 Waystation village: 428 ground links, 4000 -> 921 work) and recovers 60+ routes in
// dense forts without increasing PURSUIT.routeWork or losing any route.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { navFor, PURSUIT } from './nav';

describe('nav ground-dominance pruning (dense villages & forts)', () => {
  it('K3 route near the red gates village (38.2, 51.0, 424.1) -> (36.0, 47.87, 408.7) surface 53: found well within routeWork = 4000', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const r0 = nav.relaxed;
    const r = nav.route({ x: 38.2, y: 51.0, z: 424.1 }, -1, { x: 36.0, y: 47.87, z: 408.7 }, 53);
    const work = nav.relaxed - r0;
    console.log(`NAV_K3: route=${r ? r.map((l) => `${l.kind}(${l.from}->${l.to})`).join(' -> ') : 'NULL'}, work=${work}`);
    expect(r, 'K3 two-link route over terrace found with Waystation village present').not.toBeNull();
    expect(r!.length).toBeLessThanOrEqual(3);
    expect(work, 'K3 query stays well within PURSUIT.routeWork').toBeLessThan(PURSUIT.routeWork);
  }, 120_000);

  it('seed-1 dense-place census (Waystation, King Fort, Empress Castle, Ronin Fort): every query stays within routeWork and recovers dense routes', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const regions: [string, number, number, number, number][] = [
      ['Waystation / Red Gates', 15, 75, 345, 435],
      ['Bandit King Fort', -65, 25, -180, -70],
      ['Empress Castle', -40, 60, 180, 310],
      ['Hollow Ronin Fort', 10, 90, 470, 560],
    ];
    let totalFound = 0, maxWork = 0;
    for (const [name, x0, x1, z0, z1] of regions) {
      const surfs = [...new Set(nav.links.filter((l) => l.to !== -1 && l.end.x >= x0 && l.end.x <= x1 && l.end.z >= z0 && l.end.z <= z1).map((l) => l.to))].slice(0, 12);
      let pairs = 0, found = 0;
      for (const sid of surfs) {
        const target = nav.links.find((l) => l.to === sid)!.end;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const sx = target.x + Math.cos(a) * 14, sz = target.z + Math.sin(a) * 14;
          const g = ph.groundHeight(sx, sz, target.y + 5);
          if (!Number.isFinite(g.y) || g.solid !== null) continue;
          pairs++;
          const w0 = nav.relaxed;
          const r = nav.route({ x: sx, y: g.y, z: sz }, -1, target, sid);
          const w = nav.relaxed - w0;
          if (w > maxWork) maxWork = w;
          if (r) found++;
        }
      }
      totalFound += found;
      console.log(`NAV_CENSUS [${name}]: ${found}/${pairs} routes found`);
    }
    expect(totalFound, 'dense places find routes').toBeGreaterThan(100);
    expect(maxWork, 'every single query stays within PURSUIT.routeWork').toBeLessThanOrEqual(PURSUIT.routeWork);
  }, 120_000);
});
