// THE STAIR, the reviewer's cases on #586 (Sol): a refusal does not outlive the fight, a gate that moves half-way up, home is a floor and not
// a spot on the map, recoveries past the edge, six asking at once. As he wrote them.
import {it,expect,vi} from 'vitest';
import type {Level, Solid} from '../../core/contract';
import {box3,distXZ,type Vec3} from '../../core/math';
import {PhysicsWorld} from '../../core/physics';
import {gentlePlanner,GRID,GroundPlanner,PENDING} from './groundPath';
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
  if(!kept||fresh<0||low<y0-.35||t2<0)bad.push(`${half} ${side}: kept ${kept}, lowest ${low.toFixed(2)} from ${y0.toFixed(2)}, swing ${t2}`);
 }
 expect(bad).toEqual([]);
},60000);
// ---- his second read, of 81154624
/** the tower with a stair up its +x and another up its -x side */
const twoStairs=()=>{const l=tower();for(let k=1;k<=11;k++)l.solids.push(solid(box3(-2-(12-k)*.55,0,-1.2,-2-(11-k)*.55,k*TOP/12,1.2)));return l;};
it.each([20,100,200])('the gate closes on his own way half-way up, and the new answer takes %i steps: he waits for it and comes up the other stair',(late)=>{
 const q=at(0,3.501,0), s=start(twoStairs(),at(10,0,0),q);
 const t=wait(()=>s.b.way&&s.b.view().grounded&&q.y-s.b.pos.y>1.1&&q.y-s.b.pos.y<1.55,()=>s.step(),1800);expect(t).toBeGreaterThan(0);
 const x=s.b.pos.x;s.w.sim.physics.setDynamicSolids([{...solid(box3(x-1.2,0,-3,x-.9,7,3)),tag:'door'}]);
 const real=s.b.wayPlan.path.bind(s.b.wayPlan);let n=late;s.b.wayPlan.path=(...a:unknown[])=>n-->0?'unknown':real(...a);
 const t2=wait(()=>s.w.events('enemyTelegraph').length>0,()=>{s.b.relay(s.w.ctx(),q,s.w.sim.time);s.step()},1500);
 console.log('SOL gate on his way, answer after',late,'swing after',t2,JSON.stringify(s.b.pos));expect(t2).toBeGreaterThan(0);expect(s.b.pos.x).toBeLessThan(2.1);
});
it('a thin wall across the landing: no floor behind it is chosen, and he does not walk into it',()=>{
 for(const wall of [false,true]){
  const l=tower(0,2,2.4,.55,TOP,true);if(wall)l.solids.push(solid(box3(1,TOP,-2,1.1,TOP+2.5,2)));
  const s=start(l,at(0,0,0),at(9,.001,9),true);s.b.seated=false;Object.assign(s.b.pos,at(.1,TOP+.001,0));s.b.standDown(s.w.ctx());
  let east=0;for(let i=0;i<20*60;i++){s.step(AWAY);if(s.b.pos.y>3.4)east=Math.max(east,s.b.pos.x);}
  console.log('SOL wall',wall,'furthest east up there',east.toFixed(2),'ends at',JSON.stringify(s.b.pos),'seated',s.b.isSeated());
  if(wall){expect(east).toBeLessThan(.3);expect(s.b.isSeated()).toBe(false);}else expect(s.b.isSeated()).toBe(true);
 }
},60000);
it('a known floor he does not get to is not chosen again at once: the other stair\'s the next time',()=>{
 const l=tower(0,2,2.4,.55,TOP,true);l.solids.push(...twoStairs().solids.slice(-11));
 const s=start(l,at(0,0,0),at(9,.001,9),true);s.b.seated=false;Object.assign(s.b.pos,at(.1,TOP+.001,0));s.b.standDown(s.w.ctx());
 const spots:number[]=[];
 // (held where he stands until he has given up the first)
 for(let i=0;i<20*60&&spots.length<2;i++){s.step(AWAY);if(spots.length<2)Object.assign(s.b.pos,at(.1,TOP+.001,0));const x=s.b.home?.spot?.x;if(x!==undefined&&x!==spots[spots.length-1])spots.push(x);}
 const t=wait(()=>s.b.isSeated()&&s.b.pos.y<.1,()=>s.step(AWAY),2700);
 console.log('SOL floors tried',JSON.stringify(spots),'home after',t);expect(spots.length).toBe(2);expect(Math.sign(spots[0])).not.toBe(Math.sign(spots[1]));expect(t).toBeGreaterThan(0);
},60000);
it('four on landings over their posts beside two who ask for a way up: no step opens more than fifteen new cells',()=>{
 const pads=[at(-30,0,-30),at(-30,0,30),at(30,0,-30),at(30,0,30)], l=tower();
 for(const c of pads)l.solids.push(solid(box3(c.x-3,TOP-.35,c.z-3,c.x+3,TOP,c.z+3)));
 const q=at(0,3.501,0), w=setupReal([...pads.map((c,i)=>spawn(960+i,c,0,{rest:'sit'})),spawn(970,at(12,0,9),0,{groupId:77}),spawn(971,at(-12,0,9),0,{groupId:77})],q,l,0,{autoRespawn:false});
 const p=w.player as any,bs=w.bandits() as any[];const step=()=>{Object.assign(p.pos,q);Object.assign(p.vel,at(0,0,0));p.health.invuln=5;w.step();};step();
 bs.slice(0,4).forEach((b,i)=>{b.seated=false;Object.assign(b.pos,at(pads[i].x,TOP+.001,pads[i].z));b.standDown(w.ctx());});
 const old=GroundPlanner.prototype.cell;let fresh=0,most=0,all=0;
 GroundPlanner.prototype.cell=function(this:any,i:number,j:number){const n=this.store.sampled;const c=old.call(this,i,j);fresh+=this.store.sampled-n;return c;};
 try{for(let i=0;i<8*60;i++){if(i===30)for(const b of bs.slice(4))b.notice(w.ctx(),q,'group');
  // (the four in the very same step, as after a fight that ends for all of them)
  if(i===45)for(const b of bs.slice(0,4)){expect(b.home,`${b.id}: ${b.awareness()}, at rest ${b.atRest()}, seated ${b.seated}, on a solid ${b.onSolid}, at ${JSON.stringify(b.pos)}`).not.toBeNull();expect(b.atRest(),'his squad may not hold him up there').toBe(false);b.homeAsk.held=null;Object.assign(b.home,{stage:'ask',spot:null,seek:1,next:0});}
  fresh=0;step();most=Math.max(most,fresh);all+=fresh;}}finally{GroundPlanner.prototype.cell=old;}
 console.log('SOL cells, most in a step',most,'in all',all);expect(all).toBeGreaterThan(60);expect(most).toBeLessThanOrEqual(15);
},60000);
it('a search that ends at its limit pays for its last look round the goal as well',()=>{
 const had=GRID.maxNodes;let most=0,steps=0;
 try{for(const nodes of [6,10,14,18,22]){(GRID as {maxNodes:number}).maxNodes=nodes;
  const p=gentlePlanner(new PhysicsWorld(flatLevel()),.35,1.7,1.5);let r:unknown=PENDING;
  for(let i=0;i<200&&r===PENDING;i++){const n=p.stats().sampled;r=p.path(at(-20,0,-20),at(20,5,20),1,i/60);/* (no floor at that height: it looks at all nine) */most=Math.max(most,p.stats().sampled-n);steps++;}
  expect(r).not.toBe(PENDING);
 }}finally{(GRID as {maxNodes:number}).maxNodes=had;}
 console.log('SOL limit, most in a step',most,'steps',steps);expect(most).toBeLessThanOrEqual(15);
});
