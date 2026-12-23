import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { firstBridge } from './firstBridge';

// Same serialized pieces as the crossing. No dependency on which Journey
// layout the current build enables, or on temporary builder records.
const parts:Solid[]=[];
function wood(tag:string,box:Solid['box']) {
  parts.push({tag,box,group:1320,id:parts.length,material:'wood'});
}
wood('bridge',box3(-2.2,-.35,0,2.2,0,14));
for(let i=1;i<=26;i++) wood('bridge',box3(-2.2,0,i/2,2.2,.35*Math.sin(i*Math.PI/27),(i+1)/2));
for(const x of [-2.35,2.35]) {
  wood('beam',box3(x-.15,0,.6,x+.15,.9,13.4));
  for(const z of [.45,13.55]) wood('first-bridge-post',box3(x-.15,-.35,z-.15,x+.15,1.5,z+.15));
  for(let i=1;i<5;i++) wood('first-bridge-rail',box3(x-.15,.9,.6+i*12.8/6,x+.15,1.25,.6+(i+1)*12.8/6));
}

it('replaces only the complete new crossing, not old saves, river piers or adjacent groups',()=>{
  expect(firstBridge(parts.filter(s=>!s.tag?.startsWith('first-bridge-')))).toBeUndefined();
  expect(firstBridge(parts.filter(s=>s.id!==parts.find(p=>p.tag==='first-bridge-post')!.id))).toBeUndefined();
  const saved:Solid[]=JSON.parse(JSON.stringify(parts)).reverse();
  const bridge=firstBridge([...saved,{...parts[0],group:1321},{...parts[0],tag:'pillar'}])!;
  expect(bridge.parts).toEqual(new Set(saved));
});

it('seats every plank on its collision surface, keeps both rails continuous and lights all four corners',()=>{
  const {meshes:[wood,lamps,glow]}=firstBridge(parts)!;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(let i=0;i<140;i++) {
    const z=.05+i/10;
    const top=Math.max(...parts.filter(s=>s.tag==='bridge' && s.box.min.z<=z && s.box.max.z>=z).map(s=>s.box.max.y));
    ray.ray.origin.set(0,3,z);
    expect(ray.intersectObject(wood)[0]?.point.y).toBeCloseTo(top,5);
    if(z>.45 && z<13.55) for(const x of [-2.35,2.35]) {
      ray.ray.origin.set(x,3,z);
      expect(ray.intersectObject(wood)[0]?.point.y).toBeGreaterThanOrEqual(.899);
    }
  }
  for(const x of [-2.35,2.35]) for(const z of [.45,13.55]) {
    ray.ray.origin.set(x+.20,3,z);
    expect(ray.intersectObject(lamps)[0]?.point.y).toBeGreaterThan(1.5);
  }
  expect(lamps.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(glow.geometry.attributes.position.count).toBe(16);
  expect(glow.material.depthTest).toBe(true);
});
