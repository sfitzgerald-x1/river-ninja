import { expect, it } from 'vitest';
import { Matrix4, PerspectiveCamera, Vector4 } from 'three';
import type { CharacterView } from '../../core/contract';
import { CaneScreens } from './foliageFade';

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

it('holds a whole stalk through 40 m from the player, not the lens or the draw horizon',()=>{
  const screens=new CaneScreens(), chest=new Vector4(0,1,0,1);
  screens.plant(new Matrix4().makeScale(.18,7,.18).setPosition(0,-.6,5));
  const waiting:CharacterView={...player,id:3,kind:'ninja',ninjaClass:'archer',awareness:'unaware',anim:'sit'};
  for(const [distance,open] of [[40,0],[40.01,1],[84,1]]) {
    screens.update(camera,[player,{...waiting,pos:{x:0,y:0,z:-distance}}],.2,chest);
    expect(screens.openCount.value).toBe(open);
  }
  const crowd=Array.from({length:27},(_,i)=>({...waiting,id:i+2,pos:{x:0,y:0,z:-10-i}}));
  screens.update(camera,[player,...crowd],.2,chest);
  expect(screens.count.value).toBe(27);
  expect(screens.openCount.value).toBe(0);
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
