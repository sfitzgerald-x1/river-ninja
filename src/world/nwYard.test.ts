// THE NORTH-WEST YARD HAS NO GROOVE (the lead, 2026-12-22; `palaceGround.ts` (5)): the level ground ended at z 932 and dropped to 69.5 before the
// rock rose at z 935: he slid into it and stuck, until the game put him back (World Construction's trace: 23 times). Now the floor runs level
// to the rock and to the stairwell's wall:
//  - LEVEL: 72.5 (12 m higher in the new valley) all over the yard, x −57 … −33.4, z 920 … 934.4, every 25 cm;
//  - THE REAL PLAYER let fall over it on a 25 cm grid, and walking, sprinting and rolling into its north and east edges, is never put back
//    and never held: from every place he walks 3 m away again within 3 s.
// Seeds 1 – 3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { NORTH_LIFT } from './northLift';
import { realPlayer } from './realTries.testkit';

/** the yard's floor: 72.5 as the palace is built, and the new valley raises all of it */
const LIFT = NORTH_LIFT.on ? NORTH_LIFT.dy : 0, FLOOR = 72.5 + LIFT;

describe("the palace's north-west yard", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: level to the rock; nobody is held or put back`, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      // (two lists, so that a floor at the wrong height cannot hide a place that holds him)
      const uneven: string[] = [], bad: string[] = [];
      const note = (s: string) => { bad.push(s); };
      for (let z = 920; z <= 934.4; z += 0.25) for (let x = -57; x <= -33.4; x += 0.25) if (Math.abs(hf.height(x, z) - FLOOR) > 0.12 && z < 934) uneven.push(`the floor at (${x}, ${z}) stands at ${hf.height(x, z).toFixed(2)}`);
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      let back = 0;
      sim.events.on('playerReturned', () => back++);
      const free = (x: number, z: number) => !L.solids.some(({ box: b }) => b.max.y > FLOOR + 0.4 && b.min.y < FLOOR + 1.8 && x > b.min.x - 0.36 && x < b.max.x + 0.36 && z > b.min.z - 0.36 && z < b.max.z + 0.36);
      const step = (yaw: number, k: number, how: 'walk' | 'sprint' | 'roll') => {
        const input = { ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: yaw } as ReturnType<typeof emptyInput>;
        if (how !== 'walk') input.down = { ...input.down, forward: true, sprint: true };
        if (how === 'roll') input.pressed = { ...input.pressed, dodge: k % 40 === 25 };
        sim.step(input, FIXED_DT);
      };
      /** from where he is: south, into the yard, 3 m within 3 s */
      const leaves = (what: string) => {
        const a = { x: p.pos.x, z: p.pos.z };
        const was = back;
        for (let k = 0; k < 180; k++) {
          step(Math.PI, k, 'walk');
          if (Math.hypot(p.pos.x - a.x, p.pos.z - a.z) >= 3) break;
        }
        // (a wall south of him: the yard's own; along it then)
        if (Math.hypot(p.pos.x - a.x, p.pos.z - a.z) < 3) for (let k = 0; k < 180 && Math.hypot(p.pos.x - a.x, p.pos.z - a.z) < 3; k++) step(a.x < -45 ? Math.PI / 2 : -Math.PI / 2, k, 'walk');
        if (Math.hypot(p.pos.x - a.x, p.pos.z - a.z) < 3) note(`${what}: held at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.body.mode}`);
        if (back > was) note(`${what}: put back on the way out from (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);
      };
      let falls = 0;
      for (let z = 929; z <= 935.5; z += 0.25)
        for (let x = -56.5; x <= -33.9; x += 0.25) {
          if (!free(x, z)) continue;
          const y = Math.max(...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => Math.min(hf.height(x + a, z + b), 90 + LIFT)))) + 1.2;
          p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
          if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.01) continue;
          falls++;
          const was = back;
          for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
          if (back > was) note(`let fall at (${x}, ${z}): put back`);
          else if (falls % 5 === 0) leaves(`let fall at (${x}, ${z})`);
        }
      let runs = 0, onFloor = 0;
      for (const how of ['walk', 'sprint', 'roll'] as const)
        for (let x = -56; x <= -34.5; x += 0.75)
          for (const yaw of [0, 0.5, -0.5]) {
            if (!free(x, 927)) continue;
            p.respawn({ x, y: FLOOR + 0.05, z: 927 }, sim.context(emptyInput(), FIXED_DT));
            runs++;
            if (Math.abs(p.pos.y - FLOOR) < 0.2 && Math.hypot(p.pos.x - x, p.pos.z - 927) < 0.01) onFloor++;
            const was = back;
            for (let k = 0; k < 150; k++) step(yaw, k, how);
            if (back > was) note(`${how} north from x ${x}, yaw ${yaw}: put back`);
            leaves(`${how} north from x ${x}, yaw ${yaw}`);
          }
      console.log(`NW YARD seed ${seed}: ${falls} falls, ${runs} runs into the north edge, ${onFloor} from the floor at ${FLOOR}; put back ${back} times; held or put back ${bad.length}: ${bad.slice(0, 8).join(' | ') || 'nowhere'}; uneven places ${uneven.length}`);
      expect(bad.slice(0, 20), `${bad.length} places hold him or give him back`).toEqual([]);
      expect(uneven.slice(0, 20), `${uneven.length} uneven places`).toEqual([]);
      expect(falls).toBeGreaterThan(2000);
      expect(runs).toBeGreaterThan(200);
      expect(onFloor, 'every run starts on the floor').toBe(runs);
      expect(back).toBe(0);
    }, 1_200_000);
});
