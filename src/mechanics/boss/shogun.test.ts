import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { distXZ, forwardFromYaw } from '../../core/math';
import { deliverHit, makeHit, type HitSpec } from '../shared/damage';
import { buildHudView, isBossActor } from '../shared/enemy';
import { yawToward } from '../shared/targeting';
import { COMBAT, MOVE, NINJA, PLAYER, SHOGUN } from '../shared/tuning';
import { AMBUSH } from '../shared/tuning';
import { slamCenter } from './attacks';
import { BOSS_ID, harness, type Harness } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
/** Press dodge this many steps before a strike lands so the i-frames (from MOVE.dodgeIFrameStart) already cover it. */
const DODGE_LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
/** Boss post (0,0,5) facing −Z (toward the gate): "in front" = smaller z. */
const inFront = (d: number) => ({ x: 0, y: 0, z: 5 - d });

/** A player hit. A dormant shogun is engaged first (no AMBUSH) unless `ambush: true`. */
function hit(h: Harness, spec: Partial<HitSpec> & { damage: number; ambush?: boolean }) {
  const { ambush, ...rest } = spec;
  if (!ambush && h.boss.currentState() === 'dormant') h.boss.notice(h.ctx(), h.player.pos, 'boss');
  return deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'swipe', knockback: 5, ...rest }));
}
const swipe = (h: Harness) => hit(h, { kind: 'swipe', damage: COMBAT.swipes[0].damage, poiseDamage: COMBAT.swipes[0].poise });
/** Damage with no poise (for phase tests). */
const pure = (h: Harness, damage: number) => hit(h, { kind: 'spin', damage, poiseDamage: 0 });
// Everything below derives from SHOGUN / PLAYER / COMBAT (no literals tied to the current tuning):
const ARMOUR = SHOGUN.damageTakenMul;
const SW = COMBAT.swipes[0];
/** Swipes that break a full poise bar. */
const BREAK = Math.ceil(SHOGUN.poise / SW.poise);
/** Pure (poise-free) raw damage that brings him from his current HP to `target` (a hair below it: thresholds are ≤). */
const toHp = (h: Harness, target: number) => pure(h, (h.boss.hp() - target) / ARMOUR + 1e-9);

/** Count consecutive steps whose boss anim equals `anim`, starting now. */
function countAnim(h: Harness, anim: string, max = 600, input?: Parameters<Harness['step']>[1]): number {
  let n = 0;
  while (n < max && h.boss.view().anim === anim) {
    h.step(1, typeof input === 'function' ? () => input(n) : input);
    n++;
  }
  return n;
}

describe('shogun: factory and dormancy', () => {
  it('createShogun returns a BossActor with the spawn id and the fort name', () => {
    const h = harness();
    expect(isBossActor(h.boss)).toBe(true);
    expect(h.boss.id).toBe(BOSS_ID);
    expect(h.boss.bossInfo()).toEqual({ name: 'Yard Keep Shogun', fortId: 1, engaged: false, phase: 1 });
    const v = h.boss.view();
    expect(v.kind).toBe('shogun');
    expect(v.height).toBe(2.9);
    expect(v.anim).toBe('idle');
    expect(v.awareness).toBe('unaware');
    expect(v.targetId).toBeNull();
  });

  it('stays dormant while the player is outside the courtyard, even in plain view through the gate', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -8 }, player: { x: 0, y: 0, z: -20 } }); // 12 m, through the gate
    h.step(120);
    expect(h.boss.currentState()).toBe('dormant');
    expect(h.events('bossEngaged')).toHaveLength(0);
  });

  it('stays dormant with a quiet player inside but behind him; engages once the player is seen', () => {
    const h = harness({ player: { x: 0, y: 0, z: 9 } }); // behind him, standing still (silent)
    h.step(120);
    expect(h.boss.currentState()).toBe('dormant');
    h.player.pos.z = -6; // in front, 11 m, inside the courtyard
    h.step(1);
    expect(h.boss.bossInfo().engaged).toBe(true);
    expect(h.boss.awareness()).toBe('alert');
    expect(h.events('bossEngaged')).toEqual([{ enemyId: BOSS_ID, fortId: 1, name: 'Yard Keep Shogun' }]);
    expect(h.events('awareness').at(-1)?.level).toBe('alert');
    expect(h.boss.view().targetId).toBe(h.player.id);
    // more sightings and hits never re-emit it
    h.step(60);
    swipe(h);
    h.step(10);
    expect(h.events('bossEngaged')).toHaveLength(1);
  });

  it('a hit or notice(hit) engages a dormant shogun', () => {
    const h = harness();
    swipe(h);
    expect(h.boss.bossInfo().engaged).toBe(true);
    const h2 = harness();
    h2.boss.notice(h2.ctx(), h2.player.pos, 'group');
    expect(h2.boss.bossInfo().engaged).toBe(true);
    expect(h2.events('bossEngaged')).toHaveLength(1);
  });
});

