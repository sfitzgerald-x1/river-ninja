// Shogun v2-B review (B1, B2, S1, S2): regressions, including the reviewer's fixtures in the real Heron Gate fort
// (buildRiverValley(), test-only import of src/world — boss code never imports it).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { buildRiverValley } from '../../world';
import { deliverHit, makeHit } from '../shared/damage';
import type { StubPlayer } from '../shared/testing/stubs';
import { yawToward } from '../shared/targeting';
import { SHOGUN } from '../shared/tuning';
import { harness, type Harness, type HarnessOptions } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const { thrust } = SHOGUN;
const R = 0.85; // BODY_SIZE.shogun.radius
const solid = (b: ReturnType<typeof box3>, tag = 'test'): Omit<Solid, 'id'> => ({ box: b, material: 'stone', tag });
const tele = (h: Harness, kind?: string) => h.events('enemyTelegraph').filter((e) => !kind || e.kind === kind);
/** How far (m) his footprint sticks out of his courtyard (0 = fully inside). */
const outBy = (h: Harness) => {
  const c = h.boss.courtyard;
  const p = h.boss.pos;
  return Math.max(0, c.min.x + R - p.x) + Math.max(0, p.x - (c.max.x - R)) + Math.max(0, c.min.z + R - p.z) + Math.max(0, p.z - (c.max.z - R));
};

function toPhase(h: Harness, p: 1 | 2 | 3): void {
  if (p === 1) {
    h.boss.debugForcePhase(1, h.ctx());
    h.log.length = 0;
    return;
  }
  h.boss.debugForcePhase(p, h.ctx());
  for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
  h.log.length = 0;
}

let valley: Level | null = null;
const heron = (): Level => (valley ??= buildRiverValley());
const H = (o: HarnessOptions<StubPlayer> & { player: { x: number; y: number; z: number } }) => harness({ ...o, level: heron() });
/** Heron Gate's gate opening (between the jambs, below the lintel) — the box a GateController plugs when it closes. */
const HERON_GATE = box3(119.75, 19.4, 88, 124.25, 24.2, 89.5);
const SYNTH_GATE = box3(-3, 0, -16.5, 3, 4, -15);

