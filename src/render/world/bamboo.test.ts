import * as T from 'three';
import {expect, it} from 'vitest';
import type {CharacterView} from '../../core/contract';
import {box3} from '../../core/math';
import {makeTestLevel} from '../../core/testLevel';
import {Grove} from './grove';
import {CaneSpring} from './bamboo';
import {Stem, StemBatches} from './stems';

function body(x:number,z:number,speed:number):CharacterView {
  return { id:1,kind:'ninja',pos:{x,y:0,z},vel:{x:0,y:0,z:speed},yaw:0,anim:'run',animTime:0,
    animProgress:0,comboIndex:0,charge:0,grounded:true,wallNormal:null,climbDir:null,height:1.7,
    hp:50,maxHp:50,invulnerable:false,hitFlash:0,awareness:'alert',hidden:false,aim:null,targetId:null };
}
function cane(x=0) {
  const stem = new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',box:box3(x-.09,-.6,-.09,x+.09,5.78,.09)});
  const crown = new T.Matrix4().setPosition(x,0,0);
  return {stem,crown, spring:new CaneSpring(stem,crown)};
}

it.each([30,60,120])('parts to both sides under a sprint at %i Hz, then overshoots and settles', hz => {
  const left = cane(-.1), right = cane(.1), actors = [body(0,-1.4,7)];
  for (let frame=0;frame<=hz/5;frame++) {
    actors[0].pos.z = -1.4 + 7*frame/hz;
    left.spring.update(actors,1/hz); right.spring.update(actors,1/hz);
  }
  const peak = right.stem.transform.elements[4];
  expect(peak).toBeGreaterThan(.92);
  expect(left.stem.transform.elements[4]).toBeCloseTo(-peak,7);
  const node = new T.Vector3(0,4.1,0).applyMatrix4(right.crown);
  expect(node.x).toBeCloseTo(.1+peak,6);
  expect(right.crown.elements[4]).not.toBe(0);
  let minimum = peak;
  for(let i=0;i<2*hz;i++) {
    right.spring.update([],1/hz);
    minimum = Math.min(minimum,right.stem.transform.elements[4]);
  }
  expect(minimum).toBeLessThan(-.04); expect(minimum).toBeGreaterThan(-.36);
  expect(right.spring.update([],1/hz)).toBe(false);
  expect(right.crown.equals(new T.Matrix4().setPosition(.1,0,0))).toBe(true);
  expect(right.stem.transform.elements[4]).toBe(0);
});

it('resolves multiple actors by proximity and ignores bodies outside the live stem', () => {
  const {spring,stem} = cane();
  const other = body(-.55,0,0), nearest = body(.06,0,0);
  const outside = [body(1.51,0,7), {...body(.1,0,7),hp:0}, {...body(.1,0,7),presence:0},body(0,0,7)];
  outside[3].pos.y=10;
  expect(spring.update(outside,1/60)).toBe(false);
  for(let i=0;i<32;i++) spring.update([other,nearest],1/60);
  const idle = stem.transform.elements[4];
  expect(idle).toBeCloseTo(-.62,3);
  nearest.vel.z=7;
  for(let i=0;i<32;i++) spring.update([nearest,other],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(idle-.45);
  expect(spring.update([],0)).toBe(false);
});

it('updates decor-only shaft, crown and caster on a fixed camera without introducing solids', () => {
  const level = makeTestLevel(); level.solids=[]; level.zones=[];
  level.decor=[{id:2,kind:'bamboo',pos:{x:0,y:0,z:0},yaw:.13,scale:1,seed:425,tag:'cane'}];
  const grove=new Grove(level), eye=new T.Vector3(0,1,3);
  const batches=new StemBatches(grove.stems,new T.MeshBasicMaterial(),new T.Vector3(1,1,0));
  expect(level.solids).toHaveLength(0); expect(grove.stems).toHaveLength(1);
  const [near,,shadow]=batches.meshes;
  const rest=grove.stems[0].transform.clone();
  expect(rest.elements[0]).toBeCloseTo(.17);
  grove.update(eye); batches.update(eye);
  expect(grove.update(eye,1/60)).toBe(false);
  const actors=[body(0,0,7)];
  for(let i=0;i<6;i++) if(grove.update(eye,1/60,actors)) batches.update(eye);
  const bend=near.instanceMatrix.getComponent(0,4);
  expect(bend).toBeGreaterThan(.8);
  expect(shadow.instanceMatrix.array).toEqual(near.instanceMatrix.array);
  expect(shadow.customDepthMaterial).toBeDefined();
  const m=new T.Matrix4(); grove.meshes[0].getMatrixAt(0,m);
  expect(new T.Vector3(0,4.1,0).applyMatrix4(m).x).toBeCloseTo(bend,5);
  for(let i=0;i<120;i++) grove.update(eye,1/60);
  expect(grove.stems[0].transform.equals(rest)).toBe(true);
  for (const mesh of [...batches.meshes,...grove.meshes]) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});
