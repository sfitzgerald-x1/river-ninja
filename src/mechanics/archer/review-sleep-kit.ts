import { FIXED_DT as dt, type EnemySpawn, type InputState, type Actor } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createPlayer } from '../player';
import { createBandit } from '../bandit';
import { createShogun } from '../boss';
import { ArcherActor } from './archer';
import { flatLevel, archerSpawn, bladeSpawn, at, factory } from './testkit';
export {dt,emptyInput,scriptedInput,box3,archerSpawn,bladeSpawn,at};
export const a=(x:unknown):any=>x;
export function world(spawns:EnemySpawn[]=[archerSpawn(1301,at(0,0,0),0)],activation=true,playerAt=at(0,0,130)){
 const level=flatLevel();level.bounds=box3(-350,-30,-350,350,60,350);level.terrain=terrainFromFn(-350,-350,2,351,351,()=>0);
 const sim=new Sim(level,{activation}),kit=createCombatKit(),player=createPlayer({spawn:playerAt,yaw:0,combat:kit.combat});sim.add(player);
 const enemies=spawns.map(s=>s.kind==='shogun'?createShogun(s,level,{shuriken:kit.shuriken}):s.class==='bandit'?createBandit(s,level,{shuriken:kit.shuriken}):factory(s,level,{shuriken:kit.shuriken}));enemies.forEach(e=>sim.add(e));
 const log:any[]=[];sim.events.onAny((type,p)=>log.push({type,p,time:sim.time}));
 const ctx=()=>sim.context(emptyInput(),dt),step=(i:InputState=emptyInput(),stepDt=dt)=>sim.step(i,stepDt);
 const run=(n:number)=>{for(let i=0;i<n;i++){step();a(player).health.heal(5);}};
 return {sim,kit,player,enemies,archers:enemies.filter((e):e is ArcherActor=>e instanceof ArcherActor),log,ctx,step,run};
}
export type W=ReturnType<typeof world>;
export function add(w:W,s:EnemySpawn){const e=s.kind==='shogun'?createShogun(s,w.sim.level,{shuriken:w.kit.shuriken}):s.class==='bandit'?createBandit(s,w.sim.level,{shuriken:w.kit.shuriken}):factory(s,w.sim.level,{shuriken:w.kit.shuriken});w.sim.add(e);return e;}
export function snap(e:any){return {pos:{...e.pos},yaw:e.yaw,aware:e.awareness(),meter:e.debug().meter,hp:e.hp(),shot:e.debug().shot,role:e.debug().role,returning:e.returning,settle:e.settleT,routePause:e.routePause,watchT:e.watchT,scanOwed:e.scanOwed};}
export function physical(e:any){const s=snap(e);return JSON.stringify({...s,pos:Object.fromEntries(Object.entries(s.pos).map(([k,v])=>[k,+(v as number).toFixed(6)])),yaw:+s.yaw.toFixed(6)});}
export function countUpdates(e:Actor){let n=0;const original=e.update.bind(e);e.update=(ctx)=>{n++;original(ctx);};return ()=>n;}
