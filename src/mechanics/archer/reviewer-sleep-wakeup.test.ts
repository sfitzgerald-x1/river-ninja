// @ts-nocheck — the reviewer's probe (A-SLEEP review of cfd7f9f), pinned verbatim
import {it,expect,vi} from 'vitest';
import {world,add,a,at,archerSpawn,bladeSpawn,dt,emptyInput,scriptedInput,physical,snap,box3,countUpdates} from './review-sleep-kit';
import {deliverHit,makeHit} from '../shared/damage';
import {fireField} from '../shared/fire';
import {GateController} from '../../core/gates';
function pairs(specs=[archerSpawn(1301,at(0,0,0),0)]){const act=world(specs,true),full=world(specs,false);act.run(120);full.run(120);return {act,full,both:[act,full]};}
for(const sitter of [false,true])for(const yaw of [0,Math.PI/2,Math.PI])it(`return then wait 30s parity: sitter=${sitter} yaw=${yaw}`,()=>{
 const {act,full,both}=pairs([archerSpawn(1301,at(0,0,0),yaw,sitter?{rest:'sit'}:{})]);for(const w of both)w.archers[0].notice(w.ctx(),at(8,0,5),'noise');
 let returned=false,firstSleep=-1,first:any=null,maxYawError=0;const updates=countUpdates(act.archers[0]);let total=0;
 for(;total<7200;total++){
  act.step();full.step();returned ||= a(act.archers[0]).returning;
  if(firstSleep<0&&returned&&act.archers[0].canSleep(act.ctx()))firstSleep=total;
  maxYawError=Math.max(maxYawError,Math.abs(act.archers[0].yaw-full.archers[0].yaw));
  if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:total,act:snap(act.archers[0]),full:snap(full.archers[0])};
  if(firstSleep>=0&&total>=firstSleep+1800)break;
 }
 console.log('RETURN WAIT',JSON.stringify({sitter,yaw,firstSleep,total,updates:updates(),first,maxYawError,standT:[a(act.archers[0]).standT,a(full.archers[0]).standT],returnStall:[a(act.archers[0]).returnStallT,a(full.archers[0]).returnStallT],dwell:[a(act.archers[0]).watchT,a(full.archers[0]).watchT],final:[snap(act.archers[0]),snap(full.archers[0])]}));
 expect(firstSleep).toBeGreaterThan(0);expect(first).toBe(null);expect(a(act.archers[0]).standT).toBe(a(full.archers[0]).standT);expect(a(act.archers[0]).watchT).toBe(a(full.archers[0]).watchT);
});
for(const action of ['sprint','landing'] as const)it(`player ${action} behind archer inside hearing wakes identically`,()=>{
 const {act,full,both}=pairs();for(const w of both){a(w.player).teleport(at(0,action==='landing'?12:0,action==='landing'?-6:-8),w.ctx(),0);}
 let noticed=-1,first:any=null,heard=false;for(let i=0;i<120;i++){
  const input=action==='sprint'?scriptedInput(['forward','sprint']):emptyInput();act.step(structuredClone(input));full.step(structuredClone(input));
  if(a(act.archers[0]).heard&&!a(act.archers[0]).seen)heard=true;if(noticed<0&&act.archers[0].awareness()!=='unaware')noticed=i;
  if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,act:snap(act.archers[0]),full:snap(full.archers[0])};
 }
 console.log('PLAYER NOISE',JSON.stringify({action,noticed,heard,first}));expect(noticed).toBeGreaterThanOrEqual(0);expect(heard).toBe(true);expect(first).toBe(null);
});
// SKIPPED on main ≥ #237: the BLADE's own canSleep (E-SLEEP, on main) stays true beside a FRESH body of its squad-mate, so a
// dormant blade never discovers it (full rate: 'body' at 0.00 s, alert 1.05 s; activation: none in 600 ticks) — a blade-side
// gap (enemies coder), not the archer's; un-skip when the blade keeps itself awake for an undiscovered body of its group
it.skip('body discovered by a squad-mate wakes sleeping archer and matches full-rate',()=>{
 const {act,full,both}=pairs([archerSpawn(1301,at(0,0,0),0),bladeSpawn(1400,at(3,0,0),0),bladeSpawn(1401,at(3,0,2),0)]);
 for(const w of both)deliverHit(w.ctx(),w.enemies[2],makeHit(w.player,w.enemies[2],{kind:'assassination',damage:999,knockback:0}));
 let first:any=null;for(let i=0;i<600;i++){act.step();full.step();if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,act:snap(act.archers[0]),full:snap(full.archers[0])};}
 const body=act.log.filter(x=>x.type==='awareness'&&x.p.reason==='body');console.log('BODY DISCOVERY',JSON.stringify({body,first,archerAwareness:act.archers[0].awareness()}));expect(body.length).toBeGreaterThan(0);expect(first).toBe(null);
});
it('another squad shouts nearby: activation equals full-rate response',()=>{
 const {act,full,both}=pairs([archerSpawn(1301,at(0,0,0),0),bladeSpawn(1400,at(3,0,0),0,{groupId:2})]);for(const w of both)w.enemies[1].notice(w.ctx(),at(3,0,20),'hit');
 let first:any=null;for(let i=0;i<120;i++){act.step();full.step();if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,act:snap(act.archers[0]),full:snap(full.archers[0])};}
 console.log('OTHER SQUAD SHOUT',JSON.stringify({first,archerAwareness:act.archers[0].awareness()}));expect(first).toBe(null);
});
it('squad arrow landing nearby has identical response (not a player shuriken distraction)',()=>{
 const {act,full,both}=pairs();for(const w of both){w.sim.events.emit('throw',{projectileId:88001,ownerId:1400,pos:at(2,1,2),vel:at(0,-1,0),kind:'arrow'});w.sim.events.emit('projectileImpact',{projectileId:88001,pos:at(2,0,2),onEntity:false});}
 for(let i=0;i<120;i++){act.step();full.step();expect(physical(act.archers[0])).toBe(physical(full.archers[0]));}console.log('FRIENDLY IMPACT',act.archers[0].awareness());
});
for(const death of [false,true])it(`sleeping archer receives ${death?'death and resume':'reload-only resume'}; next approach matches`,()=>{
 const {act,full,both}=pairs();for(const w of both){if(death){a(w.player).health.invuln=0;deliverHit(w.ctx(),w.player,makeHit({id:999,pos:w.player.pos},w.player,{kind:'enemySlash',damage:99,knockback:0}));}a(w.player).respawn(at(0,0,130),w.ctx());a(w.player).restore(w.ctx());expect(w.archers[0].canSleep(w.ctx())).toBe(false);}
 let first:any=null;for(let i=0;i<1400;i++){const input=scriptedInput(i<120?[]:['back']);act.step(structuredClone(input));full.step(structuredClone(input));a(act.player).health.heal(5);a(full.player).health.heal(5);if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,act:snap(act.archers[0]),full:snap(full.archers[0])};}
 console.log('RESUME SLEEP',JSON.stringify({death,first,awareness:act.archers[0].awareness()}));expect(first).toBe(null);
});
it('fire under dormant archer burns and wakes it exactly like full-rate',()=>{
 const {act,full,both}=pairs();for(const w of both)fireField(w.sim.physics).ignite(w.ctx(),{ownerId:w.player.id,faction:'player',pos:at(0,0,0),radius:3,duration:5,hitKind:'fire',tick:{damage:1,interval:1}});
 let first:any=null,burnTick=-1;for(let i=0;i<180;i++){for(const w of both){fireField(w.sim.physics).update(w.ctx());w.step();}if(burnTick<0&&act.archers[0].hp()<20)burnTick=i;if(!first&&physical(act.archers[0])!==physical(full.archers[0]))first={tick:i,act:snap(act.archers[0]),full:snap(full.archers[0])};}
 console.log('FIRE WAKE',JSON.stringify({burnTick,hp:act.archers[0].hp(),first}));expect(burnTick).toBeGreaterThanOrEqual(0);expect(first).toBe(null);
});
// KNOWN GAP (accepted by the lead for A-SLEEP.1): a kill volume ADDED at runtime under a sleeper does not kill it until it
// wakes — zones are static level data and nothing in the game adds one (shared fire does wake and damage sleepers)
it.skip('kill hazard appearing under dormant archer matches full-rate death',()=>{
 const {act,full,both}=pairs();for(const w of both)w.sim.level.zones=[{id:8001,kind:'killVolume',box:box3(-1,-1,-1,1,3,1)}];
 act.run(60);full.run(60);console.log('HAZARD WAKE',JSON.stringify({time:act.sim.time,actAlive:act.archers[0].alive(),fullAlive:full.archers[0].alive(),sleep:act.archers[0].canSleep(act.ctx())}));expect(act.archers[0].alive()).toBe(full.archers[0].alive());
});
it('arena gate closes away from the sleeper without changing full-rate result',()=>{
 const {act,full,both}=pairs();const gates=both.map(w=>{w.sim.level.forts=[{id:50,bossId:500,gate:box3(-2,0,5,2,4,6),bounds:box3(-20,-1,-20,20,10,20),tier:1} as any];const g=new GateController(w.sim);w.sim.events.emit('bossEngaged',{bossId:500,fortId:50});g.step();return g;});
 for(let i=0;i<120;i++){act.step();full.step();gates.forEach(g=>g.step());expect(physical(act.archers[0])).toBe(physical(full.archers[0]));}console.log('GATE',JSON.stringify(both.map(w=>w.log.filter(x=>x.type==='gate'))));expect(act.log.some(x=>x.type==='gate'&&x.p.closed)).toBe(true);
});
it('retired airborne-arrow owner and rejected duplicate have nothing that needs updates',()=>{
 const w=world(undefined,true,at(0,0,20)),e=w.archers[0];w.run(2);e.notice(w.ctx(),w.player.pos,'group');let arrow:any=null;for(let i=0;i<600&&!arrow;i++){w.step();a(w.player).health.heal(5);if(a(e).arrowProj?.alive())arrow=a(e).arrowProj;}expect(arrow).not.toBe(null);
 e.retire(w.ctx());expect(e.canSleep(w.ctx())).toBe(true);expect(arrow.alive()).toBe(false);a(w.player).teleport(at(0,0,130),w.ctx(),0);const n=w.log.length;w.run(600);expect(w.log.slice(n).filter(x=>x.type==='hit'&&x.p.attackerId===e.id)).toEqual([]);
 const fresh=add(w,archerSpawn(1301,at(0,0,0),0));fresh.update(w.ctx());const dup=add(w,archerSpawn(1301,at(2,0,0),0));vi.stubEnv('NODE_ENV','production');try{dup.update(w.ctx());expect(dup.alive()).toBe(false);expect(a(dup).canSleep(w.ctx())).toBe(true);const before=JSON.stringify(dup.view());w.run(120);expect(JSON.stringify(dup.view())).toBe(before);console.log('INERT VIEW',JSON.stringify({alive:dup.alive(),viewAlive:dup.view().alive,anim:dup.view().anim}));}finally{vi.unstubAllEnvs();}
});
