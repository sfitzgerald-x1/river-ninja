import { expect, it } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { gardenGrass } from './gardenGrass';
import { WalkingPaths } from './paths';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { bindGarden, gardenSeasons, gardenWeight } from './gardenSeasons';
import { SnowTracks } from './snowTracks';
import { mapleLeaves } from './leaves';

const order=['summer','autumn','spring','winter'] as const;
function court() {
  const level=makeTestLevel();
  level.solids=[{id:1,tag:'temple-gatehouse',box:box3(-2,83,895,2,87,897),material:'stone'}];
  level.decor=[];level.paths=[];level.rivers=[];level.drawn=[];
  level.terrain=terrainFromFn(-40,820,1,120,100,()=>80);
  level.backdrop.snow={line:48,full:62};
  return level;
}

it('allocates nothing for the old court; both washes borrow one clamped field only with the new gatehouse',()=>{
  const level=court(),field=gardenSeasons(level)!,a=new T.ShaderMaterial(),b=new T.ShaderMaterial();
  level.solids=[];
  expect(gardenSeasons(level)).toBeUndefined();
  bindGarden(a,undefined);expect(a.defines.GARDEN_SEASONS).toBeUndefined();
  bindGarden(a,field);bindGarden(b,field);
  expect(a.uniforms.gardenMap.value).toBe(b.uniforms.gardenMap.value);
  expect(field.texture.magFilter).toBe(T.LinearFilter);
  const {width,height}=field.texture.image,data=field.texture.image.data!;
  let errors=0;
  for(let j=0;j<height;j++) for(let i=0;i<width;i++) {
    const k=4*(i+j*width);
    if(data[k]+data[k+1]+data[k+2]+data[k+3]!==255) errors++;
    if((!j||!i||j===height-1||i===width-1) && data[k+3]!==255) errors++;
  }
  expect(errors).toBe(0);
  for(const [x,z] of [[44,832],[-29,860],[62,843],[0,899]]) expect(gardenWeight(field,x,z,3)).toBe(1);
});

it('only stamps the garden terrain and keeps open moss between mip-filtered strokes',()=>{
  const soil=new T.ShaderMaterial({defines:{TERRAIN:1}}),roof=new T.ShaderMaterial({defines:{WELDED:1}});
  bindGarden(soil,undefined);
  expect(soil.uniforms.gardenStrokes).toBeUndefined();
  const field=gardenSeasons(court())!;
  bindGarden(soil,field);bindGarden(roof,field);
  expect(roof.uniforms.gardenStrokes).toBeUndefined();
  const map=soil.uniforms.gardenStrokes.value as T.DataTexture;
  expect(map.format).toBe(T.RedFormat);
  expect(map.generateMipmaps).toBe(true);
  expect(map.minFilter).toBe(T.LinearMipmapLinearFilter);
  expect(map.wrapS).toBe(T.RepeatWrapping);expect(map.wrapT).toBe(T.RepeatWrapping);
  const pixels=map.image.data!;
  let covered=0;
  for(let i=0;i<pixels.length;i++) if(pixels[i]>32) covered++;
  expect(covered/pixels.length).toBeGreaterThan(.06);
  expect(covered/pixels.length).toBeLessThan(.25);
  map.dispose();field.texture.dispose();soil.dispose();roof.dispose();
});

it('keeps every planted tree in its season, including the eastmost winter pine',()=>{
  const field=gardenSeasons(court())!;
  for(const c of [0,1,2,3] as const) {
    const s=order[c];
    expect(gardenWeight(field,...plan.seasons[s],c)).toBe(1);
    for(const [x,z] of plan.trees[s]) expect(gardenWeight(field,x,z,c),`${s} at ${x},${z}`).toBeGreaterThan(.5);
  }
  expect(gardenWeight(field,plan.shallow.x,plan.shallow.z,3)).toBe(0);
  expect(gardenWeight(field,plan.lake.x,plan.lake.z,3)).toBe(1);
});

it('gives ground contacts the same half-texel filtered winter threshold, leaving the snow outside intact',()=>{
  const level=court(),field=gardenSeasons(level)!,{texture,bounds}=field;
  const tracks=new SnowTracks(level,new T.Scene(),undefined,undefined,[],[],field);
  for(const s of order) {
    const [x,z]=plan.seasons[s];
    expect(tracks.snowOnSurface(x,80,z)).toBe(s==='winter');
  }
  expect(tracks.snowOnSurface(32,80,829)).toBe(true);
  const {width,height}=texture.image,data=texture.image.data!;
  let slope=0;
  for(let z=850.125;z<879;z+=.25) {
    const x=-9.875,u=(x-bounds.x)*bounds.z*width-.5,v=(z-bounds.y)*bounds.w*height-.5;
    const i=Math.floor(u),j=Math.floor(v),k=(i+j*width)*4+3;
    const row=(k:number)=>T.MathUtils.lerp(data[k],data[k+4],u-i);
    const alpha=T.MathUtils.lerp(row(k),row(k+width*4),v-j)/255;
    expect(gardenWeight(field,x,z,3)).toBeCloseTo(alpha,6);
    expect(tracks.snowOnSurface(x,80,z)).toBe(alpha>=.45);
    if(alpha>0 && alpha<1) slope+=.25;
  }
  expect(slope).toBeGreaterThan(8);expect(slope).toBeLessThan(12);
});

it('keeps every grass blade inside the walls, clear of the paving, ice and shallows',()=>{
  const level=court(),field=gardenSeasons(level)!;
  const grass=gardenGrass(field,new Heightfield(level.terrain),new WalkingPaths([]));
  const p=grass.getAttribute('position'),b=plan.bounds;
  const paths=gardenPaths();
  let outside=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i);
    if(x<=b.x0 || x>=b.x1 || z<=b.z0 || z>=b.z1) outside++;
    for(const path of paths) for(const q of path.points)
      if((q[0]-x)**2+(q[1]-z)**2<path.width**2/4) outside++;
    for(const lake of [plan.lake,plan.shallow]) if(Math.hypot((x-lake.x)/lake.rx,(z-lake.z)/lake.rz)<1) outside++;
  }
  expect(p.count).toBeGreaterThan(0);
  expect(outside).toBe(0);
  grass.dispose();field.texture.dispose();
});

it('sheds maple leaves and petals while summer litter stays grounded in the same draw',()=>{
  const level=court(),field=gardenSeasons(level)!;
  for(const s of order) {
    const [x,z]=plan.seasons[s];
    level.solids.push({id:level.solids.length+1,tag:`garden-tree-${s}`,material:'wood',box:box3(x-.3,80,z-.3,x+.3,82.2,z+.3)});
  }
  const leaves=mapleLeaves(level,undefined,undefined,field);
  for(const s of order) {
    const [x,z]=plan.seasons[s];
    leaves.update(new T.Vector3(x,82,z),1);
    const {count,instanceMatrix:{array}}=leaves.mesh;
    if(s==='winter') {expect(count).toBe(0);continue;}
    if(s==='summer') {
      expect(count).toBeGreaterThan(0);
      for(let i=0;i<count;i++) expect([array[i*16+3],array[i*16+1]]).toEqual([2,0]);
      continue;
    }
    expect(count).toBeGreaterThan(24);
    for(let i=0;i<count;i++) expect(array[i*16+3]).toBe(s==='spring'?1:0);
  }
});
