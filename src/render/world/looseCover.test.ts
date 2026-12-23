import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { CharacterView, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Forms } from './forms';
import { LooseCover, looseProp } from './looseCover';

const eye=new Vector3(0,3,-6);
const player={id:1,kind:'player',hp:4,height:1.7,pos:{x:0,y:0,z:0},awareness:'unaware'} as CharacterView;
const signal={on:true,at:player.pos};
const foot=new Vector3(0,1,-2), back=new Vector3(0,.2,-.4);

it('opens for a nearby hidden cue only, with a short reversible ramp and no residual opening after reset',()=>{
  const c=new LooseCover();
  for(const cue of [undefined,{...signal,on:false},{on:true,at:{x:3,y:0,z:0}},{on:true,at:{x:0,y:-2,z:0}}]) {
    c.update(eye,[player],.2,cue);
    expect(c.openAt(foot)).toBe(0);
  }
  c.update(eye,[player],.0475,{on:true,at:{x:2,y:0,z:0}});
  expect(c.openAt(foot)).toBeCloseTo(.5);
  c.update(eye,[player],0,signal);
  expect(c.openAt(foot)).toBeCloseTo(.5);
  c.update(eye,[player],.05,signal);
  expect(c.openAt(foot)).toBe(1);
  c.update(eye,[player],.06);
  expect(c.openAt(foot)).toBeCloseTo(.5);
  c.update(eye,[player],.06);
  expect(c.openAt(foot)).toBe(0);
  c.update(eye,[player],.1,signal);
  c.update(eye,undefined,.01,signal);
  expect(c.openAt(foot)).toBe(0);
});

it('clears both sides of a stack in front of the body, with a feathered rim and a hard stop behind the player',()=>{
  const c=new LooseCover();
  c.update(eye,[player],.1,signal);
  for(const p of [foot,back,new Vector3(0,2,-2)]) expect(c.openAt(p)).toBe(1);
  const edge=c.openAt(new Vector3(1.1,1,-2));
  expect(edge).toBeGreaterThan(0);
  expect(edge).toBeLessThan(1);
  for(const p of [new Vector3(2,1,-2),new Vector3(0,0,.1),eye]) expect(c.openAt(p)).toBe(0);
});

it('keeps idle and crouching ambushers covered during opening and release, including on overflow',()=>{
  const c=new LooseCover();
  const guard:CharacterView={...player,id:2,kind:'ninja',anim:'idle',pos:{x:0,y:0,z:1}};
  for(const awareness of ['unaware','suspicious','searching'] as const) {
    c.update(eye,[player,{...guard,awareness}],.1,signal);
    expect(c.openAt(foot)).toBe(0);
  }
  c.update(eye,[player,{...guard,anim:'crouch'}],.02);
  expect(c.openAt(back)).toBe(0);
  c.update(eye,[player,{...guard,awareness:'alert'}],.1,signal);
  expect(c.openAt(foot)).toBe(1);
  const side={...guard,pos:{x:14,y:0,z:1}};
  c.update(eye,[player,...Array(40).fill(side)],.1,signal);
  expect(c.openAt(foot)).toBe(1);
  c.update(eye,[player,...Array(40).fill(guard)],.1,signal);
  expect(c.openAt(foot)).toBe(0);
});

it('tags only loose stamps, not adjacent wood, doors or rocks in the same welded batch',()=>{
  const forms=new Forms();
  const solid:Solid={id:1,material:'wood',box:box3(0,0,0,1.8,1.6,1.8)};
  for(const [i,tag] of ['wall','crate','gate','rock'].entries())
    forms.solid({...solid,id:i,tag,material:tag==='rock'?'rock':'wood',box:box3(i*5,0,0,i*5+1.8,1.6,1.8)});
  const {position,loose}=forms.geometry().attributes;
  let tagged=0;
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i);
    if(loose.getX(i)!==Number(x>4 && x<8)) throw Error(`wrong flag at ${x}`);
    tagged+=loose.getX(i);
  }
  expect(tagged).toBeGreaterThan(0);
  for(const tag of ['stable-crates','stable-hay','barrel']) expect(looseProp(tag)).toBe(true);
  for(const tag of ['stable-barn','stable-fence','stable-rail','gate','wall','rock']) expect(looseProp(tag)).toBe(false);
  forms.solid({...solid,tag:'wall'});
  expect(forms.geometry().hasAttribute('loose')).toBe(false);
});
