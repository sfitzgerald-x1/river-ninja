import { expect, it } from 'vitest';
import * as T from 'three';
import { bole, Stem } from './stems';
import { cultivar, Forest } from './nature';
import { box3 } from '../../core/math';

it('fits a round woody stem to the narrowest and widest solids at ground, middle and perch', () => {
  const geometry = bole(), material = new T.MeshBasicMaterial();
  const mesh = new T.Mesh(geometry, material);
  const ray = new T.Raycaster(), origin = new T.Vector3(), inward = new T.Vector3();
  for (const radius of [.18, .25, .34, .4]) {
    mesh.scale.set(2 * radius, 6, 2 * radius);
    mesh.position.set(-44.77, -1, -264.913);
    mesh.updateMatrixWorld();
    for (const y of [.001, 1, 3, 5.999]) for (let i = 0; i < 96; i++) {
      const a = i * Math.PI / 48;
      inward.set(Math.cos(a), 0, Math.sin(a));
      origin.copy(mesh.position).sub(inward); origin.y += y;
      ray.set(origin, inward);
      const hit = ray.intersectObject(mesh)[0];
      expect(hit).toBeDefined();
      const gap = radius - (1 - hit.distance);
      expect(gap).toBeGreaterThanOrEqual(-1e-6);
      expect(gap).toBeLessThan(.05);
    }
  }
  geometry.dispose(); material.dispose();
});

it('uses stable variants, preserving decor yaw and scale across the two model batches', () => {
  const stem = new Stem({id: 12, tag: 'trunk', material: 'wood', box: box3(-.3, 0, -.3, .3, 5, .3)});
  const matrix = new T.Matrix4().makeRotationY(1.2).scale(new T.Vector3(.9, .9, .9));
  const geometry = new T.SphereGeometry(.2).translate(0, .9, 0);
  geometry.computeBoundingSphere();
  const material = new T.MeshBasicMaterial();
  const key = cultivar('blossom', 12907970, 7.74);
  expect(key).toMatch(/^CherryBlossom_[1-5]$/);
  expect(cultivar('pine', 22, 14)).toMatch(/^GiantPine_[1-3]$/);
  const variants = new Map([[key, [{geometry, material}]]]);
  const forest = new Forest([{kind: 'blossom', seed: 12907970, matrix, stem}], {variants, dispose() {}});
  const [near, mid] = forest.meshes;
  for (const distance of [0, 42, 43, 130, 131]) {
    forest.update(new T.Vector3(distance, 0, 0), 130);
    expect(near.count).toBe(Number(distance <= 42));
    expect(mid.count).toBe(Number(distance > 42 && distance <= 130));
    if (distance <= 130) {
      const actual = new T.Matrix4();
      (distance <= 42 ? near : mid).getMatrixAt(0, actual);
      expect(actual.elements[0]).toBeCloseTo(7.74 * Math.cos(1.2), 5);
      expect(actual.elements[2]).toBeCloseTo(-7.74 * Math.sin(1.2), 5);
    }
  }
  stem.visible = false;
  forest.update(new T.Vector3(55, 0, 0), 130);
  expect(mid.count).toBe(0);
  near.dispose(); mid.dispose(); geometry.dispose(); material.dispose();
});
