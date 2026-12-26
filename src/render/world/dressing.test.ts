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

it('covers the raised A4 porch and gable, not the open court or pagoda foreground',()=>{
  const hall=level.solids.find(s=>s.tag==='temple-hall')!;
  const roofs:T.Box3[]=[], forms=new Forms(true,roofs);
  forms.solid(hall);
  forms.decor(level.decor.find(d=>d.kind==='pagoda'&&d.pos.z===288)!);
  const mesh=forms.mesh(new T.MeshBasicMaterial({side:T.DoubleSide}));
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,1,0));
  const covered=(x:number,y:number,z:number)=>roofs.some(({min,max})=>
    min.x<=x&&max.x>=x&&min.z<=z&&max.z>=z&&min.y>=y);
  for(const [y,z,hit] of [[74.5,243.5,81.16],[81,243.5,81.16],[81.2,242.6,82.76]]) {
    ray.ray.origin.set(0,y,z);
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(hit,1);
    expect(z).toBeLessThan(hall.box.min.z);
    expect(covered(0,y,z)).toBe(true);
  }
  for(const [x,y,z] of [[0,74.5,236],[-5,71,281.24]]) {
    ray.ray.origin.set(x,y,z);
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    expect(covered(x,y,z)).toBe(false);
  }
  // The shader blends the two neighbouring columns on either side of x=0.
  for(const x of [-.25,.25]) {
    for(const z of [243.25,243.75]) expect(covered(x,81,z)).toBe(true);
    expect(covered(x,81.2,242.75)).toBe(true);
    expect(covered(x,81.2,242.25)).toBe(false); // in front of the lip
    for(const z of [280.75,281.25]) expect(covered(x-5,71,z)).toBe(false);
  }
  mesh.geometry.dispose();mesh.material.dispose();
});

it('matches every Ascent roof column to a drawn underside, in both directions',()=>{
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,1,0)),hit=new T.Vector3();
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  const roofs:T.Box3[]=[];
  let columns=0;
  // Test each skin separately so an upper storey cannot hide an error in a
  // lower one. Use Three ray/triangle intersections on the actual draw data.
  class Audit extends Forms {
    protected override recordRoof(start:number) {
      const offset=roofs.length;
      super.recordRoof(start);
      const drawn=new Map<string,number>(), boxes=new Map<string,number>();
      const read=(p:T.Vector3,i:number)=>{
        p.fromArray(this.points.data,3*this.indices.data[i]);
        p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z));
      };
      const next=(v:number)=>Math.ceil(2*v-.5)*.5+.25;
      const faces:T.Triangle[]=[];
      for(let i=start;i<this.indices.length;i+=3) {
        read(a,i);read(b,i+1);read(c,i+2);
        faces.push(new T.Triangle().set(a,b,c));
        for(let x=next(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x+=.5)
          for(let z=next(Math.min(a.z,b.z,c.z));z<=Math.max(a.z,b.z,c.z);z+=.5) {
            ray.origin.set(x,-100,z);
            if(ray.intersectTriangle(a,b,c,false,hit)) {
              const key=`${x},${z}`;
              drawn.set(key,Math.min(drawn.get(key)??Infinity,hit.y));
            }
          }
      }
      for(const {min,max} of roofs.slice(offset)) {
        let samples=0;
        for(let x=next(min.x);x<=max.x;x+=.5) for(let z=next(min.z);z<=max.z;z+=.5) {
          boxes.set(`${x},${z}`,min.y);samples++;
        }
        if(!samples) throw Error('empty weather strip');
        // Probe just inside the four edges too. A rotated AABB can pass
        // the lattice check and still have completely unsupported corners.
        for(const u of [.001,.999]) for(const v of [.001,.999]) {
          ray.origin.set(T.MathUtils.lerp(min.x,max.x,u),min.y-.0001,T.MathUtils.lerp(min.z,max.z,v));
          if(!faces.some(t=>ray.intersectTriangle(t.a,t.b,t.c,false,hit))) throw Error(`open corner ${ray.origin.toArray()}`);
        }
      }
      expect(boxes.size).toBe(drawn.size);
      for(const [key,y] of drawn) {
        const bottom=boxes.get(key);
        // The low edge can lie below the centre, particularly on a tent
        // pitched at ~47 degrees across a diagonal half-metre cell.
        if(bottom===undefined||bottom>y+.0001||y-bottom>.45) throw Error(`roof ${key}: ${bottom} vs ${y}`);
      }
      columns+=drawn.size;
    }
  }
  for(const s of level.solids) if(s.material==='roof'||s.tag==='seal-lintel') new Audit(true,roofs).solid(s,field);
  for(const d of level.decor) if(['house','pagoda','torii'].includes(d.kind)) new Audit(true,roofs).decor(d,field,level.solids);
  expect(columns).toBeGreaterThan(10000);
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
