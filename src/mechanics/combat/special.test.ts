// C3 — SPRINT ATTACK and SLIDE ATTACK (plan §11.7, COMBAT.sprintAttack / slideAttack) on the real player + motor.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { poiseOf } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { COMBAT, MOVE } from '../shared/tuning';
import { DEPTH } from './depth';
import { CUE_SLIDE, CUE_SPRINT, SLIDE_ANIM, SLIDE_HIT, SPRINT_ANIM, SPRINT_HIT } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const speed = (w: Arena) => Math.hypot(w.p.vel.x, w.p.vel.z);
const RUN: Action[] = ['forward', 'sprint'];

/** Sprint forward for `t` seconds (from rest at the spawn). */
const sprintFor = (w: Arena, t: number) => {
  w.step(w.input(RUN), stepAt(t));
};
/** Sprint, then slide (sneak pressed at speed); returns once the motor is sliding for `t` s. */
const slideFor = (w: Arena, t: number) => {
  sprintFor(w, 1.0);
  w.step(w.input([...RUN, 'sneak'], ['sneak']));
  let n = 0;
  while ((w.m.mode !== 'slide' || w.m.modeTime < t) && n++ < 60) w.step(w.input(['forward', 'sneak']));
  expect(w.m.mode).toBe('slide');
};

describe('SPRINT ATTACK (real player)', () => {
  useDepth(ALL_ON);
  const S = COMBAT.sprintAttack;

  it('after ≥ minSprint of sprinting: anim sprintAttack, ONE front-loaded step of `travel` along the heading, then planted; it ends the sprint', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    sprintFor(w, 1.0);
    expect(w.m.sprinting).toBe(true);
    w.clear();
    const z0 = w.p.pos.z;
    w.step(w.input(RUN, ['attack']));
    expect(w.directives[0].anim?.anim).toBe(SPRINT_ANIM);
    const sw = w.events('swipe')[0] as { kind?: string; radius: number; arc: number; comboIndex: number };
    expect(sw).toMatchObject({ kind: 'sprint', radius: S.radius, comboIndex: 0 });
    expect(sw.arc).toBeCloseTo((S.arcDeg * Math.PI) / 180, 6);
    w.step(w.input(RUN, [], ['attack']), stepAt(S.startup + S.active) - 1);
    expect(Math.abs(w.p.pos.z - z0 - S.travel)).toBeLessThanOrEqual(0.2);
    // planted through the recovery, the sprint capped (the directive holds the body to run speed and below)
    for (let k = 0; k < stepAt(S.recovery) - 2; k++) {
      w.step(w.input(RUN));
      expect(w.kit.combat.phase()).toBe('swipe');
      expect(speed(w)).toBeLessThanOrEqual(0.05);
      expect(w.directives.at(-1)!.maxSpeed).toBeLessThanOrEqual(MOVE.runSpeed);
    }
  });

  it('with a target ahead: the lunge stops at strike distance; the hit is sprintSlash (12, poise 14, not heavy) pushing along the HEADING', () => {
    // the dummy sits 0.8 m to the side of the line: a radial push would go sideways, the heading push goes forward
    const w = makeArena(real, AT(-20, -30), 0, [dummy(50, AT(-19.2, -19.5), { hp: 999 })]);
    w.settle();
    sprintFor(w, 0.6);
    const zPress = w.p.pos.z;
    expect(w.ds[0].pos.z - zPress).toBeLessThan(S.travel + COMBAT.strikeDistance + 2);
    w.step(w.input(RUN, ['attack']));
    w.step(w.input(RUN, [], ['attack']), 30);
    const h = w.events('hit').find((e) => e.targetId === 50)!;
    expect(h).toBeDefined();
    expect(h).toMatchObject({ kind: SPRINT_HIT, heavy: false });
    expect(h.damage).toBeCloseTo(S.damage, 6);
    expect(poiseOf(w.ds[0].log.at(-1)!)).toBeCloseTo(S.poise, 6);
    expect(h.dir.z).toBeGreaterThan(0.95); // along the heading (+Z)
  });

  it('never chains into the combo or is timed: a press in its recovery becomes swipe 1 only after it; no swipeWindow', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    sprintFor(w, 1.0);
    w.clear();
    w.step(w.input(RUN, ['attack']));
    w.step(w.input(RUN, [], ['attack']));
    const total = S.startup + S.active + S.recovery + DEPTH.whiffRecoverExtra; // (at air: a whiff)
    w.step(emptyInput(), stepAt(total) - 6);
    w.tap('attack'); // buffered in the recovery
    expect(w.directives.at(-1)!.anim?.anim).toBe(SPRINT_ANIM);
    w.step(emptyInput(), 10);
    const sw = w.events('swipe') as { comboIndex: number; rhythm?: string; kind?: string }[];
    expect(sw.map((x) => x.kind ?? 'swipe')).toEqual(['sprint', 'swipe']);
    expect(sw[1]).toMatchObject({ comboIndex: 0, rhythm: 'normal' });
    expect(w.log.filter((e) => (e[0] as string) === 'swipeWindow').length).toBeLessThanOrEqual(1); // only swipe 1's own
  });

  it('a sprint shorter than minSprint is not a sprint attack (forward with nothing ahead: the V2 thrust)', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    sprintFor(w, S.minSprint - 0.15);
    w.clear();
    w.step(w.input(RUN, ['attack']));
    expect(w.directives[0].anim?.anim).not.toBe(SPRINT_ANIM);
    expect(w.directives[0].anim?.anim).toBe('lunge');
  });

  it('a miss pays the whiff costs: + whiffRecoverExtra and the dodge lock', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    sprintFor(w, 1.0);
    w.clear();
    w.step(w.input(RUN, ['attack']));
    w.step(emptyInput(), 60);
    const steps = w.directives.filter((d) => d.anim?.anim === SPRINT_ANIM).length;
    expect(steps).toBeGreaterThanOrEqual(stepAt(S.startup + S.active + S.recovery + DEPTH.whiffRecoverExtra) - 1);
    const lockFrom = stepAt(S.startup + S.active);
    expect(w.directives.slice(lockFrom, lockFrom + stepAt(DEPTH.whiffDodgeLock) - 1).every((d) => d.allowDodge === false)).toBe(true);
  });

  it('cue: sprintAttack once the sprint has lasted minSprint', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    w.step(w.input(RUN), 3);
    expect(cues(w)).not.toContain(CUE_SPRINT);
    sprintFor(w, 0.6);
    expect(cues(w)).toContain(CUE_SPRINT);
  });
});

