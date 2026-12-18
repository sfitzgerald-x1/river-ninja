import { expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { court } from './testkit';
import { createDragonEmpress } from './empress';
import { empressCourt } from './court';
import { GateController } from '../../core/gates';

it('fallback cannot disengage fresh encounter if real player swing hits before fresh first update',()=>{
  const rows:any[]=[];
  for(let replaceAt=1;replaceAt<=12;replaceAt++){
    const level=empressCourt({heavies:false}); level.forts[0].gate=level.forts[0].entrances[0];
    const w=court({level,playerAt:{x:0,y:0,z:-1}}); const gatesController=new GateController(w.sim);
    w.step();w.engage();gatesController.step();
    w.real.teleport({x:0,y:0,z:7.7},w.ctx(),0);
    for(let i=0;i<replaceAt;i++) w.step(scriptedInput([],i===0?['attack']:[],[],0));
    const old=w.empress;
    w.sim.actors.splice(w.sim.actors.indexOf(old),1); // skip retire: exercise promised safety net
    const e=createDragonEmpress(w.level.spawns.enemies[0],w.level,{shuriken:w.kit.shuriken});w.sim.add(e);
    const from=w.log.length;
    w.step(scriptedInput([],[],[],0)); gatesController.step();
    const closed=gatesController.isClosed(2);
    const ev=w.log.slice(from).filter(x=>x.p.enemyId===700 || x.p.targetId===700 || x.type==='bossDisengaged').map(x=>({type:x.type,p:x.p}));
    const gates=ev.filter(x=>x.type==='bossEngaged'||x.type==='bossDisengaged');
    const last=gates[gates.length-1]?.type;
    const time=w.sim.time;
    for(let i=0;i<60;i++){w.step();gatesController.step();w.real.health.heal(5);}
    rows.push({replaceAt,time,hp:e.hp(),engaged:e.debug().engaged,last,closed,closedOneSecondLater:gatesController.isClosed(2),events:ev});
  }
  console.log('FALLBACK-ORDER',JSON.stringify(rows));
  const bad=rows.filter(x=>x.engaged && x.last==='bossDisengaged');
  expect(bad).toEqual([]);
});
