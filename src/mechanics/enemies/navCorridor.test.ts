// NAV PER-SURFACE TRIANGLE-INEQUALITY DOMINANCE (Captain + Mechanics Lead, 24 Dec):
// `NavGraph.isDominated()` skips re-expanding any surface (GROUND or raised platform) from an arrival `(pos, cost)`
// already dominated by an earlier expansion `(px, pz, pc)` on that surface (`pc + walk(p, pos) <= cost + 1e-6`).
// Fixes K3 route exhaustion (#746 Waystation village: 4000 -> 865 work), cuts 12-red tower peak work 2099 -> 847,
// and drops dense-place budget hits to 0 everywhere except 20 probes on one 24-link Bandit King fort stair flight.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { navFor, PURSUIT } from './nav';

describe('nav per-surface dominance pruning (dense villages & forts)', () => {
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

  it('seed-1 dense-place census: 0 budget hits at Waystation, Empress, Ronin, Palace; <= 20 at Bandit King fort (named 24-link stair flight 120->..->76)', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
    const nav = navFor(ph);
    const regions: [string, number, number, number, number, number][] = [
      ['Waystation / Red Gates', 15, 75, 345, 435, 0],
      // Named exception (next piece): 20 probes on one 24-link Bandit King fort stair flight
      // `kickUp(-1->435) -> drop(435->120) -> walk(120->118->...->76)` (~60 m detour, 5.5k-9k relaxations).
      ['Bandit King Fort', -65, 25, -180, -70, 20],
      ['Empress Castle', -40, 60, 180, 310, 0],
      ['Hollow Ronin Fort', 10, 90, 470, 560, 0],
      ['Palace Courts', -45, 65, 780, 940, 0],
    ];
    let maxWork = 0;
    for (const [name, x0, x1, z0, z1, maxBudgetHits] of regions) {
      const surfs = [...new Set(nav.links.filter((l) => l.to !== -1 && l.end.x >= x0 && l.end.x <= x1 && l.end.z >= z0 && l.end.z <= z1).map((l) => l.to))].slice(0, 12);
      let pairs = 0, found = 0, budgetHit = 0, trueNoWay = 0;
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
          if (r) {
            found++;
          } else {
            const sw = PURSUIT.routeWork, se = PURSUIT.maxExpansions;
            (PURSUIT as { routeWork: number; maxExpansions: number }).routeWork = 100000;
            (PURSUIT as { routeWork: number; maxExpansions: number }).maxExpansions = 10000;
            const rb = nav.route({ x: sx, y: g.y, z: sz }, -1, target, sid);
            (PURSUIT as { routeWork: number; maxExpansions: number }).routeWork = sw;
            (PURSUIT as { routeWork: number; maxExpansions: number }).maxExpansions = se;
            if (rb) budgetHit++; else trueNoWay++;
          }
        }
      }
      console.log(`NAV_CENSUS [${name}]: ${found}/${pairs} found, budgetHit=${budgetHit} (bar <= ${maxBudgetHits}), trueNoWay=${trueNoWay}`);
      expect(budgetHit, `${name} budget hits`).toBeLessThanOrEqual(maxBudgetHits);
    }
    console.log(`NAV_CENSUS maxWork=${maxWork} (bar <= ${PURSUIT.routeWork})`);
    expect(maxWork, 'every single query stays within PURSUIT.routeWork').toBeLessThanOrEqual(PURSUIT.routeWork);
  }, 120_000);
});
