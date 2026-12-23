// THE END OF THE CREASE NORTH OF THE PALACE'S UPPER WARD: what is left of the notch behind the ward's rock (`palaceRim.ts`), the map's last two metres,
// x 56 to 60, z 988 to 990. The rock beside it was raised, the last row was not: the far mountains join on there. Nobody gets there by himself.
// WITHOUT A RETURN ZONE THIS IS RED: on every seed 240 of 470 bodies were still in it after 8 s (the long run of 2026-12-23). The palace owner lays
// the zone, x 50 to 61, z 988 to 990, y 84 to 106 (`deepWater`, `returnOnly`): this row turns green with it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { realPlayer } from './realTries.testkit';

describe("the palace: the end of the upper ward's crease", () => {
  // A body in it is put back within 2 s, unhurt, into the court he came from. He stands in the court first, as in the shared drops
  // (`realTries.testkit.ts`): put into the air by a respawn he has no safe ground behind him, and nothing could put him back.
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}: the notch's end at the map's edge lets him go`, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      const COURT = { x: 57, y: 78, z: 951 };
      const returns: { x: number; y: number; z: number }[] = [];
      sim.events.on('playerReturned', (e) => void returns.push({ ...e.pos }));
      const spots: [number, number][] = [[57.9, 988.4], [58.2, 989.7]]; // (the combat coder's)
      for (let x = 56; x <= 60; x += 0.5) for (const z of [988.2, 988.6, 989, 989.4, 989.7]) spots.push([x, z]);
      const bad: string[] = [];
      let [drops, freed, out, longest] = [0, 0, 0, 0];
      for (const [x, z] of spots)
        for (const attack of [false, true])
          for (const yaw of [null, 0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
            p.respawn(COURT, sim.context(emptyInput(), FIXED_DT));
            for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
            const y = Math.max(...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => hf.height(x + a, Math.min(989.9, z + b))))) + 1.2;
            Object.assign(p.pos, { x, y: y + 12, z });
            for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
            Object.assign(p.pos, { x, y, z });
            Object.assign(p.vel, { x: 0, y: 0, z: 0 });
            returns.length = 0;
            const hp = p.hp();
            const what = `(${x}, ${z}), ${yaw === null ? 'no direction' : `${Math.round((yaw * 180) / Math.PI)}° held`}${attack ? ', attacks' : ''}`;
            drops++;
            /** since when he is within half a metre of one place */
            let at = { ...p.pos };
            let since = 0;
            let k = 0;
            for (; k < 480 && !returns.length; k++) {
              const input = { ...emptyInput(), move: { x: 0, y: yaw === null ? 0 : 1 }, cameraYaw: yaw ?? 0 } as ReturnType<typeof emptyInput>;
              if (yaw !== null) input.down = { ...input.down, forward: true };
              if (attack && k % 24 < 3) (input.down = { ...input.down, attack: true }), (input.pressed = { ...input.pressed, attack: k % 24 === 0 });
              sim.step(input, FIXED_DT);
              if (returns.length) longest = Math.max(longest, (k - since) * FIXED_DT);
              else if (Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) > 0.5) (at = { ...p.pos }), (since = k);
            }
            if (returns.length) {
              freed++;
              const b = returns[0];
              if (Math.hypot(b.x - COURT.x, b.z - COURT.z) > 4 || Math.abs(b.y - COURT.y) > 1) bad.push(`${what}: put back to (${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)}), not into the court`);
              if (p.hp() < hp) bad.push(`${what}: hurt`);
              if ((k - 1 - since) * FIXED_DT > 2.2) bad.push(`${what}: held for ${((k - 1 - since) * FIXED_DT).toFixed(1)} s at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)})`);
            } else if (p.body.grounded && p.pos.y > 104) out++; // (on the rock's top: he walks away)
            else bad.push(`${what}: still there after 8 s, at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.body.mode}, there for ${((k - since) * FIXED_DT).toFixed(1)} s`);
          }
      console.log(`PALACE CREASE END seed ${seed}: ${drops} drops, ${freed} put back into the court, ${out} out on the rock's top, held for ${longest.toFixed(1)} s at most; ${bad.length} faults: ${bad.slice(0, 6).join('; ')}`);
      expect(drops).toBe(470);
      expect(bad.slice(0, 12)).toEqual([]);
    }, 1_200_000);
});
