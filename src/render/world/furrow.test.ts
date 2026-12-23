import * as T from 'three';
import { expect, it, vi } from 'vitest';
import type { Decor, LevelPath } from '../../core/contract';
import { dugoutTrail } from './dugoutTrail';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { furrow, forestWay } from './furrow';
import { snowBanks } from './snowBanks';
import { trodden } from './trodden';
import { WalkingPaths } from './paths';

const bounds=new T.Box2(new T.Vector2(-8,-23),new T.Vector2(8,23));
const level=new Heightfield(terrainFromFn(-8,-23,1,17,47,(x,z)=>64+.15*x+.21*z));
function route(main=false) {
  return ['forest-trail-C3-J19','forest-trail-J19-D10'].map((id,i):LevelPath=>({
    id,main,width:3.5,surface:'earth',points:[i*20-20,i*20].map(z=>({x:0,y:0,z})),
  }));
}
function draw(ways:LevelPath[]) {
  const map=trodden(ways,ways.map(w=>w.id),bounds);
  const {geometry:banks}=furrow(ways,map,bounds,level)!;
  return {map,banks};
}

it('replaces all forest legs, leaving no old soles at the join or tapered ends',()=>{
  const ways=route();
  expect(ways.every(p=>forestWay(p.id))).toBe(true);
  expect(forestWay('forest-trail-B1E-C3')).toBe(true);
  expect(forestWay('village-road')).toBe(false);
  const plate=trodden(ways,ways.map(w=>w.id),bounds);
  expect(plate.image.data!.every(v=>v===128)).toBe(true);
  const {geometry:banks}=furrow(ways,plate,bounds,level)!;
  const {width,height,data}=plate.image;
  const sample=(x:number,z:number)=>data![Math.floor((x+8)*width/16)+width*Math.floor((z+23)*height/46)];
  expect(sample(0,-20)).toBe(128);
  expect(sample(0,20)).toBe(128);
  expect(sample(4,0)).toBe(128);
  expect(sample(0,0)).not.toBe(128);
  expect(furrow([],plate,bounds,level)).toBeUndefined();
  banks.dispose();plate.dispose();
});

it.each([true,false])('follows the slope, leaving room for live marks inside and beside the banks (main=%s)',main=>{
  const ways=route(main),before=level.data.heights.slice();
  const {map,banks}=draw(ways), pos=banks.attributes.position;
  const peaks=[0,0], centres=[0,0];
  const sections=[new Set<number>(),new Set<number>()];
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),z=pos.getZ(i),h=pos.getY(i)-level.height(x,z),side=Number(x>0);
    const offset=Math.abs(x);
    if(h>.10 && Math.abs(z)<1) centres[side]++;
    if(h>peaks[side]) peaks[side]=h;
    const half=main ? .68 : .45;
    if(h>.025 && Math.abs(z)<16 && offset<half+.34) sections[side].add(Math.floor((z+16)*4));
    if((offset<half-.05 || offset>half+.65 || Math.abs(z)>19.85) && h>.015) throw Error(`stamp covered at ${x},${z}`);
  }
  // At least one clump in each 25 cm of the low ridge, even on the slope.
  for (const side of sections) expect(side.size).toBe(128);
  expect(Math.min(...centres)).toBeGreaterThan(0);
  expect(Math.min(...peaks)).toBeGreaterThan(.18);
  expect(Math.max(...peaks)).toBeLessThan(.256);
  expect(level.data.heights).toEqual(before);
  expect(banks.index!.count/3).toBeLessThan(40000);
  const bytes=Object.values(banks.attributes).reduce((sum,a)=>sum+a.array.byteLength,banks.index!.array.byteLength);
  expect(bytes).toBeLessThan(4000000);
  map.dispose();banks.dispose();
});

it('keeps the snow mask and roots, selecting only the worn branch for the white wash',()=>{
  const ways=route();
  ways[1].id='other';
  const walk=new WalkingPaths(ways,[],{trails:ways.map(w=>w.id),clearings:[]});
  const original=walk.texture(level.data)!;
  const test=walk.texture(level.data,[],[],undefined,forestWay)!;
  const {width,height,data}=test.image;
  const at=(z:number)=>4*(Math.floor((z+23)*height/46)*width+Math.floor(width/2));
  expect(data![at(-8)]).toBeGreaterThan(200);
  expect(data![at(8)]).toBe(0);
  expect(data!.every((v,i)=>i%4===0 || v===original.image.data![i])).toBe(true);
  original.dispose();test.dispose();
});

