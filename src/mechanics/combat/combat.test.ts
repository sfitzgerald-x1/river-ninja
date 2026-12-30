import { AutoAim } from './autoAim';
import { AUTO } from './autoTarget';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { forwardFromYaw, type Vec3 } from '../../core/math';
import { makeHit, poiseOf, type MechanicsHitInfo } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { deg, swipePlaneNormal } from '../shared/hitbox';
import { chestOf } from '../shared/targeting';
import { findAssassinationTarget } from '../shared/perception';
import { StubPlayer, type DummyOptions } from '../shared/testing/stubs';
import { COMBAT, MOVE, STEALTH } from '../shared/tuning';
import { createCombatKit } from './kit';
import { STRIKE_PROGRESS } from './playerCombat';
import { canThrowIn, type MotorDirective, type MotorView } from '../shared/player';
import { LOCK_SWITCH_MARGIN } from './lockOn';
import { createPlayer } from '../player';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';
import { DEPTH, stepVelocity, swipeTiming, type SwipeRhythm } from './depth';
import { createShuriken } from './shuriken';

/** Flat meadow arena with the StubPlayer (pure combat-logic tests; seam tests run both players in seam.test.ts). */
const arena = (spawn: Vec3 = AT(-20, 0), yaw = 0, dummies: DummyOptions[] = []) => makeArena((o) => new StubPlayer(o), spawn, yaw, dummies);

/** The stick at 0.4 (below STROKES.dirDeflection): a plain swipe steered by the stick, never a directional light. */
const lightStick = <T extends { move: { x: number; y: number } }>(i: T): T => {
  i.move = { x: i.move.x * 0.4, y: i.move.y * 0.4 };
  return i;
};

afterEach(() => { AUTO.on = true; });

describe('shadow swipe', () => {
  it('a tap is one swipe; the hit lands only in active frames, once per target, through deliverHit', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    w.clear();
    const hpAt: number[] = [];
    w.step(w.input([], ['attack']));
    hpAt.push(w.ds[0].hp());
    w.step(w.input([], [], ['attack']));
    hpAt.push(w.ds[0].hp());
    for (let i = 0; i < 30; i++) {
      w.step();
      hpAt.push(w.ds[0].hp());
    }
    expect(w.events('swipe')).toHaveLength(1);
    // startup untouched, the hit on the first active frame
    const first = stepAt(COMBAT.swipes[0].startup);
    expect(hpAt.slice(0, first)).toEqual(Array(first).fill(100));
    expect(hpAt[first]).toBe(90);
    expect(hpAt[hpAt.length - 1]).toBe(90);
    const hits = w.events('hit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: 'swipe', damage: 10, targetId: 50, heavy: false });
    expect(w.events('timeScale')).toHaveLength(1);
    expect(w.events('shake').length).toBeGreaterThan(0);
    expect(poiseOf(w.ds[0].log[0])).toBe(COMBAT.swipes[0].poise);
  });


  it('a 30 HP dummy dies on the third hit with 30 applied; an armoured dummy takes half', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 30 }), dummy(51, AT(-14, 1.8), { kind: 'shogun', hp: 320, damageTakenMul: 0.5 })]);
    w.settle();
    for (let i = 0; i < 3; i++) {
      w.tap('attack');
      w.step(emptyInput(), 8);
    }
    w.step(emptyInput(), 30);
    const hits = w.events('hit').filter((h) => h.targetId === 50);
    expect(hits).toHaveLength(3);
    expect(hits.reduce((s, h) => s + h.damage, 0)).toBe(30);
    expect(hits[2].killed).toBe(true);
    expect(w.ds[0].alive()).toBe(false);
    // armour: walk to the shogun dummy and swipe once
    w.p.pos.x = -14;
    w.p.pos.z = -0.2;
    w.step(emptyInput(), 5);
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 20);
    expect(w.events('hit')[0]).toMatchObject({ targetId: 51, damage: 5 });
    expect(w.ds[1].hp()).toBe(315);
  });

  it('swipe events carry the bisector dir, arc and planeNormal (mirrored facing)', () => {
    const w = arena(AT(-20, 0), -Math.PI / 2); // faces -X
    w.settle();
    w.clear();
    w.tap('attack');
    const e = w.events('swipe')[0];
    expect(e.dir.x).toBeCloseTo(-1, 5);
    expect(e.dir.z).toBeCloseTo(0, 5);
    expect(e.arc).toBeCloseTo(deg(COMBAT.swipes[0].arcDeg));
    expect(e.radius).toBe(COMBAT.swipes[0].radius);
    const n = swipePlaneNormal(e.dir, COMBAT.swipes[0].tiltDeg);
    expect(e.planeNormal.x).toBeCloseTo(n.x);
    expect(e.planeNormal.y).toBeCloseTo(n.y);
    expect(e.planeNormal.z).toBeCloseTo(n.z);
    expect(e).toMatchObject({ comboIndex: 0, air: false, ownerId: w.p.id });
    expect(e.pos.y).toBeCloseTo(w.p.center().y, 1);
  });

  it('soft target: with the camera 40° off the swipe still turns to and hits the nearby dummy', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    w.setCamera(deg(40));
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 10);
    expect(w.events('hit')).toHaveLength(1);
    expect(w.events('swipe')[0].dir.z).toBeCloseTo(1, 2);
    expect(w.p.yaw).toBeCloseTo(0, 2);
  });

  it('soft target: of two dummies the one along the CAMERA look is chosen, whatever the stick holds (§11.10a)', () => {
    // the camera looks toward world −X (yaw −π/2); the stick (light, below dirDeflection) points at the other dummy
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8)), dummy(51, AT(-21.8, 0))]);
    w.settle();
    w.clear();
    w.setCamera(-Math.PI / 2);
    const look = <T,>(i: T): T => i;
    // (with camera yaw −π/2, a stick 'left' points along world +Z, at dummy 50)
    w.step(look(lightStick(w.input(['left'], ['attack']))));
    w.step(look(lightStick(w.input(['left'], [], ['attack']))));
    w.step(look(lightStick(w.input(['left']))), 8);
    expect(w.events('swipe')[0].dir.x).toBeCloseTo(-1, 2);
    expect(w.events('hit')[0].targetId).toBe(51);
  });

  it('the step closes in but stops at strike distance', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2.6))]);
    w.settle();
    const z0 = w.p.pos.z;
    w.tap('attack');
    w.step(emptyInput(), 20);
    const gap = 2.6 - w.p.pos.z - 0.7; // vs. where the dummy stood (the hit knocks it back)
    // FOOT PLANT: the step is front-loaded and stops at strike distance — never past it — and then the feet stay put
    const s0 = COMBAT.swipes[0];
    expect(w.p.pos.z - z0).toBeGreaterThan(0.3);
    expect(gap).toBeGreaterThanOrEqual(COMBAT.strikeDistance - 0.02);
    expect(gap).toBeLessThan(COMBAT.strikeDistance + 0.1);
    expect(w.events('hit')).toHaveLength(1); // closed in and landed
    // no target: the first step of the short free step (swipeStepFree) along the camera forward
    const v = arena(AT(-20, 0), 0);
    v.settle();
    v.step(v.input([], ['attack']));
    const lungeTime = s0.startup + s0.active;
    expect(v.p.vel.z).toBeCloseTo(stepVelocity(COMBAT.swipeStepFree[0], DEPTH.stepFrac.swipe[0] * lungeTime, 0, FIXED_DT), 5);
  });

  it('a swipe pressed while running at a dummy 3 m away closes in and lands', () => {
    const w = arena(AT(-20, -6), 0, [dummy(50, AT(-20, 3.5))]);
    w.settle();
    let n = 0;
    while (w.p.pos.z < 0.5 && n++ < 120) w.step(w.input(['forward']));
    w.step(w.input(['forward'], ['attack']));
    w.step(w.input(['forward'], [], ['attack']));
    w.step(w.input(['forward']), 10);
    expect(w.events('hit')).toHaveLength(1);
  });

  it('directive per phase (a swipe at AIR — a whiff): one-shots only on the first step, rooting, turn lock, noise while active, the whiff lock', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 40);
    const d = w.directives;
    const s0 = COMBAT.swipes[0];
    const act = stepAt(s0.startup);
    const rec = stepAt(s0.startup + s0.active);
    const lockEnd = stepAt(s0.startup + s0.active + DEPTH.whiffDodgeLock);
    const total = s0.startup + s0.active + s0.recovery + DEPTH.whiffRecoverExtra; // nothing hit: the longer recovery
    const end = stepAt(total);
    expect(d[0]).toMatchObject({ snapYaw: 0, moveScale: COMBAT.swipeMoveScale, allowTurn: false, allowDodge: true, allowJump: false });
    expect(d[0].anim).toMatchObject({ anim: 'swipe', comboIndex: 0 });
    for (const x of d.slice(1)) expect(x.snapYaw).toBeUndefined();
    // FOOT PLANT: one front-loaded step (moving velocities inside stepFrac of startup + active), then planted (an explicit
    // zero) through the active frames and the whole recovery; nothing once the swipe is over
    const stepEnd = stepAt(DEPTH.stepFrac.swipe[0] * (s0.startup + s0.active));
    const speed = (x: (typeof d)[number]) => Math.hypot(x.setVelXZ!.x, x.setVelXZ!.z);
    expect(d.slice(0, stepEnd).every((x) => x.setVelXZ !== undefined && speed(x) > 0)).toBe(true);
    expect(d.slice(stepEnd, end).every((x) => x.setVelXZ !== undefined && speed(x) === 0)).toBe(true);
    expect(d[end].setVelXZ).toBeUndefined();
    expect(d[act - 1].noise).toBeUndefined();
    expect(d[act].noise).toBe(STEALTH.noiseAttack);
    expect(d[rec].noise).toBeUndefined();
    expect(d[rec]).toMatchObject({ allowParkour: true }); // recovery
    // a whiff: no dodge and no jump for the first whiffDodgeLock of its recovery; dodge allowed before and after
    expect(d.slice(0, rec).every((x) => x.allowDodge === true)).toBe(true);
    expect(d.slice(rec, lockEnd).every((x) => x.allowDodge === false && x.allowJump === false)).toBe(true);
    expect(d[lockEnd].allowDodge).toBe(true);
    // a jump may cancel the ground swipe from the chain point on (like the dodge), never inside the active frames —
    // and, on a whiff, not inside its lock
    const jumpFrom = Math.max(stepAt(Math.max(COMBAT.comboChainFrom, s0.startup + s0.active)), lockEnd);
    expect(d.slice(0, jumpFrom).every((x) => x.allowJump === false)).toBe(true);
    expect(d[jumpFrom].allowJump).toBe(true);
    // progress runs on the swipe's original length up to contact, then maps the (whiff-lengthened) recovery to 1:
    // monotonic, never rewinding (review S4)
    expect(d[0].anim!.progress).toBe(0);
    const base = s0.startup + s0.active + s0.recovery;
    expect(d[rec - 1].anim!.progress).toBeCloseTo(((rec - 1) * FIXED_DT) / base, 5);
    const prog = d.slice(0, end).map((x) => x.anim!.progress);
    for (let k = 1; k < prog.length; k++) expect(prog[k]).toBeGreaterThanOrEqual(prog[k - 1]);
    expect(d[end - 1].anim!.progress).toBeGreaterThan(0.9);
    expect(d[end].anim).toBeUndefined(); // done
    expect(d[end].moveScale).toBe(1);
  });

  it('a dodge during the recovery of a swipe that CONNECTED interrupts it (a hit keeps today\'s cancels)', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    w.tap('attack');
    w.step(emptyInput(), stepAt(COMBAT.swipes[0].startup + COMBAT.swipes[0].active) + 1); // recovery
    expect(w.kit.combat.phase()).toBe('swipe');
    w.step(w.input([], ['dodge']));
    expect(w.p.mode).toBe('dodge');
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.p.view().anim).toBe('dodge');
  });

  it('air swipe: gravity 0.5 while active, pogo on a hit, two per airtime', () => {
    const w = arena(AT(-20, 0, 1.0), 0, [dummy(50, AT(-20, 1.5))]);
    w.step(); // airborne
    expect(w.p.grounded).toBe(false);
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 6);
    const e = w.events('swipe')[0];
    expect(e).toMatchObject({ air: true });
    expect(w.events('hit')).toHaveLength(1);
    const pogo = w.directives.filter((d) => d.setVelY !== undefined);
    expect(pogo).toHaveLength(1);
    expect(pogo[0].setVelY).toBe(COMBAT.airSwipe.pogoVy);
    expect(w.directives[0].anim?.anim).toBe('airSwipe');
    expect(w.directives[stepAt(COMBAT.airSwipe.startup)].gravityScale).toBe(COMBAT.airSwipe.gravityScale);
    const airTotal = COMBAT.airSwipe.startup + COMBAT.airSwipe.active + COMBAT.airSwipe.recovery;
    expect(w.directives[6].anim!.progress).toBeCloseTo((6 * FIXED_DT) / airTotal, 5);

    // two per airtime: finish both air swipes, then a third press while still airborne and idle does nothing. His airtime comes
    // from the swipes themselves: each one hits and bounces him back up, so without the limit he could stay up on one enemy
    // for ever (he never has the drop attack's 2.5 m of air under him, so every press is an air swipe)
    const thirdPress = () => {
      const t = arena(AT(-20, 0, 1.6), 0, [dummy(50, AT(-20, 1.5), { hp: 9999 })]);
      t.step();
      for (let k = 0; k < 2; k++) {
        t.tap('attack');
        let n = 0;
        while (t.kit.combat.phase() !== 'idle' && n++ < 60) t.step();
      }
      expect(t.events('swipe')).toHaveLength(2);
      expect(t.events('hit')).toHaveLength(2);
      expect(t.p.grounded).toBe(false);
      expect(t.kit.combat.phase()).toBe('idle');
      t.tap('attack');
      t.step(emptyInput(), 3);
      expect(t.p.grounded).toBe(false);
      return t;
    };
    const v = thirdPress();
    expect(v.kit.combat.phase()).toBe('idle');
    expect(v.events('swipe')).toHaveLength(2);
    // (the control: with the limit at three the same third press is a swipe, so it is the limit that stops it)
    const limit = COMBAT.airSwipe as { perAirtime: number };
    const two = limit.perAirtime;
    expect(two).toBe(2);
    limit.perAirtime = 3;
    try {
      expect(thirdPress().events('swipe')).toHaveLength(3);
    } finally {
      limit.perAirtime = two;
    }
    // landing restores them
    let n = 0;
    while (!v.p.grounded && n++ < 200) v.step();
    v.step(emptyInput(), 2);
    v.step(v.input([], [], []), 1);
    v.p.vel.y = 6; // hop: airborne again
    v.step();
    expect(v.p.grounded).toBe(false);
    v.tap('attack');
    expect(v.events('swipe')).toHaveLength(3);
  });

  it('walls block melee: neither swipe nor spin hits a dummy behind the shaft wall', () => {
    const w = arena(AT(-45.4, 74), Math.PI / 2, [dummy(50, AT(-43.6, 74))]);
    w.settle();
    w.tap('attack');
    w.step(emptyInput(), 20);
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 60);
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 30);
    expect(w.events('chargeRelease')).toHaveLength(1);
    expect(w.events('hit')).toHaveLength(0);
    expect(w.ds[0].hp()).toBe(100);
  });
});

