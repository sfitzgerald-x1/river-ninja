import { expect, it } from 'vitest';
import * as T from 'three';
import { bole, Stem } from './stems';
import { cultivar, Forest } from './nature';
import { reduceCrown } from './crown';
import { sprig } from './sprig';
import { Forms } from './forms';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { box3 } from '../../core/math';

it('shares two pine batches on the gate banks without restricting autumn maples or unrelated woods', () => {
  const variants = (kind: 'pine' | 'maple', tag?: string) => new Set(Array.from({length: 256}, (_, i) =>
    cultivar(kind, i, 7 + i % 7, tag)));
  expect(variants('pine', 'gates-wood')).toEqual(new Set(['Pine_2', 'Pine_3']));
  expect(variants('pine').size).toBeGreaterThan(10);
  expect(variants('maple', 'gates-wood')).toEqual(variants('maple'));
});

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

it.each(['maple','summer','blossom'] as const)('grafts three %s leaders into a tapered bole at 2–3 m with one shared draw per part',kind=>{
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
  const reduced=reduceCrown(geometry,false);
  const forest=new Forest([{kind,stem,seed:42,matrix:new T.Matrix4()}],{variants:new Map([[key,[{geometry,material,reduced}]]]),dispose(){}});
  forest.update(new T.Vector3(),130);
  const [near,mid,far]=forest.meshes,m=new T.Matrix4();
  expect(near.count).toBe(3);
  for(let i=0;i<3;i++) {
    near.getMatrixAt(i,m);
    const pivot=new T.Vector3(0,.405,0).applyMatrix4(m);
    expect(pivot.y).toBeGreaterThan(1.99);expect(pivot.y).toBeLessThan(2.8);
    expect(Math.hypot(pivot.x,pivot.z)).toBeLessThan(.001);
  }
  const grafts=near.instanceMatrix.array.slice();
  for(const d of [63.01,75,88,93,129.99,130.01,310]) {
    forest.update(new T.Vector3(d,0,0),130);
    expect(near.count).toBe(0);
    expect(mid.count+far.count).toBe(3);
    const seen=[];
    for(const mesh of [mid,far]) for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,m);seen.push(m.elements.slice());
    }
    for(let i=0;i<3;i++) expect(seen).toContainEqual(Array.from(grafts.slice(16*i,16*i+16)));
    if(d>130) expect(far.count).toBe(3);
  }
  trunk.dispose();geometry.dispose();reduced.dispose();material.dispose();near.dispose();mid.dispose();far.dispose();
});

it('drops only already-collapsed cards and keeps the original UVs and wash at handoff',()=>{
  const g=new T.BufferGeometry();
  const points:number[]=[];
  for(const x of [0,.01,.2]) points.push(x,0,0, x,.02,0, x+.02,0,0, x+.02,.02,0);
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(24),2));
  g.setIndex([0,1,2,2,1,3,4,5,6,6,5,7,8,9,10,10,9,11]);
  const far=reduceCrown(g,true),target=g.attributes.crownTarget;
  expect(far.index!.count).toBe(12);
  for(const name of ['position','uv','crownTarget']) expect(far.attributes[name]).toBe(g.attributes[name]);
  const visible:number[]=[];
  for(let i=0;i<g.index!.count;i+=3) {
    const ids=Array.from(g.index!.array.slice(i,i+3));
    const [a,b,c]=ids.map(j=>new T.Vector3().fromBufferAttribute(target,j));
    if(new T.Triangle(a,b,c).getArea()>0) visible.push(...ids);
  }
  expect(Array.from(far.index!.array)).toEqual(visible);
  for(let i=0;i<target.count;i++) expect(g.boundingSphere!.distanceToPoint(new T.Vector3().fromBufferAttribute(target,i))).toBeLessThan(1e-6);
  far.dispose();g.dispose();
});

