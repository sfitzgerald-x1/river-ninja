import { expect, it } from 'vitest';
import { Matrix4, PerspectiveCamera, Vector4 } from 'three';
import type { CharacterView } from '../../core/contract';
import { CaneScreens } from './foliageFade';
import { plantGeometry } from './trees';

const camera=new PerspectiveCamera();
camera.position.set(0,2,6);
const player={id:41,kind:'player',pos:{x:0,y:0,z:0},vel:{x:0,y:0,z:0},height:1.8,hp:1} as CharacterView;
const bandit:CharacterView={...player,id:1,kind:'ninja',ninjaClass:'bandit',awareness:'alert',targetId:41,
  pos:{x:1,y:0,z:0},anim:'windup',attackPhase:'startup',telegraph:'slash'};

it('never gives a waiting, idle, feinting or differently targeted enemy an opening',()=>{
  const screens=new CaneScreens();
  const idle:CharacterView={...bandit,anim:'idle',attackPhase:undefined,telegraph:undefined};
  const quiet:CharacterView[]=[idle,{...idle,anim:'crouch',awareness:'unaware'},
    {...idle,ninjaClass:'phantom',snowAssassin:true,awareness:'unaware'},
    {...bandit,awareness:'suspicious'},{...bandit,awareness:'unaware'},
    {...bandit,targetId:null},{...bandit,targetId:2},{...bandit,feint:true},
    {...bandit,hp:0},{...bandit,presence:0},{...bandit,attackPhase:'recovery'}];
  for(const a of quiet) {
    screens.update(camera,[player,a],.2);
    expect(screens.strikes.value.map(v=>v.w)).toEqual([0,0]);
  }
});

it('keeps the player visible through the three solid canes at the seed 1 off-road camera',()=>{
  // Standing at 51.85, -399.85, yaw 1.767, pitch -.25. The idle bandit
  // behind the player used to veto all three full-strength body openings.
  const lens=new PerspectiveCamera(60,16/9), screens=new CaneScreens();
  lens.position.set(45.760629,9.849658,-398.18087);
  const runner={...player,height:1.7,pos:{x:51.85,y:6.741533,z:-399.85}};
  const chest=new Vector4(51.85,7.761533,-399.85,1);
  lens.lookAt(chest.x,chest.y,chest.z);
  const guard:CharacterView={...runner,kind:'ninja',id:100,ninjaClass:'bandit',awareness:'unaware',anim:'idle',
    pos:{x:60.513,y:6.881,z:-400.952}};
  for(const [x,y,z,d,h,bx,bz] of [[48.246,6.059,-399.036,.20059,8.90586,0,0],
    [50.941,6.089,-399.644,.19821,8.70934,-.038468,.008718],[50.647,6.078,-399.494,.20101,8.94054,0,0]]) {
    const shaft=new Matrix4().makeScale(d,h,d).setPosition(x,y,z);
    shaft.elements[4]=bx; shaft.elements[6]=bz;
    screens.plant(shaft);
  }
  screens.update(lens,[runner,guard],.2,chest);
  expect(screens.count.value).toBe(1);
  expect(screens.openCount.value).toBe(3);
  expect(screens.roots.value.slice(0,3).map(v=>v.w)).toEqual([0,0,0]);
});

it('blocks a strike opening through 40 m from the player, not the lens or the draw horizon',()=>{
  const screens=new CaneScreens(), chest=new Vector4(-3,1,0,1);
  const striker={...bandit,pos:player.pos};
  screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(0,-.6,4));
  const waiting:CharacterView={...player,id:3,kind:'ninja',ninjaClass:'archer',awareness:'unaware',anim:'sit'};
  for(const [distance,open] of [[40,0],[40.01,1],[84,1]]) {
    screens.update(camera,[player,striker,{...waiting,pos:{x:0,y:0,z:-distance}}],.2,chest);
    expect(screens.openCount.value).toBe(open);
  }
  const crowd=Array.from({length:27},(_,i)=>({...waiting,id:i+2,pos:{x:0,y:0,z:-10-i}}));
  screens.update(camera,[player,striker,...crowd],.2,chest);
  expect(screens.count.value).toBe(27);
  expect(screens.openCount.value).toBe(0);
});

