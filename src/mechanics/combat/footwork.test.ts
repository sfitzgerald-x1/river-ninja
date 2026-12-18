// FOOT PLANT (DEPTH.footPlant; user feedback: "when you are attacking or charging up an attack, the character can slide
// on his feet towards the enemy, almost like you are on ice"). On the REAL player + motor: every attack's forward travel
// is one front-loaded step — ≥ 95 % of it inside the first stepFrac of start-up + active — and then the body is planted
// (horizontal speed ≤ 0.2 m/s) until the attack's animation ends; charging moves only by the player's own input.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { clamp } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { HitInfo, SimContext } from '../../core/contract';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { TrainingDummy, type DummyOptions } from '../shared/testing/stubs';
import { TACTICS } from '../enemies/tactics';
import { COMBAT, MOVE } from '../shared/tuning';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { DEPTH, swipeTiming, type SwipeRhythm } from './depth';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
const TAN20 = Math.tan((20 * Math.PI) / 180);
type Ground = 'flat' | 'uphill' | 'downhill';
type Arena = ReturnType<typeof makeArena<ReturnType<typeof real>>>;

/** The player on flat ground, or on a 20° slope facing up or down it (yaw 0 = +Z; the slope rises toward +Z). */
function arena(ground: Ground, dummies: Parameters<typeof makeArena>[3] = []): Arena {
  const slope = ground !== 'flat';
  return makeArena(real, AT(-20, 0), ground === 'downhill' ? Math.PI : 0, dummies, (l) => {
    if (slope) l.terrain = terrainFromFn(-80, -40, 2, 81, 141, (_x, z) => TAN20 * clamp(z, -30, 30));
  });
}

const flat = (w: Arena) => ({ x: w.p.pos.x, z: w.p.pos.z });
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * One attack's horizontal track: positions from the step before the press (index 0) through `n` steps. `stepEnd` =
 * index of the step at which the front-loaded step must be complete; checks ≥ 95 % of the travel by then and ≤ 0.2 m/s
 * afterwards until `end` (exclusive).
 */
function checkCurve(track: { x: number; z: number }[], stepEnd: number, end: number, label: string): { travel: number } {
  const total = dist(track[0], track[end]);
  const byStep = dist(track[0], track[stepEnd]);
  expect(total, `${label}: it steps`).toBeGreaterThan(0.05);
  expect(byStep / total, `${label}: ≥ 95 % of the travel inside stepFrac`).toBeGreaterThanOrEqual(0.95);
  for (let k = stepEnd + 1; k <= end; k++) {
    const v = dist(track[k - 1], track[k]) / FIXED_DT;
    expect(v, `${label}: planted at step ${k}`).toBeLessThanOrEqual(0.2);
  }
  return { travel: total };
}

/** Index (in a track whose index 0 is the step before the press) at which a swipe pressed as `rhythm` must have stepped. */
const swipeStepEnd = (index: number, rhythm: SwipeRhythm) => {
  const t = swipeTiming(COMBAT.swipes[index], rhythm);
  const frac = rhythm === 'riposte' ? DEPTH.stepFrac.riposte : DEPTH.stepFrac.swipe[index];
  return stepAt(frac * (t.startup + t.active));
};

