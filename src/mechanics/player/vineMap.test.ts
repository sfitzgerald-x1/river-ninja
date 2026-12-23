// EVERY VINE OF THE JOURNEY, run up to from the ground (user, 2026-12-23), straight and 30 degrees off to both sides: it takes hold of him and he
// comes up it. None may stop him at its foot. Levels are built once each; a new vine is tried here by itself.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { inp } from './testkit';

const DEG = Math.PI / 180;
describe('every vine takes hold of a runner', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, { timeout: 180_000 }, () => {
      const L = structuredClone(buildJourney(seed)) as Level;
      L.spawns.enemies = [];
      const sim = new Sim(L), ph = sim.physics, vines = L.solids.filter((s) => s.material === 'vine' && s.climbable), bad: string[] = [];
      let runs = 0, grabs = 0;
      for (const s of vines) {
        const b = s.box, a = b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z', l = a === 'x' ? 'z' : 'x';
        let mine = 0;
        for (const side of [1, -1])
          for (const deg of [0, 30, -30]) {
            const face = side > 0 ? b.max[a] : b.min[a], foot = { x: 0, y: 0, z: 0 }, v = { x: 0, y: 0, z: 0 };
            foot[a] = face + side * 0.4;
            foot[l] = (b.min[l] + b.max[l]) / 2;
            foot.y = ph.groundHeight(foot.x, foot.z, b.min.y + 1.2).y;
            if (b.max.y - foot.y < 1.5 || b.min.y > foot.y + 1.2) continue; // (nothing to climb from this ground)
            v[a] = foot[a] + side * 2.2 * Math.cos(deg * DEG);
            v[l] = foot[l] + 2.2 * Math.sin(deg * DEG);
            v.y = ph.groundHeight(v.x, v.z, foot.y + 1.5).y + 0.01;
            if (Math.abs(v.y - foot.y) > 1.2 || !ph.isFree(box3(v.x - 0.35, v.y + 0.02, v.z - 0.35, v.x + 0.35, v.y + 1.7, v.z + 0.35))) continue; // (no run-up)
            sim.actors = [];
            sim.player = null;
            const p = createPlayer({ spawn: v, yaw: 0 });
            sim.add(p);
            for (let k = 0; k < 6; k++) sim.step(inp({}), FIXED_DT);
            if (!p.motor.grounded) continue;
            mine++;
            const yaw = Math.atan2(foot.x - v.x, foot.z - v.z);
            let hold = -1, top = p.pos.y;
            for (let k = 0; k < 600 && !(hold >= 0 && p.motor.grounded && p.pos.y > b.max.y - 0.5); k++) {
              sim.step(inp({ yaw, down: ['forward'] }), FIXED_DT);
              if (hold < 0 && p.motor.mode === 'climb') hold = k;
              top = Math.max(top, p.pos.y);
            }
            if (hold >= 0) grabs++;
            if (hold < 0 || top < b.max.y - 1.8) bad.push(`vine #${s.id} at ${foot.x.toFixed(1)}, ${foot.y.toFixed(1)}, ${foot.z.toFixed(1)}, ${deg} degrees: ${hold < 0 ? 'no hold' : `held, but only up to ${top.toFixed(1)} of ${b.max.y.toFixed(1)}`}, ended ${p.motor.mode}`);
          }
        runs += mine;
        if (!mine) bad.push(`vine #${s.id}, y ${b.min.y.toFixed(1)} to ${b.max.y.toFixed(1)}: nowhere to run up to it`);
      }
      console.log(`VINES seed ${seed}: ${vines.length} vines, ${runs} runs, ${grabs} took hold, ${bad.length} wrong`);
      expect(vines.length).toBeGreaterThan(0);
      expect(bad).toEqual([]);
    });
});