it('casts a one-sided shadow across the tread, not a double dark outline',()=>{
  const ways=route(),ids=ways.map(w=>w.id);
  const shade=(side:number)=>{
    const map=trodden(ways,ids,bounds);
    furrow(ways,map,bounds,level,{x:side,y:.34,z:0})!.geometry.dispose();
    const {width,height,data}=map.image;
    let difference=0;
    for(let i=0;i<width*height;i++) {
      const x=16*(i%width+.5)/width-8;
      if(Math.abs(x)>.59 || Math.abs(x)<.24) continue;
      difference+=Math.sign(x)*(128-data![i]);
    }
    map.dispose();
    return difference;
  };
  expect(shade(1)).toBeGreaterThan(0);
  expect(shade(-1)).toBeLessThan(0);
});

it('rounds a two-piece bend on the drawing copy, not the built walk',()=>{
  const ways=route();
  ways[0].points=Array.from({length:9},(_,i)=>({x:0,y:0,z:i-8}));
  ways[1].points=Array.from({length:9},(_,i)=>({x:i,y:0,z:0}));
  const original=structuredClone(ways);
  const {map,banks}=draw(ways), v=banks.attributes.position;
  // A right angle walks around (.75,-.75); the meeting knot is outside
  // the rounded tread. Its inside bank must not cut across that midpoint.
  let outerBank=0;
  for(let i=0;i<v.count;i++) {
    const x=v.getX(i),z=v.getZ(i),rise=banks.attributes.rise.getX(i);
    if(Math.hypot(x-.75,z+.75)<.35) expect(rise).toBeLessThan(.015);
    // Test the displaced shoulder itself. Scattered powder may still land
    // on the original knot, so its exact pressure byte isn't a geometry test.
    if(Math.hypot(x-.30,z+.30)<.18 && rise>.025) outerBank++;
  }
  expect(outerBank).toBeGreaterThan(0);
  expect(ways).toEqual(original);
  map.dispose();banks.dispose();
});

it('opens the fork into both ways without a ridge across the walking surface',()=>{
  const ways=route(true);
  ways.push({id:'forest-trail-cross',width:3.5,surface:'earth',points:[{x:0,y:0,z:0},{x:7,y:0,z:0}]});
  const {map,banks}=draw(ways), pos=banks.attributes.position;
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),z=pos.getZ(i);
    if(Math.abs(x)<.63 || (x>0 && Math.abs(z)<.4)) expect(pos.getY(i)-level.height(x,z)).toBeLessThan(.016);
  }
  expect(furrow(ways.map(p=>({...p,surface:'boards'})),map,bounds,level)).toBeUndefined();
  const flat=furrow(ways,map,bounds,level,undefined,{glades:[{pos:{x:0,y:64,z:0},radius:8}]})!;
  const v=flat.geometry.attributes.position;
  for(let i=0;i<v.count;i++) expect(Math.hypot(v.getX(i),v.getZ(i))).toBeGreaterThan(5.7);
  flat.geometry.dispose();banks.dispose();map.dispose();
});

it('leaves a three-metre entrance on the near side of the first fork',()=>{
  const ways=[-1,1].map((sign,i):LevelPath=>({id:`forest-trail-S0-J${i+1}`,width:3.5,surface:'earth',main:true,
    points:[{x:0,y:0,z:0},{x:sign*7,y:0,z:3}]}));
  const {map,banks}=draw(ways),v=banks.attributes.position;
  let back=0;
  for(let i=0;i<v.count;i++) {
    if(banks.attributes.rise.getX(i)<=0) continue;
    const x=v.getX(i),z=v.getZ(i);
    if(Math.abs(x)<1.45 && z<0) throw Error('bank across the entrance');
    if(Math.abs(x)<1 && z>0) back++;
  }
  expect(back).toBeGreaterThan(0);
  map.dispose();banks.dispose();
});

