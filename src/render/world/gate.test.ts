import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { SlidingGate } from './gate';

it.each(['x', 'z'] as const)('slides a reversible pair into the %s opening only', axis => {
  const box = axis === 'x' ? box3(-4, 2, 6, 1, 5, 8) : box3(8, -2, 5, 10, 1, 10);
  const material = new T.MeshBasicMaterial(), door = new SlidingGate(box, material);
  const [left, right] = door.leaves;
  expect(left.geometry).toBe(right.geometry);
  expect(door.leaves.every(m => !m.visible)).toBe(true);
  door.closed = true;
  door.update(.1);
  const before = left.position[axis];
  expect(door.leaves.every(m => m.visible)).toBe(true);
  door.update(0);
  expect(left.position[axis]).toBe(before);
  door.closed = false;
  door.update(.05);
  expect(left.position[axis]).toBeLessThan(before);
  door.closed = true;
  door.update(.4);
  const a = new T.Box3().setFromObject(left), b = new T.Box3().setFromObject(right);
  expect(a.max[axis]).toBeCloseTo(b.min[axis], 5);
  const bounds = a.union(b);
  for (const k of ['x', 'y', 'z'] as const) {
    expect(bounds.min[k]).toBeCloseTo(box.min[k], 5);
    expect(bounds.max[k]).toBeCloseTo(box.max[k], 5);
  }
  door.closed = false;
  door.update(.25);
  expect(door.leaves.every(m => !m.visible)).toBe(true);
  material.dispose(); left.geometry.dispose();
});
