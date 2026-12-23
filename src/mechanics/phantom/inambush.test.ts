// `inAmbush()`: does a white still lie in wait? The game asks it before it marks a court's last enemy (gateKeepers.ts): one in hiding is
// not to be given away at once. True hidden at its post and only then, whether it has a body or not.
import { describe, expect, it } from 'vitest';
import { deliverHit, makeHit } from '../shared/damage';
import { at, flatLevel, setup, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** two whites at (±2, 0, 0) whose trigger is 4 m round (0, 0, 20): he can walk about them without springing it */
const pair = (over: B = {}) => [901, 902].map((id, i) => spawn(id, at(i ? 2 : -2, 0, 0), 0, 'phantom', { groupId: 9, ambush: { at: at(0, 0, 20), radius: 4, ...over } } as B));
function world(spawns: B[], from = at(0, 0, -20)) {
  const w = setup(spawns, from, flatLevel()) as B, says = () => w.phantoms.map((h: B) => h.inAmbush());
  Object.assign(w.player.health, { max: 9999, hp: 9999 });
  const run = (s: number, q?: B, until?: () => boolean) => {
    for (let k = 0; k < s * 60 && !until?.(); k++) (q && Object.assign(w.player.pos, q), q && Object.assign(w.player.vel, at(0, 0, 0)), w.step());
  };
  return { w, says, run };
}
const T = 120_000;

describe('inAmbush(): a white lying in wait', () => {
  it('hidden: from before its first step; found: not that one, until he has gone; an ordinary phantom: never', () => {
    const { w, says, run } = world([...pair(), spawn(903, at(30, 0, -30), 0, 'phantom', { groupId: 10 })]);
    expect(says()).toEqual([true, true, false]);
    run(1, at(0, 0, -20));
    expect(says()).toEqual([true, true, false]);
    run(0.2, at(-2, 0, -1.6));
    expect([w.phantoms[0].awareness(), ...says()]).toEqual(['unaware', false, true, false]);
    run(0.2, at(-2, 0, -12));
    expect(says()).toEqual([true, true, false]);
  }, T);

  for (const unseen of [false, true])
    it(`${unseen ? 'unseen, with no body' : 'hidden in sight'}: sprung it is not, not on its way home either; let go, or after his return from a death, it is again; dead it is not`, () => {
      const { w, says, run } = world(pair(unseen ? { unseen } : {})), [a, b] = w.phantoms as B[];
      run(0.5, at(0, 0, -20));
      expect([a.alive(), ...says()]).toEqual([!unseen, true, true]);
      run(0.1, at(0, 0, 18));
      expect(says()).toEqual([false, false]);
      run(8, at(0, 0, 12), () => a.alive() && a.seq === 'none' && a.awareness() === 'alert');
      expect(says()).toEqual([false, false]);
      // (it has lost him: `unaware`, walking home in the open, its group still sprung)
      Object.assign(a.pos, at(-8, 0, 6));
      a.becomeUnaware(w.ctx());
      expect([a.awareness(), a.inAmbush()]).toEqual(['unaware', false]);
      w.step();
      expect(a.inAmbush()).toBe(false);
      // (he has gone far off: the group lets him go)
      run(40, at(0, 0, -58), () => says().every(Boolean));
      expect([a.awareness(), b.awareness(), ...says()]).toEqual(['unaware', 'unaware', true, true]);
      run(0.1, at(0, 0, 18));
      expect(says()).toEqual([false, false]);
      w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
      w.sim.events.emit('playerRespawn', { pos: at(0, 0, -58) });
      run(0.5, at(0, 0, -58));
      expect(says()).toEqual([true, true]);
      run(0.1, at(0, 0, 18));
      run(8, at(0, 0, 12), () => a.alive() && b.alive());
      for (const h of [a, b]) for (let k = 0; k < 600 && h.hp() > 0; k++) (deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 9999, knockback: 0 })), w.step());
      expect([a.hp(), b.hp(), ...says()]).toEqual([0, 0, false, false]);
    }, T);
});
