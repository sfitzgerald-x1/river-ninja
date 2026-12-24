// The reviewer's B-RESUME.3 confirmation probes (rn-review-resume3), pinned for B-RESUME.4.
import { expect, test, vi } from 'vitest';
import type { HitInfo } from '../../../core/contract';
import { squadFor } from '../../enemies';
import { intervalOf, teleportLockRecord } from '../../phantom';
import { makeHit } from '../../shared/damage';
import { at, debugOf, far, rig, scriptedInput, type Body, type Kind, type Rig } from './resume2Rig';

const specs: [Kind,number,string][]=[['master',0,'Master'],['master',1,'Heavy'],['ronin',0,'Ronin'],['ronin',1,'Phantom'],['legacy',0,'legacy Shogun']];
// (pinned) run as a production build in the ordinary suite
vi.stubEnv('PROD', true);
const production=import.meta.env.PROD;
const priv=(a:Body)=>a as unknown as {inert:boolean;retired:boolean;shoutIn:number|null};
const hmap=(w:Rig)=>(w.sim.events as unknown as {handlers:Map<unknown,Set<unknown>>}).handlers;
const handlers=(w:Rig)=>[...hmap(w).values()].flatMap(s=>[...s]);
const hit=(w:Rig,a:Body,damage=15):HitInfo=>makeHit(w.player,a,{kind:'fire',damage,poiseDamage:0,knockback:0});
function register(w:Rig,a:Body){w.sim.add(a); w.step();}
function act(a:Body,w:Rig,via:'update'|'notice'|'receiveHit') {
  return via==='update'?a.update(w.ctx()):via==='notice'?a.notice(w.ctx(),w.player.pos,'group'):a.receiveHit(hit(w,a),w.ctx());
}

test('production mode verification',()=>{expect(production).toBe(true);});
for(const [kind,index,name] of specs) test(`${name}: established original survives a duplicate for 600 production ticks`,()=>{
  const w=rig(kind,far,false), original=w.group[index], copy=w.make(w.spawns[index]);
  register(w,original);
  const sq=squadFor(w.sim.physics,w.spawns[index].groupId);
  const has=sq.members.get(original.id)===original;
  if(has) {expect(sq.requestMelee(original.id)).toBe(true);sq.reserveInterval('sentinel',original.id,0,50);}
  const h=handlers(w); const view=JSON.stringify(copy.view()); const debug=JSON.stringify(debugOf(copy)); const hp=copy.hp();
  w.sim.add(copy); const start=w.log.length;
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    // Let a hit touch the duplicate first, not its update. Rejected duplicates must expose no damage, handlers or events.
    expect(copy.receiveHit(hit(w,copy),w.ctx()).applied).toBe(false);
    copy.notice(w.ctx(),w.player.pos,'group'); copy.update(w.ctx());
    expect(copy.alive()).toBe(false); expect(priv(copy).inert).toBe(true);
    expect(w.log.length).toBe(start); expect(handlers(w)).toEqual(h);
    expect(original.alive()).toBe(true);
    copy.retire?.(w.ctx());
    expect(w.log.length).toBe(start); expect(handlers(w)).toEqual(h);
    if(has) {expect(sq.members.get(original.id)).toBe(original);expect(sq.melee.has(original.id)).toBe(true);expect(sq.intervalCount()).toBe(1);}
    // Far court: keep the original's own natural squad decisions out of the duplicate probe.
    const n=w.log.length; w.run(600);
    const emitted=w.log.slice(n).filter(e=>e.type==='bossEngaged'||e.type==='enemyTelegraph'||e.type==='hit');
    const other=[sq.members.get(copy.id),teleportLockRecord(sq).holder,intervalOf(sq,copy.id)];
    console.log('established duplicate',name,{log:error.mock.calls.length,events:emitted.length,hBefore:h.length,hAfter:handlers(w).length,originalLive:original.alive(),copyLive:copy.alive(),originalOwns:other[0]===original});
    expect(error).toHaveBeenCalledTimes(1); expect(emitted).toHaveLength(0);
    expect(JSON.stringify(copy.view())).toBe(view); expect(JSON.stringify(debugOf(copy))).toBe(debug); expect(copy.hp()).toBe(hp);
    expect(handlers(w)).toEqual(h); if(has) expect(other[0]).toBe(original);
  } finally {error.mockRestore();}
});

