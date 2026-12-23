import { it, expect, vi } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { box3, distXZ, wrapAngle } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { arena, archerSpawn, at, factory, flatLevel, solid, type Arena } from './testkit';
import { ArcherActor } from './archer';
const a=(x:unknown):any=>x;
const hc=(w:Arena)=>[...a(w.sim.events).handlers.values()].reduce((n:number,s:any)=>n+s.size,0);
const POST=at(0,0,0),FAR=at(0,0,150),NEAR=at(0,0,20);
const spawn=()=>archerSpawn(1101,POST,0);
function setup(p=NEAR){const w=arena([spawn()],p);w.step();return w;}
function until(w:Arena,p:()=>boolean,max=900){let n=0;for(;n<max&&!p();n++){w.step();a(w.player).health.heal(5);}expect(p(),JSON.stringify(w.archers[0].debug())).toBe(true);return n;}
function fresh(w:Arena,s=spawn()){const e=factory(s,w.sim.level,{shuriken:w.kit.shuriken}) as ArcherActor;w.sim.add(e);return e;}
function remove(w:Arena,e:ArcherActor){w.sim.actors.splice(w.sim.actors.indexOf(e),1);}
function shot(w:Arena,stage:'draw'|'arrow'){w.alertAll();const e=w.archers[0];until(w,()=>stage==='draw'?e.debug().shot==='draw':!!a(e).arrowProj?.alive());return a(e).arrowProj;}
function corner(){const level=flatLevel([solid(box3(-3,0,1,3,5,2)),solid(box3(1,0,-3,2,5,2))]);const s=archerSpawn(740,at(.3,0,.4),-Math.PI*.75);const w=arena([s],at(-.6,0,-.6),{level,playerYaw:Math.PI/4});w.run(.1);w.alertAll();until(w,()=>a(w.archers[0]).holdsMelee);return {w,s};}
function mine(w:Arena,n:number,id:number){return w.log.slice(n).filter(x=>['ownerId','enemyId','attackerId'].some(k=>x.p[k]===id));}

for(const moment of ['draw','arrow','jab','displaced','scan'] as const) it(`retire at ${moment}: handlers claims and 600 silent ticks`,()=>{
 const w=moment==='jab'?corner().w:setup(moment==='scan'?FAR:moment==='displaced'?at(0,0,9):NEAR);const e=w.archers[0];
 if(moment==='draw'||moment==='arrow')shot(w,moment);
 if(moment==='displaced'){w.alertAll();until(w,()=>distXZ(e.pos,POST)>1,900);}
 if(moment==='scan'){e.setWatch([at(20,0,0),at(-20,0,0),at(0,0,-20)]);w.run(3);}
 const arrow=a(e).arrowProj,atTick=Math.round(w.sim.time/dt),before=hc(w),sq=a(e).squad,own=a(e).unlisten.length;
 const hp=a(w.player).health.hp;const oldPos={...e.pos};e.retire(w.ctx());e.retire(w.ctx());remove(w,e);
 expect(e.alive()).toBe(false);if(arrow)expect(arrow.alive()).toBe(false);expect(own).toBe(4);expect(hc(w)).toBe(before-4);
 expect(e.landings()).toEqual([]);expect(a(e).book.arrivals.has(e.id)).toBe(false);expect(sq.melee.has(e.id)).toBe(false);expect(sq.slots.has(e.id)).toBe(false);
 const n=w.log.length;for(let i=0;i<600;i++){w.step();e.update(w.ctx());}
 expect(mine(w,n,e.id)).toEqual([]);expect(a(w.player).health.hp).toBe(hp);expect(e.pos).toEqual(oldPos);
 const ehp=e.hp();expect(deliverHit(w.ctx(),e,makeHit(w.player,e,{kind:'swipe',damage:5,knockback:0})).applied).toBe(false);expect(e.hp()).toBe(ehp);
 console.log('ARCH RETIRE',JSON.stringify({moment,tick:atTick,pos:oldPos,bus:[before,before-4],hp,events:mine(w,n,e.id).length}));
});

