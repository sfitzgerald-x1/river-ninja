import * as T from 'three';
import { expect,it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { GardenCues } from './gardenCues';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { waterGuardian } from './waterGuardian';

it('leaves the lifted door to the gate, fits the stone, and closes the same waterfall after a wave',()=>{
  const walls:Solid[]=[],field=new T.Texture();
  const piece=(tag:string,box:Solid['box'])=>walls.push({id:walls.length,tag,box,material:'stone'});
  const {at:[,z],leaf,room}=GARDEN_PLAN.doors.places.find(p=>p.group===2)!;
  piece('garden-door-2',box3(51,79.4,z+leaf-.4,57,83.9,z+leaf));
  expect(waterGuardian(walls,field)).toBeUndefined();
  piece('court-wall',box3(51,83.9,z-2,57,92,z));
  for(const x of [41,57]) piece('court-wall',box3(x,79.4,z-2,x+10,92,z));
  const {body,veil,update}=waterGuardian(walls,field)!;
  expect(body.position.toArray()).toEqual([54,80,z]);
  const boxes=walls.slice(1).map(s=>new T.Box3(new T.Vector3().copy(s.box.min),new T.Vector3().copy(s.box.max)));
  const a=body.geometry.attributes.position,p=new T.Vector3();
  let furthest=0,inMouth=0,onRemovedLedges=0;
  for(let i=0;i<a.count;i++) {
    p.fromBufferAttribute(a,i);
    // Leave the wall bare beyond the cheeks at lintel height; the ferns grow below.
    if(Math.abs(p.x)>4.7 && p.y>=GARDEN_PLAN.doors.high && p.y<4.5) onRemovedLedges++;
    p.add(body.position);
    if(p.z<=z && p.z>=z-room && p.y>=80 && p.y<=80.015 && Math.abs(p.x-54)<=3) continue;
    if(Math.abs(p.x-54)<3 && p.y<83.9) inMouth++;
    furthest=Math.max(furthest,Math.min(...boxes.map(b=>b.distanceToPoint(p))));
  }
  expect(inMouth).toBe(0);
  expect(onRemovedLedges).toBe(0);
  expect(furthest).toBeLessThan(.15);
  const cues=new GardenCues({value:1});
  const {waiting,parted}=veil.material.uniforms;
  for(const [state,eyes,gap] of [[false,0,0],['waiting',1,0],[true,0,1],['closing',0,0]] as const) {
    cues.setGateOpen(state,2);cues.update(1.25);update(2,cues.doorProgress);
    expect([waiting.value,parted.value]).toEqual([eyes,gap]);
  }
  expect(veil.material.depthWrite).toBe(false);
  for(const mesh of [body,veil]) {mesh.material.dispose();mesh.geometry.dispose();}
  field.dispose();
});
