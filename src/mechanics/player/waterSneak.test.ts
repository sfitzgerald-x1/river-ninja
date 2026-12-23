// SNEAKING THROUGH SHALLOW WATER (the Lead's rule): whoever sneaks through water he can wade makes the noise of sneaking
// on land and moves at MOVE.waterSneakMul × his sneaking speed. Walking, running and sprinting in water, swimming and the
// step of a landing in water stay as they were.
// The test level's stream at x 35: wading water from z 46.5 to 53.5, at most 0.71 m deep.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import type { MotorMode } from '../shared/player';
import { MOVE, STEALTH } from '../shared/tuning';
import { rig, type InputSpec, type Rig } from './testkit';

const WET: Vec3 = { x: 35, y: 0, z: 47.5 };
const DRY: Vec3 = { x: 0, y: 0, z: 0 };
const SNEAK: InputSpec = { down: ['forward', 'sneak'] };

interface Sample {
  wading: boolean;
  sneaking: boolean;
  noise: number;
  speed: number;
  z: number;
}

/** `skip` steps of `keys`, then one sample per step for `n` more. */
function sample(r: Rig, keys: InputSpec, skip: number, n: number): Sample[] {
  r.run(skip, keys);
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    r.step(keys);
    const s = r.p.stealth();
    out.push({ wading: r.p.body.wading, sneaking: s.sneaking, noise: s.noiseRadius, speed: r.p.body.speedXZ(), z: r.p.pos.z });
  }
  return out;
}

