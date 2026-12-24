import { expect, test, vi } from 'vitest';
import type { Solid } from '../../../core/contract';
import { box3, distXZ } from '../../../core/math';
import type { ShogunMaster } from '..';
import { squadFor } from '../../enemies';
import type { HeavyActor } from '../../heavy';
import { claimTeleportLock, intervalOf, reserveInterval, teleportLockRecord, wantTeleportLock, type PhantomActor } from '../../phantom';
import type { HollowRonin } from '../../ronin';
import { fireField } from '../../shared/fire';
import { SHOGUN, SHOGUN_MASTER } from '../../shared/tuning';
import { at, debugOf, far, markRetired, rig, scriptedInput, snapshot, type Body, type Kind, type Rig } from './resume2Rig';

type State = { gateClosed?: boolean; dead?: boolean; retired?: boolean; hitFilter?: unknown; lastPlayerDamage?: number; respawned?: boolean; stoodDown?: boolean; resetDue?: boolean; shoutIn?: number|null };
const priv = (a: Body) => a as unknown as State;
const open = (w: Rig) => !w.gate.isClosed(w.fort);
const oldEffects = (w: Rig) => ({ bolts:w.sim.projectiles.filter(p=>p.alive() && p.view().owner==='enemy'), fire:fireField(w.sim.physics).views() });
function armFire(w: Rig, requireBurn: boolean) {
  const m=w.boss as ShogunMaster;
  const guard=w.group[1];
  // Keep a guard present and enrolled, but not in the firing lane.
  w.run(70);
  w.damage(m,SHOGUN_MASTER.hp*0.45);
  w.run(30);
  expect(m.debugStartAttack('fire',w.ctx())).not.toBe(false);
  expect(w.until(()=>oldEffects(w).bolts.length>0,300)).toBe(true);
  expect(m.debug().state).toMatch(/cast|levitate/);
  if(requireBurn) {
    // Move off the traced bolt after release; it hits the wall/ground and starts real burning.
    w.teleport(at(4,0,-8));
    expect(w.until(()=>oldEffects(w).fire.length>0,480)).toBe(true);
    for(let i=0; i<480 && !oldEffects(w).bolts.length; i++) {
      if(m.debug().state==='idle') m.debugStartAttack('fire',w.ctx());
      w.step();
    }
    expect(oldEffects(w).bolts.length).toBeGreaterThan(0);
    expect(oldEffects(w).fire.length).toBeGreaterThan(0);
  }
  return {m,guard};
}
function claims(w:Rig,a:Body) {
  const sq=squadFor(w.sim.physics,w.spawns[0].groupId);
  return { member:sq.members.has(a.id), melee:sq.melee.has(a.id), throw:sq.throwers.has(a.id), climb:sq.climbers.has(a.id), ring:sq.ringers.has(a.id), slot:sq.slots.has(a.id), phantomInterval:intervalOf(sq,a.id), lock:teleportLockRecord(sq).holder===a.id, priority:teleportLockRecord(sq).priority===a.id };
}
function noClaims(w:Rig,a:Body) { expect(Object.values(claims(w,a)).every(x=>x===false||x===null)).toBe(true); }
const damageFrom = (w:Rig,from:number,id:number)=>w.events('hit').filter(e=>e.frame>=from && e.p.attackerId===id && e.p.targetId===w.player.id);

for(const burning of [false,true]) test(`retire Master in active cast: ${burning?'patch and live bolt':'first live bolt'} stop immediately`,()=>{
  const w=rig('master',at(0,0,-8));
  const {m}=armFire(w,burning);
  const before=oldEffects(w);
  const target=burning ? before.fire[0].pos : { ...w.player.pos };
  expect(w.gate.isClosed(w.fort)).toBe(true);
  const f=w.frame;
  const old=w.group;
  old.forEach(a=>markRetired(a,w.ctx()));
  expect(oldEffects(w).fire).toHaveLength(0);
  expect(before.bolts.every(p=>!p.alive())).toBe(true);
  expect(open(w)).toBe(true);
  expect(w.events('bossDisengaged').filter(e=>e.frame===f)).toHaveLength(1);
  // Keep the player on the old damage lane/patch but put the replacement forward into the far-shrine control.
  w.remove(old);
  w.teleport(target);
  w.run(85);
  console.log('hazard retire',burning,'bolts',before.bolts.length,'patches',before.fire.length,'old damage',damageFrom(w,f,m.id).map(e=>e.p.damage));
  expect(damageFrom(w,f,m.id)).toHaveLength(0);
  w.teleport(far);
  w.addFresh();
  expect(priv(w.boss).gateClosed).toBe(false);
});

