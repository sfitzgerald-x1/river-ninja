import { expect, it } from 'vitest';
import * as T from 'three';
import { gardenSeal } from './gardenSeal';

function fakeLoader(fail = false) {
  return { load(_url, ok, _progress, error) {
    const t = new T.Texture<HTMLImageElement>();
    if (fail) error?.(new Error()); else ok?.(t);
    return t;
  } } as T.TextureLoader;
}

it('uses one upward-facing flat circle, with +X on the left and +Z above from the entrance', async () => {
  const { mesh, ready } = gardenSeal(79, fakeLoader());
  await ready;
  expect(mesh.visible).toBe(true);
  const { position, uv, normal } = mesh.geometry.attributes;
  expect(mesh.position.toArray()).toEqual([31, 79.03, 866]);
  for (let i = 0; i < position.count; i++) {
    expect(position.getY(i)).toBeCloseTo(0);
    expect(normal.getY(i)).toBeCloseTo(1);
    expect(position.getX(i)).toBeCloseTo((.5 - uv.getX(i)) * 14);
    expect(position.getZ(i)).toBeCloseTo((uv.getY(i) - .5) * 14);
  }
});

it('can light each season independently without replacing the material or invalidating its shader', async () => {
  const { mesh, ready, set } = gardenSeal(68, fakeLoader());
  await ready;
  const { material } = mesh, { version } = material;
  const light = material.uniforms.lit.value;
  expect(light.toArray()).toEqual([0, 0, 0, 0]);
  set('spring', .375); set('autumn', 1.25); set('winter', -.5); set('summer', .62);
  expect(light.toArray()).toEqual([.62, 1, .375, 0]);
  set('spring', NaN); set('winter', 1);
  expect(light.toArray()).toEqual([.62, 1, 0, 1]);
  expect(mesh.material).toBe(material);
  expect(material.version).toBe(version);
});

it('leaves the real terrain visible if an atlas is unavailable', async () => {
  const { mesh, ready } = gardenSeal(68, fakeLoader(true));
  await ready;
  expect(mesh.visible).toBe(false);
});