it('clears even protected shafts inside 2 m of the lens, not at 2 m or beyond',()=>{
  const screens=new CaneScreens(), chest=new Vector4(-3,1,0,1);
  for(const z of [4.01,4,3.99]) screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(0,-.6,z));
  const guard:CharacterView={...player,id:3,kind:'ninja',anim:'crouch',awareness:'unaware',pos:{x:0,y:0,z:-6}};
  screens.update(camera,[player,guard,{...bandit,pos:player.pos}],.2,chest);
  expect(screens.openCount.value).toBe(1);
  expect(screens.roots.value[0].toArray()).toEqual([0,-.6,4.01,0]);
});

it('reserves the lens opening even after a full cell of ordinary cuts',()=>{
  const screens=new CaneScreens(), lens=new PerspectiveCamera();
  lens.position.set(0,2,0);
  for(let i=0;i<32;i++) screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(.05,-.6,2.1+.3*i));
  screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(0,-.6,1));
  screens.update(lens,[player],.2,new Vector4(0,1,12,1));
  expect(screens.openCount.value).toBe(32);
  expect(screens.roots.value[0].toArray()).toEqual([0,-.6,1,0]);
});

it('gives the last player cane a slot ahead of a full strike lane',()=>{
  const screens=new CaneScreens(), lens=new PerspectiveCamera();
  lens.position.set(0,2,0);
  for(let i=0;i<32;i++) screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(2.1+.3*i,-.6,.05));
  screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(0,-.6,3),new Matrix4().setPosition(0,0,3));
  screens.update(lens,[player,{...bandit,pos:{x:12,y:0,z:0}}],.2,new Vector4(0,1,6,1));
  expect(screens.openCount.value).toBe(32);
  expect(screens.roots.value[0].toArray()).toEqual([0,-.6,3,0]);
  expect(screens.tips.value[0].toArray()).toEqual([0,0,3,0]);
});

it('does not widen a player opening for a strike through waiting cover',()=>{
  const screens=new CaneScreens(), chest=new Vector4(0,1,0,1);
  screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(.29,-.6,3));
  const striker={...bandit,pos:{x:.58,y:0,z:0}};
  const waiting:CharacterView={...player,id:3,kind:'ninja',anim:'idle',awareness:'unaware'};
  screens.update(camera,[player,striker,waiting],.2,chest);
  expect(screens.openCount.value).toBe(1);
  expect(screens.roots.value[0].w).toBeCloseTo(.5);
  screens.update(camera,[player,striker],.2,chest);
  expect(screens.roots.value[0].w).toBe(0);
});

it('keeps overhanging leaves off the player but protects a waiting rig from a strike opening',()=>{
  const screens=new CaneScreens(), leaves=plantGeometry('bamboo',3,true), p=leaves.attributes.position;
  // Put the rightmost blade on the chest ray outside the lens exception.
  let tip=0;
  for(let i=1;i<p.count;i++) if(p.getX(i)>p.getX(tip)) tip=i;
  const x=-p.getX(tip), y=2-4/6-p.getY(tip), z=2-p.getZ(tip);
  expect(Math.abs(x)).toBeGreaterThan(.8);
  screens.setSprays(leaves);
  screens.plant(new Matrix4().makeScale(.18,7.4,.18).setPosition(x,y-.6,z),new Matrix4().setPosition(x,y,z));
  const chest=new Vector4(0,1,0,1);
  screens.update(camera,[player],.2,chest);
  expect(screens.openCount.value).toBe(1);
  expect(screens.roots.value[0].w).toBe(0);
  expect(screens.tips.value[0].w).toBe(0);
  chest.x=5;
  screens.update(camera,[player],.2,chest);
  expect(screens.openCount.value).toBe(0);
  const striker={...bandit,pos:player.pos};
  screens.update(camera,[player,striker],.2,chest);
  expect(screens.openCount.value).toBe(1);
  const guard:CharacterView={...player,id:3,kind:'ninja',anim:'crouch',awareness:'unaware',pos:{x:0,y:0,z:-6}};
  screens.update(camera,[player,striker,guard],.2,chest);
  expect(screens.openCount.value).toBe(0);
  chest.x=0;
  screens.update(camera,[player,striker,guard],.2,chest);
  expect(screens.openCount.value).toBe(1);
  leaves.dispose();
});

