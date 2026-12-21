// NO PLACE INSIDE THE BOUNDS WHERE NO HUNTER CAN ARRIVE (the lead's level rule, from the boss reviewer's read: a player on the
// floor of a walled hollow is never struck if the hunt's arrival search finds no appear point). `forestTops` covers the
// tops; this is its other half. On a 1 m grid of every cell a body can stand on or wade (`huntReach`: the walker's floor,
// between the open edges) inside the hunt's bounds and outside its glades, on the 12 seeds, the hunt's OWN arrival search
// (the boss coder's `huntArrivalExists(level, at)`, `rn/phantom-ambush-hunt` b8e43637) finds an appear point: zero
// unanswerable cells. Skips, saying so, on a head without that export (the lead assembles the forest head with both).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { FOREST_HUNT, huntReach, inPolygon } from './forestHunt';

const phantom = (await import('../../mechanics/phantom/phantom')) as Record<string, unknown>;
const arrive = phantom.huntArrivalExists as ((level: Level, at: Vec3) => boolean) | undefined;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

describe('every standable or wadeable cell inside the hunt is one a hunter can arrive for (the lead\'s rule)', () => {
  if (!arrive) {
    it.skip('the hunt\'s arrival search (`huntArrivalExists`, rn/phantom-ambush-hunt) is not on this head: skipped until the forest head carries both', () => {});
    return;
  }
  for (const seed of SEEDS)
    it(`seed ${seed}: zero unanswerable cells (1 m)`, { timeout: 1_800_000 }, () => {
      const L = buildJourney(seed);
      const hunt = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
      const reach = huntReach(L);
      const phys = new PhysicsWorld(L);
      const bad: string[] = [];
      let n = 0;
      const t0 = performance.now();
      const xs = hunt.bounds.map((p) => p.x);
      const zs = hunt.bounds.map((p) => p.z);
      for (let x = Math.ceil(Math.min(...xs)); x <= Math.max(...xs); x++)
        for (let z = Math.ceil(Math.min(...zs)); z <= Math.max(...zs); z++) {
          if (!reach.has(x, z) || !inPolygon(hunt.bounds, x, z)) continue;
          if ((hunt.glades ?? []).some((g) => Math.hypot(x - g.pos.x, z - g.pos.z) <= g.radius)) continue;
          const top = phys.groundHeight(x, z);
          if (!Number.isFinite(top.y)) continue;
          n++;
          if (!arrive(L, { x, y: top.y, z })) bad.push(`(${x}, ${top.y.toFixed(2)}, ${z})`);
        }
      const ms = performance.now() - t0;
      console.log(`ARRIVAL seed ${seed}: ${n} cells, ${bad.length} unanswerable; ${(ms / 1000).toFixed(1)} s (${((ms / Math.max(1, n)) * 1000).toFixed(0)} µs a call)${bad.length ? ': ' + bad.slice(0, 30).join(' ') : ''}`);
      expect(bad.slice(0, 30)).toEqual([]);
    });
});
