// TWO CREASES IN THE PALACE'S COURTS, CLOSED (the combat coder's search with the real player, 2026-12-22; `PALACE_GROUND.crease`, `PALACE_RIM.ward`): the east ward's, where the
// floor dropped to the cliff's foot, and the notch in the rock at the upper ward's north-east corner, into which he jumped from the court (34 of 45).
//  - THE REAL PLAYER, let fall over both on a 25 cm grid, walking, sprinting, rolling and jumping into them, is never put back by the game and never held:
//    from wherever he ends he walks 3 m away again within 3 s;
//  - NO NEW HIGH GROUND: the ward's row stands as high as the floor in front of it; in the notch there is nowhere to stand;
//  - THE NOTCH went on behind the rock, north to the map's edge (z 977 – 989, where the combat coder's falls were still held): nowhere to stand in it;
//  - THE CONTROL (seed 1): with the creases as they were, the same falls and jumps are held at both, or this test would prove nothing.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { PALACE_CREASE_ON, PALACE_GROUND } from './palaceGround';
import { PALACE_RIM, PALACE_RIM_ON } from './palaceRim';
import { realPlayer } from './realTries.testkit';

type Way = 'walk' | 'sprint' | 'roll' | 'jump';
/** each: the floor he comes from (its height), the falls' box, and what he runs and jumps at */
const PLACES = [
  { name: "the east ward's crease", y: 69.3, falls: [95, 103.5, 895, 898.5], starts: [96, 102, 891, 895], at: [[98, 898], [98.6, 898], [99.2, 898], [99.7, 898], [101, 898]] },
  { name: "the upper ward's north-east corner", y: 78, falls: [55, 60.5, 951, 963], starts: [55, 59.4, 949.5, 953], at: [[59.7, 954.6], [59.6, 954.2], [59.6, 956], [59, 955]] },
] as const;

function held(seed: number, closed: boolean): { bad: Record<string, string[]>; tries: Record<string, number>; level: ReturnType<typeof buildJourney> } {
  PALACE_CREASE_ON.on = PALACE_RIM_ON.on = closed;
  let L: ReturnType<typeof buildJourney>;
  try {
    L = buildJourney(seed);
  } finally {
    PALACE_CREASE_ON.on = PALACE_RIM_ON.on = true;
  }
  const hf = new Heightfield(L.terrain);
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
  const { p } = realPlayer(sim);
  let back = 0;
  sim.events.on('playerReturned', () => back++);
  const step = (yaw: number, k: number, how: Way) => {
    const input = { ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: yaw } as ReturnType<typeof emptyInput>;
    if (how !== 'walk') input.down = { ...input.down, forward: true, sprint: true };
    if (how === 'roll') input.pressed = { ...input.pressed, dodge: k % 40 === 15 };
    if (how === 'jump') (input.down = { ...input.down, jump: k >= 4 && k < 34 }), (input.pressed = { ...input.pressed, jump: k === 4 || k === 24 });
    sim.step(input, FIXED_DT);
  };
  const bad: Record<string, string[]> = {};
  const tries: Record<string, number> = {};
  for (const P of PLACES) {
    const out: string[] = (bad[P.name] = []);
    tries[P.name] = 0;
    const free = (x: number, y: number, z: number) => !L.solids.some(({ box: b }) => b.max.y > y + 0.3 && b.min.y < y + 1.8 && x > b.min.x - 0.36 && x < b.max.x + 0.36 && z > b.min.z - 0.36 && z < b.max.z + 0.36);
    /** from where he is: back into the court, 3 m within 3 s (south; if something stands there, west or east of it) */
    const leaves = (what: string, was: number) => {
      const a = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      let away = false;
      for (const yaw of [Math.PI, -Math.PI / 2, Math.PI / 2]) {
        for (let k = 0; k < 60 && !away; k++) step(yaw, k, 'walk'), (away = Math.hypot(p.pos.x - a.x, p.pos.z - a.z) >= 3);
        if (away) break;
      }
      if (back > was) out.push(`${what}: put back, from about (${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)})`);
      else if (!away) out.push(`${what}: held at (${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)}), ${p.body.mode}`);
    };
    const [x0, x1, z0, z1] = P.falls;
    for (let z = z0; z <= z1; z += 0.25)
      for (let x = x0; x <= x1; x += 0.25) {
        const y = Math.max(...[-0.35, 0, 0.35].flatMap((a) => [-0.35, 0, 0.35].map((b) => hf.height(x + a, z + b)))) + 1.2;
        // (over the cliff itself he falls from its top, not into the court)
        if (y > P.y + 32 || !free(x, y, z)) continue;
        p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
        if (Math.hypot(p.pos.x - x, p.pos.z - z) > 0.01) continue;
        tries[P.name]++;
        const was = back;
        for (let k = 0; k < 90 && back === was; k++) sim.step(emptyInput(), FIXED_DT);
        leaves(`let fall at (${x}, ${z})`, was);
      }
    const [a0, a1, b0, b1] = P.starts;
    for (const how of ['walk', 'sprint', 'roll', 'jump'] as const)
      for (const [tx, tz] of P.at)
        for (let z = b0; z <= b1; z += 0.7)
          for (let x = a0; x <= a1; x += 1.1) {
            const y = hf.height(x, z);
            if (Math.abs(y - P.y) > 0.9 || !free(x, y, z)) continue;
            p.respawn({ x, y: y + 0.05, z }, sim.context(emptyInput(), FIXED_DT));
            tries[P.name]++;
            const was = back;
            const yaw = Math.atan2(tx - x, tz - z);
            for (let k = 0; k < 110 && back === was; k++) step(yaw, k, how);
            leaves(`${how} from (${x.toFixed(1)}, ${z.toFixed(1)}) at (${tx}, ${tz})`, was);
          }
  }
  return { bad, tries, level: L };
}

