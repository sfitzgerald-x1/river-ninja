// STEERING tests: the input mapping (unit), the port with the game's own camera, the hybrid camera (stage 1.5), and the
// headless metric scenarios (logged as STEER_METRICS, loosely gated).
import { describe, expect, it } from 'vitest';
import type { InputState } from '../core/contract';
import { FIXED_DT, moveDirWorld } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { angleDiff, yawOf } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import type { PlayerCombatModule } from '../mechanics/shared/player';
import { FREE } from '../mechanics/shared/player';
import { MOVE } from '../mechanics/shared/tuning';
import { buildRiverValley } from '../world';
import { SteerDriver } from './driver';
import { aimError, arcRadius, camStats, lockFraming, lookGain, lookingMask, modeShare, PX_PER_360, recentreTime, runScenario, SCENARIOS, time360, uturnTimes, type AimVariant } from './metrics';
import { SteerSession } from './session';
import { SteeringController, type SteerSubject } from './steering';

const subj = (o: Partial<SteerSubject> = {}): SteerSubject => ({ mode: 'ground', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, wallNormal: null, sprinting: false, lockTarget: null, ...o });
const withCam = (i: InputState, yaw: number): InputState => ({ ...i, cameraYaw: yaw });
/** World yaw the motor will move along. */
const wishYaw = (i: InputState) => yawOf(moveDirWorld(i));

describe('steering controller', () => {
  it('W runs along the heading whatever the camera does; the camera yaw passes through untouched', () => {
    for (const cam of [0, 1.2, Math.PI, -2]) {
      const c = new SteeringController(0.4);
      const i = c.update(withCam(scriptedInput(['forward']), cam), subj({ yaw: 0.4 }), FIXED_DT);
      expect(i.cameraYaw).toBe(cam);
      expect(Math.abs(angleDiff(0.4, wishYaw(i)))).toBeLessThan(1e-9);
    }
  });
  it('D turns right (yaw decreasing) at a rate that drops with speed; A/D never strafe', () => {
    const c = new SteeringController(0);
    let i = emptyInput();
    for (let k = 0; k < 30; k++) i = c.update(withCam(scriptedInput(['forward', 'right']), 1), subj({ vel: { x: 0, y: 0, z: 8.5 } }), FIXED_DT);
    expect(c.heading).toBeLessThan(0);
    expect(Math.abs(angleDiff(c.heading, wishYaw(i)))).toBeLessThan(1e-9); // still straight along the heading
    expect(SteeringController.turnRate(MOVE.walkSpeed)).toBeGreaterThan(SteeringController.turnRate(MOVE.runSpeed));
    expect(SteeringController.turnRate(MOVE.runSpeed)).toBeGreaterThan(SteeringController.turnRate(MOVE.sprintSpeed));
  });
  it('S pivots 180° and keeps running the new way while held', () => {
    const c = new SteeringController(0.3);
    const i = c.update(withCam(scriptedInput(['back'], ['back']), 0.3), subj({ vel: { x: 0, y: 0, z: 8 } }), FIXED_DT);
    expect(Math.abs(angleDiff(0.3 + Math.PI, c.heading))).toBeLessThan(1e-9);
    expect(Math.abs(angleDiff(0.3 + Math.PI, wishYaw(i)))).toBeLessThan(1e-9);
  });
  it('standing still, A/D turn on the spot via a faceYaw hint', () => {
    const c = new SteeringController(0);
    for (let k = 0; k < 10; k++) c.update(scriptedInput(['left']), subj(), FIXED_DT);
    expect(c.heading).toBeGreaterThan(0);
    expect(c.hint.faceYaw).toBeCloseTo(c.heading);
  });
  it('on a climb the raw stick passes through exactly as on main (W = up, A/D = shimmy)', () => {
    const c = new SteeringController(0);
    const raw = withCam(scriptedInput(['forward', 'right']), 0.7);
    const i = c.update(raw, subj({ mode: 'climb', wallNormal: { x: 0, y: 0, z: -1 } }), FIXED_DT);
    expect(i.move.x).toBeCloseTo(Math.SQRT1_2); // the raw stick, normalised like core Input's
    expect(i.move.y).toBeCloseTo(Math.SQRT1_2);
    expect(i.cameraYaw).toBe(0.7);
  });
  it('locked on: A/D circle-strafe around the target and the body faces it', () => {
    const c = new SteeringController(0);
    const i = c.update(withCam(scriptedInput(['right']), 2), subj({ lockTarget: { x: 5, y: 0, z: 0 } }), FIXED_DT);
    // the target is at yaw π/2; "right" of that line is yaw 0
    expect(Math.abs(angleDiff(0, wishYaw(i)))).toBeLessThan(1e-9);
    expect(c.hint.faceYaw).toBeCloseTo(Math.PI / 2);
  });
  it('the raw stick is kept for combat (camera-relative), clamped to length 1', () => {
    const c = new SteeringController(0);
    c.update(withCam(scriptedInput(['forward', 'right']), 1), subj(), FIXED_DT);
    expect(Math.hypot(c.rawMove.x, c.rawMove.y)).toBeCloseTo(1);
    expect(c.rawMove.x).toBeGreaterThan(0);
  });
  it('through the real motor: holding W+D carves a smooth arc (no 90° snap)', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
    for (let k = 0; k < 60; k++) s.step(scriptedInput(['forward']));
    let maxStep = 0;
    let prev = s.player.yaw;
    for (let k = 0; k < 60; k++) {
      s.step(scriptedInput(['forward', 'right']));
      maxStep = Math.max(maxStep, Math.abs(angleDiff(prev, s.player.yaw)));
      prev = s.player.yaw;
    }
    expect(maxStep).toBeLessThan(0.1); // < 6° per step
    expect(angleDiff(0, s.player.yaw)).toBeLessThan(-1); // turned right a good way
  });
});

