import { expect, it } from 'vitest';
import { Mesh, MeshBasicMaterial, Raycaster, ShaderMaterial, Vector3 } from 'three';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { Waymarks } from './waymarks';
import { gardenPath } from './gardenPath';
import { dressGarden } from './keepersWash';
import { makeTestLevel } from '../../core/testLevel';
import { LADDER } from '../../world/journey/palace/kit';

const gate:Solid={id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
function draw(walls:Solid[],lift=0) {
  const before=structuredClone(walls),kit=new Waymarks(true);
  kit.dressTempleCourt([gate,...walls],lift);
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
  const west={...gate,tag:'court-ice',box:box3(-28.5,67,876,-28,85,897)};
  const plain=draw([{...west,tag:'court-wall'}]),shed=draw([west]);
  for(const attr of ['position','color']) expect(plain.geometry.attributes[attr].array).toEqual(shed.geometry.attributes[attr].array);
  expect(shed.geometry.boundingBox!.max.y).toBe(85);
  expect(shed.geometry.boundingBox!.max.x).toBeLessThan(-27.97);
  for(const mesh of [plain,shed]) {mesh.material.dispose();mesh.geometry.dispose();}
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

it('opens the gate below the archers, leaving the frame on the parapet and the warm walk flush',()=>{
  const {x,head,z,half,walk,stair}=plan.berserkerGate;
  const lintel={...gate,tag:'archers-parapet',box:box3(x,head,stair.landing,x+.25,walk.top+.7,walk.z1)};
  const floor={...gate,tag:'archers-walk',box:box3(x+.25,head,stair.landing,walk.x1,walk.top,walk.z1)};
  const leaves=[z-half,z].map((v,i)=>({...gate,id:i+2,tag:'berserker-gate',box:box3(x,67.4,v,x+.3,head,v+half)}));
  const shut=draw([lintel,floor,...leaves]),open=draw([lintel,floor]);
  for(const [u,v] of walk.archers) {
    const down=new Raycaster(new Vector3(u,walk.top+2,v),new Vector3(0,-1,0));
    expect(down.intersectObject(open)[0].point.y).toBeCloseTo(walk.top,4);
  }
  const frame=new Raycaster(new Vector3(x-2,head+.2,z),new Vector3(1,0,0));
  expect(frame.intersectObject(open)[0].point.x).toBeLessThan(x);
  for(const q of [-half+.01,-.04,.04,half-.01]) {
    const ray=new Raycaster(new Vector3(x-2,head-.1,z+q),new Vector3(1,0,0));
    expect(ray.intersectObject(shut).length).toBeGreaterThan(0);
    expect(ray.intersectObject(open)).toHaveLength(0);
  }
  for(const mesh of [open,shut]) {mesh.material.dispose();mesh.geometry.dispose();}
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
    expect(data[index*2+1]).toBeGreaterThan(220);
  }
  map.dispose();ground.dispose();forms.dispose();
});

it('unions the main and side stones, never laying them across the lake bed',()=>{
  const {gardenPaving:{value:map},gardenRect:{value:rect}}=gardenPath([
    {points:[[32,838],[32,847]],width:plan.pathWide},{points:[[32,843],[38,843]],width:2},
    {points:[[5,858],[5,890]],width:3},
  ]);
  const {width,height,data}=map.image;
  const at=(x:number,z:number)=>data![2*(Math.floor((x-rect.x)*width/rect.z)+width*Math.floor((z-rect.y)*height/rect.w))];
  expect(at(32,843)).toBe(255);expect(at(33.3,840)).toBeGreaterThan(127);expect(at(33.7,840)).toBeLessThan(127);
  expect(at(36,843.75)).toBeGreaterThan(127);expect(at(36,844.25)).toBeLessThan(127);
  expect(at(5,873)).toBe(0);expect(at(5,860)).toBe(255);
  map.dispose();
});
