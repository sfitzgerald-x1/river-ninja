// Shared ballistics `flightClear` rail filter: archers skip open rails by default (`isOpenRail`),
// while callers that treat rails as solid (such as the Empress) pass `() => false` and refuse the shot.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { ARROW, flightClear, solveShot } from './ballistics';
import { flatLevel } from './testkit';

describe('shared ballistics flightClear open-rail filter', () => {
  it('open railing between shooter and target: solid-rail caller refuses, archer default takes the shot', () => {
    const rail = { id: 9501, box: box3(-3, 0.8, 4.9, 3, 1.5, 5.1), material: 'wood' as const, tag: 'cherry-walk-rail' };
    const L = { ...flatLevel(), solids: [...flatLevel().solids, rail] };
    const phys = new PhysicsWorld(L);
    const from = { x: 0, y: 1.2, z: 0 };
    const target = { x: 0, y: 1.2, z: 10 };
    const shot = solveShot(from, target, ARROW);
    expect(shot.reachable).toBe(true);
    expect(flightClear(phys, from, shot.vel, shot.flight, 0.5, ARROW, () => false), 'solid-rail caller refuses shot across railing').toBe(false);
    expect(flightClear(phys, from, shot.vel, shot.flight, 0.5, ARROW), 'archer default shoots through open railing').toBe(true);
  });
});