it('explicit baseline count before construction, after first update, after retire',()=>{
 const w=arena([],FAR);w.step();const baseline=hc(w),e=fresh(w);expect(hc(w)).toBe(baseline);w.step();expect(hc(w)).toBe(baseline+4);e.retire(w.ctx());expect(hc(w)).toBe(baseline);console.log('ARCH BUS',baseline,baseline+4,hc(w));
});
for(const reason of ['noise','group','hit'] as const)it(`retired archer ignores notice(${reason})`,()=>{
 const w=setup(FAR),e=w.archers[0];e.retire(w.ctx());remove(w,e);const n=w.log.length,before=e.debug();e.notice(w.ctx(),at(3,0,3),reason);
 console.log('RETIRED NOTICE',JSON.stringify({reason,before:before.awareness,after:e.awareness(),events:mine(w,n,e.id)}));
 expect(mine(w,n,e.id)).toEqual([]);expect(e.debug()).toEqual(before);
});
it('removed-without-retire archer has no surviving arrow or subscriptions after same-step replacement',()=>{
 const w=setup(),old=w.archers[0];const arrow=shot(w,'arrow'),id=arrow.id;const t=w.sim.time;remove(w,old);const e=fresh(w);e.update(w.ctx());
 const before=a(w.player).health.hp,n=w.log.length;for(let i=0;i<120;i++)w.step();
 console.log('ARCH FALLBACK',JSON.stringify({t,oldId:old.id,arrow:id,oldRetired:old.isRetired(),oldHandlers:a(old).unlisten?.length,hpBefore:before,hpAfter:a(w.player).health.hp,impacts:w.log.slice(n).filter(x=>x.p.projectileId===id),hits:w.log.slice(n).filter(x=>x.type==='hit')}));
 expect(old.isRetired()).toBe(true);expect(a(old).unlisten??[]).toHaveLength(0);expect(arrow.alive()).toBe(false);
 expect(w.log.slice(n).filter(x=>x.type==='hit'&&x.time<t+.7&&x.p.targetId===w.player.id)).toEqual([]);
});
for(const kind of ['draw','jab'] as const)it(`late OLD retire cannot cancel FRESH ${kind} claims`,()=>{
 const c=kind==='jab'?corner():null,w=c?.w??setup(),old=w.archers[0];if(kind==='draw')shot(w,'draw');
 remove(w,old);const e=fresh(w,c?.s??spawn());e.notice(w.ctx(),w.player.pos,'group');
 until(w,()=>kind==='draw'?e.debug().shot==='draw':a(e).holdsMelee);const sq=a(e).squad;
 const before={member:sq.members.get(e.id)===e,token:sq.melee.has(e.id),book:a(e).book.arrivals.has(e.id),land:e.landingWindows(),slash:[...sq.slashAt]};
 old.retire(w.ctx());const after={member:sq.members.get(e.id)===e,token:sq.melee.has(e.id),book:a(e).book.arrivals.has(e.id),land:e.landingWindows(),slash:[...sq.slashAt]};
 console.log('LATE OLD RETIRE',JSON.stringify({kind,time:w.sim.time,before,after}));expect(after).toEqual(before);
});
it('production live same-id duplicate is inert without overwriting membership',()=>{
 const w=setup(FAR),old=w.archers[0],sq=a(old).squad;const baseline=hc(w);const e=fresh(w);vi.stubEnv('NODE_ENV','production');
 try {expect(()=>e.update(w.ctx())).not.toThrow();console.log('LIVE DUP',JSON.stringify({oldAlive:old.alive(),newAlive:e.alive(),memberIsOld:sq.members.get(old.id)===old,memberIsNew:sq.members.get(old.id)===e,handlersBefore:baseline,handlersAfter:hc(w)}));expect(e.alive()).toBe(false);expect(sq.members.get(old.id)).toBe(old);expect(hc(w)).toBe(baseline);}finally{vi.unstubAllEnvs();}
});
it('fresh same-id archer after proper retire matches level-load for 600 ticks and its first arrow hits',()=>{
 const w=setup();const old=w.archers[0];shot(w,'arrow');old.retire(w.ctx());remove(w,old);w.step();
 // (in both worlds he comes back 4 m off and is then at NEAR: under way, since nobody draws at a man who stands where he has just come back)
 const back=(q:Arena)=>{a(q.player).respawn(at(0,0,24),q.ctx());a(q.player).restore(q.ctx());Object.assign(q.player.pos,NEAR);};
 back(w);
 const v=arena([],NEAR);v.step();back(v);v.sim.time=w.sim.time;a(v.sim).idSeq=a(w.sim).idSeq;
 const e=fresh(w),b=fresh(v);const snap=(e:ArcherActor)=>JSON.parse(JSON.stringify({view:e.view(),debug:e.debug(),hp:e.hp()}));let first=-1;
 const n=w.log.length;for(let i=0;i<600;i++){if(i===60){e.notice(w.ctx(),w.player.pos,'group');b.notice(v.ctx(),v.player.pos,'group');}w.step();v.step();expect(snap(e),`tick ${i}`).toEqual(snap(b));if(first<0&&w.log.slice(n).some(x=>x.type==='hit'&&x.p.kind==='enemyArrow'))first=i;a(w.player).health.heal(5);a(v.player).health.heal(5);}
 console.log('FRESH PARITY',JSON.stringify({comparisons:600,firstArrowHitTick:first}));expect(first).toBeGreaterThanOrEqual(0);
});

