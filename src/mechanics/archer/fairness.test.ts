import { it, expect } from 'vitest';
import type { Vec3 } from '../../core/math';
import { angleDiff, distXZ } from '../../core/math';
import { arena,archerSpawn,at } from './testkit';
import { FIXED_DT } from '../../core/contract';
const deg=(v:number)=>v*180/Math.PI;
const bearing=(a:Vec3,b:Vec3)=>Math.atan2(b.x-a.x,b.z-a.z);
const off=(a:number,b:number)=>Math.abs(deg(angleDiff(a,b)));
const root=at(0,0,0),far=at(0,0,-65);
type Group={pts:Vec3[]};type Frozen={i:number;from:number;groups:Group[];pending:Vec3[];order:number[]};
const state=(a:ReturnType<typeof mk>['a'])=>a as unknown as {watchT:number;wantYaw:number;watchPts:Vec3[][];lastCovered:Map<Vec3,number>;servingLane:Vec3|null;frozenScan:Frozen|null};
function mk(watch:Vec3[],p:Vec3){const w=arena([archerSpawn(1163,root,0,{watch})],far,{player:'stub'});w.run(.1);const a=w.archers[0];a.pos={...p};return{w,a};}
// close lane 7 (the reviewer's probe, kept): a script shoves the lookout 0.56 m from side to side of a lane at its feet every
// time its body gets within 68° of that lane's bearing. The SHOVED lane itself can never be covered by turning (proof: no
// shove that frame → its offset must fall from ≥ 68° to ≤ 40° in one step, but a step is at most 27.63°; a shove that frame
// → the mirrored bearing is 126.9° away and the body would have to cross it the wrong way), so the property is that the
// shoved lane's failures never starve the OTHER lane: it is covered within one cycle (18 s) + one share (6 s).
for (const shoved of [0, 1]) it(`adversarial movement against lane ${shoved} cannot hold a serving lane indefinitely or starve the other lane`,()=>{
 const lanes=[at(0,0,1.2),at(0,0,.4)];const target=lanes[shoved],other=lanes[1-shoved],A=at(-.28,0,1.06),B=at(.28,0,1.06);
 const summary=[];
 for(const hostile of [false,true]) {
  const {a,w}=mk([target,other],B);const s=state(a);s.watchT=0;const n=60*100;
  let maxBody=0,away=0,nudges=0,previous=a.yaw,firstLock=0,lockFrames=0,lostLock=false,firstOther=0,firstTarget=0,last=[0,0],longest=[0,0],currently=B;const tags=[];
  for(let i=0;i<n;i++){
   const t=s.watchT+FIXED_DT,phase=((t%18)+18)%18;
   const canWatch=phase>=6;
   if(hostile&&canWatch) {
    const attempting=off(a.yaw,bearing(currently,target));
    if((!s.frozenScan||s.frozenScan?.i===0)&& s.frozenScan && attempting<68){currently=currently===B?A:B; nudges++;}
   }
   a.pos={...currently};w.step();maxBody=Math.max(maxBody,off(a.yaw,previous));previous=a.yaw;
   if(!canWatch)away++;
   if(canWatch&&s.servingLane&&distXZ(s.servingLane,target)<1e-8){if(!firstLock)firstLock=i+1;lockFrames++;}
   if(firstLock&&!s.servingLane)lostLock=true;
   if(canWatch){
    for(let j=0;j<2;j++)if(off(a.yaw,bearing(a.pos,[target,other][j]))<=40+1e-7){longest[j]=Math.max(longest[j],(i+1-last[j])/60);last[j]=i+1;if(j===0&&!firstTarget)firstTarget=i+1;if(j===1&&!firstOther)firstOther=i+1;}
   }
   if(i>=358&&i<370)tags.push([i+1,Number(deg(a.yaw).toFixed(2)),Number(deg(s.wantYaw).toFixed(2)),s.servingLane?.z,currently.x,s.frozenScan?.order]);
  }
  longest=longest.map((x,j)=>Math.max(x,(n-last[j])/60));
  console.log('HOSTILE',hostile,'away',away,'nudges',nudges,'lock',firstLock,lockFrames,lostLock,'seen',firstTarget,firstOther,'gap',longest,'maxYawStep',maxBody,'setup',JSON.stringify(tags));
  expect(maxBody).toBeLessThan(27.6333);summary.push({away,longest});
 }
 expect(summary[1].away).toBe(summary[0].away);
 expect(Math.max(...summary[0].longest)).toBeLessThanOrEqual(24); // undisturbed: both lanes
 expect(summary[1].longest[1]).toBeLessThanOrEqual(24); // shoved: the OTHER lane is never starved
});
it('pending admission preserves the coverage timestamps of the existing lanes',()=>{
 const point=at(0,0,1.2),farPoint=at(0,0,2),{a,w}=mk([point,farPoint],point),s=state(a);
 s.watchT=6.1;w.step();const f=s.frozenScan!;
 const [q1,q2]=s.watchPts[0];expect(f.pending).toContain(q1);const original=s.lastCovered.get(q2);expect(original).toBeDefined();
 a.pos=at(.21,0,1.2);a.yaw=Math.PI;w.step();
 console.log('PENDING_DEADLINES',original,s.lastCovered.get(q2),f===s.frozenScan,s.frozenScan?.pending.length,s.frozenScan?.groups.length);
 expect(s.frozenScan?.pending.length).toBe(0);expect(s.lastCovered.get(q2)).toBe(original);
});
