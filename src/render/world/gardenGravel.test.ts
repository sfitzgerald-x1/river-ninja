import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { rakedGravel } from '../../world/journey/palace/gardenLayouts';
import { gravelAt, gravelBed, gravelCurb } from './gardenGravel';
import { dressGarden } from './keepersWash';
import * as gardenArt from './gardenBundle';
import { SnowTracks } from './snowTracks';

const {outline,rocks}=rakedGravel();
const [x,z]=outline[0];
const cx=(rocks[0].x0+rocks[0].x1)/2,cz=(rocks[0].z0+rocks[0].z1)/2;

it('moves ripple islands, inset and curb together; the grooves stay behind the moving stones',()=>{
  const dx=33,dz=-21;
  const a=gravelBed({outline,rocks}),b=gravelBed({outline:outline.map(([u,v])=>[u+dx,v+dz]),
    rocks:rocks.map(q=>({...q,x0:q.x0+dx,z0:q.z0+dz,x1:q.x1+dx,z1:q.z1+dz}))});
  const {rakeBed:{value:map},rakeBounds:{value:r}}=a.wash();
  const moved=b.wash().rakeBed.value;
  expect(map.format).toBe(T.RGFormat);
  expect(map.generateMipmaps).toBe(true);
  const {data,width,height}=map.image;
  expect(data!.byteLength).toBe(512*512*2);
  let miss=0,contrast=0,inner=0;
  for(let j=1;j<height;j+=5) for(let i=1;i<width;i+=5) {
    const u=r.x+r.z*(i+.5)/width,v=r.y+r.w*(j+.5)/height,k=(j*width+i)*2;
    const inside=gravelAt(u,v);
    if(inside!==b.contains(u+dx,v+dz)||inside!==(data![k]>=128)) miss++;
    if(inside) {inner++;contrast+=Math.abs(data![k+1]-128);}
    if(Math.abs(data![k+1]-moved.image.data![k+1])>1) miss++;
  }
  expect(miss).toBe(0);
  expect(inner).toBeGreaterThan(6000);
  expect(contrast/inner).toBeGreaterThan(25);
  for(const q of rocks) {
    const u=(q.x0+q.x1)/2,v=(q.z0+q.z1)/2;
    expect(gravelAt(u,v)).toBe(true);
    const at=Math.floor((u-r.x)*width/r.z)+width*Math.floor((v-r.y)*height/r.w);
    expect(data![2*at]).toBeGreaterThan(235); // moss at the foot, not bare gravel
  }
  // Across the northern flank of each island, a northbound ray cuts at
  // least four ridges in 1.4 m. The parallel background would cut only one.
  for(const group of new Set(rocks.map(q=>q.group))) {
    const top=rocks.filter(q=>q.group===group).sort((a,b)=>b.z1-a.z1)[0];
    const col=Math.floor(((top.x0+top.x1)*.5-r.x)*width/r.z);
    const start=Math.floor((top.z1+.4-r.y)*height/r.w);
    let low=false,n=0;
    for(let j=start;j<start+1.4*height/r.w;j++) {
      const value=data![2*(j*width+col)+1];
      if(value<95) low=true;
      if(low&&value>160) {n++;low=false;}
    }
    expect(n).toBeGreaterThanOrEqual(4);
  }
  expect(gravelAt(x,z+.1,.15)).toBe(true);
  map.dispose();moved.dispose();
});

it('mitres the low edging on the heightfield and shows its top face from above',()=>{
  const ground=new Heightfield(terrainFromFn(x-40,z-50,1,90,80,(u,v)=>73+.06*(u-x)-.1*(v-z)));
  const g=gravelCurb(ground),p=g.attributes.position;
  expect(g.index!.count/3).toBeLessThan(4500);
  for(let i=0;i<p.count;i++) {
    const h=p.getY(i)-ground.height(p.getX(i),p.getZ(i));
    if(h<-.121||h>.14) throw Error('curb out of height band');
  }
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial());
  for(let i=1;i<outline.length;i++) {
    const [a,b]=outline[i-1],[c,d]=outline[i],u=a+.25*(c-a),v=b+.25*(d-b);
    const ray=new T.Raycaster(new T.Vector3(u,ground.height(u,v)+1,v),new T.Vector3(0,-1,0));
    const hit=ray.intersectObject(mesh)[0];
    expect(hit?.distance).toBeLessThan(.91);
  }
  mesh.material.dispose();g.dispose();
});

