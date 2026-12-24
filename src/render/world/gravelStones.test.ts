import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { rakedGravel } from '../../world/journey/palace/gardenLayouts';
import { gravelStone } from './gravelStones';

const { rocks } = rakedGravel();

it('covers the fifteen stones in five groups', () => {
  expect(rocks).toHaveLength(15);
  expect(new Set(rocks.map(r => r.group)).size).toBe(5);
});

it.each(rocks)('fits the lifted stone at $x0, $z0 and preserves its details', rock => {
  const { x0, z0, x1, z1, high } = rock;
  const make = (x: number, y: number, z: number) => gravelStone({
    id: rocks.indexOf(rock)+1, material: 'rock', tag: 'garden-set-rock',
    box: box3(x0+x,y-.6,z0+z,x1+x,y+high,z1+z),
  });
  const g = make(0,0,0), moved = make(13,8,-17);
  const { position, color, normal } = g.attributes, index = g.index!;
  expect(index.count % 3).toBe(0);
  expect(index.count / 3).toBeLessThan(650);
  expect(Math.min(...index.array)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...index.array)).toBeLessThan(position.count);
  for (const attr of [position,color,normal]) {
    expect(attr.count).toBe(position.count);
    expect(attr.itemSize).toBe(3);
    expect(attr.array.every(Number.isFinite)).toBe(true);
  }
  expect(moved.index!.array).toEqual(index.array);
  expect(moved.attributes.color.array).toEqual(color.array);
  const delta = [13,8,-17], other = moved.attributes.position.array;
  expect(position.array.every((v,i) => Math.abs(other[i]-v-delta[i%3]) < .0002)).toBe(true);

  const stone = new T.Box3(), all = new T.Box3();
  const point = (i: number) => new T.Vector3().fromBufferAttribute(position,i);
  for (let i=0; i<position.count; i++) {
    all.expandByPoint(point(i));
    if (color.getZ(i) >= color.getY(i)*.8) stone.expandByPoint(point(i));
  }
  for (const [bounds, margin] of [[stone,.1],[all,.18]] as const) {
    expect(Math.max(Math.abs(bounds.min.x-x0),Math.abs(bounds.max.x-x1),
      Math.abs(bounds.min.z-z0),Math.abs(bounds.max.z-z1))).toBeLessThanOrEqual(margin);
  }
  expect(stone.min.y).toBeLessThan(0);
  expect(Math.abs(stone.max.y-high)).toBeLessThan(.05);
  expect(all.max.y).toBe(stone.max.y);
  for (let i=0; i<index.count; i+=3) {
    const a = point(index.getX(i)), b = point(index.getX(i+1)), c = point(index.getX(i+2));
    const cross = b.sub(a).cross(c.sub(a));
    expect(cross.lengthSq()).toBeGreaterThan(0);
    if (a.y > high*.95) expect(cross.y).toBeGreaterThan(0);
  }
});
