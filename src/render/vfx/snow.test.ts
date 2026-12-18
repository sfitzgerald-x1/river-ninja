import { expect, it } from 'vitest';
import * as T from 'three';
import { Pollen, POLLEN_CAP, Snow, SNOW_CAP } from './snow';

const scene = new T.Scene(), camera = new T.PerspectiveCamera();
scene.fog = new T.FogExp2('#f3f1eb', 0.006);

it('draws nothing at zero intensity and scales the instance count, not the alpha, up to a fixed cap', () => {
  const snow = new Snow(scene), geometry = snow.mesh.geometry;
  snow.update(0, 1, camera, scene.fog);
  expect(snow.mesh.visible).toBe(false); expect(geometry.instanceCount).toBe(0);
  snow.update(0.3, 1, camera, scene.fog); expect(geometry.instanceCount).toBe(Math.round(SNOW_CAP * 0.3));
  snow.update(1, 1, camera, scene.fog); expect(geometry.instanceCount).toBe(SNOW_CAP); expect(snow.mesh.visible).toBe(true);
  snow.update(7, 1, camera, scene.fog); expect(geometry.instanceCount).toBe(SNOW_CAP);
  snow.update(Number.NaN, 1, camera, scene.fog); expect(snow.mesh.visible).toBe(false);
  // One draw: a single mesh whose seeds are static; motion is all in the vertex shader.
  expect(scene.children.filter(c => c.name === 'Ink snow')).toHaveLength(1);
  expect(geometry.getAttribute('seed').count).toBe(SNOW_CAP);
  snow.dispose(); expect(scene.getObjectByName('Ink snow')).toBeUndefined();
});

it('costs only a few uniform writes per frame', () => {
  const snow = new Snow(scene), n = 20000;
  camera.position.set(3, 40, -2); camera.updateMatrixWorld();
  for (let i = 0; i < 1000; i++) snow.update(1, i / 60, camera, scene.fog);
  const start = performance.now();
  for (let i = 0; i < n; i++) snow.update(1, i / 60, camera, scene.fog);
  const micro = (performance.now() - start) * 1000 / n;
  console.log(`snow.update: ${micro.toFixed(3)} µs per frame at full intensity (${SNOW_CAP} flakes)`);
  expect(micro).toBeLessThan(50);
  const eye = snow.mesh.material.uniforms.eye.value as T.Vector3;
  expect(eye.toArray()).toEqual([3, 40, -2]);
  snow.dispose();
});

it('hovers pollen in its own single draw, scaled and hidden the same way, at the same cost', () => {
  const pollen = new Pollen(scene), geometry = pollen.mesh.geometry;
  pollen.update(0, 1, camera, scene.fog); expect(pollen.mesh.visible).toBe(false);
  pollen.update(0.5, 1, camera, scene.fog); expect(geometry.instanceCount).toBe(POLLEN_CAP / 2);
  expect(pollen.mesh.material.defines).toHaveProperty('POLLEN');
  const n = 20000, start = performance.now();
  for (let i = 0; i < n; i++) pollen.update(1, i / 60, camera, scene.fog);
  const micro = (performance.now() - start) * 1000 / n;
  console.log(`pollen.update: ${micro.toFixed(3)} µs per frame (${POLLEN_CAP} motes)`);
  expect(micro).toBeLessThan(50);
  pollen.dispose(); expect(scene.getObjectByName('Ink pollen')).toBeUndefined();
});
