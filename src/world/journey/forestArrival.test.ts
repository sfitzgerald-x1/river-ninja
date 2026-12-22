// NO PLACE INSIDE THE BOUNDS WHERE NO HUNTER CAN ARRIVE (the lead's level rule, from the boss reviewer's read: a player on the
// floor of a walled hollow is never struck if the hunt's arrival search finds no appear point). `forestTops` covers the
// tops; this is its other half. On a 1 m grid of every cell a body can stand on or wade (`huntReach`: the walker's floor,
// between the open edges) inside the hunt's bounds and outside its glades, on the 12 seeds, the hunt's OWN arrival search
// (the boss coder's `huntArrivalExists(level, at)`, `rn/phantom-ambush-hunt` b8e43637) finds an appear point: zero
// unanswerable cells. A cell where a solid crowds the body's footprint counts only if a real body placed there stands (the
// motor's test, as the movement coder's placed stands): D6's 0.40 m slit is no place to stand (the lead's ruling).
// Skips, saying so, on a head without that export (the lead assembles the forest head with both).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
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
      // (a place he can STAND — the motor's own test, as the movement coder's placed stands: where a solid overlaps the body's
      // footprint (r 0.35 m) above the ground, a real body is placed there and must be grounded on that ground after 4 ticks;
      // a cell where it is not (inside D6's 0.40 m slit, a wedge between boxes) is no place to stand and is skipped, and listed)
      const sim = new Sim(structuredClone(L));
      const body = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
      sim.add(body);
      const R = 0.35;
      const crowded = (x: number, z: number, y: number) =>
        L.solids.find((so) => so.box.max.y > y + 0.05 && so.box.min.y < y + 1.7 && Math.hypot(Math.max(so.box.min.x - x, 0, x - so.box.max.x), Math.max(so.box.min.z - z, 0, z - so.box.max.z)) < R);
      const stands = (x: number, y: number, z: number) => {
        body.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 4; k++) sim.step(emptyInput(), FIXED_DT);
        return body.motor.grounded && Math.hypot(body.pos.x - x, body.pos.z - z) < 0.3 && Math.abs(body.pos.y - y) < 0.3;
      };
      const skipped: string[] = [];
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
          const by = crowded(x, z, top.y);
          // (a gap narrower than the body — TWO solids each inside the footprint by more than 0.1 m, as at the bottom of D6's
          // 0.40 m slit — is no place to stand whatever a body placed there does: the motor does not push a body out of boxes
          // on both sides, and no player can get in; one solid alone is the motor's own test, as before)
          const deep =
            L.solids.filter((so) => so.box.max.y > top.y + 0.05 && so.box.min.y < top.y + 1.7 && Math.hypot(Math.max(so.box.min.x - x, 0, x - so.box.max.x), Math.max(so.box.min.z - z, 0, z - so.box.max.z)) < R - 0.1).length >= 2;
          if (by && (deep || !stands(x, top.y, z))) {
            skipped.push(`(${x}, ${top.y.toFixed(2)}, ${z}) by ${by.tag ?? by.material ?? 'solid'} #${by.id}`);
            continue;
          }
          n++;
          if (!arrive(L, { x, y: top.y, z })) bad.push(`(${x}, ${top.y.toFixed(2)}, ${z})`);
        }
      const ms = performance.now() - t0;
      const notSlit = skipped.filter((q) => !/spur-slit/.test(q));
      console.log(`ARRIVAL seed ${seed}: skipped ${skipped.length} cells where no body stands (${skipped.length - notSlit.length} in D6's slit${notSlit.length ? '; OTHERS: ' + notSlit.join(' ') : ''})`);
      console.log(`ARRIVAL seed ${seed}: ${n} cells, ${bad.length} unanswerable; ${(ms / 1000).toFixed(1)} s (${((ms / Math.max(1, n)) * 1000).toFixed(0)} µs a call)${bad.length ? ': ' + bad.slice(0, 30).join(' ') : ''}`);
      expect(bad.slice(0, 30)).toEqual([]);
    });
});
