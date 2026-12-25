import { expect, it } from 'vitest';
import { Mesh, MeshBasicMaterial, Raycaster, ShaderMaterial, Vector3 } from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { Waymarks } from './waymarks';
import * as gardenArt from './gardenBundle';
import { gardenPath } from './gardenPath';
import { dressGarden } from './keepersWash';
import { makeTestLevel } from '../../core/testLevel';
import { LADDER, PalaceBuilder } from '../../world/journey/palace/kit';
import { terrainFromFn } from '../../core/terrain';
import { gardenEdge, edgeGates } from '../../world/journey/palace/gardenEdge';
import { gardenLayouts } from '../../world/journey/palace/gardenLayouts';
import { DOOR_PARTS, doorPlaces, gardenDoors, gateOpenings } from '../../world/journey/palace/gardenDoors';
import { COURT } from '../../world/journey/palace/templeCourt';
import { gardenParts } from '../../world/journey/palace/gardenParts';

const gate:Solid={id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
function draw(walls:Solid[],lift=0) {
  const before=structuredClone(walls),kit=new Waymarks(true);
  kit.dressTempleCourt([gate,...walls],gardenArt,lift);
  for(const wall of walls) kit.solid(wall);
  expect(walls).toEqual(before);
  const g=kit.geometry();g.computeBoundingBox();
  return new Mesh(g,new MeshBasicMaterial());
}

it('keeps the arch on its lifted tread centres, with no solid render proxies in the water',()=>{
  const {x0,x1,z0,z1,crown}=plan.bridge, n=31,step=(z1-z0)/n, lift=23, y=plan.floor+lift;
  const pieces:Solid[]=[],x=(x0+x1)/2;
  for(let i=0;i<n;i++) {
    const top=y+crown-(crown-.02)*(2*i/(n-1)-1)**2, z=z0+i*step;
    pieces.push({...gate,id:i+2,tag:'garden-bridge',box:box3(x0,top-.3,z,x1,top,z+step)});
    for(const edge of [x0,x1-.2]) pieces.push({...gate,id:pieces.length+100,tag:'garden-bridge-rail',box:box3(edge,top,z,edge+.2,top+.7,z+step)});
  }
  const mesh=draw(pieces,lift),down=new Vector3(0,-1,0);
  for(const {box,tag} of pieces) if(tag==='garden-bridge') {
    const z=(box.min.z+box.max.z)/2;
    const p=new Raycaster(new Vector3(x+.1,y+4,z),down).intersectObject(mesh)[0];
    expect(p.point.y).toBeCloseTo(box.max.y,3);
    for(const edge of [x0+.1,x1-.1]) {
      const rail=new Raycaster(new Vector3(edge,y+4,z),down).intersectObject(mesh)[0];
      expect(rail.point.y-box.max.y).toBeGreaterThan(.69);
    }
  }
  expect(new Raycaster(new Vector3(x0-1,y+.5,(z0+z1)/2),new Vector3(1,0,0)).intersectObject(mesh)).toHaveLength(0);
  mesh.geometry.dispose();mesh.material.dispose();
});

it('gives each pair of cover boxes just one crown and keeps the smaller bank stone low',()=>{
  const a={...gate,tag:'garden-rock',box:box3(-1.5,-.6,-.57,1.5,2.3,.73)};
  const b={...a,id:2,box:box3(-1.2,-.6,-1,.2,2.3,1)};
  const stone={...a,id:3,tag:'garden-stone',box:box3(3,-.6,-.4,4.1,.35,.4)};
  const mesh=draw([b,stone,a]);
  const p=mesh.geometry.attributes.position;
  let skirt=0,crown=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    if(x>2) continue;
    const extension=Math.max(Math.abs(x)-1.5,Math.abs(z)-1);
    expect(extension).toBeLessThanOrEqual(.4);
    if(y<.4) skirt=Math.max(skirt,extension);
    if(y>2) crown=Math.max(crown,extension);
  }
  expect(skirt).toBeGreaterThan(.15);
  expect(crown).toBe(0);
  for(const [x,h] of [[.02,2.3],[3.54,.35]]) {
    const hits=new Raycaster(new Vector3(x,3,.03),new Vector3(0,-1,0)).intersectObject(mesh);
    expect(hits).toHaveLength(1);expect(hits[0].point.y).toBeCloseTo(h,1);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('keeps the snowy coping at wall height and makes the shedding west wall ordinary masonry',()=>{
  const {x0,z1}=plan.bounds;
  const west={...gate,tag:'court-ice',box:box3(x0-.5,67,z1-21,x0,85,z1)};
  const plain=draw([{...west,tag:'court-wall'}]),shed=draw([west]);
  for(const attr of ['position','color']) expect(plain.geometry.attributes[attr].array).toEqual(shed.geometry.attributes[attr].array);
  expect(shed.geometry.boundingBox!.max.y).toBe(85);
  expect(shed.geometry.boundingBox!.max.x).toBeLessThan(x0+.03);
  for(const mesh of [plain,shed]) {mesh.material.dispose();mesh.geometry.dispose();}
});

it('caps both rows of piers and recesses the shut water grille behind the garden face',()=>{
  const {bounds:{x0,x1,z0},buttresses:{deep,wide,east,west},stream}=plan;
  for(const [x,z] of [...east.map(z=>[x1-deep,z]),...west.map(z=>[x0,z])]) {
    const mesh=draw([{...gate,tag:'court-wall',box:box3(x,67,z,x+deep,85,z+wide)}]);
    const {min,max}=mesh.geometry.boundingBox!;
    expect(min.x).toBeGreaterThan(x-.03);expect(max.x).toBeLessThan(x+deep+.03);
    expect(max.y).toBe(85);
    mesh.geometry.dispose();mesh.material.dispose();
  }
  const x=stream.line[0][0],r=stream.wide/2;
  const grille=draw([{...gate,tag:'garden-water-gate',material:'wood',box:box3(x-r,67,z0-1,x+r,69.4,z0)}]);
  const hits=Array.from({length:32},(_,i)=>new Raycaster(new Vector3(x-r*.8+i*r/20,68.32,z0+1),new Vector3(0,0,-1)).intersectObject(grille)[0].point.z);
  expect(Math.min(...hits)).toBeCloseTo(z0-.1,3);expect(Math.max(...hits)).toBeCloseTo(z0-.034,3);
  grille.geometry.dispose();grille.material.dispose();
});

it('keeps a pale terrace between open red rails and clips both opposed stair runs to the risers',()=>{
  const {top,floor:f,up,down,steps}=plan.terrace;
  const slab={...gate,tag:'garden-terrace',box:box3(f.x0,67.4,f.z0,f.x1,top,f.z1)};
  const side={...gate,tag:'garden-balustrade',box:box3(f.x0,top,f.z0+.25,f.x0+.25,top+.7,f.z1-.25)};
  const flight=[up,down].flatMap((r,index)=>Array.from({length:steps},(_,i)=>{
    const run=(r.z1-r.z0)/steps, y=plan.floor+(top-plan.floor)*(i+1)/steps;
    return {...gate,id:10+index*steps+i,tag:'court-stair',box:box3(r.x0,67.4,r.z0+(index?0:i*run),r.x1,y,r.z1-(index?i*run:0))};
  }));
  const mesh=draw([slab,side,...flight]);
  for(const {box:{min:a,max:b}} of [slab,...flight]) {
    const z=a.z>=down.z0 ? b.z-.17 : a.z+.17;
    const hits=new Raycaster(new Vector3(31.21,top+2,z),new Vector3(0,-1,0)).intersectObject(mesh);
    // Facing tops of the cap and its stone bed, never any other step.
    expect(hits).toHaveLength(2);
    expect(hits[0].point.y).toBeCloseTo(b.y,4);
    expect(hits[1].point.y).toBeCloseTo(b.y-.13,4);
  }
  const across=(h:number)=>new Raycaster(new Vector3(f.x0-1,top+h,f.z0+.91),new Vector3(1,0,0)).intersectObject(mesh);
  expect(across(.36)).toHaveLength(0);
  const rail=across(.52)[0], color=mesh.geometry.attributes.color;
  expect(color.getX(rail.face!.a)).toBeGreaterThan(3*color.getY(rail.face!.a));
  expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(top+.7,4);
  mesh.geometry.dispose();mesh.material.dispose();
});

function build(assemble:typeof gardenEdge) {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-70,820,2,100,50,()=>plan.floor);
  const b=new PalaceBuilder(level);
  assemble({level,b,changed:[],removed:[],stairs:[],coped:new Set()});
  return b.added;
}

it('keeps each distinct outcrop at arrow height and its loose stones below the knee',()=>{
  const cover=build(gardenParts).filter(s=>s.tag==='garden-rock');
  const profiles=new Set<string>();
  for(const [x,z] of plan.rocks) {
    const pair=cover.filter(({box:{min,max}})=>min.x<=x&&max.x>=x&&min.z<=z&&max.z>=z);
    expect(pair).toHaveLength(2);
    const mesh=draw(pair),p=mesh.geometry.attributes.position;
    const rx=Math.max(...pair.map(s=>s.box.max.x))-x,rz=Math.max(...pair.map(s=>s.box.max.z))-z;
    const floor=plan.floor, crown=mesh.geometry.boundingBox!.max.y-floor;
    expect(crown).toBeCloseTo(2.3,1);
    let skirts=0;
    for(let i=0;i<p.count;i++) {
      const extra=Math.max(Math.abs(p.getX(i)-x)-rx,Math.abs(p.getZ(i)-z)-rz);
      if(extra>.4) {skirts++;expect(p.getY(i)-floor).toBeLessThanOrEqual(.35);}
    }
    expect(skirts).toBeGreaterThan(0);
    // The low stone is not just in the vertex buffer: a player looking
    // down beside the cover must actually see its front-facing cap.
    let visible=false;
    for(let i=0;i<60&&!visible;i++) {
      const angle=i*Math.PI/30;
      const down=new Raycaster(new Vector3(x+(rx+.52)*Math.cos(angle),floor+1,z+(rz+.52)*Math.sin(angle)),new Vector3(0,-1,0));
      const hit=down.intersectObject(mesh)[0];
      visible=!!hit && hit.point.y>floor+.18 && hit.point.y<=floor+.35;
    }
    expect(visible).toBe(true);
    const outline=[];
    for(const [u,v] of [[1,0],[0,1],[-1,0],[0,-1]]) {
      const ray=new Raycaster(new Vector3(x+u*4,floor+1.65,z+v*4),new Vector3(-u,0,-v));
      const distance=ray.intersectObject(mesh)[0].distance;
      expect(Math.abs(4-distance-(u?rx:rz))).toBeLessThan(.23);
      const above=new Raycaster(new Vector3(x+u*rx*.6,floor+4,z+v*rz*.6),new Vector3(0,-1,0));
      outline.push(above.intersectObject(mesh)[0].distance.toFixed(1));
    }
    profiles.add(outline.join('/'));
    mesh.geometry.dispose();mesh.material.dispose();
  }
  expect(profiles.size).toBe(plan.rocks.length);
});

it('lands on every stepping stone',()=>{
  const parts=build(gardenLayouts).filter(s=>s.tag==='garden-step-stone');
  expect(parts.filter(s=>s.tag==='garden-step-stone')).toHaveLength(plan.stream.crossing.stones);
  const mesh=draw(parts);
  for(const {box:{min:a,max:b}} of parts) {
    const ray=new Raycaster(new Vector3((a.x+b.x)/2,b.y+1,(a.z+b.z)/2),new Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(b.y,4);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('draws winter’s open round gate from both sides without the old freestanding yard',()=>{
  const parts=build(gardenEdge),mesh=draw(parts);
  expect(edgeGates()).toHaveLength(1);
  expect(parts.some(s=>s.tag==='berserker-yard'||s.tag==='court-stair')).toBe(false);
  for(const {at:[x,z],wide,high} of edgeGates()) for(const side of [-1,1]) {
    const across=(height:number,offset:number)=>new Raycaster(new Vector3(x-side*2,plan.floor+height,z+offset),new Vector3(side,0,0),0,4).intersectObject(mesh);
    for(const h of [.03,1.18,1.92,high-.04]) expect(across(h,0)).toHaveLength(0);
    for(const s of [-1,1]) {
      expect(across(1.05,s*(wide/2-.08))).toHaveLength(0);
      expect(across(high-.13,s*(wide/2-.08)).length).toBeGreaterThan(0);
      expect(across(1.05,s*(wide/2+.24)).length).toBeGreaterThan(0);
    }
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('finishes the west-facing spring lintel inside the wall, with no beam-end holds',()=>{
  const {x,head,z,half}=plan.berserkerGate;
  const parts=build(gardenDoors).filter(s=>s.box.max.x>=x);
  parts.push({...gate,id:9001,tag:'court-wall',box:box3(x,head,z-half,x+1.5,plan.berserkerGate.walk.top,z+half)});
  const shut=draw(parts),open=draw(parts.filter(s=>s.tag!=='berserker-gate'));
  const holds=parts.filter(s=>s.tag==='garden-ledge'||s.material==='roof');
  expect(holds).toHaveLength(0);
  for(const dz of [-half+.1,-.1,0,.1,half-.1]) {
    const frame=new Raycaster(new Vector3(x-2,head+.55,z+dz),new Vector3(1,0,0));
    const hit=frame.intersectObject(open)[0].point;
    expect(hit.x).toBeGreaterThanOrEqual(x);
    expect(hit.x).toBeLessThan(x+.046);
  }
  const p=open.geometry.attributes.position;
  for(let i=0;i<p.count;i++) if(p.getY(i)>head+.001 && p.getY(i)<plan.berserkerGate.walk.top)
    expect(p.getX(i)).toBeGreaterThanOrEqual(x);
  for(const q of [-half+.01,-.04,.04,half-.01]) {
    const ray=new Raycaster(new Vector3(x-2,head-.1,z+q),new Vector3(1,0,0),0,4);
    expect(ray.intersectObject(shut).length).toBeGreaterThan(0);
    expect(ray.intersectObject(open)).toHaveLength(0);
  }
  for(const mesh of [open,shut]) {mesh.material.dispose();mesh.geometry.dispose();}
});

it('keeps the four room linings within 5 cm of the sides and back at player height',()=>{
  const {floor,doors:{half}}=plan;
  const walls=build(site=>{
    // Include the older lane and storehouse stretches of the perimeter.
    const south={...COURT.south,x0:plan.bounds.x0},west={...COURT.west,z1:plan.bounds.z1};
    for(const {x0,x1,z0,z1,top} of [COURT.east,south,west])
      site.b.solid(box3(x0,floor-.6,z0,x1,top,z1),'stone','court-wall');
    gateOpenings(site);
    gardenDoors(site);
  });
  const mesh=draw(walls.filter(s=>s.tag===DOOR_PARTS.tag||s.tag==='court-wall'));
  for(const {group,mid,face,into,room} of doorPlaces()) {
    const south=into==='+z',dir=into==='-x'?1:-1;
    const back=south?room.z0:dir>0?room.x1:room.x0;
    const width=group===4?plan.doors.stone.mouth:half;
    const inward=south?new Vector3(0,0,-1):new Vector3(dir,0,0);
    const along=south?new Vector3(1,0,0):new Vector3(0,0,1);
    const check=(p:Vector3,axis:Vector3,distance:number)=>{
      const hit=new Raycaster(p,axis).intersectObject(mesh)[0];
      expect(Math.abs(hit.distance-distance),`room ${group} at ${p.toArray()}`).toBeLessThan(.05);
    };
    for(const h of [.105,.295,1.25,1.31,2]) {
      const start=new Vector3(south?mid:face,floor+h,south?face:mid);
      check(start,inward,Math.abs(face-back));
      // Autumn's first post, then the cedar panel between posts. The other
      // three houses have bare stone sides beyond the outer masonry.
      for(const depth of group===3?[.15,.6]:[3.6]) for(const side of [-1,1])
        check(start.clone().addScaledVector(inward,depth),along.clone().multiplyScalar(side),width);
    }
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('fills the spring niche with one opaque shutter, with every vertex behind the wall face',()=>{
  const shutters=build(gardenDoors).filter(s=>s.tag===DOOR_PARTS.shutter);
  expect(shutters).toHaveLength(1);
  const mesh=draw(shutters),{min,max}=shutters[0].box,bounds=mesh.geometry.boundingBox!;
  for(const axis of ['x','y','z'] as const) {
    expect(bounds.min[axis]).toBeGreaterThanOrEqual(min[axis]);
    expect(bounds.max[axis]).toBeLessThanOrEqual(max[axis]+.00001);
  }
  expect(bounds.min.x).toBeLessThan(plan.berserkerGate.x+.01);
  // A mirrored feather with reversed winding disappears in the front pass.
  for(const side of [-1,1]) {
    const ray=new Raycaster(new Vector3(min.x-1,min.y+1.5,(min.z+max.z)/2+side*.74),new Vector3(1,0,0));
    const hit=ray.intersectObject(mesh)[0];
    expect(mesh.geometry.attributes.color.getY(hit.face!.a)).toBeGreaterThan(.45);
  }
  for(const y of [min.y+.01,min.y+1.5,max.y-.01]) for(let i=0;i<=24;i++) {
    const z=min.z+.01+(max.z-min.z-.02)*i/24;
    const ray=new Raycaster(new Vector3(min.x-1,y,z),new Vector3(1,0,0));
    expect(ray.intersectObject(mesh)[0].point.x).toBeLessThan(min.x+.12);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('follows the palace lift and lights the actual lantern positions on the terrain only',()=>{
  const level=makeTestLevel(),ground=new ShaderMaterial(),forms=new ShaderMaterial();
  level.solids=[{...gate,tag:'walk-deck',box:box3(-1,67,846,1,LADDER.deck+12,850)}];
  expect(dressGarden(level,ground,forms)).toBe(12);
  const [px,pz]=plan.pagoda;
  expect(forms.uniforms.pagodaFoot.value.toArray()).toEqual([px,plan.floor+12,pz]);
  expect(forms.uniforms.gardenPaving).toBeUndefined();
  const {gardenPaving:{value:map},gardenRect:{value:r}}=ground.uniforms;
  const {width,height,data}=map.image;
  for(const [x,z] of plan.lanterns) {
    const index=Math.floor((x-r.x)*width/r.z)+width*Math.floor((z-r.y)*height/r.w);
    expect(data[index*4+1]).toBeGreaterThan(220);
  }
  map.dispose();ground.dispose();forms.dispose();
});

it('keeps moss between the individual steps and leaves the river crossing to geometry',()=>{
  const {gardenPaving:{value:map},gardenRect:{value:r}}=gardenPath([
    {points:[[60,852.4],[60.48,852.4],[60.6,852.4],[80,852.4]],width:2,stepping:true},
  ]);
  const {width,height,data}=map.image;
  const at=(x:number,z:number)=>4*(Math.floor((x-r.x)*width/r.z)+width*Math.floor((z-r.y)*height/r.w));
  const row=Array.from({length:108},(_,i)=>at(60+i/6,852.4));
  expect(row.every(i=>data![i]===0)).toBe(true);
  expect(row.filter(i=>data![i+2]>150).length).toBeGreaterThan(20);
  expect(row.slice(0,40).filter(i=>data![i+2]<45).length).toBeGreaterThan(4);
  expect(row.slice(54,74).every(i=>data![i+2]===0)).toBe(true);
  map.dispose();
});

it('unions the main and side stones, never laying them across the lake bed',()=>{
  const {gardenPaving:{value:map},gardenRect:{value:rect}}=gardenPath([
    {points:[[32,838],[32,847]],width:plan.pathWide},{points:[[32,843],[38,843]],width:2},
    {points:[[5,858],[5,890]],width:3},
  ]);
  const {width,height,data}=map.image;
  const at=(x:number,z:number)=>data![4*(Math.floor((x-rect.x)*width/rect.z)+width*Math.floor((z-rect.y)*height/rect.w))];
  expect(at(32,843)).toBe(255);expect(at(33.3,840)).toBeGreaterThan(127);expect(at(33.7,840)).toBeLessThan(127);
  expect(at(36,843.75)).toBeGreaterThan(127);expect(at(36,844.25)).toBeLessThan(127);
  expect(at(5,873)).toBe(0);expect(at(5,860)).toBe(255);
  map.dispose();
});
