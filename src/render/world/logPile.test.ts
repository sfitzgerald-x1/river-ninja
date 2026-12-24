import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Forms } from './forms';

it.each([[.8, 3.289, 5.7], [.8, 3.499, 2.6], [6.4, 5.266, .8]])('closes the %s × %s × %s sight screen in the wood cell', (w, h, d) => {
  const forms = new Forms();
  const box = box3(5, 22, 28, 5 + w, 22 + h, 28 + d);
  forms.solid({ box, id: 201, tag: 'log-pile', material: 'wood', leg: 2, slideTop: true });
  const g = forms.geometry();
  g.computeBoundingBox();
  for (const axis of ['x','y','z'] as const) {
    expect(g.boundingBox!.min[axis]).toBeCloseTo(box.min[axis], 1);
    expect(g.boundingBox!.max[axis]).toBeCloseTo(box.max[axis], 1);
  }
  const { position, color } = g.attributes;
  expect(color.count).toBe(position.count);
  expect(position.array.every(Number.isFinite)).toBe(true);
  expect(g.index!.count / 3).toBeLessThan(12000);
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial());
  const ray = new T.Raycaster();
  // Both long faces, down into the buried foot and up to the uneven crown.
  for (const side of [-1, 1]) for (let i = 1; i < 24; i++) for (let j = 1; j < 16; j++) {
    const x = w < d ? w / 2 - side : w * i / 24;
    const z = w < d ? d * i / 24 : d / 2 - side;
    ray.ray.origin.set(5 + x, 22 + h * j / 16, 28 + z);
    ray.ray.direction.set(w < d ? side : 0, 0, w < d ? 0 : side);
    expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(.81);
  }
  // The cut face is on each short side, not pointing out along the path.
  for (const side of [-1, 1]) {
    const far = side < 0 ? box.max : box.min;
    ray.ray.origin.set(w < d ? 5 + w / 2 : far.x - side, 22 + h / 2, w < d ? far.z - side : 28 + d / 2);
    ray.ray.direction.set(w < d ? 0 : side, 0, w < d ? side : 0);
    expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(1.045);
  }
  g.dispose(); mesh.material.dispose();
});