it.each([true,false])('keeps both light and shade on high and low sprays through the last LOD (cherry: %s)',cherry=>{
  const {leaf,branch}=sprig(cherry?733:270,cherry);
  for(const g of [leaf,branch]) {
    const far=reduceCrown(g,g===leaf);
    const {position,crownTarget,sprayLight}=g.attributes;
    const a=new T.Vector3(), b=a.clone(), c=a.clone(), tri=new T.Triangle(a,b,c);
    const visible:number[]=[];
    for(let i=0;i<g.index!.count;i+=3) {
      const x=g.index!.getX(i),y=g.index!.getX(i+1),z=g.index!.getX(i+2);
      a.fromBufferAttribute(crownTarget,x);b.fromBufferAttribute(crownTarget,y);c.fromBufferAttribute(crownTarget,z);
      if(tri.getArea()>0) visible.push(x,y,z);
    }
    expect(Array.from(far.index!.array)).toEqual(visible);
    expect(visible.length).toBeLessThan(g.index!.count);
    if(g===leaf) {
      expect(far.attributes.sprayLight).toBe(sprayLight);
      for(const upper of [true,false]) {
        const wash=visible.filter(i=>upper ? position.getY(i)>.84 : position.getY(i)<.72).map(i=>sprayLight.getX(i));
        expect(Math.min(...wash)).toBeLessThan(.22);
        expect(Math.max(...wash)).toBeGreaterThan(.78);
      }
    } else {
      // A taper can lose facets, never a complete ring or a branch tip.
      for(let j=0;j<position.count;j+=6) {
        const ring=new Set<number>();
        for(let k=j;k<j+6;k++) ring.add(crownTarget.getX(k));
        expect(ring.size).toBeGreaterThanOrEqual(3);
      }
    }
    far.dispose();g.dispose();
  }
});

it('dries the autumn root pigment without changing the root geometry or ordinary winter finish',()=>{
  const field=new Heightfield(terrainFromFn(96,482,2,5,5,()=>51)),forms=new Forms(true);
  const paint=(dry:boolean)=>{forms.roots(100,486,.32,721,field,1,dry);return forms.geometry();};
  const bank=paint(true),fir=paint(false);
  expect(bank.attributes.position.array).toEqual(fir.attributes.position.array);
  expect(bank.index!.array).toEqual(fir.index!.array);
  for(const [mesh,finish] of [[bank,21],[fir,3]] as const) {
    const color=mesh.attributes.color;
    for(let i=0;i<color.count;i++) expect(color.getW(i)*255).toBeCloseTo(finish);
    mesh.dispose();
  }
});

it('keeps root paint outside the trunk within 1 cm of the ground, including across creases',()=>{
  // Seed 1 maple next to the path, with its 2 m terrain cells.
  const maple=new Heightfield({originX:-6,originZ:96,cellSize:2,cols:4,rows:4,heights:[
    45.949,45.949,45.955,45.957, 45.985,45.982,45.984,45.985,
    46.024,46.018,46.012,46.011, 46.078,46.071,46.064,46.062,
  ]});
  for(const [field,cx,cz,radius,seed] of [
    [maple,-4.132,98.612,.358,27787771],
    [new Heightfield(terrainFromFn(-4,-4,.5,17,17,(x,z)=>.43*x-.14*z)),0,0,.32,721],
    [new Heightfield(terrainFromFn(-4,-4,.5,17,17,(x,z)=>.6*Math.abs(x-.5)+.12*z)),0,0,.32,721],
  ] as const) {
    const forms=new Forms();forms.roots(cx,cz,radius,seed,field);
    const g=forms.geometry(), p=g.attributes.position, ix=g.index!;
    let reach=0,high=-Infinity;
    const check=({x,y,z}:T.Vector3)=>{
      const dist=Math.hypot(x-cx,z-cz), lift=y-field.height(x,z);
      if(dist>radius) high=Math.max(high,lift);
      if(lift>0) reach=Math.max(reach,dist);
    };
    const a=new T.Vector3(), b=a.clone(), c=a.clone(), q=a.clone();
    for(let i=0;i<p.count;i++) check(q.fromBufferAttribute(p,i));
    for(let i=0;i<ix.count;i+=3) {
      a.fromBufferAttribute(p,ix.getX(i)); b.fromBufferAttribute(p,ix.getX(i+1)); c.fromBufferAttribute(p,ix.getX(i+2));
      for(let u=0;u<=8;u++) for(let v=0;v<=8-u;v++)
        check(q.copy(a).multiplyScalar(1-(u+v)/8).addScaledVector(b,u/8).addScaledVector(c,v/8));
    }
    expect(reach).toBeGreaterThan(.65);
    expect(high).toBeLessThanOrEqual(.01);
    g.dispose();
  }
});

