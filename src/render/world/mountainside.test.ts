import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { WalkingPaths } from './paths';
import { looseSlope, mountainside, woodsOn } from './mountainside';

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

it('keeps the three hillside studies in one static ink family, clear of the way and within the all-visible budget',()=>{
  const level=buildJourney(1),ground=new Heightfield(level.terrain),paths=new WalkingPaths(level.paths,level.solids);
  const removed=level.decor.filter(looseSlope);
  expect(removed.length).toBeGreaterThan(0);
  expect(removed.every(d=>d.tag==='slope' && (d.kind==='maple'||d.kind==='bamboo'))).toBe(true);
  const before=[level.solids.length,level.decor.length,level.zones.length];
  const stands=mountainside(level,ground,paths);
  expect([level.solids.length,level.decor.length,level.zones.length]).toEqual(before);
  expect(new Set(stands.map(m=>m.material)).size).toBe(1);
  let triangles=0,roots=0;
  const violations:string[]=[];
  const regions=new Set<string>();
  for(const mesh of stands) {
    expect(mesh).not.toBeInstanceOf(T.InstancedMesh);
    expect(mesh.frustumCulled).toBe(true);
    expect(mesh.material.depthWrite).toBe(true);
    expect(mesh.material.transparent).toBe(false);
    const g=mesh.geometry,p=g.attributes.position,uv=g.attributes.uv;
    triangles+=g.index!.count/3;
    g.computeBoundingBox();
    const span=g.boundingBox!.getSize(new T.Vector3());
    expect(Math.max(span.x,span.z)).toBeLessThan(64);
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
      const start=z<-300,autumn=z>0,y=ground.height(x,z);
      regions.add(start?'bamboo':autumn?'autumn':'sakura');
      if(y<(start?23:autumn?60:16)-.001 || (y<(autumn?80:38)-.001 && ground.slopeDeg(x,z)<51.99))
        violations.push(`lower shelf ${x},${z}`);
    }
    g.dispose();
  }
  expect(regions.size).toBe(3);
  expect(violations).toEqual([]);
  expect(roots).toBeGreaterThan(0);
  expect(triangles).toBeLessThanOrEqual(100_000);
  expect(stands.length).toBeLessThanOrEqual(20);
  const ink=stands[0].material as T.MeshLambertMaterial;
  const release=vi.fn();ink.map!.addEventListener('dispose',release);ink.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(mountainside({...level,paths:[]},ground,paths)).toHaveLength(0);
  console.log({triangles,roots,batches:stands.length,replaced:removed.length});
},120_000);
