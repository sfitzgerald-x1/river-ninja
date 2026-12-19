// The reviewer's (ca7a4fce) Empress confirm probes, pinned; the contact reads pass the current sim (owner-aware stamps).
import { it, expect } from 'vitest';
import { court } from './testkit';
import { createDragonEmpress } from './empress';
import { deliverHit, makeHit } from '../shared/damage';
import { contactAllowed } from '../bandit/common';
import { createHeavy } from '../heavy';
const a=(x:unknown):any=>x;
const P={x:0,y:0,z:-1};
function next(w:ReturnType<typeof court>) { const e=createDragonEmpress(w.level.spawns.enemies[0],w.level,{shuriken:w.kit.shuriken}); w.sim.add(e); return e; }
function remove(w:ReturnType<typeof court>) { w.sim.actors=w.sim.actors.filter(x=>x!==w.empress); }
function hit(w:ReturnType<typeof court>,by:any) { w.real.health.invuln=0;return deliverHit(w.ctx(),w.player,makeHit(by,w.player,{kind:'enemySlash',damage:1,knockback:0})); }
for(const entry of ['update','notice','receiveHit'] as const) it(`adoption by ${entry}, late old retirement preserves fresh tokens filters contact and registry`,()=>{
 const w=court({heavies:true,playerAt:P});w.step();w.engage();const old=w.empress;
 a(old).latched=w.player.id;a(old).syncGuardFilters(w.ctx());
 const token=a(old).squad;expect(token.melee.has(old.id)).toBe(true);
 remove(w);const e=next(w);const start=w.log.length;
 if(entry==='update') e.update(w.ctx());
 else if(entry==='notice') e.notice(w.ctx(),w.player.pos,'boss');
 else deliverHit(w.ctx(),e,makeHit(w.player,e,{kind:'swipe',damage:10,knockback:0}));
 e.update(w.ctx());e.notice(w.ctx(),w.player.pos,'boss');
 expect(old.isRetired()).toBe(true);expect(a(old).unlisten).toHaveLength(0);
 a(e).latched=w.player.id;a(e).syncGuardFilters(w.ctx());
 const filters=w.heavies.map(h=>a(h).hitFilter);expect(filters.every(Boolean)).toBe(true);
 expect(token.melee.has(e.id)).toBe(true);expect(hit(w,e).applied).toBe(true);
 const handlerCount=[...a(w.sim.events).handlers.values()].reduce((n:number,s:any)=>n+s.size,0);
 const ev=w.log.length;old.retire(w.ctx());old.retire(w.ctx());old.update(w.ctx());old.notice(w.ctx(),P,'boss');
 expect(w.log.length).toBe(ev);expect(w.heavies.map(h=>a(h).hitFilter)).toEqual(filters);
 expect(token.melee.has(e.id)).toBe(true);expect(contactAllowed(token,-77,w.sim.time)).toBe(false);
 expect([...a(w.sim.events).handlers.values()].reduce((n:number,s:any)=>n+s.size,0)).toBe(handlerCount);
 expect(a(w.player)[Symbol.for('river-ninja.empressGate')].members).toEqual(new Set([e]));
 const events=w.log.slice(start).filter(x=>x.type==='bossEngaged'||x.type==='bossDisengaged').map(x=>x.type);
 expect(events).toEqual(['bossDisengaged','bossEngaged']);
 const duplicate=next(w);expect(()=>duplicate.update(w.ctx())).toThrow(/same id/);
 console.log('ADOPT',entry,{events,token:token.melee.has(e.id),filters:filters.length,handlerCount});
});
for(const fallback of [false,true]) for(const living of [false,true]) it(`contact owner is a ${living?'living':'removed'} guard; ${fallback?'fallback':'explicit'} replacement`,()=>{
 const w=court({heavies:true,playerAt:P});w.step();w.engage();
 const guard=w.heavies[0];expect(hit(w,guard).applied).toBe(true);
 const sq=a(w.empress).squad;expect(contactAllowed(sq,-20,w.sim.time)).toBe(false);
 if(!living)w.sim.actors=w.sim.actors.filter(x=>x!==guard);
 if(!fallback)w.empress.retire(w.ctx());remove(w);const e=next(w);e.update(w.ctx());
 const allowed=contactAllowed(sq,-20,w.sim.time,w.ctx()); // owner-aware (K-RESUME): read against the CURRENT sim
 const r=hit(w,e);console.log('CONTACT DETAILS',JSON.stringify({fallback,living,time:w.sim.time,allowed,result:r,deliveries:e.deliveries}));
 expect(allowed).toBe(!living);expect(r.applied).toBe(!living);
 if(living){expect(e.deliveries.at(-1)?.admitted).toBe(false);w.run(.25,undefined,()=>w.real.health.heal(5));expect(hit(w,e).applied).toBe(true);}
 console.log('CONTACT',JSON.stringify({fallback,living,applied:r.applied}));
});
it('same-id replacement guards are not owners of a removed guard contact (in-place actor removal)',()=>{
 const w=court({heavies:true,playerAt:P});w.step();w.engage();const old=w.empress;
 expect(hit(w,w.heavies[0]).applied).toBe(true);
 for(const x of [old,...w.heavies])w.sim.actors.splice(w.sim.actors.indexOf(x),1);
 const e=next(w);
 const guards=w.level.spawns.enemies.filter(s=>s.id!==e.id).map(s=>createHeavy(s,w.level,{shuriken:w.kit.shuriken}));guards.forEach(g=>w.sim.add(g));
 e.update(w.ctx());const result=hit(w,e);
 console.log('FRESH GUARD IDENTITY',JSON.stringify({time:w.sim.time,oldId:w.heavies[0].id,freshId:guards[0].id,sameObject:w.heavies[0]===guards[0],retired:old.isRetired(),result,deliveries:e.deliveries}));
 expect(result.applied).toBe(true);
});
for(const explicit of [false,true])it(`${explicit?'explicit Empress-first group retirement':'fallback'}: production guard strike then same-step replacement cannot inherit the old guard contact`,()=>{
 const w=court({heavies:true,playerAt:P});w.step();w.engage();
 let landed:any=null;for(let i=0;i<600&&!landed;i++){w.step();landed=w.empress.deliveries.find(d=>d.attackerId!==w.empress.id&&d.applied);w.real.health.heal(5);}
 expect(landed).toBeTruthy();const old=w.empress;const oldPositions=[old,...w.heavies].map(x=>({id:x.id,pos:{...x.pos}}));
 if(explicit)for(const x of [old,...w.heavies])x.retire?.(w.ctx());
 for(const x of [old,...w.heavies])w.sim.actors.splice(w.sim.actors.indexOf(x),1);
 const e=next(w);w.level.spawns.enemies.filter(s=>s.id!==e.id).map(s=>createHeavy(s,w.level,{shuriken:w.kit.shuriken})).forEach(g=>w.sim.add(g));
 e.update(w.ctx());const result=hit(w,e);
 console.log('PRODUCTION GUARD REPLACEMENT',JSON.stringify({explicit,tick:Math.round(w.sim.time*60),time:w.sim.time,player:{...w.player.pos},landed,oldPositions,oldRetired:old.isRetired(),result,deliveries:e.deliveries}));expect(result.applied).toBe(true);
});
for(const event of ['playerDied','playerRespawn'] as const) it(`${event} preserves a living guard contact and no second member lands inside window`,()=>{
 const w=court({heavies:true,playerAt:P});w.step();w.engage();
 expect(hit(w,w.heavies[0]).applied).toBe(true);
 if(event==='playerDied')w.sim.events.emit(event,{pos:{...w.player.pos}});else w.sim.events.emit(event,{pos:{...w.player.pos}});
 expect(contactAllowed(a(w.empress).squad,-20,w.sim.time)).toBe(false);
 expect(hit(w,w.heavies[1]).applied).toBe(false);expect(hit(w,w.empress).applied).toBe(false);
});
