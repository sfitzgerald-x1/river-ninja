import * as T from 'three';
import {expect,it} from 'vitest';
import {makeTestLevel} from '../../core/testLevel';
import {box3} from '../../core/math';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import type {Hunt} from '../../core/contract';
import {forestWeather,forestWeight} from '../ink/forest';
import {DENSE_FULL_DEPTH, TRAIL_HALF, huntFloor, huntWeather, plantFloor, snowFloor} from './forestFloor';
import {WalkingPaths} from './paths';
import {shelfView} from './forestCanes';

it('keeps the stable yard snowy outside the hunt and only opens the haze on the lookout',()=>{
  const level=makeTestLevel(), camera=new T.PerspectiveCamera();
  const hunt={id:1,bounds:[p(-40,560),p(118,560),p(118,658),p(-40,658)],trails:['maze']};
  level.hunts=[hunt];level.solids=[];
  level.zones=[{id:1,kind:'deepWater',tag:'valley gorge',box:box3(58,50,658,102,61,748)}];
  const snow=snowFloor(level,hunt);
  camera.position.set(22,78,708);
  expect(huntWeather(snow,[],level).sample(undefined,camera)).toBe(1);
  expect(huntWeather(hunt,[],level).sample(undefined,camera)).toBe(0);
  expect(shelfView(camera.position)).toBe(0);
  expect(shelfView(camera.position.set(50,77,660))).toBe(1);
  expect(shelfView(camera.position.set(50,67,655))).toBe(0);
  expect(shelfView(camera.position.set(50,78,900))).toBe(0);
});

const p=(x:number,z:number)=>({x,y:65,z});
function fixture() {
  const level=makeTestLevel();
  const hunt:Hunt={id:1,bounds:[p(-24,-24),p(20,-24),p(20,24),p(-24,24)],trails:['h'],
    clearings:[{pos:p(0,0),radius:5,island:1.3},{pos:p(2,16),radius:4}],glades:[{pos:p(-14,10),radius:6}]};
  level.hunts=[hunt];
  level.terrain=terrainFromFn(-25,-25,1,51,51,x=>65+Math.max(0,x-17)*2);
  level.paths=[{id:'h',points:[p(0,-24),p(0,0),p(2,16)],width:3.5,surface:'earth'},
    {id:'other',points:[p(12,-10),p(12,10)],width:3.5,surface:'earth'}];
  level.solids=[{id:1,material:'stone',box:box3(-12,65,-8,-7,69,-3)}];
  level.decor=[{kind:'stoneLantern',id:2,scale:1,seed:1,yaw:0,pos:p(-7,0)}];
  level.rivers=[{points:[{x:8,y:-23},{x:8,y:23}],widths:[2,2],surfaceY:[66,66],flow:0}];
  level.zones=[{id:4,kind:'thicket',tag:'hunter-hide',box:box3(-22,65,-20,-17,68,-15)}];
  const paths=new WalkingPaths(level.paths,level.solids,hunt);
  return {level,paths,hunt};
}

// Compare the actual source without importing mechanics into the renderer.
it('matches the player’s clear radius and linear easing depth',()=>{
  const growth=Object.values(import.meta.glob('../../mechanics/shared/growth.ts',{query:'?raw',import:'default',eager:true}))[0] as string;
  expect(Number(growth.match(/const TRAIL_HALF\s*=\s*([\d.]+)/)?.[1])).toBe(TRAIL_HALF);
  expect(Number(growth.match(/const DENSE_FULL_DEPTH\s*=\s*([\d.]+)/)?.[1])).toBe(DENSE_FULL_DEPTH);
});

it('plants the actual tread at zero, the next 2.5 m at linear density and the deep stand in full',()=>{
  const level=makeTestLevel();
  level.solids=[]; level.rivers=[]; level.decor=[]; level.pickups=[];
  level.paths=[{id:'way',points:[p(0,0),p(0,128)],width:3.5,surface:'earth'}];
  const hunt:Hunt={id:1,bounds:[p(-10,0),p(10,0),p(10,128),p(-10,128)],trails:['way']};
  const terrain=new Heightfield(terrainFromFn(-11,-1,1,23,131,()=>65));
  const paths=new WalkingPaths(level.paths,[],hunt);
  for(const half of [2.5,3.5]) {
    if(half!==2.5) hunt.trailHalf=half;
    const {area,roots}=plantFloor(level,hunt,terrain,paths);
    expect(area).toBeCloseTo(256*(10-half-1.25));
    let outer=0;
    for(let i=0;i<roots.length;i+=4) {
      if(Math.abs(roots[i])<=half) throw Error(`cane on way at ${roots[i]}`);
      if(Math.abs(roots[i])>=half+2.5) outer++;
    }
    expect(outer).toBe(256*(10-half-2.5));
  }
});

