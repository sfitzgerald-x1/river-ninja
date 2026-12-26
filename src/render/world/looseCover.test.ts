import { expect, it } from 'vitest';
import { Texture, Vector3 } from 'three';
import type { CharacterView, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { washes } from '../characters/paint';
import { Scarf } from '../characters/scarf';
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

it('withdraws the outer fringe for waiting rigs, never the player disk, even in a crowd',()=>{
  const c=new LooseCover();
  const guard:CharacterView={...player,id:2,kind:'ninja',anim:'idle',pos:{x:0,y:0,z:1}};
  const edge=new Vector3(1.16,1.68,-2);
  for(const awareness of ['unaware','suspicious','searching'] as const) {
    c.update(eye,[player,{...guard,awareness}],.1,signal);
    expect(c.openAt(foot)).toBe(1);
    expect(c.openAt(edge)).toBe(0);
  }
  c.update(eye,[player,{...guard,anim:'crouch'}],.02);
  expect(c.openAt(edge)).toBe(0);
  c.update(eye,[player,{...guard,awareness:'alert'}],.1,signal);
  expect(c.openAt(edge)).toBeGreaterThan(0);
  const side={...guard,pos:{x:14,y:0,z:1}};
  c.update(eye,[player,...Array(40).fill(side)],.1,signal);
  expect(c.openAt(edge)).toBeGreaterThan(0);
  c.update(eye,[player,...Array(40).fill(guard)],.1,signal);
  expect(c.openAt(foot)).toBe(1);
  expect(c.openAt(edge)).toBe(0);
});

it('never widens the player disk over a passing scarf or notches its opposite side',()=>{
  const camera=new Vector3(0,2,-6), guard:CharacterView={...player,id:2,kind:'ninja',ninjaClass:'blade',
    pos:{x:-2.8,y:0,z:.65},grounded:true,anim:'idle',animTime:0,vel:{x:0,y:0,z:0},charge:0};
  const cover=new LooseCover(),unprotected=new LooseCover();
  const brush=new Texture(), scarf=new Scarf(washes(brush),false,false);
  const neck=new Vector3(guard.pos.x,guard.height*.87,guard.pos.z), point=new Vector3();
  const {position}=scarf.mesh.geometry.attributes;
  const chest=new Vector3(0,player.height*.6,0).sub(camera),ray=new Vector3();
  let exposed=0,protectedSamples=0;
  unprotected.update(camera,[player],.1,signal);
  for(let frame=0;frame<60;frame++) {
    guard.animTime=frame/60;
    scarf.update(guard,neck,Math.PI,1/60,5.25+guard.animTime);
    cover.update(camera,[player,guard],1/60,signal);
    for(let i=0;i<position.count;i+=2) {
      // Intersect the sightline to the simulated ribbon with the front plank.
      point.fromBufferAttribute(position,i).add(neck).sub(camera);
      point.multiplyScalar(3.15/point.z).add(camera);
      if(point.y>1.85 || !unprotected.openAt(point)) continue;
      exposed++;
      const cut=cover.openAt(point);
      if(!cut) protectedSamples++;
      // Inside the mandatory circle the guard can overlap the player.
      // Outside it no scarf sample should be visible, even on a gust.
      const t=ray.copy(point).sub(camera).dot(chest)/chest.lengthSq();
      if(ray.divideScalar(t).distanceTo(chest)>1.52) expect(cut).toBe(0);
      point.x*=-1;
      expect(cover.openAt(point)).toBe(cut);
    }
    if(frame>=6) expect(cover.openAt(new Vector3(.48,1.18,-2))).toBe(1);
  }
  scarf.dispose(); brush.dispose();
  expect(exposed).toBeGreaterThan(0);
  expect(protectedSamples).toBeGreaterThan(0);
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
