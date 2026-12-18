// Shogun v2-B re-review (B3, S2, S3, N2, N3): regressions, partly in the real Heron Gate fort (buildRiverValley(),
// test-only import of src/world) with the core GateController.
import { describe, expect, it } from 'vitest';
import type { InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { buildRiverValley } from '../../world';
import { deliverHit, makeHit } from '../shared/damage';
import type { StubPlayer } from '../shared/testing/stubs';
import { yawToward } from '../shared/targeting';
import { PLAYER, SHOGUN } from '../shared/tuning';
import { harness, type Harness, type HarnessOptions } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const R = 0.85; // BODY_SIZE.shogun.radius
const { slam } = SHOGUN;
const solid = (b: ReturnType<typeof box3>, tag = 'test'): Omit<Solid, 'id'> => ({ box: b, material: 'stone', tag });
const tele = (h: Harness, kind?: string) => h.events('enemyTelegraph').filter((e) => !kind || e.kind === kind);
const bossHits = (h: Harness) => h.events('hit').filter((e) => e.attackerId === h.boss.id && e.kind === 'shogunHeavy');
const outBy = (h: Harness) => {
  const c = h.boss.courtyard;
  const p = h.boss.pos;
  return Math.max(0, c.min.x + R - p.x) + Math.max(0, p.x - (c.max.x - R)) + Math.max(0, c.min.z + R - p.z) + Math.max(0, p.z - (c.max.z - R));
};
function toPhase(h: Harness, p: 2 | 3): void {
  h.boss.debugForcePhase(p, h.ctx());
  for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
  h.log.length = 0;
}
/** Pure raw damage that brings him from his current HP to `frac` of max (a hair below it: thresholds are ≤). */
const toFrac = (h: Harness, frac: number) => deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'spin', damage: (h.boss.hp() - frac * SHOGUN.hp) / SHOGUN.damageTakenMul + 1e-9, poiseDamage: 0, knockback: 0 }));

let valley: Level | null = null;
const heron = (): Level => (valley ??= buildRiverValley());
/** Heron Gate's opening (between the jambs, below the lintel) — supplied here until the world gives the fort its `gate`. */
const HERON_GATE = box3(119.75, 19.4, 88, 124.25, 24.2, 89.5);
const withGate = (l: Level): Level => ({ ...l, forts: l.forts.map((f) => ({ ...f, gate: f.gate ?? HERON_GATE })) });
const H = (o: HarnessOptions<StubPlayer> & { player: { x: number; y: number; z: number } }, gated = false) => harness({ ...o, level: gated ? withGate(heron()) : heron() });
/** Step with the core GateController wired in (after each sim step, as the game does). */
function drive(h: Harness, gates: GateController | null, n: number, input?: (i: number) => InputState | void): void {
  for (let i = 0; i < n; i++) {
    h.sim.step((input && input(i)) || emptyInput(), DT);
    gates?.step();
  }
}