describe('shogun: sweep', () => {
  it('telegraph 0.7 s → active 0.16 s → recover 0.9 s, with enemyTelegraph + swipe events', () => {
    const h = harness({ player: inFront(3) });
    h.boss.debugStartAttack('sweep', h.ctx());
    expect(h.events('enemyTelegraph')).toEqual([{ enemyId: BOSS_ID, pos: expect.any(Object), kind: 'sweep', duration: SHOGUN.sweep.telegraph }]);
    expect(h.boss.view().anim).toBe('windup');
    h.step(10);
    expect(h.boss.view().animProgress).toBeCloseTo(10 / 42, 2);
    const tele = 10 + countAnim(h, 'windup');
    expect(tele).toBe(steps(SHOGUN.sweep.telegraph));
    expect(h.events('swipe')).toHaveLength(1);
    const sw = h.events('swipe')[0];
    expect(sw.ownerId).toBe(BOSS_ID);
    expect(sw.radius).toBe(SHOGUN.sweep.radius);
    expect(sw.arc).toBeCloseTo((SHOGUN.sweep.arcDeg * Math.PI) / 180, 6);
    expect(sw.planeNormal.y).toBeCloseTo(1, 6);
    const active = countAnim(h, 'sweep');
    expect(Math.abs(active * DT - SHOGUN.sweep.active)).toBeLessThanOrEqual(DT);
    const recover = countAnim(h, 'recover');
    expect(Math.abs(recover * DT - SHOGUN.sweep.recover)).toBeLessThanOrEqual(DT);
  });

  it(`hits a standing player for SHOGUN.sweep.damage (${SHOGUN.sweep.damage}) of PLAYER.maxHp (${PLAYER.maxHp}) pips through deliverHit (shogunHeavy, heavy)`, () => {
    const h = harness({ player: inFront(3) });
    h.boss.debugStartAttack('sweep', h.ctx());
    h.step(steps(SHOGUN.sweep.telegraph) + 2);
    expect(h.player.hp()).toBe(PLAYER.maxHp - SHOGUN.sweep.damage);
    const hits = h.events('hit').filter((e) => e.attackerId === BOSS_ID);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ targetId: h.player.id, kind: 'shogunHeavy', damage: SHOGUN.sweep.damage, heavy: true });
    expect(h.player.mode).toBe('hurt');
  });

  it('misses a player who jumps 0.2 s before it lands (2.2 m jump clears the 1.1 m band)', () => {
    const h = harness({ player: inFront(3) });
    h.boss.debugStartAttack('sweep', h.ctx());
    const jumpAt = steps(SHOGUN.sweep.telegraph - 0.2);
    h.step(steps(SHOGUN.sweep.telegraph + SHOGUN.sweep.active + 0.5), (i) => (i === jumpAt ? scriptedInput(['jump'], ['jump']) : i > jumpAt ? scriptedInput(['jump']) : undefined));
    expect(h.player.hp()).toBe(PLAYER.maxHp);
    expect(h.events('jump')).toHaveLength(1);
  });

  it('misses a player behind him (he only tracks 1.2 rad/s during the wind-up)', () => {
    const h = harness({ player: { x: 0, y: 0, z: 7.5 } });
    h.boss.debugStartAttack('sweep', h.ctx());
    h.step(steps(SHOGUN.sweep.telegraph + SHOGUN.sweep.active) + 2);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('a dodge roll through it inside the i-frames gives perfectDodge and no damage', () => {
    const h = harness({ player: inFront(2.5) });
    h.boss.debugStartAttack('sweep', h.ctx());
    const toBoss = yawToward(h.player.pos, h.boss.pos);
    const press = steps(SHOGUN.sweep.telegraph) - DODGE_LEAD;
    h.step(steps(SHOGUN.sweep.telegraph + SHOGUN.sweep.active) + 4, (i) => (i === press ? scriptedInput(['forward'], ['dodge'], [], toBoss) : undefined));
    expect(h.events('dodge')).toHaveLength(1);
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
    expect(MOVE.dodgeIFrameEnd - MOVE.dodgeIFrameStart).toBeGreaterThan(SHOGUN.sweep.active);
  });

  it('hits are never interrupted: a heavy spin during the wind-up does not delay the strike', () => {
    const h = harness({ player: inFront(3) });
    h.boss.debugStartAttack('sweep', h.ctx());
    h.step(20);
    const r = hit(h, { kind: 'spin', damage: 40, poiseDamage: 55, heavy: true, knockback: 11 });
    expect(r.applied).toBe(true);
    expect(r.staggered).toBe(false);
    expect(h.boss.view().anim).toBe('windup');
    h.step(steps(SHOGUN.sweep.telegraph) - 20 - 1);
    expect(h.boss.view().anim).toBe('windup');
    h.step(1);
    expect(h.boss.view().anim).toBe('sweep');
  });
});

