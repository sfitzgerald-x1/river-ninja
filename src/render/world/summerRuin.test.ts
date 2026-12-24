import { MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenDoors } from '../../world/journey/palace/gardenDoors';
import { gardenEdge } from '../../world/journey/palace/gardenEdge';
import { gardenScenes } from '../../world/journey/palace/gardenScenes';
import { PalaceBuilder } from '../../world/journey/palace/kit';
import { Waymarks } from './waymarks';

function scene() {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-70,830,1,175,75,()=>plan.floor);
  const b=new PalaceBuilder(level);
  const site={level,b,stairs:[],changed:[],removed:[],coped:new Set<number>()};
  gardenScenes(site);
  gardenEdge(site);
  gardenDoors(site);
  const lift=12,forms=new Waymarks(true);
  const gate={...b.added[0],tag:'temple-gatehouse',box:box3(-9,67,895,-5,79,900)};
  for(const {box} of b.added) { box.min.y+=lift;box.max.y+=lift; }
  forms.dressTempleCourt([gate,...b.added],lift);
  return {forms,parts:b.added,lift};
}

it('fits the stone flags to the lifted floor and rear stair with the headroom and breach left open',()=>{
  const {forms,parts,lift}=scene(),{stair,floor,at}=plan.ruin;
  const pieces=parts.filter(s=>s.tag==='summer-ruin-floor' || (s.tag==='court-stair' && s.box.min.z===stair.z0));
  const original=structuredClone(pieces);
  for(const s of pieces) forms.solid(s);
  expect(pieces).toEqual(original);
  const mesh=forms.mesh(new MeshBasicMaterial()),g=mesh.geometry;
  expect(g.groups).toHaveLength(0);
  expect(g.index!.count/3).toBeLessThan(10000);
  const color=g.attributes.color;
  expect(color.count).toBeGreaterThan(0);
  for(let i=0;i<color.count;i++) if(Math.round(color.getW(i)*255)!==5) throw Error('non-stone finish');
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,.34);
  for(const {tag,box:{min,max}} of pieces) {
    const x=tag==='court-stair'?min.x+.19:(min.x+max.x)/2;
    ray.ray.origin.set(x,max.y+.25,(min.z+max.z)/2);
    expect(ray.intersectObject(mesh).some(h=>Math.abs(h.point.y-max.y)<.04)).toBe(true);
  }
  ray.ray.direction.set(1,0,0);
  ray.far=10;
  for(const y of [1.55,floor.top-plan.floor-floor.thick-.05]) {
    ray.ray.origin.set(at[0]-4,plan.floor+lift+y,at[1]);
    expect(ray.intersectObject(mesh)).toHaveLength(0);
  }
  ray.ray.direction.set(0,-1,0);
  ray.ray.origin.set(floor.x0-.4,floor.top+lift+2,at[1]);
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  g.dispose();mesh.material.dispose();
});

it('renders each ring fragment, catchable stone and door beam at the authored height, including after retuning',()=>{
  const {parts,forms}=scene();
  const selected=parts.filter(s=>s.tag==='summer-ruin'||s.tag==='summer-ruin-rubble'||
    (s.tag==='garden-ledge' && (s.material==='stone'||s.box.min.z<840||s.box.min.x<0)));
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,.38);
  let count=0;
  for(const s of selected) {
    const {min,max}=s.box;
    const dy=s.tag==='garden-ledge'?.27:0;
    forms.solid({...s,box:box3(min.x,min.y+dy,min.z,max.x,max.y+dy,max.z)});
    const mesh=forms.mesh(new MeshBasicMaterial());
    ray.ray.origin.set((min.x+max.x)/2,max.y+dy+.25,s.tag==='summer-ruin-rubble'?max.z-.1:(min.z+max.z)/2);
    expect(ray.intersectObject(mesh).some(hit=>Math.abs(hit.point.y-max.y-dy)<.04),`${s.tag} ${s.id}`).toBe(true);
    count+=mesh.geometry.index!.count/3;
    mesh.geometry.dispose();mesh.material.dispose();
  }
  expect(count).toBeLessThan(32000);
});

it('packs the dry finish only on the three mild roofs and keeps each doorway open underneath',()=>{
  const {parts,forms,lift}=scene();
  for(const s of parts.filter(s=>s.material==='roof' && (s.tag==='court-roof'||s.tag==='garden-door-house'))) {
    forms.solid(s);
    const g=forms.geometry(),c=g.attributes.color;
    const winter=plan.doors.places.find(p=>p.group===4)!;
    const dry=Math.abs(s.box.min.z-winter.at[1])>plan.doors.wide;
    for(let i=0;i<c.count;i++) if((Math.round(c.getW(i)*255)===21)!==dry) throw Error(`roof ${s.id} season`);
    g.dispose();
  }
  for(const s of parts.filter(s=>s.tag==='garden-door-house')) forms.solid(s);
  const mesh=forms.mesh(new MeshBasicMaterial());
  expect(mesh.geometry.index!.count/3).toBeLessThan(9000);
  for(const {at:[x,z],into} of plan.doors.places) for(const u of [-2.73,0,2.73]) {
    const p=new Vector3(x,plan.floor+lift+1.6,z);
    if(into==='+x') p.z+=u; else p.x+=u;
    const ray=new Raycaster(p,into==='+x'?new Vector3(-1,0,0):new Vector3(0,0,-1),0,3.4);
    expect(ray.intersectObject(mesh)).toHaveLength(0);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});
