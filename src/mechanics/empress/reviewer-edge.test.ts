import { expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../player';
import { createCombatKit } from '../combat';
import { HeavyActor } from '../heavy/heavy';
import { deliverHit, makeHit } from '../shared/damage';
import { createDragonEmpress } from './empress';
import { court } from './testkit';
import { empressCourt } from './court';

const a=(x:unknown):any=>x;
const hc=(s:Sim)=>[...a(s.events).handlers.values()].reduce((n:number,v:Set<unknown>)=>n+v.size,0);

it('baseline bus before construction and after exact original restoration',()=>{
  const level=empressCourt({heavies:false});const sim=new Sim(level);const kit=createCombatKit();
  const p=createPlayer({spawn:{x:0,y:0,z:-1},combat:kit.combat});sim.add(p);sim.step(emptyInput(),dt);
  const before=hc(sim),original=p.receiveHit;
  const e=createDragonEmpress(level.spawns.enemies[0],level,{shuriken:kit.shuriken});sim.add(e);
  expect(hc(sim)).toBe(before);sim.step(emptyInput(),dt);expect(hc(sim)).toBe(before+5);
  e.retire(sim.context(emptyInput(),dt));expect(hc(sim)).toBe(before);expect(p.receiveHit).toBe(original);
  console.log('EXACT BUS baseline='+before+' installed='+(before+5)+' retired='+hc(sim));
});

it('fresh clean hit immediately after two prior contacts and full real player respawn',()=>{
  const w=court({heavies:false,playerAt:{x:0,y:0,z:-1}});w.step();
  const hit=()=>deliverHit(w.ctx(),w.player,makeHit(w.empress,w.player,{kind:'enemySlash',damage:1,knockback:0}));
  const one=hit();w.run(1);const two=hit();
  expect(one.applied).toBe(true);expect(two.applied).toBe(true);
  w.empress.retire(w.ctx());w.sim.actors.splice(w.sim.actors.indexOf(w.empress),1);
  w.real.respawn({x:0,y:0,z:-1},w.ctx());w.real.restore(w.ctx());
  const e=createDragonEmpress(w.level.spawns.enemies[0],w.level,{shuriken:w.kit.shuriken});w.sim.add(e);w.step();
  const before=w.real.health.hp;
  const fresh=deliverHit(w.ctx(),w.player,makeHit(e,w.player,{kind:'enemySlash',damage:1,knockback:0}));
  console.log('IMMEDIATE CONTACT',JSON.stringify({time:w.sim.time,oldContacts:w.empress.deliveries,fresh,freshDeliveries:e.deliveries,hpBefore:before,hpAfter:w.real.health.hp,invuln:w.real.health.invuln}));
  expect(fresh.applied).toBe(true);
});

// EMP-RETIRE.1 (b): armed once the heavy has retire() (the boss coder's f903b79); skipped until then
it.skipIf(typeof (HeavyActor.prototype as unknown as { retire?: unknown }).retire !== 'function')('the whole group retired mid-wind-up: the bus back to the player-only baseline, no token held, removed guards deaf to playerRespawn',()=>{
  const lv=empressCourt({heavies:false});lv.spawns.enemies=[];
  const b=court({level:lv,playerAt:{x:0,y:0,z:-1}});b.step();const baseline=hc(b.sim);
  const w=court({heavies:true,playerAt:{x:0,y:0,z:-1}});w.step();w.engage();
  for(let i=0;i<500 && !w.heavies.some(h=>h.view().telegraph && a(w.empress).squad.melee.has(h.id));i++){w.step();w.real.health.heal(5);}
  expect(w.heavies.some(h=>!!h.view().telegraph)).toBe(true);
  const sq=a(w.empress).squad;
  for(const m of [w.empress,...w.heavies])m.retire?.(w.ctx());
  for(const m of [w.empress,...w.heavies])w.sim.actors.splice(w.sim.actors.indexOf(m),1);
  expect(hc(w.sim)).toBe(baseline);
  expect([...sq.melee]).toEqual([]);
  const flags=w.heavies.map(h=>a(h).respawned);
  w.sim.events.emit('playerRespawn',{pos:{...w.player.pos}});
  expect(w.heavies.map(h=>a(h).respawned)).toEqual(flags);
});

it('guard filters when members are removed one by one before Empress retirement',()=>{
  const w=court({heavies:true,playerAt:{x:0,y:0,z:-1}});w.step();w.engage();
  a(w.empress).latched=w.player.id;a(w.empress).syncGuardFilters(w.ctx());
  for(const h of w.heavies){h.retire?.(w.ctx());w.sim.actors.splice(w.sim.actors.indexOf(h),1);}
  w.empress.retire(w.ctx());
  console.log('REMOVED GUARD FILTERS',w.heavies.map(h=>!!a(h).hitFilter));
  expect(w.heavies.every(h=>a(h).hitFilter===null)).toBe(true);
});

it('defeat before first update does not register listeners on corpse update',()=>{
  const w=court({heavies:false,playerAt:{x:0,y:0,z:-1}});
  deliverHit(w.ctx(),w.empress,makeHit(w.player,w.empress,{kind:'swipe',damage:99999,knockback:0}));
  expect(w.empress.alive()).toBe(false);
  w.step();
  console.log('EARLY DEFEAT',JSON.stringify({handlers:hc(w.sim),unlisten:a(w.empress).unlisten.length}));
  expect(a(w.empress).unlisten).toHaveLength(0);
});
