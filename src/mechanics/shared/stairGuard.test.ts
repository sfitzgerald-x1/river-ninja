// The watchtower's stair guard is no wall to whoever aims: his lock-on and his throw's aim look through it. Any other solid, the maple hall's
// open gallery rail among them, hides an enemy from the lock as before. (The blade's soft target never looks through anything.)
import { expect, it } from 'vitest';
import type { Actor, SimContext, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { aimPoint, isStairGuard, lockVisible, pickLockTarget, pickSoftTarget } from './targeting';

const body = (id: number, faction: string, z: number): Actor =>
  ({ id, faction, pos: { x: 0, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, alive: () => true, bounds: () => box3(-0.3, 0, z - 0.3, 0.3, 1.7, z + 0.3) }) as unknown as Actor;

function scene(between: Partial<Solid> | null) {
  const solids = between ? [{ box: box3(-3, 0, 3.9, 3, 3, 4.1), ...between }] : [];
  const physics = new PhysicsWorld({ terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids, zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80) } as unknown as ConstructorParameters<typeof PhysicsWorld>[0]);
  const he = body(1, 'player', 0), foe = body(2, 'enemy', 8);
  const ctx = { physics, actors: [he, foe], time: 0 } as unknown as SimContext;
  const view = { cameraPos: { x: 0, y: 1.2, z: -3 }, aimDir: { x: 0, y: 0, z: 1 } } as unknown as Parameters<typeof pickLockTarget>[2];
  return {
    lock: pickLockTarget(ctx, he, view)?.id ?? null,
    visible: lockVisible(ctx, he, foe),
    aimBeyond: aimPoint(ctx, view, { x: 0, y: 1.02, z: 0 }).z > 4.2,
    blade: pickSoftTarget(ctx, he, { x: 0, y: 0, z: 1 }, 10)?.id ?? null,
  };
}

it('only the stair guard is looked through, and only by the lock and the aim', () => {
  expect(isStairGuard({ tag: 'watch-guard', openRail: true } as unknown as Solid)).toBe(true);
  expect(isStairGuard({ tag: 'watch-guard' } as unknown as Solid)).toBe(false);
  expect(isStairGuard({ tag: 'garden-hall-rail', openRail: true } as unknown as Solid)).toBe(false);
  expect(scene(null), 'nothing between them').toEqual({ lock: 2, visible: true, aimBeyond: true, blade: 2 });
  expect(scene({ tag: 'watch-guard', openRail: true }), 'the stair guard').toEqual({ lock: 2, visible: true, aimBeyond: true, blade: null });
  expect(scene({ tag: 'garden-hall-rail', openRail: true }), "the maple hall's gallery rail").toEqual({ lock: null, visible: false, aimBeyond: false, blade: null });
  expect(scene({ tag: 'yard-wall' }), 'a wall').toEqual({ lock: null, visible: false, aimBeyond: false, blade: null });
});