for(const [kind,index,name] of specs) test(`${name}: death frees the id while the corpse is still in the sim`,()=>{
  const w=rig(kind,far,false), dead=w.group[index];
  register(w,dead);
  // (the stages) the Shogun master dies only in stage 2: his armour is cracked first, then the lethal hit
  const stages=dead as unknown as {stageNow?:()=>number;debugSetPhase?:(c:unknown,p:number)=>void;health:{hp:number}};
  if(stages.stageNow?.()===1){stages.debugSetPhase!(w.ctx(),3);stages.health.hp=1;}
  // (LeashStretch: a blow from beyond a heavy's or a white's stretched leash costs him nothing: the player stands 2 m before him for it, then is far away again)
  const away={...w.player.pos};
  if(name==='Heavy'||name==='Phantom') Object.assign(w.player.pos,at(dead.pos.x,dead.pos.y,dead.pos.z-2));
  let lethal=w.damage(dead,10000,'fire');
  Object.assign(w.player.pos,away);
  // (the Hollow Ronin's half-health beat: a hit stops at exactly half and he is untouchable through it — step past the
  // beat and its breath, then the lethal hit again; on a boss with no beat the first hit kills and nothing repeats)
  for(let i=0;i<5&&!lethal.killed;i++){w.run(130);lethal=w.damage(dead,10000,'fire');}
  expect(lethal.killed).toBe(true); expect(dead.alive()).toBe(false); expect(w.sim.actors.includes(dead)).toBe(true);
  const fresh=w.make(w.spawns[index]);
  w.sim.add(fresh);
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    w.step();
    console.log('corpse reuse',name,{oldLive:dead.alive(),oldStillListed:w.sim.actors.includes(dead),newInert:priv(fresh).inert,rejection:error.mock.calls.length});
    expect(error).not.toHaveBeenCalled(); expect(fresh.alive()).toBe(true);
  } finally {error.mockRestore();}
});

for(const [kind,index,name] of specs) for(const retire of [true,false]) test(`${name}: ${retire?'retire then remove':'already removed'} does not reject its replacement`,()=>{
  const w=rig(kind,far,false), orig=w.group[index];
  register(w,orig);
  if(retire) orig.retire?.(w.ctx());
  w.remove([orig]);
  const fresh=w.make(w.spawns[index]);
  w.sim.add(fresh);
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    w.step(); expect(error).not.toHaveBeenCalled(); expect(fresh.alive()).toBe(true);
    w.teleport(at(fresh.pos.x,0,fresh.pos.z-1.8));
    fresh.notice(w.ctx(),w.player.pos,'group');
    if('bossInfo' in fresh) expect(fresh.bossInfo().engaged).toBe(true);
    else expect(fresh.awareness()).toBe('alert');
  } finally {error.mockRestore();}
});

for(const [kind,index,name] of specs) for(const via of ['update','receiveHit','notice'] as const) test(`${name}: first actor in the list wins when second is touched by ${via}`,()=>{
  const w=rig(kind,far,false), first=w.group[index], second=w.make(w.spawns[index]);
  w.sim.add(first); w.sim.add(second);
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    if(via==='update') w.step();
    else {act(second,w,via);w.step();}
    console.log('same step first touch',name,via,[priv(first).inert,priv(second).inert],error.mock.calls.length);
    expect(error).toHaveBeenCalledTimes(1);
    expect(first.alive()).toBe(true); expect(priv(second).inert).toBe(true);
  } finally {error.mockRestore();}
});

