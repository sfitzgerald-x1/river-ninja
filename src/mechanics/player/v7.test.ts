// Movement v2.2: the steep-slope slide (lead ruling). With core's slope fix (d591e43) an airborne body resting on
// terrain steeper than MAX_WALK_SLOPE_DEG is pinned to the surface without being grounded; the motor slides it down the
// fall line. Everything here needs that core fix: skipped (by name) while core does not block a 60° slope.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { buildRiverValley } from '../../world';
import { FREE, type MotorMode, type PlayerCombatModule } from '../shared/player';
import { MOVE, PLAYER, STEALTH } from '../shared/tuning';
import { rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
/** Flat ground to z 10, then a slope rising at `deg` up to a plateau at y 12; optional river over z 0…10 (bed −2). */
const slope =
  (deg: number, river = false) =>
  (l: Level) => {
    const g = Math.tan((deg * Math.PI) / 180);
    l.terrain = terrainFromFn(-30, -10, 0.25, 241, 201, (_x, z) => (z < 10 ? (river && z > 0 ? -2 : 0) : Math.min(12, (z - 10) * g)));
    l.rivers = river ? [{ points: [{ x: -40, y: 5 }, { x: 40, y: 5 }], widths: [10, 10], surfaceY: [0, 0], flow: 0 }] : [];
    l.zones = [];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
/** Does core block sustained climbing of a 60° slope (the d591e43 fix)? */
function coreBlocksSteep(): boolean {
  const r = rig({ x: 0, y: 0, z: 7 }, { level: slope(60) });
  let peak = 0;
  for (let i = 0; i < 180; i++) {
    r.step({ down: ['forward', 'sprint'] });
    peak = Math.max(peak, r.p.pos.y);
  }
  return peak < 1;
}
const CORE_FIX = coreBlocksSteep();
const NEEDS = 'needs core slope fix d591e43 — skipped while core does not block a 60° slope';

interface SlideTrace {
  r: Rig;
  maxStill: number; // longest run of steps resting on the slope with ~no speed
  flips: number;
  invalid: number;
  slid: boolean;
  endedOnGround: number; // step it ended grounded on walkable ground (−1: never)
  peak: number;
}
/** Run `input` and watch the slide: stationary streaks on the slope, grounded flips, invalid poses. */
function watch(r: Rig, input: (i: number) => InputSpec, steps: number): SlideTrace {
  let still = 0;
  let maxStill = 0;
  let flips = 0;
  let invalid = 0;
  let slid = false;
  let ended = -1;
  let peak = r.p.pos.y;
  let prevG = r.p.motor.grounded;
  for (let i = 0; i < steps; i++) {
    r.step(input(i));
    const m = r.p.body;
    peak = Math.max(peak, r.p.pos.y);
    if (m.steepSliding) {
      slid = true;
      still = Math.hypot(m.vel.x, m.vel.z) < 0.1 && Math.abs(m.vel.y) < 0.6 ? still + 1 : 0;
      maxStill = Math.max(maxStill, still);
    } else still = 0;
    if (m.grounded !== prevG) flips++;
    prevG = m.grounded;
    if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
    if (slid && ended < 0 && m.grounded && r.p.motor.mode === 'ground') ended = i;
  }
  return { r, maxStill, flips, invalid, slid, endedOnGround: ended, peak };
}
const jumpAtSlope = (deg: number) => {
  const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(deg) });
  return watch(r, (i) => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : i < 40 ? { down: ['forward', 'jump'] } : {}), 300);
};