describe('circular charge attack', () => {
  it('hold 1.0 s + release = spin at charge 1: 30 damage (three light swings), heavy, full radius', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2.6), { hp: 200 })]);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 59);
    expect(w.kit.combat.phase()).toBe('windup');
    expect(w.kit.combat.hud().charge).toBeCloseTo((59 / 60 - COMBAT.chargeHold) / (COMBAT.chargeFull - COMBAT.chargeHold), 5);
    expect(w.events('chargeStart')).toHaveLength(1);
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 40);
    const rel = w.events('chargeRelease');
    expect(rel).toHaveLength(1);
    expect(rel[0].charge).toBeCloseTo(1, 5);
    expect(rel[0].radius).toBeCloseTo(COMBAT.spin.radiusMax, 5);
    const spin = w.events('hit').filter((h) => h.kind === 'spin');
    expect(spin).toHaveLength(1);
    expect(spin[0]).toMatchObject({ damage: 30, heavy: true });
    expect(poiseOf(w.ds[0].log.find((h) => h.kind === 'spin')!)).toBeCloseTo(COMBAT.spin.poiseMax);
    expect(w.kit.combat.hud().charge).toBe(0);
  });

  it('windup and spin directives', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 30);
    w.clear();
    w.step(w.input(['attack']));
    // the charge pose's slow step: one speed in any direction, facing the camera (no lock here)
    expect(w.directives[0]).toMatchObject({ moveScale: 1, maxSpeed: COMBAT.chargeMoveSpeed, allowParkour: false, faceYaw: 0 });
    expect(w.directives[0].anim?.anim).toBe('chargeWindup');
    expect(w.directives[0].anim!.charge).toBeCloseTo(w.kit.combat.hud().charge, 5);
    expect(w.directives[0].anim!.progress).toBe(w.directives[0].anim!.charge);
    expect(w.directives[0].anim!.charge).toBeCloseTo((31 * FIXED_DT - COMBAT.chargeHold) / (COMBAT.chargeFull - COMBAT.chargeHold), 4);
    w.clear();
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 30);
    const d = w.directives;
    const sp = COMBAT.spin;
    const rec = stepAt(sp.active);
    const cancel = stepAt(sp.active + sp.cancelFrom);
    expect(d[0].snapYaw).toBeDefined();
    expect(d[0]).toMatchObject({ gravityScale: sp.gravityScale, allowDodge: false, allowJump: false });
    expect(d[0].setVelXZ).toBeDefined();
    expect(d[1].snapYaw).toBeUndefined();
    // FOOT PLANT: the spin's drive is one front-loaded step inside stepFrac of its active frames, then planted (zero)
    const stepEnd = stepAt(DEPTH.stepFrac.spin * sp.active);
    expect(Math.hypot(d[stepEnd - 1].setVelXZ!.x, d[stepEnd - 1].setVelXZ!.z)).toBeGreaterThan(0);
    expect(d.slice(stepEnd, stepAt(sp.active + sp.recovery)).every((x) => x.setVelXZ?.x === 0 && x.setVelXZ?.z === 0)).toBe(true);
    expect(d[cancel - 1].allowDodge).toBe(false);
    expect(d[cancel].allowDodge).toBe(true); // cancellable from cancelFrom into recovery
    expect(d[0].anim).toMatchObject({ anim: 'chargeSpin', progress: 0 });
    expect(d[rec].anim!.progress).toBeCloseTo((rec * FIXED_DT) / (sp.active + sp.recovery), 5);
  });

  it('a release at 0.2 s is just the swipe', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 12);
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 60);
    expect(w.events('swipe')).toHaveLength(1);
    expect(w.events('chargeStart')).toHaveLength(0);
    expect(w.events('chargeRelease')).toHaveLength(0);
  });

  it("interrupt('hurt') clears the charge", () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 5))]);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 40);
    expect(w.kit.combat.hud().charge).toBeGreaterThan(0);
    w.p.receiveHit(makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 1, knockback: 3 }), w.sim.context(emptyInput(), FIXED_DT));
    expect(w.kit.combat.hud().charge).toBe(0);
    expect(w.kit.combat.phase()).toBe('idle');
    w.step(w.input(['attack']), 40);
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 20);
    expect(w.events('chargeRelease')).toHaveLength(0);
  });
});

