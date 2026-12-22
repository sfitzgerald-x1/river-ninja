// HEALTH (user: "Yes, no regen during fights" · "healing over time should be very slow, as to encourage killing
// stealthily for health"): regeneration only while no enemy is engaged, REWARD.regen.delay unhurt AND unengaged, then a
// pip per REWARD.regen.interval; plain checkpoints never heal; restore() / respawn() / heal() as stated.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor, Awareness, Checkpoint, Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { Shogun } from '../boss/shogun';
import { createCombatKit } from '../combat/kit';
import { PLAYER } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { HEALTH_RULES } from './player';
import { inp, rig } from './testkit';

const KEEP = { ...HEALTH_RULES };
// (hearts by waiting are OFF in the game, REWARD.regenByWaiting: these rows keep the mechanism itself right)
beforeEach(() => { HEALTH_RULES.regenByWaiting = true; });
afterEach(() => Object.assign(HEALTH_RULES, KEEP));

/** A hostile that only reports an awareness (a stand-in for an enemy / a boss in its fight). */
class Watcher {
  readonly id = 4401;
  readonly kind = 'enemy';
  readonly faction = 'enemy' as const;
  aware: Awareness = 'unaware';
  living = true;
  pos: Vec3 = { x: 0, y: 0, z: 30 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  alive() {
    return this.living;
  }
  awareness() {
    return this.aware;
  }
  bounds() {
    return box3(-0.3, 0, 29.7, 0.3, 1.8, 30.3);
  }
  update() {}
  view() {
    return { id: this.id, kind: 'enemy', pos: this.pos, vel: this.vel, yaw: 0, anim: 'idle', animTime: 0, hitFlash: 0, alive: true } as never;
  }
  receiveHit() {
    return { applied: false, damage: 0, killed: false };
  }
}
const lvl = (cps: Checkpoint[] = []) => (l: Level) => {
  flatLevel([])(l);
  l.checkpoints = cps;
};
function setup(hp: number, o: { watcher?: boolean; cps?: Checkpoint[]; at?: Vec3 } = {}) {
  const r = rig(o.at ?? { x: 0, y: 0, z: 0 }, { settle: 0, combat: createCombatKit().combat, level: lvl(o.cps) } as never);
  const w = new Watcher();
  if (o.watcher) r.sim.add(w as unknown as Actor);
  const h = (r.p as unknown as { health: { hp: number; sinceHit: number } }).health;
  h.hp = hp;
  h.sinceHit = 0; // (just hurt)
  return { r, w, h };
}
const T = (s: number) => Math.round(s * 60);
/** The tick a pip lands `s` seconds after the hit: main's arithmetic counts the tick that completes the delay toward the
 *  interval too, so every pip lands ONE tick (1/60 s) before the round number. */
const P = (s: number) => T(s) - 1;
/** The tick (from now) at which hp first reaches `hp`, or −1. */
function tickOf(r: ReturnType<typeof rig>, hp: number, max: number, each?: (t: number) => void) {
  for (let t = 1; t <= max; t++) {
    each?.(t);
    r.step({});
    if (r.p.hp() >= hp) return t;
  }
  return -1;
}

describe('HEALTH: regeneration', () => {
  it('unengaged and unhurt from 1 pip: the first pip at 15 + 60 s, full at 255 s (to the tick)', () => {
    const { r } = setup(1);
    const first = tickOf(r, 2, T(80));
    expect(first).toBe(P(HEALTH_RULES.regenDelay + HEALTH_RULES.regenInterval));
    const full = tickOf(r, PLAYER.maxHp, T(200));
    expect(first + full).toBe(P(HEALTH_RULES.regenDelay + (PLAYER.maxHp - 1) * HEALTH_RULES.regenInterval));
    expect(first + full).toBe(P(255));
  });
  it('an enemy turning suspicious at t = 70 s (≥ 15 s quiet, 55 s into the interval): no pip until 15 + 60 s after it stands down', () => {
    const { r, w } = setup(1, { watcher: true });
    r.run(T(70), {});
    expect(r.p.hp()).toBe(1);
    w.aware = 'suspicious';
    r.run(T(30), {});
    expect(r.p.hp()).toBe(1); // (nothing banked: 55 s of interval were not collected on the tick the fight ended)
    w.aware = 'unaware';
    const t = tickOf(r, 2, T(90));
    expect(t).toBe(P(15 + 60));
  });
  it('a hit restarts both the delay and the interval', () => {
    const { r, h } = setup(2);
    r.run(T(70), {});
    h.hp = 1;
    h.sinceHit = 0;
    const t = tickOf(r, 2, T(90));
    expect(t).toBe(P(15 + 60));
  });
  for (const aware of ['alert', 'searching'] as Awareness[])
    it(`an ordinary hostile reporting '${aware}' within 60 m (a squad fight) for 120 s: 0 pips`, () => {
      const { r, w } = setup(1, { watcher: true });
      w.aware = aware;
      r.run(T(120), {});
      expect(r.p.hp()).toBe(1);
    });
  it('a DEAD hostile does not count (its awareness is ignored)', () => {
    const { r, w } = setup(1, { watcher: true });
    w.aware = 'alert';
    w.living = false;
    expect(tickOf(r, 2, T(80))).toBe(P(75));
  });
});

describe('HEALTH: checkpoints, restore, respawn, heal', () => {
  it('a damaged player walking through eight plain checkpoints: 0 heals, each id once', () => {
    const cps = Array.from({ length: 8 }, (_, i) => ({ id: 20 + i, pos: { x: 0, y: 0, z: 4 + i * 4 } }));
    const { r } = setup(2, { cps });
    r.until(() => r.p.pos.z >= 34, { yaw: 0, down: ['forward'] }, 900);
    r.run(10, {});
    expect(r.p.hp()).toBe(2);
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toEqual(cps.map((c) => c.id));
  });
  it('restore() (a bell): full at once, even while engaged', () => {
    const { r, w } = setup(1, { watcher: true });
    w.aware = 'alert';
    r.p.restore?.(r.sim.context(inp({}), 1 / 60));
    expect(r.p.hp()).toBe(PLAYER.maxHp);
  });
  it('heal(pips) — the seam combat heals through (finishers, stealth kills, the bleeding boss): clamps at max, works while engaged, restarts nothing', () => {
    const { r, w, h } = setup(1, { watcher: true });
    w.aware = 'alert';
    r.run(T(5), {});
    const since = h.sinceHit;
    expect(r.p.heal(2)).toBe(2);
    expect(r.p.hp()).toBe(3);
    expect(h.sinceHit).toBe(since);
    expect(r.p.heal(9)).toBe(PLAYER.maxHp - 3);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    expect(r.p.heal(1)).toBe(0);
  });
  it('respawn(): full HP, and the regen clocks start fresh', () => {
    const { r } = setup(1);
    r.p.respawn({ x: 0, y: 0, z: 0 }, r.sim.context(inp({}), 1 / 60));
    expect(r.p.hp()).toBe(PLAYER.maxHp);
  });
});

describe('HEALTH: the change is exactly the keys', () => {
  it("with regenOnlyUnengaged false and main's numbers (8 s / 4 s), the regen trace is main's — engaged or not", () => {
    Object.assign(HEALTH_RULES, { regenOnlyUnengaged: false, regenDelay: PLAYER.regenDelay, regenInterval: PLAYER.regenInterval });
    for (const watching of [false, true]) {
      const { r, w } = setup(1, { watcher: watching });
      w.aware = 'alert';
      const ticks: number[] = [];
      for (let hp = 2; hp <= PLAYER.maxHp; hp++) ticks.push(tickOf(r, hp, T(30)));
      // main's regen, verbatim (sinceHit and regenT accumulated tick by tick, the same float arithmetic)
      const ref: number[] = [];
      let sinceHit = 0;
      let regenT = 0;
      let hpRef = 1;
      let last = 0;
      for (let t = 1; hpRef < PLAYER.maxHp && t < T(60); t++) {
        sinceHit += 1 / 60;
        if (sinceHit < PLAYER.regenDelay) {
          regenT = 0;
          continue;
        }
        regenT += 1 / 60;
        if (regenT >= PLAYER.regenInterval - 1e-9) {
          regenT -= PLAYER.regenInterval;
          hpRef++;
          ref.push(t - last);
          last = t;
        }
      }
      expect(ticks).toEqual(ref);
    }
  });
});

describe('HEALTH.1: a boss counts by its fight state, not by its awareness (review B4)', () => {
  for (const how of ['dormant', 'escaped'] as const)
    it(`the real Shogun, ${how}: regeneration runs (full from 1 pip) — also while it waits 'alert' at its post`, () => {
      const r = rig({ x: 0, y: 0, z: how === 'dormant' ? 300 : 9 }, {
        settle: 1,
        level: (l: Level) => {
          flatLevel([])(l);
          l.bounds = box3(-40, -10, -30, 40, 50, 360);
          l.terrain = terrainFromFn(-40, -30, 2, 41, 196, () => 0);
        },
      } as never);
      const b = new Shogun({ id: 50, kind: 'shogun', groupId: 10, pos: { x: 0, y: 0, z: 0 }, yaw: 0 } as never, null);
      r.sim.add(b as unknown as Actor);
      r.step({});
      const ctx = r.sim.context(inp({}), 1 / 60);
      if (how === 'escaped') {
        b.notice(ctx, r.p.pos, 'group');
        expect(b.bossInfo().engaged).toBe(true);
        r.p.teleport({ x: 0, y: 0, z: 300 }, ctx);
      }
      const h = (r.p as unknown as { health: { hp: number; sinceHit: number } }).health;
      h.hp = 1;
      h.sinceHit = 0;
      let disengagedAt = how === 'dormant' ? 0 : -1;
      let full = -1;
      for (let t = 1; t <= 22_000 && full < 0; t++) {
        r.step({});
        if (disengagedAt < 0 && !b.bossInfo().engaged) disengagedAt = t;
        if (r.p.hp() >= PLAYER.maxHp) full = t;
      }
      expect(disengagedAt, 'the boss stood down').toBeGreaterThanOrEqual(0);
      expect(full, 'full again').toBeGreaterThan(0);
      // (15 s unengaged + 4 pips × 60 s after it stood down — one tick early, as every regen trace)
      expect(full - disengagedAt).toBeLessThanOrEqual(T(15 + 4 * 60) + 1);
      if (how === 'escaped') expect(b.awareness()).not.toBe('unaware'); // (it does wait 'alert' — and no longer counts)
    }, 120_000);
});

describe('HEALTH.1: an ordinary hostile counts only within REWARD.regen.engageRadius (60 m)', () => {
  for (const [d, runs] of [[61, true], [59, false]] as const)
    it(`an 'alert' hostile ${d} m away: regeneration ${runs ? 'runs' : 'does not run'}`, () => {
      const { r, w } = setup(1, { watcher: true });
      w.aware = 'alert';
      w.pos = { x: 0, y: 0, z: d };
      const t = tickOf(r, 2, T(90));
      if (runs) expect(t).toBe(P(75));
      else expect(t).toBe(-1);
    });
});

/** A stand-in BOSS (isBossActor: an enemy with notice() and bossInfo()), engaged or not, 20 m away. */
class BossStub extends Watcher {
  readonly id2 = 4402;
  engaged = false;
  pos: Vec3 = { x: 0, y: 0, z: 20 };
  notice() {}
  bossInfo() {
    return { name: 'stub', fortId: 1, engaged: this.engaged, phase: 1 as const };
  }
  bounds() {
    return box3(-0.3, 0, 19.7, 0.3, 1.8, 20.3);
  }
}
describe('HEALTH3 (user: "Let slow regeneration run during boss fights"): regenSuppressed', () => {
  function bossFight(engaged: boolean, escortAware: Awareness) {
    const { r, w } = setup(3, { watcher: true });
    w.aware = escortAware; // the escort beside him (30 m)
    const b = new BossStub();
    (b as unknown as { id: number }).id = 4402;
    b.engaged = engaged;
    r.sim.add(b as unknown as Actor);
    return { r, w, b };
  }
  it('a boss ENGAGED with him at 3 of 5 pips, unhurt, an alert escort beside him: the first pip at 15 + 60 s, then one per 60 s', () => {
    const { r } = bossFight(true, 'alert');
    const first = tickOf(r, 4, T(80));
    expect(first).toBe(P(75));
    const second = tickOf(r, 5, T(70));
    expect(first + second).toBe(P(135));
  });
  it('the boss NOT engaged and the escort alert: no pip (an ordinary fight)', () => {
    const { r } = bossFight(false, 'alert');
    r.run(T(150), {});
    expect(r.p.hp()).toBe(3);
  });
  it('in the boss fight, a hit at any time restarts the 15 s (and the interval)', () => {
    const { r } = bossFight(true, 'alert');
    const h = (r.p as unknown as { health: { sinceHit: number } }).health;
    r.run(T(70), {}); // 70 s in: 55 s into the interval
    h.sinceHit = 0; // a hit
    const t = tickOf(r, 4, T(90));
    expect(t).toBe(P(75));
  });
});
