import { expect, it } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { gardenGrass } from './gardenGrass';
import { WalkingPaths } from './paths';
import { box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { bigTrees, rakedGravel } from '../../world/journey/palace/gardenLayouts';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { bindGarden, gardenSeasons, gardenWeight, insideGarden } from './gardenSeasons';
import * as gardenArt from './gardenBundle';
import { SnowTracks } from './snowTracks';
import { mapleLeaves } from './leaves';

const order=['summer','autumn','spring','winter'] as const;
function court() {
  const level=makeTestLevel();
  level.solids=[{id:1,tag:'temple-gatehouse',box:box3(-2,83,895,2,87,897),material:'stone'}];
  level.decor=[];level.paths=[];level.rivers=[];level.drawn=[];
  level.terrain=terrainFromFn(-65,820,1,190,100,()=>80);
  level.backdrop.snow={line:48,full:62};
  return level;
}

it('carries all four seasons to the matching quarters of the round seal',()=>{
  const field=gardenSeasons(court())!;
  const {at:[x,z],r}=plan.seal;
  for(const c of [0,1,2,3] as const) {
    const offset=(r+.5)/Math.SQRT2;
    expect(gardenWeight(field,x+(c%2===0?offset:-offset),z+(c<2?-offset:offset),c)).toBe(1);
  }
  field.texture.dispose();
});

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
    const x=field.bounds.x+(i+.5)*.5,z=field.bounds.y+(j+.5)*.5;
    const hall=x<=plan.hallCorner.x && z<=plan.hallCorner.z;
    if((hall||!j||!i||j===height-1||i===width-1) && data[k+3]!==255) errors++;
  }
  expect(errors).toBe(0);
  for(const [x,z] of [[44,832],[-58,860],[113,843],[0,899],[-29,852.99],[-35,849]]) {
    expect(insideGarden(x,z)).toBe(false);
    expect(gardenWeight(field,x,z,3)).toBe(1);
  }
  expect(insideGarden(-35,854,1.5)).toBe(false);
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

it('keeps all four groves on their side of the blend, including the den and the wall pines',()=>{
  const field=gardenSeasons(court())!,trees=bigTrees();
  const misplaced:string[]=[];
  for(const c of [0,1,2,3] as const) {
    const s=order[c];
    expect(gardenWeight(field,...plan.seasons[s],c)).toBe(1);
    const grove=trees.filter(t=>t.season===s);
    expect(grove.length).toBeGreaterThan(0);
    for(const {x,z} of grove) {
      const w=gardenWeight(field,x,z,c);
      if(w<=.5) misplaced.push(`${s} at ${x},${z}: ${w}`);
    }
  }
  expect(misplaced).toEqual([]);
  expect(gardenWeight(field,plan.shallow.x,plan.shallow.z,2)).toBe(1);
  expect(gardenWeight(field,plan.lake.x,plan.lake.z,3)).toBe(1);
  for(const [x,z] of plan.stream.line) if(insideGarden(x,z,1.5)) expect(gardenWeight(field,x,z,3)).toBe(0);
  const {outline,rocks}=rakedGravel();
  const samples=[...outline];
  for(const {x0,x1,z0,z1} of rocks) samples.push([x0,z0],[x0,z1],[x1,z0],[x1,z1]);
  expect(Math.min(...samples.map(([x,z])=>gardenWeight(field,x,z,3)))).toBeGreaterThan(.65);
});

it('continues the seal axes to both walls and splits the two banks at the river',()=>{
  const field=gardenSeasons(court())!,{border,seal:{at:[cx,cz]}}=plan;
  for(const z of [839,850,858,875,885,895]) {
    const spring=z>cz;
    expect(gardenWeight(field,cx-3,z,spring?3:1)).toBe(1);
    expect(gardenWeight(field,cx+3,z,spring?2:0)).toBe(1);
    expect(gardenWeight(field,cx,z,spring?2:0)).toBeCloseTo(.5,2);
  }
  const west=plan.hallCorner.x,lip=plan.gravel.z0-2.5;
  for(let i=0;i<=52;i++) {
    const x=T.MathUtils.lerp(west,cx-plan.seal.r,i/52),z=T.MathUtils.lerp(lip,cz,i/52);
    expect(gardenWeight(field,x,z,3)).toBeCloseTo(.5,2);
    if(insideGarden(x,z-3,1.5)) expect(gardenWeight(field,x,z-3,1)).toBe(1);
    expect(gardenWeight(field,x,z+3,3)).toBe(1);
  }
  for(let i=1;i<border.line.length;i++) {
    const [a,b]=border.line[i-1],[u,v]=border.line[i];
    for(let j=0;j<=10;j++) {
      const x=T.MathUtils.lerp(a,u,j/10),z=T.MathUtils.lerp(b,v,j/10);
      expect(gardenWeight(field,x,z-border.wide/2,0)).toBeGreaterThan(.98);
      expect(gardenWeight(field,x,z+border.wide/2,2)).toBeGreaterThan(.98);
      expect(gardenWeight(field,x,z,2)).toBeCloseTo(.5,1);
    }
  }
  field.texture.dispose();
});