describe('lock-on', () => {
  it('picks the screen-centre enemy (targetId; faceYaw only around attacks), retargets on death, drops beyond range', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 10)), dummy(51, AT(-16, 8))]);
    w.settle();
    w.clear();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.events('lockOn')).toEqual([{ targetId: 50 }]);
    w.step();
    expect(w.directives[1].targetId).toBe(50);
    expect(w.directives[1].faceYaw).toBeUndefined(); // no action: the lock does not turn the body (plan §11.8)
    expect(w.p.view().targetId).toBe(50);
    const hl = w.kit.combat.hud().lockOn!;
    expect(hl.z).toBeCloseTo(chestOf(w.ds[0]).z, 5);
    // kill the target → jump to the other one within lockRetargetRange
    w.ds[0].health.damage(999);
    w.step();
    expect(w.events('lockOn').at(-1)).toEqual({ targetId: 51 });
    // beyond lockBreakRange → unlock
    w.ds[1].pos.z = w.p.pos.z + COMBAT.lockBreakRange + 5;
    w.step();
    expect(w.events('lockOn').at(-1)).toEqual({ targetId: null });
    expect(w.kit.combat.hud().lockOn).toBeNull();
    expect(w.directives.at(-1)!.faceYaw).toBeUndefined();
  });

  it('un-agro white ninja (class phantom) is never given away by Q lock, reticle, lockOn cue, auto-aim, melee auto-target, or 5 m approach prompt until alert — real hits & <= 2.2 m rear assassination still work, and falling back asleep releases the lock', () => {
    const aimLevel = (w: ReturnType<typeof makeArena>, pressed: Action[] = [], held: Action[] = []) => {
      const inp = w.input(held, pressed);
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.cameraPos = { x: w.p.pos.x, y: w.p.pos.y + 1.5, z: w.p.pos.z - 3 };
      return inp;
    };
    const w = makeArena((o) => createPlayer(o), AT(-20, -2.5), 0, [dummy(80, AT(-20, 4), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    const ph = w.ds[0];
    const ownView = ph.view.bind(ph);
    let inAmbush = true;
    let huntAsleep = false;
    let curAw: 'unaware' | 'suspicious' | 'alert' = 'unaware';
    ph.view = () => ({ ...ownView(), ninjaClass: 'phantom' });
    ph.awareness = () => curAw;
    Object.assign(ph, {
      inAmbush: () => inAmbush,
      hunter: true,
      huntRole: () => (huntAsleep ? 'asleep' : 'attack'),
      notice: () => {},
      openToApproach: () => ph.alive() && curAw !== 'alert',
    });

    w.settle();
    w.step(aimLevel(w, ['lock']));
    expect(w.kit.combat.lock.target).toBeNull();
    expect(w.kit.combat.hud().throwTarget).toBeNull();
    expect(w.kit.combat.hud().fireTarget).toBeUndefined();
    expect(w.kit.combat.hud().affordances).not.toContain('lockOn');
    expect(w.kit.combat.autoAim.target).toBeNull();

    let earlyPrompt = false;
    let closePrompt = false;
    for (let k = 0; k < 60; k++) {
      w.step(aimLevel(w, [], ['forward']));
      const d = Math.hypot(ph.pos.x - w.p.pos.x, ph.pos.z - w.p.pos.z);
      if (d > COMBAT.assassinBehindRange + 0.15 && w.kit.combat.hud().prompt === 'Assassinate') earlyPrompt = true;
      if (d <= COMBAT.assassinBehindRange && w.kit.combat.hud().prompt === 'Assassinate') {
        closePrompt = true;
        break;
      }
    }
    expect(earlyPrompt, 'no prompt further off than 2.2 m').toBe(false);
    expect(closePrompt, 'close-range assassination still works if spotted by eye').toBe(true);

    const s2 = makeArena((o) => createPlayer(o), AT(-20, -2.5), 0, [dummy(81, AT(-20, 2.5), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    const ph2 = s2.ds[0];
    const v2 = ph2.view.bind(ph2);
    ph2.view = () => ({ ...v2(), ninjaClass: 'phantom' });
    s2.settle();
    expect(s2.kit.combat.hud().throwTarget).toBeNull();
    s2.step(aimLevel(s2, ['throw']));
    s2.step(aimLevel(s2), 35);
    expect(ph2.log.length, 'direct shuriken still hits physically').toBeGreaterThan(0);

    const m = makeArena((o) => createPlayer(o), AT(-20, 0), 0, [dummy(82, AT(-20, -1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    const ph3 = m.ds[0];
    const v3 = ph3.view.bind(ph3);
    ph3.view = () => ({ ...v3(), ninjaClass: 'phantom' });
    m.settle();
    m.step(m.input([], ['attack']));
    m.step(emptyInput(), 12);
    expect(m.events('assassinate')).toHaveLength(0);
    expect(ph3.log.length, 'rear unaware phantom was not auto-targeted by forward swing').toBe(0);

    inAmbush = false;
    curAw = 'alert';
    w.p.pos.x = -20;
    w.p.pos.z = -2.5;
    w.p.vel.x = 0;
    w.p.vel.z = 0;
    w.step(aimLevel(w), 4);
    expect(w.kit.combat.hud().throwTarget).not.toBeNull();
    expect(w.kit.combat.hud().affordances).toContain('lockOn');
    w.step(aimLevel(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(80);
    huntAsleep = true;
    curAw = 'unaware';
    w.step(aimLevel(w), 2);
    expect(w.kit.combat.lock.target).toBeNull();
    expect(w.kit.combat.hud().throwTarget).toBeNull();
    expect(w.kit.combat.hud().affordances).not.toContain('lockOn');
  });

  it('watch-guard openRail: lock-on, AutoAim.intended(), and throw/Fire reticles look through it; maple-hall rail and plain walls still block', () => {
    const run = (tag: string, openRail?: true) => {
      const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 8), { awareness: 'alert', yaw: Math.PI, hp: 50 })]);
      w.kit.combat.grantAbility('fire');
      const rail = wall(9100, -24, 0, 3.9, -16, 3.0, 4.1);
      rail.tag = tag;
      if (openRail) rail.openRail = true;
      w.sim.physics.setDynamicSolids([rail]);
      w.settle();
      const inp = w.input([]);
      inp.aimDir = { x: 0, y: 0, z: 1 };
      inp.cameraPos = { x: -20, y: 1.5, z: -3 };
      w.step(inp, 3);
      const lockCue = w.kit.combat.hud().affordances.includes('lockOn');
      const lockPress = w.input([], ['lock']);
      lockPress.aimDir = { x: 0, y: 0, z: 1 };
      lockPress.cameraPos = { x: -20, y: 1.5, z: -3 };
      w.step(lockPress);
      w.step(inp, 2);
      const locked = w.kit.combat.lock.target?.id ?? null;
      const ctx = w.sim.context(inp, FIXED_DT);
      // Fresh AutoAim (target === null) so intended() is tested strictly on its own lock sight line
      const intended = new AutoAim().intended(ctx, w.p.motor.center(), w.ds[0])?.id ?? null;
      const reticle = w.kit.combat.hud().throwTarget !== null;
      return { lockCue, locked, intended, reticle };
    };

    expect(run('watch-guard', true), 'watch-guard openRail').toEqual({ lockCue: true, locked: 50, intended: 50, reticle: true });
    expect(run('garden-hall-rail', true), 'maple-hall openRail stays blocked').toEqual({ lockCue: false, locked: null, intended: null, reticle: false });
    expect(run('yard-wall'), 'plain wall stays blocked').toEqual({ lockCue: false, locked: null, intended: null, reticle: false });
  });

  it('watch-guard openRail: an enemy star flies through watch-guard and hits, but still stops on garden-hall-rail and plain walls', () => {
    const throwsHit = (tag: string, openRail?: true) => {
      const w = arena(AT(-20, 0), 0, []);
      const rail = wall(9101, -24, 0, 3.9, -16, 3.0, 4.1);
      rail.tag = tag;
      if (openRail) rail.openRail = true;
      w.sim.physics.setDynamicSolids([rail]);
      w.settle();
      const hp0 = w.p.hp();
      const ctx = w.sim.context(emptyInput(), FIXED_DT);
      const star = w.kit.shuriken(ctx, {
        ownerId: 99,
        faction: 'enemy',
        pos: { x: -20, y: 1.1, z: 8 },
        vel: { x: 0, y: 0, z: -28 },
        damage: 1,
        hitKind: 'enemyShuriken',
      });
      ctx.spawnProjectile(star);
      w.step(emptyInput(), 35);
      return w.p.hp() < hp0;
    };

    expect(throwsHit('watch-guard', true), 'enemy star passes watch-guard openRail').toBe(true);
    expect(throwsHit('garden-hall-rail', true), 'enemy star stops on maple-hall openRail').toBe(false);
    expect(throwsHit('yard-wall'), 'enemy star stops on plain wall').toBe(false);
  });

  it('drops after lockLoseSight without line of sight; Q toggles off; survives hurt, drops on death', () => {
    const w = arena(AT(-42.5, 64), 0, [dummy(50, AT(-42.5, 74))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -42.5, y: 2.5, z: 59 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.ds[0].pos.x = -46; // behind the shaft's west wall
    w.step(emptyInput(), 60);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.step(emptyInput(), 65);
    expect(w.kit.combat.lock.target).toBeNull();
    // toggle on / off
    w.ds[0].pos.x = -42.5;
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.kit.combat.interrupt('hurt');
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.step(i);
    expect(w.kit.combat.lock.target).toBeNull();
    w.step(i);
    w.kit.combat.interrupt('dead');
    expect(w.kit.combat.lock.target).toBeNull();
    w.step();
    expect(w.events('lockOn').at(-1)).toEqual({ targetId: null });
  });
});

describe('shuriken', () => {
  it('ammo decrements, regenerates on schedule, never exceeds max; empty = no throw', () => {
    const MAX = COMBAT.shurikenMax;
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('throw');
    expect(w.kit.combat.hud().shuriken).toBe(MAX - 1);
    const rel = stepAt(COMBAT.throwStartup);
    w.step(emptyInput(), rel - 2);
    expect(w.events('throw')).toHaveLength(0);
    w.step();
    expect(w.events('throw')).toHaveLength(1); // released at throwStartup
    w.step(emptyInput(), 40);
    const d = w.directives;
    const animEnd = stepAt(COMBAT.throwAnimTime);
    // aim is present for the whole throw (from the wind-up), not only after the release
    expect(d[0].anim).toMatchObject({ anim: 'throw', progress: 0 });
    const a0 = d[0].anim!.aim!;
    expect(Math.hypot(a0.x, a0.y, a0.z)).toBeCloseTo(1, 5);
    expect(d.slice(0, stepAt(COMBAT.throwAnimTime)).every((x) => x.anim?.anim === 'throw' && x.anim.aim !== null)).toBe(true);
    expect(w.p.view().aim).toBeNull(); // and cleared once the throw anim is over
    expect(d[rel].anim!.aim).not.toBeNull();
    expect(d[rel].anim!.progress).toBeCloseTo((rel * FIXED_DT) / COMBAT.throwAnimTime, 5);
    expect(d[animEnd - 1].anim?.anim).toBe('throw');
    expect(d[animEnd].anim).toBeUndefined();
    expect(d.every((x) => x.moveScale === 1 && x.setVelXZ === undefined)).toBe(true);
    w.step(emptyInput(), Math.round(COMBAT.shurikenRegen / FIXED_DT) - 2 - rel - 40 - 2);
    expect(w.kit.combat.hud().shuriken).toBe(MAX - 1);
    w.step(emptyInput(), 4);
    expect(w.kit.combat.hud().shuriken).toBe(MAX);
    w.step(emptyInput(), 600);
    expect(w.kit.combat.hud().shuriken).toBe(MAX);
    for (let k = 0; k < MAX + 1; k++) {
      w.tap('throw');
      w.step(emptyInput(), stepAt(COMBAT.throwCooldown));
    }
    expect(w.events('throw')).toHaveLength(1 + MAX); // (the last press found no ammo)
    expect(w.kit.combat.hud().shuriken).toBe(0);
  });

  it('throwing is an overlay: a run keeps its speed', () => {
    const w = arena(AT(-20, -5), 0);
    w.settle();
    w.step(w.input(['forward']), 30);
    const v0 = w.p.vel.z;
    w.step(w.input(['forward'], ['throw']));
    w.step(w.input(['forward']), 10);
    expect(w.events('throw')).toHaveLength(1);
    expect(w.p.vel.z).toBeCloseTo(v0, 3);
  });

  it('hits the nearest body in line (any insertion order), not the one behind it; doubles on an unaware target', () => {
    const w = arena(AT(-20, 0), 0, [dummy(51, AT(-20, 10)), dummy(50, AT(-20, 6), { awareness: 'unaware' })]);
    w.settle();
    const i = w.input([], ['throw']);
    i.cameraPos = { x: -20, y: 2.2, z: -5 };
    w.step(i);
    w.step(emptyInput(), 40);
    const hits = w.events('hit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ targetId: 50, kind: 'shuriken', damage: COMBAT.shurikenDamage * COMBAT.shurikenSneakMul });
    expect(w.ds[0].hp()).toBe(100); // id 51, the far one (inserted first)
    expect(poiseOf(w.ds[1].log[0])).toBe(COMBAT.shurikenPoise);
    expect(w.events('projectileImpact')[0]).toMatchObject({ onEntity: true });
    // alert target: plain damage
    const v = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 6))]);
    v.settle();
    const j = v.input([], ['throw']);
    j.cameraPos = { x: -20, y: 2.2, z: -5 };
    v.step(j);
    v.step(emptyInput(), 40);
    expect(v.events('hit')[0].damage).toBe(COMBAT.shurikenDamage);
  });

  it('sticks in a wall and in the terrain, then disappears after shurikenStuckTime', () => {
    const w = arena(AT(0, 74), 0); // the cliff face is at z 80
    w.settle();
    const i = w.input([], ['throw']);
    i.cameraPos = { x: 0, y: 2.5, z: 69 };
    w.step(i);
    w.step(emptyInput(), 20);
    const imp = w.events('projectileImpact');
    expect(imp).toHaveLength(1);
    expect(imp[0]).toMatchObject({ onEntity: false });
    expect(imp[0].pos.z).toBeCloseTo(80, 1);
    expect(w.sim.projectiles[0].view()).toMatchObject({ stuck: true });
    w.step(emptyInput(), Math.round(COMBAT.shurikenStuckTime / FIXED_DT) + 2);
    expect(w.sim.projectiles).toHaveLength(0);
    // terrain: aim at the ground
    const v = arena(AT(-20, 0), 0);
    v.settle();
    const j = v.input([], ['throw']);
    j.cameraPos = { x: -20, y: 4, z: -5 };
    j.aimDir = { x: 0, y: -0.35, z: 0.94 };
    v.step(j);
    v.step(emptyInput(), 40);
    const t = v.events('projectileImpact');
    expect(t).toHaveLength(1);
    expect(t[0].onEntity).toBe(false);
    expect(t[0].pos.y).toBeLessThan(0.3);
  });

  it('a fast shuriken never tunnels through a body (swept test)', () => {
    const w = arena(AT(-20, -6), 0, [dummy(50, AT(-20, 6))]);
    w.settle();
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    // 120 m/s = 2 m per step: wider than the 0.7 m body
    // the body spans z 5.65..6.35 (5.47..6.53 inflated by the shuriken radius); the first 2 m segment runs 5.0 → 7.0,
    // so neither endpoint is inside the box: only a swept test can see it
    const b = w.ds[0].bounds();
    expect(5.0).toBeLessThan(b.min.z - COMBAT.shurikenRadius);
    expect(5.0 + 120 * FIXED_DT).toBeGreaterThan(b.max.z + COMBAT.shurikenRadius);
    throwShuriken(ctx, createShuriken, { ownerId: 1, faction: 'player', pos: { x: -20, y: 1, z: 5.0 }, vel: { x: 0, y: 0, z: 120 }, damage: 8, hitKind: 'shuriken' });
    w.step();
    expect(w.events('hit')).toHaveLength(1);
  });

  it('aims at the lock target', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-14, 8))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    i.aimDir = { x: 0.55, y: -0.05, z: 0.83 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.tap('throw'); // camera now looks straight ahead
    w.step(emptyInput(), 30);
    expect(w.events('hit')[0]?.targetId).toBe(50);
  });

  it('enemy shurikens are faction-agnostic and get cut by an active swipe', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    // an enemy shuriken hanging in front of the player (slow), registered in the kit
    // (beyond the swipe's front-loaded step, so the player does not walk into it before the blade is out)
    const s = throwShuriken(ctx, w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 2.6 }, vel: { x: 0, y: 0, z: -0.1 }, damage: 1, hitKind: 'enemyShuriken', life: 5 });
    expect(w.kit.projectiles()).toContain(s);
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 6);
    expect(s.alive()).toBe(false);
    expect(w.events('deflect')).toEqual([{ attackerId: w.p.id, targetId: s.id, pos: expect.any(Object) }]);
    expect(w.kit.projectiles()).not.toContain(s);
    // and it would have hit the player (enemyShuriken through deliverHit, no sneak bonus on the player)
    const v = arena(AT(-20, 0), 0);
    v.settle();
    const c2 = v.sim.context(emptyInput(), FIXED_DT);
    throwShuriken(c2, v.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 5 }, vel: { x: 0, y: 0, z: -20 }, damage: 1, hitKind: 'enemyShuriken' });
    v.step(emptyInput(), 30);
    expect(v.events('hit')[0]).toMatchObject({ kind: 'enemyShuriken', damage: 1, targetId: 1 });
  });
});

