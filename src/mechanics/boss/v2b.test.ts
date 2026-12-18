// Shogun v2-B: the unreachable-overhead rule, the v2-A re-review fold-ins (S1–S4, N1, N4), and the CharacterView.telegraph
// field. Stub player (the real-player ports live in fairness.test.ts).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { COMBAT, PLAYER, SHOGUN } from '../shared/tuning';
import { UNREACHABLE_WAIT } from './attacks';
import { BOSS_ID, harness, type Harness } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const { thrust } = SHOGUN;
const R = 0.85; // BODY_SIZE.shogun.radius
const solid = (b: ReturnType<typeof box3>, tag = 'test'): Omit<Solid, 'id'> => ({ box: b, material: 'stone', tag });
const bossHits = (h: Harness) => h.events('hit').filter((e) => e.attackerId === BOSS_ID && e.kind === 'shogunHeavy');
const tele = (h: Harness, kind?: string) => h.events('enemyTelegraph').filter((e) => !kind || e.kind === kind);

function toPhase(h: Harness, p: 2 | 3): void {
  h.boss.debugForcePhase(p, h.ctx());
  for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
  expect(h.boss.view().anim).not.toBe('alerted');
  h.log.length = 0;
}

describe('unreachable player overhead (v2-B rule)', () => {
  // a balcony 6 m up against the north wall, inside the courtyard volume
  const balcony = () => harness({ player: { x: 0, y: 6, z: 14 }, solids: [solid(box3(-3, 5.5, 13, 3, 6, 15), 'balcony')] });

  it('holds his ground for 4 s, then walks below the player and waits; no attack, no leash, poise keeps regenerating', () => {
    const h = balcony();
    h.boss.notice(h.ctx(), h.player.pos, 'boss');
    deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'swipe', damage: 10, poiseDamage: COMBAT.swipes[0].poise, knockback: 0 }));
    expect(h.boss.poise).toBe(SHOGUN.poise - COMBAT.swipes[0].poise);
    const start = { ...h.boss.pos };
    h.step(steps(UNREACHABLE_WAIT) - 3);
    expect(distXZ(h.boss.pos, start)).toBeLessThan(0.05); // held his ground (he only turned)
    expect(h.boss.debugInfo().unreachable).toBeGreaterThan(UNREACHABLE_WAIT - 0.1);
    h.step(steps(6));
    expect(distXZ(h.boss.pos, h.player.pos)).toBeLessThan(1); // under the balcony, below the player
    h.step(steps(4));
    expect(h.boss.bossInfo().engaged).toBe(true); // 14 s: the leash never counted (player inside the courtyard volume)
    expect(h.boss.debugInfo().outside).toBe(0);
    expect(h.boss.poise).toBe(SHOGUN.poise);
    expect(tele(h)).toHaveLength(0);
  });

  it('the moment the player drops back to the ground he attacks', () => {
    const h = balcony();
    h.boss.notice(h.ctx(), h.player.pos, 'boss');
    h.step(steps(10));
    h.player.pos = { x: 0, y: 0.02, z: 11.8 };
    for (let n = 0; n < steps(1.5) && tele(h).length === 0; n++) h.step(1);
    expect(tele(h).length).toBeGreaterThan(0);
    expect(h.boss.debugInfo().unreachable).toBe(0);
  });

  it('a player on a wall top (outside the courtyard volume) still triggers the 6 s leash', () => {
    const h = harness({ player: { x: 0, y: 8.02, z: 15.75 } }); // north wall top
    h.boss.notice(h.ctx(), h.player.pos, 'boss');
    h.step(steps(SHOGUN.leashTime) + 2);
    expect(h.boss.bossInfo().engaged).toBe(false);
  });
});

