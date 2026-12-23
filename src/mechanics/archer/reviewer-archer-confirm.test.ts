import { it, expect, vi } from 'vitest';
import { arena, archerSpawn, at, factory } from './testkit';
import { ArcherActor } from './archer';
import { deliverHit, makeHit } from '../shared/damage';
const a=(x:unknown):any=>x;
const POST=at(0,0,0), FAR=at(0,0,150);
const spawn=()=>archerSpawn(1101,POST,0);
const hc=(w:ReturnType<typeof arena>)=>[...a(w.sim.events).handlers.values()].reduce((n:number,s:any)=>n+s.size,0);
function pair(){const w=arena([spawn(),spawn()],FAR);return {w,first:w.archers[0],second:w.archers[1]};}
for(const production of [true,false])for(const touch of ['hit','notice'] as const)it(`second duplicate touched FIRST by ${touch}, production=${production}: rejects before effects`,()=>{
 const {w,first,second}=pair();if(production)vi.stubEnv('NODE_ENV','production');const err=vi.spyOn(console,'error').mockImplementation(()=>{});
 let thrown:string|null=null,result:any=null;try{
  try{if(touch==='hit')result=deliverHit(w.ctx(),second,makeHit(w.player,second,{kind:'swipe',damage:3,knockback:0}));else second.notice(w.ctx(),at(3,0,3),'group');}catch(e){thrown=String(e);}
  const observed={touch,production,firstAlive:first.alive(),firstAdmission:a(first).admission,secondAlive:second.alive(),secondAdmission:a(second).admission,secondHp:second.hp(),secondAwareness:second.awareness(),handlers:hc(w),events:w.log,result,thrown,logged:err.mock.calls.length};
  // Also record eventual ownership after the earlier actor finally gets a turn.
  let ownerThrow:string|null=null;try{first.update(w.ctx());}catch(e){ownerThrow=String(e);}
  console.log('DUP SECOND FIRST',JSON.stringify({observed,eventual:{ownerThrow,firstAdmission:a(first).admission,secondAdmission:a(second).admission,owner:a(first).squad?.members.get(first.id)===first,handlers:hc(w)}}));
  expect(observed.secondAlive).toBe(false);expect(observed.secondHp).toBe(second.maxHp());expect(observed.secondAwareness).toBe('unaware');expect(observed.events).toEqual([]);
  if(production){expect(thrown).toBe(null);expect(observed.logged).toBe(1);}else expect(thrown).toMatch(/duplicate/);
 }finally{err.mockRestore();vi.unstubAllEnvs();}
});
it('untouched duplicate takes over if the original dies before its first update (known invalid-spawn edge)',()=>{
 const {w,first,second}=pair();first.update(w.ctx());const death=deliverHit(w.ctx(),first,makeHit(w.player,first,{kind:'swipe',damage:999,knockback:0}));expect(death.killed).toBe(true);
 const before=hc(w);expect(()=>second.update(w.ctx())).not.toThrow();const owner=a(second).squad.members.get(second.id)===second;
 console.log('UNTOUCHED AFTER DEATH',JSON.stringify({firstAlive:first.alive(),firstRetired:first.isRetired(),secondAlive:second.alive(),admission:a(second).admission,owner,handlers:[before,hc(w)]}));
 expect(second.alive()).toBe(true);expect(owner).toBe(true);expect(hc(w)).toBe(before+4);
});
it('two physics worlds using the same spawn id remain isolated during retirement and fallback',()=>{
 // the handler baseline of an EMPTY arena (the player's kit; the abilities-v2 kit adds one) + the archer's own 4
 const e0=arena([],FAR);e0.step();const base=hc(e0);
 const x=arena([spawn()],FAR),y=arena([spawn()],FAR);x.step();y.step();const old=x.archers[0],other=y.archers[0];const sq=a(other).squad;
 x.sim.actors=x.sim.actors.filter(e=>e!==old);const fresh=factory(spawn(),x.sim.level,{shuriken:x.kit.shuriken}) as ArcherActor;x.sim.add(fresh);fresh.notice(x.ctx(),at(3,0,3),'group');fresh.update(x.ctx());
 expect(old.isRetired()).toBe(true);expect(other.isRetired()).toBe(false);expect(sq.members.get(other.id)).toBe(other);expect(other.awareness()).toBe('unaware');expect(hc(y)).toBe(base+4);
 fresh.retire(x.ctx());for(let i=0;i<600;i++)y.step();expect(other.alive()).toBe(true);expect(hc(y)).toBe(base+4);expect(sq.members.get(other.id)).toBe(other);
 console.log('WORLD ISOLATION',JSON.stringify({xHandlers:hc(x),yHandlers:hc(y),otherAlive:other.alive(),otherAwareness:other.awareness()}));
});
for(const event of ['playerDied','playerRespawn'] as const)it(`never touched archer is unaware and harmless when ${event} happens before its first update`,()=>{
 const w=arena([spawn()],FAR),e=w.archers[0];const before=hc(w);w.sim.events.emit(event,{pos:{...w.player.pos}});expect(hc(w)).toBe(before);expect(e.awareness()).toBe('unaware');expect(e.debug().meter).toBe(0);
 w.run(10);expect(e.awareness()).toBe('unaware');expect(w.releases()).toHaveLength(0);expect(w.arrowHits()).toHaveLength(0);console.log('NEVER TOUCHED',JSON.stringify({event,handlersBefore:before,after:hc(w),awareness:e.awareness(),arrows:w.releases().length}));
});
for(const event of ['playerDied','playerRespawn'] as const)it(`noticed but not updated archer stands down on ${event}`,()=>{
 const w=arena([spawn()],FAR),e=w.archers[0];e.notice(w.ctx(),at(0,0,20),'group');expect(e.awareness()).toBe('alert');const count=hc(w);w.sim.events.emit(event,{pos:{...w.player.pos}});
 const immediate=e.awareness();w.step();console.log('NOTICE BEFORE FIRST UPDATE',JSON.stringify({event,handlersBeforeEvent:count,immediate,afterUpdate:e.awareness(),meter:e.debug().meter,known:a(e.debug()).lastSeen}));
 expect(immediate).toBe('unaware');expect(e.awareness()).toBe('unaware');
});
