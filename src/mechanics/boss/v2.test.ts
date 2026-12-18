// Shogun v2 (part A): thrust + wall stun, anti-air, sweep → sweep chain, and the S6 slam-telegraph fix.
// Fairness answers use MOVE values (never literals) with the StubPlayer.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit, type HitSpec } from '../shared/damage';
import { jumpArc } from '../shared/kinematics';
import { yawToward } from '../shared/targeting';
import { COMBAT, MOVE, PLAYER, SHOGUN } from '../shared/tuning';
import { CHAIN_TELEGRAPH, slamCenter } from './attacks';
import { BOSS_ID, harness, type Harness } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const { thrust, upSlash, sweep } = SHOGUN;
const SHOGUN_BODY = 0.85; // BODY_SIZE.shogun.radius
const crate = (x0: number, z0: number, x1: number, z1: number, h: number): Omit<Solid, 'id'> => ({ box: box3(x0, 0, z0, x1, h, z1), material: 'wood', tag: 'crate' });

const hit = (h: Harness, spec: Partial<HitSpec> & { damage: number }) => deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'swipe', knockback: 5, ...spec }));
const swipe = (h: Harness) => hit(h, { damage: COMBAT.swipes[0].damage, poiseDamage: COMBAT.swipes[0].poise });
const bossHits = (h: Harness) => h.events('hit').filter((e) => e.attackerId === BOSS_ID && e.kind === 'shogunHeavy');
const lastTelegraph = (h: Harness) => h.events('enemyTelegraph').at(-1);

/** Force a phase and let the roar play out (player wherever it is). */
function toPhase(h: Harness, p: 2 | 3): void {
  h.boss.debugForcePhase(p, h.ctx());
  for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
  expect(h.boss.view().anim).not.toBe('alerted');
}
/** Step while the boss shows `anim` (≤ 600 steps); returns the count. */
function countAnim(h: Harness, anim: string, input?: Parameters<Harness['step']>[1]): number {
  let n = 0;
  while (n < 600 && h.boss.view().anim === anim) {
    h.step(1, typeof input === 'function' ? () => input(n) : input);
    n++;
  }
  expect(n).toBeLessThan(600);
  return n;
}
/** (anim, progress) trace until he is back to approaching / waiting (≤ 600 steps). */
function trace(h: Harness): { anim: string; p: number }[] {
  const out: { anim: string; p: number }[] = [];
  for (let i = 0; i < 600; i++) {
    if (i > 0 && (h.boss.currentState() === 'approach' || h.boss.currentState() === 'waiting')) return out;
    const v = h.boss.view();
    out.push({ anim: v.anim, p: v.animProgress });
    h.step(1);
  }
  throw new Error('trace did not end');
}
function checkProgress(t: { anim: string; p: number }[], expected: string[]): void {
  const runs: { anim: string; ps: number[] }[] = [];
  for (const s of t) {
    if (runs.length === 0 || runs.at(-1)!.anim !== s.anim) runs.push({ anim: s.anim, ps: [] });
    runs.at(-1)!.ps.push(s.p);
  }
  expect(runs.map((r) => r.anim)).toEqual(expected);
  for (const r of runs) {
    expect(r.ps[0]).toBeLessThan(0.1);
    for (let i = 1; i < r.ps.length; i++) expect(r.ps[i]).toBeGreaterThan(r.ps[i - 1]);
    expect(r.ps.at(-1)!).toBeGreaterThan(1 - 1.01 / r.ps.length);
    expect(r.ps.at(-1)!).toBeLessThanOrEqual(1);
  }
}

describe('S6 — the slam telegraph shows the centre the impact really uses', () => {
  it('a raised obstacle in front pulls the impact back; the displayed and the actual centre are identical', () => {
    const h = harness({ player: { x: 0, y: 0, z: -8 }, solids: [crate(-1, 2.8, 1, 3.4, 0.9)] }); // 0.9 m crate 1.6 m ahead
    h.boss.debugStartAttack('slam', h.ctx());
    let shown = h.boss.debugInfo().attack!.sphere!.center;
    for (let n = 0; n < 600 && h.boss.view().anim === 'windup'; n++) {
      shown = h.boss.debugInfo().attack!.sphere!.center;
      h.step(1);
    }
    const ring = h.boss.debugInfo().rings[0];
    expect(ring).toBeDefined();
    expect(ring.center).toEqual(shown);
    expect(h.boss.debugInfo().attack!.sphere!.center).toEqual(ring.center); // and while active
    expect(ring.center.z).toBeGreaterThan(3.4); // before the crate (nominal would be z = 2.4)
    expect(slamCenter(h.boss.pos, h.boss.yaw).z).toBeLessThan(3.4);
  });
});

