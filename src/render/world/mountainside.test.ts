import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { WalkingPaths } from './paths';
import { hillsideCull, looseSlope, mountainside, woodsOn } from './mountainside';

it('keeps the old hills on phones and lets the public meter compare either picture',()=>{
  let saved:string|null=null;
  const visit=()=>({getItem:()=>saved,setItem:(_:string,v:string)=>{saved=v;},removeItem:()=>{saved=null;}});
  expect(woodsOn('',true,visit)).toBe(false);
  expect(woodsOn('',false,visit)).toBe(true);
  expect(woodsOn('?stats=1&woods=1',true,visit)).toBe(true);
  expect(woodsOn('',true,visit)).toBe(true);
  expect(woodsOn('?woods=0',false,visit)).toBe(false);
  expect(woodsOn('',false,visit)).toBe(false);
  expect(woodsOn('?woods=auto',false,visit)).toBe(true);
  expect(woodsOn('',true,visit)).toBe(false);
  expect(woodsOn('?woods=1',true,()=>{throw Error();})).toBe(true);
});

it('keeps the hillsides clear of the road and within one shared budget even where reaches overlap',()=>{
  const level=buildJourney(1),ground=new Heightfield(level.terrain),paths=new WalkingPaths(level.paths,level.solids);
  const removed=level.decor.filter(looseSlope);
  expect(removed.length).toBeGreaterThan(0);
  expect(removed.every(d=>d.tag==='slope' && (d.kind==='maple'||d.kind==='bamboo'))).toBe(true);
  const before=[level.solids.length,level.decor.length,level.zones.length];
  const stands=mountainside(level,ground,paths);
  expect([level.solids.length,level.decor.length,level.zones.length]).toEqual(before);
  expect(new Set(stands.map(m=>m.material)).size).toBe(1);
  let triangles=0,roots=0,waterfall=0,upperMaples=0;
  const violations:string[]=[];
  const regions=new Set<string>();
  const trunks=level.solids.filter(s=>s.tag==='trunk');
  for(const mesh of stands) {
    expect(mesh).not.toBeInstanceOf(T.InstancedMesh);
    expect(mesh.frustumCulled).toBe(true);
    expect(mesh.material.depthWrite).toBe(true);
    expect(mesh.material.transparent).toBe(false);
    const g=mesh.geometry,p=g.attributes.position,uv=g.attributes.uv;
    triangles+=g.index!.count/3;
    g.computeBoundingBox();
    const span=g.boundingBox!.getSize(new T.Vector3());
    expect(Math.max(span.x,span.z)).toBeLessThan(90);
    for(let i=0;i<p.count;i++) {
      // The six timber vertices live in the atlas gutter. Check all of
      // them including tips, not just the origin of each three-sided stem.
      if(uv.getX(i)>.1)continue;
      let x=0,z=0;
      for(let j=i;j<i+6;j++) {
        const u=p.getX(j),v=p.getZ(j);
        if(paths.overlaps(u,v,4))violations.push(`path ${u},${v}`);
        if((j-i)%2===0) {
          if(p.getY(j)>ground.height(u,v)-.1)violations.push(`exposed foot ${u},${v}`);
          x+=u/3;z+=v/3;
        }
      }
      i+=5;
      roots++;
      const y=ground.height(x,z);
      if(x>-119&&x<-76&&z>-92&&z<-28&&y>48)waterfall++;
      if(x>125&&z>287&&z<383&&y>91)upperMaples++;
      regions.add(z<-320?'bamboo':z<0?'sakura':z<560?'autumn':'snow');
      for(const {bounds:{min,max}} of level.forts) {
        if(x>min.x-8&&x<max.x+8&&z>min.z-8&&z<max.z+8)violations.push(`fort ${x},${z}`);
      }
      if(trunks.some(({box:{min,max}})=>x>min.x-1.9&&x<max.x+1.9&&z>min.z-1.9&&z<max.z+1.9))
        violations.push(`trunk ${x},${z}`);
      const high=z<0?38:z<250?55:z<530?65:88;
      const low=x<0&&z>278&&z<392?66:x>78&&z>-160&&z<-110?26:x<-40&&z>-192&&z<-160?19:
        z<0?16:z<280?36:z<530?60:74;
      if(y<low-.001 || (y<high-.001 && ground.slopeDeg(x,z)<51.99))
        violations.push(`lower shelf ${x},${z}`);
    }
    g.dispose();
  }
  expect(regions.size).toBe(4);
  expect(violations).toEqual([]);
  // Count the upper shoulders, not the much denser woods on the valley floor.
  expect(waterfall).toBeGreaterThan(50);
  expect(upperMaples).toBeGreaterThan(60);
  // The camera can be anywhere, facing any direction. Project expanded
  // bounds onto the valley axis: the maximum occurs where a stand enters.
  // No credit here for frustum, altitude, lateral distance or hidden hills.
  const spans=stands.map(({geometry:g})=>({lo:g.boundingBox!.min.z-hillsideCull,
    hi:g.boundingBox!.max.z+hillsideCull,tri:g.index!.count/3}));
  let peak=0,draws=0;
  for(const {lo:z} of spans) {
    const active=spans.filter(s=>z>=s.lo&&z<=s.hi);
    peak=Math.max(peak,active.reduce((sum,s)=>sum+s.tri,0));
    draws=Math.max(draws,active.length);
  }
  expect(peak).toBeLessThanOrEqual(100_000);
  expect(draws).toBeLessThanOrEqual(20);
  expect(triangles).toBeLessThanOrEqual(300_000);
  const ink=stands[0].material as T.MeshLambertMaterial;
  const release=vi.fn();ink.map!.addEventListener('dispose',release);ink.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(mountainside({...level,paths:[]},ground,paths)).toHaveLength(0);
  console.log({triangles,peak,draws,roots,batches:stands.length,replaced:removed.length});
},120_000);
