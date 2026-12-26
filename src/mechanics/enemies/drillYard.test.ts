// A real yard (including gate, formation, player, enemy classes and battle shell). Step only the shell for
// exact reset boundaries; the projectile and pursuit rows advance every actor too. The garden and unrelated guards stay offstage.
import { beforeAll, expect, it } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../../core/camera';
import { inPicture } from '../shared/perception';
import { FIXED_DT, type HitKind, type Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { distXZ, norm3 } from '../../core/math';
import { throwShuriken } from '../shared/enemy';
import { COMBAT } from '../shared/tuning';
import { createShuriken } from '../combat/shuriken';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world';
import type { Player } from '../player';
import { edgeBetween, hitCrossesEdge, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { drillOrder } from './drillYard';
import { squadFor } from './squad';
import { chestOf } from '../shared/targeting';
import { LockOn } from '../combat/lockOn';

const G = 501, RED = 3004, T = 600_000;
let built: Level;
beforeAll(() => { built = buildJourney(1); }, T);

function fixture(waysPerStep = 3, raiseSec = 0) {
  const source = built.battles!.find(b => b.groupId === G)!;
  const spec = { ...source, yard: { ...source.yard!, waysPerStep, raiseSec } };
  const enemies = built.spawns.enemies.filter(e => e.groupId === G).map(e => ({ ...e, pos: { ...e.pos } }));
  const level: Level = { ...built, spawns: { ...built.spawns, enemies }, battles: [spec], barredGates: built.barredGates!.filter(g => g.id === 2) };
  const sim = new Sim(level, { activation: true });
  const spawn = (s: typeof enemies) => components.spawnSome(sim, level, s);
  const battles = new HeartBattles(level, null, { sim, spawn });
  const p = components.createPlayer(sim, level) as Player;
  spawn(enemies);
  const all = () => sim.actors.filter((a): a is EnemyActor => a.faction === 'enemy');
  const live = () => all().filter(a => a.hp() > 0);
  const get = (id: number) => all().find(a => a.id === id)!;
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const put = (x: number, z: number, y = 80) => p.teleport({ x, y, z }, ctx(), 0);
  const shell = () => { sim.time += FIXED_DT; battles.step(ctx()); };
  const state = () => battles.list().find(b => b.groupId === G)!.state;
  const waiting = () => live().filter(a => standsBy(sim.physics, a));
  const turn = squadFor(sim.physics, G).turn!;
  const hit = (id: number, kind: HitKind = 'swipe', damage = 4) => {
    const a = get(id);
    // Shell-only setup precedes the knight's first update, so his 14 m post leash is still in force.
    // Make the setup kill from sword range, not from the gate 38 m away.
    const back = id === 3416 && damage === 9999 ? { ...p.pos } : null;
    if (back) put(a.pos.x, a.pos.z - 1.5, a.pos.y);
    const result = deliverHit(ctx(), a, makeHit(p, a, { kind, damage, knockback: 0, heavy: damage > 1000 }));
    if (back) put(back.x, back.z, back.y);
    return result;
  };
  const count = spec.yard.blocks.reduce((n, b) => n + 1 + b.ranks.length, 0);
  expect(all()).toHaveLength(count);
  put(27, 803);
  shell();
  expect(state()).toBe('waiting');
  return { sim, p, battles, ctx, live, get, put, shell, state, waiting, turn, hit, count, bows: spec.lanes!.far };
}

it('the yard gives a blade already beside the player priority over an owed distant throw', () => {
  const f = fixture(0);
  f.hit(RED); f.shell();
  const { turn } = f, t = f.sim.time, blade = 3426;
  turn.setFodderView(new Set(), new Set([RED, blade]), t);
  expect(turn.mayPress(blade, t, 1.4)).toBe(true);
  // Both ask on the same step. Without the yard preference, the owed throw wins.
  turn.ask(RED, t, true, 1);
  turn.ask(blade, t, false, 1);
  expect(turn.ask(RED, t + FIXED_DT, true, 1)).toBe(false);
  expect(turn.ask(blade, t + FIXED_DT, false, 1)).toBe(true);
}, T);

it('a bidding berserker behind him waits for the picture; a red still gets the long warning', () => {
  const f = fixture(0), leader = f.get(3400), red = f.get(RED);
  for (const a of f.live()) if (a !== leader && a !== red) {
    f.put(a.pos.x, a.pos.z - 1.5, a.pos.y);
    expect(f.hit(a.id, 'swipe', 9999).killed, `clearing post ${a.id}`).toBe(true);
  }
  f.put(27, 808);
  Object.assign(leader.pos, { x: 27, y: 80, z: 806 });
  Object.assign(red.pos, { x: 29, y: 80, z: 805 });
  const input = emptyInput(), ctx = () => f.sim.context(input, FIXED_DT);
  let tick = 0, bids = 0, warning = 0, strike = 0, long = false;
  const look = (toward: boolean) => {
    const sign = toward ? 1 : -1;
    const x = sign * (leader.pos.x - f.p.pos.x), z = sign * (leader.pos.z - f.p.pos.z);
    Object.assign(input, { cameraPos: chestOf(f.p), cameraYaw: Math.atan2(x, z), aimDir: norm3({ x, y: 0, z }), aspect: 16 / 9 });
  };
  look(false);
  f.battles.step(ctx());
  f.sim.events.on('enemyTelegraph', e => {
    if (e.enemyId === leader.id && !warning) warning = tick;
  });
  f.p.receiveHit = hit => {
    if (hit.attackerId === leader.id) strike = tick;
    return { applied: true, killed: false, damage: 0 };
  };
  const away = 10 / FIXED_DT;
  for (tick = 1; tick <= away + 6 / FIXED_DT && !strike; tick++) {
    look(tick > away);
    f.battles.prepare(ctx());
    f.sim.step(input, FIXED_DT);
    f.battles.step(ctx());
    if (tick <= away) {
      if (f.turn.bidding(leader.id, f.sim.time)) bids++;
      if (f.turn.behindWarning(RED, f.sim.time) === .8) long = true;
    }
  }
  console.log('yard leader picture', { bids, long, warning, strike });
  expect(bids).toBeGreaterThan(0);
  expect(long).toBe(true);
  expect(warning).toBeGreaterThan(away);
  expect(strike).toBeGreaterThan(warning);
}, T);

it('the shrine doorstep is out: the formation stands again only after ten full seconds outside', () => {
  const f = fixture(3, 1.5);
  f.p.health.hp = 1;
  expect(f.hit(3400, 'swipe', 9999).killed).toBe(true); f.shell();
  expect(f.p.hp()).toBe(2);
  f.put(27, 798);
  for (let i = 0; i < 599; i++) f.shell();
  expect(f.state()).toBe('fighting');
  f.shell();
  expect(f.state()).toBe('waiting');
  expect(f.live()).toHaveLength(f.count);
  expect(f.waiting()).toHaveLength(0);
  expect(f.live().some(a => drillOrder(a))).toBe(false);
  expect(f.live().every(a => a.hp() === a.maxHp())).toBe(true);
  console.log('yard retreat', { hearts: f.p.hp(), standing: f.live().length, berserker: f.get(3400).hp() });
  f.put(27, 803);
  expect(f.hit(3400, 'swipe', 9999).killed).toBe(true); f.shell();
  expect(f.p.hp()).toBe(3);
}, T);

// Keep this independent of the initial posts. Start on opposite sides of the well's 0.9 m lip,
// and count only a slash both warned and landed across the lip, not one after climbing down/up.
it.each(['floor', 'lid'])('last three reds cut across the well with the player on the %s', side => {
  const f = fixture(), ids = [RED, 3005, 3418], input = emptyInput(), cam = new ThirdPersonCamera();
  // Clear the other posts at sword range, not from the gate beyond their leashes.
  for (const a of f.live()) if (!ids.includes(a.id)) {
    f.put(a.pos.x, a.pos.z - 1.5, a.pos.y);
    expect(f.hit(a.id, 'swipe', 9999).killed, `clearing post ${a.id}`).toBe(true);
  }
  f.shell();
  const trio = f.live(), floor = side === 'floor', x = floor ? -24.4 : -23, y = floor ? 80 : 80.9;
  expect(trio.filter(a => drillOrder(a)?.last)).toHaveLength(3);
  f.put(x, 804, y);
  // One in front, the others behind and to either side. No pinning attackers during the fight.
  trio.forEach((a, i) => Object.assign(a.pos, {
    x: floor ? (i ? -22.5 : -23.5) : (i ? -24.8 : -24.4),
    y: floor ? 80.9 : 80, z: i === 0 ? 804 : i === 1 ? 803.3 : 804.7,
  }));
  cam.yaw = floor ? Math.PI / 2 : -Math.PI / 2;
  const ctx = () => f.sim.context(input, FIXED_DT);
  const across = (id: number) => Math.abs(f.get(id).pos.y - f.p.pos.y - (floor ? 0.9 : -0.9)) < 0.05;
  const warnings = new Map<number, number>();
  let tick = 0, contact = 0;
  f.sim.events.on('enemyTelegraph', e => {
    warnings.delete(e.enemyId);
    if (e.kind === 'slash' && across(e.enemyId) && inPicture(ctx(), chestOf(f.get(e.enemyId)))) warnings.set(e.enemyId, tick);
  });
  f.p.receiveHit = hit => {
    const start = warnings.get(hit.attackerId);
    if (hit.kind === 'enemySlash' && start !== undefined && tick > start && tick - start < 120 && across(hit.attackerId)) contact = tick;
    return { applied: true, killed: false, damage: 0 };
  };
  for (tick = 1; !contact && tick <= 12 / FIXED_DT; tick++) {
    cam.follow(f.p.pos, FIXED_DT, f.sim.physics, { passes: cameraPasses });
    Object.assign(input, { cameraPos: { ...cam.position }, aimDir: cam.forward(), cameraYaw: cam.yaw,
      cameraPitch: cam.pitch, fovY: cam.fov * Math.PI / 180, aspect: 16 / 9 });
    f.battles.prepare(ctx());
    f.sim.step(input, FIXED_DT);
    f.battles.step(ctx());
    f.p.pos.x = x;
    f.p.pos.z = 804;
  }
  console.log('well lip', side, 'visible slash ticks', [...warnings], 'contact', contact);
  expect(f.p.pos.y).toBeCloseTo(y, 1);
  expect(contact).toBeGreaterThan(0);
}, T);

// Same chest origin, flat period, gravity, radius and flight limit as the player's star. No auto-retarget of the second shot.
type Yard = ReturnType<typeof fixture>;
function castStar(f: Yard, id: number) {
  const a = f.get(id), target = chestOf(a), from = chestOf(f.p), d = distXZ(from, target);
  const fall = Math.max(0, d / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime);
  const dir = norm3({x: target.x-from.x, y: target.y-from.y + COMBAT.shurikenGravity * fall * (fall + FIXED_DT) / 2, z: target.z-from.z});
  const vel = {x: dir.x*COMBAT.shurikenSpeed,y:dir.y*COMBAT.shurikenSpeed,z:dir.z*COMBAT.shurikenSpeed};
  const input = scriptedInput([],['lock'],[],Math.atan2(dir.x,dir.z));
  input.cameraPos=from; input.aimDir=norm3({x:target.x-from.x,y:target.y-from.y,z:target.z-from.z});
  const lock=new LockOn(); lock.update(f.sim.context(input,FIXED_DT),f.p);
  const hp=a.hp(), state=f.state(), turned=hitCrossesEdge(f.ctx(),a,f.p.id,from);
  let spark=0, struck=0;
  const stop=f.sim.events.on('deflect',e=>{ if(e.kind==='shuriken' && e.guard) spark=e.targetId; });
  const off=f.sim.events.on('hit',e=>{ if(e.kind==='shuriken') struck=e.targetId; });
  const star=throwShuriken(f.ctx(),createShuriken,{ownerId:f.p.id, faction:'player',pos:from,vel,damage:COMBAT.shurikenDamage,hitKind:'shuriken',life:COMBAT.throwLife});
  for(let i=0;i<65 && !spark && !struck;i++) {f.battles.prepare(f.ctx()); f.sim.step(emptyInput(),FIXED_DT); f.battles.step(f.ctx());}
  stop(); off();
  const out={id,d,from,state,turned,lock:lock.target?.id,spark,struck,damage:hp-a.hp(),after:f.state(),awake:f.live().filter(n=>n.awareness()==='alert').length,impact:star.view().pos};
  console.log('yard doorstep',JSON.stringify(out)); return out;
}
function enter(f:Yard,x:number,z=798,y=80) {
  f.put(x,z,y);
  for(let i=0;i<8;i++) { f.battles.prepare(f.ctx()); f.sim.step(emptyInput(),FIXED_DT); f.battles.step(f.ctx()); }
}
it('doorstep far corner: the first star hits the red and wakes everyone; the second sparks', () => {
  const f=fixture(), a=f.get(RED);
  // Inside x=33, at the wall's collision stop (z=792 + the player's radius).
  enter(f,32.99,792.351);
  const first=castStar(f,RED);
  expect(first).toMatchObject({state:'waiting',turned:false,lock:RED,struck:RED,damage:16,after:'fighting',awake:f.count});
  expect(hitCrossesEdge(f.ctx(),a,f.p.id,chestOf(f.p))).toBe(true);
  // The red moves clear during a second flight. Throw at a bow still at her post.
  const second=castStar(f,f.bows[0]);
  expect(second).toMatchObject({state:'fighting',turned:true,struck:0,damage:0});
  // A neighbour can intercept during flight. Only live defenders of 501 are in this fixture.
  expect(f.live().map(n => n.id)).toContain(second.spark);
},T);
it('doorstep the alarm notice alone crosses, a later word reaches no archer who lost him',()=>{
  const f=fixture(); enter(f,27);
  const shot=castStar(f,RED), bows=f.bows.map(f.get);
  expect(shot.awake).toBe(f.count);
  expect(bows).toHaveLength(4);
  expect(f.live().filter(a=>!edgeBetween(f.ctx(),a,f.p)).map(a=>a.id)).toEqual([]);
  for(let i=0;i<580 && bows.some(b=>b.awareness()==='alert');i++) {
    f.battles.prepare(f.ctx()); f.sim.step(emptyInput(),FIXED_DT); f.battles.step(f.ctx());
  }
  for(const bow of bows){
    const before=bow.awareness();
    expect(before).not.toBe('alert');
    expect(edgeBetween(f.ctx(),bow,f.p)).toBe(true);
    bow.notice(f.ctx(),{...f.p.pos},'group');
    expect(bow.awareness()).toBe(before);
  }
},T);
it('doorstep three separate throws, ten seconds outside restores the formation each time',()=>{
  const f=fixture(); enter(f,27);
  for(const name of ['berserk','phase','fire'] as const) f.p.grantAbility(name);
  for(let i=0;i<3;i++) {
    const shot=castStar(f,RED);
    // The impact is itself the first outside step.
    let k=1; while(f.state()==='fighting' && k++<601) f.shell();
    console.log('doorstep restart',JSON.stringify({i,k,hearts:f.p.hp(),powers:f.p.hud().abilities,health:f.live().map(a=>a.hp())}));
    expect([shot.damage,shot.awake,k,f.live().filter(a=>a.hp()===a.maxHp()).length]).toEqual([16,f.count,600,f.count]);
  }
},T);
it('doorstep charged fire: the bow pays ink once, not the leader’s heart',()=>{
  const f=fixture(); enter(f,30);
  f.p.health.hp = 1;
  for(const name of ['berserk','phase','fire'] as const) f.p.grantAbility(name);
  let kills:number[]=[],spill:{fire:number;phase:number;berserk:number}[]=[],level=0;
  f.sim.events.on('hit',e=>{if(e.killed&&e.kind==='fire') kills.push(e.targetId);});
  f.sim.events.on('inkSpill',({fire,phase,berserk})=>spill.push({fire,phase,berserk}));
  f.sim.events.on('abilityUsed',e=>{if(e.id==='fire')level=e.level??1;});
  for(let r=0;r<3;r++) {
    // Show any extra wait needed to fund another level-two cast separately: never refill the player.
    const state=()=>({hearts:f.p.hp(),powers:f.p.hud().abilities});
    let extra=0;
    while((state().powers?.find(a=>a.id==='fire')?.charges??0)<2 && extra<450) {
      f.battles.prepare(f.ctx()); f.sim.step(emptyInput(),FIXED_DT); f.battles.step(f.ctx()); extra++;
    }
    const before=state();
    kills=[];spill=[];level=0;
    const t=chestOf(f.get(f.bows[0])), o=chestOf(f.p), dir=norm3({x:t.x-o.x,y:t.y-o.y,z:t.z-o.z});
    let started=-1,done=-1;
    for(let k=0;k<850;k++) {
      const input=scriptedInput(k<67?['ability2']:[],k===0?['ability2']:[],k===67?['ability2']:[],Math.atan2(dir.x,dir.z));
      input.cameraPos=o; input.aimDir=dir;
      f.battles.prepare(f.sim.context(input,FIXED_DT)); f.sim.step(input,FIXED_DT); f.battles.step(f.ctx());
      if(started<0&&f.state()==='fighting') started=k;
      if(started>=0&&f.state()==='waiting'){done=k;break;}
    }
    console.log('doorstep fire',JSON.stringify({r,level,kills,spill,started,done,at:f.p.pos,extra,before,after:state(),health:f.live().map(a=>a.hp())}));
    expect(level).toBe(2); expect(started).toBeGreaterThan(0); expect(done-started+1).toBe(600);
    expect(kills).toContain(f.bows[0]);
    expect(f.p.hp()).toBe(1);
    expect(spill.map(s=>s.fire)).toEqual(r ? [] : [2]);
    expect(f.live().filter(a=>a.hp()===a.maxHp()).length).toBe(f.count);
  }
},T);
it('doorstep outer court: open sanmon, longest clear throw on the half-metre grid',()=>{
  const f=fixture(), ph=f.sim.physics;
  const options:{id:number;x:number;y:number;z:number;d:number}[]=[];
  for(let z=787.5;z>=762;z-=.5)for(let x=-12;x<=66;x+=.5){
    const y=ph.groundHeight(x,z,81).y;
    if(y<70||!ph.isFree({min:{x:x-.32,y:y+.05,z:z-.32},max:{x:x+.32,y:y+1.7,z:z+.32}})) continue;
    const o={x,y:y+1.02,z};
    for(const a of f.live()){
      const t=chestOf(a), d=distXZ(o,t);
      if(d>39.8 || [787.8,790.6].some(s=>Math.abs(x+(t.x-x)*(s-z)/(t.z-z)-28)>2.8))continue;
      if(ph.lineOfSight(o,t))options.push({id:a.id,x,y,z,d});
    }
  }
  options.sort((a,b)=>b.d-a.d);
  console.log('outer court',JSON.stringify({lines:options.length,best:options[0],maxFlight:COMBAT.shurikenSpeed*COMBAT.throwLife}));
  expect(options.length).toBeGreaterThan(0);
  const {id,x,y,z}=options[0];
  enter(f,x,z,y);
  const shot=castStar(f,id);
  // A rank can intercept the throw after the target was chosen.
  expect(shot.struck).toBeGreaterThan(0);
  expect(shot.awake).toBe(f.count);
},T);
it('doorstep exception is not the Watch’s: their ground still turns a star',()=>{
  const sim=new Sim(built), player=components.createPlayer(sim,built);
  const men=built.spawns.enemies.filter(e=>e.groupId===245);
  components.spawnSome(sim,built,men);
  const ctx=sim.context(emptyInput(),FIXED_DT), targets=sim.actors.filter(a=>a.faction==='enemy');
  const turned=targets.filter(a=>hitCrossesEdge(ctx,a,player.id));
  console.log('watch edges',targets.length,turned.map(a=>a.id));
  expect(turned.length).toBeGreaterThan(0);
  const victim=turned[0];
  expect(deliverHit(ctx,victim,makeHit(player,victim,{kind:'shuriken',damage:8,knockback:0})).applied).toBe(false);
},T);
