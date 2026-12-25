// Regression tests for the Astra review of shogun v1 (B1–B3 blockers, S1–S4 should-fix, N1 nit). S5, the POC
// page's teleport points, is retired (scripts/retired-proofs.json).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { forwardFromYaw } from '../../core/math';
import { deliverHit, makeHit, type HitSpec } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { COMBAT, PLAYER, SHOGUN } from '../shared/tuning';
import { BOSS_ID, harness, type Harness } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const inFront = (d: number) => ({ x: 0, y: 0, z: 5 - d }); // default post (0,0,5) facing −Z

/** A player hit; a dormant shogun is engaged first (these tests are not about the AMBUSH). */
const hit = (h: Harness, spec: Partial<HitSpec> & { damage: number }) => {
  if (h.boss.currentState() === 'dormant') h.boss.notice(h.ctx(), h.player.pos, 'boss');
  return deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'swipe', knockback: 5, ...spec }));
};
const swipe = (h: Harness) => hit(h, { damage: COMBAT.swipes[0].damage, poiseDamage: COMBAT.swipes[0].poise });
const pure = (h: Harness, damage: number) => hit(h, { kind: 'spin', damage, poiseDamage: 0 });
/** Pure raw damage that brings him from his current HP to `frac` of max (a hair below it: thresholds are ≤). */
const toFrac = (h: Harness, frac: number) => pure(h, (h.boss.hp() - frac * SHOGUN.hp) / SHOGUN.damageTakenMul + 1e-9);
const bossHits = (h: Harness) => h.events('hit').filter((e) => e.attackerId === BOSS_ID && e.kind === 'shogunHeavy');
/** Kill the player outright (a hazard hit through deliverHit, so the StubPlayer dies and respawns at its spawn). */
function killPlayer(h: Harness): void {
  const p = h.player;
  const hz: HitInfo = { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p.pos }, heavy: false };
  deliverHit(h.ctx(), p, hz);
  expect(p.alive()).toBe(false);
}
/** Put the player `d` m in front of the boss's current facing. */
function placeInFront(h: Harness, d: number): void {
  const f = forwardFromYaw(h.boss.yaw);
  h.player.pos.x = h.boss.pos.x + f.x * d;
  h.player.pos.z = h.boss.pos.z + f.z * d;
}

