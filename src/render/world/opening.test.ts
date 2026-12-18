import * as T from 'three';
import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { buildAscent } from '../../world';
import { LINE_TOP_MARGIN,lipReach } from '../../world/airReach';
import { Forms } from './forms';
import { trail,WalkingPaths } from './paths';
import { screenPlant } from './thicket';
import { Grove } from './grove';

const level=buildAscent(1),ground=new Heightfield(level.terrain);
const paths=new WalkingPaths(level.paths,level.solids);

it('fits every cap, bracket and tile within the hard line; down-rays meet the whole solid top',()=>{
  const pieces=level.solids.filter(s=>s.tag==='seal-post'||s.tag==='seal-lintel');
  const material=new T.MeshBasicMaterial(),ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  let worst=0,rays=0;
  expect(pieces.length).toBe(9);
  for(const solid of pieces) {
    const f=new Forms();f.solid(solid);
    const mesh=f.mesh(material),g=mesh.geometry,{min,max}=solid.box;
    g.computeBoundingBox();
    for(const key of ['x','y','z'] as const) {
      expect(g.boundingBox!.min[key]).toBeGreaterThanOrEqual(min[key]-.0001);
      expect(g.boundingBox!.max[key]).toBeLessThanOrEqual(max[key]+.0001);
    }
    if(solid.tag==='seal-lintel') {
      // Use World's tested mirror of MOTOR_REACH.lip. Compare from the
      // entrance sill as well as checking that no trim adds a takeoff.
      const post=pieces.find(p=>p.group===solid.group && p.tag==='seal-post')!;
      expect(max.y-(post.box.min.y+.5)).toBeGreaterThanOrEqual(lipReach(0)+LINE_TOP_MARGIN);
    }
    for(let i=0;i<=32;i++) for(let j=0;j<=12;j++) {
      ray.ray.origin.set(min.x+.001+(max.x-min.x-.002)*i/32,max.y+1,min.z+.001+(max.z-min.z-.002)*j/12);
      const hit=ray.intersectObject(mesh)[0];
      worst=Math.max(worst,hit?Math.abs(hit.point.y-max.y):Infinity);rays++;
    }
    g.dispose();
  }
  material.dispose();
  expect(worst,`${rays} roof and post rays`).toBeLessThan(.0001);
});

it('hides chest, shoulders and head behind rendered leaves from both road approaches outside each trigger',()=>{
  const plants=level.decor.filter(d=>screenPlant(level,d));
  expect(plants).toHaveLength(25);
  // Exercise actual clearance, culling and instancing. Exclude every
  // other plant and all alpha-cut cards so they cannot mask a gap.
  const grove=new Grove({...level,decor:plants,solids:[],zones:[]},paths);
  const templates=new Set(grove.meshes.map(m=>m.geometry));
  for(const g of templates) {
    const uv=g.attributes.uv;
    g.setIndex(Array.from(g.index!.array).filter(i=>uv.getX(i)<.1));
  }
  const ray=new T.Raycaster(),to=new T.Vector3();
  const road=level.paths!.find(p=>p.id==='grove')!.points;
  let rays=0,clear=0;
  function probe(e: typeof level.spawns.enemies[number]) {
    if(!e.ambush) return;
    const {at,radius}=e.ambush;
    for(const p of road) {
      const distance=Math.hypot(p.x-e.pos.x,p.z-e.pos.z);
      if(distance>24 || Math.hypot(p.x-at.x,p.z-at.z)<=radius) continue;
      for(const y of [1.6,4.7]) for(const dy of [1.2,1.7]) for(const shoulder of [-.24,0,.24]) {
        ray.ray.origin.set(p.x,ground.height(p.x,p.z)+y,p.z);
        to.set(e.pos.x+shoulder,e.pos.y+dy,e.pos.z).sub(ray.ray.origin);
        ray.far=to.length();ray.ray.direction.copy(to.normalize());
        grove.update(ray.ray.origin);
        if(!ray.intersectObjects(grove.meshes.filter(m=>m.visible)).length) clear++;
        rays++;
      }
    }
  }
  level.spawns.enemies.forEach(probe);
  grove.install({variants:new Map(),dispose(){}});
  level.spawns.enemies.forEach(probe);
  for(const mesh of grove.meshes) mesh.dispose();
  for(const g of templates) g.dispose();
  for(const mat of new Set(grove.meshes.map(m=>m.material as T.Material))) mat.dispose();
  expect(rays).toBeGreaterThan(100);
  expect(clear,`${rays} sight lines`).toBe(0);
});

it('widens only outside the 3.6 m band, restoring nominal width at each crossing',()=>{
  const path={id:'road',surface:'earth' as const,main:true,width:3.6,points:[{x:0,y:0,z:0},{x:0,y:0,z:100}]};
  const test=new WalkingPaths([path],['bridge','stepping-stone','ford-paving'].map((tag,i)=>({id:i,tag,material:'wood',
    box:{min:{x:-2,y:-.4,z:30+25*i},max:{x:2,y:0,z:35+25*i}}})));
  let min=Infinity,max=0,last=0;
  for(let i=0;i<=400;i++) {
    const z=i/4;
    let a=1,b=2.5;
    for(let k=0;k<14;k++) {
      const mid=(a+b)/2;
      if(test.overlaps(mid,z,0)) a=mid;else b=mid;
    }
    const width=a+b;
    if(i) expect(Math.abs(width-last)).toBeLessThan(.1);
    if(z<=1 || z>=99 || [30,55,80].some(start=>z>=start-1 && z<=start+6)) expect(width).toBeCloseTo(3.6,1);
    min=Math.min(min,width);max=Math.max(max,width);last=width;
  }
  expect(min).toBeCloseTo(3.6,3);expect(max).toBeCloseTo(4.14,1);
  expect(path.width).toBe(3.6);
});

