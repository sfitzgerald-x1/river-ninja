// THE STAIR, the reviewer's cases on #586 (Sol): a refusal does not outlive the fight, a gate that moves half-way up, home is a floor and not
// a spot on the map, recoveries past the edge, six asking at once. As he wrote them.
import {it,expect,vi} from 'vitest';
import type {Level, Solid} from '../../core/contract';
import {box3,distXZ,type Vec3} from '../../core/math';
import {GroundPlanner} from './groundPath';
import {at,flatLevel,setupReal,solid,spawn} from './testkit';
const TOP=3.5, AWAY=at(-40,.001,-45);
function tower(cz=0, half=2, width=2.4, depth=.55, top=TOP, overhead=false) {
 const pieces=[solid(box3(-half,overhead?top-.35:0,cz-half,half,top,cz+half))];
 for(let k=1;k<=11;k++) pieces.push(solid(box3(half+(11-k)*depth,0,cz-width/2,half+(12-k)*depth,k*top/12,cz+width/2)));
 return flatLevel(pieces);
}
function start(l:Level, from:Vec3, q:Vec3, seated=false) {
 const w=setupReal([spawn(900,from,Math.atan2(q.x-from.x,q.z-from.z),seated?{rest:'sit'}:{})],q,l,0,{autoRespawn:false});
 const p=w.player as any,b=w.bandits()[0] as any;
 const step=(to=q)=>{Object.assign(p.pos,to);Object.assign(p.vel,at(0,0,0));p.health.invuln=5;w.step();};
 step(); b.notice(w.ctx(),{...p.pos},'group');
 return {w,p,b,step};
}
function wait(fn:()=>boolean, step:()=>void, limit=1800){for(let i=0;i<limit;i++){step();if(fn())return i+1} return -1;}
const snap=(b:any)=>({pos:{...b.pos},aware:b.awareness(),seated:b.isSeated(),way:b.way&&{at:b.way.at,i:b.way.i,gen:b.way.gen,best:b.way.best,stuck:b.way.stuck,path:b.way.path},refused:b.wayRefused,home:b.home?.stage,lost:b.wayLost});
it('a failed route does not survive the next life on a flood of identical sightings',()=>{
 const l=tower(); l.solids=l.solids.slice(0,1); const s=start(l,at(0,0,8),at(0,3.501,0));
 const t=wait(()=>s.b.wayRefused!==null,()=>s.step());expect(t).toBeGreaterThan(0);const prev=s.b.wayRefused;
 // A respawn emits its event through the real motor, with the enemy instance still alive.
 s.p.health.hp=0; s.w.step();expect(s.b.awareness()).toBe('unaware');
 s.p.respawn(at(0,3.501,0),s.w.ctx());s.p.restore(s.w.ctx());s.b.notice(s.w.ctx(),s.p.pos,'group');
 s.step(); console.log('SOL new life',t,prev===s.b.wayRefused,snap(s.b)); expect(s.b.wayRefused).not.toBe(prev);
});
it('hold step recoveries further beyond the edge',()=>{
 const misses=[];const l=tower();
 for(const dx of [-.08,0,.12,.23])for(const dz of [.06,.16,.24,.29])for(const side of [-1,1]) {
  const post=at(5.3,0,side*9);const s=start(l,post,AWAY,true);
  s.b.standDown(s.w.ctx());s.b.seated=false;Object.assign(s.b.pos,at(5.305+dx,TOP/2+.001,side*(1.2+dz))); s.step(AWAY);
  if(s.b.pos.y<TOP/2-.02 || !s.b.view().grounded)continue;
  const t=wait(()=>s.b.isSeated(),()=>s.step(AWAY),3600); if(t===-1||s.b.pos.y>.1||distXZ(s.b.pos,post)>.5)misses.push({dx,dz,side,t,last:snap(s.b)});
 }
 console.log('SOL edge misses',JSON.stringify(misses));expect(misses).toEqual([]);
},60000);
it('route recovery when a world gate changes halfway up the stair',()=>{
 const az=0;
 const s=start(tower(az),at(0,0,9),at(0,3.501,az));
 const t=wait(()=>s.b.way&&s.b.view().grounded&&s.b.pos.y>=1.92&&s.b.pos.y<2.49,()=>s.step(),1800);expect(t).toBeGreaterThan(0);
 const gate:Solid={...solid(box3(-15,0,-20,-14.7,5,-16)),tag:'door'};const route=s.b.way;const before=snap(s.b);
 s.w.sim.physics.setDynamicSolids([gate]);s.step();
 const first=snap(s.b); s.w.sim.physics.setDynamicSolids([]); s.step();
 const t2=wait(()=>s.w.events('enemyTelegraph').length>0,()=>s.step(),600);console.log('SOL half gate',t,t2,before,first,snap(s.b));expect(s.b.way).not.toBe(route);expect(t2).toBeGreaterThan(0);
});
it('a reachable stair refused after a transient stall is never retried after a battle reset',()=>{
 const q=at(0,3.501,0), from=at(-9,0,0);const s=start(tower(),from,q);
 expect(wait(()=>s.b.way,()=>s.step(),180)).toBeGreaterThan(0);
 // Model the previous 1.5 s stalled by a coworker without adding a second moving actor to this fixture.
 const waypoint=s.b.way.path[s.b.way.i];s.b.way.stuck=1.5;s.b.way.best=distXZ(s.b.pos,waypoint)+waypoint.rest-.15;s.step();
 expect(s.b.wayRefused?.from).toBeNull();const old=s.b.wayRefused;
 s.p.health.hp=0;s.w.step();s.p.respawn(q,s.w.ctx());s.p.restore(s.w.ctx());s.b.notice(s.w.ctx(),q,'group');
 let last=0;for(let i=0;i<720;i++){if(i%30===0)s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step();if(s.b.way)last=i+1;}
 console.log('SOL stale fall',s.b.wayRefused===old,last,s.b.pos,s.w.events('enemyTelegraph').length);
 const wasBlocked=s.b.wayRefused===old&&last===0;
 // The same world and actors become able to climb once the previous fight's refusal is forgotten.
 s.b.wayRefused=null;
 const res=wait(()=>s.w.events('enemyTelegraph').length>0,()=>{s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step()},1200);
 console.log('SOL without stale refusal',res,snap(s.b));expect(res).toBeGreaterThan(0);expect(wasBlocked).toBe(false);
});
it('six always-alert grunts share an uphill search budget',()=>{
 const l=tower(); l.solids.push(solid(box3(24,0,-70,25,10,70))); // far players see via relayed observations
 const q=at(0,3.501,0), w=setupReal(Array.from({length:6},(_,k)=>spawn(940+k,at(43+(k%2)*7,0,(k-2.5)*8),-Math.PI/2)),q,l,0,{autoRespawn:false});
 const b=w.bandits() as any[]; w.step(); for(const x of b)x.notice(w.ctx(),q,'group');const path=vi.spyOn(GroundPlanner.prototype,'path');
 try {let peak=0,steps=0,longest=0,cur=0; const lasts:number[]=[]; for(let i=0;i<600;i++){for(const x of b)if(i%30===0)x.relay(w.ctx(),q,w.sim.time); const start=path.mock.calls.length;w.step();const ct=path.mock.calls.length-start;lasts.push(ct);peak=Math.max(peak,ct); if(ct){steps++;cur++;}else cur=0;longest=Math.max(longest,cur);} console.log('SOL perf',JSON.stringify({peak,steps,longest,count:path.mock.calls.length,refused:b.filter(x=>x.wayRefused).length}));} finally{path.mockRestore();}
});
// (his own row waited for the bandit to climb there by himself: the planner knows one floor a place, here the ground, so he is set there)
it.each(['dead','far off'] as const)('up on a landing right over his own post, the player %s: home is down on the ground, not up there',(gone)=>{
 const home=at(0,0,0), s=start(tower(0,2,2.4,.55,TOP,true),home,at(9,.001,9),true);
 s.b.seated=false;Object.assign(s.b.pos,at(.1,TOP+.001,0));
 if(gone==='dead'){s.p.health.hp=0;s.w.step();} else {s.b.standDown(s.w.ctx());s.step(AWAY);}
 expect(s.b.awareness()).toBe('unaware');expect(s.b.pos.y).toBeGreaterThan(3.4);
 let satUp=0;const t=wait(()=>{if(s.b.isSeated()&&s.b.pos.y>1)satUp++;return s.b.isSeated()&&s.b.pos.y<.1;},()=>{if(gone==='dead')s.w.step();else s.step(AWAY);},2700);
 console.log('SOL over post',gone,'home',t,'steps seated up there',satUp,JSON.stringify(s.b.pos));
 expect(satUp,'seated up there').toBe(0);expect(t,'home').toBeGreaterThan(0);expect(distXZ(s.b.pos,home)).toBeLessThan(.5);
});
it('a gate moves somewhere while he is half-way up: he keeps to his way and gets a new one, on tops of every size',()=>{
 const bad:string[]=[];
 for(const half of [2,3,4,5])for(const side of [1,-1]){
  const q=at(half-.4,3.501,(half-.4)*side), s=start(tower(0,half),at(half+7,0,-2*side),q);
  const t=wait(()=>s.b.way&&s.b.view().grounded&&q.y-s.b.pos.y>1.05&&q.y-s.b.pos.y<1.55,()=>{s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step(q)},1800);
  if(t<0){bad.push(`${half} ${side}: never half-way up`);continue;}
  const y0=s.b.pos.y;s.w.sim.physics.setDynamicSolids([{...solid(box3(-15,0,-20,-14.7,5,-16)),tag:'door'}]);
  s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step(q);const kept=s.b.way!==null;const gen=s.b.wayGround.sync();
  let low=y0,fresh=-1;const t2=wait(()=>{low=Math.min(low,s.b.pos.y);if(fresh<0&&s.b.way?.gen===gen)fresh=1;return s.w.events('enemyTelegraph').length>0;},()=>{s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step(q)},1200);
  console.log('SOL gate, top',half,'side',side,'at',y0.toFixed(2),'kept',kept,'fresh',fresh,'lowest',low.toFixed(2),'swing after',t2);
  if(!kept||low<y0-.35||t2<0)bad.push(`${half} ${side}: kept ${kept}, lowest ${low.toFixed(2)} from ${y0.toFixed(2)}, swing ${t2}`);
 }
 expect(bad).toEqual([]);
},60000);
