// Movement v2: re-review findings a–h (+ the world reviewer's safe-ground repro) and water (plan §2 "Water").
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { clamp } from '../../core/math';
import { thawLevel } from '../shared/testing/frozenLevel';
import { VALLEY_FALLS } from './fixtures/valleyFalls';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, forwardFromYaw, type Vec3 } from '../../core/math';
import { FREE, ROOTED, type MotorDirective, type MotorMode, type MotorView, type PlayerCombatModule } from '../shared/player';
import { flatLevel, singleWall } from './kickkit';
import { MOVE, PLAYER, STEALTH } from '../shared/tuning';
import { jumpOnto, rig, type InputSpec, type Rig, onTop, reach } from './testkit';

// ------------------------------------------------------------------------------------------------- water fixtures
/** A clean level: heightfield terrain, one river, optional zones / solids, no checkpoints, no enemies. */
function fixture(terrain: { ox: number; oz: number; cols: number; rows: number; h: (x: number, z: number) => number }, river: { points: { x: number; y: number }[]; width: number; surfaceY: number[] }, zones: Level['zones'] = [], solids: Solid[] = []) {
  return (l: Level) => {
    l.terrain = terrainFromFn(terrain.ox, terrain.oz, 1, terrain.cols, terrain.rows, terrain.h);
    l.rivers = [{ points: river.points, widths: river.points.map(() => river.width), surfaceY: river.surfaceY, flow: 0 }];
    l.zones = zones;
    l.solids = solids;
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
}
/** Reviewer fixture "SLOPING BANK": river along X at z 40, width 12, surface 0, deepWater box over it. */
const bankLevel = (slope: number) =>
  fixture(
    { ox: -40, oz: 0, cols: 81, rows: 81, h: (_x, z) => clamp((Math.abs(z - 40) - 6) * slope, -2, 2) },
    { points: [{ x: -60, y: 40 }, { x: 60, y: 40 }], width: 12, surfaceY: [0, 0] },
    [{ id: 900, kind: 'deepWater', box: box3(-25, -5, 34, 25, 0, 46) }],
  );
/** Reviewer fixture "SUBMERGED SLIDE" / "UNLIMITED CHAIN": a 50 m-wide river along +Z, the bed dropping to −2 m. */
const channelLevel = (bridge: boolean) =>
  fixture(
    { ox: -40, oz: -30, cols: 81, rows: 181, h: (_x, z) => clamp(-0.35 * z, -2, 0.1) },
    { points: [{ x: 0, y: -40 }, { x: 0, y: 200 }], width: 50, surfaceY: [0, 0] },
    [],
    bridge ? [{ id: 901, box: box3(-8, 0.3, 6, 8, 0.65, 15), material: 'wood' }] : [],
  );
const channelRig = (bridge = false) => rig({ x: 0, y: 0, z: -15 }, { level: channelLevel(bridge) });
/** Put the body just above the water with a velocity, airborne (the next steps cross the surface). Test-only hook. */
function launch(r: Rig, pos: Vec3, vel: Vec3) {
  Object.assign(r.p.body.pos, pos);
  Object.assign(r.p.body.vel, vel);
  r.p.body.grounded = false;
  (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
}
/** Seconds of continuous skimming from the first skim frame, with no input held (+ the speed on that frame). */
function skimDuration(r: Rig): number {
  r.until(() => r.p.body.skimming, {}, 30);
  v0 = r.p.body.speedXZ();
  let t = 0;
  while (r.p.body.skimming && t < 5) {
    r.step();
    t += DT;
  }
  return t;
}
let v0 = 0;
/** Steps until `cond`, asserting the body never overlaps a solid / the terrain and never moves > 1 m in one tick. */
function guarded(r: Rig, cond: () => boolean, input: (i: number) => InputSpec, n: number): number {
  let prev = { ...r.p.pos };
  for (let i = 0; i < n; i++) {
    r.step(input(i));
    expect(r.sim.physics.isFree(r.p.bounds()), `invalid pose at step ${i}: ${JSON.stringify(r.p.pos)} ${r.p.motor.mode}`).toBe(true);
    const d = Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z);
    expect(d, `teleport at step ${i}`).toBeLessThan(1);
    expect(r.p.pos.y - prev.y, `vertical jump at step ${i}`).toBeLessThan(0.4);
    prev = { ...r.p.pos };
    if (cond()) return i;
  }
  return -1;
}

const DT = FIXED_DT;
const EAST = -Math.PI / 2; // camera yaw whose forward is −X
const MEADOW = { x: -15, y: 0, z: 0 };
const POOL = box3(-24, -4, 44, -12, -0.4, 56);
const overlaps = (a: ReturnType<typeof box3>, b: ReturnType<typeof box3>) =>
  a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;

function combatRig(spawn: Vec3, opts: { yaw?: number; settle?: number; level?: (l: Level) => void } = {}) {
  let decide: (m: MotorView) => MotorDirective = () => FREE;
  const seen: { grounded: boolean; mode: MotorMode }[] = [];
  const interrupts: string[] = [];
  const combat: PlayerCombatModule = {
    update: (_c, _s, m) => {
      seen.push({ grounded: m.grounded, mode: m.mode });
      return decide(m);
    },
    interrupt: (r) => interrupts.push(r),
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
  const r = rig(spawn, { ...opts, combat });
  return { ...r, seen, interrupts, set: (f: (m: MotorView) => MotorDirective) => (decide = f), fixed: (d: MotorDirective) => (decide = () => d) };
}

// ================================================================================================= Part 1
describe('a: a dodge start drops the cancelled action for the whole step', () => {
  it('an immediate backward roll out of a forward swipe drive moves backward on its first tick', () => {
    const r = combatRig(MEADOW);
    const swipe: MotorDirective = { ...FREE, setVelXZ: { x: 0, z: 5 }, snapYaw: 0, anim: { anim: 'swipe', time: 0, progress: 0.1 } };
    r.fixed(swipe);
    r.run(3);
    const z0 = r.p.pos.z;
    r.step({ down: ['back'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('dodge');
    expect(r.events('dodge')[0].dir.z).toBeLessThan(-0.99);
    expect(r.p.pos.z).toBeLessThan(z0); // not +0.083 m first
  });
  it('the same for an air dash', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(4, { down: ['jump'] });
    r.fixed({ ...FREE, setVelXZ: { x: 0, z: 5 }, anim: { anim: 'airSwipe', time: 0, progress: 0.1 } });
    const z0 = r.p.pos.z;
    r.step({ down: ['back'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    expect(r.p.pos.z).toBeLessThan(z0);
  });
});

describe('b: support is resolved before combat on the first update', () => {
  it('combat sees a grounded motor on tick one (meadow, no settle)', () => {
    const r = combatRig(MEADOW, { settle: 0 });
    r.step({ pressed: ['attack'] });
    expect(r.seen[0]).toEqual({ grounded: true, mode: 'ground' });
  });
  it('a first-tick Space on the hill slope (25, 0, 20) is a ground jump', () => {
    const r = rig({ x: 25, y: 0, z: 20 }, { settle: 0 });
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
  });
  it('after a respawn too', () => {
    const r = combatRig(MEADOW);
    r.p.respawn({ x: 25, y: 0, z: 20 }, r.sim.context(emptyInput(), DT));
    r.seen.length = 0;
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.seen[0]).toEqual({ grounded: true, mode: 'ground' });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
  });
});

describe('c: safe ground over water, dynamic support, local search', () => {
  it('the log bridge and the stepping stones at z 48 / 51 are safe spots', () => {
    const r = rig(MEADOW);
    expect(r.p.body.isSafeSpot({ x: -1, y: 0.301, z: 50 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: 8, y: 0.201, z: 48 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: 8, y: 0.201, z: 51 })).toBe(true);
    expect(r.p.body.isSafeSpot({ x: -6, y: -1.39, z: 50 })).toBe(false); // feet in deep water
  });
  it('a dynamic (moving) solid is never safe ground', () => {
    const lift: Solid = { id: 777, box: box3(-17, 0, -2, -13, 2, 2), material: 'wood' };
    const r = rig(MEADOW);
    r.sim.physics.setDynamicSolids([lift]);
    expect(r.p.body.isSafeSpot({ x: -15, y: 2.001, z: 0 })).toBe(false);
  });
  it('falling off the bridge into the deep pool returns you to the bridge', () => {
    const r = rig({ x: -1, y: 0.31, z: 45 }); // camera yaw 0: forward = +Z along the deck
    r.run(40, { down: ['forward'], move: { x: 0, y: 0.4 } });
    expect(r.p.pos.y).toBeCloseTo(0.3, 1);
    const onDeck = { ...r.p.body.lastSafe };
    expect(onDeck.y).toBeCloseTo(0.3, 1);
    r.p.pos.x = -18; // into the deep pool
    r.p.pos.y = -2;
    r.p.pos.z = 50;
    r.step();
    expect(r.events('playerDamaged')).toHaveLength(0); // (v5.0: water never hurts)
    expect(r.p.hazardReturns).toBe(1);
    expect(Math.hypot(r.p.pos.x - onDeck.x, r.p.pos.z - onDeck.z)).toBeLessThan(0.01);
    expect(r.p.pos.y).toBeCloseTo(0.3, 1);
  });
  for (const [bank, spawn, yaw] of [
    ['south', { x: -18, y: 0, z: 36 }, 0],
    ['north', { x: -18, y: 0, z: 64 }, Math.PI],
  ] as const)
    it(`sloping ${bank} bank of the pool: the return lands within 3 m of where the player left dry ground`, () => {
      const r = rig(spawn, { yaw });
      let lastDry: Vec3 = { ...r.p.pos };
      r.until(() => r.p.hazardReturns > 0, () => {
        const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
        if (!w || r.p.pos.y > w.surfaceY) lastDry = { ...r.p.pos };
        return { down: ['forward'], yaw, move: { x: 0, y: 0.5 } };
      }, 600);
      expect(r.p.hazardReturns).toBe(1);
      expect(r.events('playerDamaged')).toHaveLength(0);
      expect(Math.hypot(r.p.pos.x - lastDry.x, r.p.pos.z - lastDry.z)).toBeLessThan(3);
      expect(overlaps(r.p.bounds(), POOL)).toBe(false);
    });
  it('when the recorded spot itself fails validation, a nearby ring spot is used before any checkpoint', () => {
    const r = rig({ x: -18, y: 0, z: 36 });
    r.run(10);
    // corrupt the recorded spots: put them into the pool margin; the ring search must find dry ground within 3 m
    r.p.body.lastSafe = { x: -18, y: 0, z: 43.4 };
    r.p.body.shore = { x: -18, y: 0, z: 43.4 };
    r.p.pos.x = -18;
    r.p.pos.y = -2;
    r.p.pos.z = 50;
    r.step();
    expect(Math.hypot(r.p.pos.x + 18, r.p.pos.z - 43.4)).toBeLessThanOrEqual(3.01);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(true);
  });
});

describe('d: overhanging tops', () => {
  it('the fort tower top (0.6 m roof slab over the face) is auto-mantled from (17, 0, 177)', () => {
    const r = rig({ x: 17, y: 0, z: 177 });
    // walk at the tower (W), jump onto its face from 1.5 m out (climbs attach only from the air), hold W
    let jumped = -1;
    const n = reach(r, () => onTop(r, 12.6), (i) => {
      if (jumped < 0 && r.p.motor.grounded && r.p.pos.z > 182) jumped = i;
      return jumped < 0 ? { down: ['forward'] } : jumpOnto()(i - jumped);
    }, 900, 'standing on the fort tower top (y 12.6)');
    expect(n).toBeGreaterThan(0);
    expect(r.p.pos.y).toBeCloseTo(12.6, 1);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  });
});

describe('e: a solid moving into a scripted move aborts it', () => {
  it('a dynamic solid dropped over the vault destination after take-off: abort to the last free pose, no ejection', () => {
    const r = rig({ x: 4, y: 0, z: 13 });
    r.until(() => r.p.motor.mode === 'mantle' && r.p.motor.modeTime > 0.05, { down: ['forward'] }, 200);
    const route = [...r.p.body.mantleRoute()];
    const dest = route[route.length - 1];
    r.sim.physics.setDynamicSolids([{ id: 778, box: box3(dest.x - 1, dest.y - 0.5, dest.z - 0.6, dest.x + 1, dest.y + 2, dest.z + 1), material: 'wood' }]);
    const p0 = { ...r.p.pos };
    for (let i = 0; i < 30; i++) {
      r.step({ down: ['forward'] });
      expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      expect(Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z)).toBeLessThan(2);
    }
    expect(r.p.motor.mode).not.toBe('mantle');
    expect(r.p.body.mantleRoute()).toHaveLength(0);
  });
});

describe('f: directive matrix with the original direction still held', () => {
  const ATTACHED: { mode: MotorMode; spawn: Vec3; input: InputSpec; first?: InputSpec; ready: (r: Rig) => boolean }[] = [
    { mode: 'climb', spawn: { x: 15, y: 0, z: 78 }, input: { down: ['forward'] }, first: { down: ['forward', 'jump'], pressed: ['jump'] }, ready: (r) => r.p.motor.mode === 'climb' && r.p.pos.y > 4 },
    { mode: 'ledgeHang', spawn: { x: 0.4, y: 0, z: 19 }, input: { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, first: { down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } }, ready: (r) => r.p.motor.mode === 'ledgeHang' },
    { mode: 'wallRun', spawn: { x: 39, y: 0, z: 85 }, input: { down: ['forward', 'sprint'], yaw: EAST }, ready: (r) => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.1 },
  ];
  const REATTACH: MotorMode[] = ['climb', 'ledgeHang', 'wallRun', 'wallSlide'];
  for (const a of ATTACHED)
    for (const which of ['snapYaw', 'snapTo'] as const)
      it(`${which} ends ${a.mode}, keeps the yaw and suppresses re-attachment while ${JSON.stringify(a.input.down)} stays held`, () => {
        const r = combatRig(a.spawn);
        if (a.first && a.mode !== 'climb') r.step(a.first);
        expect(r.until(() => a.ready(r), a.mode === 'climb' ? jumpOnto(a.input) : a.input, 400)).toBeGreaterThanOrEqual(0);
        r.fixed(which === 'snapYaw' ? { ...FREE, snapYaw: 1 } : { ...FREE, snapTo: { ...r.p.pos } });
        r.step(a.input);
        r.fixed(FREE);
        expect(['air', 'ground']).toContain(r.p.motor.mode);
        if (which === 'snapYaw') expect(r.p.yaw).toBeCloseTo(1, 6);
        for (let i = 0; i < Math.floor(MOVE.ledgeRegrabDelay / DT) - 1; i++) {
          r.step(a.input);
          expect(REATTACH).not.toContain(r.p.motor.mode);
        }
      });

  const vaulting = () => {
    const r = combatRig({ x: 4, y: 0, z: 13 });
    r.until(() => r.p.motor.mode === 'mantle' && r.p.motor.modeTime > 0.05, { down: ['forward'] }, 200);
    return r;
  };
  it('mantle / vault: snapTo aborts the move into the air from the valid pose', () => {
    const r = vaulting();
    const y = r.sim.physics.groundHeight(4, 17).y + 0.05;
    r.fixed({ ...FREE, snapTo: { x: 4, y, z: 17 } });
    r.step({ down: ['forward'] });
    expect(['air', 'ground']).toContain(r.p.motor.mode);
    expect(r.p.pos.z).toBeCloseTo(17, 1); // snapped, then one ordinary air step
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  });
  it('mantle / vault: snapYaw and setVelXZ / setVelY are queued and applied on exit', () => {
    const r = vaulting();
    r.fixed({ ...FREE, snapYaw: 2, setVelXZ: { x: 1, z: 2 }, setVelY: 3 });
    r.step({ down: ['forward'] });
    r.fixed(FREE);
    expect(r.p.motor.mode).toBe('mantle');
    expect(r.p.yaw).not.toBeCloseTo(2, 3);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'] }, 60);
    // the exit step applied the queue (then the ground step ran on top of it this same tick is not the case: exit = ground)
    expect(r.p.yaw).toBeCloseTo(2, 6);
    expect(r.p.vel.x).toBeCloseTo(1, 6);
    expect(r.p.vel.z).toBeCloseTo(2, 6);
    expect(r.p.vel.y).toBeCloseTo(3, 6);
  });
  it('ROOTED never affects a scripted move: the vault completes with its exit speed', () => {
    const r = vaulting();
    r.fixed(ROOTED);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'] }, 60);
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.vaultMinSpeed);
  });
  it('air dash: impulses are queued and applied when the dash ends; ROOTED does not stop it', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(4, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    r.fixed(ROOTED);
    r.step({ down: ['forward'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.airDashSpeed, 3);
    r.fixed({ ...FREE, setVelXZ: { x: 3, z: 0 } });
    r.step({ down: ['forward'] });
    r.fixed(FREE);
    expect(r.p.motor.mode).toBe('airDash');
    r.until(() => r.p.motor.mode !== 'airDash', {}, 30);
    expect(r.p.vel.x).toBeCloseTo(3, 0);
  });
});

describe('g: the slide tail is a loud crouch-brake, not a silent sneak', () => {
  it('first grounded frame after a full sprint slide with C held', () => {
    const r = rig(MEADOW);
    r.run(40, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    r.until(() => r.p.motor.mode === 'ground', { down: ['forward', 'sneak'] }, 120);
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.sneakSpeed + 0.5);
    expect(r.p.stealth()).toMatchObject({ sneaking: false, noiseRadius: STEALTH.noiseRun });
    expect(r.p.view().anim).toBe('slide');
    r.until(() => r.p.body.speedXZ() <= MOVE.sneakSpeed + 0.5, { down: ['forward', 'sneak'] }, 60);
    r.step({ down: ['forward', 'sneak'] });
    expect(r.p.stealth()).toMatchObject({ sneaking: true, noiseRadius: 0 });
    expect(r.p.view().anim).toBe('sneak');
  });
});

describe('h: nits', () => {
  it('a neutral dash from vines goes along the facing, not an old wall normal', () => {
    const r = rig({ x: -15, y: 0, z: 18 }, { level: (l) => l.zones.push({ id: 992, kind: 'climb', box: box3(-20, 0, 20, -10, 8, 21) }) });
    r.until(() => r.p.motor.mode === 'climb', jumpOnto(), 120);
    r.run(10, { move: { x: 0, y: 1 } });
    const fwd = forwardFromYaw(r.p.yaw);
    r.step({ pressed: ['dodge'] });
    const dir = r.events('dodge')[0].dir;
    expect(dir.x).toBeCloseTo(fwd.x, 6);
    expect(dir.z).toBeCloseTo(fwd.z, 6);
  });
  it('fresh / stale (v3.1 kicks): the run up counts as that face\'s first height move — a kick off the same face pushes away with NO height, and refills nothing', () => {
    const NORTH0 = 0; // (a plain 10 m wall, face −Z at z 10; head-on sprint from the south)
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: NORTH0, level: flatLevel(singleWall(10)) });
    r.until(() => r.p.motor.mode === 'wallRun', { down: ['forward', 'sprint'], yaw: NORTH0 }, 120);
    expect(r.p.body.runUp).toBe(true);
    r.until(() => r.p.motor.mode !== 'wallRun', { down: ['forward'], yaw: NORTH0 }, 60); // the whole run up
    expect(r.p.motor.grounded).toBe(false);
    const vy0 = r.p.vel.y;
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: NORTH0 });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['wall']);
    expect(r.p.vel.y).toBeLessThanOrEqual(Math.max(vy0, 0) + 1e-6); // no height added (same face as the run up)
    expect(r.p.body.airJumpAvailable).toBe(true); // (still unspent from the ground — kicks never touch it)
    // (a second kick off the same face — or a coplanar piece of it — gives no height either: v16.test.ts › SAME face)
    r.until(() => r.p.motor.grounded, { yaw: NORTH0 }, 120);
    expect(r.events('jump').map((e) => e.kind)).toEqual(['wall']);
  });
});

// ================================================================================================= Part 2: water
describe('water', () => {
  it('wades across the shallow ford (x 35) at 0.6 × speed with splashes and loud footsteps', () => {
    const r = rig({ x: 35, y: 0, z: 38 });
    let wadeSpeed = 0;
    let waded = 0;
    let streak = 0;
    r.until(() => r.p.pos.z > 56, () => {
      if (r.p.body.wading) {
        waded++;
        streak++;
        if (streak > 6) wadeSpeed = Math.max(wadeSpeed, r.p.body.speedXZ()); // after braking into the water (normal decel)
        expect(r.p.motor.mode).toBe('ground');
      } else streak = 0;
      return { down: ['forward'] };
    }, 900);
    expect(waded).toBeGreaterThan(30);
    expect(wadeSpeed).toBeLessThanOrEqual(MOVE.runSpeed * MOVE.waterSpeedMul + 0.01);
    expect(r.events('splash').length).toBeGreaterThan(3);
    expect(r.events('footstep').some((e) => e.surface === 'water')).toBe(true);
    expect(r.events('jump')).toHaveLength(0);
  });
  it('sneaking in shallow water is loud (noise × 2) and there is no slide in water', () => {
    const r = rig({ x: 35, y: 0, z: 46 });
    r.run(30, { down: ['forward', 'sneak'] });
    expect(r.p.body.wading).toBe(true);
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseWalk * MOVE.waterNoiseMul);
    r.run(30, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).not.toBe('slide');
  });
  it('sprints across the stream (x 20) on the water without sinking', () => {
    const r = rig({ x: 20, y: 0, z: 36 });
    let skimmed = 0;
    let sank = false;
    r.until(() => r.p.pos.z > 57, () => {
      const m = r.p.body;
      if (m.skimming) {
        skimmed++;
        expect(r.p.view().anim).toBe('waterSkim');
        const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)!;
        expect(r.p.pos.y).toBeCloseTo(w.surfaceY, 5);
      }
      if (m.mode === 'swim' || m.wading) sank = true;
      return { down: ['forward', 'sprint'] };
    }, 300);
    expect(skimmed).toBeGreaterThan(20);
    expect(sank).toBe(false);
    expect(r.events('splash').length).toBeGreaterThan(3);
    expect(r.p.body.skimming).toBe(false); // ended on the far bank
  });
  it('a water run ends by speed exhaustion: (v0 − 10.5) / skimDecel after its first frame (± 2 frames)', () => {
    const r = channelRig();
    launch(r, { x: 0, y: 0.04, z: 12 }, { x: 0, y: 0, z: MOVE.sprintSpeed });
    const t = skimDuration(r);
    expect(v0).toBeGreaterThan(MOVE.skimMinSpeed + 1);
    const expected = (v0 - MOVE.skimMinSpeed) / MOVE.skimDecel; // from the speed on the first skim frame
    expect(expected).toBeLessThan(MOVE.skimTime);
    expect(Math.abs(t - expected)).toBeLessThanOrEqual(2 * DT + 1e-9);
    r.run(40);
    expect(r.p.motor.mode).toBe('swim');
    expect(r.p.body.skimming).toBe(false);
  });
  it('a water run ends by timer expiry: started at 14 m/s it sinks after exactly skimTime (1.6 s, ± 1 frame)', () => {
    const r = channelRig();
    launch(r, { x: 0, y: 0.04, z: 12 }, { x: 0, y: 0, z: 14 });
    const t = skimDuration(r);
    expect((14 - MOVE.skimMinSpeed) / MOVE.skimDecel).toBeGreaterThan(MOVE.skimTime); // speed would last longer
    expect(Math.abs(t - MOVE.skimTime)).toBeLessThanOrEqual(DT + 1e-9);
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.skimMinSpeed);
    r.run(40);
    expect(r.p.motor.mode).toBe('swim'); // no instant re-skim while still fast
  });
  it('a water run can jump off the surface', () => {
    const r = rig({ x: 20, y: 0, z: 36 });
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 200);
    r.run(5, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('jump').at(-1)?.kind).toBe('ground');
  });
  it('swims in the deep stream (outside the pool zone), at swim speed, then walks out on the bank with no state leaking', () => {
    const r = rig({ x: -6, y: -1.4, z: 50 });
    expect(r.p.motor.mode).toBe('swim');
    expect(r.p.view().anim).toBe('swim');
    r.run(40, { down: ['forward'] });
    expect(r.p.body.speedXZ()).toBeLessThanOrEqual(MOVE.swimSpeed + 0.01);
    r.until(() => r.p.motor.mode === 'ground' && r.p.pos.y > -0.3, { down: ['forward'] }, 600);
    expect(r.p.body.skimming).toBe(false);
    r.run(30, { down: ['forward'] });
    expect(r.p.body.wading).toBe(false);
    expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.runSpeed, 1);
    expect(r.events('playerDamaged')).toHaveLength(0);
    // a normal jump on dry ground afterwards
    const y0 = r.p.pos.y;
    let top = y0;
    r.step({ down: ['jump'], pressed: ['jump'] });
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['jump'] });
      top = Math.max(top, r.p.pos.y);
    }
    expect(top - y0).toBeGreaterThan(2);
  });
  it('jumps out of the water at × 0.8; climbs out onto a stepping stone from the water (mantle)', () => {
    const r = rig({ x: 6, y: -1.4, z: 48 }, { yaw: Math.PI / 2 });
    expect(r.p.motor.mode).toBe('swim');
    const y0 = r.p.pos.y;
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.p.vel.y).toBeCloseTo(MOVE.jumpSpeed * MOVE.waterJumpMul - MOVE.gravity * DT, 3);
    r.until(() => r.p.motor.mode === 'swim' && r.p.pos.y < y0 + 0.2, {}, 120);
    expect(r.until(() => r.p.motor.mode === 'mantle', { down: ['forward'], yaw: Math.PI / 2 }, 200)).toBeGreaterThan(0);
    r.until(() => r.p.motor.mode !== 'mantle', { down: ['forward'], yaw: Math.PI / 2 }, 60);
    expect(r.p.pos.y).toBeCloseTo(0.2, 1);
    expect(r.p.pos.x).toBeGreaterThan(7.4);
  });
  it("the pool's deepWater zone while submerged is still boundary water (v5.0: returned, unhurt)", () => {
    const r = rig({ x: -8, y: -1.4, z: 50 }, { yaw: EAST });
    r.until(() => r.p.hazardReturns > 0, { down: ['forward'], yaw: EAST }, 600);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(true);
    expect(r.p.motor.mode).toBe('ground');
  });
});

