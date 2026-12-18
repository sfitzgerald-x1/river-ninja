// STEERING EXPERIMENT tests: the control mapping (unit) + the headless metric scenarios (logged, loosely gated).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { angleDiff } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import { MOVE } from '../mechanics/shared/tuning';
import { buildRiverValley } from '../world';
import { arcRadius, camStats, lockFraming, modeShare, runScenario, SCENARIOS, uturnTimes } from './metrics';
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
      const r: Record<string, unknown> = { chase: camStats(frames, 'cam', phys), mainAutoFollow: camStats(frames, 'base', phys), modes: modeShare(frames) };
      if (sc.uturnAt !== undefined) r.uturn = uturnTimes(frames, sc.uturnAt);
      if (sc.arcWindow) r.arc = arcRadius(frames, sc.arcWindow);
      if (sc.enemies) r.lock = lockFraming(frames);
      r.ms = Math.round(performance.now() - t0);
      report[sc.name] = r;
    }
    console.log('STEER_METRICS ' + JSON.stringify(report));
    const arc = report['arc-run'] as { arc: { radius: number } };
    expect(arc.arc.radius).toBeGreaterThan(1.5);
    expect(arc.arc.radius).toBeLessThan(6);
  }, 120_000);
});
