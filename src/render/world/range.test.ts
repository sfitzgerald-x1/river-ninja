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

it('keeps close cover through 42 m, well past the old edge in the far pass, and culls after 128 m',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];level.paths=[];
  level.decor=[{kind:'grass',tag:'sasa',id:1,yaw:0,scale:1,pos:{x:0,y:0,z:0},seed:1}];
  const grove=new Grove(level), eye=new T.Vector3();
  for(const [d,near,far] of [[42,1,0],[43,0,1],[65,0,1],[110,0,1],[128,0,1],[129,0,0]]) {
    grove.update(eye.setX(d));
    expect(grove.meshes.map(m=>m.count)).toEqual([near,far]);
  }
  const material=grove.meshes[1].material as T.MeshLambertMaterial;
  const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}};
  material.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
  expect(shader.uniforms.groveFar.value).toBe(128);
  expect(shader.uniforms.coverPressure).toBeDefined();
  expect(shader.vertexShader).toContain('smoothstep(0.85*radius,radius,d)');
  expect(material.transparent).toBe(false);
  for(const m of grove.meshes) {m.geometry.dispose();m.dispose();}
  material.dispose();
});

it('retains a far ridge of scenery-only pines across the Journey handoff',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];
  level.chunks=[{id:'ridge',leg:2,bounds:box3(-300,0,-30,300,42,30)}];
  level.decor=[{kind:'pine',id:1,yaw:0,scale:1,pos:{x:-285,y:0,z:0},seed:3,leg:2}];
  const grove=new Grove(level);
  for(const [x,expected] of [[-50,[0,1,0]],[-20,[0,1,1]],[1,[0,0,1]],[-50,[0,1,0]]] as const) {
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
  const counts=(survey:boolean)=>{
    grove.update(cam);
    expect(grove.fade.survey.value).toBe(survey);
    return grove.meshes.filter(m=>m.name.endsWith('-horizon')).map(m=>m.count);
  };
  cam.position.set(0,420,-520);cam.lookAt(0,30,0);
  expect(counts(true)).toEqual([1,1]);
  // A jump over the raised forecourt must not start a full-map survey.
  for(const y of [94.5,101.4,94.5,115,20]) {
    cam.position.y=y;cam.lookAt(0,30,0);
    expect(counts(false)).toEqual([0,0]);
  }
  cam.userData.overview=true;
  expect(counts(true)).toEqual([1,1]);
  cam.userData.overview=false;
  expect(counts(false)).toEqual([0,0]);
});

it('overlaps cedar detail and silhouette only across the fade band, shares draws across tiles, and clears stale rows on a teleport',()=>{
  const level=makeTestLevel();
  level.zones=[];level.solids=[];level.decor=[];
  level.chunks=[{id:'road',leg:2,bounds:box3(-500,0,-30,1300,42,30)}];
  for(const [i,x] of [-286,-285,-2,19,72,310,1200].entries()) {
    level.decor.push({kind:'pine',tag:'cedar',id:i,yaw:0,scale:1,pos:{x,y:0,z:0},seed:i,leg:2});
    level.solids.push({id:i,tag:'trunk',material:'wood',box:box3(x-.3,-.2,-.3,x+.3,6,.3),leg:2});
  }
  const grove=new Grove(level),eye=new T.Vector3();
  const counts=()=>grove.meshes.map(m=>m.count);
  grove.update(eye);
  expect(counts()).toEqual([2,2,3]);
  grove.update(eye.setX(1200));expect(counts()).toEqual([1,0,0]);
  grove.update(eye.setX(0));expect(counts()).toEqual([2,2,3]);
  expect(grove.meshes[2].geometry.index!.count/3).toBeLessThanOrEqual(24);
});