// ================================================================================================= v2 review
describe('v2 review B1: sloping hazard banks', () => {
  for (const slope of [0.1, 0.18, 0.3])
    for (const [bank, spawn, yaw] of [
      ['south', { x: 0, y: 0, z: 24 }, 0],
      ['north', { x: 0, y: 0, z: 56 }, Math.PI],
    ] as const)
      it(`slope ${slope}, ${bank} bank: one return (no damage, v5.0) through 4 mercy intervals idle, return ≤ 3 m from the last dry pose`, () => {
        const r = rig(spawn, { yaw, level: bankLevel(slope) });
        let lastDry: Vec3 = { ...r.p.pos };
        r.until(() => r.p.hazardReturns > 0, () => {
          const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
          if (r.p.motor.grounded && (!w || r.p.pos.y > w.surfaceY + 0.02)) lastDry = { ...r.p.pos };
          return { down: ['forward'], yaw };
        }, 900);
        expect(r.p.hazardReturns).toBe(1);
        expect(r.events('playerDamaged')).toHaveLength(0);
        expect(Math.hypot(r.p.pos.x - lastDry.x, r.p.pos.z - lastDry.z)).toBeLessThanOrEqual(3);
        for (let i = 0; i < Math.ceil((4 * PLAYER.hurtInvuln + 1) / DT); i++) {
          r.step();
          expect(r.sim.physics.inZone(r.p.bounds(), 'deepWater')).toBe(false);
        }
        expect(r.events('playerDamaged')).toHaveLength(0);
        expect(r.p.hazardReturns).toBe(1);
        expect(r.p.hp()).toBe(PLAYER.maxHp);
      });
});

