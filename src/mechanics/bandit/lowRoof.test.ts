// A BANDIT UNDER A LOW ROOF: on the bank under the toll bridge beside the Bandit King's fort there is a hand's breadth over his head. The shared steerer looks along every direction with the
// body lifted by a step, which fits nowhere there, and one of the King's men stood on that spot for minutes with the player in sight (seed 5 of the moat's bench; the same without the moat).
import { describe, expect, it } from 'vitest';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal } from './kingkit';

const level = buildJourney(1);
const spawn = level.spawns.enemies.find((e) => e.boss === 'banditKing')!;
const SPOT = { x: 25.9, y: 3.82, z: -145.9 };

describe('one of the Bandit King\'s men under the toll bridge', () => {
  it.each([
    ['in the court', [0, -148]],
    ['7 m off in the river', [21.3, -151.3]],
    ['on the road in the north', [0, -110]],
  ] as [string, [number, number]][])('the player %s: he comes out from under it', (_, player) => {
    const w = setupReal([{ ...spawn }], { x: 0, y: spawn.pos.y, z: -148 }, structuredClone(level), 0, { henchmen: true, check: false });
    const p = w.player, gates = new GateController(w.sim, { swing: true });
    const on = (x: number, z: number): Vec3 => ({ x, y: w.sim.physics.groundHeight(x, z, 6.6).y + 0.01, z });
    const step = (at: Vec3) => {
      Object.assign(p.pos, at);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      p.health.hp = p.health.max;
      gates.step();
      w.step(scriptedInput([], [], [], 0));
    };
    for (let i = 0; i < 300; i++) step(on(0, -148));
    const man = w.king().henchmenList().find((m) => m.alive())!;
    Object.assign(man.pos, SPOT);
    Object.assign(man.vel, { x: 0, y: 0, z: 0 });
    const place = on(...player);
    let far = 0;
    for (let i = 0; i < 10 * 60; i++) {
      step(place);
      far = Math.max(far, Math.hypot(man.pos.x - SPOT.x, man.pos.z - SPOT.z));
    }
    expect(man.alive()).toBe(true);
    expect(far, 'm he got away from the spot in 10 s').toBeGreaterThan(3);
  }, 120_000);
});