function armRonin(w:Rig,phase:'vanish'|'leap'|'bodyless') {
  const r=w.boss as HollowRonin, ph=w.group.slice(1) as PhantomActor[];
  if(phase==='vanish') {
    w.run(10);
    w.damage(r,35);
    // Start a real portal plan, then allow the production sequence to tick.
    expect(r.debugStartAttack('step',w.ctx())).toBe(true);
    const vanish = w.events('teleport').find(e=>e.p.actorId===r.id && e.p.phase==='vanish');
    expect(vanish).toBeDefined();
    return r;
  }
  for(const p of ph) p.notice(w.ctx(),w.player.pos,'group');
  expect(w.until(()=>ph.some(p=>phase==='leap'?p.debug().seq==='leap':!p.alive()&&!priv(p).dead),700)).toBe(true);
  return ph.find(p=>phase==='leap'?p.debug().seq==='leap':!p.alive()&&!priv(p).dead)!;
}

for(const moment of ['cast','master-heavy','vanish','leap','legacy'] as const) for(const distance of [25,150]) test(`${moment}: death / retire then fresh matches load for 600 ticks at ${distance} m`,()=>{
  const kind: Kind=moment==='cast'||moment==='master-heavy'?'master':moment==='legacy'?'legacy':'ronin';
  const a=rig(kind,at(0,0,-8),true,true);
  let active:Body=a.boss;
  if(moment==='cast') armFire(a,false);
  else if(moment==='vanish'||moment==='leap') active=armRonin(a,moment);
  else if(moment==='master-heavy') {
    const h=a.group[1];
    a.run(3);
    a.teleport(at(-6.1,0,3));
    h.notice(a.ctx(),a.player.pos,'hit');
    expect(a.until(()=>a.events('enemyTelegraph').some(e=>e.p.enemyId===h.id),600)).toBe(true);
    active=h;
  } else a.run(85);
  expect(a.boss.bossInfo().engaged).toBe(true);
  const atDeath=a.frame, old=a.group;
  a.killPlayer(); expect(a.player.alive()).toBe(false);
  a.run(60);
  if(moment!=='master-heavy') expect(a.events('bossEngaged').filter(e=>e.frame>atDeath)).toHaveLength(0);
  expect(open(a)).toBe(true);
  expect(a.boss.hp()).toBe(a.boss.maxHp());
  expect(a.boss.bossInfo().phase).toBe(1);
  if(moment==='cast') expect(oldEffects(a).fire).toHaveLength(0);
  if(moment==='vanish') expect(a.events('teleportCancelled').some(e=>e.frame>=atDeath && e.p.actorId===active.id)).toBe(true);
  if(moment==='leap') expect((active as PhantomActor).debug().seq).toBe('none');
  // Actual protocol: retire and remove old identities before inserting the group or respawning the Player.
  old.forEach(x=>markRetired(x,a.ctx()));
  old.filter(x=>x!==a.boss || kind==='ronin').forEach(x=>noClaims(a,x));
  a.remove(old);
  const shrine=at(0,0,a.spawns[0].pos.z-distance);
  a.addFresh();
  a.player.respawn(shrine,a.ctx());
  const b=rig(kind,shrine,true,true);
  const trace = (w:Rig) => {
    const out=[];
    for(let i=0;i<600;i++) {
      w.step();
      // Accumulated clocks, camera and player entrance effects are irrelevant; compare the actors/gate/projectiles.
      const {actors,gate,projectiles}=snapshot(w);
      out.push(JSON.stringify({actors,gate,projectiles}));
    }
    return out;
  };
  const aa=trace(a), bb=trace(b), mismatch=aa.findIndex((x,i)=>x!==bb[i]);
  console.log('fresh parity',moment,distance,'mismatch',mismatch,'death',atDeath,'active id',active.id);
  expect(mismatch).toBe(-1);
  expect(a.player.alive()).toBe(true);
});

