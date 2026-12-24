import { Box3, MeshBasicMaterial, PerspectiveCamera, Raycaster, ShaderMaterial, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { doorPlaces, doorTag, DOOR_PARTS } from '../../world/journey/palace/gardenDoors';
import { Sight } from '../ink/sight';
import { GardenCues } from './gardenCues';
import { InkWorldRenderer } from './index';
import { dressGarden } from './keepersWash';
import { Waymarks } from './waymarks';

it('opens both leaves during the frozen-sim entrance, stops on pause and resets mid-swing',()=>{
  const {x,z,head,half}=plan.berserkerGate;
  const gate:Solid={id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
  const leaves:Solid[]=[z,z-half].map((v,i)=>({id:2+i,tag:'berserker-gate',material:'wood',box:box3(x,67.4,v,x+.3,head,v+half)}));
  const before=structuredClone(leaves);
  const forms=new Waymarks(true), sight=new Sight(), material=new MeshBasicMaterial();
  forms.dressTempleCourt([gate,...leaves]);
  const cues=new GardenCues({value:1});
  const panels=leaves.map(s=>cues.addLeaf(s,forms,material,sight));
  const blocked=(dz:number)=>{
    for(const panel of panels) panel.updateMatrixWorld();
    const ray=new Raycaster(new Vector3(x-2,head-2,z+dz),new Vector3(1,0,0));
    return ray.intersectObjects(panels).length>0;
  };
  const world=new InkWorldRenderer(), camera=new PerspectiveCamera();
  Object.assign(world,{gardenCues:cues});
  const frame=(dt:number)=>world.update(camera,34,dt);
  frame(0);
  for(const dz of [-2.98,-.01,.01,2.98]) expect(blocked(dz)).toBe(true);
  world.setBerserkerGateOpen(true);
  for(let i=0;i<30;i++) frame(1/60);
  expect(blocked(0)).toBe(false);
  for(const panel of panels) {
    expect(Math.abs(panel.rotation.y)).toBeCloseTo(Math.PI/4);
    expect(new Box3().setFromObject(panel).max.x).toBeGreaterThan(x+2);
  }
  world.setBerserkerGateOpen(true);
  frame(0);
  expect(Math.abs(panels[0].rotation.y)).toBeCloseTo(Math.PI/4);
  for(let i=0;i<30;i++) frame(1/60);
  for(const dz of [-2.75,-.01,.01,2.75]) expect(blocked(dz)).toBe(false);
  for(const panel of panels) expect(new Box3().setFromObject(panel).max.x).toBeCloseTo(panel.position.x+half,3);
  cues.setGateOpen(false);
  expect(blocked(.1)).toBe(true);
  cues.setGateOpen(true);
  frame(.6);
  cues.setGateOpen(false);
  expect(blocked(-.1)).toBe(true);
  expect(leaves).toEqual(before);
  for(const panel of panels) panel.geometry.dispose();
  sight.dispose();material.dispose();
});

it('opens each seasonal pair independently, parking both leaves inside the house',()=>{
  const forms=new Waymarks(true),sight=new Sight(),material=new MeshBasicMaterial();
  forms.dressTempleCourt([{id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)}]);
  const cues=new GardenCues({value:1}),world=new InkWorldRenderer();
  Object.assign(world,{gardenCues:cues});
  const pairs=doorPlaces().map(({mid,group,into,face})=>{
    const alongX=into==='+z',base=plan.floor+12,head=base+plan.doors.high;
    const sign=into==='-x'?-1:1,inner=face-sign*DOOR_PARTS.leaf,half=plan.doors.half;
    const panels=[mid-half,mid].map((u,i)=>{
      const box=alongX?box3(u,base,inner,u+half,head,face):box3(Math.min(inner,face),base,u,Math.max(inner,face),head,u+half);
      return cues.addLeaf({id:2*group+i,box,tag:doorTag(group),material:'wood'},forms,material,sight);
    });
    const blocked=(offset:number)=>{
      const ray=new Raycaster();
      if(alongX) ray.set(new Vector3(mid+offset,head-2,face+2),new Vector3(0,0,-1));
      else ray.set(new Vector3(face+2*sign,head-2,mid+offset),new Vector3(-sign,0,0));
      for(const panel of panels) panel.updateMatrixWorld();
      return ray.intersectObjects(panels).length>0;
    };
    return {panels,blocked,group,alongX,face,sign};
  });
  for(const pair of pairs) {
    world.setGardenDoorOpen(pair.group,true);
    cues.update(1);
    for(const other of pairs) for(const u of [-2.75,-.01,.01,2.75]) expect(other.blocked(u)).toBe(other!==pair);
    for(const panel of pair.panels) {
      const bounds=new Box3().setFromObject(panel);
      const back=pair.alongX?bounds.min.z:pair.sign===1?bounds.min.x:bounds.max.x;
      expect(back).toBeCloseTo(pair.face-pair.sign*(.06+plan.doors.half),3);
    }
    world.setGardenDoorOpen(pair.group,false);
    expect(pair.blocked(.1)).toBe(true);
  }
  for(const {panels} of pairs) for(const panel of panels) panel.geometry.dispose();
  sight.dispose();material.dispose();
});

it('fades the door spill and pagoda together independently of the gate, restoring both lights on reset',()=>{
  const ground=new ShaderMaterial(),forms=new ShaderMaterial();
  dressGarden(makeTestLevel(),ground,forms);
  const light=forms.uniforms.pagodaLight;
  expect(ground.uniforms.pagodaLight).toBe(light);
  const cues=new GardenCues(light);
  cues.setGateOpen(true);
  cues.update(1);
  expect(light.value).toBe(1);
  cues.setLit(false);
  cues.update(.5);
  expect(light.value).toBeCloseTo(.5);
  cues.setLit(false);
  cues.setGateOpen(false);
  cues.update(0);
  expect(light.value).toBeCloseTo(.5);
  cues.update(.5);
  expect(light.value).toBe(0);
  cues.setLit(true);
  expect(light.value).toBe(1);
  cues.setLit(false);
  cues.update(.8);
  cues.setLit(true);
  cues.update(2);
  expect(light.value).toBe(1);
  ground.uniforms.gardenPaving.value.dispose();
  ground.dispose();forms.dispose();
});