it('adds dense, feathered roots without moving either ordinary hunt, the trail or its clearing',()=>{
  const {level,hunt}=fixture(),terrain=new Heightfield(level.terrain);
  level.paths=level.paths!.filter(p=>p.id==='h'); // leave the sample strip east of the river open
  const paths=new WalkingPaths(level.paths,level.solids,hunt);
  const both={plots:[hunt,{...hunt,id:2,bounds:hunt.bounds.map(q=>({...q,x:q.x+50}))}],trails:hunt.trails};
  const before=plantFloor(level,both,terrain,paths);
  const patch={id:24,box:box3(-6,64,-10,16,66,10),perM2:6};
  level.canePatches=[patch];
  const after=plantFloor(level,both,terrain,paths),start=before.roots.length;
  expect(after.area).toBe(before.area);
  expect(after.roots.subarray(0,start)).toEqual(before.roots);
  expect(plantFloor(level,both,terrain,paths).roots).toEqual(after.roots);
  let core=0,edge=0;
  for(let i=start;i<after.roots.length;i+=4) {
    const x=after.roots[i],z=after.roots[i+2];
    if(Math.hypot(x,z)<=5 || paths.overlaps(x,z,.15) || Math.abs(z)>10 || x< -6 || x>16 ||
       Math.abs(x-8)<=1 || Math.hypot(x-2,z-16)<=4) throw Error(`blocked at ${x}, ${z}`);
    if(x>10 && x<14) {
      if(Math.abs(z)<1) core++;
      if(Math.abs(z)>9) edge++;
    }
  }
  expect(core).toBeGreaterThan(29); // about five extra per m² over 8 m²
  expect(edge).toBeLessThan(core/2);
  level.canePatches=[{...patch,perM2:1}];
  expect(plantFloor(level,both,terrain,paths)).toEqual(before);
  level.canePatches=[];
  expect(plantFloor(level,both,terrain,paths)).toEqual(before);
});

it('leaves flat high shelves bare without moving or thinning the maze below',()=>{
  const {level,hunt,paths}=fixture();
  const terrain=new Heightfield(terrainFromFn(-25,-25,1,51,51,x=>x < -16 ? 79 : 65));
  // A junction beyond the climb must not lift the maze's ceiling.
  hunt.clearings!.push({pos:{x:0,y:90,z:40},radius:2});
  const floor=plantFloor(level,hunt,terrain,paths);
  // Control: the same stand with its clearing heights raised to shelf level.
  for(const d of hunt.clearings!) d.pos.y=79;
  const full=plantFloor(level,hunt,terrain,paths);
  const low=full.roots.filter((_,i)=>full.roots[i-i%4+1]===65);
  expect(low.length).toBeGreaterThan(0);
  expect(low.length).toBeLessThan(full.roots.length);
  expect(floor.roots).toEqual(low);
  expect(floor.area).toBeCloseTo(full.area-(full.roots.length-low.length)/4);
});

it('feathers both clearings and glades once, even where they overlap',()=>{
  const {level,hunt}=fixture(), terrain=new Heightfield(level.terrain);
  level.paths=[]; level.decor=[]; level.solids=[]; level.rivers=[]; level.pickups=[];
  const paths=new WalkingPaths(), disc={pos:p(0,0),radius:5};
  const area=()=>plantFloor(level,hunt,terrain,paths).area;
  hunt.clearings=[]; hunt.glades=[];
  const full=area();
  hunt.clearings=[disc];
  const one=area();
  // Integral of the excluded fraction over the disc and its linear fringe.
  expect(full-one).toBeCloseTo(Math.PI*(25+5*2.5+2.5**2/3),0);
  hunt.glades=[disc]; expect(area()).toBe(one);
  hunt.clearings=[]; expect(area()).toBe(one);
});

it('allocates one cane per weighted square metre without occupying trail, lamp, water, glade or rock',()=>{
  const {level,hunt,paths}=fixture(), terrain=new Heightfield(level.terrain), before=JSON.stringify(level);
  const {roots,area}=plantFloor(level,hunt,terrain,paths);
  expect(area).toBeGreaterThan(1100);
  expect(roots.length/4).toBe(Math.round(area));
  expect(plantFloor(level,hunt,terrain,paths).roots).toEqual(roots);
  expect(JSON.stringify(level)).toBe(before);
  expect(huntFloor(level)).toBe(hunt);
  let island=0,hide=0;
  const occupied=new Set<number>();
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i], z=roots[i+2], d=Math.hypot(x,z);
    if(d<=1.3) island++;
    else if(d<=5 || paths.overlaps(x,z,.15)) throw Error(`trail at ${x} ${z}`);
    if(Math.hypot(x+14,z-10)<=6 || Math.hypot(x-2,z-16)<=4 || Math.hypot(x+7,z)<=.85 ||
       (x>=-12 && x<=-7 && z>=-8 && z<=-3) || (Math.abs(x-8)<=1 && Math.abs(z)<23) || terrain.slopeDeg(x,z)>35) throw Error(`blocked at ${x} ${z}`);
    if(x>=-22 && x<=-17 && z>=-20 && z<=-15) hide++;
    occupied.add(Math.floor(x)+256*Math.floor(z));
  }
  expect(occupied.size).toBe(roots.length/4);
  expect(island).toBeGreaterThanOrEqual(4);
  expect(hide).toBe(25);
});

