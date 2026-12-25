import { Box3, MeshBasicMaterial, PerspectiveCamera, Raycaster, ShaderMaterial, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { doorPlaces, doorTag, DOOR_PARTS, gardenDoors, stoneRolled } from '../../world/journey/palace/gardenDoors';
import { terrainFromFn } from '../../core/terrain';
import { PalaceBuilder } from '../../world/journey/palace/kit';
import { Sight } from '../ink/sight';
import { bindingSprays, cherryBinding, springCherry } from './cherryBinding';
import { GardenCues } from './gardenCues';
import { mapleLeaf, mapleTransom } from './maplePassage';
import { InkWorldRenderer } from './index';
import { dressGarden } from './keepersWash';
import { Waymarks } from './waymarks';
import * as gardenArt from './gardenBundle';

it('opens both leaves during the frozen-sim entrance, stops on pause and resets mid-swing',()=>{
  const {x,z,head,half}=plan.berserkerGate;
  const gate:Solid={id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
  const leaves:Solid[]=[z,z-half].map((v,i)=>({id:2+i,tag:'berserker-gate',material:'wood',box:box3(x,67.4,v,x+.3,head,v+half)}));
  const before=structuredClone(leaves);
  const forms=new Waymarks(true), sight=new Sight(), material=new MeshBasicMaterial();
  forms.dressTempleCourt([gate,...leaves],gardenArt);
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
  frame(.425);
  expect(blocked(0)).toBe(false);
  for(const panel of panels) {
    expect(Math.abs(panel.rotation.y)).toBeCloseTo(Math.PI/4);
    expect(new Box3().setFromObject(panel).max.x).toBeGreaterThan(x+2);
  }
  world.setBerserkerGateOpen(true);
  frame(0);
  expect(Math.abs(panels[0].rotation.y)).toBeCloseTo(Math.PI/4);
  frame(.425);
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

it('holds the niche for clearance, drops in half a second and resets independently of the doors',()=>{
  const {x,walk:{top,z0,z1,high}}=plan.berserkerGate,y=top+12;
  const shutter:Solid={id:1,tag:DOOR_PARTS.shutter,material:'wood',box:box3(x,y,z0,x+.3,y+high,z1)};
  const before=structuredClone(shutter),forms=new Waymarks(true),sight=new Sight(),material=new MeshBasicMaterial();
  forms.dressTempleCourt([{...shutter,tag:'temple-gatehouse',id:2},shutter],gardenArt,12);
  const cues=new GardenCues({value:1}),panels=cues.panels([shutter],forms,material,sight);
  expect(panels).toHaveLength(1);
  const [panel]=panels,world=new InkWorldRenderer(),camera=new PerspectiveCamera();
  Object.assign(world,{gardenCues:cues});
  const step=(dt:number)=>world.update(camera,34,dt);
  const bottom=()=>new Box3().setFromObject(panel).min.y;
  expect(bottom()).toBeCloseTo(y,4);
  world.setGardenShutterOpen(true);
  world.setGardenDoorOpen(1,'closing');step(8);
  expect(panel.visible).toBe(false);
  world.setGardenShutterOpen('closing');step(.25);
  expect(panel.visible).toBe(true);
  expect(bottom()).toBeCloseTo(y+high*.75,4);
  world.setGardenShutterOpen('closing');step(0);
  expect(bottom()).toBeCloseTo(y+high*.75,4);
  step(.25);expect(bottom()).toBeCloseTo(y,4);
  world.setGardenShutterOpen('closing');step(.1);expect(bottom()).toBeCloseTo(y,4);
  world.setGardenShutterOpen(true);world.setGardenShutterOpen('closing');step(.2);
  world.setGardenShutterOpen(true);step(2);expect(panel.visible).toBe(false);
  world.setGardenShutterOpen(false);expect(panel.visible).toBe(true);expect(bottom()).toBeCloseTo(y,4);
  expect(shutter).toEqual(before);
  panel.geometry.dispose();material.dispose();sight.dispose();
});

it('keeps both carved halves on the leaves and the crown off the leap ledge',()=>{
  for(const side of [-1,1]) {
    const carving=cherryBinding(side),tree=springCherry(side);
    const p=carving.attributes.position;
    let inward=3,outward=0,relief=0;
    for(let i=0;i<p.count;i++) {
      inward=Math.min(inward,side*p.getX(i));
      outward=Math.max(outward,side*p.getX(i));
      relief=Math.max(relief,p.getZ(i));
    }
    expect(inward).toBeGreaterThan(0);
    expect(outward).toBeLessThan(3.15);
    expect(relief).toBeLessThan(.15);
    const q=tree.attributes.position;
    for(let i=0;i<q.count;i++) {
      if(q.getY(i)<5.05) continue;
      if(q.getZ(i)<-.9&&5.7+side*q.getX(i)<4.5) throw new Error('blossoms cover the leap ledge');
    }
    const sprays=bindingSprays(side),leaf=sprays.attributes.position;
    expect(sprays.attributes.sprayLight.count).toBe(leaf.count);
    expect(sprays.attributes.uv.count).toBe(leaf.count);
    for(let i=0;i<leaf.count;i++) {
      if(leaf.getX(i)>.9&&5.7+side*leaf.getZ(i)<4.5) throw new Error('petals cover the leap ledge');
    }
    sprays.dispose();tree.dispose();carving.dispose();
  }
});

it('keeps the maple crest and moving latchwork within 15 cm of their own planes',()=>{
  for(const g of [mapleTransom(8),mapleLeaf(1),mapleLeaf(-1)]) {
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z).toBeLessThan(.15);
    expect(g.boundingBox!.min.z).toBeGreaterThan(-.15);
    g.dispose();
  }
});

it('opens each pair independently, with the south leaves sliding clear without reaching the rear wall',()=>{
  const forms=new Waymarks(true),sight=new Sight(),material=new MeshBasicMaterial();
  forms.dressTempleCourt([{id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)}],gardenArt);
  const cues=new GardenCues({value:1}),world=new InkWorldRenderer();
  Object.assign(world,{gardenCues:cues});
  const pairs=doorPlaces().filter(d=>d.group!==4).map(({mid,group,into,leaf:face})=>{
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
    return {panels,blocked,group,alongX,face,sign,mid};
  });
  for(const pair of pairs) {
    world.setGardenDoorOpen(pair.group,true);
    cues.update([.85,1.25,1,2.4][pair.group-1]);
    for(const other of pairs) for(const u of [-2.75,-.01,.01,2.75]) expect(other.blocked(u)).toBe(other!==pair);
    for(const panel of pair.panels) {
      const bounds=new Box3().setFromObject(panel);
      const back=pair.alongX?bounds.min.z:pair.sign===1?bounds.min.x:bounds.max.x;
      if(pair.alongX) {
        expect(back).toBeGreaterThan(pair.face-.5);
        expect(bounds.max.z).toBeLessThan(pair.face+.15);
        expect(bounds.min.x>=pair.mid+3||bounds.max.x<=pair.mid-3).toBe(true);
      } else {
        expect(back).toBeCloseTo(pair.face-pair.sign*(.005+plan.doors.half),3);
        // Even the tips of the cherry roots must stay within 5 cm of the jamb.
        const half=plan.doors.half;
        expect(bounds.min.z>=pair.mid+half-.05||bounds.max.z<=pair.mid-half+.05).toBe(true);
      }
    }
    world.setGardenDoorOpen(pair.group,false);
    expect(pair.blocked(.1)).toBe(true);
  }
  for(const {panels} of pairs) for(const panel of panels) panel.geometry.dispose();
  sight.dispose();material.dispose();
});

it('rolls the entire winter profile as one disc in sync with the solid, reversing and resetting on its track',()=>{
  const level=makeTestLevel(),lift=12;
  level.terrain=terrainFromFn(-70,820,2,100,50,()=>plan.floor);
  const b=new PalaceBuilder(level),forms=new Waymarks(true),sight=new Sight(),material=new MeshBasicMaterial();
  gardenDoors({level,b,changed:[],removed:[],stairs:[],coped:new Set()});
  const slabs=b.added.filter(s=>s.tag===doorTag(4));
  expect(slabs.length).toBeGreaterThan(4);
  for(const {box} of slabs) { box.min.y+=lift;box.max.y+=lift; }
  const before=structuredClone(slabs),cues=new GardenCues({value:1});
  const panels=cues.panels(slabs.reverse(),forms,material,sight);
  expect(panels.filter(m=>m.name==='Rolling Seal')).toHaveLength(1);
  const [seal,ice]=panels,{mid,face}=doorPlaces().find(d=>d.group===4)!;
  const {stone,opens}=plan.doors,axis=plan.floor+lift+stone.axle;
  const check=(s:number)=>{
    const slide=stoneRolled(s);
    expect(seal.position.y).toBeCloseTo(axis,4);
    expect(seal.position.z).toBeCloseTo(mid+slide,4);
    expect(seal.rotation.z*stone.r).toBeCloseTo(slide,4);
    seal.updateMatrixWorld();
    const blocked=(z:number)=>new Raycaster(new Vector3(face+2,axis,z),new Vector3(-1,0,0)).intersectObject(seal).length>0;
    expect(blocked(mid+slide)).toBe(true);
    if(s===opens[4]) for(const u of [-3,0,3]) expect(blocked(mid+u)).toBe(false);
  };
  check(0);
  cues.setGateOpen(true,4);
  for(let i=1;i<=8;i++) { cues.update(opens[4]/8);check(i*opens[4]/8); }
  const travel=(ice.material as ShaderMaterial).uniforms.travel;
  expect(travel.value).toBeCloseTo(mid-stone.to);
  cues.setGateOpen('closing',4);cues.update(.37);check(opens[4]-.37);
  cues.update(0);check(opens[4]-.37);
  expect(travel.value).toBeCloseTo(mid-stone.to);
  cues.setGateOpen(false,4);check(0);
  expect(travel.value).toBe(0);
  ice.geometry.dispose();(ice.material as ShaderMaterial).dispose();
  expect(slabs.reverse()).toEqual(before);
  seal.geometry.dispose();sight.dispose();material.dispose();
});

it('batches only three carpets, and lifts a few stamps for their own opening only',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-70,820,2,100,50,()=>plan.floor);
  const b=new PalaceBuilder(level),forms=new Waymarks(true),sight=new Sight(),material=new MeshBasicMaterial();
  gardenDoors({level,b,changed:[],removed:[],stairs:[],coped:new Set()});
  const leaves=b.added.filter(s=>doorPlaces().some(d=>s.tag===doorTag(d.group)));
  forms.dressTempleCourt([{id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)},...leaves],gardenArt);
  const cues=new GardenCues({value:1}),all=cues.panels(leaves,forms,material,sight);
  const stamps=all.filter(p=>p.geometry.getAttribute('centre'));
  expect(stamps.map(p=>p.name)).toEqual(['Cherry petals','Wet bamboo leaves','Maple drift']);
  const gusts=()=>stamps.map(p=>(p.material as ShaderMaterial).uniforms.gust.value);
  for(const [i,p] of stamps.entries()) {
    expect(p.position.y).toBeCloseTo(plan.floor,4);
    const centre=p.geometry.getAttribute('centre');
    let lifted=0,max=0;
    for(let j=0;j<centre.count;j++) {
      if(centre.getW(j)>0) lifted++;
      max=Math.max(max,centre.getY(j));
    }
    expect(lifted).toBeGreaterThan(0);
    expect(lifted).toBeLessThan(centre.count*.04);
    expect(max).toBeLessThan([.014,.039,.048][i]);
    if(i===2) expect(max).toBeGreaterThan(.038);
    const group=([1,2,3] as const)[i];
    cues.setGateOpen('waiting',group);cues.update(1);
    expect(gusts()).toEqual([0,0,0]);
    cues.setGateOpen(true,group);cues.update(plan.doors.opens[group]/2);cues.update(0);
    expect(gusts()).toEqual(stamps.map((_,j)=>Number(i===j)));
    cues.update(2);expect(gusts()).toEqual([0,0,0]);
    cues.setGateOpen('closing',group);cues.update(.4);expect(gusts()).toEqual([0,0,0]);
    (p.material as ShaderMaterial).dispose();
  }
  for(const p of all) p.geometry.dispose();
  sight.dispose();material.dispose();
});

it('keeps the waiting squad behind closed leaves and stops its clock on pause',()=>{
  const cues=new GardenCues({value:1});
  cues.setGateOpen('waiting',2);
  cues.update(4);
  expect(cues.doorProgress).toBe(-1);
  cues.setGateOpen(true,2);
  cues.update(.625);
  cues.update(0);
  expect(cues.doorProgress).toBe(.5);
  cues.update(.625);
  expect(cues.doorProgress).toBe(1);
  cues.setGateOpen('closing',2);
  cues.update(.625);
  expect(cues.doorProgress).toBe(.5);
  cues.setGateOpen('closing',2);
  cues.update(.625);
  expect(cues.doorProgress).toBe(0);
  cues.setGateOpen(true,2);
  cues.update(.625);
  cues.setGateOpen(false,2);
  expect(cues.doorProgress).toBe(0);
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
