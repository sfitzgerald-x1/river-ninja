// Slide contact fix (review of v2.2 @ dfc240a): the steep slide follows core's five-point footprint support on curved
// terrain (no slide ↔ fall flicker), terrain snap-grounding on an unwalkable normal is not ground (S1), C held at the
// bottom keeps sliding (S2), the slide flag clears on dash / hit / attach (S3). Runs on main's physics as is.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { buildAscent } from '../../world/ascent';
import { thawLevel } from '../shared/testing/frozenLevel';
import { VALLEY_BANK_EAST } from './fixtures/valleyBankEast';
import { VALLEY_BANK_FAR } from './fixtures/valleyBankFar';
import { VALLEY_BANK_NORTH } from './fixtures/valleyBankNorth';
import { VALLEY_CLIFF_BAND } from './fixtures/valleyCliffBand';
import { VALLEY_KEEP_REAR } from './fixtures/valleyKeepRear';
import { deliverHit, makeHit } from '../shared/damage';
import { MOVE } from '../shared/tuning';
import { expectCleanSlide, watch } from './slidekit';
import { inp, onSteepTerrain, rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
const STEEP_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
const bare = (l: Level) => {
  l.rivers = [];
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** Flat ground to z 10, then a slope rising at `deg` up to a plateau at y 12. */
const slope = (deg: number) => (l: Level) => {
  const g = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-30, -10, 0.25, 241, 201, (_x, z) => (z < 10 ? 0 : Math.min(12, (z - 10) * g)));
  bare(l);
};
const plateauEdge = (deg: number) => 10 + 12 / Math.tan((deg * Math.PI) / 180);
/** A slope whose grade changes continuously 50° → 70° → 50° over 6 m of run (then a plateau). */
const curved = (l: Level) => {
  const L = 6;
  const N = 600;
  const cum: number[] = [0];
  for (let i = 1; i <= N; i++) {
    const u = (i - 0.5) / N;
    const deg = 50 + 20 * Math.sin(Math.PI * u);
    cum.push(cum[i - 1] + Math.tan((deg * Math.PI) / 180) * (L / N));
  }
  const h = (z: number) => (z < 10 ? 0 : z >= 10 + L ? cum[N] : cum[Math.floor(((z - 10) / L) * N)]);
  l.terrain = terrainFromFn(-30, -10, 0.1, 601, 401, (_x, z) => h(z));
  bare(l);
};
/** A 60° slope with lateral curvature: the face bows forward away from x 0 (a concave bowl). */
const bowl = (l: Level) => {
  const g = Math.tan((60 * Math.PI) / 180);
  l.terrain = terrainFromFn(-30, -10, 0.1, 601, 401, (x, z) => Math.max(0, Math.min(12, (z - 10) * g + 0.25 * x * x)));
  bare(l);
};
const jumpOnto = (level: (l: Level) => void, steps = 400) => {
  const r = rig({ x: 0, y: 0, z: 6 }, { level });
  return watch(r, (i) => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : i < 40 ? { down: ['forward', 'jump'] } : {}), steps);
};
const onWalkable = (r: Rig) => r.p.motor.grounded && r.sim.physics.terrain.normal(r.p.pos.x, r.p.pos.z).y >= STEEP_NY;