describe('the port: steering movement with the game camera', () => {
  it('looking around never changes where you run', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
    for (let k = 0; k < 120; k++) {
      s.cam.look(k < 60 ? 25 : -40, 0); // sweep the view right, then left
      s.step(scriptedInput(['forward']));
      s.updateCamera(FIXED_DT);
    }
    expect(Math.abs(angleDiff(0, yawOf(s.player.vel)))).toBeLessThan(0.02);
    expect(Math.abs(angleDiff(0, s.steer.heading))).toBeLessThan(1e-9);
  });
  it('combat sees the TRUE camera yaw and the raw camera-relative stick; its queued dodge still reaches the motor', () => {
    const d = new SteerDriver(0);
    let seen: InputState | null = null;
    const inner: PlayerCombatModule = {
      update: (ctx) => {
        seen = ctx.input;
        ctx.input.pressed.dodge = true; // combat's dodge queue writes the press for the motor
        return FREE;
      },
      interrupt: () => {},
      hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
    };
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
    const raw = withCam(scriptedInput(['forward', 'right']), 1.1);
    const motorInput = d.steer.update(raw, subj(), FIXED_DT);
    const w = d.wrapCombat(inner);
    w.update(s.sim.context(motorInput, FIXED_DT), s.player, s.player.motor);
    expect(seen!.cameraYaw).toBe(1.1);
    expect(seen!.move).toEqual(d.steer.rawMove);
    expect(motorInput.pressed.dodge).toBe(true);
  });
});