it('terminates an unfinished worker on disposal and ignores a stale reply',async()=>{
  const ways=route(),map=trodden(ways,ways.map(w=>w.id),bounds);
  const worker={terminate:vi.fn(),postMessage:vi.fn(),onmessage:(_:unknown)=>{}};
  vi.stubGlobal('Worker',class { constructor() { return worker; } });
  try {
    const {geometry,ready}=snowBanks(ways,map,bounds,level.data,{x:1,y:1,z:0},{});
    expect(worker.postMessage).toHaveBeenCalledOnce();
    geometry.dispose();
    await ready;
    expect(worker.terminate).toHaveBeenCalledOnce();
    const version=map.version;
    worker.onmessage({data:{ink:new Uint8Array(1)}});
    expect(map.version).toBe(version);
  } finally { vi.unstubAllGlobals(); map.dispose(); }
});

it('only draws the buried clue for a dugout candle and leaves path placement alone',()=>{
  const candle:Decor={id:1,kind:'routeMarker',tag:'dugout-candle',pos:{x:0,y:0,z:0},yaw:0,scale:1,seed:1};
  expect(dugoutTrail([])).toBeUndefined();
  expect(dugoutTrail([{...candle,kind:'bamboo'},{...candle,tag:'ordinary'}])).toBeUndefined();
  const clue=dugoutTrail([candle])!;
  expect(clue.faint).toBe(true);
  expect(clue.points.map(p=>[p.x,p.z])).toEqual([[-37,650],[-37.8,651.3],[-38.5,652.6],[-38.8,653.1]]);
  const ways=route(), paths=new WalkingPaths(ways,[],{trails:ways.map(w=>w.id)});
  const local={...clue,points:clue.points.map(({x,y,z})=>({x:x+42,y,z:z-650}))};
  const before=paths.texture(level.data)!, clueMap=paths.texture(level.data,[],[],undefined,forestWay,local)!;
  const after=paths.texture(level.data)!;
  expect(clueMap.image.data!.some((v,i)=>v!==before.image.data![i])).toBe(true);
  expect(after.image.data!.every((v,i)=>v===before.image.data![i])).toBe(true);
  before.dispose();clueMap.dispose();after.dispose();
});

it('leaves a half-filled trace tapering into the powder at both ends',()=>{
  const ways=route(),map=trodden(ways,ways.map(w=>w.id),bounds);
  const {geometry}=furrow([{...ways[0],faint:true}],map,bounds,level)!;
  const {rise,position}=geometry.attributes;
  let peak=0;
  for(let i=0;i<rise.count;i++) {
    peak=Math.max(peak,rise.getX(i));
    expect(position.getZ(i)).toBeGreaterThan(-20);
    expect(position.getZ(i)).toBeLessThan(0);
  }
  expect(peak).toBeGreaterThan(.035);
  expect(peak).toBeLessThan(.134);
  geometry.dispose();map.dispose();
});

it('draws every bank through 60 m even when the trails exceed the old 40k buffer',async()=>{
  const ways=Array.from({length:6},(_,i)=>({...route()[0],points:[0,80].map(z=>({x:i*3,y:0,z}))}));
  const area=new T.Box2(new T.Vector2(-2,-2),new T.Vector2(17,82));
  const map=trodden(ways,ways.map(w=>w.id),area);
  const banks=snowBanks(ways,map,area,terrainFromFn(-2,-2,1,20,85,()=>64),{x:1,y:1,z:0},{});
  await banks.ready;
  const {index,drawRange,attributes:{position,coarse}}=banks.geometry;
  const seen=new Set(index!.array.subarray(0,drawRange.count));
  expect(seen.size).toBe(position.count);
  expect(index!.count/3).toBeGreaterThan(40000);
  expect(index!.usage).toBe(T.StaticDrawUsage);
  const far=new Set<number>();
  for(const i of seen) if(coarse.getW(i)>.02 && Math.abs(coarse.getZ(i)-60)<.5) far.add(Math.round(coarse.getX(i)/3));
  expect(far.size).toBe(ways.length);
  banks.geometry.dispose();map.dispose();
});