/** Put the body in the air with a velocity (test-only hook, as in v2.test.ts). */
function launch(r: Rig, pos: Vec3, vel: Vec3): void {
  Object.assign(r.p.body.pos, pos);
  Object.assign(r.p.body.vel, vel);
  r.p.body.grounded = false;
  (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
}

describe('sneaking through shallow water', () => {
  it('is as quiet as the same keys on dry land, step for step', () => {
    const wet = sample(rig(WET), SNEAK, 30, 60);
    const dry = sample(rig(DRY), SNEAK, 30, 60);
    expect(wet.every((s) => s.wading && s.sneaking), 'he sneaks in the water on every step').toBe(true);
    expect(dry.some((s) => s.wading), 'the twin is on dry land').toBe(false);
    expect(dry.every((s) => s.sneaking), 'the twin sneaks').toBe(true);
    expect(Math.min(...wet.map((s) => s.speed)), 'he moves: his silence is not that of standing still').toBeGreaterThan(0.5);
    expect(wet.map((s) => s.noise)).toEqual(dry.map((s) => s.noise));
    expect(new Set(wet.map((s) => s.noise))).toEqual(new Set([STEALTH.noiseSneak]));
  });

  it('settles at sneakSpeed × waterSneakMul, never above it: 50 m in less than 30 s', () => {
    const want = MOVE.sneakSpeed * MOVE.waterSneakMul;
    const wet = sample(rig(WET), SNEAK, 30, 60);
    expect(wet.every((s) => s.wading)).toBe(true);
    for (const [i, s] of wet.entries()) {
      expect(Math.abs(s.speed - want), `step ${i}: ${s.speed.toFixed(3)} m/s, wanted ${want.toFixed(3)}`).toBeLessThanOrEqual(0.02);
      expect(s.speed, `step ${i}: never above the cap`).toBeLessThanOrEqual(want + 1e-6);
    }
    // the ground he really covers (59 steps between the first and the last sample), not only his velocity
    const covered = (wet[wet.length - 1].z - wet[0].z) / ((wet.length - 1) / 60);
    expect(50 / covered, `50 m at ${covered.toFixed(3)} m/s`).toBeLessThan(30);
  });

  it('control: at waterSpeedMul the speed row would fail', () => {
    const now = MOVE.sneakSpeed * MOVE.waterSneakMul;
    const old = MOVE.sneakSpeed * MOVE.waterSpeedMul;
    const wet = sample(rig(WET), SNEAK, 30, 60);
    expect(wet.every((s) => s.wading)).toBe(true);
    const msg = `sneaking in water: ${now.toFixed(2)} m/s by waterSneakMul, ${old.toFixed(2)} m/s by waterSpeedMul`;
    expect(Math.min(...wet.map((s) => Math.abs(s.speed - old))), msg).toBeGreaterThan(0.02);
    expect(50 / old, msg).toBeGreaterThan(30);
  });
});

describe('unchanged in water', () => {
  // (light stick: walkSpeed is the cap below half stick, and the stick scales it. A sprint that wades is held at
  //  12.5 × 0.6 = 7.5 m/s, inside the RUN noise band: noiseRun, not noiseSprint)
  const gaits: { name: string; keys: InputSpec; speed: number; noise: number }[] = [
    { name: 'walking (stick 0.49): walkSpeed × 0.49 × waterSpeedMul, noiseWalk × waterNoiseMul', keys: { move: { x: 0, y: 0.49 } }, speed: MOVE.walkSpeed * 0.49 * MOVE.waterSpeedMul, noise: STEALTH.noiseWalk * MOVE.waterNoiseMul },
    { name: 'running: runSpeed × waterSpeedMul, noiseRun × waterNoiseMul', keys: { down: ['forward'] }, speed: MOVE.runSpeed * MOVE.waterSpeedMul, noise: STEALTH.noiseRun * MOVE.waterNoiseMul },
    { name: 'sprinting: sprintSpeed × waterSpeedMul, noiseRun × waterNoiseMul', keys: { down: ['forward', 'sprint'] }, speed: MOVE.sprintSpeed * MOVE.waterSpeedMul, noise: STEALTH.noiseRun * MOVE.waterNoiseMul },
  ];
  for (const g of gaits)
    it(g.name, () => {
      const wading = sample(rig(WET), g.keys, 15, 20).filter((s) => s.wading); // (only the steps in which he wades)
      expect(wading.length, 'he waded').toBeGreaterThan(10);
      for (const s of wading) {
        expect(s.sneaking).toBe(false);
        expect(s.noise).toBe(g.noise);
        expect(s.speed).toBeCloseTo(g.speed, 2);
      }
    });

  it('a moving sneaker landing in shallow water from 1.5 m is heard on the step of the landing (noiseWalk), then quiet', () => {
    // stick 0.4: 3.4 m/s in the air, inside the walk band. On the step of the landing itself the motor has him upright
    // and does not yet call him wading (both are set by the next grounded step): noiseWalk, without waterNoiseMul
    const keys: InputSpec = { down: ['sneak'], move: { x: 0, y: 0.4 } };
    const r = rig(WET);
    const bed = r.sim.physics.terrain.height(WET.x, WET.z);
    launch(r, { x: WET.x, y: bed + 1.5, z: WET.z }, { x: 0, y: 0, z: MOVE.sneakSpeed });
    const airborne = r.until(() => r.p.motor.grounded, keys, 60);
    expect(airborne, 'he fell').toBeGreaterThan(5);
    expect(r.events('land')).toHaveLength(1);
    const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
    expect(w, 'he landed in the stream').not.toBeNull();
    expect(w!.depth, 'in water he can wade').toBeLessThan(MOVE.shallowDepth);
    expect(r.p.pos.y, 'his feet are under the surface').toBeLessThan(w!.surfaceY);
    expect(r.p.stealth().noiseRadius, 'the step of the landing').toBe(STEALTH.noiseWalk);
    const after = sample(r, keys, 0, 30);
    expect(after.every((s) => s.wading && s.sneaking), 'he sneaks on in the water').toBe(true);
    expect(Math.min(...after.map((s) => s.speed)), 'moving').toBeGreaterThan(0.5);
    expect(after.map((s) => s.noise)).toEqual(after.map(() => STEALTH.noiseSneak));
  });

  it('swimming with sneak held: noiseWalk', () => {
    const r = rig({ x: -6, y: -1.4, z: 50 });
    r.run(15, SNEAK);
    for (let i = 0; i < 20; i++) {
      r.step(SNEAK);
      expect(r.p.motor.mode).toBe('swim');
      expect(r.p.body.speedXZ()).toBeGreaterThan(0.5);
      expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseWalk);
    }
  });
});