test('real player-first light swipe can make the first-listed Master inert before it updates',()=>{
  const w=rig('master',at(0,0,4.38),false); w.run(8);
  w.step(scriptedInput(['attack'],['attack'])); w.step(scriptedInput([],[],['attack'])); w.run(2);
  expect(w.events('swipe').length).toBe(1);
  const first=w.group[0], second=w.make(w.spawns[0]); first.pos={...first.pos,x:9};
  w.sim.add(first); w.sim.add(second);
  const order:string[]=[];
  for(const [tag,a] of [['first',first],['second',second]] as const) {
    const origHit=a.receiveHit.bind(a), origUpdate=a.update.bind(a);
    a.receiveHit=(info,ctx)=>{order.push(`${tag}.hit`);return origHit(info,ctx);};
    a.update=(ctx)=>{order.push(`${tag}.update`);origUpdate(ctx);};
  }
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    w.step();
    console.log('real swipe-order',order,'inert first/second',[priv(first).inert,priv(second).inert]);
    expect(order[0]).toBe('second.hit');
    expect(first.alive()).toBe(true); expect(second.alive()).toBe(false);
  } finally {error.mockRestore();}
});

test('two concurrent physics worlds accept all the same authored ids',()=>{
  const a=rig('master'), b=rig('master'), c=rig('ronin'), d=rig('ronin');
  const error=vi.spyOn(console,'error').mockImplementation(()=>{});
  try {
    for(let i=0;i<180;i++){a.step();b.step();c.step();d.step();}
    expect(error).not.toHaveBeenCalled();
    expect([a,b,c,d].every(w=>w.group.every(x=>!priv(x).inert))).toBe(true);
  } finally {error.mockRestore();}
});

test('registry does not root a discarded physics world',async()=>{
  const {gc} = globalThis as typeof globalThis & { gc?:()=>void };
  if (typeof gc !== 'function') return; // (pinned: needs `node --expose-gc`; since B-RESUME.4 the id registry keeps no module state)
  function take(){const w=rig('master'); w.run(4); return [new WeakRef(w.sim.physics),new WeakRef(w.boss)] as const;}
  const refs=take();
  const settle=(gc:()=>void)=>new Promise<void>(done=>setTimeout(()=>{gc();done();},0));
  for(let i=0;i<25;i++) {
    await settle(gc!);
    if(refs.every(r=>r.deref()===undefined)){console.log('weak registry cleared physics + registered boss',i+1,'GC turn(s)');return;}
  }
  expect(refs.map(r=>r.deref())).toEqual([undefined,undefined]);
});

for(const kind of ['master','legacy'] as const) test(`${kind} plus Heavy: no queued or new alarms during a 180-tick death beat`,()=>{
  const w=rig(kind,at(0,0,-8));
  const guard=kind==='master'?w.group[1]:rig('master',far,false).make({id:951,kind:'ninja',class:'heavy',pos:at(-4,0,-3),yaw:0,groupId:w.spawns[0].groupId,fortId:w.fort});
  if(kind==='legacy')w.sim.add(guard);
  w.run(3); w.teleport(at(-6.1,0,3)); guard.notice(w.ctx(),w.player.pos,'hit');
  expect(w.until(()=>w.events('enemyTelegraph').some(e=>e.p.enemyId===guard.id),600)).toBe(true);
  expect(priv(guard).shoutIn).not.toBeNull(); expect(w.gate.isClosed(w.fort)).toBe(true);
  const start=w.frame;
  w.killPlayer(); expect(w.player.alive()).toBe(false);
  w.step(); expect(priv(guard).shoutIn).toBeNull();
  for(let i=1;i<180;i++) {
    if(i%15===0){w.boss.notice(w.ctx(),w.player.pos,'group');guard.notice(w.ctx(),w.player.pos,'hit');expect(priv(guard).shoutIn).toBeNull();}
    w.step();expect(w.gate.isClosed(w.fort)).toBe(false);
  }
  const chatter=w.events('bossEngaged').filter(e=>e.frame>=start);
  console.log('death beat',kind,'180 ticks',chatter.length,'engagements');
  expect(chatter).toHaveLength(0);
});
