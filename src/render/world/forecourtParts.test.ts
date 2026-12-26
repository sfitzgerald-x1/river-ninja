import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { forecourt } from './forecourt';

const solid = (id: number, tag: string, x: number, top: number): Solid => ({ id, tag, material: 'stone', box: box3(x - 0.6, 78, 916, x + 0.6, top, 917.5) }) as Solid;
const court = (...solids: Solid[]) => forecourt({ solids } as unknown as Level);

it('the torii, the bell and the lamps before the Shogun’s hall are drawn with and without the basin; a level without them has none', () => {
  const piers = [solid(1, 'forecourt-gate-pier', -3.6, 84), solid(2, 'forecourt-gate-pier', 3.6, 84)];
  const rest = [solid(3, 'forecourt-bell-dome', -15, 80.2), solid(4, 'lantern-post', 9, 80)];
  const bare = court(...piers, ...rest)!;
  expect([...bare.handled].map((s) => s.id).sort()).toEqual([1, 2, 3, 4]);
  expect(court(...piers, ...rest, solid(5, 'forecourt-basin', 0, 78.9))!.handled.size).toBe(5);
  expect(court(solid(6, 'lantern-post', 9, 80))).toBeUndefined();
});
