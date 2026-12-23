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
  const post=x+Math.sign(x)*1.1;
  for(const z of [.75,13.25]) wood('first-bridge-post',box3(post-.15,-1.35,z-.15,post+.15,1.5,z+.15));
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
    const {min,max}=board.box;
    let span=0, peak=-Infinity, error=0;
    // Only the rail's upper face overhangs both sides by 13 mm.
    // A straight segment against a constant top has its worst error at an end.
    for(let i=0;i<pos.count;i+=4) {
      const left=(j:number)=>Math.abs(pos.getX(j)-min.x+.013)<.0001;
      const right=(j:number)=>Math.abs(pos.getX(j)-max.x-.013)<.0001;
      if(!left(i) && !right(i)) {
        for(let j=i;j<i+4;j++) {
          const z=pos.getZ(j), x=pos.getX(j);
          if(z>min.z+.02 && z<max.z-.02 && x>min.x-.05 && x<max.x+.05 && pos.getY(j)>max.y+.1001)
            throw Error(`Tall upright at ${x}, ${z}`);
        }
        continue;
      }
      const z=pos.getZ(i), end=pos.getZ(i+1), y=pos.getY(i), top=pos.getY(i+1);
      if(!left(i) || !right(i+3) || end<=z || pos.getY(i+3)!==y) continue;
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

it('shows both faces of every solid bay at knee, waist and chest height, with only narrow light slots',()=>{
  const [wood]=firstBridge(parts)!.meshes;
  const ray=new T.Raycaster();
  // 1 cm pitch: even four adjacent misses must be bracketed by wood at most
  // 5 cm apart. Do not count the far face, the other rail or a distant prop.
  for(const {box:{min,max}} of parts.filter(s=>s.tag==='beam')) {
    for(const y of [.32,.53,.86]) for(const dir of [-1,1]) {
      const face=dir>0?min.x:max.x;
      ray.ray.direction.set(dir,0,0);
      let last=min.z, widest=0, slots=0;
      for(let i=0;i<(max.z-min.z)*100;i++) {
        const z=min.z+(i+.5)/100;
        ray.ray.origin.set(face-dir*.5,y,z);
        const hit=ray.intersectObject(wood)[0];
        if(!hit || Math.abs(hit.point.x-face)>.05) continue;
        if(z-last>.015) slots++;
        widest=Math.max(widest,z-last);
        last=z;
      }
      expect(Math.max(widest,max.z-last)).toBeLessThanOrEqual(.05001);
      if(y===.32) expect(slots).toBeGreaterThan(50); // not a solid panel
    }
  }
},20000);

it('matches all four corners of each square post and leaves the passage beside it open',()=>{
  const [wood]=firstBridge(parts)!.meshes;
  const ray=new T.Raycaster();
  for(const {box:{min,max}} of parts.filter(s=>s.tag==='first-bridge-post')) {
    const centre=new T.Vector3((min.x+max.x)/2,0,(min.z+max.z)/2);
    for(const y of [min.y+.01,.32,.53,.86,1.24]) {
      for(const dx of [-1,1]) for(const dz of [-1,1]) {
        const corner=new T.Vector3(dx>0?max.x:min.x,y,dz>0?max.z:min.z);
        ray.ray.direction.set(-dx,0,-dz).normalize();
        ray.ray.origin.copy(corner).addScaledVector(ray.ray.direction,-.12);
        const hit=ray.intersectObject(wood)[0];
        expect(hit?.point.distanceTo(corner)).toBeLessThan(.05);
      }
      ray.ray.origin.set(Math.sign(centre.x)*2.9,y,0);
      ray.ray.direction.set(0,0,1);
      expect(ray.intersectObject(wood)).toHaveLength(0);
    }
  }
});

it('seats every plank on its collision surface, keeps both rails continuous and lights all four corners',()=>{
  const {meshes:[wood,lamps,glow]}=firstBridge(parts)!;
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(let i=0;i<140;i++) {
    const z=.05+i/10;
    ray.ray.origin.set(0,3,z);
    expect(ray.intersectObject(wood)[0]?.point.y).toBeCloseTo(parts[0].box.max.y,5);
    if(z>.6 && z<13.4) for(const x of [-2.35,2.35]) {
      ray.ray.origin.set(x,3,z);
      expect(ray.intersectObject(wood)[0]?.point.y).toBeGreaterThan(.7799);
    }
  }
  // Outside the uprights the side timbers should arch, not the walking surface.
  for(const x of [-2.53,2.53]) {
    const at=(z:number)=>{
      ray.ray.origin.set(x,3,z);
      return ray.intersectObject(wood)[0].point.y;
    };
    expect(at(7)-Math.max(at(.8),at(13.2))).toBeGreaterThan(.2);
  }
  for(const x of [-3.45,3.45]) for(const z of [.75,13.25]) {
    ray.ray.origin.set(x+.20,3,z);
    expect(ray.intersectObject(lamps)[0]?.point.y).toBeGreaterThan(1.5);
  }
  expect(lamps.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(glow.geometry.attributes.position.count).toBe(16);
  expect(glow.material.depthTest).toBe(true);
});
