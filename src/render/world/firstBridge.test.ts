import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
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
  const post=x+Math.sign(x)*.25;
  for(const z of [.45,13.55]) wood('first-bridge-post',box3(post-.15,-.35,z-.15,post+.15,1.5,z+.15));
}

it('replaces only the complete new crossing, not old saves, river piers or adjacent groups',()=>{
  expect(firstBridge(parts.filter(s=>!s.tag?.startsWith('first-bridge-')))).toBeUndefined();
  expect(firstBridge(parts.filter(s=>s.id!==parts.find(p=>p.tag==='first-bridge-post')!.id))).toBeUndefined();
  const saved:Solid[]=JSON.parse(JSON.stringify(parts)).reverse();
  const bridge=firstBridge([...saved,{...parts[0],group:1321},{...parts[0],tag:'pillar'}])!;
  expect(bridge.parts).toEqual(new Set(saved));
});

it.each([1,2,3])('aligns both rails and all four lanterns in built and prebuilt Journey seed %i',seed=>{
  const level=buildJourney(seed);
  for(const map of [level,parsePrebuilt(prebuiltJson(level))]) checkAlignment(map.solids);
},120000);

function checkAlignment(solids:readonly Solid[]) {
  const bridge=firstBridge(solids)!;
  const [wood,lamps,glow]=bridge.meshes;
  const pos=wood.geometry.attributes.position;
  const boards=[...bridge.parts].filter(s=>s.tag==='beam');
  const posts=[...bridge.parts].filter(s=>s.tag==='first-bridge-post');
  expect(bridge.parts.size).toBe(7);
  expect(boards).toHaveLength(2);
  expect(posts).toHaveLength(4);
  for(const board of boards) {
    const {min,max}=board.box, x=(min.x+max.x)/2;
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
      error=Math.max(error,Math.abs(y-max.y),Math.abs(top-max.y));
    }
    expect(span).toBeCloseTo(max.z-min.z,4);
    expect(peak).toBeCloseTo(max.y+.14,5);
    expect(error).toBeLessThanOrEqual(.15);
  }
  // Measure the paper and its separate wash, not just the post used to place them.
  for(const {box:{min,max}} of posts) {
    const x=(min.x+max.x)/2, z=(min.z+max.z)/2;
    for(const mesh of [lamps,glow]) {
      const vertices=mesh.geometry.attributes.position, bounds=new T.Box3();
      for(let i=0;i<vertices.count;i++) {
        const p=new T.Vector3().fromBufferAttribute(vertices,i);
        if(Math.abs(p.x-x)<.5 && Math.abs(p.z-z)<.5) bounds.expandByPoint(p);
      }
      const centre=bounds.getCenter(new T.Vector3());
      expect(centre.x).toBeCloseTo(x,4);
      expect(centre.z).toBeCloseTo(z,4);
      expect(centre.y).toBeCloseTo(max.y+.39,4);
    }
  }
}

it('seats every plank on its collision surface, keeps both rails continuous and lights all four corners',()=>{
  const {meshes:[wood,lamps,glow]}=firstBridge(parts)!;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(let i=0;i<140;i++) {
    const z=.05+i/10;
    ray.ray.origin.set(0,3,z);
    expect(ray.intersectObject(wood)[0]?.point.y).toBeCloseTo(parts[0].box.max.y,5);
    if(z>.45 && z<13.55) for(const x of [-2.35,2.35]) {
      const turn=Math.max(0,.6-z,z-13.4)/.15;
      ray.ray.origin.set(x+Math.sign(x)*.25*turn,3,z);
      expect(ray.intersectObject(wood)[0]?.point.y).toBeGreaterThan(.7799);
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
  for(const x of [-2.6,2.6]) for(const z of [.45,13.55]) {
    ray.ray.origin.set(x+.20,3,z);
    expect(ray.intersectObject(lamps)[0]?.point.y).toBeGreaterThan(1.5);
  }
  expect(lamps.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(glow.geometry.attributes.position.count).toBe(16);
  expect(glow.material.depthTest).toBe(true);
});