describe('FOOT PLANT: one front-loaded step per attack, then planted (real player)', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true, footPlant: true });

  /** Step until combat is idle (or `max`), recording the horizontal position each step. */
  const runToIdle = (w: Arena, track: { x: number; z: number }[], max = 90) => {
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < max) {
      w.step();
      track.push(flat(w));
    }
  };

  for (const ground of ['flat', 'uphill', 'downhill'] as Ground[]) {
    it(`${ground}: a timed 3-hit combo (swipes 1 / 2 / 3), each a step then planted until the next press / the end`, () => {
      const w = arena(ground);
      w.settle(30);
      expect(w.m.grounded).toBe(true);
      w.clear();
      const presses: number[] = [];
      const track = [flat(w)];
      const press = () => {
        presses.push(track.length - 1);
        w.step(w.input([], ['attack']));
        track.push(flat(w));
        w.step(w.input([], [], ['attack']));
        track.push(flat(w));
      };
      press();
      for (let k = 1; k < 3; k++) {
        // press one step after the timed window opens (the `swipeWindow` event)
        const seen = w.events('swipeWindow').length;
        let n = 0;
        while (w.events('swipeWindow').length === seen && n++ < 60) {
          w.step();
          track.push(flat(w));
        }
        w.step();
        track.push(flat(w));
        press();
      }
      runToIdle(w, track);
      const swipes = w.events('swipe');
      expect(swipes.map((s) => s.comboIndex)).toEqual([0, 1, 2]);
      expect(swipes.map((s) => s.rhythm)).toEqual(['normal', 'timed', 'timed']);
      for (let k = 0; k < 3; k++) {
        const from = presses[k];
        const end = k < 2 ? presses[k + 1] : track.length - 1;
        const seg = track.slice(from);
        checkCurve(seg, swipeStepEnd(k, swipes[k].rhythm), end - from, `${ground} swipe ${k + 1}`);
      }
    });
  }

  it('after a sprint entry: the attack (a SPRINT ATTACK, C3) is one front-loaded step that replaces the run (no glide), then planted', () => {
    const w = arena('flat');
    w.settle();
    for (let k = 0; k < 50; k++) w.step(w.input(['forward', 'sprint']));
    expect(Math.hypot(w.p.vel.x, w.p.vel.z)).toBeGreaterThan(MOVE.runSpeed);
    const track = [flat(w)];
    w.step(w.input(['forward', 'sprint'], ['attack']));
    track.push(flat(w));
    w.step(w.input(['forward', 'sprint'], [], ['attack']));
    track.push(flat(w));
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 90) {
      w.step(w.input(['forward', 'sprint']));
      track.push(flat(w));
    }
    // the swipe's last step is planted too (index = the last step combat still ran the swipe)
    const S = COMBAT.sprintAttack;
    expect(w.directives.some((d) => (d.anim?.anim as string | undefined) === 'sprintAttack')).toBe(true);
    checkCurve(track, stepAt(DEPTH.stepFrac.sprint * (S.startup + S.active)), track.length - 2, 'sprint entry');
  });

  it('with a target: the step stops at strike distance and the feet stay planted while the hit lands', () => {
    const w = arena('flat', [dummy(50, AT(-20, 3.0))]);
    w.settle();
    const track = [flat(w)];
    w.step(w.input([], ['attack']));
    track.push(flat(w));
    w.step(w.input([], [], ['attack']));
    track.push(flat(w));
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 90) {
      w.step();
      track.push(flat(w));
    }
    expect(w.events('hit')).toHaveLength(1);
    checkCurve(track, swipeStepEnd(0, 'normal'), track.length - 2, 'targeted swipe');
  });

  it('the riposte dash is one step too', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 7.2))]);
    w.settle();
    w.step(w.input(['forward'], ['dodge']));
    w.step(emptyInput(), 3);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
    expect(w.events('perfectDodge')).toHaveLength(1);
    w.step(emptyInput(), 2);
    w.clear();
    // (the press is buffered until the roll allows it: measure from the step the riposte starts)
    const track = [flat(w)];
    let start = -1;
    const step = (i = emptyInput()) => {
      w.step(i);
      if (start < 0 && w.events('swipe').length) start = track.length - 1;
      track.push(flat(w));
    };
    step(w.input([], ['attack']));
    step(w.input([], [], ['attack']));
    let n = 0;
    while ((start < 0 || w.kit.combat.phase() !== 'idle') && n++ < 90) step();
    expect(w.events('swipe')[0].rhythm).toBe('riposte');
    expect(w.events('hit').length).toBeGreaterThan(0);
    checkCurve(track.slice(start), swipeStepEnd(0, 'riposte'), track.length - 2 - start, 'riposte');
  });

  for (const ground of ['flat', 'uphill', 'downhill'] as Ground[]) {
    it(`${ground}: the charge spin's drive is one step inside stepFrac of its active frames, then planted`, () => {
      const w = arena(ground);
      w.settle(30);
      w.step(w.input([], ['attack']));
      w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) + 2);
      expect(w.kit.combat.phase()).toBe('windup');
      const track = [flat(w)];
      w.step(w.input([], [], ['attack']));
      track.push(flat(w));
      expect(w.kit.combat.phase()).toBe('spin');
      let n = 0;
      while (w.kit.combat.phase() !== 'idle' && n++ < 90) {
        w.step();
        track.push(flat(w));
      }
      // the release step is the spin's first step (index 1 = after it)
      const stepEnd = stepAt(DEPTH.stepFrac.spin * COMBAT.spin.active);
      checkCurve(track.slice(0), stepEnd, track.length - 2, `${ground} spin`);
    });
  }
});

