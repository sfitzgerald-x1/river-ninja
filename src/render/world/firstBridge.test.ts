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
for(const x of [-2.35,2.35]) wood('beam',box3(x-.15,0,.6,x+.15,.9,13.4));

it('recognises the original three pieces in any order, ignoring piers and adjacent groups',()=>{
  for(const missing of parts) expect(firstBridge(parts.filter(s=>s!==missing))).toBeUndefined();
  expect(firstBridge([...parts,parts[1]])).toBeUndefined();
  const saved:Solid[]=JSON.parse(JSON.stringify(parts)).reverse();
  const bridge=firstBridge([...saved,{...parts[0],group:1321},{...parts[0],tag:'pillar'}])!;
  expect(bridge.parts).toEqual(new Set(saved));
});

it('keeps the same joinery when the rail solids extend to the underside of the deck',()=>{
  const lowered=structuredClone(parts);
  for(const s of lowered) if(s.tag==='beam') s.box.min.y=parts[0].box.min.y;
  checkAlignment(lowered);
  const before=firstBridge(parts)!.meshes, after=firstBridge(lowered)!.meshes;
  for(const [i,mesh] of before.entries()) {
    expect(after[i].geometry.attributes.position.array).toEqual(mesh.geometry.attributes.position.array);
  }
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
  expect(bridge.parts.size).toBe(3);
  expect(boards).toHaveLength(2);
  // The only exception is the buried end sills: at most 62 cm of air
  // under the board, versus 105 cm needed even crouching or sliding.
  const deck=[...bridge.parts].find(s=>s.tag==='bridge')!.box;
  const boxes=[...bridge.parts].map(({box:{min,max}})=>new T.Box3(
    new T.Vector3(min.x,min.y,min.z),new T.Vector3(max.x,max.y,max.z)));
  const corners=Array.from({length:4},()=>new T.Vector3());
  const sill=(box:T.Box3)=>{
    const length=box.max.y===deck.max.y ? .64 : .32;
    return corners.some(p=>Math.abs(p.y-(deck.min.y-1))<.0001) &&
      corners.every(p=>p.x>=box.min.x-.0001 && p.x<=box.max.x+.0001 && p.y<=deck.max.y+.0001 &&
        p.y>=deck.min.y-1.0001 && p.z>=box.min.z-.0001 && p.z<=box.max.z+.0001) &&
      (corners.every(p=>p.z<=box.min.z+length+.0001) || corners.every(p=>p.z>=box.max.z-length-.0001));
  };
  for(const mesh of [wood,lamps]) {
    const attr=mesh.geometry.attributes.position;
    let farthest=0;
    // Both triangles of a quad must fit the same rounded box: by
    // convexity that bounds the whole span, including the lower edge.
    for(let i=0;i<attr.count;i+=4) {
      corners.forEach((p,j)=>p.fromBufferAttribute(attr,i+j));
      if(mesh===wood && boxes.some(sill)) continue;
      const gap=Math.min(...boxes.map(b=>Math.max(...corners.map(p=>b.distanceToPoint(p)))));
      farthest=Math.max(farthest,gap);
    }
    expect(farthest).toBeLessThanOrEqual(.15);
  }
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
          if(z>min.z+.4 && z<max.z-.4 && x>min.x-.05 && x<max.x+.05 && pos.getY(j)>max.y+.1001)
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
  // Measure the paper and its separate wash at both ends of each board.
  for(const {box:{min,max}} of boards) for(const z of [min.z+.15,max.z-.15]) {
    const x=(min.x+max.x)/2;
    for(const mesh of [lamps,glow]) {
      const vertices=mesh.geometry.attributes.position, bounds=new T.Box3();
      for(let i=0;i<vertices.count;i++) {
        const p=new T.Vector3().fromBufferAttribute(vertices,i);
        if(Math.abs(p.x-x)<.5 && Math.abs(p.z-z)<.5) bounds.expandByPoint(p);
      }
      const centre=bounds.getCenter(new T.Vector3());
      expect(centre.x).toBeCloseTo(x,4);
      expect(centre.z).toBeCloseTo(z,4);
      expect(centre.y).toBeCloseTo(max.y-.175,4);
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
        // Look through the applied lamp frame to the slats behind it.
        if(!ray.intersectObject(wood).some(hit=>Math.abs(hit.point.x-face)<=.05)) continue;
        if(z-last>.015) slots++;
        widest=Math.max(widest,z-last);
        last=z;
      }
      expect(Math.max(widest,max.z-last)).toBeLessThanOrEqual(.05001);
      if(y===.32) expect(slots).toBeGreaterThan(50); // not a solid panel
    }
  }
},120_000);

it('shows lit paper at all four board ends from the road and river sides',()=>{
  checkAlignment(parts);
  const [wood,lamps]=firstBridge(parts)!.meshes;
  const ray=new T.Raycaster();
  for(const x of [-2.35,2.35]) for(const z of [.75,13.25]) {
    const target=new T.Vector3(x,.725,z);
    for(const eye of [new T.Vector3(0,1.55,z<7?-5:19),new T.Vector3(Math.sign(x)*8,1.4,z)]) {
      ray.set(eye,target.clone().sub(eye).normalize());
      const first=ray.intersectObjects<T.Object3D>([wood,lamps])[0];
      expect(first?.object===lamps).toBe(true);
      expect(first.point.distanceTo(target)).toBeLessThan(.3);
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
    expect(at(7)-Math.max(at(1.05),at(12.95))).toBeGreaterThan(.2);
  }
  expect(lamps.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(glow.geometry.attributes.position.count).toBe(16);
  expect(glow.material.depthTest).toBe(true);
});