describe('assassination', () => {
  const behind = (o: Partial<DummyOptions> = {}) => arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30, ...o })]);

  it('from behind works standing or sneaking on an unaware target (C); alert target behind = swipe; emits assassinate before hit', () => {
    const s = behind({ awareness: 'alert' });
    s.settle();
    s.tap('attack');
    s.step(emptyInput(), 10);
    expect(s.events('assassinate')).toHaveLength(0);
    expect(s.events('swipe')).toHaveLength(1);

    const u = behind();
    u.settle();
    expect(u.kit.combat.hud().prompt).toBe('Assassinate');
    u.clear();
    u.tap('attack');
    expect(u.ds[0].alive()).toBe(false);
    expect(u.events('assassinate')).toHaveLength(1);
    expect(u.events('swipe')).toHaveLength(0);

    const w = behind();
    w.settle();
    w.step(w.input(['sneak']), 10);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input(['sneak'], ['attack']));
    expect(w.ds[0].alive()).toBe(false);
    const order = w.log.filter((e) => e[0] === 'assassinate' || e[0] === 'hit').map((e) => e[0]);
    expect(order).toEqual(['assassinate', 'hit']);
    expect(w.events('hit')[0]).toMatchObject({ kind: 'assassination', killed: true, heavy: true });
    expect((w.ds[0].log[0] as MechanicsHitInfo).poiseDamage).toBeDefined();
    expect(w.events('swipe')).toHaveLength(0);
    const d0 = w.directives[0];
    expect(d0).toMatchObject({ moveScale: 0, allowJump: false, allowDodge: false, allowParkour: false, invulnerable: true, setVelXZ: { x: 0, z: 0 } });
    expect(d0.snapTo).toBeDefined();
    expect(d0.snapYaw).toBeCloseTo(0);
    w.step(w.input(['sneak']), 10);
    expect(w.directives[5]).toMatchObject({ invulnerable: true, setVelXZ: { x: 0, z: 0 } });
    expect(w.directives[5].snapTo).toBeUndefined();
    // plan §1.6: a behind-kill starts at the strike frame (STRIKE_PROGRESS) on the kill step, then → 1 over assassinTime
    expect(d0.anim!.progress).toBeCloseTo(STRIKE_PROGRESS, 9);
    expect(w.directives[5].anim!.progress).toBeCloseTo(STRIKE_PROGRESS + (1 - STRIKE_PROGRESS) * ((5 * FIXED_DT) / COMBAT.assassinTime), 5);
    expect(w.p.view().anim).toBe('assassinate');
    w.step(emptyInput(), stepAt(COMBAT.assassinTime));
    expect(w.kit.combat.phase()).toBe('idle');
  });

  it('C: full sprint behind an unaware target shows Assassinate (without sprintAttack cue), assassinates instead of rush, and holds rooted with zero post-snap slide', () => {
    const w = makeArena((o) => createPlayer(o), AT(-20, -8), 0, [dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.settle();
    let sawPrompt = false;
    let pressed = false;
    let snapPos: { x: number; z: number } | null = null;
    let maxDrift = 0;
    for (let k = 0; k < 180; k++) {
      const h = w.kit.combat.hud();
      if (!pressed && h.prompt === 'Assassinate') {
        sawPrompt = true;
        expect(h.affordances).toContain('assassinate');
        expect(h.affordances).not.toContain('sprintAttack');
        pressed = true;
        w.clear();
        w.step(w.input(['forward', 'sprint'], ['attack']));
        snapPos = { x: w.p.pos.x, z: w.p.pos.z };
        continue;
      }
      w.step(w.input(['forward', 'sprint']));
      if (pressed && snapPos && w.kit.combat.phase() !== 'idle') {
        maxDrift = Math.max(maxDrift, Math.hypot(w.p.pos.x - snapPos.x, w.p.pos.z - snapPos.z));
      }
      if (pressed && w.kit.combat.phase() === 'idle') break;
    }
    expect(sawPrompt).toBe(true);
    expect(pressed).toBe(true);
    expect(w.ds[0].alive()).toBe(false);
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.events('swipe')).toHaveLength(0);
    expect(maxDrift).toBeLessThan(1e-4);
  });

  const approachDummy = (w: ReturnType<typeof makeArena>, idx = 0) => {
    const d = w.ds[idx];
    Object.assign(d, {
      notice: () => {},
      openToApproach: () => d.alive() && (d.awareness() === 'unaware' || d.awareness() === 'suspicious'),
    });
    return d;
  };

  it('C approach (2.2–5 m): running/sprinting straight at an unaware back shows Assassinate by ~5 m; early press at ~4 m is kept without rush or pull and assassinates at <= 2.2 m', () => {
    for (const held of [['forward'], ['forward', 'sprint']] as Action[][]) {
      const w = makeArena((o) => createPlayer(o), AT(-20, -7), 0, [dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 })]);
      approachDummy(w);
      w.settle();
      let firstPromptDist = -1;
      let pressedAtDist = -1;
      let killedAtDist = -1;
      let pressed = false;
      let maxSpeedDuringHold = 0;
      for (let k = 0; k < 180; k++) {
        const dist = Math.hypot(w.ds[0].pos.x - w.p.pos.x, w.ds[0].pos.z - w.p.pos.z);
        const h = w.kit.combat.hud();
        if (firstPromptDist < 0 && h.prompt === 'Assassinate') {
          firstPromptDist = dist;
          expect(h.affordances).toContain('assassinate');
          expect(h.affordances).not.toContain('sprintAttack');
        }
        if (!pressed && h.prompt === 'Assassinate' && dist <= 4.2 && dist > 2.8) {
          pressed = true;
          pressedAtDist = dist;
          w.clear();
          w.step(w.input(held, ['attack']));
          expect(w.events('assassinate')).toHaveLength(0);
          expect(w.events('swipe')).toHaveLength(0);
          expect(w.kit.combat.phase()).toBe('idle');
          continue;
        }
        const beforeDist = dist;
        w.step(w.input(held));
        if (pressed && killedAtDist < 0) {
          if (w.events('assassinate').length > 0) {
            killedAtDist = beforeDist;
            break;
          }
          maxSpeedDuringHold = Math.max(maxSpeedDuringHold, Math.hypot(w.p.vel.x, w.p.vel.z));
        }
      }
      expect(firstPromptDist, `${held.join('+')} prompt opens near 5 m`).toBeGreaterThan(4.2);
      expect(firstPromptDist).toBeLessThanOrEqual(5.05);
      expect(pressedAtDist, `${held.join('+')} pressed outside 2.2 m`).toBeGreaterThan(2.8);
      expect(killedAtDist, `${held.join('+')} assassinated only once within 2.2 m`).toBeLessThanOrEqual(COMBAT.assassinBehindRange + 0.25);
      expect(killedAtDist).toBeGreaterThan(0);
      expect(w.ds[0].alive()).toBe(false);
      expect(w.events('swipe')).toHaveLength(0);
      expect(maxSpeedDuringHold, 'no artificial pull speed boost').toBeLessThanOrEqual(MOVE.sprintSpeed + 0.05);
    }
  });

  it('C approach: if enemy becomes alerted before <= 2.2 m, preview drops at once and kept press becomes ordinary light attack at contact (not rush, not assassination)', () => {
    const w = makeArena((o) => createPlayer(o), AT(-20, -7), 0, [dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    const d = approachDummy(w);
    w.settle();
    let pressed = false;
    let promptDroppedBeforeContact = false;
    for (let k = 0; k < 180; k++) {
      const dist = Math.hypot(d.pos.x - w.p.pos.x, d.pos.z - w.p.pos.z);
      const h = w.kit.combat.hud();
      if (!pressed && h.prompt === 'Assassinate' && dist <= 4.3 && dist > 3.0) {
        pressed = true;
        w.clear();
        w.step(w.input(['forward', 'sprint'], ['attack']));
        d.awareness = () => 'alert';
        d.canBeAssassinatedBy = () => false;
        continue;
      }
      w.step(w.input(['forward', 'sprint']));
      if (pressed && dist > COMBAT.assassinBehindRange + 0.3 && w.kit.combat.hud().prompt === null) promptDroppedBeforeContact = true;
      if (pressed && w.events('swipe').length > 0) {
        w.step(w.input([]), 10);
        break;
      }
    }
    expect(pressed).toBe(true);
    expect(promptDroppedBeforeContact, 'no stale Assassinate preview once target turned alert').toBe(true);
    expect(w.events('assassinate')).toHaveLength(0);
    expect(w.events('swipe')).toHaveLength(1);
    expect(w.events('hit').find((e) => e.targetId === 50)?.kind).toBe('swipe');
  });

  it('C approach: saved press only assassinates its intended target (not a bystander stepping in first); dodge cancels cleanly; standing/off-axis at 4 m shows no prompt', () => {
    const st = makeArena((o) => createPlayer(o), AT(-20, -4), 0, [dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    approachDummy(st);
    st.settle();
    expect(st.kit.combat.hud().prompt).toBeNull();
    st.step(st.input(['right']), 20);
    expect(st.kit.combat.hud().prompt).toBeNull();

    const dg = makeArena((o) => createPlayer(o), AT(-20, -7), 0, [dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    approachDummy(dg);
    dg.settle();
    let armed = false;
    for (let k = 0; k < 120; k++) {
      const dist = Math.hypot(dg.ds[0].pos.x - dg.p.pos.x, dg.ds[0].pos.z - dg.p.pos.z);
      if (!armed && dg.kit.combat.hud().prompt === 'Assassinate' && dist <= 4.2 && dist > 3.0) {
        armed = true;
        dg.clear();
        dg.step(dg.input(['forward', 'sprint'], ['attack']));
        dg.step(dg.input(['right'], ['dodge']));
        break;
      }
      dg.step(dg.input(['forward', 'sprint']));
    }
    expect(armed).toBe(true);
    dg.step(dg.input([]), 30);
    expect(dg.events('assassinate')).toHaveLength(0);
    expect(dg.events('swipe')).toHaveLength(0);
    expect(dg.ds[0].alive()).toBe(true);

    const bs = makeArena((o) => createPlayer(o), AT(-20, -7), 0, [
      dummy(50, AT(-20, 0), { awareness: 'unaware', yaw: 0, hp: 30 }),
      dummy(51, AT(-14, -2.5), { awareness: 'unaware', yaw: 0, hp: 30 }),
    ]);
    approachDummy(bs, 0);
    approachDummy(bs, 1);
    bs.settle();
    let armed2 = false;
    for (let k = 0; k < 140; k++) {
      const dist = Math.hypot(bs.ds[0].pos.x - bs.p.pos.x, bs.ds[0].pos.z - bs.p.pos.z);
      if (!armed2 && bs.kit.combat.hud().prompt === 'Assassinate' && dist <= 4.2 && dist > 3.2) {
        armed2 = true;
        bs.clear();
        bs.step(bs.input(['forward', 'sprint'], ['attack']));
        bs.ds[1].pos.x = -20;
        bs.ds[1].pos.z = bs.p.pos.z + 1.5;
        bs.step(bs.input(['forward', 'sprint']));
        expect(bs.ds[1].alive(), 'bystander #51 did NOT steal saved press meant for #50').toBe(true);
        break;
      }
      bs.step(bs.input(['forward', 'sprint']));
    }
    expect(armed2).toBe(true);
  });

  it('D backstab: sneaking behind a heavy/berserker/lieutenant shows Backstab prompt + cue and stamps backstab:true ONLY on that target first light swipe hit (no snap, ordinary recovery); never on boss/standing', () => {
    const heavy = dummy(60, AT(-20, 1.5), { awareness: 'unaware', yaw: 0, hp: 90 });
    const bystander = dummy(61, AT(-19.2, 1.5), { awareness: 'alert', yaw: Math.PI, hp: 90 });
    const w = arena(AT(-20, 0), 0, [heavy, bystander]);
    const ownView = w.ds[0].view.bind(w.ds[0]);
    w.ds[0].view = () => ({ ...ownView(), ninjaClass: 'heavy' });
    w.settle();
    expect(w.kit.combat.hud().prompt).toBeNull();
    expect(w.kit.combat.hud().affordances).not.toContain('backstab');
    w.step(w.input(['sneak']), 10);
    expect(w.kit.combat.hud().prompt).toBe('Backstab');
    expect(w.kit.combat.hud().affordances).toContain('backstab');
    expect(w.kit.combat.hud().affordances).not.toContain('assassinate');
    w.clear();
    w.step(w.input(['sneak'], ['attack']));
    expect(w.directives[0].snapTo).toBeUndefined();
    expect(w.events('assassinate')).toHaveLength(0);
    w.step(emptyInput(), 20);
    const heavyHit = w.ds[0].log[0] as MechanicsHitInfo | undefined;
    expect(heavyHit?.kind).toBe('swipe');
    expect(heavyHit?.backstab).toBe(true);
    for (const h of w.ds[1].log as MechanicsHitInfo[]) expect(h.backstab).toBeUndefined();

    const b = arena(AT(-20, 0), 0, [dummy(70, AT(-20, 1.5), { awareness: 'unaware', yaw: 0, hp: 100, kind: 'shogun' })]);
    b.settle();
    b.step(b.input(['sneak']), 10);
    expect(b.kit.combat.hud().prompt).toBeNull();
    expect(b.kit.combat.hud().affordances).not.toContain('backstab');
  });

  it('attack (left click) assassinates when the prompt shows', () => {
    const w = behind();
    w.settle();
    w.step(w.input(['sneak']), 10);
    w.step(w.input(['sneak'], ['attack']));
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });

  it('refused in front and when alert (a normal swipe happens)', () => {
    for (const o of [{ yaw: Math.PI }, { awareness: 'alert' as const }]) {
      const w = behind(o);
      w.settle();
      w.step(w.input(['sneak']), 10);
      expect(w.kit.combat.hud().prompt).toBeNull();
      w.step(w.input(['sneak'], ['attack']));
      w.step(w.input(['sneak']), 10);
      expect(w.events('assassinate')).toHaveLength(0);
      expect(w.events('swipe')).toHaveLength(1);
    }
  });

  it('from above needs no sneak: the plunge lands on the target from the 6.4 m ledge, then ROOTED', () => {
    const w = arena(AT(0, 79.05, 6.45), Math.PI, [dummy(50, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
    w.settle();
    expect(w.p.pos.y).toBeGreaterThan(6.3);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.directives[0]).toMatchObject({ invulnerable: true, allowDodge: false, allowJump: false, setVelY: -COMBAT.assassinPlungeSpeed });
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.ds[0].alive()).toBe(false);
    expect(n * FIXED_DT).toBeLessThan(COMBAT.assassinPlungeMaxTime);
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.events('hit')[0]).toMatchObject({ kind: 'assassination' });
    expect(Math.hypot(w.p.pos.x - w.ds[0].pos.x, w.p.pos.z - w.ds[0].pos.z)).toBeLessThan(1.2);
    w.step(emptyInput(), 3);
    expect(w.directives.at(-1)).toMatchObject({ setVelXZ: { x: 0, z: 0 }, invulnerable: true });
    expect(Math.hypot(w.p.vel.x, w.p.vel.z)).toBe(0);
    // one progress ramp over plunge + strike pose: monotonic, 0 → 1
    const prog = w.directives.filter((d) => d.anim?.anim === 'assassinate').map((d) => d.anim!.progress);
    expect(prog[0]).toBe(0);
    // plan §1.6: the fall runs 0 → STRIKE_PROGRESS (never past it before contact); the kill step reports exactly it
    const killStep = w.directives.findIndex((d) => d.anim?.anim === 'assassinate' && d.setVelY === undefined);
    expect(killStep).toBeGreaterThan(0);
    for (const d of w.directives.slice(0, killStep)) expect(d.anim!.progress).toBeLessThanOrEqual(STRIKE_PROGRESS + 1e-12);
    expect(w.directives[killStep].anim!.progress).toBeCloseTo(STRIKE_PROGRESS, 9);
    for (let k = 1; k < prog.length; k++) expect(prog[k]).toBeGreaterThanOrEqual(prog[k - 1] - 0.02);
    w.step(emptyInput(), stepAt(COMBAT.assassinTime));
    const all = w.directives.filter((d) => d.anim?.anim === 'assassinate').map((d) => d.anim!.progress);
    expect(all.at(-1)).toBeGreaterThan(0.95);
  });

  it('a drop from mid-air above the target kills without sneaking (attack button)', () => {
    const w = arena(AT(-20, 0, 5), 0, [dummy(50, AT(-19, 0), { awareness: 'unaware', hp: 30 })]);
    w.step();
    expect(w.p.grounded).toBe(false);
    w.step(w.input([], ['attack']));
    w.step(emptyInput(), 40);
    expect(w.events('swipe')).toHaveLength(0);
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });
});

describe('kit', () => {
  it('createCombatKit wires the combat module and a registry-backed factory', () => {
    const kit = createCombatKit();
    expect(typeof kit.combat.update).toBe('function');
    expect(kit.projectiles()).toHaveLength(0);
    const w = arena();
    const s = kit.shuriken(w.sim.context(emptyInput(), FIXED_DT), { ownerId: 1, faction: 'player', pos: AT(0, 0, 1), vel: { ...forwardFromYaw(0) }, damage: 1, hitKind: 'shuriken' });
    expect(kit.projectiles()).toEqual([s]);
  });
});

// ------------------------------------------------------------------------------------------------ review fixes


describe('review B1: the plunge strikes only on contact', () => {
  const plunge = (y = 5) => {
    const w = arena(AT(-20, 0, y), 0, [dummy(50, AT(-18.6, 0), { awareness: 'unaware', hp: 30 })]);
    w.step();
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.kit.combat.phase()).toBe('plunge');
    return w;
  };
  const aborted = (w: ReturnType<typeof plunge>) => {
    let n = 0;
    while (w.kit.combat.phase() === 'plunge' && n++ < 60) w.step();
    w.step(emptyInput(), 20);
    expect(w.events('assassinate')).toHaveLength(0);
    expect(w.events('hit')).toHaveLength(0);
    expect(w.ds[0].hp()).toBe(30);
    // the abort step already carries no invulnerability
    const k = w.directives.findIndex((d) => d.anim?.anim !== 'assassinate');
    expect(k).toBeGreaterThan(0);
    expect(w.directives[k].invulnerable).toBeUndefined();
    expect(w.p.view().invulnerable).toBe(false);
  };

  it('no kill through a 2.5 m wall that comes between', () => {
    // start below the wall top (feet 2.4 m: still 0.7 m over the head) so the fall ends beside the wall, not on it
    const w = plunge(2.4);
    w.sim.physics.setDynamicSolids([wall(9001, -19.0, 0, -2, -18.98, 2.5, 2)]);
    aborted(w);
    expect(w.p.pos.x).toBeLessThan(-19.0); // it really landed on the far side of the wall
  });
  it('no kill when the target moved 14 m away', () => {
    const w = plunge();
    w.ds[0].pos.x += 14;
    aborted(w);
  });
  it('no hit on an actor removed from the world', () => {
    const w = plunge();
    w.sim.actors.splice(w.sim.actors.indexOf(w.ds[0]), 1);
    aborted(w);
  });
  it('no kill when the target became alert during the fall', () => {
    const w = plunge();
    w.ds[0].notice(w.sim.context(emptyInput(), FIXED_DT), w.p.pos, 'hit');
    aborted(w);
  });
});

describe('review B2: shurikens spawn at the chest and never skip what is in front', () => {
  it('a wall 0.38 m in front of the player catches the throw; the enemy behind it is untouched (real kit)', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2))]);
    w.sim.physics.setDynamicSolids([wall(9001, -21, 0, 0.38, -19, 3, 0.44)]);
    w.settle();
    const i = w.input([], ['throw']);
    i.cameraPos = { x: -20, y: 2.2, z: -5 };
    w.step(i);
    w.step(emptyInput(), 30);
    expect(w.events('throw')).toHaveLength(1);
    expect(w.events('throw')[0].pos.z).toBeCloseTo(w.p.center().z, 5);
    expect(w.events('hit')).toHaveLength(0);
    const imp = w.events('projectileImpact');
    expect(imp).toHaveLength(1);
    expect(imp[0]).toMatchObject({ onEntity: false });
    expect(imp[0].pos.z).toBeCloseTo(0.38, 2);
  });
  it('createShuriken never hits its owner, even one of another faction it starts inside', () => {
    const w = arena(AT(-20, -6), 0, [dummy(50, AT(-20, 4))]);
    w.settle();
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    throwShuriken(ctx, createShuriken, { ownerId: 50, faction: 'player', pos: chestOf(w.ds[0]), vel: { x: 0, y: 0, z: 30 }, damage: 8, hitKind: 'shuriken' });
    w.step(emptyInput(), 10);
    expect(w.events('hit')).toHaveLength(0);
  });
});