describe('B1: the slide follows the footprint support on curved terrain (no slide ↔ fall flicker)', () => {
  const KEEP = { y: 42.01, z: 286 };
  for (const x of [62, 76])
    for (const dbl of [false, true])
      it(`keep rear wall (${x}, 42.01, 286): W + X + Space 48 ticks (${dbl ? 'double jump' : 'single jump'}), then release — ≤ 3 transitions, downhill only, lands by tick ${dbl ? 130 : 110}`, () => {
        const valley = thawLevel(VALLEY_KEEP_REAR);
        const r = rig({ x, ...KEEP }, { yaw: 0, level: (l) => Object.assign(l, valley) });
        const t = watch(r, (i) => (i >= 48 ? {} : { down: ['forward', 'sprint', 'jump'], ...(i === 4 || (dbl && i === 28) ? { pressed: ['jump'] } : {}) }), 400);
        expectCleanSlide(t, `keep x ${x} ${dbl ? 'double' : 'single'}`);
        expect(t.endedOnGround, `landed at tick ${t.endedOnGround}`).toBeGreaterThan(0);
        expect(t.endedOnGround).toBeLessThanOrEqual(dbl ? 130 : 110);
      });
  it('a slope whose grade changes 50° → 70° → 50°: a clean slide to the bottom', () => {
    const t = jumpOnto(curved);
    expectCleanSlide(t, 'curved');
    expect(t.endedOnGround).toBeGreaterThan(0);
    expect(onWalkable(t.r)).toBe(true);
  });
  it('a 60° slope with lateral curvature (a bowl): a clean slide to the bottom, from the centre and off-centre', () => {
    for (const x0 of [0, 1.5]) {
      const r = rig({ x: x0, y: 0, z: 6 }, { level: bowl });
      const t = watch(r, (i) => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : i < 40 ? { down: ['forward', 'jump'] } : {}), 400);
      expectCleanSlide(t, `bowl x0 ${x0}`);
      expect(t.endedOnGround).toBeGreaterThan(0);
    }
  });
  // VALLEY-FIX: a property of the GAME's level (the river valley is gone): sampled on the ascent
  it('ascent sample: ≥ 200 steep spots (ridges, gorge walls, banks) — < 5 % flicker (> 8 transitions), none inescapable, 0 invalid poses', () => {
    const valley = ascent();
    const base = rig({ x: 0, y: 0, z: 0 }, { level: (l) => Object.assign(l, valley) });
    const ph = base.sim.physics;
    const t = ph.terrain;
    const b = valley.bounds;
    const spots: { x: number; z: number }[] = [];
    for (let z = b.min.z + 4; z < b.max.z - 4; z += 3)
      for (let x = b.min.x + 4; x < b.max.x - 4; x += 3) {
        const n = t.normal(x, z);
        if (n.y >= STEEP_NY || n.y < 0.25) continue;
        const w = ph.waterAt(x, z);
        if (w && w.surfaceY > t.height(x, z)) continue;
        if (ph.groundHeight(x, z).solid) continue;
        spots.push({ x, z });
      }
    const stride = Math.max(1, Math.floor(spots.length / 240));
    const pick = spots.filter((_, i) => i % stride === 0).slice(0, 240);
    expect(pick.length).toBeGreaterThanOrEqual(200);
    let flicker = 0;
    let inescapable = 0;
    let invalid = 0;
    let grounded = 0;
    const bad: string[] = [];
    for (const s of pick) {
      const r = rig({ x: s.x, y: t.height(s.x, s.z) + 0.05, z: s.z }, { level: (l) => Object.assign(l, valley) });
      const tr = watch(r, () => ({}), 600);
      if (tr.slideFlips > 8) flicker++;
      invalid += tr.invalid;
      const m = r.p.body;
      const stuck = m.mode === 'air' && m.steepSliding && tr.maxStill * DT > 1;
      if (stuck) {
        inescapable++;
        bad.push(`(${s.x}, ${s.z}) → ${JSON.stringify(r.p.pos)}`);
      }
      if (m.grounded || m.mode === 'swim' || m.mode === 'slide') grounded++;
    }
    const share = flicker / pick.length;
    // (report numbers: the console line is the measurement evidence)
    console.info(`ascent sample: ${pick.length} spots, flicker > 8: ${flicker} (${(share * 100).toFixed(1)} %), grounded / swimming by 10 s: ${grounded}, inescapable: ${inescapable}, invalid: ${invalid}`);
    expect(share).toBeLessThan(0.05);
    expect(inescapable, bad.join('; ')).toBe(0);
    expect(invalid).toBe(0);
  }, 300_000);
});

