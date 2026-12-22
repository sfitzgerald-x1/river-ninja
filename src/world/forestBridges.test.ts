// THE VALLEY's BRIDGES (`forestBridges.ts`), seeds 1–12 with `JOURNEY_LONG=1`, else seed 1. Per bridge:
//  - the shared bridge rule (`bridgeProblems`: the whole water spanned, dry bearing at both ends, a bank within a step);
//  - the REAL player runs across it both ways, down the middle and along each edge, at a sprint: he arrives, never leaves the
//    boards, is never stopped and never drops into the water;
//  - in the water under and beside it he can wade out on either bank.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { bridgeProblems } from './ascent/validate';
import { addForestBridges, BANK_STEP, FOREST_BRIDGES, FOREST_BRIDGES_OF } from './forestBridges';
import { FOREST_GROUND_ON } from './forestGround';
import { longForm } from './journey/mode';
import { VALLEY_GORGE } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];

/** the valley with its bridges: the finished level's own once the build calls them, else built here on the old floor without
 *  the spur (the new valley's lower ground) */
function valley(seed: number): Level {
  const L = buildJourney(seed);
  if (FOREST_BRIDGES_OF.has(L)) return L;
  FOREST_GROUND_ON.on = false;
  try {
    const M = buildJourney(seed);
    M.solids = M.solids.filter((s) => s.tag !== 'spur-slit' && s.tag !== 'stepping-stone' && s.tag !== 'stream-stone');
    addForestBridges(M);
    return M;
  } finally {
    FOREST_GROUND_ON.on = true;
  }
}

describe("the valley's bridges", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const L = valley(seed);
      L.spawns.enemies = [];
      const phys = new PhysicsWorld(L);
      const built = FOREST_BRIDGES_OF.get(L)!;
      // (with the gorge, the upper crossing is the broken bridge: `brokenBridge.test.ts`)
      expect(built.map((b) => b.id)).toEqual(FOREST_BRIDGES.filter((b) => !VALLEY_GORGE.on || b.z < VALLEY_GORGE.z0).map((b) => b.id));
      const bad: string[] = [];
      const rule = bridgeProblems(L, phys).filter((m) => built.some((b) => m.startsWith(`bridge deck ${b.solid} `)));
      bad.push(...rule);
      const sim = new Sim(L);
      const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, maxHp: 999 });
      sim.add(p);
      const put = (x: number, z: number) => {
        p.respawn({ x, y: sim.physics.groundHeight(x, z).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
      };
      for (const b of built) {
        const { min, max } = b.box;
        const banks = [min.x - 0.3, max.x + 0.3].map((x) => phys.terrainHeight(x, (min.z + max.z) / 2));
        const step = Math.max(...banks.map((q) => max.y - q));
        if (step > BANK_STEP) bad.push(`${b.id}: ${step.toFixed(2)} m down to a bank`);
        const times: string[] = [];
        for (const dir of [1, -1])
          for (const z of [(min.z + max.z) / 2, min.z + 0.5, max.z - 0.5]) {
            const from = dir > 0 ? min.x - 2.5 : max.x + 2.5;
            const to = dir > 0 ? max.x + 2 : min.x - 2;
            put(from, z);
            let slow = 0;
            let wet = false;
            let k = 0;
            for (; k < 600 && (to - p.pos.x) * dir > 0; k++) {
              sim.step(inp({ yaw: (dir * Math.PI) / 2, down: ['forward', 'sprint'] as Action[] }), FIXED_DT);
              if (k > 40 && Math.abs(p.vel.x) < 6) slow++;
              if (p.pos.x > min.x + 0.4 && p.pos.x < max.x - 0.4 && p.pos.y < max.y - 0.1) wet = true;
            }
            if (k >= 600 || slow || wet) bad.push(`${b.id}: the run ${dir > 0 ? 'east' : 'west'} along z ${z}: ${k >= 600 ? `stopped at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})` : wet ? 'left the boards' : `slowed for ${slow} ticks`}`);
            times.push((k * FIXED_DT).toFixed(1));
          }
        // (out of the water: from midstream under the deck and 4 m either side of it, to each bank)
        const mid = (min.x + max.x) / 2;
        for (const z of [min.z - 4, (min.z + max.z) / 2, max.z + 4])
          for (const dir of [1, -1]) {
            put(mid, z);
            if (z > min.z && z < max.z) p.respawn({ x: mid, y: phys.terrainHeight(mid, z) + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
            let k = 0;
            const dry = () => p.motor.grounded && !phys.waterAt(p.pos.x, p.pos.z);
            for (; k < 900 && !dry(); k++) sim.step(inp({ yaw: (dir * Math.PI) / 2, down: ['forward'] as Action[] }), FIXED_DT);
            if (k >= 900) bad.push(`${b.id}: from the water at z ${z} he does not get out ${dir > 0 ? 'east' : 'west'} (at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}))`);
          }
        const w = phys.waterAt(mid, (min.z + max.z) / 2);
        console.log(`BRIDGE seed ${seed} ${b.id}: x ${min.x} … ${max.x}, z ${min.z} … ${max.z}, top ${max.y.toFixed(2)} over water at ${w?.surfaceY.toFixed(2)} (${w?.depth.toFixed(2)} m deep); banks ${banks.map((q) => q.toFixed(2)).join(' / ')}; crossings ${times.join(', ')} s; faults ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`);
      }
      expect(bad).toEqual([]);
    });
});