describe('v2 review B2: a sprint-slide into a river never travels the bed or pops through a bridge', () => {
  it('SUBMERGED SLIDE fixture: sprint, C once at the shore, keep sprinting, steer diagonally on the next skim frame', () => {
    const r = channelRig(true);
    expect(guarded(r, () => r.p.pos.z > -0.5, () => ({ down: ['forward', 'sprint'] }), 300)).toBeGreaterThanOrEqual(0);
    r.step({ down: ['forward', 'sprint', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('slide');
    guarded(r, () => r.p.motor.mode !== 'slide', () => ({ down: ['forward', 'sprint'] }), 120);
    // never along the bed: the slide ended at the shoreline (feet within the skim tolerance of the surface)
    expect(r.p.pos.y).toBeGreaterThan(-MOVE.skimSurfaceTol - 0.01);
    guarded(r, () => r.p.body.skimming, () => ({ down: ['forward', 'sprint'] }), 5);
    // the rest: diagonal steering, the bridge ahead; never inside it, no ejection
    guarded(r, () => false, () => ({ down: ['forward', 'sprint'], move: { x: -0.7, y: 0.7 } }), 300);
    const b = r.p.bounds();
    expect(b.min.x < 8 && b.max.x > -8 && b.min.z < 15 && b.max.z > 6 && b.min.y < 0.65 && b.max.y > 0.3).toBe(false);
  });
  it('a body that reaches deep water submerged swims up at swim speed; under the bridge it stays collision-resolved below it', () => {
    const r = channelRig(true);
    r.p.teleport({ x: 0, y: -2, z: 10 }, r.sim.context(emptyInput(), DT)); // on the bed, under the bridge
    r.step();
    expect(r.p.motor.mode).toBe('swim');
    guarded(r, () => false, (i) => (i < 60 ? {} : { down: ['forward'] }), 240);
    expect(r.p.body.skimming).toBe(false);
    expect(r.p.motor.mode).toBe('swim');
    expect(r.p.pos.z).toBeGreaterThan(15); // swam out from under it
  });
});

describe('v2 review B3: one water-run budget per departure from dry ground', () => {
  const arc = (v: number) => (2 * v) / MOVE.gravity;
  it('UNLIMITED CHAIN fixture: jump on every skim, double jump near the apex, dash near the next apex — ends swimming in budget', () => {
    const r = channelRig();
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    let t = 0;
    let wasSkim = false;
    let jumps = 0;
    const limit = MOVE.skimTime + arc(MOVE.jumpSpeed) + arc(MOVE.doubleJumpSpeed) + MOVE.airDashTime + 0.2;
    while (r.p.motor.mode !== 'swim' && t < 10) {
      const m = r.p.body;
      const spec: InputSpec = { down: ['forward', 'sprint'] };
      if (m.skimming && !wasSkim) {
        spec.pressed = ['jump'];
        spec.down = ['forward', 'sprint', 'jump'];
        jumps++;
      } else if (m.mode === 'air' && Math.abs(m.vel.y) < 0.6 && m.vel.y <= 0) {
        if (m.airJumpAvailable) spec.pressed = ['jump'];
        else if (m.airDashAvailable) spec.pressed = ['dodge'];
      }
      wasSkim = m.skimming;
      r.step(spec);
      t += DT;
    }
    expect(r.p.motor.mode).toBe('swim');
    expect(t).toBeLessThanOrEqual(limit);
    expect(jumps).toBeGreaterThan(1);
  });
  it('plain jump chaining (Space on every skim contact) ends swimming within skimTime + one jump arc', () => {
    const r = channelRig();
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    let t = 0;
    let wasSkim = false;
    while (r.p.motor.mode !== 'swim' && t < 10) {
      const skim = r.p.body.skimming;
      r.step(skim && !wasSkim ? { down: ['forward', 'sprint', 'jump'], pressed: ['jump'] } : { down: ['forward', 'sprint'] });
      wasSkim = skim;
      t += DT;
    }
    expect(r.p.motor.mode).toBe('swim');
    expect(t).toBeLessThanOrEqual(MOVE.skimTime + arc(MOVE.jumpSpeed) + 0.2);
  });
  it('skim contact restores neither the double jump nor the air dash; 0.5 s of calm swimming restores one of each', () => {
    const r = channelRig();
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    r.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.vel.y <= 0, { down: ['forward', 'sprint'] }, 60);
    r.step({ down: ['forward', 'sprint'], pressed: ['jump'] }); // double jump
    expect(r.events('jump').at(-1)?.kind).toBe('double');
    r.until(() => r.p.body.skimming || r.p.motor.mode === 'swim', { down: ['forward', 'sprint'] }, 120);
    expect(r.p.body.airJumpAvailable).toBe(false);
    // calm = swimming below skim speed (a timer-sunk run may still be faster for a few frames)
    r.until(() => r.p.motor.mode === 'swim' && r.p.body.speedXZ() < MOVE.skimMinSpeed, { down: ['forward', 'sprint'] }, 240);
    r.run(Math.floor(MOVE.swimRecover / DT) - 3);
    expect(r.p.body.airJumpAvailable).toBe(false);
    expect(r.p.body.airDashAvailable).toBe(true); // never used this trip (still the dry-ground one)
    r.run(4);
    expect(r.p.body.airJumpAvailable).toBe(true);
    expect(r.p.body.airDashAvailable).toBe(true);
  });
  it('dry ground restores the budget', () => {
    const r = channelRig();
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    r.until(() => r.p.motor.mode === 'swim', { down: ['forward', 'sprint'] }, 240);
    r.p.teleport({ x: 0, y: 0, z: -15 }, r.sim.context(emptyInput(), DT));
    expect(r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400)).toBeGreaterThan(0);
  });
});

describe('v2 review S1: surface following is limited and collision-checked', () => {
  it('a 30 % descending river: never an invalid pose, skim frames follow ≤ 20 % slope, steeper drops go airborne', () => {
    const surf = (z: number) => (z <= 0 ? 0 : -0.3 * Math.min(z, 30));
    const r = rig({ x: 0, y: 0.1, z: -20 }, {
      level: fixture({ ox: -40, oz: -30, cols: 81, rows: 101, h: (_x, z) => (z < 0 ? 0.1 : surf(z) - 2) }, { points: [{ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 0, y: 30 }, { x: 0, y: 70 }], width: 30, surfaceY: [0, 0, -9, -9] }),
    });
    let prev = { ...r.p.pos };
    let skimFrames = 0;
    let airborneOverWater = 0;
    for (let i = 0; i < 300; i++) {
      const wasSkim = r.p.body.skimming;
      r.step({ down: ['forward', 'sprint'] });
      expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      if (wasSkim && r.p.body.skimming) {
        skimFrames++;
        const run = Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z);
        expect(Math.abs(r.p.pos.y - prev.y)).toBeLessThanOrEqual(MOVE.skimFollowSlope * run + 1e-3);
      }
      if (r.p.motor.mode === 'air' && r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)) airborneOverWater++;
      prev = { ...r.p.pos };
    }
    expect(skimFrames).toBeGreaterThan(0);
    expect(airborneOverWater).toBeGreaterThan(5);
  });
  it('the valley falls (frozen crop): sprinting down the river through the falls (z 220 → 216): no invalid pose, a fall, then swim or the pool hazard', () => {
    const valley = thawLevel(VALLEY_FALLS);
    // a DRY start on the west bank (a fresh water-run budget; the crop's own spawn — its centre — is in the river)
    const r = rig({ x: -20, y: 36.6, z: 228 }, { level: (l) => Object.assign(l, valley) });
    const w = r.sim.physics.waterAt(0, 228)!;
    expect(w).toBeTruthy();
    launch(r, { x: 0, y: w.surfaceY + 0.04, z: 228 }, { x: 0, y: 0, z: -12.5 });
    let top = -Infinity;
    let fell = 0;
    let n = 0;
    for (; n < 400; n++) {
      r.step({ down: ['forward', 'sprint'], yaw: Math.PI });
      expect(r.sim.physics.isFree(r.p.bounds()), `invalid pose at ${JSON.stringify(r.p.pos)} (${r.p.motor.mode})`).toBe(true);
      top = Math.max(top, r.p.pos.y);
      fell = Math.max(fell, top - r.p.pos.y);
      if (r.p.motor.mode === 'swim' || r.p.hazardReturns) break;
    }
    expect(fell).toBeGreaterThan(10);
    expect(r.p.motor.mode === 'swim' || r.p.hazardReturns > 0).toBe(true);
    expect(r.events('playerDamaged')).toHaveLength(0);
  });
});

