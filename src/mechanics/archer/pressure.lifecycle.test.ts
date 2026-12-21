// @ts-nocheck — the reviewer's probe source, kept verbatim but for its dumps
// ARCHER PRESSURE — the archer reviewer's REAL-PLAYER LIFECYCLE PROBE (its third read of 27370786), kept as a regression:
// the real Player's shuriken kills a holder while its arrow flies, then raw removal / retirement / same-id replacement /
// the game's replaceGroups + resumePlayer, each on a living shooter and on its corpse; and two real targets. Physical threats
// (arrows by throw.projectileId and shooter instance, stuck remnants excluded) never exceed two; a claim is gone on the
// first harmless step (no leak). (Its JSON dumps removed; its assertions unchanged.)
import { it, expect } from 'vitest';
import { setup, heal, aim, at, emptyInput } from './pressure.probekit';
import { createArcher } from './archer';
import { createPlayer } from '../player';
import { createCombatKit } from '../combat';
import { replaceGroups, resumePlayer } from '../../game/resume';
import { squadsOf } from '../enemies/squad';
import { slotHolders } from './pressure';
const save = (_suffix: string, _data: unknown) => undefined; // (the probe's JSON dump, not kept)
// Instance identity matters across a same-id replacement. Each actual projectile is associated with the instance
// that emitted its throw, not with today's actor carrying the same numeric id.
function observer(w:ReturnType<typeof setup>) {
  const instances = new Map<any,number>(); const arrows = new Map<number,{instance:number,target:number}>();
  let seq=0; const key=(a:any)=>{if(!instances.has(a))instances.set(a,++seq);return instances.get(a)!;};
  w.sim.events.on('throw', e=>{if(e.kind==='arrow') {const a=w.sim.actors.find(a=>a.id===e.ownerId);arrows.set(e.projectileId,{instance:key(a),target:w.sim.player!.id});}});
  return () => {
    const targets=new Map<number,Set<number>>();
    const add=(t:number,i:number)=>{if(!targets.has(t))targets.set(t,new Set());targets.get(t)!.add(i);};
    for(const a of w.sim.actors as any[])if(a.alive()&&(a.shot==='draw'||a.shot==='release'))add(a.slotTo,key(a));
    for(const p of w.sim.projectiles)if(p.alive()&&!p.view().stuck&&p.view().kind==='arrow'){const a=arrows.get(p.id);if(a)add(a.target,a.instance);}
    return Object.fromEntries([...targets].map(([t,s])=>[t,[...s]]));
  };
}
for (const mode of ['removed-live','removed-corpse','retired-live','retired-corpse','same-id-live','same-id-corpse','resume-live','resume-corpse'] as const) {
  it(`lifecycle ${mode}: in-flight threats retain capacity and disappear when harmless`,()=>{
    const w=setup(4); const physical=observer(w); const a:any=w.archers[0];
    if(mode.includes('corpse'))a.health.hp=8;
    let acted=false, when=0, pid:number|null=null, arrowAfter=false, arrowGone:number|null=null,max=0;
    const breaches:any[]=[],tail:any[]=[], immediatelyAfterHarmless:any[]=[], snapshots:any[]=[];
    for(let k=0;k<900;k++){
      const input=mode.includes('corpse')?aim(w,{...a.pos,y:a.pos.y+1},[],k===45?['throw']:[]):emptyInput();
      w.step(input);heal(w);
      const rel=w.releases(a.id)[0];
      if(!acted&&rel&&(!mode.includes('corpse')||!a.alive())){
        pid=rel.p.projectileId as number;const flying=w.sim.projectiles.find(p=>p.id===pid);expect(flying?.alive()&&!flying.view().stuck).toBe(true);
        when=w.sim.time;
        const spawn=()=>{const fresh=createArcher({id:100,kind:'ninja',class:'archer',pos:at(0,0,18),yaw:Math.PI,groupId:1},w.sim.level,{shuriken:w.kit.shuriken});w.sim.add(fresh);fresh.notice(w.ctx(),{...w.player.pos},'group');};
        if(mode.startsWith('removed'))w.sim.actors.splice(w.sim.actors.indexOf(a),1);
        else if(mode.startsWith('retired'))a.retire(w.ctx());
        else if(mode.startsWith('same-id')){w.sim.actors.splice(w.sim.actors.indexOf(a),1);spawn();}
        else {
          replaceGroups(w.sim,new Set([a.id]),new Set([a.groupId]),[],w.ctx(),{
            release:id=>{for(const sq of squadsOf(w.sim.physics)){sq.release(id);sq.members.delete(id);}},
            emitDisengage:e=>w.sim.events.emit('bossDisengaged',e),spawnFresh:spawn,
          });
          // Production resumes the player synchronously after the group swap. No frame can intervene.
          resumePlayer(w.player,{...w.player.pos},w.ctx());
          w.alertAll();
        }
        acted=true;arrowAfter=!!w.sim.projectiles.find(p=>p.id===pid)?.alive();
      }
      const threats=physical();const n=Math.max(0,...Object.values(threats).map(s=>s.length));max=Math.max(max,n);
      if(n>2)breaches.push({t:w.sim.time,threats,arrowAlive:w.sim.projectiles.some(p=>p.id===pid&&p.alive()),projectiles:w.sim.projectiles.filter(p=>p.alive()).map(p=>p.view()),holders:slotHolders(w.sim.physics,w.player.id)});
      if(acted&&arrowGone===null&&!w.sim.projectiles.some(p=>p.id===pid&&p.alive()))arrowGone=w.sim.time;
      if(acted&&w.sim.time>10&&slotHolders(w.sim.physics,w.player.id).includes(a.id)&&!w.sim.actors.includes(a)&&!mode.startsWith('same-id')&&!mode.startsWith('resume'))tail.push(w.sim.time);
      if(acted&&!mode.startsWith('same-id')&&!mode.startsWith('resume')&&!w.sim.projectiles.some(p=>p.id===pid&&p.alive()&&!p.view().stuck)&&slotHolders(w.sim.physics,w.player.id).includes(a.id))immediatelyAfterHarmless.push(w.sim.time);
      if(k%60===0)snapshots.push({t:w.sim.time,shot:a.shot,cooldown:a.cooldown,slot:a.slotTarget?.() ?? a.pressureFacts(),holders:slotHolders(w.sim.physics,w.player.id),n});
    }
    save('.'+mode,{mode,acted,when,pid,arrowAfter,arrowGone,max,breaches,tail,immediatelyAfterHarmless,snapshots,releases:w.releases().map(e=>({t:e.time,id:e.p.ownerId,pid:e.p.projectileId}))});
    expect(acted).toBe(true);expect(max,'physical simultaneous threats').toBeLessThanOrEqual(2);
    expect(tail.length,'removed old holder must not reserve forever after its arrow is harmless').toBe(0);
    expect(immediatelyAfterHarmless,'old removed/retired shooter must free its claim on the first harmless step').toEqual([]);
  },120000);
}
for(const corpse of [false,true]) it(`two real targets, corpse=${corpse}: an arrow stays charged to its original target after the current target switches`,()=>{
  const w=setup(4);const a:any=w.archers[0];if(corpse)a.health.hp=8;const physical=observer(w);const kit=createCombatKit();const b:any=createPlayer({id:2,spawn:at(2,.001,2),combat:kit.combat});b.autoRespawn=false;
  let switched=false, switchAt=0, oldIds:number[]=[], oldPids:number[]=[], independent=false;const rows:any[]=[],errors:any[]=[];
  for(let k=0;k<600;k++){
    w.step(corpse?aim(w,{...a.pos,y:a.pos.y+1},[],k===45?['throw']:[]):emptyInput());heal(w);b.health.heal(100);
    if(!switched&&w.releases().length>=2&&(!corpse||!a.alive())){oldIds=w.releases().slice(0,2).map(e=>Number(e.p.ownerId));oldPids=w.releases().slice(0,2).map(e=>Number(e.p.projectileId));if(corpse){expect(oldIds).toContain(a.id);expect(w.sim.projectiles.some(p=>p.id===Number(w.releases(a.id)[0].p.projectileId)&&p.alive()&&!p.view().stuck)).toBe(true);}w.sim.add(b);w.sim.player=b;switchAt=w.sim.time;switched=true;}
    if(switched){
      const live=oldPids.filter(id=>w.sim.projectiles.some(p=>p.id===id&&p.alive()&&!p.view().stuck));
      const ah=slotHolders(w.sim.physics,w.player.id),bh=slotHolders(w.sim.physics,b.id),threats=physical();
      for(const id of live){const owner=Number(w.releases().find(e=>e.p.projectileId===id)!.p.ownerId);if(!ah.includes(owner)||bh.includes(owner))errors.push({t:w.sim.time,id,owner,ah,bh});}
      if(live.length&&bh.some(id=>!oldIds.includes(id)))independent=true;
      if(Object.values(threats).some(x=>x.length>2))errors.push({t:w.sim.time,threats});
      if(k%10===0)rows.push({t:w.sim.time,live,ah,bh,threats});
    }
  }
  save('.targets-'+corpse,{switchAt,oldIds,oldPids,independent,errors,rows});expect(switched).toBe(true);expect(independent).toBe(true);expect(errors).toEqual([]);
},120000);