describe('review B3: the charge counts the release step', () => {
  const charge = (ticks: number, dts: number[] = []) => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2.6), { hp: 500 })]);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack'])); // tick 0
    for (let k = 1; k < ticks; k++) w.step(w.input(['attack']), 1, dts[k] ?? FIXED_DT);
    w.step(w.input([], [], ['attack']), 1, dts[ticks] ?? FIXED_DT); // release on tick `ticks`
    w.step(emptyInput(), 40);
    return w;
  };
  it('released exactly 18 ticks (= chargeHold) after the press: a spin at charge 0', () => {
    const w = charge(18);
    expect(w.events('chargeStart')).toHaveLength(1);
    expect(w.events('chargeRelease')).toHaveLength(1);
    expect(w.events('chargeRelease')[0].charge).toBeCloseTo(0, 4);
    expect(w.events('hit').filter((h) => h.kind === 'spin')[0].damage).toBeCloseTo(20, 2); // (two light swings)
  });
  it('39 ticks: charge 0.5, heavy', () => {
    const w = charge(39);
    expect(w.events('chargeRelease')[0].charge).toBeCloseTo(0.5, 4);
    const spin = w.events('hit').filter((h) => h.kind === 'spin');
    expect(spin[0].heavy).toBe(true);
  });
  it('60 ticks: full charge', () => {
    const w = charge(60);
    expect(w.events('chargeRelease')[0].charge).toBeCloseTo(1, 5);
    expect(w.events('hit').filter((h) => h.kind === 'spin')[0]).toMatchObject({ damage: 30, heavy: true });
  });
  it('with hit-stop (scaled dt) the charge follows the elapsed sim time', () => {
    // 20 ticks at 0.1 × dt (= 1/30 s) + 58 ticks at dt = exactly 1.0 s of sim time
    const dts: number[] = [];
    for (let k = 1; k <= 20; k++) dts[k] = FIXED_DT * 0.1;
    const w = charge(78, dts);
    expect(w.events('chargeRelease')[0].charge).toBeCloseTo(1, 5);
    const v = charge(17);
    expect(v.events('chargeRelease')).toHaveLength(0); // one tick short of chargeHold: just the swipe
  });
});