describe('B1 — shockwaves never originate beyond a wall', () => {
  const fixture = () => harness({ bossPos: { x: 7, y: 0, z: -14.25 }, player: { x: 7, y: 0, z: -17.2 } });

  it('boss against the south wall, player behind it: nothing he does deals damage through 1.5 m of stone (v2-B: no clear shot → no ground attack is even chosen)', () => {
    const h = fixture();
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    h.step(steps(5.9));
    expect(h.events('enemyTelegraph').map((e) => e.kind)).not.toContain('slam');
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('a forced slam pulls its impact point back inside the courtyard, before the wall', () => {
    const h = fixture();
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(steps(SHOGUN.slam.telegraph) + 1);
    const ring = h.boss.debugInfo().rings[0];
    expect(ring).toBeDefined();
    expect(ring.center.z).toBeGreaterThan(-15); // the wall's inner face is z = −15
    h.step(steps(1));
    expect(bossHits(h)).toHaveLength(0);
  });
});

describe('B2 — one slam (impact + every ring) hits a target at most once', () => {
  for (const retreat of [0, 7, 14, 21, 28]) {
    it(`phase 3, start 3 m in front, retreat ${retreat} frames from the start of the slam: exactly one applied hit`, () => {
      const h = harness({ player: { x: 12, y: 0, z: 12 } });
      h.boss.debugForcePhase(3, h.ctx());
      h.step(steps(1.2)); // roar
      placeInFront(h, 3);
      h.boss.debugStartAttack('slam', h.ctx());
      const away = yawToward(h.player.pos, h.boss.pos);
      let peakRings = 0;
      // the whole slam: wind-up, impact, both rings (they end ≈ 1.15 s after the impact) and the slam's recovery — then stop
      // (from phase 2 on he may follow up with a thrust, which is a different attack)
      const span = steps(SHOGUN.slam.telegraph * SHOGUN.enrageTelegraphMul + SHOGUN.slam.active + SHOGUN.slam.recover);
      h.step(span, (i) => {
        peakRings = Math.max(peakRings, h.boss.debugInfo().rings.length);
        return i < retreat ? scriptedInput(['back'], [], [], away) : undefined;
      });
      expect(h.boss.debugInfo().rings).toHaveLength(0); // every ring of this slam has run out
      expect(peakRings).toBe(2); // both rings really ran
      const applied = bossHits(h).filter((e) => e.targetId === h.player.id);
      expect(applied).toHaveLength(1);
      // a phase-3 slam: impact = damageEnraged, ring = waveDamage × damageEnraged / damage (impact, or a ring when he got out of it)
      expect([SHOGUN.slam.damageEnraged, (SHOGUN.slam.waveDamage * SHOGUN.slam.damageEnraged) / SHOGUN.slam.damage]).toContain(applied[0].damage);
    });
  }
});

describe('B3 — the fight is cancelled before anything acts once the target is gone', () => {
  for (const when of ['telegraph', 'active', 'recover'] as const) {
    it(`player death during the slam's ${when}: attack and shockwaves dropped at once, nothing hits the respawned player`, () => {
      const h = harness({ player: inFront(7) }); // respawn point = 7 m ahead, inside the ring's reach
      h.boss.debugStartAttack('slam', h.ctx());
      let n = 0;
      while (h.boss.currentState() !== when && n++ < 400) h.step(1);
      h.step(1);
      killPlayer(h);
      const before = bossHits(h).length;
      h.step(1);
      expect(h.boss.bossInfo().engaged).toBe(false);
      expect(['return', 'waiting']).toContain(h.boss.currentState());
      expect(h.boss.debugInfo().rings).toHaveLength(0);
      expect(h.boss.debugInfo().attack).toBeNull();
      expect(h.boss.poise).toBe(SHOGUN.poise);
      h.step(steps(PLAYER.respawnDelay + 0.5));
      expect(h.events('playerRespawn')).toHaveLength(1);
      expect(bossHits(h).length).toBe(before);
      expect(h.player.hp()).toBe(PLAYER.maxHp);
    });
  }

  it('repro: killed two frames into a slam, respawning 7 m ahead inside where the ring would be → full HP', () => {
    const h = harness({ player: inFront(7) });
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(2);
    killPlayer(h);
    h.step(steps(2.8));
    expect(h.events('playerRespawn')).toHaveLength(1);
    expect(h.events('enemyTelegraph').filter((e) => e.kind === 'slam')).toHaveLength(1); // the cancelled one only
    expect(h.boss.debugInfo().rings).toHaveLength(0);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('leash expiry in the middle of an attack cancels it', () => {
    const h = harness({ player: { x: 0, y: 0, z: -25 } }); // outside the courtyard
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    h.step(steps(SHOGUN.leashTime) - 20);
    expect(h.boss.bossInfo().engaged).toBe(true);
    h.boss.debugStartAttack('slam', h.ctx());
    const anims = new Set<string>();
    h.step(40, () => void anims.add(h.boss.view().anim));
    expect(anims.has('slam')).toBe(false);
    expect(h.boss.bossInfo().engaged).toBe(false);
    expect(h.boss.debugInfo().attack).toBeNull();
  });

  it('a fight at the gate (player just outside, in reach) ends at 6 s, not later', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -12.5 }, player: { x: 0, y: 0, z: -15.8 } });
    h.player.health.invuln = 1e9; // keep him alive so only the leash can end it
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    h.step(steps(SHOGUN.leashTime) - 3);
    expect(h.events('enemyTelegraph').length).toBeGreaterThan(1); // he kept attacking through the gate
    expect(h.boss.bossInfo().engaged).toBe(true);
    h.step(4);
    expect(h.boss.bossInfo().engaged).toBe(false);
  });

  it('ghost mode during a wind-up cancels the pending slam', () => {
    const h = harness({ player: inFront(2.6) });
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(10);
    h.boss.debug.ignorePlayer = true;
    h.step(steps(2));
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
    expect(h.boss.bossInfo().engaged).toBe(false);
  });
});

describe('S1 — a whiffed sweep keeps its slam pending until it fits', () => {
  it('from 3.6 m (sweep-only range) the next telegraph after a jumped sweep is the slam', () => {
    const h = harness({ player: inFront(3.6) });
    h.boss.debugStartAttack('sweep', h.ctx());
    const jumpAt = steps(SHOGUN.sweep.telegraph - 0.2);
    h.step(steps(SHOGUN.sweep.telegraph + SHOGUN.sweep.active + SHOGUN.sweep.recover) + 2, (i) => (i === jumpAt ? scriptedInput(['jump'], ['jump']) : i > jumpAt && i < jumpAt + 20 ? scriptedInput(['jump']) : undefined));
    expect(h.player.hp()).toBe(PLAYER.maxHp);
    expect(h.boss.debugInfo().forceNext).toBe('slam');
    let n = 0;
    while (h.events('enemyTelegraph').length < 2 && n++ < steps(5)) h.step(1);
    expect(h.events('enemyTelegraph').map((e) => e.kind)).toEqual(['sweep', 'slam']);
  });
});