it('plants both hunts independently in one stand, leaving the climb between them clear',()=>{
  const {level}=fixture();
  const plot=(id:number,z:number):Hunt=>({id,bounds:[p(-22,z-10),p(16,z-10),p(16,z+10),p(-22,z+10)],
    trails:[String(id)],trailHalf:1.5+id,clearings:[{pos:p(-15,z),radius:3}],glades:[{pos:p(10,z),radius:4}]});
  const plots=level.hunts=[plot(1,-13),plot(2,13)];
  level.solids=[]; level.decor=[]; level.rivers=[]; level.pickups=[];
  level.paths=plots.map(({id,clearings})=>({id:String(id),width:3.5,surface:'earth',
    points:[p(0,clearings![0].pos.z-10),p(0,clearings![0].pos.z+10)]}));
  const floor=huntFloor(level)!, paths=new WalkingPaths(level.paths,[],floor), terrain=new Heightfield(level.terrain);
  const {roots}=plantFloor(level,floor,terrain,paths);
  const map=paths.texture(level.terrain)!, {width,height,data}=map.image;
  const weather=huntWeather(floor,[],level), camera=new T.PerspectiveCamera();
  let offset=0;
  for(const h of plots) {
    const z=h.clearings![0].pos.z;
    const separate=plantFloor(level,h,terrain,new WalkingPaths(level.paths,[],h)).roots;
    expect(separate.length).toBeGreaterThan(1000);
    expect(roots.subarray(offset,offset+separate.length)).toEqual(separate);
    for(let i=offset;i<offset+separate.length;i+=4) {
      const x=roots[i],dz=roots[i+2]-z;
      if(Math.abs(dz)>=10 || Math.abs(x)<=h.trailHalf! || Math.hypot(x+15,dz)<=3 || Math.hypot(x-10,dz)<=4)
        throw Error(`occupied trail, climb or clearing: ${x},${z+dz}`);
    }
    expect(data![4*(Math.floor(width/2)+width*Math.floor((z+25)*height/50))+2]).toBeGreaterThan(240);
    expect(weather.sample(p(0,z),camera)).toBe(1);
    offset+=separate.length;
  }
  expect(offset).toBe(roots.length);
  expect(weather.sample(p(0,0),camera)).toBe(0);
  map.dispose();
});

it('uses snow pressure only on the named trail, stopping before the island',()=>{
  const {level,paths}=fixture(), map=paths.texture(level.terrain)!;
  const {width,height,data}=map.image;
  const at=(x:number,z:number,k:number)=>data![4*(Math.floor((x+25)*width/50)+width*Math.floor((z+25)*height/50))+k];
  expect(at(0,-10,2)).toBeGreaterThan(240);
  expect(at(0,0,2)).toBe(0);
  expect(at(12,0,0)).toBeGreaterThan(160);
  expect(at(12,0,2)).toBe(0);
  map.dispose();
});

it('clears the correct texels when a river crosses a packed snow path',()=>{
  const {level,paths}=fixture();
  const crossing={...level.rivers[0],points:[{x:-4,y:-10},{x:4,y:-10}]};
  const map=paths.texture(level.terrain,[],[crossing])!;
  const {width,height,data}=map.image;
  const at=(z:number)=>data![4*(Math.floor(width/2)+width*Math.floor((z+25)*height/50))+2];
  expect(at(-10)).toBe(0);
  expect(at(-13)).toBeGreaterThan(240);
  map.dispose();
});

it('hands precipitation back at the boundary, on cuts and before roofed columns',()=>{
  const {level,hunt}=fixture(), scene=new T.Scene(), camera=new T.PerspectiveCamera();
  camera.position.set(0,68,0);
  const sample=(x:number)=>forestWeight(scene,p(x,0),camera);
  expect(sample(0)).toBe(0);
  level.solids=[];
  forestWeather.set(scene,huntWeather(hunt,[],level));
  expect([sample(-30),sample(-20),sample(0),sample(16),sample(21),sample(0)]).toEqual([0,.5,1,.5,0,1]);
  forestWeather.set(scene,huntWeather(hunt,[box3(-1,69,-1,1,71,1)],level));
  expect(sample(0)).toBe(0);
  forestWeather.delete(scene);
  expect(sample(0)).toBe(0);
});