describe('SLIDE ATTACK (real player)', () => {
  useDepth(ALL_ON);
  const S = COMBAT.slideAttack;

  it('in a real slide: anim slideAttack; the slide carries the body for `carry`, then it plants; the motor is not interrupted', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    slideFor(w, S.minSlideTime);
    w.clear();
    w.step(w.input(['forward', 'sneak'], ['attack']));
    expect(w.directives[0].anim?.anim).toBe(SLIDE_ANIM);
    expect(w.directives[0].allowDodge).toBe(false); // committed through the active frames
    const carry = S.carry * (S.startup + S.active);
    w.step(w.input(['forward', 'sneak'], [], ['attack']), stepAt(carry) + 1);
    expect(speed(w)).toBeLessThanOrEqual(0.05);
    let n = 0;
    while (w.kit.combat.phase() === 'swipe' && n++ < 60) {
      w.step(w.input(['forward', 'sneak']));
      if (w.kit.combat.phase() === 'swipe') expect(speed(w)).toBeLessThanOrEqual(0.05);
    }
    expect(n).toBeGreaterThan(stepAt(S.recovery) - 4); // ran its whole recovery: never interrupted
    expect(w.m.mode).not.toBe('slide');
    const d = w.directives.filter((x) => x.anim?.anim === SLIDE_ANIM);
    expect(d.slice(0, stepAt(S.startup + S.active) - 1).every((x) => x.allowDodge === false)).toBe(true);
  });

  it('the leg cut: legSweep (8, poise 25, knockback 2, not heavy) on a body at the player\'s level; one per slide; not on one standing a crate higher', () => {
    for (const high of [false, true]) {
      // a real slide first (the dummy waits far away), then the dummy — on the ground or on a 1 m crate — is set 2.6 m
      // ahead of the sliding player
      const w = makeArena(real, AT(-20, -30), 0, [dummy(50, AT(-30, 20), { hp: 999 })]);
      w.settle();
      slideFor(w, S.minSlideTime);
      const zAhead = w.p.pos.z + 2.6;
      if (high) w.sim.physics.addSolid(wall(9980, -21, 0, zAhead - 1, -19, 1, zAhead + 1));
      w.ds[0].pos = { x: -20, y: high ? 1 : 0, z: zAhead };
      w.clear();
      w.step(w.input(['forward', 'sneak'], ['attack']));
      w.step(w.input(['forward', 'sneak'], [], ['attack']), 20);
      const hits = w.events('hit').filter((e) => e.targetId === 50);
      if (high) {
        expect(hits).toHaveLength(0);
        continue;
      }
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ kind: SLIDE_HIT, heavy: false });
      expect(hits[0].damage).toBeCloseTo(S.damage, 6);
      expect(poiseOf(w.ds[0].log.at(-1)!)).toBeCloseTo(S.poise, 6);
      // a second press in the same slide does nothing new
      expect(w.events('swipe').filter((x) => (x as { kind?: string }).kind === 'slide')).toHaveLength(1);
    }
  });

  it('cue: slideAttack during a real slide (not before minSlideTime)', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    slideFor(w, S.minSlideTime);
    expect(cues(w)).toContain(CUE_SLIDE);
  });
});

describe('R5 S3: the sprint attack and the dodge', () => {
  useDepth(ALL_ON);
  const S = COMBAT.sprintAttack;
  it('no dodge at any point of it (tick 5, tick 7, in its recovery); a miss runs the full recovery + whiff costs, a hit the shorter recoveryHit', () => {
    for (const tick of [5, 7, 12]) {
      const w = makeArena(real, AT(-20, -30), 0);
      w.settle();
      sprintFor(w, 1.0);
      w.step(w.input(RUN, ['attack']));
      w.step(emptyInput(), tick - 1);
      w.step(w.input(['back'], ['dodge']));
      expect(w.m.mode, `dodge at tick ${tick}`).not.toBe('dodge');
    }
    const length = (hit: boolean) => {
      const w = makeArena(real, AT(-20, -30), 0, hit ? [dummy(50, AT(-20, -24.5), { hp: 999 })] : []);
      w.settle();
      sprintFor(w, hit ? 0.35 : 1.0);
      w.step(w.input(RUN, ['attack']));
      let n = 1;
      while (w.kit.combat.phase() === 'swipe' && n++ < 120) w.step();
      if (hit) expect(w.events('hit').some((h) => h.targetId === 50)).toBe(true);
      return n * FIXED_DT;
    };
    expect(length(false)).toBeCloseTo(S.startup + S.active + S.recovery + DEPTH.whiffRecoverExtra, 1);
    expect(length(true)).toBeCloseTo(S.startup + S.active + S.recoveryHit, 1);
  });
});
