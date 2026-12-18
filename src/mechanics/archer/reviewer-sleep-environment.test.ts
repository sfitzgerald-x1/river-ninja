// @ts-nocheck — the reviewer's probe (A-SLEEP review of cfd7f9f), pinned verbatim
import {it,expect} from 'vitest';
import {world,at,box3,physical,a,archerSpawn,bladeSpawn,dt} from './review-sleep-kit';
import {GateController} from '../../core/gates';
it('a gate closing over an asleep guard preserves full-rate collision resolution',()=>{
 const act=world(),full=world();act.run(120);full.run(120);
 for(const w of [act,full]){w.sim.level.forts=[{id:50,bossId:500,gate:box3(-2,0,-0.5,2,4,0.5),bounds:box3(-20,-1,-20,20,10,20),tier:1} as any];const g=new GateController(w.sim);w.sim.events.emit('bossEngaged',{bossId:500,fortId:50});g.step();}
 act.run(60);full.run(60);console.log('GATE OVERLAP',JSON.stringify({act:act.archers[0].pos,full:full.archers[0].pos,sleep:act.archers[0].canSleep(act.ctx())}));expect(physical(act.archers[0])).toBe(physical(full.archers[0]));
});
it('raw removal of a token-owning mate stops blocking sleep',()=>{
 const w=world([archerSpawn(1301,at(0,0,0),0),bladeSpawn(1401,at(200,0,0),0)]);w.run(120);const b=a(w.enemies[1]);b.squad.requestMelee(b.id,2);w.sim.actors=w.sim.actors.filter(x=>x!==b);w.sim.time+=dt;
 console.log('REMOVED TOKEN OWNER',JSON.stringify({sleep:w.archers[0].canSleep(w.ctx()),melee:[...b.squad.melee]}));expect(w.archers[0].canSleep(w.ctx())).toBe(true);
});
