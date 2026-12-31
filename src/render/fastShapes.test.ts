import * as T from 'three';
import { expect, it } from 'vitest';
import { Rng } from '../core/math';

const names = ['computeVertexNormals', 'normalizeNormals', 'computeBoundingSphere'] as const, own = T.BufferGeometry.prototype, at = T.BufferAttribute.prototype;
const three = { ...Object.fromEntries(names.map((n) => [n, own[n]])), applyMatrix4: at.applyMatrix4, applyNormalMatrix: at.applyNormalMatrix, box: T.Box3.prototype.setFromBufferAttribute };
await import('./fastShapes');
const fast = { ...Object.fromEntries(names.map((n) => [n, own[n]])), applyMatrix4: at.applyMatrix4, applyNormalMatrix: at.applyNormalMatrix, box: T.Box3.prototype.setFromBufferAttribute };
const wear = ({ applyMatrix4, applyNormalMatrix, box, ...geometry }: typeof three) => { Object.assign(own, geometry); Object.assign(at, { applyMatrix4, applyNormalMatrix }); T.Box3.prototype.setFromBufferAttribute = box; };

/** Shapes of every kind the world is built from, and the odd ones. */
function shapes(): Record<string, T.BufferGeometry> {
  const rng = new Rng(7), some = (n: number, k = 1) => Array.from({ length: n }, () => k * (rng.next() - 0.5));
  const of = (points: T.BufferAttribute | T.InterleavedBufferAttribute, index?: number[]) => { const g = new T.BufferGeometry().setAttribute('position', points); if (index) g.setIndex(index); return g; };
  const f32 = (l: number[]) => new T.BufferAttribute(new Float32Array(l), 3), faces = Array.from({ length: 900 }, () => Math.floor(200 * rng.next()));
  return {
    'with an index, points used twice': of(f32(some(600, 90)), [...faces, 3, 3, 9, 4, 4, 4]),
    'without one': of(f32(some(900, 0.01))),
    'normals already there': of(f32(some(600)), faces).setAttribute('normal', f32(some(600))),
    'normals of another length': of(f32(some(600)), faces).setAttribute('normal', f32(some(30))),
    'packed normals': of(f32(some(600)), faces).setAttribute('normal', new T.BufferAttribute(new Int8Array(600), 3, true)),
    'packed points': of(new T.BufferAttribute(new Int16Array(some(600, 6e4)), 3, true), faces),
    'interleaved': of(new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Float32Array(some(1000)), 5), 3, 1), faces),
    'flat and far away': of(f32(some(600).map((v, i) => (i % 3 === 1 ? 0 : 1e6 + v))), faces),
    'one point': of(f32([1, 2, 3])), 'no point': of(f32([])), 'minus nought': of(f32([-0, 0, -0, 0, -0, 0, 0, 0, 0])),
  };
}
const bits = (g: T.BufferGeometry) => ({
  ...Object.fromEntries(Object.entries(g.attributes).map(([n, a]) => [n, [a.count, a.itemSize, a.array.constructor.name, (a as T.BufferAttribute).version, ...new Uint8Array(a.array.buffer.slice(0))].join()])),
  sphere: [...g.boundingSphere?.center ?? [], g.boundingSphere?.radius], box: g.boundingBox && [...g.boundingBox.min, ...g.boundingBox.max],
});

it('every number is the one three itself would give, to the last bit', () => {
  const run = (hands: typeof three) => {
    wear(hands);
    try {
      return Object.entries(shapes()).map(([name, g]) => {
        g.computeVertexNormals();
        const first = bits(g);
        g.computeBoundingSphere(); g.computeBoundingBox();
        g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(3, -7, 0.1), new T.Quaternion().setFromEuler(new T.Euler(0.4, 2, -1)), new T.Vector3(1.3, 0.2, -4)));
        return [name, first, bits(g)];
      });
    } finally { wear(fast as typeof three); }
  };
  expect(run(fast as typeof three)).toEqual(run(three));
});