describe('thrust (phase 2+)', () => {
  it('phase 1 never thrusts; phase 2 chooses it at rangeMin–rangeMax (5–9 m) in his front cone', () => {
    const h1 = harness({ player: { x: 0, y: 0, z: -3 } }); // 8 m ahead
    h1.step(steps(2));
    expect(h1.events('enemyTelegraph').map((e) => e.kind)).not.toContain('thrust');
    const h2 = harness({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h2, 2);
    for (let n = 0; n < 120 && h2.events('enemyTelegraph').length === 0; n++) h2.step(1);
    expect(lastTelegraph(h2)).toMatchObject({ kind: 'thrust', duration: thrust.telegraph });
  });

  it('beyond rangeMax (11 m) he walks in first; the thrust starts only once the dash can arrive (≤ 9 m)', () => {
    const h = harness({ player: { x: 0, y: 0, z: -6 } }); // 11 m
    toPhase(h, 2);
    let at = -1;
    for (let n = 0; n < 600 && at < 0; n++) {
      h.step(1);
      if (h.events('enemyTelegraph').length > 0) at = Math.hypot(h.player.pos.x - h.boss.pos.x, h.player.pos.z - h.boss.pos.z);
    }
    expect(lastTelegraph(h)?.kind).toBe('thrust');
    expect(at).toBeLessThanOrEqual(thrust.rangeMax + 1e-6);
    expect(at).toBeGreaterThan(thrust.rangeMax - 0.2);
  });

  it('telegraph 0.55 s (tracking), dash 0.45 s at 15 m/s along the locked yaw, recover 0.8 s; a standing player takes 2', () => {
    const h = harness({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    expect(lastTelegraph(h)).toMatchObject({ kind: 'thrust', duration: thrust.telegraph });
    expect(countAnim(h, 'windup')).toBe(steps(thrust.telegraph));
    const yaw = h.boss.yaw;
    const z0 = h.boss.pos.z;
    const dash = countAnim(h, 'thrust', () => {
      expect(h.boss.yaw).toBe(yaw);
    });
    expect(dash).toBe(steps(thrust.dashTime));
    expect(z0 - h.boss.pos.z).toBeGreaterThan(0); // (the player stands in the lane: his body blocks the rest — see v2b travel test)
    expect(bossHits(h)).toHaveLength(1);
    expect(bossHits(h)[0]).toMatchObject({ damage: thrust.damage, heavy: true });
    expect(h.player.hp()).toBe(PLAYER.maxHp - thrust.damage);
    expect(countAnim(h, 'recover')).toBe(steps(thrust.recover));
  });

  it('answer: a dodge roll sideways as the dash starts — no damage', () => {
    const h = harness({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - 1;
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2), (i) => (i === press ? scriptedInput(['right'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined));
    expect(h.events('dodge')).toHaveLength(1);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('answer: a dodge roll THROUGH him (bodies do not block a roll) — perfectDodge, no damage', () => {
    const h = harness({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - Math.ceil(MOVE.dodgeIFrameStart / DT) - 1;
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.3), (i) => (i === press ? scriptedInput(['forward'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined));
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('baited into a wall (player in front of it rolls aside): wall stun 1.2 s, × 1.5 damage, poise NOT refilled', () => {
    const h = harness({ bossPos: { x: 8, y: 0, z: -9.5 }, player: { x: 8, y: 0, z: -14.3 } });
    toPhase(h, 2);
    for (let i = 0; i < 5; i++) swipe(h); // poise 60
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - 1;
    h.step(steps(thrust.telegraph) + 2, (i) => (i === press ? scriptedInput(['right'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined));
    for (let n = 0; n < 60 && h.boss.currentState() === 'active'; n++) h.step(1);
    expect(h.boss.currentState()).toBe('stun');
    expect(h.boss.view().anim).toBe('stagger');
    expect(h.boss.pos.z).toBeGreaterThan(-15); // stopped at the wall face
    expect(bossHits(h)).toHaveLength(0);
    expect(hit(h, { damage: 10, poiseDamage: 0 }).damage).toBe(10 * SHOGUN.damageTakenMul * SHOGUN.staggerDamageMul);
    expect(countAnim(h, 'stagger') + 1).toBeGreaterThanOrEqual(steps(thrust.wallStun) - 1);
    expect(h.boss.poise).toBeLessThan(SHOGUN.poise);
  });

  it('never hits through a wall: player behind the wall he dashes into', () => {
    const h = harness({ bossPos: { x: 8, y: 0, z: -9.5 }, player: { x: 8, y: 0, z: -17.2 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2));
    expect(bossHits(h)).toHaveLength(0);
    expect(h.events('enemyTelegraph').some((e) => e.kind === 'thrust')).toBe(true);
  });

  it('stops at the courtyard boundary at the gate (no stun) and never leaves the courtyard', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -9 }, player: { x: 0, y: 0, z: -26 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const states = new Set<string>();
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.1), () => void states.add(h.boss.currentState()));
    expect(states.has('stun')).toBe(false);
    expect(h.boss.pos.z - 0.85).toBeGreaterThanOrEqual(-15 - 0.3);
    expect(h.boss.pos.z).toBeGreaterThan(-15);
  });

  it('stops at the edge of a drop (a raised dais) instead of dashing off it', () => {
    const dais = { box: box3(-4, 0, 0, 4, 1.5, 12), material: 'stone' as const, tag: 'dais' };
    const h = harness({ bossPos: { x: 0, y: 1.5, z: 8 }, player: { x: 0, y: 0, z: -3 }, solids: [dais] });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2));
    expect(h.boss.pos.y).toBeGreaterThan(1.4);
    expect(h.boss.pos.z).toBeGreaterThan(0);
  });

  it('phase 3: telegraph × enrageTelegraphMul', () => {
    const h = harness({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h, 3);
    h.boss.debugStartAttack('thrust', h.ctx());
    expect(lastTelegraph(h)?.duration).toBeCloseTo(thrust.telegraph * SHOGUN.enrageTelegraphMul, 9);
  });
});

describe('thrust vs solid bodies (shared/separation)', () => {
  const MIN_D = SHOGUN_BODY + 0.35 - 0.02;

  it('against a standing (non-dodging) player: one hit, and the bodies never overlap on any step', () => {
    const h = harness({ player: { x: 0, y: 0, z: -1 } }); // 6 m ahead
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    let minD = Infinity;
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.3), () => {
      minD = Math.min(minD, Math.hypot(h.player.pos.x - h.boss.pos.x, h.player.pos.z - h.boss.pos.z));
    });
    minD = Math.min(minD, Math.hypot(h.player.pos.x - h.boss.pos.x, h.player.pos.z - h.boss.pos.z));
    expect(bossHits(h)).toHaveLength(1);
    expect(minD).toBeGreaterThanOrEqual(MIN_D);
  });

  it('a player rolling THROUGH him during the dash is neither hit nor shoved (same roll as an unobstructed control)', () => {
    const roll = (withBoss: boolean) => {
      const h = harness({ player: withBoss ? { x: 0, y: 0, z: -1 } : { x: 12, y: 0, z: -1 } });
      toPhase(h, 2);
      h.player.pos = withBoss ? { x: 0, y: 0, z: -1 } : { x: 12, y: 0, z: -1 };
      if (withBoss) h.boss.debugStartAttack('thrust', h.ctx());
      else h.boss.debug.ignorePlayer = true;
      // i-frames start as the dash starts and cover the whole pass. (Pressed one frame earlier, they end while the bodies
      // still overlap by ≈ 0.14 m and shared separation pushes the roller out the FAR side, along his roll — no hit, no
      // lateral shove; that is separation's rule for a non-dodging body, not the boss.)
      const press = steps(thrust.telegraph) - Math.ceil(MOVE.dodgeIFrameStart / DT);
      const start = { x: 0, z: 0 };
      h.step(press + 1 + steps(MOVE.dodgeTime) + 1, (i) => {
        if (i === press) {
          start.x = h.player.pos.x;
          start.z = h.player.pos.z;
          return scriptedInput(['forward'], ['dodge'], [], 0); // +Z: straight at / through him
        }
        return undefined;
      });
      return { h, dx: h.player.pos.x - start.x, dz: h.player.pos.z - start.z };
    };
    const test = roll(true);
    const control = roll(false);
    expect(test.h.events('perfectDodge')).toHaveLength(1);
    expect(bossHits(test.h)).toHaveLength(0);
    expect(test.h.player.hp()).toBe(PLAYER.maxHp);
    expect(Math.abs(test.dx - control.dx)).toBeLessThan(0.02);
    expect(Math.abs(test.dz - control.dz)).toBeLessThan(0.02);
    expect(test.h.player.pos.z).toBeGreaterThan(test.h.boss.pos.z); // he came out on the far side
  });
});

describe('anti-air (phase 2+)', () => {
  // the player stands on a 2.5 m crate right beside him (feet > maxTargetHeight above his, within upSlash.radius)
  const onCrate = () => harness({ player: { x: 2.5, y: 2.5, z: 5 }, solids: [crate(1.7, 4.2, 3.3, 5.8, 2.5)] });

  it('phase 1 has no answer to a player above him; phase 2 picks the anti-air (telegraph kind slash, 0.4 s)', () => {
    const h1 = onCrate();
    h1.boss.notice(h1.ctx(), h1.player.pos, 'boss');
    h1.step(steps(2));
    expect(h1.events('enemyTelegraph')).toHaveLength(0);
    const h = onCrate();
    toPhase(h, 2);
    for (let n = 0; n < 120 && h.events('enemyTelegraph').length === 0; n++) h.step(1);
    expect(lastTelegraph(h)).toMatchObject({ kind: 'slash', duration: upSlash.telegraph });
  });

  it('windup 0.4 → attack 0.12 → recover 0.7; hits a standing player for 2; vertical swipe plane', () => {
    const h = onCrate();
    toPhase(h, 2);
    h.boss.debugStartAttack('upSlash', h.ctx());
    expect(countAnim(h, 'windup')).toBe(steps(upSlash.telegraph));
    const sw = h.events('swipe').at(-1)!;
    expect(sw.ownerId).toBe(BOSS_ID);
    expect(Math.abs(sw.planeNormal.y)).toBeLessThan(1e-9);
    expect(Math.abs(countAnim(h, 'attack') * DT - upSlash.active)).toBeLessThanOrEqual(DT);
    expect(h.player.hp()).toBe(PLAYER.maxHp - upSlash.damage);
    expect(Math.abs(countAnim(h, 'recover') * DT - upSlash.recover)).toBeLessThanOrEqual(DT);
  });

  it('answer: drop off the crate, away from him, during the wind-up', () => {
    const h = onCrate();
    toPhase(h, 2);
    h.boss.debugStartAttack('upSlash', h.ctx());
    h.step(steps(upSlash.telegraph + upSlash.active) + 2, () => scriptedInput(['forward'], [], [], Math.PI / 2)); // run +X
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('answer: an air dash away (motor air-dash kinematics from MOVE, emulated on the StubPlayer which has none)', () => {
    const h = onCrate();
    toPhase(h, 2);
    h.boss.debugStartAttack('upSlash', h.ctx());
    const dashFrom = 4;
    const dashSteps = steps(MOVE.airDashTime);
    h.step(steps(upSlash.telegraph + upSlash.active) + 2, (i) => {
      if (i === 0) return scriptedInput(['jump'], ['jump']);
      if (i >= dashFrom && i < dashFrom + dashSteps) {
        h.player.vel.x = MOVE.airDashSpeed; // horizontal, gravity suspended, away from him (+X)
        h.player.vel.z = 0;
        h.player.vel.y = 0;
      }
      return scriptedInput(['jump']);
    });
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('phase 3: telegraph × enrageTelegraphMul', () => {
    const h = onCrate();
    toPhase(h, 3);
    h.boss.debugStartAttack('upSlash', h.ctx());
    expect(lastTelegraph(h)?.duration).toBeCloseTo(upSlash.telegraph * SHOGUN.enrageTelegraphMul, 9);
  });
});

describe('sweep → sweep chain (phase 2+)', () => {
  /** Jump rule: jump as soon as grounded with ≤ 0.2 s of wind-up left (also right on landing). */
  const jumper = (h: Harness) => () => {
    const v = h.boss.view();
    const left = v.anim === 'windup' ? (lastTelegraph(h)!.duration ?? 0) * (1 - v.animProgress) : Infinity;
    if (h.player.grounded && left <= 0.2) return scriptedInput(['jump'], ['jump']);
    return h.player.grounded ? undefined : scriptedInput(['jump']);
  };
  /** Sweeps (forced) until one chains; returns the harness positioned right after the chained sweep's recovery. */
  let chainedViewCombo = new Set<number>();
  function chainOnce(phase: 2 | 3, answer: (h: Harness) => () => ReturnType<typeof scriptedInput> | undefined) {
    chainedViewCombo = new Set<number>();
    const h = harness({ player: { x: 0, y: 0, z: 2 } }); // 3 m in front
    toPhase(h, phase);
    for (let attempt = 0; attempt < 12; attempt++) {
      h.player.pos.x = 0;
      h.player.pos.z = 2;
      h.boss.debugStartAttack('sweep', h.ctx());
      const before = h.events('enemyTelegraph').length;
      const inner = answer(h);
      const run = () => {
        if (h.boss.debugInfo().attack?.chained) chainedViewCombo.add(h.boss.view().comboIndex);
        return inner();
      };
      h.step(steps(sweep.telegraph + sweep.active + 0.7), run);
      if (h.events('enemyTelegraph').length > before + 0 && h.events('enemyTelegraph').slice(before).some((e, i) => i > 0 || e.duration < sweep.telegraph * 0.95)) {
        // finish the chained sweep and its recovery
        for (let n = 0; n < 600 && h.boss.currentState() !== 'approach'; n++) h.step(1, run);
        return h;
      }
      for (let n = 0; n < 600 && h.boss.currentState() !== 'approach'; n++) h.step(1);
    }
    throw new Error('no chain in 12 sweeps');
  }

  it('the chain telegraph leaves room for a second jump: ≥ jump airtime − sweep active (from the 60 Hz jump arc)', () => {
    const air = Math.min(jumpArc(MOVE.jumpSpeed, true).airTime, jumpArc(MOVE.jumpSpeed, false).airTime);
    expect(CHAIN_TELEGRAPH).toBeGreaterThanOrEqual(air - sweep.active);
    // the brief's 0.4 s would not: the second strike would land before a landed player clears the band again
    expect(0.4).toBeLessThan(air - sweep.active);
  });

  it('phase 1 never chains', () => {
    const h = harness({ player: { x: 0, y: 0, z: 2 } });
    for (let k = 0; k < 6; k++) {
      h.boss.debugStartAttack('sweep', h.ctx());
      h.step(steps(sweep.telegraph + sweep.active + 0.1), jumper(h));
      expect(h.boss.view().anim).not.toBe('windup');
      for (let n = 0; n < 600 && h.boss.currentState() !== 'approach'; n++) h.step(1);
    }
    expect(h.events('swipe').every((e) => e.comboIndex === 0)).toBe(true);
  });

  it('phase 2: the chained sweep has its own chainTelegraph (0.55 s) wind-up, mirrors (comboIndex 1 in its swipe AND its view), and both sweeps can be jumped in a row', () => {
    const h = chainOnce(2, jumper);
    expect(chainedViewCombo).toEqual(new Set([1])); // N2
    const tele = h.events('enemyTelegraph');
    const chained = tele.find((e) => Math.abs(e.duration - CHAIN_TELEGRAPH) < 1e-9);
    expect(chained).toMatchObject({ kind: 'sweep' });
    const swipes = h.events('swipe');
    expect(swipes.at(-1)!.comboIndex).toBe(1);
    expect(swipes.at(-2)!.comboIndex).toBe(0);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('phase 3: chain telegraph × enrageTelegraphMul; answer: jump the first, roll through the second', () => {
    const answer = (h: Harness) => {
      let jumped = false;
      return () => {
        const v = h.boss.view();
        const left = v.anim === 'windup' ? lastTelegraph(h)!.duration * (1 - v.animProgress) : Infinity;
        if (!jumped && h.player.grounded && left <= 0.2) {
          jumped = true;
          return scriptedInput(['jump'], ['jump']);
        }
        // the chained wind-up is shorter than a jump's airtime: roll on landing
        if (jumped && h.player.grounded && h.player.mode !== 'dodge' && left <= CHAIN_TELEGRAPH && h.events('enemyTelegraph').length >= 2) {
          jumped = false;
          return scriptedInput(['forward'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos));
        }
        return h.player.grounded ? undefined : scriptedInput(['jump']);
      };
    };
    const h = chainOnce(3, answer);
    expect(h.events('enemyTelegraph').some((e) => Math.abs(e.duration - CHAIN_TELEGRAPH * SHOGUN.enrageTelegraphMul) < 1e-9)).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
  });
});

describe('v2 animation sync and determinism', () => {
  it('animProgress runs 0 → 1 through thrust (windup, thrust, recover), anti-air (windup, attack, recover) and the wall stun', () => {
    const h = harness({ player: { x: 6, y: 0, z: -3 } }); // off his line: the dash runs its full time
    toPhase(h, 2);
    h.player.pos = { x: 12, y: 0, z: 12 };
    h.boss.debugStartAttack('thrust', h.ctx());
    checkProgress(trace(h), ['windup', 'thrust', 'recover']);

    const a = harness({ player: { x: 2.5, y: 2.5, z: 5 }, solids: [crate(1.7, 4.2, 3.3, 5.8, 2.5)] });
    toPhase(a, 2);
    a.player.pos = { x: 12, y: 0, z: 12 };
    a.boss.debugStartAttack('upSlash', a.ctx());
    checkProgress(trace(a), ['windup', 'attack', 'recover']);

    // a dash cut short at the gate boundary / a dais edge still finishes its lunge pose: last 'thrust' frame = progress 1
    for (const fixture of [
      { bossPos: { x: 0, y: 0, z: -9 }, player: { x: 0, y: 0, z: -26 } },
      { bossPos: { x: 0, y: 1.5, z: 8 }, player: { x: 12, y: 0, z: 12 }, solids: [{ box: box3(-4, 0, 0, 4, 1.5, 12), material: 'stone' as const }] },
    ]) {
      const g = harness(fixture);
      toPhase(g, 2);
      g.boss.debugStartAttack('thrust', g.ctx());
      const tr = trace(g);
      const dash = tr.filter((s) => s.anim === 'thrust');
      expect(dash.length).toBeLessThan(steps(thrust.dashTime)); // really cut short
      expect(dash.at(-1)!.p).toBe(1);
      checkProgress(tr, ['windup', 'thrust', 'recover']);
    }

    const w = harness({ bossPos: { x: 8, y: 0, z: -9.5 }, player: { x: 12, y: 0, z: 12 } });
    toPhase(w, 2);
    w.boss.debugStartAttack('thrust', w.ctx());
    const t = trace(w);
    const stun = t.filter((s) => s.anim === 'stagger');
    expect(stun.length).toBeGreaterThan(steps(thrust.wallStun) - 2);
    checkProgress(stun, ['stagger']);
  });

  it('a phase-2 fight is deterministic across two Sims', () => {
    const run = () => {
      const h = harness({ player: { x: 2, y: 0, z: -3 } });
      toPhase(h, 2);
      h.step(steps(10));
      return { tele: h.events('enemyTelegraph').map((e) => `${e.kind}:${e.duration}`), pos: { ...h.boss.pos }, hp: h.player.hp() };
    };
    const a = run();
    expect(a.tele.length).toBeGreaterThan(2);
    expect(run()).toEqual(a);
  });

});
