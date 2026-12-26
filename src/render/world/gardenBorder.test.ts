import { it, expect } from 'vitest';
import { Mesh, MeshBasicMaterial, Raycaster, Texture, Vector3 as V } from 'three';
import { GARDEN_PLAN as p } from '../../world/journey/palace/gardenPlan';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { borderFall, fallenBole, springRock } from './gardenBorder';
import { waterfall } from './falls';
import * as gardenArt from './gardenBundle';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { PalaceBuilder } from '../../world/journey/palace/kit';
import { gardenBorder } from '../../world/journey/palace/gardenBorder';
import { Waymarks } from './waymarks';

it('stays within 15 cm of the actual solids and leaves both ends of the bridge open',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-70,820,2,100,50,()=>p.floor);
  const b=new PalaceBuilder(level);
  gardenBorder({level,b,changed:[],removed:[],stairs:[],coped:new Set()});
  const gate:Solid={id:-1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
  const kit=new Waymarks(true);
  kit.dressTempleCourt([gate,...b.added],gardenArt);
  for(const s of b.added) kit.solid(s);
  const g=kit.geometry(),pos=g.attributes.position;
  let worst=0;
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    let distance=Infinity;
    for(const {box:{min,max}} of b.added) {
      const dx=Math.max(min.x-x,0,x-max.x),dy=Math.max(min.y-y,0,y-max.y),dz=Math.max(min.z-z,0,z-max.z);
      distance=Math.min(distance,dx*dx+dy*dy+dz*dz);
    }
    worst=Math.max(worst,distance);
  }
  console.log('border triangles',g.index!.count/3,'max distance (m)',Math.sqrt(worst));
  expect(Math.sqrt(worst)).toBeLessThan(.15);
  const m=new Mesh(g,new MeshBasicMaterial());
  const treads=b.added.filter(s=>s.tag==='border-bridge');
  expect(treads.length).toBeGreaterThan(2);
  for(const {box:{min,max}} of treads) {
    const z=(min.z+max.z)/2, down=(x:number)=>new Raycaster(new V(x,max.y+2,z),new V(0,-1,0)).intersectObject(m)[0];
    expect(down((min.x+max.x)/2).point.y).toBeCloseTo(max.y,2);
    for(const x of [min.x-.1,max.x+.1]) {
      const rail=b.added.find(s=>s.tag==='border-bridge-rail' && s.box.min.z<z && s.box.max.z>z);
      if(rail) expect(Math.abs(down(x).point.y-rail.box.max.y)).toBeLessThan(.11);
      else expect(down(x)).toBeUndefined();
    }
  }
  g.dispose();m.material.dispose();
});

it('keeps the footway on the mossy bole all the way to each bank',()=>{
  const {from:[x,z],to:[u,v],wide,up}=p.border.trunk;
  const y=p.floor+12+up, length=Math.hypot(u-x,v-z);
  const g=fallenBole(y).translate(-x,-y,-z).rotateY(-Math.atan2(u-x,v-z));
  const m=new Mesh(g,new MeshBasicMaterial());
  g.computeBoundingBox();
  const {min,max}=g.boundingBox!;
  expect(Math.max(-min.x,max.x)).toBeLessThan(wide*.5+.15);
  expect(Math.max(-min.z,max.z-length,max.y)).toBeLessThan(.15);
  for(let i=0;i<32;i++) {
    const hits=new Raycaster(new V(0,1,length*(i+.5)/32),new V(0,-1,0)).intersectObject(m);
    expect(hits.length).toBeGreaterThan(0);
    expect(Math.abs(hits[0].point.y)).toBeLessThan(.11);
  }
  g.dispose();m.material.dispose();
});

it('keeps the rock inside its solid and lands the fall at the water after a lift',()=>{
  const {x0,x1,z0,z1,high}=p.border.cascade;
  const y=p.floor+14;
  const s:Solid={id:32,tag:'border-cascade',material:'stone',box:box3(x0,y-1,z0,x1,y+high,z1)};
  const g=springRock(s);g.computeBoundingBox();
  const {min,max}=g.boundingBox!;
  expect(new V().copy(min).distanceTo(s.box.min)).toBeLessThan(.15);
  expect(new V().copy(max).distanceTo(s.box.max)).toBeLessThan(.15);
  const f=borderFall(s),field=new Texture(),sheets=waterfall(f,field);
  expect(f.foot.y).toBeCloseTo(p.border.surface+14,5);
  expect(sheets.length).toBeGreaterThan(1);
  for(const piece of sheets){piece.geometry.dispose();piece.material.dispose();}
  field.dispose();g.dispose();
});