// (B-RESUME.3 ruling 4) removing a LIVING boss without `retire` is unsupported — the game must call `retire`; only the
// retire=true cases are pinned.
for(const kind of ['master','ronin','legacy'] as const) for(const retire of [true]) test(`${kind}: player-first, same-step mid-swipe replacement, retire=${retire}`,()=>{
  const w=rig(kind,at(0,0,-8));
  const old=w.group, previous=w.boss;
  w.run(8);
  expect(w.gate.isClosed(w.fort)).toBe(true);
  previous.pos={...previous.pos,x:9};
  const p=w.spawns[0].pos;
  w.teleport(at(p.x,0,p.z-1.62));
  w.step(scriptedInput(['attack'],['attack']));
  w.step(scriptedInput([],[],['attack']));
  expect(w.events('swipe').some(e=>e.p.ownerId===w.player.id)).toBe(true);
  w.run(2); // the real light swipe's first damage frame, with player FIRST in the sim order
  const now=w.frame;
  if(retire) old.forEach(a=>markRetired(a,w.ctx()));
  const immediateOpen=open(w);
  w.remove(old);
  w.addFresh();
  const fresh=w.boss;
  const calls:{frame:number; firstUpdate:boolean}[]=[];
  let updated=false;
  const update=fresh.update.bind(fresh), hit=fresh.receiveHit.bind(fresh);
  fresh.update=ctx=>{updated=true;update(ctx);};
  fresh.receiveHit=(h,c)=>{calls.push({frame:w.frame, firstUpdate:updated});return hit(h,c);};
  w.run(28);
  const timeline=w.log.filter(e=>e.frame>=now && ['bossEngaged','bossDisengaged','gate','hit'].includes(e.type));
  const state={ immediateOpen, controller:w.gate.isClosed(w.fort), reported:priv(fresh).gateClosed, freshEngaged:fresh.bossInfo().engaged, calls, oldRetired:priv(previous).retired };
  console.log('swap',kind,retire,state, timeline.map(e=>[e.frame,e.type]));
  expect(calls[0]).toEqual({frame:now,firstUpdate:false});
  expect(fresh.bossInfo().engaged).toBe(true);
  if(retire) {
    expect(immediateOpen).toBe(true);
    expect(state.controller).toBe(true);
    if(kind!=='legacy') expect(state.reported).toBe(true);
    expect(timeline.filter(e=>e.type==='bossDisengaged').map(e=>e.frame)).toEqual([now]);
  } else {
    // A missing retire must NOT let the old controller state disagree with the new actor indefinitely.
    expect(!!priv(previous).retired || kind==='legacy' || state.reported===state.controller).toBe(true);
  }
});

for(const [kind,index] of [['master',1],['ronin',0],['ronin',1]] as const) test(`removed predecessor fallback ${kind}[${index}] clears only the removed id's claims`,()=>{
  const w=rig(kind,far);
  const old=w.group[index], sibling=w.make({...w.spawns[index],id:1789,pos:at(6,0,8)});
  w.sim.add(sibling); w.run(2);
  const sq=squadFor(w.sim.physics,w.spawns[0].groupId);
  expect(sq.requestMelee(old.id)).toBe(true);
  expect(sq.requestClimb(sibling.id)).toBe(true);
  sq.ringers.add(old.id); sq.slots.set(old.id,at(2,0,2));
  sq.reserveSlash(old.id,w.sim.time+.5); sq.reserveInterval('old',old.id,w.sim.time,w.sim.time+.5);
  sq.reserveInterval('other',sibling.id,w.sim.time,w.sim.time+.5);
  if(kind==='ronin') {claimTeleportLock(sq,old.id);wantTeleportLock(sq,old.id,true);reserveInterval(sq,old.id,w.sim.time,w.sim.time+.5);}
  const before=claims(w,old);
  w.remove([old]); const fresh=w.make(w.spawns[index]); w.sim.add(fresh); fresh.update(w.ctx());
  const after=claims(w,fresh);
  console.log('fallback claims',kind,index,before,after,'interval count',sq.intervalCount());
  expect(sq.members.get(old.id)).toBe(fresh);
  expect(after).toEqual({member:true,melee:false,throw:false,climb:false,ring:false,slot:false,phantomInterval:null,lock:false,priority:false});
  expect(sq.intervalCount()).toBe(1);
  expect(sq.climbers.has(sibling.id)).toBe(true);
});

test('without retire the old Master projectile survives the same-id swap and can hit',()=>{
  const w=rig('master',at(0,0,-8));
  const {m}=armFire(w,false);
  const old=oldEffects(w).bolts[0];
  const who=old.id, start=w.frame;
  w.remove(w.group); w.addFresh();
  expect(w.until(()=>w.events('projectileImpact').some(e=>e.p.projectileId===who && e.p.onEntity),105)).toBe(true);
  const oldImpact=w.events('projectileImpact').find(e=>e.p.projectileId===who && e.p.onEntity)!;
  const hit=damageFrom(w,start,m.id).find(e=>e.frame===oldImpact.frame&&e.p.kind==='enemyFire');
  console.log('no-retire orphan',who,'ticks',oldImpact.frame-start,'pips',hit?.p.damage);
  expect(hit?.p.damage).toBe(1);
});

