import { MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PAGODA } from '../../world/journey/palace/courtPagoda';
import { Sight } from '../ink/sight';
import { GardenCues } from './gardenCues';
import { Waymarks } from './waymarks';

// The balcony as seen from the seal, lifted another 3 m to catch fixed heights.
function assemble() {
  const solids:Solid[]=[];
  function wood(tag:string,box:Solid['box']) { solids.push({id:solids.length+1,material:'wood',tag,box}); }
  const {door,shutter}=PAGODA;
  for(const z of [852.672,851.4]) wood(door.tag,box3(5.62,82.4,z,5.92,86.4,z+1.272));
  for(const x of [-9.6,9.4]) wood(shutter.tag,box3(x,87.272,841.8,x+.2,92.39,858.2));
  for(const z of [841.8,858]) wood(shutter.tag,box3(-9.4,87.272,z,9.4,92.39,z+.2));
  for(const x of [-9.4,7.3]) wood(shutter.tag,box3(x,92.19,842,x+2.1,92.39,858));
  for(const z of [842,856]) wood(shutter.tag,box3(-7.3,92.19,z,7.3,92.39,z+2));
  const before=structuredClone(solids),light={value:1},cues=new GardenCues(light);
  const material=new MeshBasicMaterial();
  const panels=cues.panels(solids,new Waymarks(true),material,new Sight());
  expect(panels).toHaveLength(1);
  const mesh=panels[0];
  const blocked=(eye:Vector3,mark:Vector3)=>{
    const ray=new Raycaster(eye,mark.clone().sub(eye).normalize(),0,eye.distanceTo(mark));
    return mesh.visible && ray.intersectObject(mesh).length>0;
  };
  const done=()=>{
    expect(solids).toEqual(before);
    mesh.geometry.dispose();material.dispose();
  };
  return {mesh,light,cues,blocked,done};
}

it('closes all four sides, the lid and the east doorway without a hold or a sightline to the Lady',()=>{
  const {mesh,light,blocked,done}=assemble();
  const g=mesh.geometry;
  expect(g.index!.count/3).toBeLessThan(4000);
  expect(light.value).toBe(0);
  g.computeBoundingBox();
  const bounds=g.boundingBox!;
  expect(bounds.min.x).toBeCloseTo(-9.6,1);
  expect(bounds.max.x).toBeCloseTo(9.6,1);
  expect(bounds.min.z).toBeCloseTo(841.8,1);
  expect(bounds.max.z).toBeCloseTo(858.2,1);
  expect(bounds.max.y).toBeCloseTo(92.39,1);
  for(const s of [-1,1]) {
    for(const u of [-.999,-.63,-.01,0,.6,.999]) {
      expect(blocked(new Vector3(11*s,89,850+8*u),new Vector3(9*s,89,850+8*u))).toBe(true);
      expect(blocked(new Vector3(9.4*u,91,850+9*s),new Vector3(9.4*u,91,850+7*s))).toBe(true);
    }
    for(const [x,z] of [[8.7*s,850],[0,850+7*s],[8.7*s,850+7*s]])
      expect(blocked(new Vector3(x,94,z),new Vector3(x,91,z))).toBe(true);
  }
  for(const z of [851.401,852.672,853.943]) expect(blocked(new Vector3(8,85,z),new Vector3(5,85,z))).toBe(true);
  for(const eye of [new Vector3(31,89,866),new Vector3(47,88,868),new Vector3(87,96,845)])
    for(const h of [.1,1,2,3,4]) expect(blocked(eye,new Vector3(8.7,87.765+h,857.3))).toBe(true);
  done();
});

it('reveals the corner first, stows everything in 1.2 s and reverses without flashing the lamps on reset',()=>{
  const {mesh,light,cues,blocked,done}=assemble();
  const screen=()=>blocked(new Vector3(31,89,866),new Vector3(8.7,89,857.3));
  const door=()=>blocked(new Vector3(8,85,852.67),new Vector3(5,85,852.67));
  const pose=()=>mesh.geometry.attributes.position.array.slice();
  const shut=pose();
  cues.setLit(true);
  cues.setPagodaOpen(true);
  cues.update(0);
  expect([light.value,screen(),door()]).toEqual([0,true,true]);
  cues.update(.4);
  expect(light.value).toBeGreaterThan(.5);
  expect([screen(),door()]).toEqual([false,false]);
  const opening=pose();
  cues.setPagodaOpen(true);
  cues.update(.8);
  expect([mesh.visible,light.value]).toEqual([false,1]);
  cues.setLit(false);
  cues.update(.5);
  expect(light.value).toBeCloseTo(.5);
  cues.update(.5);
  expect([mesh.visible,light.value]).toEqual([false,0]);
  cues.setPagodaOpen('closing');
  cues.update(.8);
  expect(mesh.visible).toBe(true);
  expect(pose()).toEqual(opening);
  cues.setPagodaOpen(true);
  cues.update(.2);
  cues.setPagodaOpen(false);
  cues.setLit(true);
  expect([light.value,screen(),door()]).toEqual([0,true,true]);
  expect(pose()).toEqual(shut);
  done();
});
