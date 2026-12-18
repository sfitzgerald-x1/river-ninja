// STEERING EXPERIMENT tests: the control mapping (unit) + the headless metric scenarios (logged, loosely gated).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { angleDiff } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import { MOVE } from '../mechanics/shared/tuning';
import { buildRiverValley } from '../world';
import { arcRadius, camStats, lockFraming, lookGain, lookingMask, modeShare, PX_PER_360, recentreTime, runScenario, SCENARIOS, time360, uturnTimes } from './metrics';
import { SteerSession } from './session';
import { SteeringController, type SteerSubject } from './steering';

const subj = (o: Partial<SteerSubject> = {}): SteerSubject => ({ mode: 'ground', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, wallNormal: null, sprinting: false, lockTarget: null, ...o });

describe('steering controller', () => {
  it('W runs along the heading; D turns right (yaw decreasing) at a rate that drops with speed', () => {
    const c = new SteeringController(0);
    const i = c.update(scriptedInput(['forward']), subj(), FIXED_DT);
    expect(i.move).toEqual({ x: 0, y: 1 });
    expect(i.cameraYaw).toBe(0);
    for (let k = 0; k < 30; k++) c.update(scriptedInput(['forward', 'right']), subj({ vel: { x: 0, y: 0, z: 8.5 } }), FIXED_DT);
    expect(c.heading).toBeLessThan(0);
    expect(SteeringController.turnRate(MOVE.walkSpeed)).toBeGreaterThan(SteeringController.turnRate(MOVE.runSpeed));
    expect(SteeringController.turnRate(MOVE.runSpeed)).toBeGreaterThan(SteeringController.turnRate(MOVE.sprintSpeed));
  });
  it('A/D never strafe: the move vector stays forward-only while steering', () => {
    const c = new SteeringController(0);
    for (let k = 0; k < 20; k++) expect(c.update(scriptedInput(['forward', 'left']), subj(), FIXED_DT).move.x).toBe(0);
  });
  it('S pivots 180° and keeps running the new way while held', () => {
    const c = new SteeringController(0.3);
    const i = c.update(scriptedInput(['back'], ['back']), subj({ vel: { x: 0, y: 0, z: 8 } }), FIXED_DT);
    expect(Math.abs(angleDiff(0.3 + Math.PI, c.heading))).toBeLessThan(1e-9);
    expect(i.move.y).toBe(1);
  });
  it('standing still, A/D turn on the spot via a faceYaw hint', () => {
    const c = new SteeringController(0);
    for (let k = 0; k < 10; k++) c.update(scriptedInput(['left']), subj(), FIXED_DT);
    expect(c.heading).toBeGreaterThan(0);
    expect(c.hint.faceYaw).toBeCloseTo(c.heading);
  });
  it('on a climb the raw stick is relative to the wall (W = up, A/D = shimmy)', () => {
    const c = new SteeringController(0);
    const i = c.update(scriptedInput(['forward', 'right']), subj({ mode: 'climb', wallNormal: { x: 0, y: 0, z: -1 } }), FIXED_DT);
    expect(i.move.x).toBeGreaterThan(0);
    expect(i.move.y).toBeGreaterThan(0);
    expect(i.cameraYaw).toBeCloseTo(0); // facing the wall (+Z)
  });
  it('locked on: A/D circle-strafe around the target and the body faces it', () => {
    const c = new SteeringController(0);
    const i = c.update(scriptedInput(['right']), subj({ lockTarget: { x: 5, y: 0, z: 0 } }), FIXED_DT);
    expect(i.move).toEqual({ x: 1, y: 0 });
    expect(i.cameraYaw).toBeCloseTo(Math.PI / 2);
    expect(c.hint.faceYaw).toBeCloseTo(Math.PI / 2);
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
    s.step(emptyInput());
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
      const r: Record<string, unknown> = { hybrid: camStats(frames, 'cam', phys), stage1: camStats(frames, 'chase', phys), main: camStats(frames, 'base', phys), modes: modeShare(frames) };
      if (sc.mouse) {
        const mask = lookingMask(frames);
        r.looking = {
          frac: Math.round((mask.filter(Boolean).length / frames.length) * 1000) / 1000,
          hybrid: camStats(frames, 'cam', phys, 10, mask),
          stage1: camStats(frames, 'chase', phys, 10, mask),
          main: camStats(frames, 'base', phys, 10, mask),
          gain: { hybrid: lookGain(frames, 'cam'), stage1: lookGain(frames, 'chase'), main: lookGain(frames, 'base') },
        };
      }
      if (sc.name.startsWith('look-360')) r.time360 = { hybrid: time360(frames, 'cam', 0.5), main: time360(frames, 'base', 0.5), pxPer360: Math.round(PX_PER_360) };
      if (sc.name.startsWith('turn-in-place')) r.time360 = { stage1HoldD: time360(frames, 'chase', 0.5) };
      if (sc.name.startsWith('look-back')) r.recentre = { hybrid: recentreTime(frames, 'cam', 1.4), stage1: recentreTime(frames, 'chase', 1.4), main: recentreTime(frames, 'base', 1.4) };
      if (sc.uturnAt !== undefined) r.uturn = uturnTimes(frames, sc.uturnAt);
      if (sc.arcWindow) r.arc = arcRadius(frames, sc.arcWindow);
      if (sc.enemies) r.lock = lockFraming(frames);
      r.ms = Math.round(performance.now() - t0);
      report[sc.name] = r;
    }
    console.log('STEER_METRICS ' + JSON.stringify(report));
    const look = report['slalom+look'] as { looking: { gain: { hybrid: { gain: number; lagFrames: number } } } };
    expect(look.looking.gain.hybrid.gain).toBeGreaterThan(0.95); // the mouse drives the camera directly
    expect(look.looking.gain.hybrid.lagFrames).toBe(0);
    const arc = report['arc-run'] as { arc: { radius: number } };
    expect(arc.arc.radius).toBeGreaterThan(1.5);
    expect(arc.arc.radius).toBeLessThan(6);
  }, 120_000);
});

describe('hybrid camera (mouse-look + steering)', () => {
  it('the mouse turns the camera at once and never the heading; idle + moving recentres behind', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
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
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
    s.cam.look(-600, 0);
    const y = s.cam.yaw;
    for (let k = 0; k < 120; k++) {
      s.step(emptyInput());
      s.updateCamera(FIXED_DT);
    }
    expect(Math.abs(angleDiff(y, s.cam.yaw))).toBeLessThan(1e-6);
  });
  it('an S pivot swings the camera behind quickly', () => {
    const s = new SteerSession({ level: makeTestLevel(), spawn: { pos: { x: -30, y: 0, z: -20 }, yaw: 0 }, enemies: false });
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