describe('CHARGE STEP: while holding the charge the body only steps slowly, by the stick (real player)', () => {
  useDepth({ footPlant: true });
  const STEP = COMBAT.chargeMoveSpeed;
  const speed = (w: Arena) => Math.hypot(w.p.vel.x, w.p.vel.z);

  /** Press attack, keep it held with `down` until the wind-up starts; returns the arena in the first wind-up step. */
  const toWindup = (w: Arena, down: Action[] = []) => {
    w.step(w.input(down, ['attack']));
    let n = 0;
    while (w.kit.combat.phase() !== 'windup' && n++ < 60) w.step(w.input(['attack', ...down]));
    expect(w.kit.combat.phase()).toBe('windup');
  };

  it('2 s of charging with no input moves the feet < 0.05 m (and a target 3 m away is not approached)', () => {
    for (const withTarget of [false, true]) {
      const w = arena('flat', withTarget ? [dummy(50, AT(-20, 3.0))] : []);
      w.settle();
      toWindup(w);
      const p0 = flat(w);
      w.step(w.input(['attack']), 120);
      expect(w.kit.combat.phase()).toBe('windup');
      expect(dist(p0, flat(w)), `target ${withTarget}`).toBeLessThan(0.05);
    }
  });

  for (const ground of ['flat', 'uphill', 'downhill'] as Ground[]) {
    it(`${ground}: stick held → ${STEP} m/s within 0.08 s, held ± 0.1; released → ≤ 0.05 m/s within 0.08 s`, () => {
      const w = arena(ground);
      w.settle(30);
      toWindup(w);
      const frames: number[] = [];
      for (let k = 0; k < stepAt(0.08); k++) {
        w.step(w.input(['attack', 'forward']));
        frames.push(speed(w));
      }
      expect(frames.at(-1)!, ground).toBeGreaterThan(STEP - 0.1);
      for (let k = 0; k < 60; k++) {
        w.step(w.input(['attack', 'forward']));
        expect(Math.abs(speed(w) - STEP), `${ground} step ${k}`).toBeLessThanOrEqual(0.1);
      }
      w.step(w.input(['attack']), stepAt(0.08));
      expect(speed(w), ground).toBeLessThanOrEqual(0.05);
      expect(w.kit.combat.phase()).toBe('windup');
    });
  }

  it('a stick flip (forward → back → left) never overshoots the step speed', () => {
    const w = arena('flat');
    w.settle();
    toWindup(w);
    let top = 0;
    for (const dir of ['forward', 'back', 'left', 'right', 'forward'] as Action[]) {
      for (let k = 0; k < 20; k++) {
        w.step(w.input(['attack', dir]));
        top = Math.max(top, speed(w));
      }
    }
    expect(top).toBeLessThanOrEqual(STEP + 1e-6);
  });

  it('a 5 s hold at full charge: still charging, stepping at the step speed, charge 1, anim chargeWindup — no auto-release', () => {
    const w = arena('flat');
    w.settle();
    toWindup(w);
    w.step(w.input(['attack', 'forward']), stepAt(5));
    expect(w.kit.combat.phase()).toBe('windup');
    expect(Math.abs(speed(w) - STEP)).toBeLessThanOrEqual(0.1);
    const d = w.directives.at(-1)!;
    expect(d.anim).toMatchObject({ anim: 'chargeWindup', charge: 1 });
    expect((w.p.view() as { charge?: number }).charge).toBe(1);
    expect(w.events('chargeRelease')).toHaveLength(0);
  });

  it('facing: the body keeps facing the camera while stepping back or sideways (no turn toward the stick)', () => {
    const w = arena('flat');
    w.settle();
    w.setCamera(0.8);
    toWindup(w);
    for (const dir of ['back', 'left', 'right'] as Action[]) {
      w.step(w.input(['attack', dir]), 40);
      expect(Math.abs(Math.atan2(Math.sin(w.p.yaw - 0.8), Math.cos(w.p.yaw - 0.8))), dir).toBeLessThan(0.05);
    }
  });

  it('carried speed (a sprint, or a roll then an immediate re-charge) is at or below the step speed within 0.15 s', () => {
    for (const held of [[], ['forward']] as Action[][]) {
      const w = arena('flat');
      w.settle();
      toWindup(w, held);
      w.p.vel.z = MOVE.sprintSpeed; // momentum carried into the charge
      w.step(w.input(['attack', ...held]), stepAt(0.15));
      expect(speed(w), `held ${held.join()}`).toBeLessThanOrEqual((held.length ? STEP : 0) + 0.05);
      for (let k = 0; k < 30; k++) {
        w.step(w.input(['attack', ...held]));
        expect(speed(w)).toBeLessThanOrEqual(STEP + 1e-6);
      }
    }
    // roll, then attack held as soon as the roll allows it
    const r = arena('flat');
    r.settle();
    r.step(r.input(['forward'], ['dodge']));
    let n = 0;
    while (r.m.mode === 'dodge' && n++ < 60) r.step(r.input(n >= 12 ? ['forward', 'attack'] : ['forward'], n === 12 ? ['attack'] : []));
    n = 0;
    while (r.kit.combat.phase() !== 'windup' && n++ < 60) r.step(r.input(['attack', 'forward']));
    expect(r.kit.combat.phase()).toBe('windup');
    r.step(r.input(['attack', 'forward']), stepAt(0.15));
    expect(speed(r)).toBeLessThanOrEqual(STEP + 0.05);
  });
});

