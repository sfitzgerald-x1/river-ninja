import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { Pollen, POLLEN_CAP, Snow, SNOW_CAP } from './snow';
import type { Solid } from '../../core/contract';
import type { Box3 } from '../../core/math';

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

describe('snow under a roof', () => {
  // A roofed hall: a 10 × 10 m roof slab whose underside is 6 m up, on open ground; a world that answers like PhysicsWorld.
  const roof = { id: 1, box: { min: { x: -5, y: 6, z: -5 }, max: { x: 5, y: 6.4, z: 5 } }, material: 'wood' } as Solid;
  const wall = { id: 2, box: { min: { x: -5, y: 0, z: 4.8 }, max: { x: 5, y: 6, z: 5 } }, material: 'wood' } as Solid;
  const solids = [roof, wall];
  const world = { querySolids: (b: Box3) => solids.filter(s => s.box.min.x <= b.max.x && s.box.max.x >= b.min.x
    && s.box.min.y <= b.max.y && s.box.max.y >= b.min.y && s.box.min.z <= b.max.z && s.box.max.z >= b.min.z) };
  /** The vertex shader's own placement of flake `i` at `time` round the eye (snow's motion). */
  const flake = (seeds: ArrayLike<number>, i: number, time: number, eye: T.Vector3, wind: T.Vector2, box: T.Vector3) => {
    const s = seeds[4 * i + 3], fall = 0.55 + 0.6 * ((s * 7.13) % 1);
    const p = new T.Vector3(seeds[4 * i] * box.x + wind.x * time, seeds[4 * i + 1] * box.y - fall * time, seeds[4 * i + 2] * box.z + wind.y * time);
    p.x += 0.34 * Math.sin(time * (0.7 + 0.5 * s) + s * 40); p.z += 0.26 * Math.cos(time * (0.6 + 0.4 * s) + s * 23);
    const mod = (a: number, n: number) => a - n * Math.floor(a / n);
    return new T.Vector3(mod(p.x - eye.x + box.x / 2, box.x) - box.x / 2, mod(p.y - eye.y + box.y / 2, box.y) - box.y / 2,
      mod(p.z - eye.z + box.z / 2, box.z) - box.z / 2).add(eye);
  };
  it('never draws a flake inside the hall, leaves the open sky and the roof top alone, and fades at the eave', () => {
    const snow = new Snow(scene), mask = snow.roof!;
    const seeds = snow.mesh.geometry.getAttribute('seed').array;
    const u = (snow as unknown as { uniforms: { wind: { value: T.Vector2 }; box: { value: T.Vector3 } } }).uniforms;
    let inside = 0, outside = 0, above = 0;
    // The camera walks in from the open, through the hall and out; every flake every 0.2 s is checked.
    for (let step = 0; step <= 60; step++) {
      const time = step * 0.2;
      camera.position.set(-14 + step * 0.5, 2.5, 1); camera.updateMatrixWorld();
      snow.update(1, time, camera, scene.fog, world);
      const eye = camera.position;
      for (let i = 0; i < SNOW_CAP; i++) {
        const p = flake(seeds, i, time, eye, u.wind.value, u.box.value), cover = mask.covered(p.x, p.y, p.z);
        const inHall = Math.abs(p.x) < 5 && Math.abs(p.z) < 5 && p.y < 6;
        const clear = Math.abs(p.x) > 5.6 || Math.abs(p.z) > 5.6 || p.y > 6.4;
        if (inHall && Math.abs(p.x) < 4.5 && Math.abs(p.z) < 4.5) { inside++; expect(cover, `flake ${i} at ${time}`).toBe(1); }
        if (clear) { outside++; expect(cover).toBe(0); }
        if (p.y > 6.4 && Math.abs(p.x) < 5 && Math.abs(p.z) < 5) above++;
      }
    }
    expect(inside).toBeGreaterThan(1000); expect(outside).toBeGreaterThan(10000); expect(above).toBeGreaterThan(500);
    // At the eave the cover blends over half a metre instead of switching.
    const edge = [4.6, 4.8, 5.0, 5.2, 5.4].map(x => mask.covered(x, 3, 0));
    expect(edge[0]).toBe(1); expect(edge[4]).toBe(0); expect(edge.some(c => c > 0 && c < 1)).toBe(true);
    for (let i = 1; i < edge.length; i++) expect(edge[i]).toBeLessThanOrEqual(edge[i - 1]);
    snow.dispose();
  });
  it('rebuilds its columns only when the camera moves on or the mask is stale, never per frame', () => {
    const snow = new Snow(scene), mask = snow.roof!;
    camera.position.set(0, 2.5, 0); camera.updateMatrixWorld();
    for (let i = 0; i < 60; i++) snow.update(1, i / 60, camera, scene.fog, world);
    expect(mask.builds).toBe(1);
    camera.position.set(2.5, 2.5, 0); camera.updateMatrixWorld();
    snow.update(1, 61 / 60, camera, scene.fog, world); expect(mask.builds).toBe(2);
    for (let i = 62; i < 160; i++) snow.update(1, i / 60, camera, scene.fog, world);
    expect(mask.builds).toBe(3); // the 1.5 s refresh, for gates
    // No world (a study page): the open sky everywhere.
    const bare = new Snow(scene); bare.update(1, 0, camera, scene.fog);
    expect(bare.roof!.covered(0, 2, 0)).toBe(0);
    snow.dispose(); bare.dispose();
  });
});

describe('snow under the drawn roofs (World Art’s weather cover)', () => {
  it('real A4 hall: the south eave past the collision slab is covered, the open court is not', async () => {
    const { buildAscent } = await import('../../world/ascent/build');
    const { PhysicsWorld } = await import('../../core/physics');
    const physics = new PhysicsWorld(buildAscent(1));
    // The hall's collision roof is x −19..19, z 245..271, underside 80.6; the drawn roof reaches 2.3 m further
    // (architecture.ts hall eave): the box World Art publishes through WorldRenderer.weatherCover.
    const eave: Box3 = { min: { x: -21.3, y: 80.6, z: 242.7 }, max: { x: 21.3, y: 86, z: 273.3 } };
    const snow = new Snow(scene), mask = snow.roof!;
    camera.position.set(0, 76, 240); camera.updateMatrixWorld();
    snow.update(1, 0, camera, scene.fog, physics);
    // Sol's repro: just outside the south doors, under the eave. The collision roof alone leaves it open.
    expect(mask.covered(0, 74.5, 243.5)).toBe(0);
    mask.setCover([eave]); snow.update(1, 1 / 60, camera, scene.fog, physics);
    expect(mask.covered(0, 74.5, 243.5)).toBe(1);
    for (const x of [-10, -4, 4, 10]) expect(mask.covered(x, 76, 243.2), `eave x ${x}`).toBe(1); // (the mask spans 24 m round the camera)
    // Inside the hall still covered; the open court in front, and the air above the roof, are not.
    expect(mask.covered(0, 75, 250)).toBe(1);
    for (const z of [238, 240, 241.9]) expect(mask.covered(0, 74.5, z), `court z ${z}`).toBe(0);
    expect(mask.covered(0, 87, 250)).toBe(0);
    snow.dispose();
  }, 60000);
});
