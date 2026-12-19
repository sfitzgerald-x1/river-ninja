import {it,expect} from 'vitest';
import {world,add,a,at,archerSpawn,bladeSpawn,dt,emptyInput,countUpdates,physical,snap} from './review-sleep-kit';
for(const inPlace of [true,false])for(const kind of ['blade','boss'] as const)it(`current actor array ${inPlace?'in place':'replacement'} wakes for added ${kind} before any update`,()=>{
 const w=world();w.run(120);const e=w.archers[0],updates=countUpdates(e);const previous=w.sim.actors;
 const s=kind==='boss'?{id:1400,kind:'shogun' as const,pos:at(200,0,0),yaw:0,groupId:1}:bladeSpawn(1400,at(200,0,0),0);
 const other=add(w,s);if(kind==='blade')other.notice(w.ctx(),w.player.pos,'group');if(!inPlace)w.sim.actors=[...w.sim.actors];
 w.step();console.log('NEW ACTORS',JSON.stringify({inPlace,kind,arrayChanged:w.sim.actors!==previous,updates:updates(),sleep:e.canSleep(w.ctx())}));expect(updates()).toBe(1);expect(e.canSleep(w.ctx())).toBe(false);
 w.sim.actors=w.sim.actors.filter(x=>x!==other);w.step();expect(e.canSleep(w.ctx())).toBe(true);
});
for(const inPlace of [true,false])it(`zero-time steps do not retain group rest across ${inPlace?'in-place':'new-array'} mutation`,()=>{
 const w=world();w.run(120);const e=w.archers[0];w.step(emptyInput(),0);const updates=countUpdates(e),t=w.sim.time;
 const other=add(w,bladeSpawn(1400,at(200,0,0),0));other.notice(w.ctx(),w.player.pos,'group');if(!inPlace)w.sim.actors=[...w.sim.actors];
 for(let i=0;i<3;i++)w.step(emptyInput(),0);
 console.log('FROZEN TIME CACHE',JSON.stringify({inPlace,time:t,updates:updates(),sleep:e.canSleep(w.ctx()),otherAware:other.awareness()}));expect(updates()).toBe(3);expect(e.canSleep(w.ctx())).toBe(false);
});
it('two sims at equal time have isolated group caches',()=>{
 const x=world(),y=world();x.run(120);y.run(120);const b=add(y,bladeSpawn(1400,at(200,0,0),0));b.notice(y.ctx(),y.player.pos,'group');expect(x.archers[0].canSleep(x.ctx())).toBe(true);expect(y.archers[0].canSleep(y.ctx())).toBe(false);
});
it('reset to last cached time observes the new actor collection',()=>{
 const w=world();w.run(120);const e=w.archers[0];expect(e.canSleep(w.ctx())).toBe(true);const t=w.sim.time;
 w.sim.time=0;const b=add(w,bladeSpawn(1400,at(200,0,0),0));b.notice(w.ctx(),w.player.pos,'group');w.sim.time=t;
 console.log('RESET CACHE',JSON.stringify({t,sleep:e.canSleep(w.ctx())}));expect(e.canSleep(w.ctx())).toBe(false);
});
for(const cls of ['blade','heavy','bandit'] as const)it(`active ${cls} at 200m blocks sleep; raw removal stops blocking next step`,()=>{
 const w=world();w.run(120);const s=bladeSpawn(1400,at(200,0,0),0,{class:cls});const e=add(w,s);e.notice(w.ctx(),at(200,0,20),'group');expect(w.archers[0].canSleep(w.ctx())).toBe(false);
 w.sim.actors=w.sim.actors.filter(x=>x!==e);w.sim.time+=dt;expect(w.archers[0].canSleep(w.ctx())).toBe(true);
});
it('unaware heavy walking home through a resting archer produces identical full-rate positions',()=>{
 const specs=[archerSpawn(1301,at(0,0,0),0),bladeSpawn(1400,at(6,0,0),Math.PI/2,{class:'heavy'})];
 const act=world(specs,true),full=world(specs,false);act.run(120);full.run(120);
 for(const w of [act,full]){w.enemies[1].pos.x=-6;a(w.enemies[1]).standDown(w.ctx());}
 let first:any=null,blocked=0;for(let i=0;i<300;i++){
  if(!act.archers[0].canSleep(act.ctx()))blocked++;act.step();full.step();
  if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,time:act.sim.time,archerActive:snap(act.archers[0]),archerFull:snap(full.archers[0]),heavy:a(act.enemies[1]).debug(),heavyPos:act.enemies[1].pos};
 }
 console.log('HEAVY RETURN',JSON.stringify({blocked,first,final:{act:act.archers[0].pos,full:full.archers[0].pos,heavy:act.enemies[1].pos}}));expect(first).toBe(null);
});
it('same-group unaware patrol is not group-at-rest',()=>{
 const w=world([archerSpawn(1301,at(0,0,0),0),bladeSpawn(1400,at(10,0,0),0,{patrol:[at(10,0,0),at(10,0,20)]})]);w.run(120);
 console.log('PATROL GROUP',JSON.stringify({sleep:w.archers[0].canSleep(w.ctx()),matePos:w.enemies[1].pos,mateVel:w.enemies[1].vel,mateAware:w.enemies[1].awareness()}));expect(w.archers[0].canSleep(w.ctx())).toBe(false);
});
it('4 archers plus 4 blades in 60 actors: one group scan per time value',()=>{
 const specs=[];for(let i=0;i<4;i++)specs.push(archerSpawn(1301+i,at(i*3,0,0),0));for(let i=0;i<4;i++)specs.push(bladeSpawn(1401+i,at(i*3,0,10),0));for(let i=0;i<51;i++)specs.push(bladeSpawn(1501+i,at(-200+(i%10)*3,0,-200+Math.floor(i/10)*3),0,{groupId:100+i}));
 const w=world(specs);w.run(3);let scans=0,visits=0;const actors=w.sim.actors;const proxy=new Proxy(actors,{get(t,k,r){if(k===Symbol.iterator)return function*(){scans++;for(const actor of t){visits++;yield actor;}};return Reflect.get(t,k,r);}});
 for(let tick=0;tick<10;tick++){const ctx={...w.ctx(),time:100+tick*dt,actors:proxy};for(const e of w.archers)expect(e.canSleep(ctx)).toBe(true);}
 console.log('SCAN COST',JSON.stringify({actors:actors.length,archers:4,blades:4,evaluations:40,scans,visits,bladeCanSleep:typeof a(w.enemies[4]).canSleep}));// A-SLEEP.1: + the shared bodyNearby pass (one per evaluation, by the shared rule): 10 group scans + 40 body scans
 expect(scans).toBe(10+40);expect(visits).toBe(600+40*actors.length);
});
