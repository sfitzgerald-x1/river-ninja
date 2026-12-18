import { expect,it } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { Grove } from './grove';
import { Range, ViewPlanes } from './range';

it('culls the same spheres as the WebGL view frustum',()=>{
  const camera=new T.PerspectiveCamera(67,16/9,.05,470);
  const m=new T.Matrix4(), sphere=new T.Sphere(), expected=new T.Frustum(), view=new ViewPlanes();
  for(let k=0;k<6;k++) {
    camera.position.set(52*k,13*k,-120);
    camera.lookAt(-34,15,40*k);camera.updateMatrixWorld();
    m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    expected.setFromProjectionMatrix(m);view.setFromProjectionMatrix(m);
    for(let i=0;i<220;i++) {
      sphere.center.set(147*Math.cos(i*6),i-80,3*i-170);sphere.radius=i%20;
      expect(view.intersectsSphere(sphere)).toBe(expected.intersectsSphere(sphere));
    }
  }
});

it('repicks at four metres or a tile boundary, including negative coordinates and slack',()=>{
  const range=new Range<number>(64);
  for(let i=-300;i<=300;i++) range.add(i,i,0);
  const buffer=range.nearby;
  const eye=new T.Vector3(-.01,0,0);
  expect(range.pick(eye)).toBe(true);
  expect(range.pick(eye.setX(.01))).toBe(true);
  expect(range.pick(eye.setX(4))).toBe(false);
  expect(buffer.slice(0,range.count)).toContain(68);
  expect(range.pick(eye.setX(4.02))).toBe(true);
  for(let i=0;i<=240;i++) {
    eye.set(259*Math.sin(i*.22),9,41*Math.cos(i*.43));range.pick(eye);
    const picked=new Set(buffer.slice(0,range.count));
    for(let x=-300;x<=300;x++) if((x-eye.x)**2+eye.z**2<=64**2&&!picked.has(x)) throw Error(`lost ${x}`);
    expect(range.count).toBeLessThan(260);
    expect(range.nearby).toBe(buffer);
  }
});

it('retains a far ridge of scenery-only pines across the Journey handoff',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];
  level.chunks=[{id:'ridge',leg:2,bounds:box3(-300,0,-30,300,42,30)}];
  level.decor=[{kind:'pine',id:1,yaw:0,scale:1,pos:{x:-200,y:0,z:0},seed:3,leg:2}];
  const grove=new Grove(level);
  for(const [x,expected] of [[-11,[0,1,0]],[1,[0,0,1]],[-50,[0,1,0]]] as const) {
    grove.update(new T.Vector3(x,0,0));
    expect(grove.meshes.map(m=>m.count)).toEqual(expected);
  }
});

it('restores distant crowns in survey mode without losing frustum or ground-range culling',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];level.decor=[];
  for(const [i,z] of [0,100,-1500].entries()) {
    level.decor.push({kind:i?'bamboo':'pine',tag:i?undefined:'cedar',id:i,yaw:0,scale:1,pos:{x:0,y:0,z},seed:i});
    if(!i) level.solids.push({id:i,tag:'trunk',material:'wood',box:box3(-.3,-.2,z-.3,.3,6,z+.3)});
  }
  const grove=new Grove(level),cam=new T.PerspectiveCamera(50,16/9,.1,4000);
  const counts=()=>{
    grove.update(cam);
    return grove.meshes.filter(m=>m.name.endsWith('-horizon')).map(m=>m.count);
  };
  cam.position.set(0,420,-520);cam.lookAt(0,30,0);
  expect(counts()).toEqual([1,1]);
  cam.position.y=20;cam.lookAt(0,30,0);
  expect(counts()).toEqual([0,0]);
  cam.userData.overview=true;
  expect(counts()).toEqual([1,1]);
  cam.userData.overview=false;
  expect(counts()).toEqual([0,0]);
});

it('keeps one cedar crown at 190 m, shares draws across tiles, and clears stale rows on a teleport',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];level.decor=[];
  level.chunks=[{id:'road',leg:2,bounds:box3(-500,0,-30,1300,42,30)}];
  for(const [i,x] of [-191,-190,-2,19,72,210,1200].entries()) {
    level.decor.push({kind:'pine',tag:'cedar',id:i,yaw:0,scale:1,pos:{x,y:0,z:0},seed:i,leg:2});
    level.solids.push({id:i,tag:'trunk',material:'wood',box:box3(x-.3,-.2,-.3,x+.3,6,.3),leg:2});
  }
  const grove=new Grove(level),eye=new T.Vector3();
  const counts=()=>grove.meshes.map(m=>m.count);
  grove.update(eye);
  expect(counts()).toEqual([2,2,2]);
  grove.update(eye.setX(1200));expect(counts()).toEqual([1,0,0]);
  grove.update(eye.setX(0));expect(counts()).toEqual([2,2,2]);
  expect(grove.meshes[2].geometry.index!.count/3).toBeLessThanOrEqual(24);
});
