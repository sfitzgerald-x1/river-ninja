// THE BANDIT KING'S CAMP (lead 88a18baa — a user ruling: the King and his henchmen CHASE the player anywhere on foot):
// the real player never sticks on the valley side's toe south of the camp — it walks away from it on foot, every way;
// and a walker in the low river margin under the camp's east bank (2.5–3 m under the pad) has a way back up onto the pad
// within 20 m of anywhere along the bank — the ramps at the bank's north and south ends.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { ascent1ADraft } from '../../world/relief.draft';
import { buildAscentPreview } from '../../world/relief';
import { driveFlow } from './flowDriver';

vi.setConfig({ testTimeout: 600_000 });

const run = (seed: number, from: [number, number], line: [number, number][]) => {
  const lv = structuredClone(buildAscentPreview(ascent1ADraft(), seed, { trees: false, seals: false }).level);
  const sim = new Sim(lv);
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  const [x, z] = from;
  const yaw = yawOf({ x: line[0][0] - x, y: 0, z: line[0][1] - z });
  player.teleport({ x, y: sim.physics.groundHeight(x, z, 1e4).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT), yaw);
  for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
  const r = driveFlow(sim, player, [{ x, z }, ...line.map(([lx, lz]) => ({ x: lx, z: lz }))], { legTimeout: 8 });
  return { r, at: { ...player.motor.pos } };
};

describe("the Bandit King's camp: no stick on the toe, a way back up from the river margin", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the toe at (−32, −166) — walks away north, north-east, north-west`, () => {
      for (const [x, z] of [[-31.6, -165.6], [-36, -165.6], [-26, -165.6]] as [number, number][])
        for (const to of [[x, -150], [x + 12, -156], [x - 12, -156]] as [number, number][]) {
          const { r, at } = run(seed, [x, z], [to]);
          expect(r.ok, `toe (${x}, ${z}) → (${to}): ${r.failure} at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)})`).toBe(true);
        }
    });
  for (const seed of [1, 2])
    it(`seed ${seed}: from the river margin under the east bank, back up onto the pad (≤ 20 m to a ramp)`, () => {
      // (the fort, FORT_BLUFF: back in by the north breach (x −12 … −4) across its causeway, or by the south ditch's
      // crossing at x 0 — its wall opening is the structures coder's)
      const outs: [[number, number], [number, number][]][] = [
        [[17.6, -123], [[18.5, -116], [12, -113], [-8, -114], [-8, -130]]],
        [[19, -140], [[19, -121], [18.5, -116], [12, -113], [-8, -114], [-8, -130]]],
        [[19, -155], [[18, -163], [6, -164], [0, -165], [0, -150]]],
      ];
      for (const [from, line] of outs) {
        const { r, at } = run(seed, from, line);
        expect(r.ok, `margin (${from}) → pad: ${r.failure} at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)})`).toBe(true);
        expect(at.y, 'ends on the pad').toBeGreaterThan(5.9);
      }
    });
});
