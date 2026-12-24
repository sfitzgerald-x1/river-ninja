// The reviewer's independent K8b.7 probe (kept as a regression, verbatim apart from an unused import): doorway and
// raised near-fit with full body metrics, the leap arc under awnings, collision origins, kerbs / lips / slopes /
// teeter / replay, orbit circuits, body-clipped step-ins on shelves and kerbs.
import { expect, it, vi } from 'vitest';
import {FIXED_DT as dt} from '../../core/contract';
import type {Action,EnemySpawn,Level} from '../../core/contract';
import {scriptedInput} from '../../core/input';
import {box3,boxContains,distXZ} from '../../core/math';
import type {Vec3} from '../../core/math';
import {deliverHit,makeHit} from '../shared/damage';
import {ASCENT,ascentCampLevel} from './ascent';
import {kingSpawn} from './arena';
import {at,flatLevel,setupReal,solid,spawn,type World} from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });
const n=(x:number)=>+x.toFixed(4);
const angle=(a:Vec3,b:Vec3)=>Math.atan2(b.x-a.x,b.z-a.z);
const ks=(p:Vec3,q:Vec3):EnemySpawn=>({...kingSpawn(),pos:p,yaw:angle(p,q)});
const opts={henchmen:false,check:false};
function pin(w:World,p:Vec3){Object.assign(w.player.pos,p);Object.assign(w.player.vel,at(0,0,0));}
function hp(w:World){const h=(w.player as unknown as {health:{hp:number,max:number}}).health;h.hp=h.max;}
function run(level:Level,p:Vec3,q:Vec3,mode:'charge'|'flurry'|'forceFlurry'|'chop',safe?:Vec3,guard?:EnemySpawn,ticks=183,hitTest=false){
 const w=setupReal([ks(p,q),...(guard?[guard]:[])],q,level,0,opts),k=w.king();w.run(.05);
 const started=mode==='flurry'?null:k.debugStartAttack(mode==='forceFlurry'?'flurry':mode,w.ctx());
 let lock:Vec3|null=null,last=k.view(),dist=0,bad=0,badDepth=0,err=0,minY=Infinity,maxY=-Infinity,maxX=-Infinity,stun=0,damage=0,air=0,flurry=0,done=false;const trace:unknown[]=[];
 for(let i=0;i<ticks;i++){
  pin(w,lock&&safe?safe:q);w.step();hp(w);const v=k.view(),state=k.currentState();if(state==='charge'&&!lock)lock={...v.pos};
  const dy=v.pos.y-last.pos.y;const ex=Math.hypot(v.pos.x-last.pos.x-v.vel.x*dt,dy-v.vel.y*dt,v.pos.z-last.pos.z-v.vel.z*dt);
  if((mode!=='charge'||lock)&&!done){
   if(lock)dist=Math.max(dist,distXZ(lock,v.pos));
   if(!v.grounded)air++;
   if(['tell','retell','swing'].includes(state))flurry++;
   const b=k.bounds();const solids=w.sim.physics.querySolids(b);if(!w.sim.physics.isFree(b)){bad++;for(const s of solids)badDepth=Math.max(badDepth,Math.min(b.max.y-s.box.min.y,s.box.max.y-b.min.y));}
   err=Math.max(err,ex);minY=Math.min(minY,v.pos.y);maxY=Math.max(maxY,v.pos.y);maxX=Math.max(maxX,v.pos.x);
   if(state==='stun'){
    stun++;
    if(hitTest&&stun===1){const prev=k.hp();deliverHit(w.ctx(),k,makeHit(w.player,k,{kind:'swipe',damage:10,poiseDamage:0,knockback:0}));damage=prev-k.hp();}
   } else if(mode==='charge'&&state!=='charge'&&state!=='tell')done=true;
   trace.push([state,v.anim,v.telegraph,v.comboIndex,v.yaw,v.pos,v.vel,v.grounded]);
  }last=v;
 }
 const events=(name:'dropStart'|'land'|'jump'|'wallContact'|'swipe')=>w.events(name,(e)=>e.id===k.id||e.ownerId===k.id).map(e=>e.p);
 return {started,dist:n(dist),air,bad,badDepth:n(badDepth),err:n(err),minY:n(minY),maxY:n(maxY),maxX:n(maxX),stun,damage,wall:k.wallStunCount,contact:events('wallContact'),teeter:k.teeterCount,jump:events('jump').length,swings:events('swipe').length,flurry,drop:events('dropStart'),land:events('land'),trace};
}
function show(name:string,{trace:_t,...data}:ReturnType<typeof run>){console.log(name,JSON.stringify(data));}
const p=at(0,0,-7),q=at(0,0,1),safe=at(-7,0,1),fstart=at(0,0,-.82);
const charge=(level:Level,a=p,b=q,off=safe,hitTest=false)=>run(level,a,b,'charge',off,undefined,183,hitTest);
const beam=(h:number,z0=0,z1=2)=>solid(box3(-2,h,z0,2,h+.4,z1),'wood','beam');
const kerb=(x=.72,z=0,z1=2)=>solid(box3(x,0,z,2,.34,z1),'stone','kerb');
it('doorway and raised near-fit with full untrimmed body metrics',()=>{
 for(const [h,k] of [[2.59,false],[2.6,false],[2.61,false],[2.93,true]] as const){
  const l=()=>flatLevel([...(k?[kerb()]:[]),beam(h)]),r=charge(l());show(`door ${h} kerb=${k}`,r);
  if(h===2.61)expect([r.dist,r.wall,r.bad]).toEqual([14,0,0]);
  if(h===2.59||k) { const f=run(l(),fstart,q,'flurry');show(`flurry ${h}`,f); }
 }
});
it('leap arc under awnings and onto a kerb: no overlap on candidate or landing',()=>{
 const a=at(0,0,-8),b=at(0,0,0), raised=at(0,.34,1);
 for(const [label,s,goal] of [
  ['open',[],b],['awning',[beam(3,-5.2,-2.8)],b],['near-fit apex',[beam(4.99,-4.1,-3.9)],b],
  ['end awning, shorter landing',[beam(2.7,-.05,2)],b],['open raised landing',[solid(box3(-2,0,-.1,2,.34,3))],raised],
  ['raised under a beam',[solid(box3(-2,0,-.1,2,.34,3)),beam(2.93,-.05,3.3)],raised],
 ] as const){const r=run(flatLevel([...s]),a,goal,'chop',undefined,undefined,105);show(`leap ${label}`,r);}
});
it('collision origin for wall, palisade, corner and riser',()=>{
 for(const [label,s,a,b,h] of [
  ['wall',solid(box3(-6,0,0,6,3,1),'stone','wall'),p,q,undefined],
  ['palisade',solid(box3(-6,-5,-4.6,6,6,-4),'wood','palisade'),at(0,-1.6,8),at(0,0,0),(_x:number,z:number)=>-.2*z],
  ['corner',solid(box3(.15,0,.15,2,1.2,2),'wood','crate'),at(-5,0,-5),at(.5,0,.5),undefined],
  ['riser',solid(box3(-2,0,0,2,.43,2),'stone','riser'),p,q,undefined],
 ] as const){const r=charge(flatLevel([s],[],h),a,b,safe,label==='wall');show(`impact ${label}`,r);console.log(`surface ${label}`,JSON.stringify(r.contact.map(e=>boxContains(s.box,e.pos as Vec3))));expect(r.wall).toBe(1);expect(r.bad).toBe(0);expect(r.stun).toBe(96);if(label==='wall')expect(r.damage).toBe(15);}
});
it('regression support: kerbs, clipped lip, slopes, teeter and replay',()=>{
 for(const [label,s,start,goal] of [
  ['straight',solid(box3(-4,0,0,4,.34,5)),p,at(0,.34,1)],['offset',kerb(.34),p,q],['corner',kerb(.74),p,q],['down',solid(box3(-4,0,-12,4,.35,0)),at(0,.35,-7),q]
 ] as const){const r=charge(flatLevel([s]),start,goal);show(`kerb ${label}`,r);expect([r.dist,r.bad,r.wall,r.air,r.err]).toEqual([14,0,0,0,0]);}
 for(const [g,d] of [.1,.2,.3].flatMap(g=>[-1,1].map(d=>[g,d]))){const r=charge(flatLevel([],[],(_x,z)=>g*z),at(0,-7*d*g,-7*d),at(0,0,0),at(-8,0,0));expect([r.dist,r.bad,r.wall,r.air,r.err]).toEqual([14,0,0,0,0]);}
 const cross=charge(flatLevel([],[],x=>.3*x),p,q,at(-7,-2.1,0));show('cross',cross);expect([cross.dist,cross.air,cross.minY,cross.maxY,cross.err]).toEqual([14,0,.217,.217,0]);
 for(const deg of [0,7,15,22,30,37,45,52,60,75]){const a=deg*Math.PI/180,fx=Math.cos(a),fz=Math.sin(a),a1=at(ASCENT.bankX-1-9*fx,0,-6),b=at(a1.x+7*fx,0,a1.z+7*fz),off=at(-10,0,-12);const r=charge(ascentCampLevel(),a1,b,off);show(`bank ${deg}`,r);expect([r.teeter,r.stun,r.contact.length,r.bad,r.air,r.err]).toEqual([1,60,0,0,0,0]);expect(r.maxX).toBeLessThan(ASCENT.bankX);if(deg===22)expect(charge(ascentCampLevel(),a1,b,off)).toEqual(r);}
});
function orbit(clutter:boolean,doSprint:boolean){
 const points=[at(-3.8,0,3.8),at(8.3,0,3.8),at(8.3,0,-5),at(-3.8,0,-5)];const N=points.length;
 const added=clutter?[solid(box3(-3.1,0,-1.4,-3.0,.34,-1.24),'wood','peg'),solid(box3(0,0,0,2.4,.34,.7),'stone','first step'),solid(box3(4,0,-4,4.85,1.2,-2.9),'wood','crate')]:[];
 const a=at(1.3,0,3),w=setupReal([ks(a,points[0])],points[0],ascentCampLevel({extraSolids:added}),0,opts),k=w.king();let next=1,laps=0,blocked=0,calls=0,inStep=false,geometry=0,body=0,wall=0,start=0,count=0;
 const obj=k as unknown as {stepIn:(...a:any[])=>void,stepTo:(...a:any[])=>null|{pos:Vec3;want:number;blocked:boolean},travelLimit:(...a:any[])=>{why:string}};
 const orig=obj.stepIn.bind(k),to=obj.stepTo.bind(k),limit=obj.travelLimit.bind(k);let wallOrEdge=false;
 obj.travelLimit=(...a)=>{const r=limit(...a);if(inStep&&r.why!=='free')wallOrEdge=true;return r;};
 obj.stepIn=(...a)=>{inStep=true;wallOrEdge=false;orig(...a);inStep=false;};
 obj.stepTo=(...a)=>{const r=to(...a);if(inStep&&r){calls++;if(r.blocked){blocked++;if(wallOrEdge)geometry++;else body++;}}return r;};
 const trace:unknown[]=[];w.sim.events.on('wallContact',e=>{if(e.id===k.id)wall++;});w.sim.events.on('enemyTelegraph',e=>{if(e.enemyId===k.id)start++;});
 for(let i=0;i<3600;i++){if(distXZ(w.player.pos,points[next])<.9){next=(next+1)%N;count++;if(next===0)laps++;}const yaw=angle(w.player.pos,points[next]),down:Action[]=doSprint?['forward','sprint']:['forward'];w.step(scriptedInput(down,[],[],yaw));hp(w);const v=k.view();trace.push(JSON.stringify([v.pos,v.vel,v.yaw,k.currentState(),w.player.pos,w.player.vel]));}
 return {clutter,doSprint,laps,count,blocked,calls,geometry,body,wall,start,trace};
}
it('orbit A/B 60s routes with and without clutter',()=>{
 for(const clutter of [false,true])for(const doSprint of [false,true]){const R=orbit(clutter,doSprint),{trace:_,...s}=R;console.log('orbit',JSON.stringify(s));expect(R.laps).toBeGreaterThan(2);if(clutter&&doSprint)expect(orbit(clutter,doSprint)).toEqual(R);}
}, 120_000); // five 60 s orbits: 1.2 s locally, 5.07 s on a loaded CI runner

it('twelve body-clipped step-in frames retain the shelf or kerb support',()=>{
 for(const [label,y,up] of [['shelf',1.1,false],['drop onto floor',.35,false],['uphill kerb',.34,true]] as const){
  const b=at(0,up?0:y,.04),c=at(0,up?y:0,-2.9),s=solid(up?box3(-4,0,-4,4,y,0):box3(-4,0,0,4,y,4));
  const r=run(flatLevel([s]),b,c,'forceFlurry',undefined,spawn(701,at(0,up?y:0,-1.23),0,{rest:'sit',groupId:15}),12);show('clipped '+label,r);expect(r.started).toBe(true);expect([r.bad,r.air,r.minY,r.maxY,r.err]).toEqual([0,0,n(y+.001),n(y+.001),0]);
 }
});