it('shares one ring for gravel soles, furrows and untouched snow without crossing the curb',()=>{
  const l=makeTestLevel();l.rivers=[];l.drawn=[];
  l.terrain=terrainFromFn(x-40,z-50,1,90,80,()=>68);l.backdrop.snow={line:48,full:62};
  l.solids=[{id:1,tag:'garden-set-rock',material:'rock',box:box3(cx-.5,67.4,cz-.5,cx+.5,69,cz+.5)}];
  const scene=new T.Scene(),tracks=new SnowTracks(l,scene,undefined,undefined,[],[],undefined,gardenArt),g=tracks.mesh.geometry;
  const eye={x,y:70,z}, step=(id:number,v:number,anim='walk')=>{
    const pos={x,y:68,z:v};
    scene.userData.snowContacts=new Map([[id,[{...pos,yaw:0,side:1}]]]);
    tracks.update(eye,id,1/60,[{id,kind:id===1?'player':'ninja',grounded:true,pos,hp:1,anim,animProgress:.5,yaw:0} as CharacterView]);
  };
  step(1,z-2);step(2,z-2);step(3,z-2,'slide');step(4,z-2,'dodge');step(5,z-.1);step(6,z+2);
  expect(g.instanceCount).toBe(5);
  expect(Array.from({length:5},(_,i)=>g.attributes.pressure.getW(i))).toEqual([2,2,3,3,0]);
  scene.userData.gravelReset=1;
  tracks.update(eye,7,1/60,[]);
  // (the four in the gravel are gone, and the ring has closed up: what is left is the print in the snow)
  expect(g.instanceCount).toBe(1);
  expect(g.attributes.pressure.getW(0)).toBe(0);
  expect(g.attributes.pressure.getZ(0)).not.toBe(0);
  tracks.update(eye,60,1/60,[]);
  expect(tracks.mesh.visible).toBe(false);
});

it('suppresses snow stamps on gravel only with live set rocks; stone caps still catch snow',()=>{
  const l=makeTestLevel();l.solids=[];l.rivers=[];l.drawn=[];
  l.terrain=terrainFromFn(x-40,z-50,1,90,80,()=>68);l.backdrop.snow={line:48,full:62};
  const ground=new T.ShaderMaterial(),forms=new T.ShaderMaterial();
  dressGarden(l,ground,forms);
  expect(ground.uniforms.rakeBed).toBeUndefined();ground.uniforms.gardenPaving.value.dispose();
  const tracks=()=>new SnowTracks(l,new T.Scene(),undefined,undefined,[],[],undefined,gardenArt);
  const before=tracks();expect(before.snowOnSurface(x,68,z-1)).toBe(true);
  l.solids.push({id:1,tag:'garden-set-rock',material:'rock',box:box3(cx-.5,67.4,cz-.5,cx+.5,69,cz+.5)});
  dressGarden(l,ground,forms);
  expect(ground.uniforms.rakeBed.value).toBeInstanceOf(T.DataTexture);
  expect(forms.uniforms.rakeBed).toBeUndefined();
  const after=tracks();
  expect(after.snowOnSurface(x,68,z-1)).toBe(false);
  expect(after.snowOnSurface(x,68,z+2)).toBe(true);
  expect(after.snowOnSurface(cx,69,cz)).toBe(true);
  ground.uniforms.rakeBed.value.dispose();ground.uniforms.gardenPaving.value.dispose();ground.dispose();forms.dispose();
});
