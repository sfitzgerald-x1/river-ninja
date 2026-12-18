import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { SlidingGate } from './gate';

it.each(['x', 'z'] as const)('matches collision immediately on %s, including mid-impact reversal', axis => {
  const box = axis === 'x' ? box3(-4, 2, 6, 1, 5, 8) : box3(8, -2, 5, 10, 1, 10);
  const material = new T.MeshBasicMaterial(), door = new SlidingGate(box, material);
  const [left, right] = door.leaves;
  const check = (closed: boolean) => {
    const a = new T.Box3().setFromObject(left), b = new T.Box3().setFromObject(right);
    if (!closed) {
      expect(a.max[axis]).toBeLessThanOrEqual(box.min[axis] + 1e-6);
      expect(b.min[axis]).toBeGreaterThanOrEqual(box.max[axis] - 1e-6);
      return;
    }
    expect(door.leaves.every(m => m.visible)).toBe(true);
    expect(a.max[axis]).toBeCloseTo(b.min[axis], 5);
    const bounds = a.union(b);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(bounds.min[k]).toBeCloseTo(box.min[k], 5);
      expect(bounds.max[k]).toBeCloseTo(box.max[k], 5);
    }
  };
  expect(left.geometry).toBe(right.geometry);
  expect(door.leaves.every(m => !m.visible)).toBe(true);
  for (const closed of [true, false, true, false]) {
    door.closed = closed;
    check(closed); // no update tick
    expect(door.impact.visible).toBe(true);
    expect(door.impact.material.uniforms.opening.value).toBe(!closed);
    for (let i = 0; i < 8; i++) { door.update(.02); check(closed); }
    door.closed = closed; // duplicate notifications do not restart the effect
    expect(door.impact.material.uniforms.age.value).toBeCloseTo(.5);
  }
  door.update(.4);
  expect(door.leaves.every(m => !m.visible)).toBe(true);
  expect(door.impact.visible).toBe(false);
  material.dispose(); left.geometry.dispose(); door.impact.geometry.dispose(); door.impact.material.dispose();
});
