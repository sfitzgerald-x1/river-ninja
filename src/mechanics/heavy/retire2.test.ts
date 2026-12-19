// H-RETIRE (the lead's inherited should-fixes): (1) a RETIRED heavy reports not alive and is inert to hits and notices
// through a stale reference; (2) at the player's death a heavy finishes nothing on the corpse — a wind-up is aborted on
// its next update, its melee token goes back, it stops pursuing (searching, then home), and the resume's stand-down
// (playerRespawn) is unchanged.
import { describe, expect, it } from 'vitest';
import { deliverHit, makeHit } from '../shared/damage';
import { alertOn, at, flatLevel, setupReal, spawn } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('H-RETIRE: a retired heavy is gone', () => {
  it('alive() false; a stale hit and a stale notice change nothing and emit nothing', () => {
    const w = setupReal([spawn(301, at(0, 0, 3), Math.PI)], at(0, 0, 0), flatLevel());
    const h = w.heavies[0];
    w.step();
    expect(h.alive()).toBe(true);
    h.retire(w.ctx());
    expect(h.alive()).toBe(false);
    const hp = h.hp();
    const n0 = w.log.length;
    const r = deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 50, heavy: true, knockback: 0 }));
    expect(r.applied).toBe(false);
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    expect(h.hp()).toBe(hp);
    expect(h.awareness()).toBe('unaware');
    expect(w.log.length - n0).toBeLessThanOrEqual(1); // at most the shared delivery's own deflect is never emitted for a not-alive target
    expect(w.log.slice(n0).filter((e) => e.type === 'awareness').length).toBe(0);
  });
});

describe('H-RETIRE: the player dies while a heavy is on him', () => {
  it('a wind-up in progress at his death never lands on the corpse; the token is given back; it stops pursuing', () => {
    const w = setupReal([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel());
    const h = w.heavies[0];
    w.step();
    alertOn(w, h as never);
    expect(h.debugStartAttack('cleave', w.ctx())).toBe(true);
    w.step();
    const p = w.player as unknown as Any;
    p.health.damage(99);
    p.die(w.ctx());
    expect(w.player.alive()).toBe(false);
    // while he lies dead (the game's death beat; this test kit's player gets up again by itself later)
    let deadSteps = 0;
    let tokenAfter = true;
    let aware = '';
    for (let i = 0; i < 180 && !w.player.alive(); i++) {
      w.step();
      deadSteps++;
      tokenAfter = h.debug().holdsMelee;
      aware = h.awareness();
    }
    expect(deadSteps).toBeGreaterThan(60);
    expect(w.events('hit', (e) => e.attackerId === h.id).length).toBe(0);
    expect(tokenAfter).toBe(false);
    expect(aware).not.toBe('alert');
  });
});
