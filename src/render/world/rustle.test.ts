import * as T from 'three';
import {expect,it} from 'vitest';
import type {GameEvents} from '../../core/contract';
import {EventBus} from '../../core/events';
import {box3} from '../../core/math';
import {CaneSpring} from './bamboo';
import {ambushRustle} from './rustle';
import {Stem} from './stems';

function cane(x:number,y=0) {
  const stem=new Stem({id:3,tag:'trunk',material:'bamboo',shape:'cylinder',box:box3(x-.1,y-.6,-.1,x+.1,y+5.78,.1)});
  const crown=new T.Matrix4().setPosition(x,y,0);
  return {stem,crown,spring:new CaneSpring(stem,crown)};
}

it.each([30,60,120])('shakes only the ambush cover and sheds leaves for 0.6 seconds at %i Hz',hz=>{
  const bus=new EventBus<GameEvents>(), near=cane(1),far=cane(5),high=cane(1,9);
  const springs=[near.spring,far.spring,high.spring];
  const {mesh,update,off}=ambushRustle(bus,springs);
  const cue={groupId:12,pos:{x:0,y:0,z:0},duration:.6};
  bus.emit('ambush',cue);
  let peak=0,leaves=0,changes=0,last=0;
  for(let frame=1;frame<=.6*hz;frame++) {
    for(const c of springs) c.update([],1/hz);
    update(1/hz);
    const shaft=near.stem.transform.elements;
    const node=new T.Vector3(0,4.1,0).applyMatrix4(near.crown);
    expect(node.x-1).toBeCloseTo(shaft[4]*.465544,6);
    if(shaft[4]*last<0) changes++;
    last=shaft[4]; peak=Math.max(peak,Math.abs(last)); leaves=Math.max(leaves,mesh.count);
    expect(far.stem.transform.elements[4]).toBe(0);
    expect(high.stem.transform.elements[4]).toBe(0);
  }
  expect(peak).toBeGreaterThan(.75); expect(changes).toBeGreaterThanOrEqual(5);
  expect(leaves).toBe(48); expect(mesh.visible).toBe(false);
  expect(near.crown.equals(new T.Matrix4().setPosition(1,0,0))).toBe(true);
  off(); bus.emit('ambush',cue); update(.25);
  expect(mesh.count).toBe(0); expect(near.spring.update([],1/hz)).toBe(false);
  mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
});

it('returns to the exact contact pose even when a second group interrupts',()=>{
  const a=cane(.2),b=cane(.2),actors=[{id:1,hp:1,height:1.6,pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:3}}];
  for(let i=0;i<60;i++) {
    if(i===2 || i===20) a.spring.rustle(actors[0].pos,.6);
    a.spring.update(actors,1/60); b.spring.update(actors,1/60);
    if(i===25) expect(a.crown.equals(b.crown)).toBe(false);
  }
  expect(a.crown.equals(b.crown)).toBe(true);
  expect(a.stem.transform.equals(b.stem.transform)).toBe(true);
});
