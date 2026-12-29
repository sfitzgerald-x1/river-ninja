// wrongSide skips somebody else's battle by the rectangle round its grounds: that must follow a ground or a mark that is replaced.
import { expect, it } from 'vitest';
import type { Battle } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { wrongSide, type GardenBattleV2 } from './battle';

it("an outsider's question follows a battle whose mark or ground is replaced after the first one", () => {
  const b = { groupId: 7, ids: [1], ground: [box3(0, -5, 0, 20, 30, 20)], starts: box3(2, -5, 2, 6, 30, 6) } as unknown as { ground: unknown; starts?: unknown } & GardenBattleV2;
  const w = new PhysicsWorld({ terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids: [], zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80), battles: [b as unknown as Battle] } as unknown as ConstructorParameters<typeof PhysicsWorld>[0]);
  const stray = { id: 9 }, his = (x: number, z: number) => wrongSide(w, stray, x, z, true);
  expect([his(4, 4), his(30, 4)]).toEqual([true, false]);
  b.starts = box3(2, -5, 2, 36, 30, 6); // reaches beyond the old rectangle
  expect([his(4, 4), his(30, 4)]).toEqual([true, true]);
  b.starts = undefined;
  b.ground = [box3(40, -5, 0, 60, 30, 20)];
  expect([his(4, 4), his(50, 10)]).toEqual([false, true]);
});