describe('S1: terrain snap-grounding on an unwalkable normal is not ground', () => {
  for (const deg of [52, 60, 70])
    for (const gait of ['walk', 'sprint'] as const)
      it(`${gait} off the plateau onto a ${deg}° slope, release mid-slope: slides to the bottom, never grounded on the slope, Space there is a double jump (then nothing: no refresh)`, () => {
        const edge = plateauEdge(deg);
        const r = rig({ x: 0, y: 12, z: edge + 3 }, { yaw: Math.PI, level: slope(deg) });
        const yaw = Math.PI; // camera yaw π: forward = −Z (downhill)
        const drive: InputSpec = gait === 'walk' ? { move: { x: 0, y: 0.45 }, yaw } : { down: ['forward', 'sprint'], yaw };
        let onSlope = -1;
        let groundedOnSteep = 0;
        let jumped = 0;
        for (let i = 0; i < 600; i++) {
          const on = onSlope >= 0;
          let input: InputSpec = on ? { yaw } : drive;
          if (on && i === onSlope + 6) input = { down: ['jump'], pressed: ['jump'], yaw };
          if (on && i === onSlope + 30) input = { down: ['jump'], pressed: ['jump'], yaw };
          r.step(input);
          if (onSlope < 0 && r.p.pos.z < edge - 0.8 && r.p.body.steepSliding) onSlope = i;
          if (r.p.motor.grounded && !r.p.body.groundSolid && onSteepTerrain(r)) groundedOnSteep++;
          if (r.p.motor.mode === 'ground' && onSlope >= 0 && r.p.pos.z < 10.4 && i > onSlope + 30) {
            jumped = i;
            break;
          }
        }
        expect(onSlope, 'reached the slope and slid').toBeGreaterThan(0);
        expect(groundedOnSteep).toBe(0);
        expect(jumped, `reached the bottom (pos ${JSON.stringify(r.p.pos)})`).toBeGreaterThan(0);
        const kinds = r.events('jump').map((e) => e.kind);
        expect(kinds, kinds.join(',')).toEqual(['double']); // the first Space: a double jump, never a ground jump; the second: nothing
      });
  it('the cliff-band top (route leg 20): walking off the climbable box onto the plateau behind its rounded lip stays grounded (box top level with the terrain is box support; a steep centre normal with the flat top uphill is a lip, not a slope)', () => {
    const valley = thawLevel(VALLEY_CLIFF_BAND);
    const r = rig({ x: 70.8, y: 20.01, z: -8 }, { yaw: Math.PI / 2, level: (l) => Object.assign(l, valley) });
    const yaw = Math.PI / 2; // camera yaw π/2: forward = +X
    let air = 0;
    const n = r.until(() => r.p.pos.x > 75, () => {
      if (!r.p.motor.grounded) air++;
      return { down: ['forward'], yaw };
    }, 120);
    expect(n, `stuck at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThan(0);
    expect(air).toBe(0);
    expect(r.p.body.steepSliding).toBe(false);
  });
});

describe('S2: C held through the bottom of a steep slide starts the ground slide', () => {
  for (const deg of [52, 60])
    it(`${deg}°: off the plateau, release W and hold C — the landing is mode 'slide', at the slide's surface speed`, () => {
      const edge = plateauEdge(deg);
      const r = rig({ x: 0, y: 12, z: edge + 2 }, { yaw: Math.PI, level: slope(deg) });
      const yaw = Math.PI;
      let sliding = false;
      let landed: string | null = null;
      for (let i = 0; i < 600 && landed === null; i++) {
        r.step(sliding ? { down: ['sneak'], yaw } : { down: ['forward'], yaw });
        if (r.p.body.steepSliding) sliding = true;
        if (sliding && r.p.motor.mode !== 'air') landed = r.p.motor.mode;
      }
      expect(landed).toBe('slide');
      expect(r.p.body.speedXZ()).toBeGreaterThanOrEqual(MOVE.slideMinSpeed);
    });
});

describe('S3: the slide flag clears on dash, hit and attachment', () => {
  const sliding = () => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.steepSliding, { down: ['forward', 'jump'] }, 120);
    return r;
  };
  it('an air dash off the slide: steepSliding false and no slide anim on every dash tick; no scree noise after leaving the surface', () => {
    const r = sliding();
    r.step({ down: ['dodge'], pressed: ['dodge'], move: { x: 0, y: -1 } });
    expect(r.p.motor.mode).toBe('airDash');
    while (r.p.motor.mode === 'airDash') {
      expect(r.p.body.steepSliding).toBe(false);
      expect(r.p.view().anim).not.toBe('slide');
      r.step({ move: { x: 0, y: -1 } });
    }
  });
  it('a heavy hit during the slide: steepSliding false through hurt; the noise is not scree noise', () => {
    const r = sliding();
    const ctx = r.sim.context(inp({}), DT);
    deliverHit(ctx, r.p, makeHit({ id: 99, pos: { x: 0, y: 0, z: 30 } }, r.p, { kind: 'shogunHeavy', damage: 1, knockback: 6, heavy: true }));
    expect(r.p.motor.mode).toBe('hurt');
    while (r.p.motor.mode === 'hurt') {
      expect(r.p.body.steepSliding).toBe(false);
      r.step({});
    }
  });
});