/**
 * A dummy that back-steps like the enemies' blades (TACTICS.backstep*): a surviving swipe hit makes it hop `hop` m
 * straight away from the attacker over backstepTime (the hop replaces the knockback), then not again for
 * backstepCooldown.
 */
class BackstepDummy extends TrainingDummy {
  private hopT = 0;
  private hopDir = { x: 0, z: 0 };
  private cooldown = 0;
  constructor(
    o: DummyOptions,
    private hop: number,
  ) {
    super(o);
  }
  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const r = super.receiveHit(hit, ctx);
    if (r.applied && !r.killed && hit.kind === 'swipe' && this.cooldown <= 0) {
      const dx = this.pos.x - hit.pos.x;
      const dz = this.pos.z - hit.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      this.hopDir = { x: dx / l, z: dz / l };
      this.hopT = TACTICS.backstepTime;
      this.cooldown = TACTICS.backstepCooldown;
      this.vel.x = 0;
      this.vel.z = 0;
    }
    return r;
  }
  override update(ctx: SimContext): void {
    super.update(ctx);
    this.cooldown = Math.max(0, this.cooldown - ctx.dt);
    if (this.hopT > 0) {
      const dt = Math.min(ctx.dt, this.hopT);
      this.hopT -= dt;
      const v = this.hop / TACTICS.backstepTime;
      this.pos.x += this.hopDir.x * v * dt;
      this.pos.z += this.hopDir.z * v * dt;
      this.vel.x = 0;
      this.vel.z = 0;
    }
  }
}