/** THE NOTCH BEHIND THE FACE'S NORTH END (x 60, z 977 to the map's edge, floor 77): every place there under the mountain's top flat enough to stand on, with 3° to spare */
const notch = (L: ReturnType<typeof buildJourney>): string[] => {
  const hf = new Heightfield(L.terrain);
  const out: string[] = [];
  for (let z = 977; z <= 989; z += 0.125) for (let x = 50; x <= 61.5; x += 0.125) if (hf.height(x, z) < 104 && hf.slopeDeg(x, z) <= 53.7) out.push(`(${x}, ${hf.height(x, z).toFixed(1)}, ${z})`);
  return out;
};

/** its lowest ground, z 978 to 988: a groove narrower than he is holds him without a place to stand in it */
const notchFloor = (L: ReturnType<typeof buildJourney>): number => {
  const hf = new Heightfield(L.terrain);
  let low = Infinity;
  for (let z = 978; z <= 988; z += 0.25) for (let x = 50; x <= 61.5; x += 0.25) low = Math.min(low, hf.height(x, z));
  return low;
};

describe("the creases in the palace's courts", () => {
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}: nobody is held or put back`, () => {
      const { bad, tries, level } = held(seed, true);
      const hf = new Heightfield(level.terrain);
      const W = PALACE_GROUND.crease;
      const N = PALACE_RIM.ward;
      const high: string[] = [];
      for (let x = W.x0; x <= W.x1; x += 0.25) if (hf.height(x, W.z) > hf.height(x, W.like) + 0.3) high.push(`the ward's row at x ${x}: ${hf.height(x, W.z).toFixed(2)} over ${hf.height(x, W.like).toFixed(2)}`);
      // (up to 100: over that it is the mountain's top, out of anybody's reach)
      for (let z = N.z + 0.5; z <= N.z + 8; z += 0.12) for (let x = N.x0; x <= N.x1 + 1.9; x += 0.12) if (hf.height(x, z) > 79 && hf.height(x, z) < 100 && hf.slopeDeg(x, z) <= 60) high.push(`the face at (${x.toFixed(2)}, ${z.toFixed(2)}): ${hf.slopeDeg(x, z).toFixed(0)}°`);
      for (const P of PLACES) console.log(`PALACE CREASE seed ${seed}, ${P.name}: ${tries[P.name]} falls and runs, ${bad[P.name].length} held or put back`);
      expect(high.slice(0, 8), 'new high ground').toEqual([]);
      const left = notch(level);
      console.log(`PALACE CREASE seed ${seed}, the notch behind the face: ${left.length} places to stand, lowest ground ${notchFloor(level).toFixed(1)}`);
      expect(left.slice(0, 8), 'the notch behind the face').toEqual([]);
      expect(notchFloor(level), 'the notch is filled').toBeGreaterThan(100);
      for (const P of PLACES) {
        expect(tries[P.name]).toBeGreaterThan(300);
        expect(bad[P.name].slice(0, 12), P.name).toEqual([]);
      }
    }, 1_200_000);

  // THE NOTCH'S LAST TWO METRES, x 56 – 60, z 988 – 990, stay open: the map's last row keeps its height, the far mountains join on there. Nobody stands in
  // it, and he could only come over the rock's top, 107 m and more. ACCEPTED BY NAME (the lead) as long as a body in it is freed: put back within 2 s,
  // unhurt, into the court he came from. He stands in the court first, as in the shared drops (`realTries.testkit.ts`): put into the air by a respawn he has
  // no safe ground behind him, and nothing could put him back.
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

  it('the control, seed 1: as they were, both hold him', () => {
    const { bad, tries, level } = held(1, false);
    console.log(`PALACE CREASE CONTROL seed 1, the notch behind the face: ${notch(level).length} places to stand, lowest ground ${notchFloor(level).toFixed(1)}`);
    expect(notch(level).length).toBeGreaterThan(0);
    expect(notchFloor(level)).toBeLessThan(80);
    for (const P of PLACES) console.log(`PALACE CREASE CONTROL seed 1, ${P.name}: ${tries[P.name]} falls and runs, ${bad[P.name].length} held or put back: ${bad[P.name].slice(0, 4).join('; ')}`);
    for (const P of PLACES) expect(bad[P.name].length, P.name).toBeGreaterThan(0);
  }, 1_200_000);
});