describe('B3 — pursuit along a courtyard edge never freezes', () => {
  for (const phase of [2, 3] as const) {
    for (const gated of [true, false]) {
      it(`Heron Gate natural gate bait, phase ${phase}, gate ${gated ? 'CLOSED (GateController)' : 'open'}: after the thrust he attacks again`, () => {
        const h = H({ bossPos: { x: 122, y: 20.02, z: 95.6 }, bossYaw: Math.PI, player: { x: 122, y: 20.02, z: 89.86 } }, gated);
        const gates = gated ? new GateController(h.sim) : null;
        toPhase(h, phase);
        let n = 0;
        while (tele(h, 'thrust').length === 0 && n++ < 600) drive(h, gates, 1);
        expect(tele(h, 'thrust')).toHaveLength(1);
        if (gated) expect(gates!.isClosed(h.boss.fortId)).toBe(true);
        const cam = yawToward(h.player.pos, h.boss.pos);
        let worst = 0;
        let again = -1;
        drive(h, gates, steps(30), (i) => {
          worst = Math.max(worst, outBy(h));
          if (again < 0 && tele(h).length >= 2) again = i;
          if (i === 30) return scriptedInput(['right'], ['dodge'], [], cam); // roll right 31 frames after the telegraph
          if (i > 30 && i <= 64) return scriptedInput(['right'], [], [], cam); // hold right 34 more frames, then stop
        });
        expect(worst).toBeLessThanOrEqual(1e-6);
        expect(again).toBeGreaterThanOrEqual(0); // the stall gave ONE telegraph in 30 s
        expect(again * DT).toBeLessThanOrEqual(6); // he attacks again within 6 s of the thrust
        expect(tele(h).length).toBeGreaterThanOrEqual(3); // and keeps fighting (open gate: the stub may end up knocked out → leash)
      });
    }
  }

  // ≥ 48 edge-parallel fixtures in the courtyard fixture (x, z −15…15): the boss at the wall inset (his radius + δ), the
  // player hugging the same wall (0.4 m from it — further out than he may stand) some metres along it.
  type Wall = { name: string; at: (s: number, inset: number) => { x: number; z: number } };
  const walls: Wall[] = [
    { name: 'north', at: (s, i) => ({ x: s, z: 15 - i }) },
    { name: 'south', at: (s, i) => ({ x: s, z: -15 + i }) },
    { name: 'east', at: (s, i) => ({ x: 15 - i, z: s }) },
    { name: 'west', at: (s, i) => ({ x: -15 + i, z: s }) },
  ];
  const fixtures: { wall: Wall; delta: number; along: number }[] = [];
  for (const wall of walls) for (const delta of [0, 0.05, 0.25]) for (const along of [-9, -5, 5, 9]) fixtures.push({ wall, delta, along });
  it(`${fixtures.length} edge-parallel pursuit fixtures: a telegraph within 6 s, his footprint never outside`, () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(48);
    const stalls: string[] = [];
    for (const f of fixtures) {
      const b = f.wall.at(0, R + f.delta);
      const p = f.wall.at(f.along, 0.4);
      const h = harness({ bossPos: { x: b.x, y: 0, z: b.z }, bossYaw: yawToward({ x: b.x, y: 0, z: b.z }, { x: p.x, y: 0, z: p.z }), player: { x: p.x, y: 0, z: p.z } });
      h.boss.notice(h.ctx(), h.player.pos, 'hit');
      let worst = 0;
      let at = -1;
      h.step(steps(6), (i) => {
        worst = Math.max(worst, outBy(h));
        if (at < 0 && tele(h).length) at = i;
      });
      if (at < 0 || worst > 1e-6) stalls.push(`${f.wall.name} δ ${f.delta} along ${f.along}: telegraph ${at}, out ${worst.toFixed(3)}`);
    }
    expect(stalls).toEqual([]);
  });

  it('north-wall pursuit: player hugging the north wall 9 m along it → telegraph within 6 s', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: 15 - R }, bossYaw: 0, player: { x: 9, y: 0, z: 14.6 } });
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    let at = -1;
    h.step(steps(6), (i) => void (at < 0 && tele(h).length && (at = i)));
    expect(at).toBeGreaterThanOrEqual(0);
  });

  it('east-wall pursuit: player hugging the east wall 9 m along it → telegraph within 6 s', () => {
    const h = harness({ bossPos: { x: 15 - R, y: 0, z: 0 }, bossYaw: Math.PI / 2, player: { x: 14.6, y: 0, z: -9 } });
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    let at = -1;
    h.step(steps(6), (i) => void (at < 0 && tele(h).length && (at = i)));
    expect(at).toBeGreaterThanOrEqual(0);
  });
});

describe('S2 — placed outside the opening and body-blocked, he still gets back in', () => {
  it('Heron Gate: boss (122, 20.02, 89), player standing at (122, 20.02, 90.5) → inside, attacking, gate closed within 10 s; never further out', () => {
    const h = H({ bossPos: { x: 122, y: 20.02, z: 89 }, bossYaw: 0, player: { x: 122, y: 20.02, z: 90.5 } }, true);
    const gates = new GateController(h.sim);
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    const start = outBy(h);
    expect(start).toBeGreaterThan(0.2);
    let worst = start;
    let insideAt = -1;
    drive(h, gates, steps(10), (i) => {
      worst = Math.max(worst, outBy(h));
      if (insideAt < 0 && outBy(h) <= 0.021) insideAt = i;
    });
    expect(worst).toBeLessThanOrEqual(start + 1e-6); // never further out
    expect(insideAt).toBeGreaterThanOrEqual(0);
    expect(tele(h).length).toBeGreaterThan(0);
    expect(gates.isClosed(h.boss.fortId)).toBe(true);
  });
});

describe('S3 — slam damage by the phase snapshotted at its telegraph', () => {
  const enraged = slam.damageEnraged;
  const ringFor = (phase: 1 | 2 | 3) => (phase === 3 ? (slam.waveDamage * enraged) / slam.damage : slam.waveDamage);

  it('a slam telegraphed in phase 2 that lands after the phase-3 transition deals SHOGUN.slam.damage', () => {
    const h = harness({ player: { x: 0, y: 0, z: 2.4 } });
    toPhase(h, 2);
    h.player.pos = { x: 0, y: 0, z: 2.4 };
    h.boss.yaw = Math.PI;
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(10);
    toFrac(h, SHOGUN.phase3At);
    expect(h.boss.bossInfo().phase).toBe(3);
    h.step(steps(slam.telegraph) + 2);
    const hits = bossHits(h);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(slam.damage);
  });

  it('a phase-3 slam deals SHOGUN.slam.damageEnraged', () => {
    const h = harness({ player: { x: 12, y: 0, z: 12 } });
    toPhase(h, 3);
    h.player.pos = { x: 0, y: 0, z: 2.4 };
    h.boss.yaw = Math.PI;
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(steps(slam.telegraph * SHOGUN.enrageTelegraphMul) + 2);
    const hits = bossHits(h);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(enraged);
  });

  for (const phase of [2, 3] as const) {
    it(`the ring of a phase-${phase} slam (player outside the impact sphere) deals waveDamage${phase === 3 ? ' × damageEnraged / damage' : ''}`, () => {
      const h = harness({ player: { x: 12, y: 0, z: 12 } });
      toPhase(h, phase);
      h.player.pos = { x: 0, y: 0, z: 5 - 7.5 };
      h.boss.yaw = Math.PI;
      h.boss.debugStartAttack('slam', h.ctx());
      h.step(steps(slam.telegraph + 1.5));
      const hits = bossHits(h);
      expect(hits.length).toBeGreaterThanOrEqual(1);
      expect(hits[0].damage).toBe(ringFor(phase));
      expect(h.player.hp()).toBe(PLAYER.maxHp - ringFor(phase)); // the phase-3 second ring shares the HitOnce: one hit
    });
  }
});