it('keeps both edges of the authored grove road, including the old pinch before the ford',()=>{
  const road=level.paths!.find(p=>p.id==='grove')!;
  const points=trail(road);
  const crossings=level.solids.filter(s=>s.tag==='stepping-stone' || s.tag==='ford-paving');
  let missed=0,wide=0;
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i],ds=a.distanceTo(b);
    const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
    const crossing=crossings.some(({box:{min,max}})=>x>=min.x && x<=max.x && z>=min.z && z<=max.z);
    for(const side of [-1,1]) {
      const dx=side*(b.z-a.z)/ds,dz=-side*(b.x-a.x)/ds;
      const r=road.width/2;
      if(!paths.overlaps(x+dx*(r-.0001),z+dz*(r-.0001),0)) missed++;
      // Allow the pre-existing rounded cut on the inside of bends.
      if(crossing && paths.overlaps(x+dx*(r+.05),z+dz*(r+.05),0)) wide++;
    }
  }
  expect(missed).toBe(0);expect(wide).toBe(0);
});

it('leaves the riverbed clean across and beside both real grove crossings, without cutting dry approaches',()=>{
  const {terrain:t,solids,rivers}=level;
  const map=paths.texture(t,solids,rivers)!;
  const {width,height,data}=map.image;
  const dx=(t.cols-1)*t.cellSize/width,dz=(t.rows-1)*t.cellSize/height;
  const group=solids.find(s=>s.tag==='ford-paving')!.group;
  for(const tag of ['stepping-stone','ford-paving']) {
    const boxes=solids.filter(s=>s.group===group && s.tag===tag).map(s=>s.box);
    const bounds=new T.Box3();
    for(const {min,max} of boxes) bounds.union(new T.Box3(new T.Vector3().copy(min),new T.Vector3().copy(max)));
    bounds.expandByScalar(5);
    let wet=0,leaks=0,approach=0;
    for(let j=0;j<height;j++) {
      const z=t.originZ+(j+.5)*dz;
      if(z<bounds.min.z || z>bounds.max.z) continue;
      for(let i=0;i<width;i++) {
        const x=t.originX+(i+.5)*dx;
        if(x<bounds.min.x || x>bounds.max.x) continue;
        const ink=data![2*(j*width+i)];
        if(rivers.some(r=>{
          const hit=riverSample(r,x,z);
          return hit && hit.dist<hit.halfWidth && ground.height(x,z)<hit.surfaceY;
        })) {
          if(!boxes.some(({min,max})=>x>=min.x && x<=max.x && z>=min.z && z<=max.z)) wet++;
          if(ink) leaks++;
        } else if(ink>180) approach++;
      }
    }
    expect(wet,tag).toBeGreaterThan(10);
    expect(approach,tag).toBeGreaterThan(10);
    expect.soft(leaks,tag).toBe(0);
  }
  map.dispose();
});

it('keeps every rotated stone vertex off the wash, including buried corners',()=>{
  const intrusions=new Set<number>();
  let vertices=0;
  for(const edge of paths.stones(level,ground)) {
    const f=new Forms();f.decor(edge,ground);
    const g=f.geometry(),a=g.attributes.position;
    for(let i=0;i<a.count;i++) {
      if(paths.overlaps(a.getX(i),a.getZ(i),0)) intrusions.add(edge.id);
      vertices++;
    }
    g.dispose();
  }
  expect(vertices).toBeGreaterThan(1000);
  expect([...intrusions]).toEqual([]);
});

it('seats both rows of spawn stones outside the wash with a raised silhouette',()=>{
  const p=level.spawns.player,rows=[0,0];
  for(const edge of paths.stones(level,ground)) if(edge.pos.z>p.z && edge.pos.z<p.z+40) {
    const f=new Forms();f.decor(edge,ground);
    const g=f.geometry(),a=g.attributes.position;
    let hi=-Infinity,lo=Infinity;
    for(let i=0;i<a.count;i++) {
      const x=a.getX(i),z=a.getZ(i),offset=a.getY(i)-ground.height(x,z);
      hi=Math.max(hi,offset);lo=Math.min(lo,offset);
    }
    expect(lo).toBeLessThan(0);expect(hi).toBeGreaterThan(.149);expect(hi).toBeLessThan(.4);
    expect(paths.overlaps(edge.pos.x,edge.pos.z,.04)).toBe(false);
    rows[Number(edge.pos.x>p.x)]++;
    g.dispose();
  }
  expect(Math.min(...rows),rows.join('/')).toBeGreaterThanOrEqual(18);
});