describe('S1 — the thrust moves from its first active frame (travel independent of dt)', () => {
  for (const div of [1, 2, 4]) {
    it(`travels dashSpeed × dashTime = ${thrust.dashSpeed * thrust.dashTime} m at dt / ${div}`, () => {
      const h = harness({ player: { x: 12, y: 0, z: 12 } });
      toPhase(h, 2);
      h.boss.debugStartAttack('thrust', h.ctx());
      let p0 = { ...h.boss.pos };
      for (let n = 0; n < 2000 && h.boss.currentState() === 'telegraph'; n++) {
        p0 = { ...h.boss.pos }; // position before the step that turns the telegraph into the dash
        h.sim.step(emptyInput(), DT / div);
      }
      for (let n = 0; n < 2000 && h.boss.currentState() === 'active'; n++) h.sim.step(emptyInput(), DT / div);
      expect(h.boss.currentState()).toBe('recover');
      expect(distXZ(h.boss.pos, p0)).toBeCloseTo(thrust.dashSpeed * thrust.dashTime, 2);
    });
  }

  it('near-limit wall bait: boss (8, 0, −7.5), player (8, 0, −14.64) rolls aside at frame 33 → wall stun', () => {
    const h = harness({ bossPos: { x: 8, y: 0, z: -7.5 }, player: { x: 8, y: 0, z: -14.64 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const states = new Set<string>();
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2), (i) => {
      states.add(h.boss.currentState());
      return i === 32 ? scriptedInput(['right'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined;
    });
    expect(states.has('stun')).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
  });
});

describe('S2 — no futile attacks: nothing he starts can fail to connect for geometric reasons', () => {
  it('on a 1.5 m dais (edge at z 0) with the player below at z −4: no thrust (or anti-air) from the dais; he steps down instead', () => {
    const h = harness({ bossPos: { x: 0, y: 1.5, z: 2 }, player: { x: 0, y: 0, z: -4 }, solids: [solid(box3(-4, 0, 0, 4, 1.5, 6), 'dais')] });
    toPhase(h, 2);
    const fromDais: string[] = [];
    let seen = 0;
    h.step(steps(10), () => {
      const t = tele(h);
      if (t.length > seen) {
        const k = t[t.length - 1].kind;
        // (a sweep from the edge can connect — its band from his feet overlaps the head of a player below — so it is allowed)
        if (h.boss.pos.y > 1 && (k === 'thrust' || k === 'slash')) fromDais.push(k);
        seen = t.length;
      }
    });
    expect(fromDais).toEqual([]);
    expect(h.boss.pos.y).toBeLessThan(0.5); // he came down to fight
  });

  it('a player on a solid floor overhead provokes no anti-air (the floor blocks it); he waits below instead', () => {
    const h = harness({ player: { x: 0, y: 4, z: 5 }, solids: [solid(box3(-4, 3.5, 2, 4, 4, 8), 'floor')] });
    toPhase(h, 2);
    h.step(steps(10));
    expect(tele(h, 'slash')).toHaveLength(0);
    expect(h.boss.bossInfo().engaged).toBe(true);
    expect(h.boss.debugInfo().unreachable).toBeGreaterThan(UNREACHABLE_WAIT);
  });

  it('the anti-air is still chosen when it can connect (player on a crate beside him)', () => {
    const h = harness({ player: { x: 2.5, y: 2.5, z: 5 }, solids: [solid(box3(1.7, 0, 4.2, 3.3, 2.5, 5.8), 'crate')] });
    toPhase(h, 2);
    h.step(steps(1));
    expect(tele(h, 'slash').length).toBeGreaterThan(0);
  });
});

describe('S3 — the anti-air never hits a body that has landed at his level', () => {
  it('player descending past 2.2 m beside him: a FORCED slash (the S1 landing projection no longer picks it) does not hit him once landed', () => {
    const h = harness({ player: { x: 1.5, y: 0, z: 5 } });
    toPhase(h, 2);
    h.player.pos = { x: 1.5, y: 2.2, z: 5 };
    h.player.vel.y = -6;
    h.boss.debugStartAttack('upSlash', h.ctx());
    h.step(1);
    expect(tele(h, 'slash')).toHaveLength(1);
    h.step(steps(SHOGUN.upSlash.telegraph + SHOGUN.upSlash.active) + 2);
    expect(h.player.grounded).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });
});

describe('S4 — his whole footprint stays inside the courtyard', () => {
  it('a thrust at a 72° angle toward the open gate stops with the footprint on the line (no stun)', () => {
    const player = { x: -1.5, y: 0, z: -16 };
    const bossPos = { x: 9, y: 0, z: -12.5 };
    const h = harness({ bossPos, bossYaw: yawToward(bossPos, player), player });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    let worst = Infinity;
    const states = new Set<string>();
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.3), () => {
      states.add(h.boss.currentState());
      const p = h.boss.pos;
      worst = Math.min(worst, p.z - R + 15, 15 - (p.z + R), p.x - R + 15, 15 - (p.x + R));
    });
    expect(states.has('stun')).toBe(false);
    expect(worst).toBeGreaterThanOrEqual(-1e-6);
  });
});

describe('N1 — wall stun includes exactly 45°', () => {
  for (const deg of [44, 45, 46]) {
    it(`dash ${deg}° off the wall normal → ${deg <= 45 ? 'stun' : 'no stun'}`, () => {
      const yaw = Math.PI + (deg * Math.PI) / 180;
      const bossPos = { x: -6, y: 0, z: -11 };
      const f = forwardFromYaw(yaw);
      // the player stands BEHIND the wall, CLEAR of it (10 m along the dash: z ≈ −18, the wall's back face is z −16.5) —
      // at 8 m his body overlapped the wall by 0.1–0.3 m, which a depenetrating core pushes out on the boss's side
      const h = harness({ bossPos, bossYaw: yaw, player: { x: bossPos.x + f.x * 10, y: 0, z: bossPos.z + f.z * 10 } });
      toPhase(h, 2);
      h.boss.yaw = yaw;
      h.boss.debugStartAttack('thrust', h.ctx());
      const states = new Set<string>();
      h.step(steps(thrust.telegraph + thrust.dashTime + 0.2), () => void states.add(h.boss.currentState()));
      expect(states.has('stun')).toBe(deg <= 45);
    });
  }
});

describe('N4 — the slam has no reachable impact point: displayed centre = his feet, and no ring', () => {
  it('an overhang between his chest and the impact point (box −3…3 × 0.8…2 × 3.2…3.4)', () => {
    const h = harness({ player: { x: 0, y: 0, z: 3.9 }, solids: [solid(box3(-3, 0.8, 3.2, 3, 2, 3.4), 'overhang')] });
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(5);
    const shown = h.boss.debugInfo().attack!.sphere!.center;
    expect(shown.x).toBeCloseTo(h.boss.pos.x, 9);
    expect(shown.z).toBeCloseTo(h.boss.pos.z, 9);
    h.step(steps(SHOGUN.slam.telegraph) + 2);
    expect(h.boss.debugInfo().rings).toHaveLength(0);
  });
});

describe('CharacterView.telegraph — set during the wind-up only, same kind as the enemyTelegraph event', () => {
  const cases: [string, 'sweep' | 'slam' | 'thrust' | 'upSlash', string, () => Harness][] = [
    ['sweep', 'sweep', 'sweep', () => harness({ player: { x: 12, y: 0, z: 12 } })],
    ['slam', 'slam', 'slam', () => harness({ player: { x: 12, y: 0, z: 12 } })],
    ['thrust', 'thrust', 'thrust', () => harness({ player: { x: 12, y: 0, z: 12 } })],
    ['anti-air', 'upSlash', 'slash', () => harness({ player: { x: 2.5, y: 2.5, z: 5 }, solids: [solid(box3(1.7, 0, 4.2, 3.3, 2.5, 5.8), 'crate')] })],
  ];
  for (const [name, id, kind, make] of cases) {
    it(`${name} → '${kind}'`, () => {
      const h = make();
      toPhase(h, 2);
      expect(h.boss.view().telegraph).toBeUndefined();
      h.boss.debugStartAttack(id, h.ctx());
      expect(tele(h).at(-1)?.kind).toBe(kind);
      for (let n = 0; n < 600 && h.boss.view().anim === 'windup'; n++) {
        expect(h.boss.view().telegraph).toBe(kind);
        h.step(1);
      }
      expect(h.boss.view().anim).not.toBe('windup');
      expect(h.boss.view().telegraph).toBeUndefined();
    });
  }
});
