import * as T from 'three';
import {expect,it} from 'vitest';
import {BODY_SIZE} from '../../core/contract';
import {PhysicsWorld,riverSample} from '../../core/physics';
import {Heightfield} from '../../core/terrain';
import {buildAscent} from '../../world/ascent/build';
import {Forms} from './forms';
import {WalkingPaths} from './paths';
import {riverMeshes} from './pigment';
import {fordShingle,litter,verge} from './verge';

const level=buildAscent(1),field=new Heightfield(level.terrain),paths=new WalkingPaths(level.paths);
const ford=level.solids.find(s=>s.tag==='ford-paving')!;
const stones=level.solids.filter(s=>s.tag==='stepping-stone' && s.group===ford.group);

it('covers the A4 porch outside the collision slab, not the open court',()=>{
  const hall=level.solids.find(s=>s.tag==='temple-hall')!;
  const roofs:T.Box3[]=[], forms=new Forms(true,roofs);
  forms.solid(hall);
  const mesh=forms.mesh(new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster(new T.Vector3(0,74.5,243.5),new T.Vector3(0,1,0));
  const hit=ray.intersectObject(mesh)[0].point;
  expect(hit.y).toBeCloseTo(81.16,1);
  expect(hit.z).toBeLessThan(hall.box.min.z);
  const eave=roofs.find(b=>b.containsPoint(hit)&&b.min.x<-21)!;
  expect(eave.min.y).toBeGreaterThan(80.6);
  expect(eave.min.z).toBeLessThanOrEqual(hall.box.min.z-2.3);
  ray.ray.origin.z=236;
  expect(roofs.some(b=>ray.ray.intersectsBox(b))).toBe(false);
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  mesh.geometry.dispose();mesh.material.dispose();
});

it('caps both gate wings at the authored parapet without extending into the doorway',()=>{
  const gate=level.solids.find(s=>s.tag==='gate-door')!;
  const wings=level.solids.filter(s=>s.group===gate.group && (s.tag==='palisade' || s.tag==='grate'));
  expect(wings.some(s=>s.box.max.x<gate.box.min.x)).toBe(true);
  expect(wings.some(s=>s.box.min.x>gate.box.max.x)).toBe(true);
  for(const s of wings) {
    const f=new Forms(true),{min,max}=s.box;
    f.solid(s);const g=f.geometry();g.computeBoundingBox();
    const b=g.boundingBox!;
    for(const axis of ['x','y'] as const) {
      expect(b.min[axis]).toBeCloseTo(min[axis],3);
      expect(b.max[axis]).toBeCloseTo(max[axis],3);
    }
    expect(b.min.z).toBeGreaterThan(min.z-.02);
    expect(b.max.z).toBeLessThan(max.z+.02);
    if(s.tag==='palisade') expect(g.attributes.color.array.some((v,i)=>i%4===3 && v===16)).toBe(true);
    g.dispose();
  }
});

it('keeps every worn tread under a player landing, including the last millimetre of the rim',()=>{
  const material=new T.MeshBasicMaterial(),physics=new PhysicsWorld(level);
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  expect(stones.length).toBeGreaterThan(3);
  for(const s of stones) {
    const f=new Forms(),{min,max}=s.box;
    f.solid(s,field);const mesh=f.mesh(material);
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2,r=(max.x-min.x)/2;
    const body={pos:{x,y:max.y+.3,z},vel:{x:0,y:-5,z:0},...BODY_SIZE.player};
    for(let i=0;i<8 && body.vel.y<0;i++) physics.moveAndCollide(body,1/60);
    expect(body.vel.y).toBe(0);expect(body.pos.y).toBeCloseTo(max.y,2);
    for(let i=0;i<96;i++) for(const radius of [0,.65*r,r-.001,r]) {
      const a=i*Math.PI/48;
      ray.ray.origin.set(x+radius*Math.cos(a),max.y+1,z+radius*Math.sin(a));
      const top=ray.intersectObject(mesh)[0]?.point.y;
      expect(Math.abs(top-body.pos.y)).toBeLessThan(.04);
    }
    const p=mesh.geometry.attributes.position;
    // Only the steep wet flanks may widen. At tread height retain the
    // collision footprint; below it allow at most 1.25 m run per metre down.
    for(let i=0;i<p.count;i++) {
      const drop=max.y-p.getY(i),out=Math.hypot(p.getX(i)-x,p.getZ(i)-z)-r;
      expect(out).toBeLessThan(.04+1.25*Math.max(0,drop-.04));
    }
    mesh.geometry.dispose();
  }
  material.dispose();
});

it('varies worn profiles at the waterline, with pitched treads instead of matching drums',()=>{
  const material=new T.MeshBasicMaterial(),ray=new T.Raycaster(),widths:number[]=[];
  for(const s of stones) {
    const f=new Forms(),{min,max}=s.box;
    f.solid(s,field);const mesh=f.mesh(material);
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2,r=(max.x-min.x)/2;
    const flanks:number[]=[],rim:number[]=[];
    for(let i=0;i<96;i++) {
      const dx=Math.cos(i*Math.PI/48),dz=Math.sin(i*Math.PI/48);
      ray.ray.direction.set(-dx,0,-dz);
      ray.ray.origin.set(x+dx*2,max.y-.22,z+dz*2);
      flanks.push(2-ray.intersectObject(mesh)[0].distance);
      ray.ray.direction.set(0,-1,0);
      ray.ray.origin.set(x+dx*r,max.y+1,z+dz*r);
      rim.push(ray.intersectObject(mesh)[0].point.y);
      // Outside the tread tolerance the nearest surface must already
      // be a descending cheek, not a second unbacked landing shelf.
      ray.ray.origin.set(x+dx*(r+.04),max.y+1,z+dz*(r+.04));
      const cheek=ray.intersectObject(mesh)[0];
      if(cheek) expect(cheek.point.y).toBeLessThan(max.y-.04);
    }
    expect(Math.max(...rim)-Math.min(...rim)).toBeGreaterThan(.021);
    expect(Math.max(...flanks)-Math.min(...flanks)).toBeGreaterThan(.15);
    widths.push(flanks.reduce((a,b)=>a+b)/flanks.length);
    mesh.geometry.dispose();
  }
  expect(Math.max(...widths)-Math.min(...widths)).toBeGreaterThan(.075);
  material.dispose();
});

it('registers submerged paving and wakes only on their own reach, without changing the water mesh',()=>{
  const {min,max}=ford.box,tex=new T.Texture();let paving=0,wakes=0;
  for(const river of level.rivers) {
    const [mesh]=riverMeshes(river,tex,level.backdrop,[],[ford,...stones]);
    if(!mesh) continue;
    const {defines,uniforms}=mesh.material;
    if(defines.FORD) {
      paving++;
      expect(uniforms.ford.value.toArray()).toEqual([min.x,min.z,max.x,max.z]);
      const hit=riverSample(river,(min.x+max.x)/2,(min.z+max.z)/2)!;
      expect(hit.surfaceY-max.y).toBeCloseTo(.3,2);
    }
    wakes+=Number(defines.STONE_COUNT);
    const [plain]=riverMeshes(river,tex,level.backdrop);
    expect(mesh.geometry.attributes.position.array).toEqual(plain.geometry.attributes.position.array);
    for(const m of [plain,mesh]) {m.geometry.dispose();m.material.dispose();}
  }
  expect(paving).toBe(1);expect(wakes).toBeGreaterThanOrEqual(stones.length-2);
  tex.dispose();
});

it('grounds folded leaves, bamboo roots and wet shingle outside the walked band',()=>{
  const f=new Forms(),drifts=verge(level,paths,field),chips=fordShingle(ford,level.rivers,paths);
  expect(drifts.filter(d=>d.cane).length).toBeGreaterThan(20);
  expect(chips.length).toBeGreaterThan(20);
  expect(verge({...level,paths:[]},paths,field)).toHaveLength(0);
  expect(fordShingle(ford,[],paths)).toHaveLength(0);
  for(const d of drifts) f.litter(litter(d,paths,field));
  f.shingle(chips,field);
  const g=f.geometry(),p=g.attributes.position;
  let overlap=0,rise=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i);
    if(paths.overlaps(x,z,0)) overlap++;
    rise=Math.max(rise,p.getY(i)-field.height(x,z));
  }
  expect(overlap).toBe(0);expect(rise).toBeLessThan(.111);
  expect(g.index!.count/3).toBeLessThan(26000);
  g.dispose();
});
