// @ts-nocheck — E-SLEEP.5d: the reviewer's seven body probes (rn-esleep5c review), pinned verbatim apart from the cost
// expectation (discovery's candidate lists: 300 actor visits a step, no longer 540) and the Node env typing.
import { expect,it } from 'vitest';
import { FIXED_DT, type Actor, type SimContext } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { at,setup,setupActivated,solid,spawn,wideFlat,zone } from './testkit';
import { createHeavy } from '../heavy/heavy';
import { createNinja } from './index';
import { stubShuriken } from '../shared/testing/stubs';
import { deliverHit,makeHit } from '../shared/damage';
const g=83, deps={shuriken:stubShuriken};
const log=(s:string,v:unknown)=>console.log('BODY-PROBE',s,JSON.stringify(v));
const guard=()=>spawn(15001,at(0,0,0),0,{groupId:g});
const mate=(z:number,id=15002,grp=g)=>spawn(id,at(0,0,z),0,{groupId:grp});
const build=(on:boolean,range:number,sp:ReturnType<typeof spawn>[]=[guard()],level=wideFlat())=>(on?setupActivated:setup)(sp,at(0,0,range),level);
const watch=(a:Actor)=>{const old=a.update.bind(a);let n=0;a.update=c=>{n++;old(c);};return ()=>n;};
// These probes isolate corpse discovery. Apply the victim's death without deliverHit's
// separate 5 m sound; the live assassination control below takes the full path.
const kill=(w:ReturnType<typeof build>,c:Actor,kind:'assassination'|'swipe'='assassination',live=false)=>{
 const was={...w.player.pos};Object.assign(w.player.pos,{x:c.pos.x,y:c.pos.y,z:c.pos.z-2});
 try {
  const hit=makeHit(w.player,c,{kind,heavy:kind==='swipe',damage:999,knockback:0});
  const result=live||kind==='swipe'?deliverHit(w.ctx(),c,hit):c.receiveHit(hit,w.ctx());
  expect(result.killed).toBe(true);
 } finally {Object.assign(w.player.pos,was);}
};
it('assassination sound alone: no 600-step wake beyond 5 m or across a wall',()=>{
 for(const [z,wall] of [[5.01,false],[3,true],[5,false]] as const){
  // A foreign body cannot itself wake the guard. The player returns to 130 m before the next step.
  const level=wideFlat(wall?[solid(box3(-2,0,0.5,2,3,0.7))]:[]);
  const w=build(true,130,[guard(),mate(z,15002,g+1)],level);w.run(2);
  const [b,c]=w.ninjas,n=watch(b);kill(w,c,'assassination',true);
  const audible=!wall&&z<=5;
  expect(b.awareness()).toBe(audible?'suspicious':'unaware');
  for(let i=0;i<600;i++)w.step();
  expect(n()>0).toBe(audible);
 }
});
const frame=(a:ReturnType<typeof createNinja>)=>JSON.stringify([a.pos,a.yaw,a.awareness(),a.debug().meter]);
const bodyEv=(w:ReturnType<typeof build>,s:number,t0:number)=>w.log.filter(e=>e.type==='awareness'&&e.p.enemyId===s&&e.p.reason==='body'&&e.time>=t0).map(e=>[Math.round((e.time-t0)/FIXED_DT),e.p.level]);
it('fresh close body: tick and update counts at 130 m',()=>{
 const rows=[false,true].map(active=>{const w=build(active,130,[guard(),mate(2)]);w.run(2);const [b,c]=w.ninjas;const n=watch(b);w.run(1);const prev=n();kill(w,c);const t0=w.sim.time,frames=[];for(let i=0;i<600;i++){w.step();frames.push(frame(b));}return {prev,after:n()-prev,ev:bodyEv(w,b.id,t0),frames};});
 log('fresh',rows.map(({frames,...x})=>x));expect(rows[1].prev).toBe(0);expect(rows[1].ev).toEqual(rows[0].ev);expect(rows[1].ev[0]).toEqual([0,'suspicious']);expect(rows[1].frames).toEqual(rows[0].frames);
});
it('seen, 14m, expired, foreign and transferred group: no 600-step wake',()=>{
 for(const kind of ['seen','distant','expired','foreign','transfer']){
  const rows=[false,true].map(active=>{const w=build(active,130,[guard(),mate(kind==='distant'?14:3,15002,kind==='foreign'?g+1:g)]);w.run(2);const [b,c]=w.ninjas;kill(w,c);
   if(kind==='seen')b['bodiesSeen'].add(c);if(kind==='expired')c['deadTime']=600;if(kind==='transfer')(c as unknown as {groupId:number}).groupId=g+1;
   const n=watch(b),t0=w.sim.time,frames=[];for(let i=0;i<600;i++){w.step();frames.push(frame(b));}return {n:n(),ev:bodyEv(w,b.id,t0),frames};});
  log(kind,rows.map(({frames,...x})=>x));expect(rows[1].n).toBe(0);expect(rows[0].ev).toEqual([]);expect(rows[1].frames).toEqual(rows[0].frames);
 }
});
it('a hazard kills a returning squad-mate after the post blade slept at 150m',()=>{
 const rows=[false,true].map(active=>{
  const l=wideFlat([],[zone('killVolume',box3(-.45,0,3,.45,3,4))]);const w=build(active,150,[guard(),mate(6)],l);w.run(2);const [b,c]=w.ninjas;const n=watch(b);w.run(2);const prev=n();
  const t0=w.sim.time; c.pos=at(0,0,3.5);c.vel.z=.5; // victim is moving, so core must tick it; real kill-volume check does the kill
  const frames=[];let deathAt=-1,wakeAt=-1;for(let i=0;i<180;i++){w.step();if(!c.alive()&&deathAt<0)deathAt=i;if(n()>prev&&wakeAt<0)wakeAt=i;frames.push(frame(b));}
  return {prev,deathAt,wakeAt,ev:bodyEv(w,b.id,t0),frames};
 });log('late hazard',rows.map(({frames,...x})=>x));expect(rows[1].prev).toBe(0);expect(rows[1].wakeAt).toBe(rows[1].deathAt+1);expect(rows[1].ev).toEqual(rows[0].ev);expect(rows[1].frames).toEqual(rows[0].frames);
});
it('retired and rejected non-corpses do not disable sleep',()=>{
 const backup=process.env.NODE_ENV, orig=console.error;process.env.NODE_ENV='production';console.error=()=>{};
 try{
  for(const kind of ['retired-living','retired-corpse','rejected']){
   const w=build(true,150,[guard(),mate(7)]);w.run(2);const [b,c]=w.ninjas;
   let target=c;
   if(kind==='rejected'){
    target=createNinja(mate(4,c.id),w.sim.level,deps);w.sim.add(target);
    ({update:target.update.bind(target)}).update(w.ctx());expect(target.inert).toBe(true);expect(target.idDead()).toBe(false);
   }else{if(kind==='retired-corpse')kill(w,c);c.retire(w.ctx());}
   expect(target.alive()).toBe(false);const n=watch(b),t0=w.sim.time;for(let i=0;i<600;i++)w.step();
   log(kind,{ticks:n(),events:bodyEv(w,b.id,t0),stillInSim:w.sim.actors.includes(target),expired:target.corpseExpired()});
   expect.soft(n(),kind).toBe(0);expect.soft(bodyEv(w,b.id,t0),kind).toEqual([]);
  }
 }finally{process.env.NODE_ENV=backup;console.error=orig;}
});
it('an unregistered real heavy killed before its first update: wake and discovery should agree',()=>{
 const rows=[false,true].map(active=>{const w=build(active,130);w.run(2);const b=w.ninjas[0];const c=createHeavy({...mate(4),class:'heavy'},w.sim.level,deps);w.sim.add(c);kill(w,c,'swipe');const n=watch(b),t0=w.sim.time;for(let i=0;i<180;i++)w.step();return {ticks:n(),ev:bodyEv(w,b.id,t0),member:b['squad']?.members.has(c.id)};});
 log('killed before first update',rows);expect(rows[1].ticks===0 || rows[1].ev.length>0).toBe(true);
});
it('same-id living replacement does not hide a real corpse',()=>{
 const rows=[false,true].map(active=>{
  const w=build(active,130,[guard(),mate(5)]);w.run(2);const [b,c]=w.ninjas;kill(w,c);const replacement=createNinja(mate(17,c.id),w.sim.level,deps);w.sim.add(replacement);replacement.update(w.ctx());
  const n=watch(b),t0=w.sim.time;for(let i=0;i<180;i++)w.step();return {ticks:n(),ev:bodyEv(w,b.id,t0),above:replacement.alive(),kept:b['squad']?.corpses.includes(c)};
 });log('real corpse and same id replacement',rows);expect(rows[1].ev).toEqual(rows[0].ev);expect(rows[1].ev[0]).toEqual([0,'suspicious']);expect(rows[1].kept).toBe(true);
});
it('count visits precisely in eligibility, four blades + four archers + 51 live fillers + player',async()=>{
 const { createArcher }=await import('../archer/archer');
 for(const active of [false,true]){
  const w=build(active,140,Array.from({length:4},(_,i)=>spawn(17001+i,at(i*4,0,0),0,{groupId:g})));
  for(let i=0;i<4;i++)w.sim.add(createArcher({...spawn(17101+i,at(i*4,0,7),0,{groupId:g}),class:'archer'},w.sim.level,deps));
  for(let i=0;i<51;i++) w.sim.add({id:17201+i,pos:at(90+i,0,-12),vel:at(0,0,0),alive:()=>true,update:()=>{},faction:'enemy',groupId:g+1,kind:'ninja',bounds(){return box3(this.pos.x-.35,0,-12.35,this.pos.x+.35,1.7,-11.65);}} as unknown as Actor);
  w.run(.5);const cnt=w.sim.actors.map(watch),sq=w.ninjas[0]['squad']!,reads=sq.othersReads;
  let visits=0,idx=0,bCalls=0,depth=0;
  const list=new Proxy(w.sim.actors,{get(target,p,receiver){
   if(p===Symbol.iterator)return function*(){for(const a of target){if(depth)visits++;yield a;}};
   if(depth && typeof p==='string' && /^\d+$/.test(p))idx++;
   return Reflect.get(target,p,receiver);
  }});
  for(const b of w.ninjas){const real=b.canSleep.bind(b);b.canSleep=(c?:SimContext)=>{bCalls++;depth++;try{return real(c?{...c,actors:list}:c);}finally{depth--;}};}
  for(let i=0;i<60;i++)w.step(emptyInput());
  const updates=cnt.map(f=>f()/60);const row={active,visits:visits/60,indexed:idx/60,calls:bCalls/60,reads:(sq.othersReads-reads)/60,bladeUpdates:updates.slice(1,5).reduce((a,b)=>a+b,0),totalUpdates:updates.reduce((a,b)=>a+b,0)};
  log('cost',row);expect(row.bladeUpdates).toBe(active?0:4);expect(row.visits).toBe(active?300:0);expect(row.reads).toBe(active?1:0);
 }
});
