// The boss reviewer's probes on the first rework pick (e53b1248), pinned with the fixed rules: the × throughMul is for a
// DELIBERATE dodge through the cut only (the player's result `evadedBy`: roll / air dash / Phase step) — never post-hit
// mercy, Berserk or a squad-withheld cut; and NO evade arrival opens him, limbo's fallback included.
// (The real roll / Phase step rows need the player to report `evadedBy`: the movement coder's pick.)
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { squadFor } from '../enemies/squad';
import { deliverHit, makeHit } from '../shared/damage';
import { MOVE, RONIN } from '../shared/tuning';
import { RONIN_AI } from './ronin';
import { at, engage, graveyard, GROUP, RONIN_ID, roninSpawns, setupReal } from './testkit';

type W = ReturnType<typeof setupReal>;
const n = (s: number) => Math.round(s / dt);
const wait = (w: W, state: string) => {
  for (let i = 0; i < 150 && w.ronin.currentState() !== state; i++) w.step();
  expect(w.ronin.currentState()).toBe(state);
};
const incoming = (w: W, damage = 10, poise = 0, t = w.ronin) =>
  deliverHit(
    w.ctx(),
    t,
    makeHit(w.player, t, {
      kind: 'swipe',
      damage,
      poiseDamage: poise,
      knockback: 0,
      heavy: false,
    }),
  );
const hitPlayer = (w: W, damage = 1) =>
  deliverHit(
    w.ctx(),
    w.player,
    makeHit(w.phantoms[0], w.player, {
      kind: 'enemySlash',
      damage,
      knockback: 0,
      heavy: false,
    }),
  );
function make(x = 0, z = -1, p = 0, hp?: number) {
  const sp = roninSpawns(p);
  if (hp !== undefined) sp[0].debugHp = hp;
  const w = setupReal(sp, at(x, 0, z), graveyard(), 0);
  w.run(0.05);
  engage(w);
  return w;
}
function tell(w: W, kind: 'step' | 'feint' = 'step') {
  expect(w.ronin.debugStartAttack(kind, w.ctx())).toBe(true);
  wait(w, 'stepTell');
}
function cut(w: W) {
  wait(w, 'recover');
  return incoming(w).damage;
}

const THRU = RONIN_AI.cutOpening.throughMul * 10;
const WAIT = RONIN_AI.cutOpening.waitedMul * 10;
const CONN = RONIN.exposedDamageMul * 10;

describe("the reviewer's probes (e53b1248 review): the cut's opening and an evade's arrival", () => {
  it('standing, a real roll through the cut, out of reach, Berserk, a feint (in reach / out of it)', () => {
    for (const mode of ['stand', 'roll', 'away', 'berserk', 'feint', 'feint-out'] as const) {
      const w = make();
      if (mode.startsWith('feint')) w.ronin.debugSetPhase(w.ctx(), 2);
      if (mode === 'berserk') {
        w.player.grantAbility('berserk');
        w.step(scriptedInput([], ['ability1']));
      }
      tell(w, mode.startsWith('feint') ? 'feint' : 'step');
      if (mode.endsWith('out') || mode === 'away') Object.assign(w.player.pos, at(9, 0, -7));
      if (mode === 'roll') {
        w.run(RONIN.stepStrike.tell - (Math.ceil(MOVE.dodgeIFrameStart / dt) + 2) * dt);
        w.step(scriptedInput(['back'], ['dodge']));
      }
      expect(cut(w), mode).toBeCloseTo(
        {
          stand: CONN,
          roll: THRU,
          away: WAIT,
          berserk: CONN,
          feint: CONN,
          'feint-out': WAIT,
        }[mode],
        9,
      );
    }
  });
  it("a phantom's hit just before the cut (post-hit MERCY refuses the cut): the ordinary opening, never × throughMul — reserved, unreserved, a legal earlier tick (the reviewer's 283 ms, and 300 ms)", () => {
    for (const type of ['reserved-now', 'unreserved-now', 'legal-0.283', 'legal-0.30'] as const) {
      const w = make(0, -1, 1);
      const ph = w.phantoms[0];
      ph.update = () => {};
      tell(w);
      const sq = squadFor(w.sim.physics, GROUP);
      const later = type === 'legal-0.30' ? n(0.3) : type === 'legal-0.283' ? 17 : 1; // (17 ticks: the reviewer's 283 ms)
      w.run((n(0.5) - later) * dt);
      if (type === 'reserved-now') sq.reserveSlash(ph.id, w.sim.time);
      else if (type.startsWith('legal')) {
        expect(sq.canSlash(ph.id, w.sim.time)).toBe(true);
        sq.reserveSlash(ph.id, w.sim.time);
      }
      expect(hitPlayer(w).applied).toBe(true);
      expect(cut(w), type).toBeCloseTo(CONN, 9);
    }
  });
  it('a real Phase step through the cut (its i-frames refuse it): × throughMul', () => {
    const w = make();
    w.player.grantAbility('phase');
    tell(w);
    w.run(0.5 - 2 * dt);
    const start = { ...w.player.pos };
    w.step(scriptedInput(['left'], ['ability3']));
    expect(distXZ(w.player.pos, start)).toBeGreaterThan(0);
    expect(w.player.view().invulnerable).toBe(true);
    Object.assign(w.player.pos, start);
    expect(cut(w)).toBeCloseTo(THRU, 9);
  });
  it('an evade that fails its midpoint revalidation (the player on his announced spot) recovers through limbo POISED: no window, the next hit is evaded', () => {
    const w = make();
    const r = w.ronin;
    expect(incoming(w).evaded).toBe(true);
    const vanish = w.events('teleport', (p) => p.actorId === RONIN_ID && p.phase === 'vanish')[0];
    const to = vanish.p.to as { x: number; y: number; z: number };
    for (let i = 0; i < 12 && r.currentState() === 'evade'; i++) {
      Object.assign(w.player.pos, to);
      w.step();
    }
    for (let i = 0; i < 120 && r.currentState() !== 'idle'; i++) w.step();
    expect(r.currentState()).toBe('idle');
    expect(r.exposed()).toBe(false);
    expect(r.exposedLeft()).toBe(0);
    const next = incoming(w);
    expect(next.applied).toBe(false);
    expect(next.evaded).toBe(true);
  });
});