it('opens each striking lane as a unit and holds only the cane covering a waiting blade',()=>{
  const screens=new CaneScreens(), chest=new Vector4(0,1,0,1);
  const left={...bandit,id:2,pos:{x:-3,y:0,z:0}}, right={...bandit,pos:{x:3,y:0,z:0}};
  for(const x of [-1.5,1.5]) screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(x,-.6,3));
  screens.update(camera,[player,left,right],.05,chest);
  expect(screens.openCount.value).toBe(2);
  expect(screens.roots.value.slice(0,2).map(v=>v.w)).toEqual([.5,.5]);
  const guard:CharacterView={...player,id:3,kind:'ninja',anim:'crouch',awareness:'unaware',pos:{x:-4,y:0,z:-2}};
  screens.update(camera,[player,left,right,guard],.05,chest);
  expect(screens.openCount.value).toBe(1);
  expect(screens.roots.value[0].toArray()).toEqual([1.5,-.6,3,0]);
});

it('eases in through the tell, holds through the blow and closes in place during recovery',()=>{
  const screens=new CaneScreens(), slot=screens.strikes.value[0];
  const step=(actor:CharacterView,dt:number)=>{screens.update(camera,[player,actor],dt);return slot.w;};
  expect(step(bandit,.05)).toBeCloseTo(.5);
  expect(step(bandit,0)).toBeCloseTo(.5);
  expect(step(bandit,.05)).toBe(1);
  expect(step({...bandit,anim:'attack',attackPhase:'active',telegraph:undefined},.2)).toBe(1);
  expect(step({...bandit,anim:'recover',attackPhase:'recovery',pos:player.pos},.07)).toBeCloseTo(.5);
  expect(slot.x).toBe(1);
  screens.update(camera,[player],.1);
  expect(slot.w).toBe(0);
});

it('keeps only two nearest strikers and never jumps between them at a change of rank',()=>{
  const screens=new CaneScreens(), slots=screens.strikes.value;
  const blade:CharacterView={...bandit,id:2,ninjaClass:'blade',attackPhase:undefined,pos:{x:2,y:0,z:0}};
  const heavy:CharacterView={...blade,id:3,ninjaClass:'heavy',anim:'sweep',telegraph:undefined,pos:{x:3,y:0,z:0}};
  screens.update(camera,[heavy,blade,player,bandit],.11);
  expect(slots.map(s=>[s.x,s.w])).toEqual([[1,1],[2,1]]);
  blade.anim='attack'; blade.telegraph=undefined; blade.pos.x=.6;
  screens.update(camera,[player,bandit,blade,heavy],.03);
  expect(slots.map(s=>[s.x,s.w])).toEqual([[1,1],[.6,1]]);
  heavy.pos.x=-.8;
  const group=[player,bandit,blade,heavy];
  screens.update(camera,group,.07);
  expect(slots[0].x).toBe(1);
  expect(slots[0].w).toBeCloseTo(.5);
  screens.update(camera,group,.08);
  screens.update(camera,group,.05);
  expect(slots.map(s=>[s.x,s.w])).toEqual([[-.8,.5],[.6,1]]);
});