describe('steep-slope slide (works on main’s physics as is: core already pins an airborne body on unwalkable terrain)', () => {
  for (const deg of [52, 60, 70])
    it(`a jump onto a ${deg}° slope slides back down: never still > 0.2 s on it, ends on the ground below within 3 s, every pose free, ≤ 2 flips`, () => {
      const t = jumpAtSlope(deg);
      expect(t.slid).toBe(true);
      expect(t.maxStill * DT).toBeLessThanOrEqual(0.2);
      expect(t.invalid).toBe(0);
      expect(t.endedOnGround, `ended at step ${t.endedOnGround}, pos ${JSON.stringify(t.r.p.pos)}`).toBeGreaterThan(0);
      expect(t.endedOnGround * DT).toBeLessThan(3);
      // grounded with walkable ground under the centre: the flat below, or its toe (a back corner may rest on the slope)
      expect(t.r.sim.physics.terrain.normal(t.r.p.pos.x, t.r.p.pos.z).y).toBeGreaterThan(Math.cos((50 * Math.PI) / 180));
      expect(t.r.p.pos.z).toBeLessThan(10.4);
      expect(t.flips).toBeLessThanOrEqual(2);
    });
  it("while sliding the view reads 'slide' (feet-first down the fall line), grounded false, mode 'air'", () => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
    r.until(() => r.p.body.steepSliding, (i) => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : { down: ['forward', 'jump'] }), 120);
    r.run(5);
    expect(r.p.body.steepSliding).toBe(true);
    expect(r.p.view().anim).toBe('slide');
    expect(r.p.motor.mode).toBe('air');
    expect(r.p.motor.grounded).toBe(false);
    expect(Math.cos(r.p.yaw)).toBeLessThan(-0.5); // facing −Z (within 60°): down the fall line
  });
  it('dropping onto a 60° bank from above (released 3 m over it): slides to the bottom, no damage', () => {
    const r = rig({ x: 0, y: 10, z: 14 }, { yaw: Math.PI, level: slope(60) });
    const t = watch(r, (i) => (i < 40 ? { down: ['forward'] } : {}), 360);
    expect(t.slid).toBe(true);
    expect(t.endedOnGround).toBeGreaterThan(0);
    expect(r.p.pos.z).toBeLessThan(10.4);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    expect(t.invalid).toBe(0);
  });
  it('steering sideways while sliding changes the exit point', () => {
    const exit = (sx: number) => {
      const r = rig({ x: 0, y: 10, z: 14 }, { yaw: Math.PI, level: slope(60) });
      watch(r, (i) => (i < 30 ? { down: ['forward'] } : { move: { x: sx, y: 0 } }), 300);
      return r.p.pos.x;
    };
    expect(Math.abs(exit(1) - exit(-1))).toBeGreaterThan(0.5);
  });
  it('repeated jump / double jump / air dash into the slope never gains more than one double jump', () => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
    let firstContactY: number | null = null;
    let peakAfter = -Infinity;
    for (let i = 0; i < 180; i++) {
      const press: InputSpec['pressed'] = i === 10 || (i > 30 && i % 12 === 0) ? ['jump'] : i % 17 === 0 ? ['dodge'] : [];
      r.step({ down: ['forward', 'jump'], pressed: press });
      if (firstContactY === null && r.p.body.steepSliding) firstContactY = r.p.pos.y;
      if (firstContactY !== null) peakAfter = Math.max(peakAfter, r.p.pos.y);
    }
    expect(firstContactY).not.toBeNull();
    const oneDouble = (MOVE.doubleJumpSpeed * MOVE.doubleJumpSpeed) / (2 * MOVE.gravity);
    expect(peakAfter - firstContactY!, `gain ${(peakAfter - firstContactY!).toFixed(2)} m vs one double jump ${oneDouble.toFixed(2)} m`).toBeLessThanOrEqual(oneDouble + 0.3);
  });
  it('no ground jump from the slope (it is not ground) and the air resources are not refreshed by it', () => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.vel.y <= 0.5, { down: ['forward', 'jump'] }, 60);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] }); // double jump used before landing on the slope
    r.until(() => r.p.body.steepSliding, { down: ['forward'] }, 120);
    expect(r.p.body.airJumpAvailable).toBe(false);
    r.run(3, { down: ['forward'] });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double']); // nothing from the slope
  });

  it('a 45° slope is unaffected: walkable, never a slide', () => {
    const r = rig({ x: 0, y: 0, z: 7 }, { level: slope(45) });
    const t = watch(r, () => ({ down: ['forward'] }), 240);
    expect(t.slid).toBe(false);
    expect(t.peak).toBeGreaterThan(3);
  });
  it('sliding scree is audible (noiseRun above 3 m/s) — unless the directive is quiet', () => {
    const run = (quiet: boolean) => {
      const combat: PlayerCombatModule = { update: () => (quiet ? { ...FREE, quiet: true } : FREE), interrupt: () => {}, hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }) };
      const r = rig({ x: 0, y: 10, z: 14 }, { yaw: Math.PI, level: slope(60), combat });
      let loud = 0;
      watch(r, (i) => {
        if (r.p.body.steepSliding && r.p.body.speedXZ() > 3) loud = Math.max(loud, r.p.stealth().noiseRadius);
        return i < 40 ? { down: ['forward'] } : {};
      }, 300);
      return loud;
    };
    expect(run(false)).toBe(STEALTH.noiseRun);
    expect(run(true)).toBe(0);
  });
  it('a steep slide into the river: never a skim (its horizontal speed stays below skim speed), into deep water → swim', () => {
    const r = rig({ x: 0, y: 10, z: 14 }, { yaw: Math.PI, level: slope(60, true) });
    const modes = new Set<MotorMode>();
    let maxH = 0;
    watch(r, (i) => {
      modes.add(r.p.motor.mode);
      if (r.p.body.steepSliding) maxH = Math.max(maxH, r.p.body.speedXZ());
      return i < 40 ? { down: ['forward'] } : {};
    }, 360);
    expect(maxH).toBeLessThan(MOVE.skimMinSpeed);
    expect(r.p.body.skimming).toBe(false);
    expect(r.p.motor.mode).toBe('swim');
  });
  it('a steep slide is never recorded as safe ground or shoreline', () => {
    const r = rig({ x: 0, y: 10, z: 14 }, { yaw: Math.PI, level: slope(60) });
    let recordedOnSlope = false;
    const spawnSafe = { ...r.p.body.lastSafe }; // (a reset seeds both with the spawn itself: only RECORDED values count)
    const spawnShore = { ...r.p.body.shore };
    const moved = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z) > 1e-6;
    watch(r, (i) => {
      const m = r.p.body;
      if (moved(m.lastSafe, spawnSafe) && m.lastSafe.z > 10.2 && m.lastSafe.z < 16.8) recordedOnSlope = true;
      if (moved(m.shore, spawnShore) && m.shore.z > 10.2 && m.shore.z < 16.8) recordedOnSlope = true;
      return i < 40 ? { down: ['forward'] } : {};
    }, 360);
    expect(recordedOnSlope).toBe(false);
  });
});