function counts(w:Rig) {
  const map=(w.sim.events as unknown as {handlers:Map<string,Set<unknown>>}).handlers;
  return Object.fromEntries([...map].filter(([,s])=>s.size).map(([k,s])=>[k,s.size] as const).sort());
}
// (footwork) the master's handlers: playerDamaged, throw, gate, and the player's `swipe` (the reactive step reads combat's event);
// (announced tells) + `playerDied` on the master and the Ronin: a pending tell is settled on the tick he dies
// (hurt only in his hall) + a second `throw` on the master: it notes where the player let each throw go
const specs: [Kind,number,number][] = [['master',0,6],['master',1,4],['ronin',0,2],['ronin',1,2],['legacy',0,0]];
for(const [kind,index,n] of specs) test(`${kind}[${index}] uninstalls ${n} bus handlers and is idempotent`,()=>{
  const w=rig(kind,far,false);
  w.step(); // baseline includes the Player's handlers and the gate controller
  const before=counts(w);
  const a=w.group[index];
  w.sim.add(a); w.step();
  const live=counts(w);
  if(kind==='master'&&index===1) (a as HeavyActor).setHitFilter(()=>true);
  const sum=(m:ReturnType<typeof counts>)=>Object.values(m).reduce((t,v)=>t+Number(v),0);
  expect(sum(live)-sum(before)).toBe(n);
  markRetired(a,w.ctx());
  expect(counts(w)).toEqual(before);
  if(kind==='master'&&index===1) expect(priv(a).hitFilter).toBeNull();
  w.remove([a]);
  const watch = () => ({view:a.view(),debug:debugOf(a),private:{...Object.fromEntries(['gateClosed','lastPlayerDamage','respawned','stoodDown','resetDue'].map(k=>[k,priv(a)[k as keyof State]]))}});
  const beforeEmit=structuredClone(watch());
  w.sim.events.emit('playerDamaged',{hp:4,maxHp:5,amount:1});
  w.sim.events.emit('gate',{fortId:w.fort,closed:true});
  w.sim.events.emit('playerRespawn',{pos:{...w.player.pos}});
  w.sim.events.emit('bossDefeated',{fortId:w.fort,enemyId:w.boss.id});
  w.sim.events.emit('bossDisengaged',{fortId:w.fort,enemyId:w.boss.id});
  w.sim.events.emit('throw',{ownerId:1,projectileId:10031,pos:at(0,0,0),vel:at(0,0,1),kind:'fireBolt'});
  const out=w.log.length;
  markRetired(a,w.ctx()); a.update(w.ctx());
  expect(watch()).toEqual(beforeEmit);
  expect(w.log.length).toBe(out);
  expect(counts(w)).toEqual(before);
  console.log('handlers',kind,index,sum(before),sum(live),sum(counts(w)));
});

for(const [kind,index] of [['master',1],['ronin',0],['ronin',1]] as const) test(`live same-id ${kind}[${index}]: dev rejects, production must not overwrite or attack`,()=>{
  const w=rig(kind,at(0,0,-6),false);
  const old=w.group[index], duplicate=w.make(w.spawns[index]);
  w.sim.add(old); w.run(3);
  const sq=squadFor(w.sim.physics,w.spawns[0].groupId);
  expect(sq.requestMelee(old.id)).toBe(true);
  w.sim.add(duplicate);
  if(!import.meta.env.PROD) {
    expect(()=>duplicate.update(w.ctx())).toThrow(/same-id live duplicate/);
    expect(sq.members.get(old.id)).toBe(old);
    expect(sq.melee.has(old.id)).toBe(true);
  } else {
    const error=vi.spyOn(console,'error').mockImplementation(()=>{});
    try {
      duplicate.update(w.ctx());
      const replaced=Object.is(sq.members.get(old.id),duplicate);
      // The old object stays live and present, displaced so only the duplicate can threaten the Player.
      old.pos={...old.pos,x:old.pos.x+14};
      duplicate.notice(w.ctx(),w.player.pos,'boss');
      let reported=0;
      const say=w.sim.events.on('enemyTelegraph',e=>{if(e.enemyId===old.id && Object.is(sq.members.get(old.id),duplicate)) reported++;});
      for(let i=0;i<480;i++) { w.player.heal(w.player.maxHp()); w.step(); }
      say();
      console.log('PROD duplicate',kind,index,{logs:error.mock.calls.length,replaced,alive:duplicate.alive(),reported, oldPresent:w.sim.actors.includes(old), heldBySameId:sq.melee.has(old.id), state:debugOf(duplicate)});
      expect(error).toHaveBeenCalledTimes(1);
      expect(replaced).toBe(false);
      expect(duplicate.alive()).toBe(false);
      expect(reported).toBe(0);
    } finally { error.mockRestore(); }
  }
});