describe('review S4: the swipe lunge is constrained', () => {
  it('never carries the player off a 3 m ledge', () => {
    const w = arena(AT(-20, 0, 3.01), 0);
    w.sim.physics.setDynamicSolids([wall(9001, -25, 0, -5, -15, 3, 1)]); // platform, edge at z 1
    w.settle();
    expect(w.p.pos.y).toBeGreaterThan(2.95);
    w.tap('attack');
    w.step(emptyInput(), 40);
    expect(w.p.grounded).toBe(true);
    expect(w.p.pos.y).toBeGreaterThan(2.95);
    expect(w.p.pos.z).toBeLessThan(1);
    // from right at the edge: not a single forced step
    const v = arena(AT(-20, 0.7, 3.01), 0);
    v.sim.physics.setDynamicSolids([wall(9001, -25, 0, -5, -15, 3, 1)]);
    v.settle();
    v.tap('attack');
    v.step(emptyInput(), 40);
    expect(v.p.pos.y).toBeGreaterThan(2.95);
    expect(v.directives.filter((d) => d.setVelXZ && Math.hypot(d.setVelXZ.x, d.setVelXZ.z) > 0)).toHaveLength(0);
  });
  it('re-aims every step at a target that closes in', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2.6))]);
    w.settle();
    const z0 = w.p.pos.z;
    w.step(w.input([], ['attack']));
    const afterFirst = w.p.pos.z;
    // it stepped in: the player is now already at strike distance of it
    w.ds[0].pos.z = afterFirst + 0.7 + COMBAT.strikeDistance;
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 20);
    expect(afterFirst - z0).toBeGreaterThan(0); // the first step of the step had already happened
    expect(w.p.pos.z - afterFirst).toBeLessThan(0.05); // re-aimed: no further step
    expect(w.events('hit')).toHaveLength(1);
  });
  it('stops forcing once airborne: the drive is zeroed once on the first airborne step (review B1), then never forced again', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    w.p.vel.y = 8; // launched (e.g. knocked up) mid-lunge
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 3);
    expect(w.p.grounded).toBe(false);
    const after = w.directives.slice(2);
    expect(after[0].setVelXZ).toEqual({ x: 0, z: 0 });
    expect(after.slice(1).every((d) => d.setVelXZ === undefined)).toBe(true);
  });
  it('opposed move input: a held back stick does NOT turn the swipe (the camera bearing wins, §11.10a); input steering returns in recovery', () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.step(lightStick(w.input(['back'], ['attack'])));
    expect(w.events('swipe')[0].dir.z).toBeCloseTo(1, 5);
    // forward-facing lunge at a target, then the player pulls back: the step holds, the feet stay planted through the
    // recovery (FOOT PLANT), and the stick moves him again once the swipe is over
    const v = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 3.2))]);
    v.settle();
    v.step(v.input([], ['attack']));
    v.step(v.input(['back'], [], ['attack']));
    expect(v.p.vel.z).toBeGreaterThan(0);
    v.step(v.input(['back']), 12);
    expect(v.kit.combat.phase()).toBe('swipe');
    expect(v.p.vel.z).toBe(0);
    let n = 0;
    while (v.kit.combat.phase() !== 'idle' && n++ < 60) v.step(v.input(['back']));
    v.step(v.input(['back']), 4);
    expect(v.p.vel.z).toBeLessThan(0);
  });
});

describe('review S5: lock-on loses removed actors and never swallows an unlock event', () => {
  it('a living target removed from the world retargets or unlocks', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 10)), dummy(51, AT(-16, 8))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.sim.actors.splice(w.sim.actors.indexOf(w.ds[0]), 1);
    w.step();
    expect(w.events('lockOn').at(-1)).toEqual({ targetId: 51 });
    w.sim.actors.splice(w.sim.actors.indexOf(w.ds[1]), 1);
    w.step();
    expect(w.events('lockOn').at(-1)).toEqual({ targetId: null });
    expect(w.kit.combat.hud().lockOn).toBeNull();
  });
  it('death then an immediate relock emits the unlock first', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 10))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    w.clear();
    w.kit.combat.interrupt('dead');
    const j = w.input([], ['lock']);
    j.cameraPos = i.cameraPos;
    w.step(j);
    expect(w.events('lockOn')).toEqual([{ targetId: null }, { targetId: 50 }]);
  });
});

describe('review S6: the prompt shows only when the assassination can start', () => {
  it('hidden during a swipe (attack does not assassinate then), shown and working after; cleared by an interrupt', () => {
    AUTO.on = false; // (the row needs a swing that goes the other way: the pick as it was)
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 3.2), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    // a wall right behind the player stops the untargeted lunge whatever COMBAT.swipes[0].step is, so the player stays
    // within assassinBehindRange once the dummy enters range mid-swipe
    w.sim.physics.setDynamicSolids([wall(9001, -21, 0, -0.9, -19, 3, -0.5)]);
    w.settle();
    w.setCamera(Math.PI); // the swipe goes the other way (-Z), away from the dummy
    w.step(w.input([], ['attack'])); // starts a plain swipe while dummy is outside 2.2 m
    w.ds[0].pos.z = 1.2; // now within behind-assassination range during the swipe
    w.step(w.input(['sneak'], [], ['attack']), 3);
    expect(w.kit.combat.phase()).toBe('swipe');
    expect(w.p.sneaking).toBe(true);
    expect(w.kit.combat.hud().prompt).toBeNull();
    w.step(w.input(['sneak'], ['attack']));
    expect(w.events('assassinate')).toHaveLength(0);
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step(w.input(['sneak']));
    w.step(w.input(['sneak']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.kit.combat.interrupt('hurt');
    expect(w.kit.combat.hud().prompt).toBeNull();
    w.step(w.input(['sneak']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.step(w.input(['sneak'], ['attack']));
    expect(w.events('assassinate')).toHaveLength(1);
  });
});

describe('review S7: cutting needs a clear line from the blade', () => {
  it('an enemy shuriken behind a wall and a friendly one are not cut', () => {
    const w = arena(AT(-20, 0), 0);
    w.sim.physics.setDynamicSolids([wall(9001, -21, 0, 0.9, -19, 3, 1.0)]);
    w.settle();
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    const blocked = throwShuriken(ctx, w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 1.6 }, vel: { x: 0, y: 0, z: 0.01 }, damage: 1, hitKind: 'enemyShuriken', life: 5, gravity: 0 });
    const friendly = throwShuriken(ctx, w.kit.shuriken, { ownerId: 1, faction: 'player', pos: { x: -20.6, y: 1.1, z: 0.5 }, vel: { x: 0, y: 0, z: 0.01 }, damage: 1, hitKind: 'shuriken', life: 5, gravity: 0 });
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 8);
    expect(blocked.alive()).toBe(true);
    expect(friendly.alive()).toBe(true);
    expect(w.events('deflect')).toHaveLength(0);
  });
});

describe('review S8: the throw cooldown is exact', () => {
  const twoThrows = (gap: number) => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('throw');
    w.step(emptyInput(), gap - 2);
    w.tap('throw'); // pressed `gap` ticks after the first
    w.step(emptyInput(), 10);
    return w.events('throw').length;
  };
  it('18 ticks (= throwCooldown) apart: both throw; 17: the second is refused', () => {
    expect(stepAt(COMBAT.throwCooldown)).toBe(18);
    expect(twoThrows(18)).toBe(2);
    expect(twoThrows(17)).toBe(1);
  });
});

describe('review S9: aim with the real kit', () => {
  const aimAt = (yawOff: number) => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 12))]);
    w.settle();
    const cam = { x: -20, y: 2.5, z: -5 };
    const c = chestOf(w.ds[0]);
    const d = { x: c.x - cam.x, y: c.y - cam.y, z: c.z - cam.z };
    const l = Math.hypot(d.x, d.y, d.z);
    const cs = Math.cos(yawOff);
    const sn = Math.sin(yawOff);
    const i = w.input([], ['throw']);
    i.cameraPos = cam;
    i.aimDir = { x: (d.x * cs + d.z * sn) / l, y: d.y / l, z: (-d.x * sn + d.z * cs) / l };
    w.step(i);
    w.step(emptyInput(), 40);
    return w;
  };
  it('within the assist cone the shuriken goes to the chest; well outside it flies along the camera ray and misses', () => {
    // (the legacy crosshair assist, DEPTH.throwAuto off — auto-targeting is pinned in throw.test.ts)
    const prevAuto = DEPTH.throwAuto;
    DEPTH.throwAuto = false;
    onTestFinished(() => {
      DEPTH.throwAuto = prevAuto;
    });
    const assisted = aimAt(deg(2.5));
    expect(assisted.events('hit')[0]?.targetId).toBe(50);
    const free = aimAt(deg(15));
    expect(free.events('hit')).toHaveLength(0);
    const v = free.events('throw')[0].vel;
    expect(Math.atan2(v.x, v.z)).toBeGreaterThan(deg(10)); // went where the camera looked, not at the dummy
  });
});

// ------------------------------------------------------------------------------------------------ re-review fixes
describe('re-review B4: no shuriken damage through thin cover', () => {
  for (const z of [0.8, 0.9]) {
    it(`the B2 wall stops a throw at a dummy pressed against it (dummy at z ${z}, real kit)`, () => {
      const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, z))]);
      w.sim.physics.setDynamicSolids([wall(9001, -21, 0, 0.38, -19, 3, 0.44)]);
      w.settle();
      expect(w.ds[0].bounds().min.z).toBeGreaterThan(0.44); // really behind the wall…
      expect(w.ds[0].bounds().min.z - COMBAT.shurikenRadius).toBeLessThan(0.38); // …but its inflated box reaches past it
      w.clear();
      const i = w.input([], ['throw']);
      i.cameraPos = { x: -20, y: 2.2, z: -5 };
      w.step(i);
      w.step(emptyInput(), 30);
      expect(w.events('throw')).toHaveLength(1);
      expect(w.events('hit')).toHaveLength(0);
      expect(w.ds[0].hp()).toBe(100);
      const imp = w.events('projectileImpact');
      expect(imp).toHaveLength(1);
      expect(imp[0].onEntity).toBe(false);
      expect(imp[0].pos.z).toBeCloseTo(0.38, 2);
    });
  }
  it('B5: a partially exposed body is still hit when the inflated entry is hidden (no tunnelling at 38 m/s)', () => {
    const run = (withWall: boolean) => {
      const w = arena(AT(-20, -6), 0, [dummy(50, AT(-20, 1))]);
      if (withWall) w.sim.physics.setDynamicSolids([wall(9001, -21, 0, 0.57, -19.8, 3, 0.59)]);
      w.settle();
      w.clear();
      const ctx = w.sim.context(emptyInput(), FIXED_DT);
      const v = 38 / Math.SQRT2;
      throwShuriken(ctx, createShuriken, { ownerId: 1, faction: 'player', pos: { x: -19.87, y: 1, z: 0.45 }, vel: { x: v, y: 0, z: v }, damage: 8, hitKind: 'shuriken', gravity: 0 });
      w.step();
      return w;
    };
    for (const withWall of [true, false]) {
      const w = run(withWall);
      expect(w.events('hit')).toHaveLength(1);
      expect(w.ds[0].hp()).toBe(100 - 8);
      const imp = w.events('projectileImpact')[0];
      expect(imp.onEntity).toBe(true);
    }
    // with the wall the contact is on the REAL body (≈ (−19.67, 1, 0.65)), not the hidden inflated entry
    const w = run(true);
    const at = w.events('projectileImpact')[0].pos;
    expect(at.x).toBeCloseTo(-19.65, 1);
    expect(at.z).toBeCloseTo(0.65, 1);
  });
  it('without the wall the same throw hits', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 0.9))]);
    w.settle();
    const i = w.input([], ['throw']);
    i.cameraPos = { x: -20, y: 2.2, z: -5 };
    w.step(i);
    w.step(emptyInput(), 30);
    expect(w.events('hit')).toHaveLength(1);
  });
});

describe('re-review S10: the plunge needs vertical proximity both ways', () => {
  it('no assassination metres below a target lifted to y 15 during a plunge from y 6', () => {
    const w = arena(AT(-20, 0, 6), 0, [dummy(50, AT(-18.6, 0), { awareness: 'unaware', hp: 30 })]);
    w.step();
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.kit.combat.phase()).toBe('plunge');
    w.ds[0].pos.y = 15;
    w.ds[0].vel.y = 0;
    let n = 0;
    while (w.kit.combat.phase() === 'plunge' && n++ < 60) {
      w.ds[0].pos.y = 15; // held up there (no gravity for this test)
      w.ds[0].vel.y = 0;
      w.step();
    }
    w.step(emptyInput(), 20);
    expect(w.events('assassinate')).toHaveLength(0);
    expect(w.ds[0].hp()).toBe(30);
    expect(w.p.view().invulnerable).toBe(false);
  });
});

describe('re-review S11: contact brakes the lunge on the same tick', () => {
  it('the step after the strike carries no forward drive', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 2.6))]);
    w.settle();
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 10);
    const hitStep = stepAt(COMBAT.swipes[0].startup); // the first active frame connects
    expect(w.ds[0].log).toHaveLength(1);
    const d = w.directives[hitStep];
    expect(d.setVelXZ).toEqual({ x: 0, z: 0 });
    expect(w.directives.slice(hitStep + 1).every((x) => !x.setVelXZ || (x.setVelXZ.x === 0 && x.setVelXZ.z === 0))).toBe(true);
  });
});