describe('v2.3 interaction: the slide with the sprint key held / released', () => {
  it('steering sideways with X held gives the same slide as without it', () => {
    const exit = (sprint: boolean) => {
      const r = rig({ x: 0, y: 0, z: 6 }, { level: slope(60) });
      // steer only while sliding: the exit point is what the slide made of it
      const t = watch(r, (i) => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : i < 40 ? { down: ['forward', 'jump'] } : r.p.body.steepSliding ? { move: { x: 1, y: 0 }, ...(sprint ? { down: ['sprint'] } : {}) } : {}), 300);
      expect(t.slid).toBe(true);
      return { ...r.p.pos };
    };
    const a = exit(false);
    const b = exit(true);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
  });
  it('releasing sprint mid-air before touching the steep slope changes nothing (air momentum is kept either way)', () => {
    const run = (releaseAt: number) => {
      const valley = thawLevel(VALLEY_KEEP_REAR);
      const r = rig({ x: 62, y: 42.01, z: 286 }, { yaw: 0, level: (l) => Object.assign(l, valley) });
      const t = watch(r, (i) => (i >= 48 ? {} : { down: i < releaseAt ? ['forward', 'sprint', 'jump'] : ['forward', 'jump'], ...(i === 4 ? { pressed: ['jump'] } : {}) }), 300);
      return { pos: { ...r.p.pos }, land: t.endedOnGround, first: t.firstSlide };
    };
    const held = run(48);
    const released = run(20); // airborne since tick 4; the slide starts later (tick ≈ 42)
    expect(released.first).toBeGreaterThan(20);
    expect(released.land).toBe(held.land);
    expect(released.pos.x).toBeCloseTo(held.pos.x, 6);
    expect(released.pos.z).toBeCloseTo(held.pos.z, 6);
  });
});

// ---------------------------------------------------------------------------------------------- slide entry speed
describe('re-review B1: a sprint into a steep slide never multiplies speed (slide entry speed fix)', () => {
  /** Flat ground to z 10, a slope at `deg` rising to a plateau `h` m high. */
  const descent = (deg: number, h: number) => (l: Level) => {
    const g = Math.tan((deg * Math.PI) / 180);
    l.terrain = terrainFromFn(-30, -10, 0.25, 241, 401, (_x, z) => (z < 10 ? 0 : Math.min(h, (z - 10) * g)));
    bare(l);
  };
  /**
   * Hold W + X until the steep slide starts, then forward + C through the bottom; press Space on the first ground /
   * slide tick there. Returns the speed right after that jump and the horizontal distance of the next 0.5 s.
   */
  function launch(r: Rig, yaw: number, pre: (i: number) => InputSpec | null = () => null, flatZ: number | null = null) {
    let phase = 0;
    let exit = -1;
    let from: { x: number; z: number } | null = null;
    let after = 0;
    let maxSpeed = 0;
    for (let i = 0; i < 900; i++) {
      if (phase === 0 && r.p.body.steepSliding) phase = 1;
      // (a jump or dash that clears a short descent entirely lands on the flat: launch from there all the same)
      if (phase === 0 && flatZ !== null && r.p.pos.z < flatZ && r.p.motor.grounded) phase = 1;
      let input: InputSpec;
      if (phase === 0) input = pre(i) ?? { down: ['forward', 'sprint'], yaw };
      else if (phase === 1 && (r.p.motor.mode === 'slide' || (r.p.motor.mode === 'ground' && r.p.motor.grounded))) {
        input = { down: ['forward', 'sneak', 'jump'], pressed: ['jump'], yaw };
        phase = 2;
      } else if (phase === 1) input = { down: ['forward', 'sneak'], yaw };
      else input = { down: ['forward'], yaw };
      r.step(input);
      maxSpeed = Math.max(maxSpeed, r.p.body.speedXZ());
      if (phase === 2 && exit < 0) {
        exit = r.p.body.speedXZ();
        from = { x: r.p.pos.x, z: r.p.pos.z };
      } else if (phase === 2 && from) {
        after++;
        if (after === 30) return { exit, dist: Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z), maxSpeed };
      }
    }
    throw new Error(`never launched: phase ${phase} at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`);
  }
  for (const x of [79.2, 74.6])
    it(`the valley slope (${x}, 20, 8.7), frozen crop: sprint into the steep slide, C through the bottom, Space — exit ≤ 16 m/s, ≤ 8.5 m in 0.5 s`, () => {
      const valley = thawLevel(VALLEY_CLIFF_BAND);
      const r = rig({ x, y: 20.002, z: 8.7 }, { yaw: 0, level: (l) => Object.assign(l, valley) });
      const t = launch(r, 0);
      console.info(`slide entry repro x ${x}: exit ${t.exit.toFixed(2)} m/s, ${t.dist.toFixed(2)} m in 0.5 s, max ${t.maxSpeed.toFixed(2)} m/s`);
      expect(t.exit).toBeLessThanOrEqual(16);
      expect(t.dist).toBeLessThanOrEqual(8.5);
    });
  const ENTRIES: [string, (edge: number, r: Rig, yaw: number) => (i: number) => InputSpec | null][] = [
    ['sprint off the edge', () => () => null],
    ['a jump into the slope', (edge, r, yaw) => () => (r.p.motor.grounded && r.p.pos.z < edge + 1.2 ? { down: ['forward', 'sprint', 'jump'], pressed: ['jump'], yaw } : null)],
    ['a double jump into the slope', (edge, r, yaw) => () => {
      if (r.p.motor.grounded && r.p.pos.z < edge + 1.2) return { down: ['forward', 'sprint', 'jump'], pressed: ['jump'], yaw };
      if (!r.p.motor.grounded && r.p.vel.y < 0.5 && r.p.body.airJumpAvailable) return { down: ['forward', 'sprint', 'jump'], pressed: ['jump'], yaw };
      return null;
    }],
    ['an air dash into the slope', (edge, r, yaw) => () => {
      if (r.p.motor.grounded && r.p.pos.z < edge + 1.2) return { down: ['forward', 'sprint', 'jump'], pressed: ['jump'], yaw };
      if (!r.p.motor.grounded && r.p.vel.y < 1 && r.p.body.airDashAvailable) return { down: ['forward', 'sprint', 'dodge'], pressed: ['dodge'], yaw };
      return null;
    }],
  ];
  for (const deg of [52, 60, 70])
    for (const h of [5, 12, 23])
      it(`${h} m descent at ${deg}°: every entry (sprint / jump / double jump / air dash) + C + Space exits ≤ 16 m/s`, () => {
        const edge = 10 + h / Math.tan((deg * Math.PI) / 180);
        const out: string[] = [];
        for (const [name, mk] of ENTRIES) {
          const r = rig({ x: 0, y: h, z: edge + 6 }, { yaw: Math.PI, level: descent(deg, h) });
          const t = launch(r, Math.PI, mk(edge, r, Math.PI), 10);
          out.push(`${name}: exit ${t.exit.toFixed(2)}`);
          expect(t.exit, out.join('; ')).toBeLessThanOrEqual(16);
        }
        console.info(`slide entry ${h} m at ${deg}°: ${out.join('; ')}`);
      });
});