test('dead Heavy drops all four handlers before retire, including both boss handlers',()=>{
  const w=rig('master',far,false); w.step();
  const before=counts(w); const h=w.group[1];
  w.sim.add(h); w.step();
  // (LeashStretch: a blow from beyond his stretched leash costs him nothing: the player stands 2 m before him for this one, then is far away again)
  const away={...w.player.pos};
  Object.assign(w.player.pos,at(h.pos.x,h.pos.y,h.pos.z-2));
  const lethal=w.damage(h,10000,'drop');
  Object.assign(w.player.pos,away);
  expect(lethal.killed).toBe(true);
  expect(h.alive()).toBe(false);
  expect(counts(w)).toEqual(before);
  const n=w.log.length;
  markRetired(h,w.ctx());
  expect(w.log.length).toBe(n);
  expect(counts(w)).toEqual(before);
});

const cage=(c:{x:number;z:number}):Solid[]=>{
  const h=1.2,t=.25;
  const wall=(id:number,x0:number,z0:number,x1:number,z1:number):Solid=>({id,box:box3(x0,0,z0,x1,3,z1),material:'wood'});
  return [wall(8101,c.x-h-t,c.z-h-t,c.x+h+t,c.z-h),wall(8102,c.x-h-t,c.z+h,c.x+h+t,c.z+h+t),wall(8103,c.x-h-t,c.z-h,c.x-h,c.z+h),wall(8104,c.x+h,c.z-h,c.x+h+t,c.z+h)];
};
test('living leash must not blink a blocked Master; the later death must',()=>{
  const w=rig('master'); w.run(75); w.teleport(far);
  expect(w.until(()=>open(w),600)).toBe(true);
  const c=at(0,0,-4); w.boss.pos=c; w.sim.physics.setDynamicSolids(cage(c));
  const first=w.frame; w.run(300);
  const blinks=(since:number)=>w.events('teleport').filter(e=>e.frame>=since && e.p.actorId===w.boss.id && e.p.phase==='appear' && e.p.duration===0);
  expect(blinks(first)).toHaveLength(0);
  expect(distXZ(w.boss.pos,w.spawns[0].pos)).toBeGreaterThan(8);
  w.killPlayer(); const death=w.frame; w.run(240);
  expect(blinks(death)).toHaveLength(1);
  expect(distXZ(w.boss.pos,w.spawns[0].pos)).toBeLessThan(2);
  console.log('Master blocked leash then death',blinks(first).map(e=>e.frame));
});
test('living leash keeps Phantom damage; a new queued shout cannot engage dead Player',()=>{
  const w=rig('ronin'); w.run(12);
  const ph=w.group[1] as PhantomActor;
  w.damage(ph,8,'drop'); expect(ph.hp()).toBe(16);
  w.teleport(far); expect(w.until(()=>open(w),900)).toBe(true);
  w.run(80);
  const hp=ph.hp(); expect(hp).toBe(16);
  // Queue a shout from unaware (the sibling has never seen the player at its new post).
  const q=rig('ronin',far); q.run(15);
  const sibling=q.group[1] as PhantomActor;
  sibling.notice(q.ctx(),at(0,0,-5),'hit');
  expect(priv(sibling).shoutIn).not.toBeNull();
  q.killPlayer(); const f=q.frame; q.run(60);
  expect(q.events('bossEngaged').filter(e=>e.frame>=f)).toHaveLength(0);
  expect(open(q)).toBe(true);
  expect(sibling.hp()).toBe(24);
  console.log('Phantom living leash 16 →',hp,'death beat engages',q.events('bossEngaged').length);
});
test('Heavy queued shout must not re-engage the Master over a dead Player',()=>{
  const w=rig('master',at(0,0,-8));
  w.run(3);
  const h=w.group[1];
  w.teleport(at(-6.1,0,3));
  h.notice(w.ctx(),w.player.pos,'hit');
  expect(w.until(()=>w.events('enemyTelegraph').some(e=>e.p.enemyId===h.id),600)).toBe(true);
  expect(priv(h).shoutIn).not.toBeNull();
  const death=w.frame;
  w.killPlayer(); expect(w.player.alive()).toBe(false);
  const closedDuring:number[]=[];
  for(let i=0;i<60;i++){w.step();if(!open(w))closedDuring.push(i);}
  const timeline=w.log.filter(e=>e.frame>=death && ['bossEngaged','bossDisengaged','gate'].includes(e.type));
  console.log('Heavy death-beat alarm',{death, timeline:timeline.map(e=>[e.frame-death,e.type,e.p]),closedDuring});
  expect(w.events('bossEngaged').filter(e=>e.frame>=death)).toHaveLength(0);
  expect(closedDuring).toHaveLength(0);
});