describe('re-review S12: attacks can cut the tail of a dodge roll', () => {
  const roll = () => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['dodge'])); // the roll starts (modeTime 0)
    expect(w.p.mode).toBe('dodge');
    return w;
  };
  const ticksTo = (t: number) => Math.round(t / FIXED_DT);
  it('a press 0.30 s in does nothing until the roll allows it, then the buffered swipe starts', () => {
    const w = roll();
    w.step(emptyInput(), ticksTo(0.3) - 1);
    w.clear();
    w.step(w.input([], ['attack'])); // modeTime 0.30
    expect(w.p.modeTime).toBeLessThan(MOVE.dodgeCancelFrom);
    expect(w.events('swipe')).toHaveLength(0);
    let n = 0;
    while (w.events('swipe').length === 0 && n++ < 10) w.step();
    expect(w.events('swipe')).toHaveLength(1);
    expect(w.p.mode).toBe('dodge');
    expect(w.p.modeTime).toBeGreaterThanOrEqual(MOVE.dodgeCancelFrom - 1e-9);
    expect(w.p.modeTime).toBeLessThan(MOVE.dodgeCancelFrom + FIXED_DT * 1.5);
  });
  it('a press 0.34 s in starts the swipe that step, and it survives until the stub roll ends on its own', () => {
    const w = roll();
    w.step(emptyInput(), ticksTo(0.34) - 1);
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.p.modeTime).toBeGreaterThanOrEqual(0.33);
    expect(w.events('swipe')).toHaveLength(1);
    expect(w.directives[0].anim?.anim).toBe('swipe');
    let n = 0;
    while (w.p.mode === 'dodge' && n++ < 30) {
      w.step();
      if (w.p.mode === 'dodge') expect(w.kit.combat.phase()).toBe('swipe');
    }
    expect(w.kit.combat.phase()).toBe('swipe'); // still running after the roll ended
  });
  it('the assassination prompt follows the same rule: an overhead opening appears exactly at the cancel point', () => {
    // a 6 m platform ending at z 3.03; the unaware dummy stands below its edge; the player rolls off toward it
    const w = arena(AT(-20, 0, 6.01), 0, [dummy(50, AT(-20, 4.5), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.sim.physics.setDynamicSolids([wall(9001, -23, 0, -3, -17, 6, 3.03)]);
    w.settle();
    expect(w.p.pos.y).toBeGreaterThan(5.9);
    expect(w.kit.combat.hud().prompt).toBeNull(); // too far back for an overhead opening
    w.step(w.input(['forward'], ['dodge'])); // tick 0 of the roll
    expect(w.p.mode).toBe('dodge');
    const cancelTick = Math.ceil(MOVE.dodgeCancelFrom / FIXED_DT - 1e-6); // 20
    for (let k = 1; k < cancelTick; k++) w.step(w.input(['forward']));
    expect(w.p.mode).toBe('dodge');
    expect(w.p.modeTime).toBeLessThan(MOVE.dodgeCancelFrom);
    expect(w.kit.combat.hud().prompt).toBeNull(); // tick 19: the geometry is there, the roll is not cancellable yet
    expect(findAssassinationTarget(w.sim.context(emptyInput(), FIXED_DT), w.p)).not.toBeNull();
    w.step(w.input(['forward'])); // tick 20
    expect(w.p.mode).toBe('dodge');
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.step(w.input([], ['attack']));
    expect(w.kit.combat.phase()).toBe('plunge');
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });
});

describe('re-review N12: charge values are not biased', () => {
  it('exact boundaries snap, everything else is exact', async () => {
    const { chargeFor, spinFor } = await import('./playerCombat');
    expect(chargeFor(COMBAT.chargeHold)).toBe(0);
    expect(chargeFor(COMBAT.chargeFull)).toBe(1);
    expect(chargeFor(18 * FIXED_DT)).toBe(0);
    expect(chargeFor(60 * FIXED_DT)).toBe(1);
    expect(chargeFor(0.65)).toBeCloseTo(0.5, 12);
    expect(spinFor(chargeFor(COMBAT.chargeHold)).damage).toBe(COMBAT.spin.damageMin);
    expect(spinFor(chargeFor(39 * FIXED_DT)).heavy).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ v2 B
describe('lock-on switching (plan §1.3): Q while locked switches when another target is ≥ 5° nearer the centre', () => {
  const CAM = { x: -20, y: 2.5, z: -5 };
  const dirTo = (p: { x: number; y: number; z: number }) => {
    const d = { x: p.x - CAM.x, y: p.y - CAM.y, z: p.z - CAM.z };
    const l = Math.hypot(d.x, d.y, d.z);
    return { x: d.x / l, y: d.y / l, z: d.z / l };
  };
  /** Unit direction `alpha` radians from a toward b on their great circle. */
  const between = (a: { x: number; y: number; z: number }, b: typeof a, alpha: number) => {
    const th = Math.acos(a.x * b.x + a.y * b.y + a.z * b.z);
    const ka = Math.sin(th - alpha) / Math.sin(th);
    const kb = Math.sin(alpha) / Math.sin(th);
    return { x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb, th };
  };
  const setup = () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 10)), dummy(51, AT(-15, 10))]);
    w.settle();
    const q = (aim: { x: number; y: number; z: number }) => {
      const i = w.input([], ['lock']);
      i.cameraPos = { ...CAM };
      i.aimDir = { x: aim.x, y: aim.y, z: aim.z };
      w.step(i);
    };
    const A = () => dirTo(chestOf(w.ds[0]));
    const B = () => dirTo(chestOf(w.ds[1]));
    q(A());
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.clear();
    return { w, q, A, B };
  };
  it('aim nearer the second target → Q switches to it (lockOn emitted)', () => {
    const { w, q, B } = setup();
    q(B());
    expect(w.kit.combat.lock.target?.id).toBe(51);
    expect(w.events('lockOn')).toEqual([{ targetId: 51 }]);
  });
  it('aim on the current target → Q unlocks', () => {
    const { w, q, A } = setup();
    q(A());
    expect(w.kit.combat.lock.target).toBeNull();
    expect(w.events('lockOn')).toEqual([{ targetId: null }]);
  });
  it('the 5° threshold, both sides', () => {
    const margin = LOCK_SWITCH_MARGIN;
    for (const [extra, switches] of [[deg(0.3), true], [-deg(0.3), false]] as const) {
      const { w, q, A, B } = setup();
      const th = between(A(), B(), 0).th;
      // angle to A = alpha, to B = th − alpha: B is nearer by 2·alpha − th
      const alpha = (th + margin) / 2 + extra / 2;
      q(between(A(), B(), alpha));
      expect(w.kit.combat.lock.target?.id ?? null).toBe(switches ? 51 : null);
    }
  });
});

describe('throw modes (shared canThrowIn)', () => {
  it('ground, air, slide, wall run, swim: yes; climb, ledge hang, wall slide, mantle, dodge, air dash, hurt, dead: no', () => {
    for (const m of ['ground', 'air', 'slide', 'wallRun', 'swim'] as const) expect(canThrowIn(m), m).toBe(true);
    for (const m of ['climb', 'ledgeHang', 'wallSlide', 'mantle', 'dodge', 'airDash', 'hurt', 'dead'] as const) expect(canThrowIn(m), m).toBe(false);
  });
});

describe('lock switching ranks strictly by screen-centre angle (three candidates, both insertion orders)', () => {
  // camera at chest height looking +Z, so the angles are purely horizontal
  const CAM = { x: -20, y: 1.02, z: -5 };
  const at = (deg_: number, z: number) => AT(-20 + (z - CAM.z) * Math.tan(deg(deg_)), z);
  for (const curDeg of [5.5, 9]) {
    for (const order of ['cur-far-near', 'near-far-cur'] as const) {
      it(`current at ${curDeg}° / 10 m, candidates ≈ 0° / 20 m and 1° / 4 m (${order}): Q switches to the ≈ 0° one`, () => {
        const cur = dummy(50, at(curDeg, 10));
        const far = dummy(51, at(0.05, 20));
        const near = dummy(52, at(1, 4));
        const list = order === 'cur-far-near' ? [cur, far, near] : [near, far, cur];
        const w = arena(AT(-20, 0), 0, list);
        w.settle();
        const c = w.ds.find((d) => d.id === 50)!;
        const q = (aim: { x: number; y: number; z: number }) => {
          const i = w.input([], ['lock']);
          i.cameraPos = { ...CAM };
          i.aimDir = aim;
          w.step(i);
        };
        const ch = chestOf(c);
        const d = { x: ch.x - CAM.x, y: ch.y - CAM.y, z: ch.z - CAM.z };
        const l = Math.hypot(d.x, d.y, d.z);
        q({ x: d.x / l, y: d.y / l, z: d.z / l }); // lock the current one (aim straight at it)
        expect(w.kit.combat.lock.target?.id).toBe(50);
        w.clear();
        q({ x: 0, y: 0, z: 1 }); // look straight ahead
        expect(w.kit.combat.lock.target?.id).toBe(51);
        expect(w.events('lockOn')).toEqual([{ targetId: 51 }]);
      });
    }
  }
});

describe('the combo in rhythm (DEPTH.rhythm)', () => {
  useDepth({ rhythm: true });
  it('three presses IN RHYTHM (each in the timed window): comboIndex 0,1,2, 10 + 12.5 + 17.5 = 40 applied; the timed finisher is heavy; a 4th press starts a new combo', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8))]);
    w.settle();
    w.clear();
    // press 0 now, then each next press in the middle of the timed window of the swipe before it
    let rhythm: SwipeRhythm = 'normal';
    for (let i = 0; i < 3; i++) {
      w.tap('attack');
      if (i < 2) {
        const t = swipeTiming(COMBAT.swipes[i], rhythm);
        w.step(emptyInput(), Math.round((t.startup + t.active + (DEPTH.timedWindowStart + DEPTH.timedWindowEnd) / 2) / FIXED_DT) - 2);
        rhythm = 'timed';
      }
    }
    w.step(emptyInput(), 60);
    w.tap('attack');
    w.step(emptyInput(), 20);
    expect(w.events('swipe').map((s) => s.comboIndex)).toEqual([0, 1, 2, 0]);
    expect(w.events('swipe').map((s) => (s as { rhythm?: string }).rhythm)).toEqual(['normal', 'timed', 'timed', 'normal']);
    const hits = w.events('hit');
    const m = DEPTH.timedDamageMul;
    expect(hits.slice(0, 3).reduce((s, h) => s + h.damage, 0)).toBeCloseTo(COMBAT.swipes[0].damage + COMBAT.swipes[1].damage * m + COMBAT.swipes[2].damage * m, 9);
    expect(hits.slice(0, 3).map((h) => h.heavy)).toEqual([false, false, true]);
    expect(poiseOf(w.ds[0].log[2])).toBe(COMBAT.swipes[2].poise);
  });
});

describe('swim rule', () => {
  it("swimming: four attacks chain swipe 0, 1, 2, 0 — never 'airSwipe', no setVelY, no setVelXZ", () => {
    const w = arena(AT(-20, -10), 0);
    w.settle();
    // a minimal fake MotorView in 'swim' (main's motors never report it): combat is driven directly
    const pos = { x: -20, y: -0.6, z: -10 };
    const motor: MotorView = {
      pos,
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      mode: 'swim',
      modeTime: 1,
      grounded: false,
      wallNormal: null,
      height: 1.7,
      sneaking: false,
      sprinting: false,
      dodgeInvulnerable: false,
      center: () => ({ x: pos.x, y: pos.y + 1.02, z: pos.z }),
    };
    const ds: MotorDirective[] = [];
    const step = (pressed: boolean) => {
      const i = w.input([], pressed ? ['attack'] : []);
      ds.push(w.kit.combat.update(w.sim.context(i, FIXED_DT), w.p, motor));
    };
    // swinging at air: the finisher whiffs (its longer recovery) before the 4th press may start a new combo
    const total2 = COMBAT.swipes[2].startup + COMBAT.swipes[2].active + COMBAT.swipes[2].recovery + DEPTH.whiffRecoverExtra + DEPTH.mashStartupExtra;
    for (let k = 0; k < 4; k++) {
      step(true);
      // chain points for 0 → 1 → 2; after the finisher let it run out before the 4th press
      for (let n = 0; n < (k < 2 ? stepAt(COMBAT.comboChainFrom) : stepAt(total2) + 2) - 1; n++) step(false);
    }
    const swipes = w.events('swipe');
    expect(swipes.map((e) => e.comboIndex)).toEqual([0, 1, 2, 0]);
    expect(swipes.every((e) => !e.air)).toBe(true);
    expect(ds.some((d) => d.anim?.anim === 'airSwipe')).toBe(false);
    expect(ds.filter((d) => d.anim?.anim === 'swipe').length).toBeGreaterThan(0);
    expect(ds.every((d) => d.setVelY === undefined)).toBe(true);
    expect(ds.every((d) => d.setVelXZ === undefined)).toBe(true);
  });
});

