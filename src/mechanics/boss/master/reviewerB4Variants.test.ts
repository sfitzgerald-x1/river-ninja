import { expect, test } from 'vitest';
import { scriptedInput } from '../../../core/input';
import { distXZ } from '../../../core/math';
import { makeHit, deliverHit } from '../../shared/damage';
import { at, engage, MASTER_ID, masterSpawn, setupReal, templeHall } from './testkit';
import { ShogunMaster } from './master';
import type { Action } from '../../../core/contract';
const n=(x:number)=>+x.toFixed(6);
const inp=(yaw:number,down:Action[]=[],press:Action[]=[])=>{const i=scriptedInput(down,press,[],yaw);i.aimDir={x:Math.sin(yaw),y:0,z:Math.cos(yaw)};return i;};
// The reviewer's probe of 3152706 (review of the footwork re-cut), pinned: real second / third lights and the ACTUAL
// perfect-dodge riposte (a true right-roll whose i-frames take one of his hits, then L), each cell with the reactive step
// off and on. The step must never cost the player a hit: `damagedLess` is 0 in every mode (the riposte grid: 112 cells).
test('real second/third lights and actual perfect-dodge light riposte: the reactive step never steals a hit',()=>{
const rows:unknown[]=[];
for(const mode of ['L2','L3','riposte'] as const){
 let moves=0,lunge=0,hits=0,stepped=0,damagedLess=0;const stolen:unknown[]=[];const reach:unknown[]=[];
 const ds=mode==='riposte'?[3.8,4,4.2,4.35,4.40,4.44,4.46,4.48,4.50,4.52,4.56,4.62,4.7,4.8,5,5.3]:[1.8,2.4,2.5,2.6,2.7,2.75,2.8,2.85,2.9,3,3.1,3.2,3.4,3.7,4,4.3,4.6,4.9,5.2];
 for(const d of ds)for(const deg of [0,20,40,55,70,90,110]){
  function cell(off:boolean){
   ShogunMaster.reactOff=off;
   const w=setupReal(at(0,0,6-d),masterSpawn(),templeHall()),p=w.player,b=w.master;
   w.step();engage(w);const m=b as unknown as {setState(s:string):void;cooldown:number;dashCd:number;reactCd:number;swingsSinceStep:number;grounded:boolean;};
   m.setState('idle');m.grounded=true;m.cooldown=99;m.dashCd=99;m.reactCd=99;m.swingsSinceStep=99;
   Object.assign(b.pos,at(0,.001,6));Object.assign(b.vel,at(0,0,0));
   let pre=0;let pressAt=0;
   if(mode==='riposte'){
    w.step(inp(0,['right'],['dodge']));for(let j=0;j<3;j++)w.step(inp(0));
    deliverHit(w.ctx(),p,makeHit(b,p,{kind:'enemySlash',damage:1,knockback:1}));expect(w.events('perfectDodge')).toHaveLength(1);
    w.step(inp(0));w.step(inp(0));pre=0;
   } else {
    w.step(inp(Math.PI,[],['attack']));
    const interval=30; pre=mode==='L2'?interval:2*interval;
    for(let j=1;j<pre;j++)w.step(inp(j<=interval?Math.PI:0,[],j===interval?['attack']:[]));
   }
   m.reactCd=0;
   if(mode!=='riposte'){Object.assign(b.pos,at(p.pos.x,.001,p.pos.z+d));Object.assign(b.vel,at(0,0,0));}
   const base=b.hp(),startGap=distXZ(p.pos,b.pos),lt=w.log.length;
   const yaw=Math.atan2(b.pos.x-p.pos.x,b.pos.z-p.pos.z)+deg*Math.PI/180;
   let step=false,frame=0,peakApproach=0,actionGap:number|undefined;
   for(let i=0;i<70;i++){
    w.step(inp(yaw,[],i===pressAt?['attack']:[]));
    const v=p.view(); if(v.anim==='swipe'&&v.comboIndex===(mode==='L2'?1:mode==='L3'?2:0)&&actionGap===undefined){actionGap=distXZ(p.pos,b.pos);frame=i;}
    const f=b.view().footwork;step||=f==='sidestep'||f==='backstep';
    if(actionGap!==undefined)peakApproach=Math.max(peakApproach,startGap-distXZ(p.pos,b.pos));
   }
   const sw=w.log.slice(lt).filter(e=>e.type==='swipe'&&e.p.ownerId===p.id&&e.p.comboIndex===(mode==='L2'?1:mode==='L3'?2:0));
   const hit=w.log.slice(lt).filter(e=>e.type==='hit'&&e.p.attackerId===p.id&&e.p.targetId===MASTER_ID).map(e=>({kind:e.p.kind,damage:e.p.damage}));
   return {d,deg,startGap:n(startGap),actionGap:actionGap===undefined?null:n(actionGap),frame,step,peakApproach:n(peakApproach),hit,loss:base-b.hp(),swing:sw.map(e=>e.p.rhythm)};
  }
  const off=cell(true), on=cell(false);if(off.swing.length&&(mode!=='riposte'||off.swing.includes('riposte')))moves++;
  if(off.loss>0)hits++;
  if(off.loss>0&&off.actionGap!==null&&off.actionGap>2.7&&off.peakApproach>.1){lunge++;if(reach.length<3)reach.push({off,on});}
  if(on.step)stepped++;
  if(on.loss<off.loss){damagedLess++;if(on.step&&stolen.length<8)stolen.push({off,on});}
 }
 rows.push({mode,moves,lunge,hits,stepped,damagedLess,reach,stolen});
}
ShogunMaster.reactOff=false;
for(const row of rows)console.log('variants',JSON.stringify(row));
for(const row of rows as {mode:string;damagedLess:number}[])expect(row.damagedLess,row.mode).toBe(0);
},600000);
