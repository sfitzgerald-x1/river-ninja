// Fairness of every shogun attack, run with BOTH the StubPlayer and the REAL player (createPlayer: the parkour motor).
// Rule: each attack is avoided by the answer in the plan's table, with the avoiding input pressed ≥ 0.2 s after the
// attack's `enemyTelegraph` event (reaction margin), inputs scripted through scriptedInput. MOVE values, never literals.
// (Test-only import of src/mechanics/player: boss code itself never imports it.)
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { createPlayer } from '../player';
import { StubPlayer } from '../shared/testing/stubs';
import { yawToward } from '../shared/targeting';
import { MOVE, PLAYER, SHOGUN } from '../shared/tuning';
import { BOSS_ID, harness, type Harness, type HarnessOptions, type TestPlayer } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const REACTION = 0.2;
const { sweep, slam, thrust, upSlash } = SHOGUN;
const crate: Omit<Solid, 'id'> = { box: box3(1.7, 0, 4.2, 3.3, 2.5, 5.8), material: 'wood', tag: 'crate' };
const bossHits = (h: Harness<TestPlayer>) => h.events('hit').filter((e) => e.attackerId === BOSS_ID && e.kind === 'shogunHeavy');
/** Dodge press this many steps before a strike so the i-frames (from MOVE.dodgeIFrameStart) already cover it. */
const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;

type Kind = 'stub' | 'real';
const makers: Record<Kind, (spawn: { x: number; y: number; z: number }) => TestPlayer> = {
  stub: (spawn) => new StubPlayer({ spawn }),
  real: (spawn) => createPlayer({ spawn, yaw: 0 }),
};

