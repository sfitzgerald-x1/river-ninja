import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Forms } from './forms';

function draw(x: number, z: number, leg: 2 | 3 = 2, tag = 'lookout-deck') {
  const f = new Forms();
  f.solid({id: 856, material: 'wood', tag, leg, box: box3(x - 1.1, 21, z - 1.1, x + 1.1, 24, z + 1.1)});
  return f.geometry();
}

it.each([[11.4, 40.6], [-15.5, 96], [-16, 103.6]])('covers the full stand at %s, %s', (x, z) => {
  const g = draw(x, z);
  expect(g.index!.count / 3).toBeGreaterThan(1000);
  expect(g.index!.count / 3).toBeLessThan(5500);
  g.computeBoundingBox();
  const box = g.boundingBox!;
  expect(box.min.y).toBeCloseTo(21, 4);
  expect(box.max.y).toBeCloseTo(24, 4);
  expect(box.max.x - box.min.x).toBeCloseTo(2.2, 4);
  expect(box.max.z - box.min.z).toBeCloseTo(2.2, 4);
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial());
  const ray = new T.Raycaster();
  for (let i = -24; i <= 24; i++) {
    ray.ray.direction.set(0, -1, 0);
    for (const u of [-1.099, 0, 1.099]) {
      ray.ray.origin.set(x + u, 25, z + i * 1.099 / 24);
      expect(ray.intersectObject(mesh)[0]?.distance).toBeCloseTo(1, 5);
    }
    for (const side of [-1, 1]) for (const offset of [-.93, .4, .91]) {
      const y = 22.5 + i * .062;
      ray.ray.origin.set(x + offset, y, z - 2 * side);
      ray.ray.direction.set(0, 0, side);
      expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(1.06);
      ray.ray.origin.set(x - 2 * side, y, z + offset);
      ray.ray.direction.set(side, 0, 0);
      expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(1.06);
    }
  }
  g.dispose(); mesh.material.dispose();
});

it('leaves unrelated lookout decks alone', () => {
  for (const [x, z, leg] of [[30, 10, 2], [11.4, 40.6, 3]] as const) {
    const g = draw(x, z, leg), fallback = draw(x, z, leg, 'ordinary-timber');
    expect(g.attributes.position.array).toEqual(fallback.attributes.position.array);
    expect(g.attributes.color.array).toEqual(fallback.attributes.color.array);
    g.dispose(); fallback.dispose();
  }
});