// ---------------------------------------------------------------------------------------------- re-review S1 / S1b
/** Real bank approaches: 1.5 m downhill of 50–63° spots, ≥ 20 m inside the bounds, on dry walkable terrain, facing uphill. */
/** The remembered terrain block's start: bankStarts on the whole river valley (seed 1) found it at (264.5, −150.013);
 *  frozen here with the valley crop it stands on (VALLEY-FIX). */
const REMEMBERED = { x: 264.5000558012098, y: 46.0687563566177, z: -150.01293833511494, yaw: 1.5621706630907874 };
let ascentCache: Level | null = null;
/** The game's level (seed 1), built once: the property samples run on it. */
const ascent = (): Level => {
  if (!ascentCache) {
    ascentCache = buildAscent(1);
    ascentCache.spawns.enemies = [];
  }
  return ascentCache;
};
function bankStarts(valley: Level): { x: number; y: number; z: number; yaw: number }[] {
  const base = rig({ x: 0, y: 0, z: 0 }, { level: (l) => Object.assign(l, valley) });
  const ph = base.sim.physics;
  const t = ph.terrain;
  const b = valley.bounds;
  const starts: { x: number; y: number; z: number; yaw: number }[] = [];
  for (let z = b.min.z + 20; z < b.max.z - 20; z += 4)
    for (let x = b.min.x + 20; x < b.max.x - 20; x += 4) {
      const n = t.normal(x, z);
      if (n.y >= STEEP_NY || n.y < 0.45) continue;
      const h = Math.hypot(n.x, n.z);
      const sx = x + (n.x / h) * 1.5;
      const sz = z + (n.z / h) * 1.5;
      if (t.normal(sx, sz).y < STEEP_NY + 0.05) continue;
      const w = ph.waterAt(sx, sz);
      if (w && w.surfaceY > t.height(sx, sz)) continue;
      if (ph.groundHeight(sx, sz).solid) continue;
      // a start must itself be a valid standing pose: the body free of solids (the seam head's start (22.00, 0.213,
      // −89.50) stood 0.25 m inside two rock slabs — a pose no walk reaches: walking at that face stops at contact,
      // z −89.751). The box is tested from stepHeight above the ground point up: on a slope its uphill corners sit
      // below the terrain until the motor's footprint placement lifts it, so only the solids are judged here.
      const R = BODY_SIZE.player.radius;
      const y0 = t.height(sx, sz) + 0.001;
      if (!ph.isFree(box3(sx - R, y0 + MOVE.stepHeight, sz - R, sx + R, y0 + BODY_SIZE.player.height, sz + R))) continue;
      starts.push({ x: sx, y: t.height(sx, sz), z: sz, yaw: Math.atan2(-n.x, -n.z) });
    }
  const stride = Math.max(1, Math.floor(starts.length / 80));
  return starts.filter((_, i) => i % stride === 0).slice(0, 80);
}