describe('RHYTHM never connects worse than mashing (back-stepping dummy, real player)', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true, footPlant: true });

  /** Swipes of a 3-press combo that hit the dummy: presses timed (one step into each window) or every 10 frames. */
  const combo = (start: number, fwd: boolean, hop: number, timed: boolean): number => {
    const w = makeArena(real, AT(-20, 0), 0);
    const d = new BackstepDummy(dummy(50, AT(-20, start)), hop);
    w.sim.add(d);
    w.settle();
    w.clear();
    const down: Action[] = fwd ? ['forward'] : [];
    const press = () => {
      w.step(w.input(down, ['attack']));
      w.step(w.input(down, [], ['attack']));
    };
    press();
    for (let k = 1; k < 3; k++) {
      if (timed) {
        const seen = w.events('swipeWindow').length;
        let n = 0;
        while (w.events('swipeWindow').length === seen && n++ < 60) w.step(w.input(down));
        w.step(w.input(down));
      } else w.step(w.input(down), 8); // presses 10 frames apart
      press();
    }
    w.step(w.input(down), 40);
    const swipes = w.events('swipe');
    expect(swipes.map((x) => x.rhythm)).toEqual(timed ? ['normal', 'timed', 'timed'] : ['normal', 'mash', 'mash']);
    return w.events('hit').filter((h) => h.targetId === 50).length;
  };

  for (const hop of [TACTICS.backstepDistIsolated, TACTICS.backstepDistSupported]) {
    it(`hop ${hop} m: over starts 1.3–3.1 m with and without forward held, timed presses land at least as many swipes as mashed ones`, () => {
      let timed = 0;
      let mashed = 0;
      for (const start of [1.3, 1.9, 2.5, 3.1])
        for (const fwd of [false, true]) {
          timed += combo(start, fwd, hop, true);
          mashed += combo(start, fwd, hop, false);
        }
      console.log(`[back-step ${hop} m] swipes landed: timed ${timed} / 24, mashed ${mashed} / 24`);
      expect(timed).toBeGreaterThanOrEqual(mashed);
      expect(timed).toBeGreaterThan(0);
    });
  }
});

/** A dummy that never moves (hits land, no knockback slide): "a stationary target". */
class PinnedDummy extends TrainingDummy {
  private home: { x: number; y: number; z: number } | null = null;
  override update(ctx: SimContext): void {
    super.update(ctx);
    if (!this.home) this.home = { ...this.pos };
    this.pos.x = this.home.x;
    this.pos.z = this.home.z;
    this.vel.x = 0;
    this.vel.z = 0;
  }
}

