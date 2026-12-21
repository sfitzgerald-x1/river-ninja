import type {Level,Action} from '../../core/contract';
import {scriptedInput} from '../../core/input';
import {buildJourney} from '../../world/ascent/journey';
import {court} from './testkit';
export const full=buildJourney(1); export const spawn=full.spawns.enemies.find(s=>s.boss==='dragonEmpress')!;
export function level(guards=false):Level{return {...full,spawns:{...full.spawns,enemies:full.spawns.enemies.filter(s=>guards?s.groupId===spawn.groupId:s.id===spawn.id).map(s=>({...s,pos:{...s.pos}}))}}};
export function rig(pat='ring',at={x:-20,y:30.001,z:226},guards=false){const w=court({level:level(guards),gates:'swing',playerAt:at,playerYaw:0}); const E=w.empress as any; const tells:any[]=[],cancels:any[]=[],hits:any[]=[],zones:any[]=[];w.sim.events.on('groundTell',e=>tells.push({...e,t:w.sim.time}));w.sim.events.on('groundTellCancel',e=>cancels.push({...e,t:w.sim.time}));w.sim.events.on('fireZone',e=>zones.push({...e,t:w.sim.time}));w.sim.events.on('hit',e=>{if(e.targetId===w.player.id)hits.push({...e,t:w.sim.time,p:{...w.player.pos},above:w.player.pos.y-w.sim.physics.terrainHeight(w.player.pos.x,w.player.pos.z)})});E.force=pat; w.run(.05);w.engage();const step=(i=scriptedInput())=>w.step(i);const until=(kind:string)=>{for(let i=0;i<900&&!tells.some(t=>t.kind===kind);i++)step();const t=tells.find(t=>t.kind===kind);if(!t)throw Error('missing '+kind);return t};return{w,E,tells,cancels,hits,zones,step,until};}
export function place(r:ReturnType<typeof rig>,p:{x:number,y:number,z:number}){Object.assign(r.w.player.pos,p);Object.assign(r.w.player.vel,{x:0,y:0,z:0});r.E.prevPlayerPos={...p};}
export function inp(down:Action[]=[],press:Action[]=[],yaw=0){return scriptedInput(down,press,[],yaw)}