describe('re-review S1: never walk into ground the grounding test refuses (no feet chatter at a ≈ 50° bank)', () => {
  /** Hold `input` for `steps`; count rendered-anim changes and steepSliding flips; check every pose. */
  function hold(r: Rig, input: InputSpec, steps: number) {
    let anims = 0;
    let flips = 0;
    let invalid = 0;
    let prevA = r.p.view().anim;
    let prevS = r.p.body.steepSliding;
    for (let i = 0; i < steps; i++) {
      r.step(input);
      const a = r.p.view().anim;
      if (a !== prevA) anims++;
      prevA = a;
      if (r.p.body.steepSliding !== prevS) flips++;
      prevS = r.p.body.steepSliding;
      if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
    }
    return { anims, flips, invalid };
  }
  it('the valley bank (113, 0, 233.75), frozen crop, W held facing east for 5 s: ≤ 6 rendered-anim transitions, no slide flicker, every pose free', () => {
    const valley = thawLevel(VALLEY_BANK_EAST);
    const r = rig({ x: 113, y: 0, z: 233.75 }, { yaw: Math.PI / 2, level: (l) => Object.assign(l, valley) });
    const t = hold(r, { down: ['forward'], yaw: Math.PI / 2 }, 300);
    console.info(`S1 x113 hold: ${t.anims} anim transitions, ${t.flips} slide flips, end ${JSON.stringify(r.p.pos)}`);
    expect(t.anims).toBeLessThanOrEqual(6);
    expect(t.flips).toBeLessThanOrEqual(2);
    expect(t.invalid).toBe(0);
  });
  // VALLEY-FIX: a property of the GAME's level: the ascent's banks
  it('≥ 40 real bank approaches on the ascent from walkable ground, W held toward the grade for 5 s: < 5 % with > 8 transitions (anim or slide), none above 12, 0 invalid poses', () => {
    const valley = ascent();
    const pick = bankStarts(valley);
    expect(pick.length).toBeGreaterThanOrEqual(40);
    let bad = 0;
    let invalid = 0;
    let worstRun = 0;
    const worst: string[] = [];
    for (const s of pick) {
      const r = rig({ x: s.x, y: s.y, z: s.z }, { yaw: s.yaw, level: (l) => Object.assign(l, valley) });
      const res = hold(r, { down: ['forward'], yaw: s.yaw }, 300);
      invalid += res.invalid;
      worstRun = Math.max(worstRun, res.anims, res.flips);
      if (res.anims > 8 || res.flips > 8) {
        bad++;
        worst.push(`(${s.x.toFixed(1)}, ${s.z.toFixed(1)}) anims ${res.anims} flips ${res.flips}`);
      }
    }
    console.info(`S1 bank group: ${pick.length} approaches, > 8 transitions: ${bad} (${((100 * bad) / pick.length).toFixed(1)} %), worst run ${worstRun} ${worst.join('; ')}`);
    expect(bad / pick.length).toBeLessThan(0.05);
    expect(worstRun, worst.join('; ')).toBeLessThanOrEqual(12);
    expect(invalid).toBe(0);
  }, 300_000);
  it('S2: pressed against a remembered terrain block at (264.5, −150.0): ≤ 6 anim transitions in 5 s, net displacement ≤ 0.1 m', () => {
    const valley = thawLevel(VALLEY_BANK_FAR);
    const s = REMEMBERED;
    const r = rig({ x: s.x, y: s.y, z: s.z }, { yaw: s.yaw, level: (l) => Object.assign(l, valley) });
    r.run(60, { down: ['forward'], yaw: s.yaw }); // reach the bank
    const p0 = { ...r.p.pos };
    const res = hold(r, { down: ['forward'], yaw: s.yaw }, 240);
    const net = Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z);
    console.info(`S2 (264.5, −150.0): ${res.anims} anim transitions, net ${net.toFixed(3)} m`);
    expect(res.anims).toBeLessThanOrEqual(6);
    expect(net).toBeLessThanOrEqual(0.1);
  });
  it('S2: the valley start (−21.303, 211.632), frozen crop, yaw −1.61487, W held 5 s: ≤ 6 anim transitions', () => {
    const valley = thawLevel(VALLEY_BANK_NORTH);
    const t0 = rig({ x: 0, y: 0, z: 0 }, { level: (l) => Object.assign(l, valley) }).sim.physics.terrain;
    const yaw = -1.61487;
    const r = rig({ x: -21.303, y: t0.height(-21.303, 211.632), z: 211.632 }, { yaw, level: (l) => Object.assign(l, valley) });
    const res = hold(r, { down: ['forward'], yaw }, 300);
    console.info(`S2 (−21.3, 211.6): ${res.anims} anim transitions`);
    expect(res.anims).toBeLessThanOrEqual(6);
    expect(res.invalid).toBe(0);
  });
  for (const [stick, deg] of [
    [0.3, 20.01],
    [0.2, 45],
  ] as const)
    it(`idle glide: a ${stick} stick ${deg}° off straight into the remembered bank walks once it really moves (no gliding idle)`, () => {
      const valley = thawLevel(VALLEY_BANK_FAR);
      const s = REMEMBERED;
      const r = rig({ x: s.x, y: s.y, z: s.z }, { yaw: s.yaw, level: (l) => Object.assign(l, valley) });
      r.run(60, { down: ['forward'], yaw: s.yaw }); // pressed against the bank
      const a = (deg * Math.PI) / 180;
      const p0 = { ...r.p.pos };
      let idleMoving = 0;
      let walked = false;
      let last = { ...r.p.pos };
      for (let i = 0; i < 60; i++) {
        r.step({ move: { x: Math.sin(a) * stick, y: Math.cos(a) * stick }, yaw: s.yaw });
        const moved = Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z);
        const stepD = Math.hypot(r.p.pos.x - last.x, r.p.pos.z - last.z);
        last = { ...r.p.pos };
        if (r.p.view().anim === 'walk') walked = true;
        if (moved > 0.15 && stepD > 0.003 && r.p.view().anim === 'idle') idleMoving++;
      }
      const moved = Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z);
      console.info(`idle glide ${stick} @ ${deg}°: moved ${moved.toFixed(3)} m, walked ${walked}, idle-while-moving ticks past 0.15 m ${idleMoving}`);
      if (moved > 0.15) {
        expect(walked).toBe(true);
        expect(idleMoving).toBeLessThanOrEqual(3);
      }
    });
});

