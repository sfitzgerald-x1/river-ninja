import * as T from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { campfires } from './campfire';
import { Forms } from './forms';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { mapleLeaves } from './leaves';
import { windAt } from '../vfx/wind';

it('leans the smoke with the shared air, not a swinging clock, even with a stationary lens',()=>{
  const field=new T.Texture(), eye=new T.Vector3(0,1,0);
  const {mesh,update}=campfires([{kind:'campfire',id:1,pos:{x:0,y:0,z:0},scale:1,seed:17,yaw:0}],field)!;
  const smoke=mesh.material.vertexShader.split('if(k<0.){')[1].split('}else{')[0];
  expect(smoke).not.toMatch(/\b(?:sin|cos)\(/);
  expect(smoke).toContain('wind');
  for(const t of [0,4,24,90,124]) {
    update(eye,t);
    const air=windAt(t);
    expect(mesh.material.uniforms.wind.value.toArray()).toEqual([air.x,air.z]);
  }
  field.dispose();mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

it('uses one bounded batch and one warm light, without rewriting the stroke buffer while stationary', () => {
  const level=makeTestLevel(), field=new T.Texture();
  expect(campfires([],field)).toBeUndefined();
  level.decor=Array.from({length:37},(_,i)=>({kind:'campfire',seed:270+i,id:i,scale:1,yaw:i,pos:{x:i*2,y:0,z:0}}));
  const {mesh,lamp,update}=campfires(level.decor,field)!;
  const camera=new T.Vector3(0,1,0);
  update(camera,0);
  expect(mesh.count).toBe(16);
  expect(mesh.geometry.attributes.stroke.count).toBeLessThan(2000);
  const version=mesh.instanceMatrix.version, initial=lamp.intensity;
  update(camera,1);
  expect(mesh.instanceMatrix.version).toBe(version);
  expect(mesh.material.uniforms.time.value).toBe(1);
  expect(lamp.intensity).not.toBe(initial);
  update(camera.set(72,1,0),1.1);
  expect(lamp.position.x).toBe(72);
  update(camera.set(300,0,0),2);
  expect(mesh.visible).toBe(false);
  const forms=new Forms(); forms.decor(level.decor[0]);
  const ring=forms.geometry();ring.computeBoundingBox();
  expect(ring.boundingBox!.min.y).toBeLessThan(0);
  expect(ring.boundingBox!.max.y).toBeLessThan(.7);
  expect(ring.boundingBox!.max.x).toBeGreaterThan(.67);
  field.dispose();mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();ring.dispose();
});

it('keeps the flare close to the terrain outside the cherry collider',()=>{
  const ground=new Heightfield(terrainFromFn(-10,-10,1,21,21,(x,z)=>.15*x+.11*z));
  const f=new Forms();
  f.cherry({kind:'blossom',pos:{x:0,y:0,z:0},scale:2,seed:310,id:0,yaw:0},.72,ground);
  const g=f.geometry(), p=g.attributes.position;
  let tallest=0, spread=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z);
    spread=Math.max(spread,r);
    if(r>.77) tallest=Math.max(tallest,p.getY(i)-ground.height(x,z));
  }
  expect(tallest).toBeLessThan(.14);
  expect(spread).toBeGreaterThan(2);
  g.dispose();
});

it('reserves the petal carpet and wind spray beside the clearing even with abundant maples',()=>{
  const level=makeTestLevel(), pos={x:0,y:0,z:0};
  level.decor=Array.from({length:45},(_,i)=>({kind:'maple',seed:i,id:i,scale:1,yaw:1,pos}));
  level.decor.push({kind:'blossom',id:91,scale:2,seed:759,yaw:0,pos});
  const {mesh,update}=mapleLeaves(level);
  update(new T.Vector3(0,2,-3),0);
  const m=new T.Matrix4();let air=0,carpet=0;
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);
    if(!m.elements[3]) continue;
    if(m.elements[1]) air++;else carpet++;
  }
  expect(air).toBe(180);
  expect(carpet).toBe(1164);
  expect(mesh.count).toBe(32*84);
  mesh.dispose();mesh.material.dispose();mesh.geometry.dispose();
});
