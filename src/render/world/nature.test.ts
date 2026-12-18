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

it.each(['maple','blossom'] as const)('grafts three %s leaders into a tapered bole at 2–3 m with one shared draw per part',kind=>{
  const stem=new Stem({id:21,tag:'trunk',material:'wood',box:box3(-.3,-.6,-.3,.3,6,.3)});
  stem.fork(.5);
  const trunk=bole(true).applyMatrix4(stem.transform),p=trunk.attributes.position;
  let root=0,neck=0;
  for(let i=0;i<p.count;i++) {
    const r=Math.hypot(p.getX(i),p.getZ(i));
    if(Math.abs(p.getY(i))<.16) root=Math.max(root,r);
    if(p.getY(i)>1.9) neck=Math.max(neck,r);
  }
  expect(root).toBeGreaterThan(.29);
  expect(neck).toBeLessThanOrEqual(.300001);
  expect(Math.max(...Array.from({length:p.count},(_,i)=>p.getY(i)))).toBeCloseTo(6,4);
  const geometry=new T.SphereGeometry(.4);geometry.computeBoundingSphere();
  const material=new T.MeshBasicMaterial(),key=cultivar(kind,42,8.6);
  const forest=new Forest([{kind,stem,seed:42,matrix:new T.Matrix4()}],{variants:new Map([[key,[{geometry,material}]]]),dispose(){}});
  forest.update(new T.Vector3(),130);
  const [near,mid]=forest.meshes,m=new T.Matrix4();
  expect(near.count).toBe(3);
  for(let i=0;i<3;i++) {
    near.getMatrixAt(i,m);
    const pivot=new T.Vector3(0,.405,0).applyMatrix4(m);
    expect(pivot.y).toBeGreaterThan(1.99);expect(pivot.y).toBeLessThan(2.8);
    expect(Math.hypot(pivot.x,pivot.z)).toBeLessThan(.001);
  }
  forest.update(new T.Vector3(75,0,0),130);expect(mid.count).toBe(1);
  trunk.dispose();geometry.dispose();material.dispose();near.dispose();mid.dispose();
});

it('retains all three old cherry grafts at 140 m without extending nearby ordinary cherries',()=>{
  const geometry=new T.SphereGeometry(.4);geometry.computeBoundingSphere();
  const material=new T.MeshBasicMaterial();
  const seed=6,variants=new Map([[cultivar('blossom',seed,16),[{geometry,material}]]]);
  const trees=[1.9,1].map((s,id)=>({kind:'blossom' as const,seed,matrix:new T.Matrix4().makeScale(s,s,s),
    stem:new Stem({id,tag:'trunk',material:'wood',box:box3(-.3,0,-.3,.3,5,.3)})}));
  const forest=new Forest(trees,{variants,dispose(){}});
  for(const [distance,count] of [[125,4],[140,3],[190,3],[191,0]]) {
    forest.update(new T.Vector3(distance,0,0),130);
    expect(forest.meshes[1].count).toBe(count);
  }
  for(const m of forest.meshes)m.dispose(); geometry.dispose();material.dispose();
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
