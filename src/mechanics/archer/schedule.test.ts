import { it,expect } from 'vitest';
import type { Vec3 } from '../../core/math';
import { distXZ,angleDiff } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { NINJA } from '../shared/tuning';
import { arena,archerSpawn,at } from './testkit';
import type { ArcherActor } from './archer';
const r=(d:number)=>d*Math.PI/180,deg=(a:number)=>a*180/Math.PI;
const bearing=(p:Vec3,q:Vec3)=>Math.atan2(q.x-p.x,q.z-p.z);
const gap=(a:number,b:number)=>Math.abs(deg(angleDiff(a,b)));
const origin=at(0,0,0),far=at(0,0,-65),center=at(0,0,1.2);
const ray=(p:Vec3,d:number,len:number)=>at(p.x+Math.sin(r(d))*len,0,p.z+Math.cos(r(d))*len);
type G={pts:Vec3[]};type F={groups:G[];from:number;at:Vec3;cycle:number};
const priv=(a:ArcherActor)=>a as unknown as {watchT:number;wantYaw:number;frozenScan:F|null;lastBearing:Map<Vec3,number>;scanDirs():number[];watchPts:Vec3[][];liveInterval(g:G):{lo:number;hi:number}|null;shareIndex(f:F,t:number):number};
function mk(pts:Vec3[],p:Vec3,yaw=Math.PI){const w=arena([archerSpawn(1602,origin,yaw,{watch:pts})],far,{player:'stub'});const a=w.archers[0];w.run(.1);a.pos={...p};const s=priv(a);s.watchT=0;return {a,w,s};}
const watch=[at(-.13,0,1.33),at(-.25,0,.86),at(.32,0,1.05),at(-.12,0,1.42),at(.37,0,1.5),at(.19,0,1.55)];
const A=at(-.04,0,1.18),B=at(.10,0,1.23);
it('alternating sub-threshold pushes cannot starve the next lane by restarting its schedule',()=>{
 const data=[];const settled=mk(watch,A).a.scanYaw(6.1)!;
 for(const period of [0,15,1]){
  const {a,w,s}=mk(watch,A,settled);expect(a.scanCycle()).toBe(18);expect(distXZ(A,B)).toBeLessThan(.15);
  let previous:F|null=null,regroups=0,invalid=0,away=0,planned=0,actual=0,maxBody=0,minLane=Infinity,oldYaw=a.yaw;const layouts=[];
  for(let i=0;i<2160;i++){
   const phase=s.watchT+FIXED_DT;
   if(period&&phase>6&&phase<18)a.pos={...((Math.floor((i-360)/period)%2===1)?B:A)};else a.pos={...A};
   if(previous&&phase<18&&phase>6&&distXZ(previous.at,a.pos)>.01&&s.liveInterval(previous.groups[s.shareIndex(previous,phase-6)])===null)invalid++;
   w.step();maxBody=Math.max(maxBody,gap(a.yaw,oldYaw));oldYaw=a.yaw;
   if(s.watchT<18&&s.frozenScan&&s.frozenScan!==previous){regroups++; if(layouts.length<2)layouts.push(s.frozenScan.groups.map(g=>g.pts.map(q=>watch.findIndex(p=>distXZ(p,q)===0))));}
   previous=s.frozenScan;
   const u=(s.watchT%18+18)%18;
   if(i<1080&&u<6)away++;
   if(u<6)continue;
   const yaw=bearing(a.pos,watch[2]);minLane=Math.min(minLane,gap(yaw,s.wantYaw));
   if(!planned&&gap(yaw,s.wantYaw)<=40+1e-7)planned=i+1;
   if(!actual&&gap(yaw,a.yaw)<=50+1e-7)actual=i+1;
  }
  const bound=deg(Math.PI*(1-Math.exp(-NINJA.turnRate*FIXED_DT)));
  console.log('RESET',period,JSON.stringify(layouts),regroups,invalid,away,planned,actual,minLane,maxBody,bound);
  expect(maxBody).toBeLessThanOrEqual(bound+1e-8);data.push({planned,actual,away});
 }
 expect(data[1].away).toBe(data[0].away);expect(data[2].away).toBe(data[0].away);
 expect((data[1].planned-data[0].planned)/60).toBeLessThanOrEqual(4);
 expect((data[1].actual-data[0].actual)/60).toBeLessThanOrEqual(4);
 expect((data[2].planned-data[0].planned)/60).toBeLessThanOrEqual(4);
});
it('an exactly 80 degree interval and a microscopic oscillation cause one split, not alternating merge/split',()=>{
 const pts=[ray(center,-40,.4),ray(center,40,.4)],{a,s}=mk(pts,center);
 const t=6.5;a.scanYaw(t);let last=s.frozenScan,changes=0;expect(last?.groups).toHaveLength(1);
 for(let i=0;i<120;i++){
  a.pos=at(0,0,center.z+(i%2===0?1e-7:-1e-7));
  const time=t+i/60;const y=a.scanYaw(time)!;expect(Number.isFinite(y)).toBe(true);
  if(s.frozenScan!==last){changes++;last=s.frozenScan;}
 }
 console.log('WOBBLE',changes,last?.groups.length);expect(changes).toBe(1);expect(last?.groups).toHaveLength(2);
});
it('remembered coincident bearing refreshes once its group member is in range again',()=>{
 const {a,s}=mk([center],at(-.16,0,1.2));const t=6.5;
 const headings=[a.scanYaw(t)!];a.pos=at(.02,0,1.2);headings.push(a.scanYaw(t+.02)!);a.pos=at(.16,0,1.2);headings.push(a.scanYaw(t+.04)!);
 a.pos=at(-.02,0,1.2);headings.push(a.scanYaw(t+.06)!);
 console.log('MEMORY',headings.map(deg),s.lastBearing.size);
 expect(headings.map(h=>Math.sign(h))).toEqual([1,1,-1,-1]);a.setWatch([center]);expect(s.lastBearing.size).toBe(0);
});
it('a previously coincident point with no bearing joins the current scan as soon as its bearing becomes valid',()=>{
 const {a,w,s}=mk([center],center,Math.PI/2);s.watchT=6.1;w.step();const first=s.frozenScan;
 expect(first?.groups).toHaveLength(0);expect(gap(s.wantYaw,Math.PI/2)).toBeLessThan(1e-8);
 a.pos=at(.2,0,1.2);const q=at(-2,0,1.2);Object.assign(w.player.pos,q);
 let seen=0;w.run(10,undefined,()=>{if((a as unknown as {seen:boolean}).seen)seen++;});
 console.log('FIRST_VALID',deg(s.wantYaw),deg(bearing(a.pos,center)),seen,s.frozenScan===first,s.frozenScan?.groups.length);
 expect(seen).toBeGreaterThan(0);
});
it('independent active-group invariant on 96 stationary placements and random sub-threshold nudges',()=>{
 const shapes=[[center],[ray(origin,-10,6),ray(origin,10,6)],[ray(origin,0,2),ray(origin,30,20)],[at(0,0,2.2),at(0,0,2.35),at(.69,0,1.33)]];
 let checks=0,worst=0,seed=732984;
 const rand=()=> ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const test=(points:Vec3[],p:Vec3,n:number,jitter:boolean)=>{
  const {a,s}=mk(points,p);
  for(let i=0;i<n;i++){
   if(jitter&&i%60===0)a.pos=ray(p,360*rand(),.49*rand());
   const t=(i+.5)*FIXED_DT,heading=a.scanYaw(t);
   if(heading===null||!s.frozenScan?.groups.length)continue;
   const cycle=a.scanCycle(),local=((t%cycle+cycle)%cycle-6)%12;
   const group=s.frozenScan.groups[s.shareIndex(s.frozenScan,local)];
   for(const q of group.pts){
    const b=distXZ(a.pos,q)>=.15?bearing(a.pos,q):s.lastBearing.get(q);
    if(b!==undefined){worst=Math.max(worst,gap(heading,b));checks++;}
   }
  }
 };
 for(const points of shapes)for(const d of [.5,1.2,2.4])for(let b=0;b<360;b+=45)test(points,ray(origin,b,d),1080,false);
 test(watch,A,3600,true);console.log('INVARIANT',checks,worst);expect(worst).toBeLessThanOrEqual(40+1e-7);
});