it('never swaps the island cherry or ordinary cherries for unrelated fans at the old horizons',()=>{
  const geometry=new T.SphereGeometry(.4);geometry.computeBoundingSphere();
  const material=new T.MeshBasicMaterial();
  const seed=6,variants=new Map([[cultivar('blossom',seed,16),[{geometry,material}]]]);
  const trees=[1.9,1].map((s,id)=>({kind:'blossom' as const,seed,matrix:new T.Matrix4().makeScale(s,s,s),
    stem:new Stem({id,tag:'trunk',material:'wood',box:box3(-.3,0,-.3,.3,5,.3)})}));
  const forest=new Forest(trees,{variants,dispose(){}});
  for(const distance of [125,140,190,191,300]) {
    forest.update(new T.Vector3(distance,0,0),130);
    expect(forest.meshes[1].count).toBe(4);
  }
  for(const m of forest.meshes)m.dispose(); geometry.dispose();material.dispose();
});

it('isolates near bark shadow programs during warm-up and releases them with their source material', () => {
  const geometry = new T.BoxGeometry();
  geometry.computeBoundingSphere();
  const map = new T.Texture();
  const bark = new T.MeshLambertMaterial({ map, shadowSide: T.DoubleSide });
  const leaf = new T.MeshLambertMaterial({ map, alphaTest: .33, shadowSide: T.DoubleSide });
  const parts = [{ geometry, material: bark }, { geometry, material: leaf }];
  const trees = (['blossom', 'pine'] as const).map((kind, id) => ({
    kind, seed: 42, matrix: new T.Matrix4(),
    stem: new Stem({ id, tag: 'trunk', material: 'wood', box: box3(-.3, 0, -.3, .3, 5, .3) }),
  }));
  const variants = new Map(trees.map(t => [cultivar(t.kind, t.seed, 8.6), parts]));
  const forest = new Forest(trees, { variants, dispose() {} });
  // Warm-up sees these batches even before their first visible frame.
  const casters = forest.meshes.filter(m => m.castShadow && m.material === bark);
  expect(casters).toHaveLength(2);
  const depth = casters[0].customDepthMaterial;
  expect(depth).toBeInstanceOf(T.MeshDepthMaterial);
  expect(casters[1].customDepthMaterial).toBe(depth);
  for (const m of forest.meshes) if (!m.castShadow || m.material === leaf) expect(m.customDepthMaterial).toBeUndefined();
  let disposed = 0;
  depth!.addEventListener('dispose', () => disposed++);
  for (const m of forest.meshes) m.dispose();
  bark.dispose(); leaf.dispose(); geometry.dispose(); map.dispose();
  expect(disposed).toBe(1);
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
  for (const distance of [0, 42, 43, 63, 64, 130, 131]) {
    forest.update(new T.Vector3(distance, 0, 0), 130);
    expect(near.count).toBe(Number(distance <= 63));
    expect(mid.count).toBe(Number(distance > 63));
    const actual = new T.Matrix4();
    (distance <= 63 ? near : mid).getMatrixAt(0, actual);
    expect(actual.elements[0]).toBeCloseTo(7.74 * Math.cos(1.2), 5);
    expect(actual.elements[2]).toBeCloseTo(-7.74 * Math.sin(1.2), 5);
  }
  stem.visible = false;
  forest.update(new T.Vector3(75, 0, 0), 130);
  expect(mid.count).toBe(0);
  near.dispose(); mid.dispose(); geometry.dispose(); material.dispose();
});
