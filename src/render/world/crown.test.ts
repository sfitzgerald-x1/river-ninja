import { expect, it } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import { crownCut, crownEnd, crownShadow, crownWidth, reduceCrown } from './crown';
import { cultivar, Forest } from './nature';
import { sprig } from './sprig';
import { SHADOW_LAYER, Stem } from './stems';

it('keeps leaf clusters broad from every trail direction, not a stack of edge-on slivers',()=>{
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),view=new T.Vector3();
  function area(g:T.BufferGeometry) {
    const p=g.attributes.position, index=g.index!;
    let area=0;
    for(let j=0;j<index.count;j+=3) {
      a.fromBufferAttribute(p,index.getX(j));
      b.fromBufferAttribute(p,index.getX(j+1)).sub(a);
      c.fromBufferAttribute(p,index.getX(j+2)).sub(a);
      area+=Math.abs(b.cross(c).dot(view));
    }
    return area;
  }
  for(const seed of [268,269,270,271,272,273,732,733,734,735,736]) {
    const {leaf,branch}=sprig(seed,seed>=732);
    const reduced=reduceCrown(leaf,true), posed=crownShadow(reduced);
    for(let i=0;i<8;i++) {
      view.set(Math.cos(i*Math.PI/8),0,Math.sin(i*Math.PI/8));
      expect(area(posed)/area(leaf)).toBeGreaterThan(.62);
    }
    leaf.dispose();branch.dispose();reduced.dispose();posed.dispose();
  }
});

it.each(['blossom','maple','summer'] as const)('separates %s crown shadows without losing close detail, far forks or sightline culling',kind=>{
  const seed=771, key=cultivar(kind,seed,8.6);
  const {branch,leaf}=sprig((kind==='blossom'?731:267)+Number(key.at(-1)),kind==='blossom');
  const parts=[branch,leaf].map(geometry=>{
    const material=new T.MeshLambertMaterial({alphaTest:geometry===leaf ? .33 : 0});
    const reduced=reduceCrown(geometry,geometry===leaf);
    const shadow=crownShadow(reduced);
    expect(shadow.index).toBe(reduced.index);
    expect(shadow.attributes.position).toBe(geometry.attributes.crownTarget);
    expect(shadow.attributes.uv).toBe(geometry.attributes.uv);
    expect(reduced.index!.count).toBeLessThan(geometry.index!.count*.28);
    return {geometry,material,reduced,shadow};
  });
  const stem=new Stem({id:1,tag:'trunk',material:'wood',box:box3(-.35,0,-.35,.35,2,.35)});
  stem.fork(.5);
  const matrix=new T.Matrix4().makeScale(1.5,1.5,1.5);
  const forest=new Forest([{kind,seed,stem,matrix}],{variants:new Map([[key,parts]]),dispose(){}});
  const light=forest.meshes.filter(m=>m.castShadow),paint=forest.meshes.filter(m=>m.layers.isEnabled(0));
  expect(light.length).toBe(2);
  expect(light.every(m=>m.layers.isEnabled(SHADOW_LAYER)&&!m.layers.isEnabled(0))).toBe(true);
  expect(paint.length).toBe(4);
  const eye=new T.Vector3(),m=new T.Matrix4(),origin=new T.Vector3();
  for(let x=0;x<104;x+=.75) {
    forest.update(eye.setX(x),285);
    for(const part of parts) {
      const near=paint.find(mesh=>mesh.geometry===part.geometry)!;
      const far=paint.find(mesh=>mesh.geometry===part.reduced)!;
      expect(near.count+far.count).toBe(3);
      expect(near.receiveShadow).toBe(far.receiveShadow);
      // Any legal sub-metre camera movement before the next CPU snapshot
      // must still see fully collapsed triangles in the reduced index.
      for(let j=0;j<far.count;j++) {
        far.getMatrixAt(j,m);
        const scale=Math.max(1,new T.Vector3().setFromMatrixColumn(m,0).length()/crownWidth);
        expect((eye.distanceTo(origin.setFromMatrixPosition(m))-1)/scale).toBeGreaterThan(crownEnd);
      }
      if(x<15) expect(near.count).toBe(3);
      if(x>90) expect(far.count).toBe(3);
    }
  }
  expect(Math.sqrt(crownCut)).toBeGreaterThan(crownEnd+1);
  stem.visible=false;
  forest.update(eye.setX(9),285);
  expect(light.map(m=>m.count)).toEqual([3,3]);
  expect(paint.every(m=>!m.visible)).toBe(true);
  forest.update(eye.setX(100),285);
  expect(forest.meshes.every(m=>!m.visible)).toBe(true);
  for(const mesh of forest.meshes) mesh.dispose();
  for(const p of parts) {p.geometry.dispose();p.material.dispose();p.reduced.dispose();p.shadow.dispose();}
});