it('close lane 6 invariant: under seeded random sub-0.5 m nudges every second, every lane with a valid bearing is covered by the BODY at least once every (cycle + one group share)', () => {
  const pts = [ray(origin, 0, 2), ray(origin, 35, 2.5), ray(origin, -50, 3), ray(origin, 115, 1.5), ray(origin, -160, 2.2)];
  const { a, w, s } = mk(pts, origin, 0);
  let seed = 991;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const last = pts.map(() => 0);
  const gaps = pts.map(() => 0);
  const L = a.lookout;
  let maxShare = 0;
  for (let i = 0; i < 60 * 120; i++) {
    if (i % 60 === 30) a.pos = ray(origin, 360 * rand(), 0.49 * rand());
    w.step();
    const t = w.sim.time;
    const f = s.frozenScan;
    if (f && f.groups.length) maxShare = Math.max(maxShare, L.watchDwell / f.groups.length);
    pts.forEach((q, k) => {
      const b = distXZ(a.pos, q) >= 0.15 ? bearing(a.pos, q) : s.lastBearing.get(q);
      if (b === undefined) return;
      if (gap(a.yaw, b) <= 40 + 1e-7) {
        gaps[k] = Math.max(gaps[k], t - last[k]);
        last[k] = t;
      }
    });
  }
  const tEnd = w.sim.time;
  pts.forEach((_, k) => (gaps[k] = Math.max(gaps[k], tEnd - last[k])));
  const bound = a.scanCycle() + L.watchDwell; // the cycle plus the largest possible group share (one group: the whole dwell)
  console.log('LANE_GAPS', JSON.stringify(gaps.map((g) => +g.toFixed(2))), 'bound', bound, 'cycle', a.scanCycle(), 'largest share seen', maxShare);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(bound + 1e-6);
});