describe('shogun: slam and shockwave', () => {
  it(`telegraph ${SHOGUN.slam.telegraph} s → active ${SHOGUN.slam.active} s → recover ${SHOGUN.slam.recover} s; shake on impact; SHOGUN.slam.damage pips to a standing player`, () => {
    const h = harness({ player: inFront(2.6) });
    h.boss.debugStartAttack('slam', h.ctx());
    expect(h.events('enemyTelegraph').at(-1)).toMatchObject({ kind: 'slam', duration: SHOGUN.slam.telegraph });
    const tele = countAnim(h, 'windup');
    expect(tele).toBe(steps(SHOGUN.slam.telegraph));
    expect(h.events('shake')[0]).toEqual({ trauma: SHOGUN.slam.trauma }); // the impact shake, before the hit's own
    const active = countAnim(h, 'slam');
    expect(Math.abs(active * DT - SHOGUN.slam.active)).toBeLessThanOrEqual(DT);
    expect(h.player.hp()).toBe(PLAYER.maxHp - SHOGUN.slam.damage);
    const recover = countAnim(h, 'recover');
    expect(Math.abs(recover * DT - SHOGUN.slam.recover)).toBeLessThanOrEqual(DT);
  });

  it('the ring hits a standing player outside the impact sphere for 1, and misses one who jumps it', () => {
    const run = (jump: boolean) => {
      const h = harness({ player: inFront(7.5) });
      h.boss.debugStartAttack('slam', h.ctx());
      const center = slamCenter(h.boss.pos, h.boss.yaw);
      let jumped = false;
      h.step(steps(SHOGUN.slam.telegraph + 1.2), () => {
        const ring = h.boss.debugInfo().rings[0];
        if (jump && ring && !jumped && h.player.grounded) {
          const gap = distXZ(h.player.pos, center) - 0.35 - ring.radius - ring.thickness / 2;
          if (gap < SHOGUN.slam.waveSpeed * 0.1) {
            jumped = true;
            return scriptedInput(['jump'], ['jump']);
          }
        }
        return jumped ? scriptedInput(['jump']) : undefined;
      });
      return h;
    };
    const standing = run(false);
    expect(standing.player.hp()).toBe(PLAYER.maxHp - SHOGUN.slam.waveDamage);
    expect(standing.events('hit').filter((e) => e.attackerId === BOSS_ID)[0]).toMatchObject({ kind: 'shogunHeavy', damage: 1, heavy: true });
    const jumper = run(true);
    expect(jumper.events('jump')).toHaveLength(1);
    expect(jumper.player.hp()).toBe(PLAYER.maxHp);
  });

  it('answer: get behind him during the wind-up (roll THROUGH his body, then step clear), then jump the ring', () => {
    // Bodies are solid (shared/separation): walking into him stops at his surface, but a dodge roll passes through.
    const h = harness({ player: inFront(2.4) });
    h.boss.debugStartAttack('slam', h.ctx());
    let phase: 'roll' | 'run' | 'wait' | 'air' = 'roll';
    h.step(steps(SHOGUN.slam.telegraph + 1.2), (i) => {
      if (phase === 'roll') {
        if (i === 0) return scriptedInput(['forward'], ['dodge'], [], 0); // roll +Z, through him
        if (h.player.mode === 'dodge') return undefined;
        phase = 'run';
      }
      if (phase === 'run') {
        if (h.player.pos.z < h.boss.pos.z + 2.5) return scriptedInput(['forward'], [], [], 0); // step clear behind him
        phase = 'wait';
      }
      const ring = h.boss.debugInfo().rings[0];
      if (phase === 'wait' && ring && h.player.grounded) {
        const gap = distXZ(h.player.pos, ring.center) - 0.35 - ring.radius - ring.thickness / 2;
        if (gap < SHOGUN.slam.waveSpeed * 0.1) {
          phase = 'air';
          return scriptedInput(['jump'], ['jump']);
        }
      }
      return phase === 'air' ? scriptedInput(['jump']) : undefined;
    });
    expect(h.events('dodge')).toHaveLength(1);
    expect(h.player.pos.z).toBeGreaterThan(h.boss.pos.z); // he really ended up behind him
    expect(phase).toBe('air');
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('a dodge roll through the impact passes on i-frames', () => {
    const h = harness({ player: inFront(2.6) });
    h.boss.debugStartAttack('slam', h.ctx());
    const toBoss = yawToward(h.player.pos, h.boss.pos);
    const press = steps(SHOGUN.slam.telegraph) - DODGE_LEAD;
    h.step(steps(SHOGUN.slam.telegraph + SHOGUN.slam.active) + 2, (i) => (i === press ? scriptedInput(['forward'], ['dodge'], [], toBoss) : undefined));
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('phase 3: telegraphs × 0.8 and a second ring 0.4 s after the first', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.debugForcePhase(3, h.ctx());
    h.step(steps(1.1)); // roar
    h.boss.debugStartAttack('slam', h.ctx());
    expect(h.events('enemyTelegraph').at(-1)?.duration).toBeCloseTo(SHOGUN.slam.telegraph * SHOGUN.enrageTelegraphMul, 9);
    h.step(steps(SHOGUN.slam.telegraph * SHOGUN.enrageTelegraphMul) + 2);
    expect(h.boss.debugInfo().rings).toHaveLength(1);
    h.step(steps(0.4));
    expect(h.boss.debugInfo().rings).toHaveLength(2);
    h.boss.debugStartAttack('sweep', h.ctx());
    expect(h.events('enemyTelegraph').at(-1)?.duration).toBeCloseTo(SHOGUN.sweep.telegraph * SHOGUN.enrageTelegraphMul, 9);
  });
});

describe('shogun: animation sync (plan §1.6)', () => {
  /** Record (anim, animProgress) every step until he is back to approaching. */
  function trace(h: Harness, max = 600): { anim: string; p: number }[] {
    const out: { anim: string; p: number }[] = [];
    for (let i = 0; i < max; i++) {
      const v = h.boss.view();
      if (i > 0 && h.boss.currentState() === 'approach') break;
      out.push({ anim: v.anim, p: v.animProgress });
      h.step(1);
    }
    return out;
  }
  function checkStates(t: { anim: string; p: number }[], expected: string[]) {
    const runs: { anim: string; ps: number[] }[] = [];
    for (const s of t) {
      if (runs.length === 0 || runs.at(-1)!.anim !== s.anim) runs.push({ anim: s.anim, ps: [] });
      runs.at(-1)!.ps.push(s.p);
    }
    expect(runs.map((r) => r.anim)).toEqual(expected);
    for (const r of runs) {
      expect(r.ps[0]).toBeLessThan(0.1); // starts at 0
      for (let i = 1; i < r.ps.length; i++) expect(r.ps[i]).toBeGreaterThan(r.ps[i - 1]); // strictly increasing
      expect(r.ps.at(-1)!).toBeGreaterThan(1 - 1.01 / r.ps.length); // reaches 1 within its last frame
      expect(r.ps.at(-1)!).toBeLessThanOrEqual(1);
    }
  }
  for (const id of ['sweep', 'slam'] as const) {
    it(`${id}: animProgress runs 0 → 1 monotonically through windup, ${id} and recover (phase 1 and 3)`, () => {
      for (const phase of [1, 3] as const) {
        const h = harness({ player: { x: 12, y: 0, z: 12 } });
        if (phase === 3) {
          h.boss.debugForcePhase(3, h.ctx());
          h.step(steps(1.2));
        }
        h.boss.debugStartAttack(id, h.ctx());
        checkStates(trace(h), ['windup', id, 'recover']);
      }
    });
  }
  it('stagger and roar report progress 0 → 1 over staggerTime / 1 s', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    for (let i = 0; i < BREAK; i++) swipe(h);
    expect(h.boss.currentState()).toBe('stagger');
    // staggered (× staggerDamageMul): down to between the two thresholds — one roar follows the stagger
    pure(h, (h.boss.hp() - ((SHOGUN.phase2At + SHOGUN.phase3At) / 2) * SHOGUN.hp) / (ARMOUR * SHOGUN.staggerDamageMul));
    checkStates(trace(h), ['stagger', 'alerted']);
  });
});

describe('shogun: defence, poise, phases', () => {
  it(`takes damage × ${SHOGUN.damageTakenMul}, shuriken × ${SHOGUN.shurikenTakenMul}, knockback × ${SHOGUN.knockbackTakenMul}`, () => {
    const h = harness();
    expect(swipe(h).damage).toBeCloseTo(SW.damage * ARMOUR, 9);
    expect(h.boss.hp()).toBeCloseTo(SHOGUN.hp - SW.damage * ARMOUR, 9);
    const s = hit(h, { kind: 'shuriken', damage: COMBAT.shurikenDamage, poiseDamage: COMBAT.shurikenPoise });
    expect(s.damage).toBeCloseTo(COMBAT.shurikenDamage * SHOGUN.shurikenTakenMul, 9);
    expect(h.boss.hp()).toBeCloseTo(SHOGUN.hp - SW.damage * ARMOUR - COMBAT.shurikenDamage * SHOGUN.shurikenTakenMul, 9);
    const h2 = harness();
    hit(h2, { damage: 10, knockback: 10, lift: 0 }); // player outside at z −25: pushes him +Z; he stands (holds the courtyard)
    h2.step(1);
    expect(h2.boss.vel.z).toBeCloseTo(10 * SHOGUN.knockbackTakenMul - 30 * DT, 6); // resisted impulse, decaying 30 m/s²
  });

  it(`poise breaks on swipe ⌈poise / swipe poise⌉ (${BREAK}), staggers staggerTime with × staggerDamageMul damage, then refills`, () => {
    const h = harness();
    for (let i = 0; i < BREAK - 1; i++) expect(swipe(h).staggered).toBe(false);
    expect(h.boss.poise).toBeCloseTo(SHOGUN.poise - (BREAK - 1) * SW.poise, 9);
    const r = swipe(h);
    expect(r.staggered).toBe(true);
    expect(h.boss.view().anim).toBe('stagger');
    expect(swipe(h).damage).toBeCloseTo(SW.damage * ARMOUR * SHOGUN.staggerDamageMul, 9);
    const len = countAnim(h, 'stagger');
    expect(len).toBe(steps(SHOGUN.staggerTime) - 0);
    expect(h.boss.poise).toBe(SHOGUN.poise);
    expect(swipe(h).damage).toBeCloseTo(SW.damage * ARMOUR, 9);
  });

  it('poise is read from the hit (never scaled by armour): a full spin takes its whole poise damage', () => {
    const h = harness();
    const spin = { damage: 40, poise: 55 };
    hit(h, { kind: 'spin', damage: spin.damage, poiseDamage: spin.poise, heavy: true });
    expect(h.boss.poise).toBe(SHOGUN.poise - spin.poise);
    expect(h.boss.hp()).toBeCloseTo(SHOGUN.hp - spin.damage * ARMOUR, 9);
  });

  it(`poise regenerates poiseRegen (${SHOGUN.poiseRegen}/s) after poiseRegenDelay (${SHOGUN.poiseRegenDelay} s) without a hit`, () => {
    const h = harness({ player: { x: 0, y: 0, z: -25 } });
    for (let i = 0; i < 5; i++) swipe(h);
    const low = SHOGUN.poise - 5 * SW.poise;
    expect(h.boss.poise).toBeCloseTo(low, 9);
    h.step(steps(SHOGUN.poiseRegenDelay - 0.1));
    expect(h.boss.poise).toBeCloseTo(low, 9);
    h.step(steps(1.1));
    expect(h.boss.poise).toBeGreaterThan(low + SHOGUN.poiseRegen * 0.9 - 0.5);
    expect(h.boss.poise).toBeLessThan(low + SHOGUN.poiseRegen * 1.0 + 0.5);
  });

  it(`phases switch at ${SHOGUN.phase2At * 100} % and ${SHOGUN.phase3At * 100} % HP, each with a roarTime roar and a shake`, () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    toHp(h, SHOGUN.phase2At * SHOGUN.hp + 1); // just above the phase-2 threshold
    expect(h.boss.bossInfo().phase).toBe(1);
    toHp(h, SHOGUN.phase2At * SHOGUN.hp); // = the threshold
    expect(h.boss.hp()).toBeCloseTo(SHOGUN.phase2At * SHOGUN.hp, 6);
    expect(h.boss.bossInfo().phase).toBe(2);
    expect(h.boss.view().anim).toBe('alerted');
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(1);
    expect(countAnim(h, 'alerted')).toBe(steps(SHOGUN.roarTime));
    toHp(h, SHOGUN.phase3At * SHOGUN.hp); // = the phase-3 threshold
    expect(h.boss.bossInfo().phase).toBe(3);
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(2);
  });

  it('the roar waits for the current attack to finish and cannot be staggered', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.debugStartAttack('sweep', h.ctx());
    toHp(h, ((SHOGUN.phase2At + SHOGUN.phase3At) / 2) * SHOGUN.hp); // → between the thresholds: phase 2
    expect(h.boss.bossInfo().phase).toBe(2);
    expect(h.boss.view().anim).toBe('windup');
    h.step(steps(SHOGUN.sweep.telegraph + SHOGUN.sweep.active + SHOGUN.sweep.recover) + 2);
    expect(h.boss.view().anim).toBe('alerted');
    for (let i = 0; i < 20; i++) expect(swipe(h).staggered).toBe(false);
    expect(h.boss.view().anim).toBe('alerted');
  });
});

