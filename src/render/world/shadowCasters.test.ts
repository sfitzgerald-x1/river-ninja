import * as T from 'three';
import { expect, it } from 'vitest';
import type { Find, GameEvents, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { Forms } from './forms';
import { FindStones } from './hiddenStar';
import { casterIndex, castWith } from './shadowCasters';
import { Stem, StemBatches } from './stems';

// The valley's sun, the ascent's and two others.
const SUNS = [[.12, .34, .93], [-.2, .38, .9], [.7, .6, -.3], [0, 1, 0]].map(([x, y, z]) => new T.Vector3(x, y, z).normalize());

/** A sun's shadow camera as LightShadow poses it. */
function sunCamera(sun: T.Vector3) {
  const camera = new T.OrthographicCamera(-34, 34, 34, -34, 1, 204);
  camera.position.copy(sun).multiplyScalar(100);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

/** What the depth draw gets: index in use while three draws the mesh for this light. */
function castIndex(mesh: T.Mesh, light: T.Camera, side: T.Side = T.BackSide) {
  const depth = new T.MeshDepthMaterial({ side }), none = undefined as never, { geometry } = mesh;
  mesh.onBeforeShadow(none, none, none, light, geometry, depth, none);
  const index = geometry.index!;
  mesh.onAfterShadow(none, none, none, light, geometry, depth, none);
  depth.dispose();
  return index;
}

/** The depth map of the back faces, culled by the winding on the map as the chip does it, not by the normals. */
function depthMap(g: T.BufferGeometry, index: T.BufferAttribute, sun: T.Vector3, size = 384) {
  g.computeBoundingSphere();
  const { center, radius } = g.boundingSphere!, view = new T.Matrix4().lookAt(sun, new T.Vector3(), new T.Vector3(0, 1, 0)).invert();
  const middle = center.clone().applyMatrix4(view), k = size / (2 * radius), map = new Float64Array(size * size).fill(-Infinity);
  const p = Array.from({ length: g.attributes.position.count }, (_, i) => {
    const v = new T.Vector3().fromBufferAttribute(g.attributes.position, i).applyMatrix4(view).sub(middle);
    return [v.x * k + size / 2, v.y * k + size / 2, v.z];
  });
  let drawn = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [p[index.getX(i)], p[index.getX(i + 1)], p[index.getX(i + 2)]];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area >= 0) continue; // counterclockwise: a front face
    drawn++;
    const x1 = Math.min(size - 1, Math.max(a[0], b[0], c[0])), y1 = Math.min(size - 1, Math.max(a[1], b[1], c[1]));
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= y1; y++)
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= x1; x++) {
        const px = x + .5, py = y + .5;
        const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        map[y * size + x] = Math.max(map[y * size + x], u * a[2] + v * b[2] + w * c[2]);
      }
  }
  return { map, drawn };
}

it('halves every closed box, whichever way it stands to the sun', () => {
  for (const sun of SUNS.slice(0, 3)) for (const yaw of [0, .3, 1.1, 2.5]) {
    const g = new T.BoxGeometry(6, 3, .4).rotateY(yaw);
    expect(casterIndex(g, sun)!.count / 3).toBe(6);
  }
  // Straight from above only the lid is lit: the walls are edge-on and stay.
  expect(casterIndex(new T.BoxGeometry(), SUNS[3])!.count / 3).toBe(10);
});

it('draws the very same shadow map for the kit of the fort, texel for texel', () => {
  const { solids } = makeTestLevel(), forms = new Forms();
  for (const s of solids) forms.solid(s);
  const g = forms.geometry(), painted = g.index!, order = painted.array.slice();
  for (const sun of SUNS) {
    const casters = casterIndex(g, sun)!;
    expect(casters.count).toBeLessThan(painted.count);
    const full = depthMap(g, painted, sun), cut = depthMap(g, casters, sun);
    expect(full.drawn).toBeGreaterThan(0);
    expect(cut.drawn).toBe(full.drawn); // nothing left out would have been drawn
    expect(cut.map.every((d, i) => Object.is(d, full.map[i]))).toBe(true);
  }
  // StaticCover and the finds keep ranges of the painted order.
  expect(g.index).toBe(painted);
  expect(painted.array).toEqual(order);
}, 60_000);