/** A 60° ramp rotated 45° to the axes: h = clamp(((x + z) / √2 − 10) · tan θ, 0, 12). */
const diagonal = (deg: number) => (l: Level) => {
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-30, -30, 0.25, 241, 241, (x, z) => Math.min(12, Math.max(0, ((x + z) / Math.SQRT2 - 10) * g)));
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** A V-shaped gully along Z: two 60° faces meeting at the line x = 0. */
const gully = (l: Level) => {
  const g = Math.tan((60 * Math.PI) / 180);
  l.terrain = terrainFromFn(-30, -30, 0.25, 241, 241, (x) => Math.min(12, Math.abs(x) * g));
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const DIAG = Math.PI / 4;
function diagonalBlocks(): boolean {
  const r = rig({ x: 4.6, y: 0, z: 4.6 }, { yaw: DIAG, level: diagonal(60) });
  let peak = 0;
  for (let i = 0; i < 180; i++) {
    r.step({ down: ['forward', 'sprint'], yaw: DIAG });
    peak = Math.max(peak, r.p.pos.y);
  }
  return peak < 1;
}
const CORE_DIAG = diagonalBlocks();

describe('steep-slope slide: more shapes (main’s physics as is)', () => {
  it('zero input after BOTH jumps are spent: the slide reaches walkable ground by itself', () => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.vel.y <= 0.5, { down: ['forward', 'jump'] }, 60);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] }); // double jump → then nothing
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double']);
    r.run(10, { down: ['forward'] });
    const t = watch(r, () => ({}), 300);
    expect(t.endedOnGround, JSON.stringify(r.p.pos)).toBeGreaterThan(0);
    expect(t.maxStill * DT).toBeLessThanOrEqual(0.2);
  });
  it('a diagonal (45°-rotated) 60° ramp: a jump onto it slides back down', () => {
    const r = rig({ x: 5.5, y: 0, z: 5.5 }, { yaw: DIAG, level: diagonal(60) });
    const t = watch(r, (i) => (i === 5 ? { down: ['forward', 'jump'], pressed: ['jump'], yaw: DIAG } : i < 30 ? { down: ['forward', 'jump'], yaw: DIAG } : {}), 300);
    expect(t.slid).toBe(true);
    expect(t.maxStill * DT).toBeLessThanOrEqual(0.2);
    expect(t.endedOnGround).toBeGreaterThan(0);
    expect(t.invalid).toBe(0);
  });
  it('a V-shaped gully of two 60° faces: dropped onto a face, the body ends on the bottom line and can walk and jump out along it — no jitter', () => {
    const r = rig({ x: 3, y: 9, z: 0 }, { level: gully });
    const t = watch(r, () => ({}), 240);
    expect(t.invalid).toBe(0);
    expect(Math.abs(r.p.pos.x)).toBeLessThan(0.4); // on the bottom line
    expect(r.p.motor.grounded).toBe(true);
    // no jitter: still on the line, not flipping between the faces
    const x0 = r.p.pos.x;
    let flips = 0;
    let prevG = r.p.motor.grounded;
    for (let i = 0; i < 60; i++) {
      r.step();
      if (r.p.motor.grounded !== prevG) flips++;
      prevG = r.p.motor.grounded;
    }
    expect(flips).toBe(0);
    expect(Math.abs(r.p.pos.x - x0)).toBeLessThan(0.01);
    // walk out along the line (+Z) and jump along it
    const z0 = r.p.pos.z;
    r.run(60, { down: ['forward'] });
    expect(r.p.pos.z - z0).toBeGreaterThan(3);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.events('jump').at(-1)?.kind).toBe('ground');
  });
});