describe('shogun: never assassinated; AMBUSH while dormant', () => {
  it('a major: canBeAssassinatedBy is always false (dormant, sneaking behind, plunging)', () => {
    const h = harness({ player: { x: 0, y: 0, z: 6.6 } });
    h.step(4, scriptedInput(['sneak']));
    expect(h.boss.currentState()).toBe('dormant');
    expect(h.boss.canBeAssassinatedBy(h.player)).toBe(false);
    h.player.pos = { x: 0.5, y: 2.9 + 4, z: 5.5 };
    expect(h.boss.canBeAssassinatedBy(h.player)).toBe(false);
  });

  it(`the first hit from behind a dormant shogun: damage × AMBUSH.damageMul and poise × AMBUSH.bossPoiseMul, once; no free stagger`, () => {
    const h = harness({ player: { x: 0, y: 0, z: 6.6 } }); // behind him (he faces +Z from z 5? his back is toward the player)
    h.step(2);
    const back = h.boss.yaw + Math.PI;
    h.player.pos = { x: h.boss.pos.x + Math.sin(back) * 1.5, y: 0, z: h.boss.pos.z + Math.cos(back) * 1.5 };
    const r = hit(h, { kind: 'swipe', damage: 10, heavy: false, knockback: 0, ambush: true });
    expect(r.damage).toBeCloseTo(10 * ARMOUR * AMBUSH.damageMul, 9);
    expect(h.boss.poise).toBeCloseTo(SHOGUN.poise - 10 * AMBUSH.bossPoiseMul, 9);
    expect(r.staggered).toBe(false);
    expect(h.events('bossEngaged')).toHaveLength(1);
    const again = hit(h, { kind: 'swipe', damage: 10, heavy: false, knockback: 0, ambush: true });
    expect(again.damage).toBeCloseTo(10 * ARMOUR, 9); // once
  });

  it('a drop attack on a dormant shogun is an ambush from any side; a hit from the front or a shuriken is not; an assassination hit counts as a finisher', () => {
    const front = harness({ player: { x: 0, y: 0, z: 6.6 } });
    front.step(2);
    const f = front.boss.yaw;
    front.player.pos = { x: front.boss.pos.x + Math.sin(f) * 1.5, y: 0, z: front.boss.pos.z + Math.cos(f) * 1.5 };
    expect(hit(front, { kind: 'swipe', damage: 10, heavy: false, knockback: 0, ambush: true }).damage).toBeCloseTo(10 * ARMOUR, 9);
    const drop = harness({ player: { x: 0, y: 0, z: 6.6 } });
    drop.step(2);
    drop.player.pos = { x: drop.boss.pos.x + Math.sin(drop.boss.yaw) * 1.0, y: 0, z: drop.boss.pos.z + Math.cos(drop.boss.yaw) * 1.0 };
    expect(hit(drop, { kind: 'drop', damage: 20, heavy: true, knockback: 0, ambush: true }).damage).toBeCloseTo(20 * ARMOUR * AMBUSH.damageMul, 9);
    const star = harness({ player: { x: 0, y: 0, z: 6.6 } });
    star.step(2);
    const b = star.boss.yaw + Math.PI;
    star.player.pos = { x: star.boss.pos.x + Math.sin(b) * 3, y: 0, z: star.boss.pos.z + Math.cos(b) * 3 };
    expect(hit(star, { kind: 'shuriken', damage: 6, heavy: false, knockback: 0, ambush: true }).damage).toBeCloseTo(6 * SHOGUN.shurikenTakenMul, 9);
    const fin = harness({ player: { x: 0, y: 0, z: 6.6 } });
    fin.step(2);
    fin.boss.notice(fin.ctx(), fin.player.pos, 'boss');
    expect(hit(fin, { kind: 'assassination', damage: COMBAT.assassinDamage, heavy: true, knockback: 0, ambush: true }).damage).toBeCloseTo(COMBAT.swipes[2].damage * ARMOUR, 9);
  });
});