describe('FOOTWORK (plan §11.8): fewer, decisive steps — no step in reach, one capped lunge out of it, a short free step (real player)', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true, footPlant: true });
  const gapTo = (w: Arena, d: TrainingDummy) => Math.hypot(d.pos.x - w.p.pos.x, d.pos.z - w.p.pos.z) - 0.7;
  /** Press attack one step into each timed window (or at once for the first). */
  const timedPress = (w: Arena) => {
    if (w.events('swipe').length) {
      const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
      let n = 0;
      while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
      w.step();
    }
    w.tap('attack');
  };

  it('in reach (strike distance + stepSkipGap): none of the three combo steps moves the feet; a whole combo on a stationary dummy at 1.5 m moves < 0.1 m', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const d = new PinnedDummy(dummy(50, AT(-20, 1.5), { hp: 9999 }));
    w.sim.add(d);
    w.settle();
    const p0 = flat(w);
    const windows = () => w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    for (let k = 0; k < 3; k++) {
      const before = flat(w);
      const seen = windows();
      w.tap('attack');
      // until this swipe's timed window opens (the last one: 20 steps), then the next press goes in it
      let n = 0;
      while (windows() === seen && n++ < (k < 2 ? 60 : 20)) w.step();
      if (k < 2) w.step();
      expect(dist(before, flat(w)), `swipe ${k + 1}`).toBeLessThan(0.02);
    }
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
    expect(w.events('swipe').map((s) => s.comboIndex)).toEqual([0, 1, 2]);
    expect(w.events('hit').filter((h) => h.targetId === 50)).toHaveLength(3);
    expect(dist(p0, flat(w))).toBeLessThan(0.1);
    const plants = w.directives.filter((x) => x.anim?.anim === 'swipe').map((x) => x.anim!.plantAt);
    expect(plants.every((v) => v === 0)).toBe(true); // planted from frame 0
  });

  it('out of reach: ONE lunge ending at strike distance ± 0.15 m (swipe 1), and at most swipeLungeMax (swipe 2 from too far)', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const d = new PinnedDummy(dummy(50, AT(-20, 0.7 + COMBAT.strikeDistance + COMBAT.stepSkipGap + 0.9), { hp: 9999 }));
    w.sim.add(d);
    w.settle();
    const z0 = w.p.pos.z;
    w.tap('attack');
    w.step(emptyInput(), 25);
    expect(w.events('hit').filter((h) => h.targetId === 50)).toHaveLength(1);
    expect(Math.abs(gapTo(w, d) - COMBAT.strikeDistance)).toBeLessThanOrEqual(0.15);
    expect(w.p.pos.z - z0).toBeLessThanOrEqual(COMBAT.swipeLungeMax[0] + 1e-6);
    // swipe 2 at a target needing more than its cap: it steps exactly the cap
    const v = makeArena(real, AT(-20, 0), 0);
    v.settle();
    v.tap('attack'); // swipe 1 at air (no target in reach yet)
    const far = new PinnedDummy(dummy(51, AT(-20, 0), { hp: 9999 }));
    let n = 0;
    while (!v.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) v.step();
    // place it after swipe 1 planted: beyond swipe 2's cap but inside the soft-target range
    far.pos = { x: -20, y: 0, z: v.p.pos.z + 0.7 + COMBAT.strikeDistance + COMBAT.swipeLungeMax[1] + 0.25 };
    v.sim.add(far);
    v.step();
    const z1 = v.p.pos.z;
    v.tap('attack');
    v.step(emptyInput(), 25);
    expect(v.events('swipe')[1].comboIndex).toBe(1);
    expect(v.p.pos.z - z1).toBeGreaterThan(COMBAT.swipeLungeMax[1] - 0.1);
    expect(v.p.pos.z - z1).toBeLessThanOrEqual(COMBAT.swipeLungeMax[1] + 1e-6);
  });

  it('no target: the three combo steps move swipeStepFree[i] ± 0.1 m each', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    const moved: number[] = [];
    for (let k = 0; k < 3; k++) {
      const before = flat(w);
      timedPress(w);
      let n = 0;
      while (w.kit.combat.phase() === 'swipe' && (w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 30) w.step();
      w.step(emptyInput(), 2);
      moved.push(dist(before, flat(w)));
    }
    expect(w.events('swipe').map((s) => s.comboIndex)).toEqual([0, 1, 2]);
    for (let k = 0; k < 3; k++) expect(Math.abs(moved[k] - COMBAT.swipeStepFree[k]), `swipe ${k + 1}: ${moved[k]}`).toBeLessThanOrEqual(0.1);
  });

  it('locked and running with no action: full run speed, the body faces where it runs', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 8))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.step(w.input(['right']), 50);
    expect(Math.hypot(w.p.vel.x, w.p.vel.z)).toBeGreaterThan(MOVE.runSpeed - 0.3);
    expect(Math.abs(Math.atan2(Math.sin(w.p.yaw + Math.PI / 2), Math.cos(w.p.yaw + Math.PI / 2)))).toBeLessThan(0.2);
  });
});
