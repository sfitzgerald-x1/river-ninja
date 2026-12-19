// THE HANDOFF TICK, exercised (the boss reviewer's race fixture, kept as written): A hit-sprung, the player crosses into
// B's road trigger exactly on a tick on which A's fully-told cut is due. The release is judged in B's update, so by
// update order: with A updating first its cut lands on B's cue tick (its full tell elapsed — fair, the Mechanics Lead's
// ruling); with B first it is cancelled. Nothing of A lands after either way.
import { expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { at, flatLevel, setupReal, spawn } from './testkit';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const trig = (g: number, x: number, z: number, radius = 4) => ({ groupId: g, ambush: { at: at(x, 0, z), radius } });
const Bside = (x: number, z = 0) => spawn(20, at(x + 10, 0, z + 12), 0, 'phantom', trig(20, x, z));
const east = (fast = false) => scriptedInput(fast ? ['forward', 'sprint'] : ['forward'], [], [], Math.PI / 2);
const turn = (yaw: number, action: 'attack' | 'throw') => scriptedInput([action], [action], [], yaw);
it('crossing exactly on a threatening strike tick: check both real actor orders',()=>{
 const driveRace=(cut?:number,Bfirst=false,atTick=115,spacing=false)=>{
  const cen=spacing? -20.5 :0;
  const aa=spawn(10,at(spacing?-7:-8,0,spacing?0:3),0,'phantom',trig(10,cen,0));
  const bb=Bside(cut===undefined?50:cut+4);
  const w=setupReal(cut===undefined?[aa]:Bfirst?[bb,aa]:[aa,bb],at(0,0,0),flatLevel()); const q=w.phantoms.find(a=>a.id===10) as B;
  const rows: B[]=[];
  for(let i=0;i<245;i++){
    const before=q.seq,t=q.seqT;
    const input=i>=atTick?east():spacing&&i===8?turn(-Math.PI/2,'throw'):scriptedInput([],[],[],spacing?-Math.PI/2:Math.PI/2);
    w.step(input);
    rows.push({i,t,before,after:q.seq,x:w.player.pos.x,z:w.player.pos.z,hp:w.player.hp(),cues:w.events('ambush').map(e=>[e.time,e.p.groupId]),sw:w.events('swipe',p=>p.ownerId===10).map(e=>e.time), hits:w.events('hit').map(e=>[e.time,e.p.attackerId,e.p.targetId,e.p.damage]), tells:w.events('teleport',p=>p.actorId===10 && p.phase==='appear').map(e=>[e.time,e.p.duration])});
    if(cut!==undefined&&w.events('ambush',p=>p.groupId===20).length)break;
  }
  return rows;
 };
 const out: B[]=[];
 for(const spacing of [true,false])for(const start of [105,110,115,120,125,130,135,140,145,150,155,160]){
   const r=driveRace(undefined,false,start,spacing),hit=r.find(e=>e.hits.some((h:B)=>h[1]===10)); if(!hit||hit.x<=.04)continue;
   const prev=r[hit.i-1];if(prev.x>=hit.x-.003)continue;
   const a=driveRace(hit.x-.003,false,start,spacing).at(-1)!,b=driveRace(hit.x-.003,true,start,spacing).at(-1)!;
   if(!a.cues.some((c:B)=>c[1]===20)||!b.cues.some((c:B)=>c[1]===20))continue;
   out.push({spacing,start,boundary:hit.x-.003,a,b});
 }
 const sameTick=out.filter(r=>r.spacing && r.a.hits.some((h:B)=>h[1]===10 && Math.abs(h[0]-r.a.cues.at(-1)![0])<1e-8));
 for (const r of sameTick) {const h=r.a.hits.find((h:B)=>h[1]===10)!;expect(r.a.tells.some((t:B)=>h[0]-t[0]>=t[1]-1e-8)).toBe(true);expect(r.b.hits.some((h:B)=>h[1]===10)).toBe(false);}
 console.log('EXERCISED',JSON.stringify(sameTick));expect(sameTick.length).toBeGreaterThan(0);
});