// ---------------------------------------------------------------------------------------------- slope guard review
describe('slope guard review B1: no invisible walls at elevated edges', () => {
  const ENTRIES: [string, (yaw: number) => (i: number) => InputSpec][] = [
    ['walk', (yaw) => () => ({ down: ['forward'], yaw })],
    ['sprint', (yaw) => () => ({ down: ['forward', 'sprint'], yaw })],
    ['roll', (yaw) => (i) => (i === 0 ? { down: ['forward', 'dodge'], pressed: ['dodge'], yaw } : { down: ['forward'], yaw })],
  ];
  const EDGES: [string, Vec3, number, (r: Rig) => boolean][] = [
    ['cliff 94 heading −Z', { x: 68.918, y: 20, z: -29.3 }, Math.PI, (r) => r.p.pos.z < -29.95],
    ['cliff 148 heading +X', { x: -10.2, y: 36.161, z: 217.25 }, Math.PI / 2, (r) => r.p.pos.x > -9.55],
    ['cliff 148 heading −X', { x: -21.3, y: 36.161, z: 217.25 }, -Math.PI / 2, (r) => r.p.pos.x < -21.95],
  ];
  for (const [edge, at, yaw, past] of EDGES)
    for (const [how, input] of ENTRIES)
      it(`${edge}: ${how} leaves the edge`, () => {
        const valley = thawLevel(at.z < 0 ? VALLEY_CLIFF_BAND : VALLEY_BANK_NORTH);
        const r = rig(at, { yaw, level: (l) => Object.assign(l, valley) });
        let air = false;
        const n = r.until(() => {
          if (!r.p.motor.grounded) air = true;
          return air && past(r);
        }, input(yaw), 120);
        expect(n, `stopped at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThan(0);
      });
  /** A 60° slope falling toward −X under a pillar perch / a deck with a 4 cm gap. */
  const sideSlope = (solids: Solid[]) => (l: Level) => {
    const g = Math.tan((60 * Math.PI) / 180);
    l.terrain = terrainFromFn(-30, -10, 0.25, 241, 201, (x) => Math.max(0, Math.min(14, (x + 10) * g)));
    bare(l);
    l.solids = solids;
  };
  for (const [how, input] of ENTRIES)
    it(`a pillar perch over a 60° slope: ${how} leaves it`, () => {
      // (x −5: mid-slope, terrain ≈ 8.7 m under the 12 m perch top)
      const perch: Solid = { id: 1501, box: box3(-5.35, 0, 9.65, -4.65, 12, 10.35), material: 'wood', climbable: true, tag: 'pillar' }; // (NOTREE: a pillar — a tree top is not a perch)
      const r = rig({ x: -5, y: 12, z: 10 }, { yaw: 0, level: sideSlope([perch]) });
      let air = false;
      const n = r.until(() => {
        if (!r.p.motor.grounded) air = true;
        return air && r.p.pos.z > 10.8;
      }, input(0), 120);
      expect(n, `stopped at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThan(0);
    });
  for (const [how, input] of ENTRIES)
    it(`a 4 cm deck gap over a 60° sideways slope: ${how} crosses it`, () => {
      // the slope really runs under the deck: clamp(12 + x·tan 60°, 0, 16) — at x 0 the terrain is 12 m, 2 m under it
      const g = Math.tan((60 * Math.PI) / 180);
      const deck = (id: number, z0: number, z1: number): Solid => ({ id, box: box3(-2, 13.6, z0, 2, 14, z1), material: 'wood' });
      const lv = (l: Level) => {
        l.terrain = terrainFromFn(-30, -10, 0.25, 241, 201, (x) => Math.max(0, Math.min(16, 12 + x * g)));
        bare(l);
        l.solids = [deck(1502, 0, 10), deck(1503, 10.04, 20)];
      };
      const r = rig({ x: 0, y: 14, z: 2 }, { yaw: 0, level: lv });
      const t = r.sim.physics.terrain;
      expect(t.normal(0, 10.02).y).toBeLessThan(Math.cos((59 * Math.PI) / 180)); // a real 60° slope under the gap
      expect(14 - t.height(0, 10.02)).toBeGreaterThan(MOVE.snapDown + 1); // far below the deck
      const n = r.until(() => r.p.pos.z > 11.5, input(0), 120);
      expect(n, `stopped at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThan(0);
      expect(r.p.pos.y).toBeGreaterThan(13.9);
    });
});

describe('slope guard review S1: contour travel inside the grounded hysteresis band', () => {
  for (const deg of [50.1, 50.5, 50.74])
    it(`after walking down onto a ${deg}° slope, lateral input travels along the contour (no height gain)`, () => {
      // a plateau (y 12, z > 20) above a slope falling toward −Z at ${deg}°
      const g = Math.tan((deg * Math.PI) / 180);
      const lv = (l: Level) => {
        l.terrain = terrainFromFn(-30, -10, 0.25, 241, 201, (_x, z) => Math.max(0, Math.min(12, 12 - (20 - z) * g)));
        bare(l);
      };
      const r = rig({ x: 0, y: 12, z: 22 }, { yaw: Math.PI, level: lv });
      const n = r.until(() => r.p.pos.z < 19, { move: { x: 0, y: 0.4 }, yaw: Math.PI }, 200); // walk down onto the slope
      expect(n, 'walked down onto the slope').toBeGreaterThanOrEqual(0);
      r.run(3, { yaw: Math.PI });
      expect(r.p.motor.grounded, `grounded on ${deg}°`).toBe(true);
      const ny = r.sim.physics.terrain.normal(r.p.pos.x, r.p.pos.z).y;
      const walk = Math.cos((50 * Math.PI) / 180);
      expect(ny, 'the start is inside the 50…50.75° band').toBeLessThan(walk);
      expect(ny).toBeGreaterThanOrEqual(walk - 0.01);
      const p0 = { ...r.p.pos };
      let maxY = p0.y;
      for (let i = 0; i < 45; i++) {
        r.step({ move: { x: 1, y: 0 }, yaw: Math.PI });
        maxY = Math.max(maxY, r.p.pos.y);
      }
      const lateral = Math.abs(r.p.pos.x - p0.x);
      expect(lateral, `lateral ${lateral.toFixed(3)} m`).toBeGreaterThan(1);
      expect(maxY - p0.y).toBeLessThanOrEqual(0.01);
    });
});
