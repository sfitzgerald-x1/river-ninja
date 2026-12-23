import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { firstBridge } from './firstBridge';
import { buildJourney } from '../../world';

// Same serialized pieces as the crossing. No dependency on which Journey
// layout the current build enables, or on temporary builder records.
const parts:Solid[]=[];
function wood(tag:string,box:Solid['box']) {
  parts.push({tag,box,group:1320,id:parts.length,material:'wood'});
}
wood('bridge',box3(-2.2,-.35,0,2.2,0,14));
for(const x of [-2.35,2.35]) {
  wood('beam',box3(x-.15,0,.6,x+.15,.9,13.4));
  for(const z of [.45,13.55]) wood('first-bridge-post',box3(x-.15,-.35,z-.15,x+.15,1.5,z+.15));
  for(let i=1;i<5;i++) wood('first-bridge-rail',box3(x-.15,.9,.6+i*12.8/6,x+.15,.92,.6+(i+1)*12.8/6));
}

it('replaces only the complete new crossing, not old saves, river piers or adjacent groups',()=>{
  expect(firstBridge(parts.filter(s=>!s.tag?.startsWith('first-bridge-')))).toBeUndefined();
  expect(firstBridge(parts.filter(s=>s.id!==parts.find(p=>p.tag==='first-bridge-post')!.id))).toBeUndefined();
  const saved:Solid[]=JSON.parse(JSON.stringify(parts)).reverse();
  const bridge=firstBridge([...saved,{...parts[0],group:1321},{...parts[0],tag:'pillar'}])!;
  expect(bridge.parts).toEqual(new Set(saved));
});

it('bows both handrails 12 cm above the Journey rails and stays within 15 cm along the full boards',()=>{
  const bridge=firstBridge(buildJourney(1).solids)!;
  const pos=bridge.meshes[0].geometry.attributes.position;
  const boards=[...bridge.parts].filter(s=>s.tag==='beam');
  expect(boards).toHaveLength(2);
  for(const board of boards) {
    const {min,max}=board.box, x=(min.x+max.x)/2;
    const solids=[...bridge.parts].filter(s=>s.tag==='first-bridge-rail' && s.box.min.x<x && x<s.box.max.x);
    let span=0, peak=-Infinity, error=0;
    // The .135 m wide upper faces exclude post caps, lashings and the stringer.
    // A straight segment against a constant top has its worst error at an end.
    for(let i=0;i<pos.count;i+=4) {
      if(Math.abs(pos.getX(i)-x+.0675)>.0001 || Math.abs(pos.getX(i+3)-x-.0675)>.0001) continue;
      const z=pos.getZ(i), end=pos.getZ(i+1), y=pos.getY(i), top=pos.getY(i+1);
      if(end<=z || pos.getY(i+3)!==y) continue;
      const lo=Math.max(z,min.z), hi=Math.min(end,max.z);
      if(hi<=lo) continue;
      span+=hi-lo;
      peak=Math.max(peak,y,top);
      const cuts=[lo,...solids.flatMap(s=>[s.box.min.z,s.box.max.z]).filter(v=>lo<v && v<hi),hi].sort((a,b)=>a-b);
      for(let k=1;k<cuts.length;k++) {
        const a=cuts[k-1], b=cuts[k], mid=(a+b)/2;
        if(b-a<.0001) continue; // float32 rounding at a solid edge
        const floor=solids.find(s=>s.box.min.z<=mid && mid<s.box.max.z)?.box.max.y??max.y;
        for(const p of [a,b]) error=Math.max(error,Math.abs(y+(top-y)*(p-z)/(end-z)-floor));
      }
    }
    expect(span).toBeCloseTo(max.z-min.z,4);
    expect(peak).toBeCloseTo(Math.max(...solids.map(s=>s.box.max.y))+.12,5);
    expect(error).toBeLessThanOrEqual(.15);
  }
},30000);

it('seats every plank on its collision surface, keeps both rails continuous and lights all four corners',()=>{
  const {meshes:[wood,lamps,glow]}=firstBridge(parts)!;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(let i=0;i<140;i++) {
    const z=.05+i/10;
    ray.ray.origin.set(0,3,z);
    expect(ray.intersectObject(wood)[0]?.point.y).toBeCloseTo(parts[0].box.max.y,5);
    if(z>.45 && z<13.55) for(const x of [-2.35,2.35]) {
      ray.ray.origin.set(x,3,z);
      expect(ray.intersectObject(wood)[0]?.point.y).toBeGreaterThanOrEqual(.78);
    }
  }
  // Outside the uprights the side timbers should arch, not the walking surface.
  for(const x of [-2.51,2.51]) {
    const at=(z:number)=>{
      ray.ray.origin.set(x,3,z);
      return ray.intersectObject(wood)[0].point.y;
    };
    expect(at(7)-Math.max(at(.8),at(13.2))).toBeGreaterThan(.2);
  }
  for(const x of [-2.35,2.35]) for(const z of [.45,13.55]) {
    ray.ray.origin.set(x+.20,3,z);
    expect(ray.intersectObject(lamps)[0]?.point.y).toBeGreaterThan(1.5);
  }
  expect(lamps.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(glow.geometry.attributes.position.count).toBe(16);
  expect(glow.material.depthTest).toBe(true);
});