it('gives each fight its door and four metres of clear ground in its own colour',()=>{
  const field=gardenSeasons(court())!,{doors,berserkerGate,tower,lake}=plan;
  const {x,z}=berserkerGate;
  for(let out=0;out<=4;out+=.5) for(let across=-doors.half;across<=doors.half;across+=.5) {
    for(const {group,at:[u,v],into} of doors.places) {
      const [dx,dz]=into==='+x'?[out,across]:[across,out];
      expect(gardenWeight(field,u+dx,v+dz,group===2?0:group===3?1:3)).toBeGreaterThan(.65);
    }
    expect(gardenWeight(field,x-out,z+across,2)).toBeGreaterThan(.65);
  }
  const [sx,sz]=doors.places.find(p=>p.group===2)!.at;
  expect(gardenWeight(field,sx,sz-.5,3)).toBe(1);
  expect(gardenWeight(field,x+.5,z,3)).toBe(1);
  for(let u=91;u<=107;u++) for(let v=z-4;v<=z+4;v++) expect(gardenWeight(field,u,v,2)).toBe(1);
  for(const {rect:{x0,x1,z0,z1}} of plan.tiers.decks) for(const u of [x0,x1]) for(const v of [z0,z1])
    expect(gardenWeight(field,u,v,2)).toBe(1);
  for(let i=0;i<180;i++) {
    const a=Math.PI*i/90,dx=Math.cos(a),dz=Math.sin(a);
    expect(gardenWeight(field,tower.at[0]+tower.ring*dx,tower.at[1]+tower.ring*dz,0)).toBe(1);
    expect(gardenWeight(field,lake.x+lake.rx*dx,lake.z+lake.rz*dz,3)).toBeGreaterThan(.65);
  }
  expect(gardenWeight(field,...plan.pagoda,1)).toBe(1);
  expect(gardenWeight(field,-35,855,1)).toBe(1);
  for(let x=-35;x<=-27;x+=.25) expect(gardenWeight(field,x,854.5,1)).toBeGreaterThan(.5);
  field.texture.dispose();
});

it('gives ground contacts the same half-texel filtered winter threshold, leaving the snow outside intact',()=>{
  const level=court(),field=gardenSeasons(level)!,{texture,bounds}=field;
  const tracks=new SnowTracks(level,new T.Scene(),undefined,undefined,[],[],field,gardenArt);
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
    // Compare at the renderer's precision near the .45 snow threshold.
    expect(tracks.snowOnSurface(x,80,z)).toBe(Math.fround(alpha)>=Math.fround(.45));
    if(alpha>0 && alpha<1) slope+=.25;
  }
  expect(slope).toBeGreaterThan(4);expect(slope).toBeLessThanOrEqual(6);
});

it('keeps grass inside the walls and off the paving, ice, shallows, stream and gatehouse',()=>{
  const level=court(),field=gardenSeasons(level)!;
  const grass=gardenGrass(field,new Heightfield(level.terrain),new WalkingPaths([]));
  const p=grass.getAttribute('position');
  const paths=gardenPaths(),gate=plan.berserkerGate;
  const points=plan.stream.line.map(([x,z])=>new T.Vector3(x,0,z));
  const stream=points.slice(1).map((p,i)=>new T.Line3(points[i],p));
  const tip=new T.Vector3(),near=new T.Vector3();
  let outside=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i);
    if(!insideGarden(x,z)) outside++;
    if(x>=gate.x && x<=gate.back && z>=gate.front.z0 && z<=gate.front.z1) outside++;
    tip.set(x,0,z);
    for(const segment of stream) if(segment.closestPointToPoint(tip,true,near).distanceTo(tip)<plan.stream.wide/2) outside++;
    for(const path of paths) for(const q of path.points)
      if((q[0]-x)**2+(q[1]-z)**2<path.width**2/4) outside++;
    for(const lake of [plan.lake,plan.shallow,plan.stream.basin]) if(Math.hypot((x-lake.x)/lake.rx,(z-lake.z)/lake.rz)<1) outside++;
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
  const leaves=mapleLeaves(level,undefined,undefined,field,gardenArt);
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
