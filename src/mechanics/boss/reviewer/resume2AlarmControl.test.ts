import { expect, test } from 'vitest';
import { at, rig } from './resume2Rig';

test('control: heavy alarm while Player is dead, identical real fixture on base and pick',()=>{
  const w=rig('master',at(0,0,-8)); w.run(3);
  const h=w.group[1];
  w.teleport(at(-6.1,0,3)); h.notice(w.ctx(),w.player.pos,'hit');
  expect(w.until(()=>w.events('enemyTelegraph').some(e=>e.p.enemyId===h.id),600)).toBe(true);
  const queued=(h as unknown as {shoutIn:number|null}).shoutIn;
  expect(queued).not.toBeNull();
  const f=w.frame;
  w.killPlayer(); expect(w.player.alive()).toBe(false); w.run(60);
  const timeline=w.log.filter(e=>e.frame>=f&&['bossEngaged','bossDisengaged','gate'].includes(e.type)).map(e=>[e.frame-f,e.type,e.p]);
  console.log('Heavy death beat baseline classifier',JSON.stringify({queued, timeline}));
});
