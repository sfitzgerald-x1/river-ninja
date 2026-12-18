import * as T from 'three';
import {it,expect} from 'vitest';
import {box3} from '../../core/math';
import {PhysicsWorld} from '../../core/physics';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import {makeTestLevel} from '../../core/testLevel';
import {Forms} from './forms';
import {fracturedRock} from './boulder';
import {walkStudy} from '../../poc/world-art/walk';

it('starts the low shoulder at least a third of a metre below the high cheek on each crest profile',()=>{
  for(const seed of [84,85,86]) {
    const g=fracturedRock(1,2,seed),p=g.attributes.position;
    const roll=[];
    for(let i=4;i<p.count-2;i+=8) roll.push(p.getY(i));
    expect(Math.max(...roll)-Math.min(...roll)).toBeGreaterThan(.33);
    g.dispose();
  }
});

it('keeps every exposed study flank and the mossy upper 30 cm inside the cylinder',()=>{
  const level=walkStudy(false,true), field=new Heightfield(level.terrain);
  const rocks=level.solids.filter(s=>s.shape==='cylinder' && s.material==='rock');
  expect(rocks.map(s=>s.id)).toEqual(expect.arrayContaining([86,89]));
  for(const s of rocks) {
    const {min,max}=s.box, cx=(min.x+max.x)/2,cz=(min.z+max.z)/2,r=Math.min(max.x-min.x,max.z-min.z)/2;
    for(const stone of [true,false]) {
      const f=new Forms();
      if(stone) f.solid(s,field); else f.moss(s,field);
      const g=f.geometry(), p=g.attributes.position;
      let excess=0, lowest=Infinity, highest=-Infinity;
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i),d=Math.hypot(x-cx,z-cz);
        if(y>=(stone?field.height(x,z):max.y-.3)) excess=Math.max(excess,d-r);
        if(stone && y>=max.y-.05 && d>r-.1) {
          lowest=Math.min(lowest,y); highest=Math.max(highest,y);
        }
      }
      expect(excess,`${s.id} ${stone?'stone':'moss'}`).toBeLessThan(.00001);
      if(stone) expect(highest-lowest).toBeGreaterThan(.072);
      g.dispose();
    }
  }
});

it('leaves a bare dressed rim, with broken moss patches inset from the collision circle',()=>{
  const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.47*x+.28*z));
  const ray=new T.Raycaster(),mat=new T.MeshBasicMaterial({side:T.DoubleSide});
  ray.ray.direction.set(0,-1,0); ray.far=1.06;
  for(const radius of [.46,.92,1.785,2.4]) for(const id of [85,86,93,160]) {
    const f=new Forms(), h=1.16;
    const rock={id,tag:'rock',material:'rock' as const,shape:'cylinder' as const,box:box3(-radius,-.62,-radius,radius,h,radius)};
    f.moss(rock,field);f.scree(rock,field);
    const g=f.geometry(),p=g.attributes.position;
    const sectors=new Set<number>();
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
      if(y<h-.06) continue;
      expect(Math.hypot(x,z)).toBeLessThan(radius-.01);
      expect(y-h).toBeLessThan(.032);
      if(y>h) sectors.add(Math.floor(Math.atan2(x,z)*12/Math.PI));
    }
    expect(sectors.size).toBeGreaterThan(0);
    expect(sectors.size).toBeLessThan(13);
    f.solid(rock);
    const hull=f.mesh(mat),growth=new T.Mesh(g,mat);
    // The dressed cap must support the inner disc, never the air outside.
    for(let i=0;i<96;i++) {
      const a=i*Math.PI/48;
      for(const r of [radius-.1,radius+.0001]) {
        ray.ray.origin.set(Math.sin(a)*r,h+1,Math.cos(a)*r);
        const hit=ray.intersectObjects([growth,hull])[0];
        if(r>radius) expect(hit).toBeUndefined();
        else expect(Math.abs(hit.point.y-h)).toBeLessThan(.05);
      }
    }
    hull.geometry.dispose();g.dispose();
  }
  mat.dispose();
});