describe('B1 — a thrust never takes his footprint out of the courtyard', () => {
  for (const x of [123.35, 120.65]) {
    it(`Heron Gate jamb x ${x}: natural thrust, player rolls through 33 frames after its telegraph → he stays inside and keeps fighting`, () => {
      const h = H({ bossPos: { x, y: 20.02, z: 95.6 }, bossYaw: Math.PI, player: { x, y: 20.02, z: 89.7 } });
      toPhase(h, 2);
      let n = 0;
      while (tele(h, 'thrust').length === 0 && n++ < 600) h.step(1);
      expect(tele(h, 'thrust')).toHaveLength(1);
      let worst = 0;
      const before = tele(h).length;
      h.step(steps(10), (i) => {
        worst = Math.max(worst, outBy(h));
        return i === 32 ? scriptedInput(['forward'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined;
      });
      expect(worst).toBeLessThanOrEqual(1e-6);
      expect(h.boss.pos.z - R).toBeGreaterThanOrEqual(h.boss.courtyard.min.z - 1e-6);
      expect(tele(h).length).toBeGreaterThan(before); // not stranded: he attacks again within 10 s
    });
  }

  for (const x of [2.051, 2.1, 2.149]) {
    it(`synthetic strip beside the jamb, x ${x}: a forced thrust through the open gate ends at the line`, () => {
      const h = harness({ bossPos: { x, y: 0, z: -9 }, bossYaw: Math.PI, player: { x, y: 0, z: -26 } });
      toPhase(h, 2);
      h.boss.debugStartAttack('thrust', h.ctx());
      let worst = 0;
      const states = new Set<string>();
      h.step(steps(thrust.telegraph + thrust.dashTime + 0.5), () => {
        states.add(h.boss.currentState());
        worst = Math.max(worst, outBy(h));
      });
      expect(worst).toBeLessThanOrEqual(1e-6);
      expect(states.has('stun')).toBe(false);
      expect(h.boss.pos.z - R).toBeCloseTo(-15, 2); // stopped exactly on the courtyard line
    });
  }

  it('synthetic gate CLOSED (dynamic solid): the same thrust ends in a wall stun, inside', () => {
    const h = harness({ bossPos: { x: 2.1, y: 0, z: -9 }, bossYaw: Math.PI, player: { x: 2.1, y: 0, z: -26 } });
    h.sim.physics.setDynamicSolids([{ id: 99_001, box: SYNTH_GATE, material: 'wood', tag: 'gate' }]);
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    let worst = 0;
    const states = new Set<string>();
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.5), () => {
      states.add(h.boss.currentState());
      worst = Math.max(worst, outBy(h));
    });
    expect(states.has('stun')).toBe(true);
    expect(worst).toBeLessThanOrEqual(1e-6);
  });

  it('Heron Gate CLOSED: the jamb thrust ends in a wall stun, inside', () => {
    const h = H({ bossPos: { x: 123.35, y: 20.02, z: 95.6 }, bossYaw: Math.PI, player: { x: 123.35, y: 20.02, z: 89.7 } });
    h.sim.physics.setDynamicSolids([{ id: 99_002, box: HERON_GATE, material: 'wood', tag: 'gate' }]);
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    let worst = 0;
    const states = new Set<string>();
    h.step(steps(thrust.telegraph) - 1);
    h.player.pos = { x: 116, y: 20.02, z: 92 }; // stepped aside: the lane is clear to the gate
    h.step(steps(thrust.dashTime + 0.5), () => {
      states.add(h.boss.currentState());
      worst = Math.max(worst, outBy(h));
    });
    expect(states.has('stun')).toBe(true);
    expect(worst).toBeLessThanOrEqual(1e-6);
  });

  it('knockback toward the open gate never pushes his footprint out', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -13.5 }, player: { x: 0, y: 0, z: -10 } });
    h.step(2);
    deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'spin', damage: 1, poiseDamage: 0, knockback: 400 }));
    let worst = 0;
    h.step(steps(1), () => void (worst = Math.max(worst, outBy(h))));
    expect(worst).toBeLessThanOrEqual(1e-6);
  });

  it('placed with his footprint 1.35 m out in the gate opening: he shuffles back in, then attacks', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -15.5 }, bossYaw: 0, player: { x: 0, y: 0, z: -12 } });
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    let insideAt = -1;
    let firstTele = -1;
    h.step(steps(4), (i) => {
      if (insideAt < 0 && outBy(h) <= 0.021) insideAt = i;
      if (firstTele < 0 && tele(h).length) firstTele = i;
    });
    expect(insideAt).toBeGreaterThanOrEqual(0);
    expect(firstTele).toBeGreaterThan(insideAt - 1); // no attack before he is back inside
  });
});

describe('B2 — blocked progress: he detours (or steps up) and attacks again', () => {
  for (const phase of [1, 2, 3] as const) {
    it(`Heron Gate, phase ${phase}: player grounded behind the central north pillar → telegraph ≤ 6 s, hit attempt ≤ 10 s`, () => {
      const h = H({ bossPos: { x: 122, y: 20.02, z: 129.9 }, bossYaw: 0, player: { x: 122, y: 20.02, z: 134 } });
      toPhase(h, phase);
      h.boss.notice(h.ctx(), h.player.pos, 'hit');
      let teleAt = -1;
      let hitAt = -1;
      h.step(steps(10), (i) => {
        if (teleAt < 0 && tele(h).length) teleAt = i;
        if (hitAt < 0 && h.events('hit').some((e) => e.attackerId === h.boss.id) ) hitAt = i;
      });
      expect(teleAt).toBeGreaterThanOrEqual(0);
      expect(teleAt * DT).toBeLessThanOrEqual(6);
      expect(hitAt).toBeGreaterThanOrEqual(0);
    });
  }

  const blocker = (top: number) => [solid(box3(1.7, 0, 3.5, 3.2, top, 6.5), top < 0.5 ? 'step' : 'crate')];
  for (const top of [0.3, 1.25]) {
    it(`synthetic: a ${top} m ${top < 0.5 ? 'step' : 'crate'} between him and the player → telegraph ≤ 6 s, hit attempt ≤ 10 s (detour today, or a step-up once core's step-up is fixed)`, () => {
      const h = harness({ bossPos: { x: 0, y: 0, z: 5 }, bossYaw: Math.PI / 2, player: { x: 4.75, y: 0, z: 5 }, solids: blocker(top) });
      h.boss.notice(h.ctx(), h.player.pos, 'hit');
      let teleAt = -1;
      let hitAt = -1;
      h.step(steps(10), (i) => {
        if (teleAt < 0 && tele(h).length) teleAt = i;
        if (hitAt < 0 && h.events('hit').some((e) => e.attackerId === h.boss.id)) hitAt = i;
      });
      expect(teleAt).toBeGreaterThanOrEqual(0);
      expect(teleAt * DT).toBeLessThanOrEqual(6);
      expect(hitAt).toBeGreaterThanOrEqual(0);
    });
  }

  it('walking home: a crate between him and his post is walked around', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: 5 }, player: { x: 0, y: 0, z: -4 }, solids: [solid(box3(-2, 0, 1, 2, 1.25, 2.5), 'crate')] });
    h.step(2); // engaged at his post
    h.boss.pos = { x: 0, y: 0, z: -2 }; // pushed out across the crate
    h.boss.debug.ignorePlayer = true; // → return
    h.step(steps(15));
    expect(h.boss.currentState()).toBe('waiting');
    expect(distXZ(h.boss.pos, { x: 0, y: 0, z: 5 })).toBeLessThanOrEqual(0.2);
  });
});