describe('N2 — a cancelled fight leaves no stale detour / lockout behind', () => {
  it('cancellation during an active detour clears it', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: 5 }, bossYaw: Math.PI / 2, player: { x: 4.75, y: 0, z: 5 }, solids: [solid(box3(1.7, 0, 3.5, 3.2, 1.25, 6.5), 'crate')] });
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    let n = 0;
    while (h.boss.debugInfo().detour === null && n++ < 300) h.step(1);
    expect(h.boss.debugInfo().detour).not.toBeNull();
    h.boss.debug.ignorePlayer = true; // ghost → the fight is cancelled
    h.step(1);
    expect(h.boss.currentState()).toBe('return');
    expect(h.boss.debugInfo().detour).toBeNull();
  });

  it('a new fight right after a whiffed anti-air is not suppressed by the old lockout', () => {
    const A = { x: 1.6, y: 3, z: 5 };
    const B = { x: 7.5, y: 3, z: 5 };
    const h = harness({ player: A, solids: [solid(box3(0.9, 2.95, 4, 2.6, 3, 6), 'plate-a'), solid(box3(6.5, 2.95, 4, 8.5, 3, 6), 'plate-b')] });
    toPhase(h, 2);
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    const put = (p: { x: number; y: number; z: number }) => {
      h.player.pos = { ...p };
      h.player.vel = { x: 0, y: 0, z: 0 };
    };
    let n = 0;
    while (tele(h, 'slash').length === 0 && n++ < 300) h.step(1);
    put(B); // whiff
    h.step(steps(SHOGUN.upSlash.telegraph + SHOGUN.upSlash.active + SHOGUN.upSlash.recover) + 2);
    expect(h.boss.debugInfo().antiAirLock).toBeGreaterThan(0);
    h.boss.debug.ignorePlayer = true; // the fight ends…
    h.step(2);
    expect(h.boss.debugInfo().antiAirLock).toBe(0);
    put(A);
    h.boss.debug.ignorePlayer = false; // …and a new one starts at once
    let at = -1;
    h.step(steps(2), (i) => void (at < 0 && tele(h, 'slash').length >= 2 && (at = i)));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at * DT).toBeLessThan(1);
  });
});

describe('N3 — with core’s step-up fixed he walks up low steps', () => {
  it('a 0.3 m step between him and the player: he is ON it within a second of reaching it, telegraph ≤ 6 s', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: 5 }, bossYaw: Math.PI / 2, player: { x: 4.75, y: 0, z: 5 }, solids: [solid(box3(1.7, 0, 3.5, 3.2, 0.3, 6.5), 'step')] });
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    let onAt = -1;
    let teleAt = -1;
    h.step(steps(6), (i) => {
      if (onAt < 0 && h.boss.pos.y >= 0.29) onAt = i;
      if (teleAt < 0 && tele(h).length) teleAt = i;
    });
    expect(onAt).toBeGreaterThanOrEqual(0);
    expect(onAt * DT).toBeLessThanOrEqual(1); // contact at ≈ 0.33 s of walking
    expect(h.boss.debugInfo().detour).toBeNull();
    expect(teleAt).toBeGreaterThanOrEqual(0);
  });
});

describe('Heron Gate integration with its own Fort.gate (activates once the world defines it)', () => {
  const fort = heron().forts.find((f) => f.bossSpawnId !== undefined) ?? heron().forts[0];
  it.runIf(!!fort?.gate)("Heron Gate's own gate closes on engage and opens on the leash (unmodified buildRiverValley + GateController)", () => {
    const h = H({ player: { x: 122, y: 20.02, z: 100 } });
    const gates = new GateController(h.sim);
    h.boss.notice(h.ctx(), h.player.pos, 'hit');
    drive(h, gates, 5);
    expect(gates.isClosed(h.boss.fortId)).toBe(true);
    h.player.pos = { x: 122, y: 20.02, z: 80 }; // out (test teleport)
    drive(h, gates, steps(SHOGUN.leashTime) + 5);
    expect(gates.isClosed(h.boss.fortId)).toBe(false);
  });
});