it('keeps natural crowns chipped within 10 cm, irregular flanks within 12 cm and the foot below grade',()=>{
  const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.61*x+.29*z));
  const mat=new T.MeshBasicMaterial(),ray=new T.Raycaster();
  for(const radius of [.46,.92,1.785,2.4]) for(const id of [85,86,93,160]) {
    const f=new Forms(),h=3.1;
    f.solid({id,tag:'outcrop',material:'rock',shape:'cylinder',box:box3(-radius,-.62,-radius,radius,h,radius)},field);
    const mesh=f.mesh(mat),p=mesh.geometry.attributes.position;
    let narrow=radius,wide=radius;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i),r=Math.hypot(x,z);
      if(y>h-.3) expect(r).toBeLessThanOrEqual(radius+.00001);
      if(y>h-.05 && r>radius*.5) narrow=Math.min(r,narrow);
      expect(y).toBeLessThan(h+.05);
      if(r>radius+.00001) expect(y).toBeLessThan(field.height(x,z));
      wide=Math.max(wide,r);
    }
    expect(narrow).toBeLessThan(radius-.015);
    expect(wide).toBeGreaterThan(radius+.09);
    for(let j=0;j<96;j++) {
      const a=j*Math.PI/48,x=Math.cos(a),z=Math.sin(a);
      ray.ray.direction.set(-x,0,-z);
      for(const y of [.03,.53,1.17,2.7,h-.3,h-.051]) {
        ray.ray.origin.set(x*(radius+1),y,z*(radius+1));
        const hit=ray.intersectObject(mesh)[0];
        expect(Math.abs(hit.distance-1)).toBeLessThan(.12);
      }
    }
    mesh.geometry.dispose();
  }
  mat.dispose();
});

it('retains exact stepping-stone contacts including the narrow axis and top rim',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-5,-5,1,11,11,()=>0);
  const mat=new T.MeshBasicMaterial(),ray=new T.Raycaster(),f=new Forms();
  for(const [w,d,h] of [[1.84,1.84,1.16],[3.57,4.12,4.08],[6,.92,.73]]) {
    const rock={id:85,tag:'stepping-stone',material:'rock' as const,shape:'cylinder' as const,box:box3(-w/2,-.62,-d/2,w/2,h,d/2)};
    level.solids=[rock];
    const physics=new PhysicsWorld(level), radius=Math.min(w,d)/2;
    f.solid(rock); const mesh=f.mesh(mat);
    for(let i=0;i<96;i++) {
      const a=i*Math.PI/48, x=Math.cos(a),z=Math.sin(a);
      ray.ray.direction.set(0,-1,0);
      for(const r of [radius*.99999,radius+.005]) {
        const origin=ray.ray.origin.set(x*r,h+1,z*r);
        const hit=physics.raycast(origin,{x:x*r,y:.03,z:z*r});
        const top=ray.intersectObject(mesh)[0];
        if(r>radius) {expect(hit).toBeFalsy();expect(top).toBeUndefined();}
        else expect(top?.point.y).toBeCloseTo(hit!.point.y,5);
      }
      ray.ray.direction.set(-x,0,-z);
      for(const t of [.01,.29,.56,.89,.99]) {
        ray.ray.origin.set(x*(radius+1),h*t,z*(radius+1));
        const hit=ray.intersectObject(mesh)[0];
        expect(Math.abs(hit.distance-1)).toBeLessThan(.04);
      }
    }
    mesh.geometry.dispose();
    const field=new Heightfield(level.terrain);
    const natural={...rock,tag:'rock'};
    f.moss(natural,field);f.scree(natural,field);
    const growth=f.geometry(),p=growth.attributes.position;
    expect(p.count).toBeGreaterThan(36);
    for(let i=0;i<p.count;i++) {
      const r=Math.hypot(p.getX(i),p.getZ(i));
      if(p.getY(i)>h*.85) expect(r).toBeGreaterThan(radius*.53);
    }
    growth.dispose();
  }
  mat.dispose();
});