it('lends the index to the sun alone, and gives the painted one back', () => {
  const sun = SUNS[0], mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial()), painted = mesh.geometry.index!;
  const casters = casterIndex(mesh.geometry, sun)!;
  castWith(mesh, casters, sun);
  expect(castIndex(mesh, sunCamera(sun))).toBe(casters);
  expect(mesh.geometry.index).toBe(painted);
  // A two-sided material, another sun and a lamp all need the whole mesh.
  expect(castIndex(mesh, sunCamera(sun), T.DoubleSide)).toBe(painted);
  expect(castIndex(mesh, sunCamera(SUNS[1]))).toBe(painted);
  const lamp = new T.PerspectiveCamera();
  lamp.position.copy(sun);
  lamp.lookAt(0, 0, 0);
  lamp.updateMatrixWorld();
  expect(castIndex(mesh, lamp)).toBe(painted);
  expect(mesh.geometry.index).toBe(painted);
});

it('keeps what moves and the tail, and makes no index where nothing is lit', () => {
  const sun = SUNS[3], lid = new T.PlaneGeometry().rotateX(-Math.PI / 2); // two lit triangles
  expect(casterIndex(lid, sun)!.count).toBe(0);
  expect(casterIndex(lid, sun, { moving: [[0, 4]] })).toBeUndefined();
  expect(casterIndex(lid, sun, { moving: [[0, 1]] })!.array).toEqual(lid.index!.array.slice(0, 3)); // (corner 0 is in the first only)
  expect(casterIndex(lid, sun, { tail: 3 })!.array).toEqual(lid.index!.array.slice(3));
  expect(casterIndex(lid.clone().rotateX(Math.PI), sun)).toBeUndefined();
});

it('takes a found blade out of the shadow too', () => {
  const stone: Solid = { id: 2, leg: 2, tag: 'find-stone', material: 'rock', box: box3(37.6, 12.6, 70.6, 38.4, 13.35, 71.4) };
  const find: Find = { id: 702, kind: 'shuriken', pos: { x: 38, y: 13.35, z: 71 } };
  const events = new EventBus<GameEvents>(), forms = new Forms(), root = new T.Group();
  const art = new FindStones({ solids: [stone], decor: [], finds: [find] }, events);
  art.queue((_p, draw) => draw(forms), root);
  const g = forms.geometry(), painted = g.index!, tail = art.bind(g);
  expect(tail).toBeGreaterThan(0);
  const casters = casterIndex(g, SUNS[0], { tail })!;
  art.shade(g, casters);
  expect(casters.array.slice(-tail)).toEqual(painted.array.slice(-tail));
  const rest = casters.array.slice(0, -tail);
  events.emit('findTaken', find);
  for (const index of [painted, casters]) expect(index.array.slice(-tail).every(i => i === 0)).toBe(true);
  expect(casters.array.slice(0, -tail)).toEqual(rest);
  expect(casters.version).toBe(1);
});

it('casts a trunk without its lid, however it leans', () => {
  const sun = SUNS[0], stem = new Stem({ id: 1, tag: 'trunk', material: 'wood', box: box3(-.4, 0, -.4, .4, 6, .4) });
  const { meshes } = new StemBatches([stem], new T.MeshBasicMaterial(), sun), proxy = meshes.find(m => m.name === 'stem-shadow')!;
  const casters = castIndex(proxy, sunCamera(sun));
  expect([proxy.geometry.index!.count / 3, casters.count / 3]).toEqual([32, 24]);
  for (const [lean, yaw] of [[0, 0], [.5, 1], [-.7, 4]]) {
    const m = new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(.8, 6, .8));
    m.elements[4] = lean; m.elements[6] = -lean;
    const g = proxy.geometry.clone().applyMatrix4(m);
    const full = depthMap(g, g.index!, sun), cut = depthMap(g, casters, sun);
    expect(cut.drawn).toBe(full.drawn);
    expect(cut.map).toEqual(full.map);
  }
});
