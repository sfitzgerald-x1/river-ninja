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

it.each([30,60,120])('lags a passing body at %i Hz and settles without crossing rest', hz => {
  function pass(speed:number) {
    const left=cane(-.1), right=cane(.1), actors=[body(0,0,speed)];
    let peak=0, peakTime=0, lastMoving=0;
    for(let i=-hz;i<=2*hz;i++) {
      const z=actors[0].pos.z=speed*i/hz;
      left.spring.update(actors,1/hz); right.spring.update(actors,1/hz);
      const shaft=right.stem.transform.elements;
      expect(left.stem.transform.elements[4]).toBeCloseTo(-shaft[4],7);
      const node=new T.Vector3(0,4.1,0).applyMatrix4(right.crown);
      const tip=new T.Vector3(0,8,0).applyMatrix4(right.crown);
      expect(node.x-.1).toBeCloseTo(shaft[4]*.25,6);
      expect(Math.hypot(tip.x-.1-shaft[4],tip.z-shaft[6])).toBeLessThan(.008);
      expect(tip.x-.1).toBeGreaterThanOrEqual(-1e-8);
      const travel=Math.hypot(tip.x-.1,tip.z);
      if(z<=-1) expect(travel).toBeLessThan(.016);
      if(travel>peak) { peak=travel; peakTime=i/hz; }
      if(travel>.02*peak) lastMoving=i/hz;
    }
    expect(peakTime).toBeGreaterThan(.035);
    expect(peakTime).toBeLessThan(.17);
    expect(lastMoving-1.48/speed).toBeLessThan(.25);
    expect(right.spring.update([],1/hz)).toBe(false);
    expect(right.crown.equals(new T.Matrix4().setPosition(.1,0,0))).toBe(true);
    expect(right.stem.transform.elements[4]).toBe(0);
    return peak;
  }
  const walk=pass(2), sprint=pass(6.5);
  expect(sprint).toBeGreaterThan(.31);
  expect(sprint).toBeLessThan(.37);
  expect(sprint-walk).toBeGreaterThan(.05);
  expect(sprint-walk).toBeLessThan(.12);
});

it('returns monotonically to rest when a sustained load is removed',()=>{
  const {spring,crown}=cane(), actors=[body(-.1,0,6.5)];
  for(let i=0;i<60;i++) spring.update(actors,1/60);
  const tip=()=>new T.Vector3(0,8,0).applyMatrix4(crown).x;
  const peak=tip();
  let previous=peak;
  for(let i=1;i<=60;i++) {
    spring.update([],1/60);
    const x=tip();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(previous);
    if (i>=19) expect(x).toBeLessThan(.02*peak);
    previous=x;
  }
  expect(previous).toBe(0);
});

it('resolves multiple actors by proximity and ignores bodies outside the live stem', () => {
  const {spring,stem} = cane();
  const other = {...body(-.55,0,0),id:2}, nearest = body(.06,0,0);
  const outside = [body(1.51,0,7), {...body(.1,0,7),hp:0}, {...body(.1,0,7),presence:0},body(0,0,7)];
  outside[3].pos.y=10;
  expect(spring.update(outside,1/60)).toBe(false);
  for(let i=0;i<32;i++) spring.update([other,nearest],1/60);
  const idle = stem.transform.elements[4];
  expect(idle).toBeCloseTo(-.19,3);
  nearest.vel.z=7;
  for(let i=0;i<32;i++) spring.update([nearest,other],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(idle-.22);
  expect(spring.update([],0)).toBe(false);
});

it.each([-1,1])('holds side %i through a 4 cm sprint correction until clear of the deadband', side => {
  const {spring,stem} = cane();
  const runner = body(-side*.02,-1.3,6.5);
  const bend = () => side*stem.transform.elements[4];
  for (let i=0; i<12; i++) {
    spring.update([runner],1/60);
    runner.pos.z += 6.5/60;
  }
  expect(bend()).toBeGreaterThan(.19);
  runner.pos.x = side*.02;
  for (let i=0; i<4; i++) {
    spring.update([runner],1/60);
    runner.pos.z += 6.5/60;
    expect(bend()).toBeGreaterThan(.19);
  }
  // The threshold is a distance, not a cross product scaled by speed.
  runner.pos.x = side*.099;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(bend()).toBeGreaterThan(.26);
  runner.pos.x = side*.101;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(bend()).toBeLessThan(-.1);
});

it('retains the live driver across a 2 mm lead change, but transfers at 10 cm', () => {
  const {spring,stem} = cane();
  const left = body(-.35,0,6.5), right = {...body(.351,0,6.5),id:2};
  for (let i=0; i<12; i++) spring.update([left,right],1/60);
  expect(stem.transform.elements[4]).toBeGreaterThan(.3);
  // Fresh views in reversed order: retain by id, not reference or slot.
  for (const x of [.349,.251]) {
    right.pos.x = x;
    for (let i=0; i<12; i++) spring.update([{...right},{...left}],1/60);
    expect(stem.transform.elements[4]).toBeGreaterThan(.3);
  }
  right.pos.x = .25;
  for (let i=0; i<12; i++) spring.update([left,right],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(-.15);
});

it.each(['dead','absent','vanished','distant'])('forgets the side immediately when the driver is %s', reason => {
  const {spring,stem} = cane();
  const runner = body(-.02,0,6.5);
  for (let i=0; i<12; i++) spring.update([runner],1/60);
  const lost = body(reason==='distant' ? -1.5 : -.02,0,6.5);
  if (reason==='dead') lost.hp = 0;
  if (reason==='vanished') lost.presence = 0;
  const before = stem.transform.elements[4];
  spring.update(reason==='absent' ? [] : [lost],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(before);
  runner.pos.x = .02;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(-.15);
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
  expect(bend).toBeGreaterThan(.22);
  expect(shadow.instanceMatrix.array).toEqual(near.instanceMatrix.array);
  expect(shadow.customDepthMaterial).toBeDefined();
  const m=new T.Matrix4(); grove.meshes[0].getMatrixAt(0,m);
  expect(new T.Vector3(0,4.1,0).applyMatrix4(m).x).toBeCloseTo(.25*bend,5);
  for(let i=0;i<120;i++) grove.update(eye,1/60);
  expect(grove.stems[0].transform.equals(rest)).toBe(true);
  for (const mesh of [...batches.meshes,...grove.meshes]) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});