describe('S2 — the phase is snapshotted per attack; one roar per threshold', () => {
  it('a threshold crossed during the wind-up changes neither its telegraph nor its ring count', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.debugForcePhase(2, h.ctx());
    h.step(steps(1.2));
    h.boss.debugStartAttack('slam', h.ctx());
    expect(h.events('enemyTelegraph').at(-1)?.duration).toBe(SHOGUN.slam.telegraph);
    h.step(10);
    toFrac(h, SHOGUN.phase3At); // → the phase-3 threshold mid-windup
    expect(h.boss.bossInfo().phase).toBe(3);
    let windup = 10;
    while (h.boss.view().anim === 'windup' && windup < 600) {
      h.step(1);
      windup++;
    }
    expect(h.boss.view().anim).toBe('slam');
    expect(windup).toBe(steps(SHOGUN.slam.telegraph)); // not × 0.8
    let peak = 0;
    h.step(steps(1), () => void (peak = Math.max(peak, h.boss.debugInfo().rings.length)));
    expect(peak).toBe(1); // no phase-3 second ring for a phase-2 slam
  });

  it('both thresholds crossed before the recovery ends → two roars (2 s, two shakes)', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.debugStartAttack('sweep', h.ctx());
    h.step(5);
    pure(h, ((1 - SHOGUN.phase2At) * SHOGUN.hp) / SHOGUN.damageTakenMul + 1e-9);
    pure(h, ((SHOGUN.phase2At - SHOGUN.phase3At) * SHOGUN.hp) / SHOGUN.damageTakenMul + 1e-9);
    expect(h.boss.bossInfo().phase).toBe(3);
    expect(h.boss.debugInfo().pendingRoars).toBe(2);
    for (let n = 0; n < 600 && h.boss.view().anim !== 'alerted'; n++) h.step(1);
    expect(h.boss.view().anim).toBe('alerted');
    let roar = 0;
    while (h.boss.view().anim === 'alerted' && roar < 600) {
      h.step(1);
      roar++;
    }
    expect(roar).toBe(2 * steps(SHOGUN.roarTime));
    expect(h.boss.view().anim).not.toBe('alerted');
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(2);
  });

  it('a single hit crossing both thresholds also gives two roars', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    pure(h, ((1 - SHOGUN.phase3At) * SHOGUN.hp) / SHOGUN.damageTakenMul + 1e-9); // full HP → the phase-3 threshold in one hit
    expect(h.boss.bossInfo().phase).toBe(3);
    expect(h.boss.view().anim).toBe('alerted');
    expect(h.boss.debugInfo().pendingRoars).toBe(1);
    h.step(2 * steps(SHOGUN.roarTime) + 1);
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(2);
  });
});

describe('S3 — hits during the roar restart the poise-regen delay', () => {
  it('a swipe 0.9 s into the roar keeps poise from regenerating for another 2 s', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    for (let i = 0; i < 5; i++) swipe(h);
    const low = SHOGUN.poise - 5 * COMBAT.swipes[0].poise;
    expect(h.boss.poise).toBeCloseTo(low, 9);
    toFrac(h, SHOGUN.phase2At); // → the phase-2 threshold: roar now
    expect(h.boss.view().anim).toBe('alerted');
    h.step(steps(0.9));
    expect(swipe(h).staggered).toBe(false); // the roar cannot be staggered…
    expect(h.boss.poise).toBeCloseTo(low, 9); // …and takes no poise
    h.step(steps(SHOGUN.poiseRegenDelay - 0.1));
    expect(h.boss.poise).toBeCloseTo(low, 9); // without the reset, regen would have started 1.1 s ago
    h.step(steps(0.5));
    expect(h.boss.poise).toBeGreaterThan(low);
  });
});

describe('S4 — knockback moves him even while he walks', () => {
  it('a 20 m/s knock against his walk costs him ≈ 0.15 m versus an un-hit walking control', () => {
    const run = (knock: boolean) => {
      const h = harness({ player: { x: 0, y: 0, z: -12 } }); // 17 m ahead, inside: he walks toward it
      h.step(5);
      expect(h.boss.view().anim).toBe('walk');
      if (knock) hit(h, { damage: 2, poiseDamage: 0, knockback: 20, lift: 0 });
      h.step(30);
      expect(h.boss.view().anim).toBe('walk');
      return h.boss.pos.z;
    };
    const control = run(false);
    const knocked = run(true);
    const lost = knocked - control; // pushed back toward +Z
    const v0 = 20 * SHOGUN.knockbackTakenMul;
    expect(lost).toBeGreaterThan(0.8 * ((v0 * v0) / (2 * 30)));
    expect(lost).toBeLessThan(1.3 * ((v0 * v0) / (2 * 30)));
  });
});

describe('N1 — exact shake payloads', () => {
  it('a missed slam shakes exactly once with SHOGUN.slam.trauma', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(steps(SHOGUN.slam.telegraph + SHOGUN.slam.active) + 2);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.events('shake')).toEqual([{ trauma: SHOGUN.slam.trauma }]);
  });

  it('each threshold roar shakes with SHOGUN.roarTrauma', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    toFrac(h, SHOGUN.phase2At);
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(1);
    h.step(steps(SHOGUN.roarTime) + 1);
    toFrac(h, SHOGUN.phase3At);
    expect(h.events('shake').filter((e) => e.trauma === SHOGUN.roarTrauma)).toHaveLength(2);
  });
});
