// THE STRING's CUT (the Lead's D2): his own cut that ends a vanish string — after ≥ 1 echo, in stage 2 — deals
// MASTER_AI.stage2.stringCutDamage (3) pips; a plain step's cut stays 2. The GUARDS, shipped:
//  - no hit of his above 3 pips anywhere in a fight;
//  - the most one string takes from a player hit by everything in it is 4 (mercy covers the echoes' span: one echo
//    lands, then his cut) — with two echoes and with three;
//  - a player at full health survives any string;
//  - the string's cut, when it lands, opens no window.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../../core/input';
import { makeHit } from '../../shared/damage';
import { PLAYER } from '../../shared/tuning';
import { masterFight } from './bots';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, pastPostRoar, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
function cracked(low: boolean) {
  const w = setupReal(at(0, 0, 2), masterSpawn(), templeHall());
  const b = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  b.health.hp = 1;
  b.receiveHit(makeHit(p, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
  for (let i = 0; i < 300 && b.breaking; i++) w.step();
  pastPostRoar(w);
  if (low) b.health.hp = b.health.max * MASTER_AI.stage2.lowBelow;
  b.cooldown = 0;
  return { w, b, p };
}
/** A forced step with the player standing still through it: pips taken, hits, his cut's outcome, his window after it. */
function standThrough(low: boolean, plain = false) {
  const { w, b, p } = cracked(low);
  if (plain) b.echoesOn = false;
  const hp0 = p.hp();
  const lost: number[] = [];
  const orig = p.receiveHit.bind(p);
  p.receiveHit = (h: B, c: B) => {
    const before = p.hp();
    const r = orig(h, c);
    if (p.hp() < before) lost.push(before - p.hp());
    return r;
  };
  expect(b.debugStartAttack('step', w.ctx())).toBe(true);
  const echoes = b.echoes.length;
  let tellSeen = false;
  for (let i = 0; i < 240; i++) {
    w.step(emptyInput());
    if (b.state === 'stepTell') tellSeen = true;
    if (tellSeen && b.state !== 'stepTell') break;
  }
  return { echoes, taken: hp0 - p.hp(), hits: lost, alive: p.alive(), outcome: b.playerOutcome?.kind as string | undefined, exposed: b.exposed() as boolean };
}

describe("the string's cut (D2) and its guards", () => {
  it('standing still through a string: one echo (1) inside mercy, then his cut (3) — 4 pips, a full-health player survives, and no window', () => {
    for (const low of [false, true]) {
      const r = standThrough(low);
      console.log(`[stringcut] ${low ? 'three' : 'two'} echoes (${r.echoes}), player standing: hits ${r.hits.join(' + ')} = ${r.taken} pips, alive ${r.alive}, his cut ${r.outcome}, exposed ${r.exposed}`);
      expect(r.echoes).toBe(low ? 3 : 2);
      expect(r.hits).toEqual([1, MASTER_AI.stage2.stringCutDamage]);
      expect(r.taken).toBeLessThanOrEqual(4);
      expect(r.alive).toBe(true);
      expect(PLAYER.maxHp - r.taken).toBeGreaterThanOrEqual(1);
      expect(r.outcome).toBe('landed');
      expect(r.exposed).toBe(false);
    }
  });

  it('a plain step (no echoes) keeps the step cut at 2 pips', () => {
    const r = standThrough(false, true);
    console.log(`[stringcut] plain step, player standing: hits ${r.hits.join(' + ')}, his cut ${r.outcome}`);
    expect(r.echoes).toBe(0);
    expect(r.hits).toEqual([2]);
  });

  it('no hit of his costs more than 3 pips anywhere in a fight (the average bot, three seeded fights)', () => {
    let biggest = 0;
    let hits = 0;
    for (const seed of [1, 2, 3]) {
      let hooked = false;
      masterFight('decent', 9100 + seed, {
        abilities: { berserk: true, fire: true, phase: true },
        onStep: (_m, pp) => {
          if (hooked) return;
          hooked = true;
          const p = pp as B;
          const orig = p.receiveHit.bind(p);
          p.receiveHit = (h: B, c: B) => {
            const before = p.hp();
            const r = orig(h, c);
            if (p.hp() < before) {
              hits++;
              biggest = Math.max(biggest, before - p.hp());
            }
            return r;
          };
        },
      });
    }
    console.log(`[stringcut] three fights: ${hits} hits on the player, the biggest ${biggest} pips`);
    expect(hits).toBeGreaterThan(0);
    expect(biggest).toBeLessThanOrEqual(3);
  });
});