test('clean Master after retire, same-step re-entry closes once and gives a full 0.5 s slash tell',()=>{
  const w=rig('master',at(0,0,3.9));
  w.run(8);
  const old=w.group;
  expect(w.gate.isClosed(w.fort)).toBe(true);
  old.forEach(a=>markRetired(a,w.ctx()));
  expect(open(w)).toBe(true);
  w.remove(old); w.addFresh();
  expect(priv(w.boss).gateClosed).toBe(false);
  const start=w.frame;
  w.step();
  expect(w.gate.isClosed(w.fort)).toBe(true);
  expect(priv(w.boss).gateClosed).toBe(true);
  const tells=()=>w.events('enemyTelegraph').filter(e=>e.frame>=start&&e.p.enemyId===w.boss.id);
  expect(w.until(()=>damageFrom(w,start,w.boss.id).length>0,240)).toBe(true);
  const notice=tells()[0]; const damage=damageFrom(w,start,w.boss.id)[0];
  console.log('fresh gate and slash', notice.p.kind,notice.p.duration,'damage after',damage.frame-notice.frame,'ticks');
  expect(notice.p.kind).toBe('slash'); expect(notice.p.duration).toBe(.5);
  expect(damage.frame-notice.frame).toBeGreaterThanOrEqual(30);
});

for(const moment of ['cast','windup','vanish','leap','legacy'] as const) test(`retire without a death beat at ${moment}: new group vs load for 600 ticks`,()=>{
  const kind:Kind=moment==='cast'||moment==='windup'?'master':moment==='legacy'?'legacy':'ronin';
  const a=rig(kind,at(0,0,-8));
  if(moment==='cast') armFire(a,true);
  else if(moment==='vanish'||moment==='leap') armRonin(a,moment);
  else if(moment==='windup') {
    const h=a.group[1]; a.run(3); a.teleport(at(-6.1,0,3)); h.notice(a.ctx(),a.player.pos,'hit');
    expect(a.until(()=>a.events('enemyTelegraph').some(e=>e.p.enemyId===h.id),600)).toBe(true);
  } else a.run(85);
  const old=a.group;
  old.forEach(x=>markRetired(x,a.ctx()));
  old.filter(x=>x!==a.boss || kind==='ronin').forEach(x=>noClaims(a,x));
  expect(open(a)).toBe(true);
  a.remove(old); a.teleport(far); a.addFresh();
  const b=rig(kind,far);
  let first=-1;
  for(let i=0;i<600;i++) {
    a.step(); b.step();
    const snap=(w:Rig)=>{const {actors,gate,projectiles}=snapshot(w);return JSON.stringify({actors,gate,projectiles});};
    if(first<0 && snap(a)!==snap(b)) first=i;
  }
  console.log('direct retire parity',moment,'mismatch',first);
  expect(first).toBe(-1);
});

test('legacy already leashed keeps phase/HP while alive, then the death resets it',()=>{
  const w=rig('legacy'); w.run(30);
  for(let i=0;i<6;i++) w.damage(w.boss,SHOGUN.hp*.08/SHOGUN.damageTakenMul);
  expect(w.boss.bossInfo().phase).toBe(2);
  w.teleport(far); expect(w.until(()=>open(w),600)).toBe(true); w.run(40);
  const h=w.boss.hp(); const phase=w.boss.bossInfo().phase;
  w.killPlayer(); w.run(60);
  console.log('already-leashed legacy',h,phase,'→',w.boss.hp(),w.boss.bossInfo().phase);
  expect(h).toBeCloseTo(249.6); expect(phase).toBe(2);
  expect(w.boss.hp()).toBe(480); expect(w.boss.bossInfo().phase).toBe(1);
});
