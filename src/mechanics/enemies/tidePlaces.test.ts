import { expect, it, vi } from 'vitest';
import type { SimContext } from '../../core/contract';
import { passes, spots } from './tidePlaces';

it('measures the twelve metres from appearance: the coping with a way, the exit without', () => {
  const at = { x: 0, y: 15, z: 12 }, exit = { x: 0, y: 0, z: 8 };
  const wall = { id: 'wall', sign: 'wall' as const, at, exit, maxAtOnce: 4 };
  const ctx = { player: { pos: { x: 0, y: 0, z: 0 } } } as SimContext;
  expect(passes(ctx, wall, 12)).toBe(false);
  expect(passes(ctx, { ...wall, by: [exit] }, 12)).toBe(true);
  expect(passes(ctx, { ...wall, by: [exit] }, 12.01)).toBe(false);
});

it('tests four edges of each silhouette from the camera; measures a sign separately from the cut', () => {
  const camera = { x: 0, y: 2.5, z: 0 }, eye = { ...camera };
  const place = { id: 'pines', sign: 'bridge' as const, at: { x: 4, y: 0, z: 24 }, exit: { x: 0, y: 0, z: 12 }, maxAtOnce: 4,
    cover: { trunks: [{ x: 0, z: 24 }, { x: 6, z: 24 }], behind: [0.9, 1.8] as [number, number] } };
  const groundHeight = vi.fn(() => ({ y: 0 })), lineOfSight = vi.fn(() => false);
  const ctx = { physics: { groundHeight, lineOfSight }, player: { camera: () => ({ pos: eye }), pos: { x: 0, y: 0, z: 0 } } } as unknown as SimContext;
  expect(passes(ctx, place, 12.01)).toBe(false);
  expect(groundHeight).not.toHaveBeenCalled();
  expect(passes(ctx, place, 12)).toBe(true);
  expect(lineOfSight).toHaveBeenCalledTimes(16);
  expect(groundHeight).toHaveBeenCalledTimes(4);
  expect(lineOfSight).toHaveBeenNthCalledWith(1, camera, { x: 0.18, y: 1.55, z: 24.9 });
  console.log('covered sign: heights', groundHeight.mock.calls.length, 'rays', lineOfSight.mock.calls.length);
  lineOfSight.mockReturnValueOnce(true);
  expect(passes(ctx, place, 12)).toBe(false);
  expect(lineOfSight).toHaveBeenCalledTimes(17);
  eye.x = 2;
  expect(spots(ctx.physics, place, eye)[0].x).toBeLessThan(0);
});