describe.each(['stub', 'real'] as const)('fairness with the %s player', (kind: Kind) => {
  const H = (o: HarnessOptions<TestPlayer> = {}) => harness<TestPlayer>({ ...o, makePlayer: makers[kind] });
  const m = (h: Harness<TestPlayer>) => h.player.motor;
  /** Phase 2 (+ roar played out) for the phase-2+ attacks. */
  const toPhase = (h: Harness<TestPlayer>, p: 2 | 3) => {
    h.boss.debugForcePhase(p, h.ctx());
    for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
    h.log.length = 0;
  };
  /** Jump on `at`, hold Space while rising, release once falling (no cut: the full 2.2 m arc). */
  const jumpAt = (h: Harness<TestPlayer>, at: (i: number) => boolean) => (i: number) => {
    if (m(h).grounded && at(i)) return scriptedInput(['jump'], ['jump']);
    return !m(h).grounded && h.player.vel.y > 0 ? scriptedInput(['jump']) : undefined;
  };

  it('sweep: jumped (Space 0.5 s after the telegraph)', () => {
    const h = H({ player: { x: 0, y: 0, z: 2 } });
    h.boss.debugStartAttack('sweep', h.ctx());
    const press = steps(sweep.telegraph - 0.2);
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    let jumped = false;
    h.step(steps(sweep.telegraph + sweep.active) + 4, jumpAt(h, (i) => (i >= press && !jumped ? (jumped = true) : false)));
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('sweep: rolled through (Shift toward him)', () => {
    const h = H({ player: { x: 0, y: 0, z: 2.5 } });
    h.boss.debugStartAttack('sweep', h.ctx());
    const press = steps(sweep.telegraph) - LEAD;
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    h.step(steps(sweep.telegraph + sweep.active) + 4, (i) => (i === press ? scriptedInput(['forward'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined));
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(bossHits(h)).toHaveLength(0);
  });

  it('slam: rolled through at the impact, then the ring jumped', () => {
    const h = H({ player: { x: 0, y: 0, z: 2.4 } });
    h.boss.debugStartAttack('slam', h.ctx());
    const press = steps(slam.telegraph) - LEAD;
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    let jumped = false;
    h.step(steps(slam.telegraph + 1.4), (i) => {
      if (i === press) return scriptedInput(['forward'], ['dodge'], [], 0); // +Z, through him
      const ring = h.boss.debugInfo().rings[0];
      if (ring && !jumped && m(h).grounded && m(h).mode !== 'dodge') {
        const gap = distXZ(h.player.pos, ring.center) - 0.35 - ring.radius - ring.thickness / 2;
        if (gap > 0 && gap < slam.waveSpeed * 0.1) {
          jumped = true;
          return scriptedInput(['jump'], ['jump']);
        }
      }
      return !m(h).grounded && h.player.vel.y > 0 ? scriptedInput(['jump']) : undefined;
    });
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('thrust: rolled sideways as the dash starts', () => {
    const h = H({ player: { x: 0, y: 0, z: -3 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - 1;
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2), (i) => (i === press ? scriptedInput(['right'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined));
    expect(bossHits(h)).toHaveLength(0);
  });

  it('thrust: rolled THROUGH him (perfectDodge)', () => {
    const h = H({ player: { x: 0, y: 0, z: -1 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - Math.ceil(MOVE.dodgeIFrameStart / DT);
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.3), (i) => (i === press ? scriptedInput(['forward'], ['dodge'], [], 0) : undefined));
    expect(h.events('perfectDodge')).toHaveLength(1);
    expect(bossHits(h)).toHaveLength(0);
  });

  it('thrust: baited into the wall (near-limit), the player rolls aside → wall stun', () => {
    const h = H({ bossPos: { x: 8, y: 0, z: -7.5 }, player: { x: 8, y: 0, z: -14.64 } });
    toPhase(h, 2);
    h.boss.debugStartAttack('thrust', h.ctx());
    const press = steps(thrust.telegraph) - 1;
    expect(press * DT).toBeGreaterThanOrEqual(REACTION);
    const states = new Set<string>();
    h.step(steps(thrust.telegraph + thrust.dashTime + 0.2), (i) => {
      states.add(h.boss.currentState());
      return i === press ? scriptedInput(['right'], ['dodge'], [], yawToward(h.player.pos, h.boss.pos)) : undefined;
    });
    expect(states.has('stun')).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
  });

  it(`anti-air: escaped ${kind === 'real' ? 'by a real air dash' : 'by air-dash kinematics (StubPlayer has no air dash)'}`, () => {
    const h = H({ player: { x: 2.5, y: 2.5, z: 5 }, solids: [crate] });
    toPhase(h, 2);
    h.boss.debugStartAttack('upSlash', h.ctx());
    const jump = steps(REACTION);
    const dash = jump + 4;
    const away = Math.PI / 2; // camera yaw: forward = +X, away from him
    h.step(steps(upSlash.telegraph + upSlash.active) + 3, (i) => {
      if (i === jump) return scriptedInput(['forward', 'jump'], ['jump'], [], away);
      if (kind === 'real') return i === dash ? scriptedInput(['forward'], ['dodge'], [], away) : scriptedInput(i > jump && h.player.vel.y > 0 ? ['forward', 'jump'] : ['forward'], [], [], away);
      if (i >= dash && i < dash + steps(MOVE.airDashTime)) {
        h.player.vel.x = MOVE.airDashSpeed;
        h.player.vel.z = 0;
        h.player.vel.y = 0;
      }
      return scriptedInput(['forward'], [], [], away);
    });
    if (kind === 'real') expect(h.events('dodge').some((e) => e.air)).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });

  it('chained sweep (phase 2): both sweeps jumped in a row', () => {
    const h = H({ player: { x: 0, y: 0, z: 2 } });
    toPhase(h, 2);
    let chained = false;
    for (let attempt = 0; attempt < 12 && !chained; attempt++) {
      h.player.pos.x = 0;
      h.player.pos.z = 2;
      h.boss.debugStartAttack('sweep', h.ctx());
      const before = h.events('enemyTelegraph').length;
      // Space with ≤ 0.2 s of wind-up left (for the chained one: on landing, ≥ 0.3 s after its telegraph)
      const run = jumpAt(h, () => {
        const v = h.boss.view();
        const t = h.events('enemyTelegraph');
        return v.anim === 'windup' && t[t.length - 1].duration * (1 - v.animProgress) <= 0.2;
      });
      for (let n = 0; n < 600 && (n < 5 || h.boss.currentState() !== 'approach'); n++) h.step(1, () => run(n));
      chained = h.events('enemyTelegraph').slice(before).some((e) => Math.abs(e.duration - sweep.chainTelegraph) < 1e-9);
    }
    expect(chained).toBe(true);
    expect(bossHits(h)).toHaveLength(0);
    expect(h.player.hp()).toBe(PLAYER.maxHp);
  });
});
