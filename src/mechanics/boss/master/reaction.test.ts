// The reader bots' REACTION timing (the reviewer's four probes, pinned): one roll per occurrence and the bot's own reaction
// (decent 0.25 ± 0.04 s + 0–3 frames, 20 % missed; skilled 0–3 frames) for the chain's tell (Berserk), his openings and
// his bolts — and a second opening after a gap hidden by a higher-priority branch starts a NEW dwell (a stale cue).
import { expect, it } from 'vitest';
import type { InputState, SimContext } from '../../../core/contract';
import { Rng } from '../../../core/math';
import { createCombatKit } from '../../combat';
import { fireField } from '../../shared/fire';
import { masterFight, type MasterBot } from './bots';

const dt = 1 / 60;
const all = { berserk: true, fire: true, phase: true };
const none = { berserk: false, fire: false, phase: false };
function rngFor(seed: number) { const r = new Rng(0x5a51 + seed * 7919); r.next(); r.next(); return r; }
function cueReact(seed: number, kind: MasterBot, tell: boolean) {
  if (kind !== 'decent') return { wait: seed % 4, miss: false };
  const r = rngFor(seed);
  const before = tell ? r.next() : 1;
  const react = .25 + r.range(-.04,.04) + seed % 4 * dt;
  return { wait: Math.ceil(react / dt - 1e-8), miss: (tell ? before : r.next()) < .2 };
}
function isolated(kind: MasterBot, seed: number, cue: 'slash'|'open'|'bolt') {
  let start = -1;
  const commands: { f: number; i: InputState }[] = [];
  const f = masterFight(kind, seed, { maxTime: .52, abilities: cue === 'slash' ? all : none, onStep: (m0,p,t) => {
    const m = m0 as any;
    if (start >= 0) { if(cue === 'open') p.teleport({x:m.pos.x,y:.001,z:m.pos.z-1.5},m.lastCtx); return; }
    start = t;
    const c: SimContext = {...m.lastCtx, time:t};
    const update = p.update.bind(p);
    p.update = (ctx) => { commands.push({ f: Math.round((ctx.time-start)/dt), i: ctx.input }); update(ctx); };
    p.teleport({x: 0, y:.001, z:cue === 'open' ? 4.5 : 3.7}, c);
    m.cooldown = m.fireCd = m.rushCd = m.stepCd = 500;
    if (cue === 'slash') { m.phase=3; m.health.hp=165; m.startChain(c); }
    else if (cue === 'open') m.setState('stun');
    else {
      const kit = createCombatKit();
      // A real kit projectile, kept within the bot's roll radius long enough to isolate perception timing.
      const q = kit.shuriken(c,{kind:'fireBolt',ownerId:m.id,faction:'enemy',pos:{x:p.pos.x+2.4,y:p.pos.y+1,z:p.pos.z},vel:{x:0,y:0,z:.05},damage:1,hitKind:'enemyFire',gravity:0,flatTime:10,life:2});
      c.spawnProjectile(q);
    }
  }});
  const hit = commands.filter(({i})=>cue==='slash' ? i.pressed.ability1 : cue==='open' ? i.pressed.attack : i.pressed.dodge).map(({f})=>f);
  return { frames:hit, casts:f.uses.berserk??0 };
}
it('seed 3: one timed Berserk, and a missed slash stays missed', () => {
  const a = isolated('decent',3,'slash');
  const missed = Array.from({length:100},(_,i)=>i).find(n=>cueReact(n,'decent',true).miss)!;
  const b = isolated('decent',missed,'slash');
  console.log('Berserk',a, 'expected',cueReact(3,'decent',true), 'miss seed',missed,b);
  expect(a.frames).toEqual([cueReact(3,'decent',true).wait]);
  expect(a.frames[0]*dt).toBeGreaterThanOrEqual(.26); expect(a.frames[0]*dt).toBeLessThanOrEqual(.34);
  expect(a.casts).toBe(1); expect(b.frames).toEqual([]); expect(b.casts).toBe(0);
});
for (const c of ['open','bolt'] as const) it(`isolated ${c}: decent has one timed decision and skilled has 0–3 frames`,()=>{
  const seed = [3,2,1,0].find(n=>!cueReact(n,'decent',false).miss)!;
  const a = isolated('decent',seed,c); const missSeed = Array.from({length:100},(_,i)=>i).find(n=>cueReact(n,'decent',false).miss)!;
  const b = isolated('decent',missSeed,c);
  const skilled = [0,1,2,3].map(n=>isolated('skilled',n,c).frames[0]);
  console.log('timing',c,seed,a.frames,'expected',cueReact(seed,'decent',false),'miss',missSeed,b.frames,'skilled',skilled);
  expect(a.frames[0]).toBe(cueReact(seed,'decent',false).wait);
  expect(b.frames).toEqual([]);
  expect(skilled).toEqual([0,1,2,3]);
});

it('a second opening after a gap hidden by fire priority starts a new dwell',()=>{
  const seed = Array.from({length:100},(_,i)=>i).find(n=>{
    const r=rngFor(n); r.next();const fire=r.next();r.next();const first=r.next();r.next();const second=r.next();return Math.min(fire,first,second)>=.2;
  })!;
  let start=-1, id=-1;
  const attacks:number[]=[];
  masterFight('decent',seed,{maxTime:1.1,abilities:none,onStep:(m0,p,t)=>{
    const m=m0 as any, c={...m.lastCtx,time:t} as SimContext;
    if(start<0){
      start=t;
      const update = p.update.bind(p);
      p.update=ctx=>{ if(ctx.input.pressed.attack) attacks.push(Math.round((ctx.time-start)/dt));update(ctx); };
      m.cooldown=m.fireCd=m.rushCd=m.stepCd=500;
      p.teleport({x:m.pos.x,y:.001,z:m.pos.z-1.5},c);
      id=fireField(c.physics).ignite(c,{ownerId:m.id,faction:'enemy',pos:{...p.pos},radius:2,duration:2,hitKind:'enemyFire'})!;
    }
    const f=Math.round((t-start)/dt);
    p.teleport({x:m.pos.x,y:.001,z:m.pos.z-1.5},c);
    if(f===22||f===44)m.setState('stun');
    if(f===27)m.setState('idle');
    if(f===44)fireField(c.physics).quench(c,id);
  }});
  console.log('second opening, seed',seed,'first at 22, ended at 27, next at 44, attack frames',attacks);
  expect(attacks.length).toBeGreaterThan(0);
  expect(attacks[0]-44).toBeGreaterThanOrEqual(13);
});