describe('swim hardening (v2.1)', () => {
  /** Drive combat directly with a fake MotorView (main's motors never report 'swim'); the StubPlayer is `self`. */
  const rig = (mode: MotorView['mode'], grounded: boolean, at = AT(-20, -10), dummies: Parameters<typeof arena>[2] = []) => {
    const w = arena(at, 0, dummies);
    w.settle();
    const pos = { ...w.p.pos };
    const motor = {
      pos,
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      mode,
      modeTime: 1,
      grounded,
      wallNormal: null,
      height: 1.7,
      sneaking: false,
      sprinting: false,
      dodgeInvulnerable: false,
      center: () => ({ x: pos.x, y: pos.y + 1.02, z: pos.z }),
    } as { -readonly [K in keyof MotorView]: MotorView[K] };
    const ds: MotorDirective[] = [];
    const step = (pressed: Action[] = [], down: Action[] = [], released: Action[] = []) => {
      const i = w.input(down, pressed, released);
      ds.push(w.kit.combat.update(w.sim.context(i, FIXED_DT), w.p, motor));
    };
    return { w, motor, ds, step };
  };

  it('a swim motor that reports grounded gets no forced swipe drive', () => {
    const { w, ds, step } = rig('swim', true);
    step(['attack']);
    for (let n = 0; n < 20; n++) step();
    expect(w.events('swipe')).toHaveLength(1);
    expect(ds.every((d) => d.setVelXZ === undefined)).toBe(true);
  });

  it('an air swipe that reaches the water ends there: no late hit, no pogo (control: in the air it hits and pogoes)', () => {
    for (const splash of [false, true]) {
      const { w, motor, ds, step } = rig('air', false, AT(-20, 0), [dummy(50, AT(-20, 1.5))]);
      step(['attack']);
      expect(w.events('swipe')[0]).toMatchObject({ air: true });
      if (splash) motor.mode = 'swim';
      for (let n = 0; n < 20; n++) step();
      expect(w.events('hit')).toHaveLength(splash ? 0 : 1);
      expect(ds.some((d) => d.setVelY !== undefined)).toBe(!splash);
      if (splash) expect(w.kit.combat.phase()).toBe('idle');
    }
  });

  it('the charge spin works in the water but requests no drive there', () => {
    const { w, ds, step } = rig('swim', false);
    step(['attack'], ['attack']);
    for (let n = 0; n < 60; n++) step([], ['attack']);
    step([], [], ['attack']);
    const k = ds.length;
    for (let n = 0; n < 40; n++) step();
    expect(w.events('chargeRelease')).toHaveLength(1);
    expect(ds.slice(k - 1).some((d) => d.anim?.anim === 'chargeSpin')).toBe(true);
    expect(ds.every((d) => d.setVelXZ === undefined)).toBe(true);
  });

  it('no plunge from the water: an unaware target 3.8 m below shows no prompt, the prompt button does nothing; a swipe still works', () => {
    for (const mode of ['air', 'swim'] as const) {
      const { w, motor, step } = rig(mode, false, AT(-20, 0), [dummy(50, AT(-20, 1.0), { awareness: 'unaware', hp: 30 })]);
      // feet 3.8 m above the target's feet, 1 m out: an 'above' opening by geometry
      w.p.pos.y = motor.pos.y = 3.8;
      step();
      expect(w.kit.combat.hud().prompt, mode).toBe(mode === 'air' ? 'Assassinate' : null);
      if (mode === 'air') continue;
      step(['interact']); // (E is the shuriken now; `interact` is not read by combat at all)
      expect(w.kit.combat.phase()).toBe('idle');
      expect(w.events('assassinate')).toHaveLength(0);
      for (let n = 0; n < 5; n++) step();
      step(['attack']);
      expect(w.events('swipe')).toHaveLength(1);
      expect(w.events('swipe')[0].air).toBe(false);
    }
  });
});

describe('silent assassinations (MotorDirective.quiet)', () => {
  it('behind kill: quiet on every assassinate step and the player emits no noise', () => {
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.settle();
    w.step(w.input(['sneak']), 10);
    w.clear();
    w.step(w.input(['sneak'], ['attack']));
    const noise: number[] = [w.p.stealth().noiseRadius];
    while (w.kit.combat.phase() !== 'idle') {
      w.step(w.input(['sneak']));
      noise.push(w.p.stealth().noiseRadius);
    }
    expect(w.events('assassinate')).toHaveLength(1);
    const steps = w.directives.filter((d) => d.anim?.anim === 'assassinate');
    expect(steps.length).toBe(stepAt(COMBAT.assassinTime));
    expect(steps.every((d) => d.quiet === true && d.noise === undefined)).toBe(true);
    expect(noise.every((n) => n === 0)).toBe(true);
  });

  it('a plunge started while RUNNING at the ledge is silent from the attack press through the strike pose', () => {
    // run across the 6.4 m cliff ledge (z 79–80) toward its edge, above the unaware dummy; E when the prompt shows
    const w = arena(AT(0, 79.6, 6.45), Math.PI, [dummy(50, AT(0, 77.5), { awareness: 'unaware', hp: 30 })]);
    w.settle();
    let n = 0;
    while (w.kit.combat.hud().prompt === null && n++ < 120) w.step(w.input(['forward']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    expect(w.p.stealth().noiseRadius).toBeGreaterThan(0); // running: audible right up to the press
    w.clear();
    w.step(w.input(['forward'], ['attack']));
    const noise: number[] = [w.p.stealth().noiseRadius];
    n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 120) {
      w.step(w.input(['forward']));
      if (w.kit.combat.phase() !== 'idle') noise.push(w.p.stealth().noiseRadius);
    }
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
    const steps = w.directives.filter((d) => d.anim?.anim === 'assassinate');
    expect(steps.every((d) => d.quiet === true && d.noise === undefined)).toBe(true);
    expect(noise.every((x) => x === 0)).toBe(true);
  });

  it('an aborted plunge is quiet until the abort step, then normal noise returns', () => {
    const w = arena(AT(-20, 0, 5), 0, [dummy(50, AT(-18.6, 0), { awareness: 'unaware', hp: 30 })]);
    w.step();
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.kit.combat.phase()).toBe('plunge');
    w.ds[0].pos.x += 14; // out of reach: the plunge will abort at contact
    let n = 0;
    while (w.kit.combat.phase() === 'plunge' && n++ < 60) w.step();
    const k = w.directives.findIndex((d) => d.anim?.anim !== 'assassinate');
    expect(k).toBeGreaterThan(0);
    expect(w.directives.slice(0, k).every((d) => d.quiet === true)).toBe(true);
    expect(w.directives.slice(k).every((d) => d.quiet === undefined)).toBe(true);
    expect(w.events('assassinate')).toHaveLength(0);
    n = 0;
    while (!w.m.grounded && n++ < 60) w.step();
    w.step(w.input(['forward']), 20);
    expect(w.p.stealth().noiseRadius).toBeGreaterThan(0); // running again: audible
  });
});

const swipeTotalOf = (sp: { startup: number; active: number; recovery: number }) => sp.startup + sp.active + sp.recovery;

for (const [label, whiffLock] of [
  ['plain swipe: the ordinary cancel point', false],
  ['depth ON: a whiff moves the cancel point to the end of its lock (extended boundary)', true],
] as const)
describe(`jump-cancel of a ground swipe (unbuffered: the StubPlayer jumps only on the press step) — ${label}`, () => {
  // these swing at air (a whiff)
  useDepth({ whiffCost: whiffLock });
  const s0 = COMBAT.swipes[0];
  const from = stepAt(Math.max(COMBAT.comboChainFrom, s0.startup + s0.active + (whiffLock ? DEPTH.whiffDodgeLock : 0)));
  /** Swipe 0 from rest; a jump press on tick `pressAt` after the attack press (tick 0), then `rest` empty steps. */
  const run = (pressAt: number, rest: number) => {
    const w = arena(AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), pressAt - 2);
    w.step(w.input(['jump'], ['jump']));
    const atPress = { phase: w.kit.combat.phase(), jumps: w.events('jump').length };
    w.step(emptyInput(), rest);
    return { w, atPress };
  };

  it('never jumps during the active frames (any press tick before the cancel point)', () => {
    for (let k = stepAt(s0.startup); k < from; k++) {
      const { w, atPress } = run(k, from - k - 1); // up to the step before the cancel point
      expect(atPress).toEqual({ phase: 'swipe', jumps: 0 });
      expect(w.events('jump')).toHaveLength(0);
      expect(w.directives.slice(0, from).every((d) => d.allowJump === false)).toBe(true);
    }
  });

  it('a press made more than MOVE.jumpBuffer before the cancel point is dropped: the swipe completes, no jump', () => {
    const early = from - stepAt(MOVE.jumpBuffer) - 1;
    expect(early).toBeGreaterThan(0);
    const { w } = run(early, from + 2 - early);
    expect(w.kit.combat.phase()).toBe('swipe'); // not cancelled at the cancel point: still running past it
    let n = 0;
    while (w.kit.combat.phase() === 'swipe' && n++ < 60) w.step();
    const ran = w.directives.filter((d) => d.anim?.anim === 'swipe');
    expect(stepAt(swipeTotalOf(s0) + (whiffLock ? DEPTH.whiffRecoverExtra : 0)) - ran.length).toBeLessThanOrEqual(1); // it ran its full length
    expect(w.events('jump')).toHaveLength(0);
  });

  it('a press on the cancel point ends the swipe and jumps on that step (combo kept)', () => {
    const { w, atPress } = run(from, 0);
    expect(atPress).toEqual({ phase: 'idle', jumps: 1 });
    expect(w.m.grounded).toBe(false);
    expect(w.kit.combat.comboIndex()).toBe(1); // the next press continues the combo
  });
});

describe('jump-cancel step: no assassination prompt (the jump keeps priority)', () => {
  // the swipe swings away from the dummy (a whiff); the cancel point of a plain swipe is what this pins
  useDepth({ whiffCost: false });
  it('attack + jump on the cancel step with a behind opening: one jump, no assassination, no prompt on that step, the press not replayed', () => {
    AUTO.on = false; // (the row needs a swing that goes the other way: the pick as it was)
    const w = arena(AT(-20, 0), 0, [dummy(50, AT(-20, 3.2), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.sim.physics.setDynamicSolids([wall(9001, -21, 0, -0.9, -19, 3, -0.5)]); // keeps the lunge within reach of its back
    w.settle();
    w.setCamera(Math.PI); // the swipe goes the other way (-Z), away from the dummy
    w.clear();
    const s0 = COMBAT.swipes[0];
    const from = stepAt(Math.max(COMBAT.comboChainFrom, s0.startup + s0.active));
    w.step(w.input([], ['attack'])); // starts a plain swipe while dummy is outside 2.2 m
    w.ds[0].pos.z = 1.2; // enters behind-assassination range during the swipe
    w.step(w.input(['sneak'], [], ['attack']), from - 1);
    expect(w.kit.combat.phase()).toBe('swipe');
    w.step(w.input(['sneak', 'jump', 'attack'], ['jump', 'attack']));
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.events('jump')).toHaveLength(1);
    expect(w.events('assassinate')).toHaveLength(0);
    expect(w.kit.combat.hud().prompt).toBeNull();
    expect(w.m.grounded).toBe(false); // already airborne on the cancel step
    w.step(w.input(['sneak']));
    expect(w.events('assassinate')).toHaveLength(0); // E is not replayed
    // control: the same opening once the swipe has simply ended on the ground shows the prompt
    let n = 0;
    while (!w.m.grounded && n++ < 90) w.step(w.input(['sneak']));
    w.step(w.input(['sneak']), 3);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
  });
});
