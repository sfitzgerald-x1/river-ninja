// THE SNOW ASSASSIN's VIEW (user 2026-12-19: the forest's assassins are white ninjas). Every phantom spawned WITH
// `ambush` publishes `snowAssassin: true` in its view for its whole life — hidden, sprung, phasing, let go and re-armed,
// after a shrine resume, dead — and an ordinary phantom never does (its view is unchanged: the key is absent). View
// only: nothing it does changes.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { makeHit } from '../shared/damage';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ambusher = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) =>
  spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 5, ambush: { at: at(0, 0, 0), radius: 5 }, ...extra });
const put = (w: ReturnType<typeof setup>, x: number, z: number) => Object.assign((w.player as B).pos, { x, y: 0, z });

describe('the snow assassin view', () => {
  it('an ambush-spawned phantom publishes snowAssassin on every tick of its life: hidden, sprung, phasing, let go, re-armed, after a resume, dead', () => {
    const w = setup([ambusher(501, -6, 4), ambusher(502, 6, 4), ambusher(503, 0, 9)], at(0, 0, -16), flatLevel(), 0);
    const seen = new Set<string>();
    let missing = 0;
    const tick = (n: number, label: (ph: B) => string | null = () => null) => {
      for (let i = 0; i < n; i++) {
        (w.player as B).health.hp = 5;
        w.step();
        for (const ph of w.phantoms as B[]) {
          const v = ph.view();
          if (v.snowAssassin !== true) missing++;
          const s = label(ph);
          if (s) seen.add(s);
          if ((v.presence ?? 1) < 1) seen.add('phasing');
        }
      }
    };
    tick(18, (ph) => (ph.awareness() === 'unaware' ? 'hidden' : null));
    put(w, 0, -2); // into the trigger: sprung
    tick(240, (ph) => (ph.awareness() !== 'unaware' ? 'sprung' : null));
    put(w, 0, -(PHANTOM_AI.ambushLeash + 6)); // beyond the leash: let go, hidden at their posts
    tick(Math.ceil(60 * (PHANTOM_AI.ambushLetGo + 1)), (ph) => (ph.awareness() === 'unaware' ? 'let go' : null));
    put(w, 0, -2); // back in: re-armed and sprung again
    tick(120, (ph) => (ph.awareness() !== 'unaware' ? 're-armed' : null));
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, -30) }); // a shrine resume: the group re-hides
    put(w, 0, -30);
    tick(60, (ph) => (ph.awareness() === 'unaware' ? 'after resume' : null));
    const victim = w.phantoms[0] as B;
    victim.receiveHit(makeHit(w.player, victim, { kind: 'shuriken', damage: 999, knockback: 0 }), w.ctx());
    tick(60, (ph) => (ph.dead ? 'dead' : null));
    console.log('[snow] states seen', [...seen].join(', '), '· ticks without the flag', missing);
    for (const s of ['hidden', 'sprung', 'phasing', 'let go', 're-armed', 'after resume', 'dead']) expect(seen.has(s), s).toBe(true);
    expect(missing).toBe(0);
  });

  it('an ordinary phantom never publishes it: the key is absent from its view, awake or dead', () => {
    const w = setup([spawn(601, at(0, 0, 6), Math.PI, 'phantom', { groupId: 6 })], at(0, 0, 0), flatLevel(), 0);
    const ph = w.phantoms[0] as B;
    let present = 0;
    for (let i = 0; i < 300; i++) {
      (w.player as B).health.hp = 5;
      w.step();
      if ('snowAssassin' in ph.view()) present++;
    }
    ph.receiveHit(makeHit(w.player, ph, { kind: 'shuriken', damage: 999, knockback: 0 }), w.ctx());
    w.run(0.5);
    if ('snowAssassin' in ph.view()) present++;
    expect(present).toBe(0);
  });
});
