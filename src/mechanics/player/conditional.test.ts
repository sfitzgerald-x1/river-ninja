// A CONDITIONAL hit (shared damage.ts: "ask, don't hit" — the Shogun's rush / the heavy's thrust ask during the run whether
// the planted cut would land): in Player.receiveHit it runs EVERY refusal exactly as a real hit does (same result, same
// events) and, where the real hit would land, answers WITHHELD with nothing applied and nothing emitted.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import type { MechanicsHitInfo } from '../shared/damage';
import { rig, type Rig } from './testkit';

const hitOf = (r: Rig, conditional: boolean): MechanicsHitInfo => ({
  attackerId: 999_001, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 2, z: 6 }, pos: { ...r.p.pos, y: r.p.pos.y + 1 }, heavy: false,
  ...(conditional ? { conditional: true as const } : {}),
}) as MechanicsHitInfo;
type Pv = { regenT: number; invulnBy: string; berserk: boolean; directive: Record<string, unknown> };
const snap = (r: Rig) => {
  const p = r.p as unknown as Pv;
  return JSON.stringify({ hp: r.p.health.hp, inv: r.p.health.invuln, vel: r.p.body.vel, mode: r.p.body.mode, pos: r.p.pos, regenT: p.regenT, by: p.invulnBy });
};
/** Send one hit (conditional or real) and return the result plus the events it emitted. */
const send = (r: Rig, conditional: boolean) => {
  const n = r.log.length;
  const res = r.p.receiveHit(hitOf(r, conditional) as HitInfo, r.sim.context({} as never, 1 / 60));
  return { res: JSON.stringify(res), events: JSON.stringify(r.log.slice(n).map(([t]) => t)) };
};

/** Each refusal state of the player: a set-up that puts a fresh rig into it. */
const STATES: [string, (r: Rig) => void][] = [
  ['roll i-frames', (r) => { r.run(20, {}); r.step({ yaw: 0, down: ['forward'], pressed: ['dodge'] }); for (let k = 0; k < 20 && !r.p.body.dodgeInvulnerable; k++) r.step({ yaw: 0, down: ['forward'] }); expect(r.p.body.dodgeInvulnerable && r.p.body.mode, 'in a roll\'s i-frames').toBe('dodge'); }],
  ['air-dash i-frames', (r) => { r.run(20, {}); r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] }); for (let k = 0; k < 10; k++) r.step({ yaw: 0, down: ['forward', 'jump'] }); r.step({ yaw: 0, down: ['forward'], pressed: ['dodge'] }); for (let k = 0; k < 20 && !r.p.body.dodgeInvulnerable; k++) r.step({ yaw: 0, down: ['forward'] }); expect(r.p.body.dodgeInvulnerable && r.p.body.mode, 'in an air dash\'s i-frames').toBe('airDash'); }],
  ['post-hit mercy', (r) => { r.p.receiveHit(hitOf(r, false) as HitInfo, r.sim.context({} as never, 1 / 60)); r.step({}); }],
  ['berserk', (r) => { (r.p as unknown as Pv).berserk = true; }],
  ['a Phase step\'s protection', (r) => { const p = r.p as unknown as Pv; p.directive = { ...p.directive, invulnerable: true }; }],
  ['a finisher\'s protection', (r) => { const p = r.p as unknown as Pv; p.directive = { ...p.directive, invulnerable: true, anim: { anim: 'finisher' } }; }],
  ['an assassination\'s protection', (r) => { const p = r.p as unknown as Pv; p.directive = { ...p.directive, invulnerable: true, anim: { anim: 'assassinate' } }; }],
  ['hazard-return grace', (r) => { r.p.health.invuln = 1; (r.p as unknown as Pv).invulnBy = 'grace'; }],
  ['the spawn-in window', (r) => { r.sim.events.emit('playerSpawn', { pos: { ...r.p.pos }, yaw: 0, reason: 'respawn', duration: 1 }); r.step({}); }],
  ['dead', (r) => { r.p.health.damage(99); }],
];

describe('a conditional hit runs every refusal exactly as a real hit', () => {
  for (const [name, setup] of STATES) {
    it(`${name}: the same answer and the same events as the real hit`, () => {
      const a = rig({ x: 0, y: 0, z: 0 }), b = rig({ x: 0, y: 0, z: 0 });
      setup(a); setup(b);
      expect(snap(a), 'identical set-up').toBe(snap(b));
      const c = send(a, true), h = send(b, false);
      expect(JSON.parse(h.res).applied, `${name}: the real hit is refused here`).toBe(false);
      expect(c.res, `${name}: answer`).toBe(h.res);
      expect(c.events, `${name}: events`).toBe(h.events);
      expect(snap(a), `${name}: state after`).toBe(snap(b));
    });
  }
});

describe('a conditional hit that would land is withheld: nothing applied, nothing emitted', () => {
  it('the plain state: withheld; hp, velocity, mode, regen timer and invulnBy untouched; no event; the real hit next tick lands', () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    r.run(30, {});
    (r.p as unknown as Pv).regenT = 1.25;
    const before = snap(r);
    const c = send(r, true);
    expect(JSON.parse(c.res)).toMatchObject({ applied: false, damage: 0, killed: false, withheld: true });
    expect(c.events, 'no event').toBe('[]');
    expect(snap(r), 'nothing changed').toBe(before);
    r.step({});
    const hp = r.p.health.hp;
    const h = send(r, false);
    expect(JSON.parse(h.res).applied, 'the real hit lands').toBe(true);
    expect(r.p.health.hp).toBe(hp - 1);
    expect(JSON.parse(h.events)).toContain('playerDamaged');
  });
});