describe('S1 — no endless harmless anti-airs', () => {
  it('a player hopping beside him for 20 s draws ≤ 2 anti-airs, and ground attacks resume', () => {
    const h = harness({ player: { x: 1.6, y: 0, z: 3 } });
    toPhase(h, 2);
    h.step(steps(20), () => (h.player.grounded ? scriptedInput(['jump'], ['jump']) : h.player.vel.y > 0 ? scriptedInput(['jump']) : undefined));
    expect(tele(h, 'slash').length).toBeLessThanOrEqual(2);
    expect(tele(h).filter((e) => e.kind !== 'slash').length).toBeGreaterThan(0);
  });

  it('after a whiffed anti-air: no anti-air for 4 s against a player who stays overhead and in reach, then one again', () => {
    // two thin plates above head height (he walks under them): A in reach of the anti-air, B far out of it
    const A = { x: 1.6, y: 3, z: 5 };
    const B = { x: 7.5, y: 3, z: 5 };
    const plates = [solid(box3(0.9, 2.95, 4, 2.6, 3, 6), 'plate-a'), solid(box3(6.5, 2.95, 4, 8.5, 3, 6), 'plate-b')];
    const h = harness({ player: A, solids: plates });
    toPhase(h, 2);
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    const put = (p: { x: number; y: number; z: number }) => {
      h.player.pos = { ...p };
      h.player.vel = { x: 0, y: 0, z: 0 };
    };
    let n = 0;
    while (tele(h, 'slash').length === 0 && n++ < 300) h.step(1);
    expect(tele(h, 'slash')).toHaveLength(1);
    put(B); // out of reach for the strike: it whiffs
    h.step(steps(SHOGUN.upSlash.telegraph + SHOGUN.upSlash.active) + 2);
    expect(h.player.hp()).toBe(h.player.maxHp());
    put(A); // back overhead, in reach
    const recoverEnd = steps(SHOGUN.upSlash.recover);
    let second = -1;
    h.step(steps(8), (i) => {
      if (second < 0 && tele(h, 'slash').length >= 2) second = i;
    });
    expect(second).toBeGreaterThanOrEqual(0);
    expect((second - recoverEnd) * DT).toBeGreaterThanOrEqual(4 - 0.05); // the lockout held
    expect((second - recoverEnd) * DT).toBeLessThanOrEqual(4 + 0.5); // …and then he answers again
  });
});

describe('S2 — thrust travel is exact at any time step (remaining dash time)', () => {
  const run = (dts: (n: number) => number) => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -8 }, bossYaw: 0, player: { x: 0, y: 0, z: 13 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    let p0 = { ...h.boss.pos };
    let k = 0;
    for (let n = 0; n < 5000 && h.boss.currentState() === 'telegraph'; n++) {
      p0 = { ...h.boss.pos };
      h.sim.step(emptyInput(), dts(k++));
    }
    for (let n = 0; n < 5000 && h.boss.currentState() === 'active'; n++) h.sim.step(emptyInput(), dts(k++));
    expect(h.boss.currentState()).toBe('recover');
    return distXZ(h.boss.pos, p0);
  };
  it('non-divisor dt (0.35 / 60): 6.75 m', () => {
    expect(run(() => DT * 0.35)).toBeCloseTo(thrust.dashSpeed * thrust.dashTime, 3);
  });
  it('mixed hit-stop (dt × 1, 0.1, 0.35, 0.05, 1 …): 6.75 m', () => {
    const seq = [1, 0.1, 0.35, 0.05, 1, 0.7, 1];
    expect(run((k) => DT * seq[k % seq.length])).toBeCloseTo(thrust.dashSpeed * thrust.dashTime, 3);
  });
});