describe('v2 review S2: late obstruction of a vault', () => {
  // (a full-speed approach is a SPEED vault — 9 frames here — so the obstruction comes at its thirds)
  for (const frame of [3, 6])
    it(`a dynamic solid covering the current pose at speed-vault frame ${frame}: no embedding, no ejection`, () => {
      const r = rig({ x: 4, y: 0, z: 13 });
      r.until(() => r.p.motor.mode === 'mantle', { down: ['forward'] }, 200);
      r.run(frame - 1, { down: ['forward'] });
      expect(r.p.motor.mode).toBe('mantle');
      const p0 = { ...r.p.pos };
      r.sim.physics.setDynamicSolids([{ id: 779, box: box3(p0.x - 1, p0.y - 0.2, p0.z - 0.3, p0.x + 1, p0.y + 2.5, p0.z + 2), material: 'wood' }]);
      for (let i = 0; i < 30; i++) {
        r.step({ down: ['forward'] });
        expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
        expect(Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z)).toBeLessThan(3);
      }
      expect(r.p.motor.mode).not.toBe('mantle');
    });
});

describe('v2 review S3 / S4: combat and Shift in water', () => {
  const skimRig = () => {
    let decide: MotorDirective = FREE;
    const combat: PlayerCombatModule = { update: () => decide, interrupt: () => {}, hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }) };
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channelLevel(false), combat });
    return { r, set: (d: MotorDirective) => (decide = d) };
  };
  it('skimming: a ground swipe drive (setVelXZ) is ignored, the run keeps its speed; snapTo ends the skim', () => {
    const { r, set } = skimRig();
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    set({ ...FREE, setVelXZ: { x: 0, z: 6 }, anim: { anim: 'swipe', time: 0, progress: 0.2 } });
    r.run(10, { down: ['forward', 'sprint'] });
    expect(r.p.body.skimming).toBe(true);
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.skimMinSpeed);
    set({ ...FREE, snapTo: { x: r.p.pos.x, y: r.p.pos.y, z: r.p.pos.z + 0.5 } });
    r.step({ down: ['forward', 'sprint'] });
    set(FREE);
    expect(r.p.body.skimming).toBe(false);
  });
  it('swimming: a positive setVelY (pogo) is ignored and setVelXZ is capped at swim speed', () => {
    const { r, set } = skimRig();
    r.p.teleport({ x: 0, y: -2, z: 20 }, r.sim.context(emptyInput(), DT));
    r.run(60);
    expect(r.p.motor.mode).toBe('swim');
    const y0 = r.p.pos.y;
    set({ ...FREE, setVelY: MOVE.jumpSpeed, setVelXZ: { x: 9, z: 0 } });
    r.step();
    set(FREE);
    expect(r.p.vel.y).toBeLessThan(1);
    expect(r.p.pos.y).toBeLessThan(y0 + 0.05);
    expect(r.p.body.speedXZ()).toBeLessThanOrEqual(MOVE.swimSpeed + 1e-6);
  });
  it('skimming + Shift = an air dash along the wish (i-frames); it ends the run: landing on the water again → swim', () => {
    const { r } = skimRig();
    r.until(() => r.p.body.skimming && r.p.pos.z > 8, { down: ['forward', 'sprint'] }, 400); // over deep water
    r.step({ down: ['forward', 'sprint', 'right'], pressed: ['dodge'], move: { x: 1, y: 0 } });
    expect(r.p.motor.mode).toBe('airDash');
    expect(r.events('dodge').at(-1)?.air).toBe(true);
    expect(r.events('dodge').at(-1)?.dir.x).toBeLessThan(-0.9); // camera yaw 0: right = −X
    r.until(() => r.p.motor.mode !== 'airDash' && r.p.motor.mode !== 'air', { down: ['forward', 'sprint'] }, 120);
    expect(r.p.motor.mode).toBe('swim');
    expect(r.p.body.skimming).toBe(false);
  });
  it('swimming: Shift does nothing (no dodge in deep water)', () => {
    const r = channelRig();
    r.p.teleport({ x: 0, y: -2, z: 20 }, r.sim.context(emptyInput(), DT));
    r.run(60);
    expect(r.p.motor.mode).toBe('swim');
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.events('dodge')).toHaveLength(0);
    expect(r.p.motor.mode).toBe('swim');
  });
});
