// jumpkit.slotChain / wallRun — the exported real-motor drivers the journey's tests use, on the journey's own cases:
// leg 3's ravine (a 3.2 m slot over a 36 m dry pit, two exchanges: WALL_RUN_DESIGN.required.slotGorge) and leg 2's 13.4 m
// gap with a runnable face (WALL_RUN_DESIGN.required.gorgeSprint 12 is the design width; 13.4 is inside the run's reach).
import { describe, expect, it } from 'vitest';
import { slotChain, wallRun } from './jumpkit';
import { slotSolids } from './slotReach';
import { rig } from './testkit';
import { level, W } from './wallReach';

const J = (s: number) => ({ ticks: 3, yaw: 0.1, seed: s });

describe('jumpkit.slotChain: a 3.2 m slot over a 36 m pit, two exchanges', () => {
  it('every one of 10 jittered tries crosses on exactly two exchanges (three runs), never above the 4.5 m lift cap', () => {
    for (let s = 0; s < 10; s++) {
      const r = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(slotSolids(3.2, 36, 0), -30) });
      const res = slotChain(r.sim, r.p, { wall: { from: { x: 1, z: -2 }, to: { x: 1, z: 38 } }, exchanges: 2, jitter: J(s) });
      expect(res.extraRun, `seed ${s}`).toBe(false);
      expect(res.runs.length, `seed ${s}`).toBe(3);
      expect(res.firstGround && res.firstGround.z >= 36 && Math.abs(res.firstGround.y) < 0.1, `seed ${s}: ${JSON.stringify(res.firstGround)}`).toBe(true);
      expect(res.maxRise).toBeLessThanOrEqual(4.5 + 0.01);
    }
  });
  it('one exchange does not cross it (the slot is required: two exchanges)', () => {
    const r = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(slotSolids(3.2, 36, 0), -30) });
    const res = slotChain(r.sim, r.p, { wall: { from: { x: 1, z: -2 }, to: { x: 1, z: 38 } }, exchanges: 1 });
    expect(!!res.firstGround && res.firstGround.z >= 36).toBe(false);
  });
});

describe('jumpkit.wallRun: a 13.4 m gap with a runnable face', () => {
  it('a sprint entry crosses it on the run alone, 10 jittered tries', () => {
    for (let s = 0; s < 10; s++) {
      const G = 13.4;
      const solids = [W(-12, -40, -20, 1, 0, 0, { material: 'stone' }), W(1, -40, -2, 1.6, 10, G + 4), W(-12, -40, G, 1, 0, G + 30, { material: 'stone' })];
      const r = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(solids, -30) });
      const res = wallRun(r.sim, r.p, { wall: { from: { x: 1, z: -2 }, to: { x: 1, z: G + 4 } }, entry: 'sprint', exit: 'jumpOff', target: { x: -1, z: G + 8 }, double: false, dash: false, aimAlong: 1.5, jitter: J(s) });
      // (standing on the far deck: feet at its top, the footprint past its edge — the approach deck ends at z 0)
      expect(!!res.firstGround && res.firstGround.z + 0.35 >= G && Math.abs(res.firstGround.y) < 0.1, `seed ${s}: ${JSON.stringify(res.firstGround)}`).toBe(true);
    }
  });
});
