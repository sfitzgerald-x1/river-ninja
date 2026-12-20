// TEST BUILDS ONLY: EnemySpawn.debugHp (the game's `?bosshp=N`, a practice run) is the Hollow Ronin's starting and max
// health; his phase-2 threshold follows the max; absent (or not positive), nothing changes.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { RONIN } from '../shared/tuning';
import { RONIN_AI, RONIN_HP } from './ronin';
import { at, engage, graveyard, roninSpawns, setup, type World } from './testkit';

const withHp = (hp?: number): EnemySpawn[] => roninSpawns(0).map((s) => (hp === undefined ? s : { ...s, debugHp: hp }));
/** An exposed Ronin: his own step-strike, stepped into its recovery. */
function exposed(w: World): void {
  const r = w.ronin;
  expect(r.debugStartAttack('step', w.ctx())).toBe(true);
  for (let i = 0; i < 240 && r.debug().state !== 'recover'; i++) w.step();
  expect(r.exposed()).toBe(true);
}
const strike = (w: World, damage: number) => deliverHit(w.ctx(), w.ronin, makeHit(w.player, w.ronin, { kind: 'swipe', damage, poiseDamage: 0, heavy: true, knockback: 0 }));

describe('EnemySpawn.debugHp (test builds): the Ronin spawns with it as his health', () => {
  it('debugHp 40: he spawns at 40 / 40; a heavy blow takes him exactly to half (the beat cannot be skipped); after it one blow in his opening kills him; bossDefeated fires once', () => {
    const w = setup(withHp(40), at(0, 0, -2), graveyard(), 0);
    const r = w.ronin;
    expect(r.hp()).toBe(40);
    expect(r.maxHp()).toBe(40);
    w.run(0.05);
    engage(w);
    exposed(w);
    expect(strike(w, 40).killed).toBe(false);
    expect(r.hp()).toBe(20);
    expect(r.debug().state).toBe('beat');
    w.run(RONIN_AI.beat.time + RONIN_AI.beat.breath + 0.1);
    exposed(w);
    expect(strike(w, 40).killed).toBe(true);
    w.run(0.5);
    expect(r.alive()).toBe(false);
    expect(w.events('bossDefeated')).toHaveLength(1);
  });
  it(`his half-health beat follows the max (${RONIN_AI.beat.at} of debugHp 100)`, () => {
    const w = setup(withHp(100), at(0, 0, -2), graveyard(), 0);
    const r = w.ronin;
    w.run(0.05);
    engage(w);
    exposed(w);
    const firstBlow = Math.floor((1 - RONIN_AI.beat.at) * 100 / RONIN.exposedDamageMul) - 2; // stays just above it
    strike(w, firstBlow);
    expect(r.hp()).toBeGreaterThan(RONIN_AI.beat.at * 100);
    expect(r.debug().phase).toBe(1);
    strike(w, 8);
    expect(r.hp()).toBe(RONIN_AI.beat.at * 100); // (clamped at exactly half)
    expect(r.debug().phase).toBe(2);
  });
  it('absent (or not positive): his tuned health, and three seeded fights replay tick for tick against debugHp 0', () => {
    for (const hp of [undefined, 0, -5]) {
      const w = setup(withHp(hp), at(0, 0, -2), graveyard(), 0);
      expect(w.ronin.hp()).toBe(RONIN_HP);
      expect(w.ronin.maxHp()).toBe(RONIN_HP);
    }
    const trace = (hp: number | undefined, seed: number) => {
      const w = setup(withHp(hp), at(seed * 1.5 - 1.5, 0, -2 - seed), graveyard(), 0);
      w.run(0.05);
      engage(w);
      const out: string[] = [];
      for (let i = 0; i < 1200; i++) {
        if (i % 90 === 45) strike(w, 10); // (a hit now and then: evades, openings, phase checks)
        w.step();
        const r = w.ronin;
        out.push(`${r.pos.x.toFixed(4)},${r.pos.z.toFixed(4)},${r.hp()},${r.debug().state},${w.player.hp()}`);
      }
      return out;
    };
    for (const seed of [0, 1, 2]) {
      const a = trace(undefined, seed);
      expect(a.length).toBe(1200);
      expect(trace(0, seed)).toEqual(a);
    }
  });
});
