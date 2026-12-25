// THE GARDEN'S DRAWING IS LOADED LATE, and the game has the garden's doors in the level only for the one call of `init` (main.ts): what stood in the level then is what gets drawn.
import * as T from 'three';
import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { InkWorldRenderer } from './index';

const solid = (id: number, tag: string): Solid => ({ id, tag, material: 'wood', box: box3(id, 0, 0, id + 1, 3, 1) });

it('draws the doors that are taken out of the level right after `init`, and leaves the level as it is by then', async () => {
  const level = makeTestLevel(), leaf = solid(9002, 'garden-door-2'), later = solid(9003, 'put in while it loads');
  level.solids = [solid(9001, 'temple-gatehouse')];
  let arrive!: (art: never) => void, drawn: Solid[] | null = null;
  class Probe extends InkWorldRenderer {
    protected override loadGarden = () => new Promise<never>((r) => (arrive = r));
  }
  const world = new Probe();
  (world as unknown as { buildScene: (l: Level) => void }).buildScene = (l) => void (drawn = [...l.solids]);
  level.solids.push(leaf);
  world.init(level, new T.Scene(), {} as T.WebGLRenderer);
  level.solids.splice(level.solids.length - 1);
  level.solids.push(later);
  const now = level.solids;
  expect(drawn, 'nothing is drawn before its file is there').toBeNull();
  arrive({} as never);
  await world.gardenChunk;
  expect(drawn!.map((s) => s.id), 'as the level stood at the call').toEqual([9001, 9002]);
  expect(level.solids, 'the same list as before the drawing').toBe(now);
  expect(level.solids.map((s) => s.id)).toEqual([9001, 9003]);
});