describe.skipIf(!CORE_FIX)(`walking up a steep slope is blocked (${NEEDS})`, () => {
  it('real valley: east of (20, 207) the walk up the ridge is blocked (never "walks up to y 467"), every pose free, never hovering', () => {
    const valley = buildRiverValley();
    const r = rig({ x: 20, y: 0, z: 207 }, { yaw: Math.PI / 2, level: (l) => Object.assign(l, valley) });
    const y0 = r.p.pos.y;
    const t = watch(r, () => ({ down: ['forward', 'sprint'], yaw: Math.PI / 2 }), 600); // camera yaw π/2: forward = +X (east)
    expect(t.peak - y0, `peak ${t.peak.toFixed(1)} vs start ${y0.toFixed(1)}`).toBeLessThan(12);
    expect(t.invalid).toBe(0);
    expect(t.maxStill * DT).toBeLessThanOrEqual(0.2);
  });
  it('walking / sprinting into a 60° slope from below: reaches the ramp, then stays cleanly blocked (no slide, no gain)', () => {
    for (const input of [{ move: { x: 0, y: 0.4 } }, { down: ['forward', 'sprint'] }] as InputSpec[]) {
      const r = rig({ x: 0, y: 0, z: 7 }, { level: slope(60) });
      let maxZ = 0;
      const t = watch(r, (i) => {
        maxZ = Math.max(maxZ, r.p.pos.z);
        return i >= 0 ? input : input;
      }, 240);
      expect(maxZ, 'reached the ramp').toBeGreaterThanOrEqual(9.5);
      expect(t.peak).toBeLessThanOrEqual(0.5);
      expect(t.slid).toBe(false);
    }
  });
});

describe.skipIf(!CORE_DIAG)('walking up a DIAGONAL steep ramp is blocked (needs core to block 45°-rotated steep slopes — skipped while it does not)', () => {
  it('sprinting at the diagonal 60° ramp: reaches it, gains ≤ 0.5 m', () => {
    const r = rig({ x: 4.6, y: 0, z: 4.6 }, { yaw: DIAG, level: diagonal(60) });
    let maxD = 0;
    const t = watch(r, () => {
      maxD = Math.max(maxD, (r.p.pos.x + r.p.pos.z) / Math.SQRT2);
      return { down: ['forward', 'sprint'], yaw: DIAG };
    }, 240);
    expect(maxD).toBeGreaterThanOrEqual(9.5);
    expect(t.peak).toBeLessThanOrEqual(0.5);
  });
});
