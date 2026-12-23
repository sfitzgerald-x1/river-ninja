import { expect, it } from 'vitest';
import * as T from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { townGeometry, townParts } from './townWall';

// Deliberately translated from the village: don't depend on a seed or absolute heights.
function bridge() {
  const parts:Solid[]=[];
  function add(kind:string,box:Solid['box']) {
    parts.push({id:parts.length,leg:2,tag:`brook-arch-${kind}`,material:'stone',box});
  }
  for(let k=0;k<16;k++) {
    const z=k*.5,y=11-.16*k/15+.6*Math.sin(k*Math.PI/15);
    add('deck',box3(-1.8,y-.35,z,1.8,y,z+.5));
  }
  for(const s of [-1,1]) {
    const y=(z:number)=>11-.16*z/8+.6*Math.sin(Math.PI*z/8);
    for(let z=0;z<8;z++) {
      const x=s*1.975;
      add('rail',box3(x-.175,9,z,x+.175,Math.max(y(z),y(z+1))+.6,z+1));
    }
    for(const z of [0,7.5]) {
      const x=s*2.05;
      add('post',box3(x-.25,9,z,x+.25,y(z===0?0:8)+.95,z+.5));
    }
  }
  return parts.reverse();
}

it('selects only the leg two brook, leaving local steps, dwellings and other crossings alone',()=>{
  const parts=bridge(), deck=parts.find(s=>s.tag==='brook-arch-deck')!;
  const others=['bridge-step','farm-tile','village-roof','bridge'].map(tag=>({...deck,tag}));
  expect(townParts([...parts,...others,{...deck,leg:4}])).toEqual(parts);
});

it('seats three intermediate veranda piers on the buried footing below the existing boards',()=>{
  const porch=box3(5,8,10,14,9.5,11.36);
  const mesh=new T.Mesh(townGeometry(bridge(),[porch]),new T.MeshBasicMaterial({side:T.DoubleSide}));
  for(const u of [.3,.5,.7]) {
    const at=(y:number,dir:number)=>new T.Raycaster(new T.Vector3(5+9*u,y,10.23),new T.Vector3(0,dir,0)).intersectObject(mesh)[0];
    expect(at(12,-1).point.y).toBeCloseTo(8+1.5*.58,4);
    expect(at(6,1).point.y).toBeCloseTo(8,4);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('fits the tread centres, continuous coping and two diagonally opposed lanterns without filling the waterway',()=>{
  const parts=bridge(),before=structuredClone(parts);
  const mesh=new T.Mesh(townGeometry(parts),new T.MeshBasicMaterial({side:T.DoubleSide}));
  expect(parts).toEqual(before);
  const down=(x:number,z:number)=>new T.Raycaster(new T.Vector3(x,20,z),new T.Vector3(0,-1,0)).intersectObject(mesh)[0];
  for(const {tag,box:{min,max}} of parts) {
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
    if(tag==='brook-arch-deck') {
      for(const dx of [-1.79,0,1.79])expect(down(dx,z).point.y).toBeCloseTo(max.y,4);
      // Shared stone atlas; texture coordinates must not reset on each tread.
      expect(down(x,z).uv!.y).toBeCloseTo(.94-.66*z/8,4);
    } else if(tag==='brook-arch-post') {
      const height=down(x,z).point.y-max.y;
      if(x*(z-4)<0)expect(height).toBeCloseTo(.77,2);
      else expect(height).toBeCloseTo(0,4);
    } else {
      for(const dz of [-.25,.25])if(z+dz>.5 && z+dz<7.5) {
        expect(down(x,z+dz).point.y-down(0,z+dz).point.y).toBeCloseTo(.6,4);
      }
      if(max.z<7.5)expect(Math.abs(down(x,max.z-.001).point.y-down(x,max.z+.001).point.y)).toBeLessThan(.001);
    }
  }
  const across=(y:number)=>new T.Raycaster(new T.Vector3(-5,y,4),new T.Vector3(1,0,0)).intersectObject(mesh);
  expect(across(10.5)).toHaveLength(0);
  expect(across(11.39).length).toBeGreaterThan(0);
  expect(mesh.geometry.index!.count/3).toBeLessThan(2000);
  mesh.material.dispose();mesh.geometry.dispose();
});