for(const death of [true,false])for(const moment of ['draw','arrow'] as const)for(const away of [25,150])it(`${death?'death then':'reload-only'} resume at ${away}m during ${moment}; walk back in through fresh detection and normal tell`,()=>{
 const w=setup(),e=w.archers[0];shot(w,moment);const arrow=a(e).arrowProj;
 // Preserve real damage without interrupting the chosen shot state.
 a(e).health.damage(6);const hp=e.hp();
 if(death){a(w.player).health.invuln=0;deliverHit(w.ctx(),w.player,makeHit({id:999,pos:w.player.pos},w.player,{kind:'enemySlash',damage:99,knockback:0}));expect(w.player.alive()).toBe(false);expect(e.awareness()).toBe('unaware');expect(e.debug().meter).toBe(0);}
 a(w.player).respawn(at(0,0,away),w.ctx());a(w.player).restore(w.ctx());
 expect(e.awareness()).toBe('unaware');expect(e.debug().meter).toBe(0);if(arrow)expect(arrow.alive()).toBe(false);
 const n=w.log.length;w.run(10);expect(e.hp()).toBe(hp);expect(w.log.slice(n).filter(x=>x.type==='hit'&&x.p.targetId===w.player.id)).toEqual([]);
 const home=distXZ(e.pos,POST);expect(home).toBeLessThan(.7);
 const t=w.sim.time;let firstMeter=-1,alert=-1,firstTell=-1,firstRelease=-1;const atLog=w.log.length;
 for(let i=0;i<2600;i++){
   const go=w.player.pos.z>14;
   w.step(w.input(go?['back']:[]));
   if(firstMeter<0&&e.debug().meter>0)firstMeter=w.sim.time-t;
   if(alert<0&&e.awareness()==='alert')alert=w.sim.time-t;
   const tells=w.log.slice(atLog).filter(x=>x.type==='enemyTelegraph'&&x.p.enemyId===e.id&&x.p.kind==='shoot');
   const releases=w.log.slice(atLog).filter(x=>x.type==='throw'&&x.p.kind==='arrow'&&x.p.ownerId===e.id);
   if(tells.length)firstTell=tells[0].time-t;
   if(releases.length){firstRelease=releases[0].time-t;break;}
   a(w.player).health.heal(5);
 }
 console.log('WALK BACK',JSON.stringify({death,moment,away,home,hp,firstMeter,alert,firstTell,firstRelease,tells:w.log.slice(atLog).filter(x=>x.type==='enemyTelegraph')}));
 expect(firstMeter).toBeGreaterThanOrEqual(0);expect(alert).toBeGreaterThan(firstMeter);expect(firstTell).toBeGreaterThanOrEqual(alert-dt-1e-8);expect(firstRelease).toBeGreaterThan(firstTell+.5);
});
it('posted lookout resumes all three lane dwell directions after stand-down',()=>{
 const w=setup(FAR),e=w.archers[0],points=[at(20,0,0),at(-20,0,0),at(0,0,-20)];e.setWatch(points);w.run(4);
 e.notice(w.ctx(),at(3,0,3),'noise');w.step();w.sim.events.emit('playerRespawn',{pos:{...w.player.pos}});
 const start=a(e).watchT,covered=points.map(()=>0);let maxStep=0,last=a(e).watchT;
 for(let i=0;i<Math.ceil((e.scanCycle()+1)/dt);i++){w.step();maxStep=Math.max(maxStep,a(e).watchT-last);last=a(e).watchT;points.forEach((p,k)=>{if(Math.abs(wrapAngle(e.yaw-Math.atan2(p.x-e.pos.x,p.z-e.pos.z)))<.3)covered[k]++;});}
 console.log('SCAN',JSON.stringify({start,end:a(e).watchT,cycle:e.scanCycle(),maxStep,covered,pos:e.pos}));expect(covered.every(n=>n>30)).toBe(true);expect(maxStep).toBeLessThanOrEqual(dt+1e-8);
});