describe('shogun: turning, speed, leash, death, HUD', () => {
  it('a player circling behind him at run speed is not attacked for a full turn; standing behind, he turns and attacks', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.notice(h.ctx(), h.player.pos, 'boss');
    h.log.length = 0;
    const R = 3;
    const omega = MOVE.runSpeed / R; // 2.83 rad/s > turnRate 2.6
    expect(omega).toBeGreaterThan(SHOGUN.turnRate);
    const c = { ...h.boss.pos };
    let th = h.boss.yaw + Math.PI * 0.85; // just behind his shoulder…
    const place = () => {
      const f = forwardFromYaw(th);
      h.player.pos.x = c.x + f.x * R;
      h.player.pos.z = c.z + f.z * R;
    };
    place();
    const lap = Math.ceil((2 * Math.PI) / omega / DT);
    for (let i = 0; i < lap; i++) {
      th += omega * DT; // …moving the way he turns
      place();
      h.step(1);
    }
    expect(h.events('enemyTelegraph')).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
    // stop behind him: a half turn takes π / 2.6 ≈ 1.2 s, then he attacks
    const t0 = h.sim.time;
    let n = 0;
    while (h.events('enemyTelegraph').length === 0 && n++ < 600) h.step(1);
    expect(h.events('enemyTelegraph')).toHaveLength(1);
    expect(h.sim.time - t0).toBeLessThan(Math.PI / SHOGUN.turnRate + 0.2);
  });

  it('walks at 2.6 m/s — far slower than a ninja chase (7.5) or the player run (8.5)', () => {
    expect(SHOGUN.walkSpeed).toBeLessThan(NINJA.chaseSpeed / 2);
    expect(SHOGUN.walkSpeed).toBeLessThan(MOVE.runSpeed / 3);
    const h = harness({ player: { x: 0, y: 0, z: -12 } }); // 17 m in front, inside
    h.step(2);
    expect(h.boss.bossInfo().engaged).toBe(true);
    const z0 = h.boss.pos.z;
    h.step(60);
    expect(z0 - h.boss.pos.z).toBeGreaterThan(SHOGUN.walkSpeed * 0.9);
    expect(z0 - h.boss.pos.z).toBeLessThan(SHOGUN.walkSpeed * 1.05);
  });

  it('leash: 6 s outside the courtyard → walks back to his post with poise refilled, waits alert; re-engages with a new bossEngaged (one per fight, paired with bossDisengaged)', () => {
    const h = harness({ player: { x: 0, y: 0, z: -12 } });
    h.step(steps(2));
    expect(h.boss.bossInfo().engaged).toBe(true);
    for (let i = 0; i < 3; i++) swipe(h);
    h.player.pos = { x: 0, y: 0, z: -25 }; // out through the gate
    h.step(steps(SHOGUN.leashTime) - 2);
    expect(h.boss.bossInfo().engaged).toBe(true);
    h.step(4);
    expect(h.boss.currentState()).toBe('return');
    expect(h.boss.poise).toBe(SHOGUN.poise);
    expect(buildHudView(h.sim.actors, h.player).boss).toBeNull();
    h.step(steps(6));
    expect(h.boss.currentState()).toBe('waiting');
    expect(distXZ(h.boss.pos, { x: 0, y: 0, z: 5 })).toBeLessThan(0.2);
    expect(h.boss.awareness()).toBe('alert');
    expect(h.boss.hp()).toBeCloseTo(SHOGUN.hp - 3 * SW.damage * ARMOUR, 9); // HP is not refilled
    h.player.pos = { x: 0, y: 0, z: -8 };
    h.step(2);
    expect(h.boss.bossInfo().engaged).toBe(true);
    expect(h.events('bossEngaged')).toHaveLength(2);
    expect(h.events('bossDisengaged')).toHaveLength(1);
  });

  it('player death sends him home', () => {
    const h = harness({ player: { x: 0, y: 0, z: -8 } });
    h.step(2);
    h.player.health.damage(5);
    h.step(1);
    expect(['return', 'waiting']).toContain(h.boss.currentState());
    expect(h.boss.bossInfo().engaged).toBe(false);
  });

  it('bossDefeated exactly once; the boss bar shows only while engaged and alive', () => {
    const h = harness({ player: { x: 0, y: 0, z: -25 } });
    expect(buildHudView(h.sim.actors, h.player).boss).toBeNull(); // dormant
    swipe(h);
    expect(buildHudView(h.sim.actors, h.player).boss).toEqual({ name: 'Yard Keep Shogun', hp: SHOGUN.hp - SW.damage * ARMOUR, maxHp: SHOGUN.hp });
    let killed = false;
    for (let i = 0; i < 40 && !killed; i++) killed = pure(h, 100).killed;
    expect(killed).toBe(true);
    expect(h.boss.alive()).toBe(false);
    expect(pure(h, 100).applied).toBe(false);
    h.step(30);
    expect(h.events('bossDefeated')).toEqual([{ enemyId: BOSS_ID, fortId: 1 }]);
    expect(h.boss.view().anim).toBe('dead');
    expect(buildHudView(h.sim.actors, h.player).boss).toBeNull();
  });

  it('is deterministic: the same fight produces the same attack sequence', () => {
    const run = () => {
      const h = harness({ player: inFront(3) });
      h.step(steps(8), (i) => (i % 90 === 0 ? emptyInput() : undefined));
      return h.events('enemyTelegraph').map((e) => e.kind);
    };
    const a = run();
    expect(a.length).toBeGreaterThan(1);
    expect(run()).toEqual(a);
  });
});