const env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe('steer metrics (headless scripted bot)', () => {
  it('runs every scenario and reports', () => {
    const test = makeTestLevel();
    let valley: ReturnType<typeof makeTestLevel> | null = null;
    const report: Record<string, unknown> = {};
    for (const sc of SCENARIOS) {
      if (sc.level === 'valley' && !env.STEER_VALLEY) continue;
      const level = sc.level === 'valley' ? (valley ??= buildRiverValley()) : test;
      const t0 = performance.now();
      const frames = runScenario(sc, level);
      const phys = new SteerSession({ level, enemies: false }).sim.physics;
      // port = steering + the game camera ('cam'); hybrid = stage 1.5's camera; stage1 = the chase camera
      const r: Record<string, unknown> = { port: camStats(frames, 'cam', phys), hybrid: camStats(frames, 'hybrid', phys), stage1: camStats(frames, 'chase', phys), modes: modeShare(frames) };
      const mask = sc.mouse ? lookingMask(frames) : null;
      if (sc.keysMain) {
        // the game BEFORE the port: its own camera-relative movement, same camera, same mouse, a stick-toward-waypoint bot
        const before = runScenario(sc, level, { steering: false });
        r.mainBefore = camStats(before, 'cam', phys);
        r.modesBefore = modeShare(before);
        if (sc.mouse) r.mainBeforeLooking = camStats(before, 'cam', phys, 10, lookingMask(before));
      }
      if (mask) {
        r.looking = {
          frac: Math.round((mask.filter(Boolean).length / frames.length) * 1000) / 1000,
          port: camStats(frames, 'cam', phys, 10, mask),
          hybrid: camStats(frames, 'hybrid', phys, 10, mask),
          gain: { port: lookGain(frames, 'cam'), hybrid: lookGain(frames, 'hybrid'), stage1: lookGain(frames, 'chase') },
        };
      }
      if (sc.name.startsWith('look-360')) r.time360 = { port: time360(frames, 'cam', 0.5), hybrid: time360(frames, 'hybrid', 0.5), pxPer360: Math.round(PX_PER_360) };
      if (sc.name.startsWith('turn-in-place')) r.time360 = { stage1HoldD: time360(frames, 'chase', 0.5) };
      if (sc.name.startsWith('look-back')) r.recentre = { port: recentreTime(frames, 'cam', 1.4), hybrid: recentreTime(frames, 'hybrid', 1.4), stage1: recentreTime(frames, 'chase', 1.4) };
      if (sc.uturnAt !== undefined) r.uturn = uturnTimes(frames, sc.uturnAt);
      if (sc.arcWindow) r.arc = arcRadius(frames, sc.arcWindow);
      if (sc.enemies) r.lock = lockFraming(frames);
      r.ms = Math.round(performance.now() - t0);
      report[sc.name] = r;
    }
    // attack aim against the crosshair (combat owns the rule: with it, every case is ~0°)
    const aim: Record<string, unknown> = {};
    for (const v of ['stand', 'run W', 'run W+D', 'sprint W'] as AimVariant[]) for (const d of [0, 90, 180]) aim[`${v} @${d}°`] = aimError(test, d, v);
    report.aim = aim;
    console.log('STEER_METRICS ' + JSON.stringify(report));
    const look = report['slalom+look'] as { looking: { gain: { port: { gain: number; lagFrames: number } } } };
    expect(look.looking.gain.port.gain).toBeGreaterThan(0.95); // the mouse drives the game camera directly
    expect(look.looking.gain.port.lagFrames).toBe(0);
    const arc = report['arc-run'] as { arc: { radius: number } };
    expect(arc.arc.radius).toBeGreaterThan(1.5);
    expect(arc.arc.radius).toBeLessThan(6);
  }, 180_000);
});

describe('stage 1.5 hybrid camera (?hybrid)', () => {
  it('the mouse turns the camera at once and never the heading; idle + moving recentres behind', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false, camera: 'hybrid' });
    for (let k = 0; k < 30; k++) {
      s.step(scriptedInput(['forward']));
      s.updateCamera(FIXED_DT);
    }
    const before = s.cam.yaw;
    s.cam.look(400, 0); // ≈ 60° right
    s.step(scriptedInput(['forward']));
    s.updateCamera(FIXED_DT);
    expect(angleDiff(before, s.cam.yaw)).toBeLessThan(-0.9);
    expect(Math.abs(angleDiff(0, s.steer.heading))).toBeLessThan(1e-9); // looking never steers
    for (let k = 0; k < 150; k++) {
      s.step(scriptedInput(['forward']));
      s.updateCamera(FIXED_DT);
    }
    expect(Math.abs(angleDiff(s.cam.yaw, s.player.yaw))).toBeLessThan(0.1); // recentred behind
  });
  it('standing still, the camera stays where the player left it', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false, camera: 'hybrid' });
    s.cam.look(-600, 0);
    const y = s.cam.yaw;
    for (let k = 0; k < 120; k++) {
      s.step(emptyInput());
      s.updateCamera(FIXED_DT);
    }
    expect(Math.abs(angleDiff(y, s.cam.yaw))).toBeLessThan(1e-6);
  });
  it('an S pivot swings the camera behind quickly', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false, camera: 'hybrid' });
    for (let k = 0; k < 90; k++) {
      s.step(scriptedInput(['forward']));
      s.updateCamera(FIXED_DT);
    }
    let t = 0;
    for (let k = 0; k < 120; k++) {
      s.step(scriptedInput(['back'], k === 0 ? ['back'] : []));
      s.updateCamera(FIXED_DT);
      t += FIXED_DT;
      if (Math.abs(angleDiff(s.cam.yaw, Math.PI)) < 0.35) break;
    }
    expect(t).toBeLessThan(0.8);
  });
});
