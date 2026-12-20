// THE BOSS REVIEWER's mercy case (its file, pinned to MAIN's outcome under rule B final): a real 1-pip hit just before the
// tell gives mercy; the rush's one delivery is refused by it on tick 43 and the player stays at 4 — not cut after it expires.
import { it, expect } from 'vitest';
import { buildAscent } from '../../../world/ascent';
import { makeHit } from '../../shared/damage';
import { at, engage, setupReal } from './testkit';
it('uses actual player mercy from a real receiveHit immediately before the rush tell',()=>{
 const level=buildAscent(1), spawn=level.spawns.enemies.find(e=>e.boss==='shogun')!;
 const start=at(spawn.pos.x,spawn.pos.y,spawn.pos.z-7);
 const w=setupReal(start,{...spawn,pos:at(start.x,start.y,start.z+8),yaw:Math.PI},level);
 w.run(.05);engage(w);
 const hit=w.player.receiveHit(makeHit(w.master,w.player,{kind:'swipe',damage:1,heavy:false,knockback:0}),w.ctx());
 expect(hit.applied).toBe(true);expect(w.player.hp()).toBe(4);
 expect(w.master.debugStartAttack('rush',w.ctx())).toBe(true);
 const t0=w.sim.time, checks: unknown[][]=[];const receive=w.player.receiveHit.bind(w.player);
 w.player.receiveHit=(h,ctx)=>{const result=receive(h,ctx);if(h.kind==='enemyRush')checks.push([Math.round((ctx.time-t0)*60),result.applied,result.evadedBy??null]);return result;};
 for(let i=0;i<55;i++)w.step();
 const pick=false; // (rule B, final form: the slice keeps main's outcome — mercy spends the rush on tick 43, the player stays at 4)
 console.log('MERCY',JSON.stringify({checks,hp:w.player.hp()}));
 expect(checks.length).toBe(1);expect(checks[0][1]).toBe(pick);expect(w.player.hp()).toBe(pick?2:4);
 if(!pick)expect(checks[0][2]).toBe('mercy');
});
