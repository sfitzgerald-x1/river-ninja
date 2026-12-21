// @ts-nocheck — the reviewer's probe source, kept verbatim but for its dumps
// ARCHER PRESSURE — the archer reviewer's REAL-PLAYER LANE-TRANSITION PROBE (its third read of 27370786), kept as a
// regression: a scripted, non-attacking allied body blocks / clears a real archer's friendly lane while a turn frees; the
// continuously eligible archer draws on the step it frees, and a returning archer has no retained age. (Its JSON dumps
// removed; its assertions unchanged.)
import { it, expect } from 'vitest';
import { setup, heal, Boss, at, emptyInput } from './pressure.probekit';
import { slotHolders } from './pressure';
// A non-attacking scripted allied body moves into/out of a real archer's friendly lane. It affects only the
// friendly-body test, not solid LOS or the pressure API. The target is the real Player, all four bows are real.
for(const mode of ['blocked-then-clear','clear-then-blocked','clear-block-clear'] as const){
  it(`queue age: ${mode}`,()=>{
    const w=setup(4);const blocker=new Boss();w.sim.add(blocker as any);
    const a:any=w.archers[2], b:any=w.archers[3];let releaseAt:number|null=null;
    const history:any[]=[];let lastDraw=0;
    const clearAt=.65,blockAt=.65,freeAt=mode==='clear-block-clear'?1.0:.75;
    for(let k=0;k<180;k++){
      const t=w.sim.time;
      const blocked=mode==='blocked-then-clear'?t<clearAt-1e-9:mode==='clear-then-blocked'?t>=blockAt-1e-9:t>=blockAt-1e-9&&t<.95-1e-9;
      blocker.pos=blocked?{x:(a.pos.x+w.player.pos.x)/2,y:a.pos.y,z:(a.pos.z+w.player.pos.z)/2}:at(70,0,70);
      if(releaseAt===null&&t>=freeAt-1e-9){w.archers[0].retire(w.ctx());releaseAt=t;}
      w.step(emptyInput());heal(w);
      const tells=w.log.filter(e=>e.type==='enemyTelegraph'&&e.p.kind==='shoot');
      history.push({t:w.sim.time,blocked,holders:slotHolders(w.sim.physics,w.player.id),a:{shot:a.shot,wait:a.pressureStats.waited,pos:{...a.pos}},b:{shot:b.shot,wait:b.pressureStats.waited,pos:{...b.pos}},draws:tells.slice(lastDraw)});lastDraw=tells.length;
    }
    const draws=w.log.filter(e=>e.type==='enemyTelegraph'&&e.p.kind==='shoot'&&e.time>=releaseAt!-1e-9);
    const first=draws[0];const output={mode,releaseAt,first,draws,history};
    void output; // (the probe's JSON dump, not kept)
    expect(releaseAt).not.toBeNull();expect(a.pressureStats.waited).toBeGreaterThan(0);expect(b.pressureStats.waited).toBeGreaterThan(0);
    expect(first?.p.enemyId,'continuously clear waiter103 precedes (re)joining102').toBe(103);
    expect(first.time-releaseAt!,'blocked waiter must not suppress a clear waiter while a turn is free').toBeLessThanOrEqual(1/60+1e-8);
  },120000);
}
