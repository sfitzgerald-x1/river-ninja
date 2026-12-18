import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import { Forms } from './forms';
import { surveyDensity, surveyFog } from './sky';
import { vineRoutes, vines } from './vines';

it('keeps playable boulder tops flush, including the four collision corners', () => {
  const mat = new T.MeshBasicMaterial();
  for (const [w,h,d] of [[2,2.4,3],[1.5,.5,1.5],[11,1.85,.8]]) {
    const f = new Forms();
    f.solid({ id:89, box:box3(0,0,0,w,h,d), material:'rock', tag:'rock' });
    const mesh = f.mesh(mat), ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0,-1,0));
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i)).toBeGreaterThanOrEqual(-.1);
      expect(pos.getX(i)).toBeLessThanOrEqual(w+.1);
      expect(pos.getZ(i)).toBeGreaterThanOrEqual(-.1);
      expect(pos.getZ(i)).toBeLessThanOrEqual(d+.1);
    }
    for (const x of [.001,.123,.5,.999]) for (const z of [.001,.26,.5,.999]) {
      ray.ray.origin.set(x*w,h+1,z*d);
      expect(ray.intersectObject(mesh)[0].distance).toBeCloseTo(1,5);
    }
    mesh.geometry.dispose();
  }
  mat.dispose();
});

it('embeds each piece of scree in sloped terrain', () => {
  const terrain = new Heightfield(terrainFromFn(-8,-8,1,20,20,(x,z) => x*.34-z*.12));
  const f = new Forms();
  f.scree({ id:77, box:box3(-3,-4,-3,3,4,3), material:'rock', tag:'cliff' },terrain);
  const g = f.geometry(), p = g.attributes.position;
  expect(p.count).toBeGreaterThan(0);
  for (let i=0; i<p.count; i+=12) {
    const offsets = Array.from({length:12},(_,j) => p.getY(i+j) - terrain.height(p.getX(i+j),p.getZ(i+j)));
    expect(Math.min(...offsets)).toBeLessThan(0);
    expect(Math.max(...offsets)).toBeGreaterThan(0);
  }
  g.dispose();
});

it('routes thin vine solids as curtains, not timber, anchors or duplicate zones', () => {
  const solid = { id:31, material:'vine' as const, climbable:true, box:box3(0,0,0,3,7,.16) };
  const wall = { id:32, material:'stone' as const, box:box3(-1,-1,-2,4,8,0) };
  const zone = { id:33, kind:'climb' as const, tag:'vine', box:box3(-.1,0,-.1,3.1,7,.8) };
  const adjacent = { ...zone, id:34, box:box3(3,0,0,6,7,.8) };
  const only = vineRoutes([solid,wall], []);
  expect(only.hanging).toEqual([solid]);
  expect(only.walls).toEqual([wall]);
  expect(vineRoutes([solid,wall],[zone,adjacent]).hanging).toEqual([solid,adjacent]);
  const g = vines(only.hanging,only.walls);
  g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeGreaterThan(6.95);
  expect(g.boundingBox!.min.y).toBeLessThan(.05);
  const p = g.attributes.position, c = g.attributes.color;
  let leaves = 0;
  for (let i = 0; i < p.count; i++) if (c.getY(i) > c.getX(i) && p.getZ(i) > 0) leaves++;
  expect(leaves).toBeGreaterThan(500);
  const far = vines(only.hanging,only.walls,false);
  expect(far.index!.count).toBeLessThan(g.index!.count*.5);
  // Each distant point must be an actual near point, including both ends
  // of every strand and the tips of the leaves attached to it.
  const xyz = (a: T.BufferAttribute | T.InterleavedBufferAttribute, i: number) => `${a.getX(i)},${a.getY(i)},${a.getZ(i)}`;
  const nearPoints = new Set(Array.from({length:p.count}, (_,i) => xyz(p,i)));
  const q = far.attributes.position;
  expect(Array.from({length:q.count}, (_,i) => nearPoints.has(xyz(q,i))).every(Boolean)).toBe(true);
  far.dispose(); g.dispose();
});

it.each(['x','z'] as const)('anchors vine stems against either %s wall and reaches the bottom', axis => {
  for (const sign of [-1,1]) {
    const box = axis === 'x' ? box3(0,0,0,.8,15,3) : box3(0,0,0,3,15,.8);
    const wall = box3(-3,-1,-3,6,15,6);
    if (sign < 0) wall.max[axis] = 0; else wall.min[axis] = .8;
    const g = vines([{id:2,kind:'climb',tag:'vine',box}], [{id:4,box:wall,material:'rock'}]);
    g.computeBoundingBox();
    const {min,max} = g.boundingBox!;
    expect(min.y).toBeLessThan(.05);
    expect(max.y).toBeGreaterThan(14.95);
    const p = g.attributes.position;
    expect(axis === 'x' ? p.getX(0) : p.getZ(0)).toBeCloseTo(sign < 0 ? 0 : .8, 0);
    const center = g.boundingBox!.getCenter(new T.Vector3());
    expect((center[axis]-.4)*sign).toBeGreaterThan(0);
    g.dispose();
  }
});

it('respects viewer fog until reset, then restores gameplay density on descent', () => {
  const base = .00408, fog = new T.FogExp2('#fff', base), update = surveyFog(fog);
  fog.density = base*.12;
  update(560);
  update(150);
  expect(fog.density).toBe(base*.12);
  fog.density = base;
  update(560);
  expect(fog.density).toBe(surveyDensity(base,560));
  update(3);
  expect(fog.density).toBe(base);
});

it('thins survey mist without compounding it or affecting normal camera heights', () => {
  const base = .00408;
  expect(surveyDensity(base,560)).toBeCloseTo(base*.12,4);
  expect(surveyDensity(base,3,true)).toBe(base*.12);
  expect(surveyDensity(base,560,false)).toBe(base);
  for (const h of [-8,3,25,65]) expect(surveyDensity(base,h)).toBe(base);
  let last = base;
  for (let h=75; h<600; h++) {
    const next = surveyDensity(base,h);
    expect(next).toBeLessThanOrEqual(last);
    last = next;
  }
});
