// Movement pass 4: climbing starts only from the air (user rule), the v2 re-review (RB2, a–g, nit), the seam work
// (MotorView.skimming, MotorDirective.quiet) and the core edge-overlap regressions (RB1).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, clamp, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import type { EnemyActor } from '../shared/enemy';
import { FREE, type MotorDirective, type MotorMode, type PlayerCombatModule } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { jumpOnto, rig, type InputSpec, type Rig, onTop, reach } from './testkit';

const DT = FIXED_DT;
const NORTH = 0; // camera yaw: forward = +Z

// ------------------------------------------------------------------------------------------------- fixtures
const trunk = (id: number, x: number, z: number, w: number, h: number): Solid => ({
  id,
  box: box3(x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2),
  material: 'wood',
  climbable: true,
  tag: 'tree',
});
/** A tree-like trunk on the meadow: 0.6 × 0.6 × 8 m (lead brief) at (−15, 6). */
const TRUNK = trunk(950, -15, 6, 0.6, 8);
/** The lead's tree: 0.7 m wide, 5.5 m tall, climbable, with a 0.7 m perch on top, at (−22, 6). */
const TREE = trunk(951, -22, 6, 0.7, 5.5);
const trees = (l: Level) => l.solids.push(TRUNK, TREE);

function fakeCombat(decide: () => MotorDirective): PlayerCombatModule {
  return { update: () => decide(), interrupt: () => {}, hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }) };
}
function channel(extra: Solid[] = []) {
  return (l: Level) => {
    l.terrain = terrainFromFn(-40, -30, 1, 81, 181, (_x, z) => clamp(-0.35 * z, -2, 0.1));
    l.rivers = [{ points: [{ x: 0, y: -40 }, { x: 0, y: 200 }], widths: [50, 50], surfaceY: [0, 0], flow: 0 }];
    l.zones = [];
    l.solids = extra;
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
}
/** Steps, asserting every pose is free (full body box, no inset) and nothing teleports. */
function strictGuard(r: Rig, input: (i: number) => InputSpec, n: number) {
  let prev = { ...r.p.pos };
  for (let i = 0; i < n; i++) {
    r.step(input(i));
    expect(r.sim.physics.isFree(r.p.bounds()), `invalid pose at step ${i}: ${JSON.stringify(r.p.pos)} (${r.p.motor.mode})`).toBe(true);
    expect(Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z), `teleport at step ${i}`).toBeLessThan(1);
    prev = { ...r.p.pos };
  }
}

// ================================================================================================= (II) climbing from the air only
describe('(II) climbing starts only from the air', () => {
  const FACES: { name: string; spawn: Vec3; level?: (l: Level) => void; face: (r: Rig) => number; narrow?: boolean }[] = [
    { name: 'tree trunk (0.6 m)', spawn: { x: -15, y: 0, z: 2.5 }, level: trees, face: () => TRUNK.box.min.z, narrow: true },
    { name: '12 m cliff', spawn: { x: 15, y: 0, z: 76.5 }, face: () => 80 },
    { name: '8 m fort wall', spawn: { x: -10, y: 0, z: 146.5 }, face: () => 150 },
  ];
  const GAITS: [string, InputSpec][] = [
    ['walking', { move: { x: 0, y: 0.4 } }],
    ['running', { down: ['forward'] }],
    ['sprinting', { down: ['forward', 'sprint'] }],
  ];
  for (const f of FACES)
    for (const [gait, input] of GAITS)
      it(`${gait} into the ${f.name} on the ground for 2 s: never climbs${f.narrow ? ', never wall-runs' : ''}; the body stops at the face`, () => {
        const r = rig(f.spawn, { yaw: NORTH, level: f.level });
        const modes = new Set<MotorMode>();
        for (let i = 0; i < Math.round(2 / DT) + 60; i++) {
          r.step(input);
          modes.add(r.p.motor.mode);
        }
        expect(modes.has('climb')).toBe(false);
        if (f.narrow) expect(modes.has('wallRun')).toBe(false);
        expect(r.p.motor.mode).toBe('ground');
        expect(r.p.body.speedXZ()).toBeLessThan(0.5);
        expect(f.face(r) - (r.p.pos.z + 0.35)).toBeLessThan(0.05); // against the face
        const z = r.p.pos.z;
        r.run(20, input);
        expect(Math.abs(r.p.pos.z - z)).toBeLessThan(1e-3); // no jitter
      });
  for (const f of FACES)
    it(`jumping into the ${f.name} while holding toward it climbs within that airtime`, () => {
      const r = rig(f.spawn, { yaw: NORTH, level: f.level });
      let jumped = -1;
      let climbedAirborne = false;
      r.until(() => r.p.motor.mode === 'climb', (i) => {
        if (jumped < 0 && f.face(r) - r.p.pos.z < 1.6) jumped = i;
        if (r.p.motor.mode === 'ground' && jumped >= 0 && i > jumped + 2) throw new Error('landed before climbing');
        return jumped < 0 ? { down: ['forward'] } : jumpOnto()(i - jumped);
      }, 400);
      climbedAirborne = r.p.motor.mode === 'climb';
      expect(climbedAirborne).toBe(true);
      expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
    });
  // (pass 5, B1: a grounded HEAD-ON sprint at a climbable face no longer wall-runs at all — see v4.test.ts; the only
  // grounded wall run on a climbable face is a glancing run ALONG it)
  it('a glancing wall run along the climbable cliff ends in a wall slide / fall, never a climb', () => {
    const yaw = 0.8;
    const r = rig({ x: 8, y: 0, z: 70 }, { yaw });
    r.until(() => r.p.motor.mode === 'wallRun', { down: ['forward', 'sprint'], yaw }, 200);
    expect(r.p.motor.mode).toBe('wallRun');
    const seen = new Set<MotorMode>();
    r.until(() => r.p.motor.grounded, () => {
      seen.add(r.p.motor.mode);
      return { down: ['forward', 'sprint'], yaw };
    }, 300);
    expect(seen.has('climb')).toBe(false);
  });
  it('a wall jump off that run, then an air dash back onto the face, climbs (the wall jump made it a jumped airtime)', () => {
    const yaw = 0.8;
    const r = rig({ x: -20, y: 0, z: 70 }, { yaw }); // west: room along the cliff before its end
    r.until(() => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.1, { down: ['forward', 'sprint'], yaw }, 200);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw });
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    r.run(Math.ceil(MOVE.wallJumpLock / DT) + 1, { down: ['jump'], yaw: NORTH });
    r.step({ down: ['forward', 'jump'], pressed: ['dodge'], yaw: NORTH }); // dash straight back at the face
    expect(r.p.motor.mode).toBe('airDash');
    let prev: MotorMode = r.p.motor.mode;
    const n = r.until(() => r.p.motor.mode === 'climb', () => {
      prev = r.p.motor.mode;
      return { down: ['forward', 'jump'], yaw: NORTH };
    }, 120);
    expect(n).toBeGreaterThan(0);
    expect(['air', 'airDash']).toContain(prev); // airborne, never wallRun / wallSlide / ground
  });
  it('falling off a ledge beside a climbable face (no jump), holding toward it, climbs after climbMinAirTime', () => {
    const level = (l: Level) => l.solids.push({ id: 960, box: box3(-20, 0, -2, -16, 3, 2), material: 'stone' }, { id: 961, box: box3(-22, 0, 3.2, -14, 10, 4.2), material: 'stone', climbable: true });
    const r = rig({ x: -18, y: 3, z: 0 }, { level });
    let leftAt = -1;
    const n = r.until(() => r.p.motor.mode === 'climb', (i) => {
      if (leftAt < 0 && !r.p.motor.grounded) leftAt = i;
      return { move: { x: 0, y: 0.5 } };
    }, 200);
    expect(n).toBeGreaterThan(0);
    expect(r.events('jump')).toHaveLength(0);
    expect((n - leftAt + 1) * DT).toBeGreaterThanOrEqual(MOVE.climbMinAirTime - DT);
  });
  it('a double jump onto the cliff climbs', () => {
    const r = rig({ x: 15, y: 0, z: 75 }, { yaw: NORTH });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.vel.y <= 0.5, { down: ['forward', 'jump'] }, 60);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double']);
    expect(r.until(() => r.p.motor.mode === 'climb', { down: ['forward', 'jump'] }, 120)).toBeGreaterThan(0);
  });
  it('from the water (swimming is not ground): swimming into a climbable face climbs', () => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel([{ id: 962, box: box3(-4, -3, 20, 4, 6, 21), material: 'rock', climbable: true }]) });
    r.p.teleport({ x: 0, y: -2, z: 16 }, r.sim.context(emptyInput(), DT));
    r.run(20);
    expect(r.p.motor.mode).toBe('swim');
    expect(r.until(() => r.p.motor.mode === 'climb', { down: ['forward'] }, 300)).toBeGreaterThan(0);
  });
  it("the lead's tree (0.7 m, 5.5 m): jump on, climb, auto-mantle onto the 0.7 m perch and stand; drop off", () => {
    const r = rig({ x: -22, y: 0, z: 3.5 }, { yaw: NORTH, level: trees });
    const n = reach(r, () => onTop(r, 5.5, (s) => s.id === TREE.id), jumpOnto(), 600, 'standing on the 0.7 m perch');
    expect(n).toBeGreaterThan(0);
    expect(r.p.pos.y).toBeCloseTo(5.5, 1);
    r.run(30); // stand there
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.pos.y).toBeCloseTo(5.5, 1);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
    r.until(() => r.p.pos.y < 0.1 && r.p.motor.grounded, { down: ['forward'] }, 200); // drop off (5.5 m fall triggers auto-roll)
    expect(r.p.motor.mode).toBe('dodge');
    r.run(25); // auto-roll finishes into ground
    expect(r.p.motor.mode).toBe('ground');
  });
  for (const [side, spawn, yaw] of [
    ['south', { x: -22, y: 0, z: 0 }, 0],
    ['north', { x: -22, y: 0, z: 12 }, Math.PI],
    ['west', { x: -28, y: 0, z: 6 }, Math.PI / 2],
    ['east', { x: -16, y: 0, z: 6 }, -Math.PI / 2],
  ] as const)
    it(`sprinting at the tree from the ${side}: stops cleanly at the trunk, no wall run, no jitter or sliding around it`, () => {
      const r = rig(spawn, { yaw, level: trees });
      const modes = new Set<MotorMode>();
      r.run(90, { down: ['forward', 'sprint'], yaw });
      for (let i = 0; i < 30; i++) {
        r.step({ down: ['forward', 'sprint'], yaw });
        modes.add(r.p.motor.mode);
      }
      expect(modes.has('wallRun')).toBe(false);
      expect(modes.has('climb')).toBe(false);
      const p = { ...r.p.pos };
      r.run(30, { down: ['forward', 'sprint'], yaw });
      expect(Math.hypot(r.p.pos.x - p.x, r.p.pos.z - p.z)).toBeLessThan(1e-3);
      const b = r.p.bounds();
      const t = TREE.box;
      const gap = Math.max(t.min.x - b.max.x, b.min.x - t.max.x, t.min.z - b.max.z, b.min.z - t.max.z);
      expect(gap).toBeLessThan(0.05);
      expect(gap).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.abs(side === 'south' || side === 'north' ? r.p.pos.x + 22 : r.p.pos.z - 6)).toBeLessThan(1e-6); // never slid around
    });
});

// ================================================================================================= re-review
describe('RB2: skim probes commit only checked poses', () => {
  it("near-flush deck fixture: sprint 78 steps, then forward-left — the first skim pose is free, no ejection", () => {
    const level = (l: Level) => {
      l.terrain = terrainFromFn(-40, -40, 1, 81, 81, () => -2);
      l.rivers = [{ points: [{ x: -60, y: 10 }, { x: 60, y: 10 }], widths: [20, 20], surfaceY: [0, 0], flow: 0 }];
      l.solids = [{ id: 970, box: box3(-20, -0.5, -18, 20, 0.003, 3), material: 'wood' }];
      l.zones = [];
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0.003, z: -15 }, { level });
    strictGuard(r, (i) => (i < 78 ? { down: ['forward', 'sprint'] } : { down: ['forward', 'sprint'], move: { x: -0.7, y: 0.7 } }), 160);
  });
});

describe('a: a short swim-jump tap returns to swimming', () => {
  it('from a settled 2 m-deep swim, a one-tick Space tap never reaches the bed as ground; Shift on the way down does not dash', () => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel() });
    r.p.teleport({ x: 0, y: -2, z: 20 }, r.sim.context(emptyInput(), DT));
    r.run(60);
    expect(r.p.motor.mode).toBe('swim');
    r.step({ down: ['jump'], pressed: ['jump'] });
    let dashed = false;
    for (let i = 0; i < 90; i++) {
      const under = r.p.pos.y < 0 && r.p.motor.mode === 'air';
      r.step(under ? { pressed: ['dodge'] } : {});
      if (r.events('dodge').length) dashed = true;
      expect(r.p.motor.mode === 'ground' && r.p.pos.y < -1.5).toBe(false);
    }
    expect(dashed).toBe(false);
    expect(r.p.motor.mode).toBe('swim');
  });
  it('under a low ceiling (the channel bridge), a swim-jump tap stays a collision-resolved swim', () => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel([{ id: 971, box: box3(-8, 0.3, 16, 8, 0.65, 25), material: 'wood' }]) });
    r.p.teleport({ x: 0, y: -2, z: 20 }, r.sim.context(emptyInput(), DT));
    r.run(60);
    expect(r.p.motor.mode).toBe('swim');
    strictGuard(r, (i) => (i === 0 ? { down: ['jump'], pressed: ['jump'] } : {}), 90);
    expect(r.p.motor.mode).toBe('swim');
  });
});

describe('b: a fully obstructed vault falls back to the validated search', () => {
  // (a full-speed approach is a SPEED vault — 9 frames here — so the obstruction comes at its thirds)
  for (const frame of [3, 6])
    it(`a solid over the whole route, the shoreline and lastSafe at speed-vault frame ${frame}: never embedded`, () => {
      const r = rig({ x: 4, y: 0, z: 13 });
      r.until(() => r.p.motor.mode === 'mantle', { down: ['forward'] }, 200);
      r.run(frame - 1, { down: ['forward'] });
      r.sim.physics.setDynamicSolids([{ id: 972, box: box3(-20, -0.5, 17, 25, 5, 25), material: 'wood' }]);
      for (let i = 0; i < 30; i++) {
        r.step({ down: ['forward'] });
        expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      }
      expect(r.p.motor.mode).not.toBe('mantle');
      expect(r.p.pos.z).toBeLessThan(17);
    });
});

describe('c: combat on the water only decays the run by skimDecel', () => {
  const skimSpeedAfter = (combat: PlayerCombatModule | undefined, input: (i: number) => InputSpec) => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel(), combat });
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    const v0 = r.p.body.speedXZ();
    for (let i = 0; i < 20; i++) r.step(input(i));
    return { r, v0 };
  };
  it('moveScale: 0 (charged spin) does not ground-brake a skim', () => {
    let spin = false;
    const { r, v0 } = skimSpeedAfter(
      fakeCombat(() => (spin ? { ...FREE, moveScale: 0, anim: { anim: 'chargeSpin', time: 0, progress: 0.3 } } : FREE)),
      () => {
        spin = true; // from the first skim frame on
        return { down: ['forward', 'sprint'] };
      },
    );
    expect(r.p.body.skimming).toBe(true);
    expect(r.p.body.speedXZ()).toBeCloseTo(v0 - MOVE.skimDecel * 20 * DT, 2);
  });
  it('the real combat kit: holding and releasing a charged attack while skimming keeps the run', () => {
    const kit = createCombatKit();
    const { r, v0 } = skimSpeedAfter(kit.combat, (i) => (i < 18 ? { down: ['forward', 'sprint', 'attack'], pressed: i === 0 ? ['attack'] : [] } : { down: ['forward', 'sprint'], released: ['attack'] }));
    expect(r.p.body.skimming).toBe(true);
    expect(r.p.body.speedXZ()).toBeGreaterThan(v0 - MOVE.skimDecel * 20 * DT - 0.01);
  });
});

describe('d: a low bank lip does not stop a skim dead', () => {
  it('a 10 cm lip at 12 m/s: a clearance-checked step onto it, speed kept, never inside it', () => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel([{ id: 973, box: box3(-20, -3, 14, 20, 0.1, 40), material: 'rock' }]) });
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    strictGuard(r, () => ({ down: ['forward', 'sprint'] }), 100);
    expect(r.p.pos.z).toBeGreaterThan(16);
    expect(r.p.pos.y).toBeCloseTo(0.1, 2);
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.runSpeed);
  });
});

describe('e: climb, climb zone and ledge hang restore the air dash too', () => {
  it('dash, then jump onto the cliff: the climb restores both', () => {
    const r = rig({ x: 15, y: 0, z: 76 }, { yaw: NORTH });
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(3, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.body.airDashAvailable).toBe(false);
    r.until(() => r.p.motor.mode === 'climb', { down: ['forward', 'jump'] }, 120);
    expect(r.p.motor.mode).toBe('climb');
    expect(r.p.body.airDashAvailable).toBe(true);
    expect(r.p.body.airJumpAvailable).toBe(true);
  });
  // (v3.1 review B2.5: no refill from any PLAIN-wall contact — a hang on a plain ledge restores nothing, its finished
  // mantle onto standable ground does; a hang on a CLIMBABLE face keeps the water ruling and restores both)
  // (a jump at a climbable low wall climbs and tops out — the climb restores both, see above)
  const hangOn = (climbable: boolean) => {
    const r = rig({ x: 0.4, y: 0, z: 19 }, { level: (l) => {
      // (the low wall north of the spawn, whichever solid it is)
      for (const o of l.solids) if (o.box.min.z <= 21 && o.box.max.z >= 19.5 && o.box.min.x <= 2.5 && o.box.max.x >= -1.5 && o.box.max.y < 3) o.climbable = climbable;
    } });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    r.p.body.airDashAvailable = false; // as if dashed this airtime
    r.until(() => r.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 200);
    return r;
  };
  it('a ledge hang on a plain ledge restores nothing — the finished mantle does', () => {
    const r = hangOn(false);
    expect(r.p.motor.mode).toBe('ledgeHang');
    expect(r.p.body.airDashAvailable).toBe(false);
    r.until(() => r.p.motor.mode === 'ground', { move: { x: 0, y: 1 } }, 120);
    r.run(2, {}); // (review B3: the mantle's completion grounds; standing on the top restores, one step later)
    expect(r.p.body.airDashAvailable).toBe(true);
  });
  it('a climb zone restores both', () => {
    const r = rig({ x: -15, y: 0, z: 19.2 }, { level: (l) => l.zones.push({ id: 974, kind: 'climb', box: box3(-20, 0, 20, -10, 8, 21) }) });
    r.step({ down: ['jump'], pressed: ['jump'], move: { x: 0, y: 1 } });
    r.p.body.airDashAvailable = false; // as if dashed this airtime
    r.until(() => r.p.motor.mode === 'climb', { down: ['jump'], move: { x: 0, y: 1 } }, 60);
    expect(r.p.motor.mode).toBe('climb');
    expect(r.p.body.airDashAvailable).toBe(true);
  });
});

describe('f: swim entry exhausts the water-run budget unconditionally', () => {
  it('walk into deep water, swim, then jump + dash onto the water at speed: no skim', () => {
    const r = rig({ x: 0, y: 0, z: -3 }, { level: channel() });
    r.until(() => r.p.motor.mode === 'swim', { move: { x: 0, y: 0.5 } }, 600);
    r.run(Math.ceil(MOVE.swimRecover / DT) + 2, { move: { x: 0, y: 0.3 } }); // calm: double jump + dash back
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.body.vel.y <= 0, { down: ['forward', 'jump'] }, 60);
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    let skimmed = false;
    for (let i = 0; i < 120; i++) {
      r.step({ down: ['forward', 'sprint'] });
      if (r.p.body.skimming) skimmed = true;
    }
    expect(skimmed).toBe(false);
    expect(r.p.motor.mode).toBe('swim');
  });
});

describe('nit: the dry-budget reset through a real bank', () => {
  it('continuous swim → walk out onto the dry bank → sprint back into the water: a new skim (no teleport)', () => {
    const r = rig({ x: 0, y: 0, z: -3 }, { level: channel() });
    r.until(() => r.p.motor.mode === 'swim', { move: { x: 0, y: 0.5 } }, 600);
    r.run(30, { move: { x: 0, y: 0.5 } });
    // swim back south and walk out onto the dry bank, well past the waterline
    r.until(() => r.p.pos.z < -14, { down: ['back'] }, 900);
    expect(r.p.motor.mode).toBe('ground');
    expect(r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)).toBeNull();
    expect(r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400)).toBeGreaterThan(0);
  });
});

describe('i / j: seam — MotorView.skimming and MotorDirective.quiet', () => {
  it('MotorView.skimming is true exactly while running on the water', () => {
    const r = rig({ x: 0, y: 0, z: -15 }, { level: channel() });
    expect(r.p.motor.skimming).toBe(false);
    r.until(() => r.p.body.skimming, { down: ['forward', 'sprint'] }, 400);
    expect(r.p.motor.skimming).toBe(true);
    expect(r.p.motor.mode).toBe('ground');
  });
  const ledge = (l: Level) => l.solids.push({ id: 975, box: box3(-20, 0, -2, -10, 6.4, 2), material: 'stone' });
  const plunge = (combat?: PlayerCombatModule) => {
    const r = rig({ x: -15, y: 6.4, z: 0 }, { level: ledge, combat });
    const noise: number[] = [];
    r.until(() => r.p.motor.grounded && r.p.pos.y < 0.1, () => {
      noise.push(r.p.stealth().noiseRadius);
      return { down: ['forward'] };
    }, 300);
    for (let i = 0; i < 10; i++) {
      r.step({ down: ['forward'] });
      noise.push(r.p.stealth().noiseRadius);
    }
    return { r, noise };
  };
  it('control: a plunge off the 6.4 m ledge without quiet is loud (running + landing)', () => {
    const { noise } = plunge();
    expect(Math.max(...noise)).toBeGreaterThan(5);
  });
  it('quiet: the same plunge is silent on every step; footstep / land events are still emitted', () => {
    const { r, noise } = plunge(fakeCombat(() => ({ ...FREE, quiet: true })));
    expect(Math.max(...noise)).toBe(0);
    expect(r.events('land').length).toBeGreaterThan(0);
    expect(r.events('footstep').length).toBeGreaterThan(0);
  });
  it('quiet: a sprinting approach and kill is silent; the directive noise alone still counts', () => {
    let d: MotorDirective = { ...FREE, quiet: true };
    const r = rig({ x: -15, y: 0, z: 0 }, { combat: fakeCombat(() => d) });
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['forward', 'sprint'] });
      expect(r.p.stealth().noiseRadius).toBe(0);
    }
    d = { ...FREE, quiet: true, noise: 2 };
    r.step({ down: ['forward', 'sprint'] });
    expect(r.p.stealth().noiseRadius).toBe(2);
  });
});

// ================================================================================================= RB1 (core)
// The core edge-overlap fix (groundUnder probes solids with the full radius, main @ c9c437a): walking diagonally off
// box edges requires a FULL-body isFree on every step (no inset).
describe('RB1: walking diagonally off box edges never overlaps the edge (core fix)', () => {
  const CASES: [string, Vec3][] = [
    ['oblique plateau edge', { x: 15, y: 12, z: 105.022 }],
    ['log bridge', { x: -1, y: 0.3, z: 55.022 }],
    ['fort wall top', { x: 6, y: 8, z: 150.802 }],
    ['crate top', { x: 10, y: 5, z: 28.022 }],
  ];
  for (const [name, spawn] of CASES)
    it(`${name} from ${JSON.stringify(spawn)} holding forward at yaw 0.15`, () => {
      const r = rig(spawn, { settle: 0 });
      strictGuard(r, () => ({ down: ['forward'], yaw: 0.15 }), 120);
    });
});

// ================================================================================================= k / l (combat review)
describe('k: MotorView.jumpBuffered', () => {
  const gated = () => {
    let step = 0;
    const combat = fakeCombat(() => ({ ...FREE, allowJump: step++ >= 10 }));
    return rig({ x: -15, y: 0, z: 0 }, { combat, settle: 0 });
  };
  it('a press at step 8 while allowJump is false: buffered on steps 8–9, the jump fires on step 10', () => {
    const r = gated();
    for (let i = 0; i < 8; i++) r.step();
    r.step({ down: ['jump'], pressed: ['jump'] }); // step 8
    expect(r.p.motor.jumpBuffered).toBe(true);
    expect(r.events('jump')).toHaveLength(0);
    r.step({ down: ['jump'] }); // step 9
    expect(r.p.motor.jumpBuffered).toBe(true);
    expect(r.events('jump')).toHaveLength(0);
    r.step({ down: ['jump'] }); // step 10: allowJump
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
    expect(r.p.motor.jumpBuffered).toBe(false);
  });
  it(`a press at step 1 (older than jumpBuffer ${MOVE.jumpBuffer} s by step 10): not buffered by then, no jump`, () => {
    const r = gated();
    r.step();
    r.step({ down: ['jump'], pressed: ['jump'] }); // step 1
    for (let i = 2; i < 10; i++) r.step();
    expect(r.p.motor.jumpBuffered).toBe(false);
    r.step(); // step 10
    expect(r.events('jump')).toHaveLength(0);
  });
});

describe('l: jumping into a climbable face — climb vs wall run', () => {
  const GAITS: [string, InputSpec][] = [
    ['walk', { move: { x: 0, y: 0.4 } }],
    ['run', { down: ['forward'] }],
    ['sprint', { down: ['forward', 'sprint'] }],
  ];
  /** Approach the 12 m cliff with `input`, jump 1.6 m out holding it; returns the mode before the first climb step. */
  const jumpAtCliff = (input: InputSpec, yaw: number, spawn: Vec3) => {
    const r = rig(spawn, { yaw });
    let jumped = -1;
    let prev: MotorMode = 'ground';
    const modes: MotorMode[] = [];
    r.until(() => r.p.motor.mode === 'climb' || r.p.motor.mode === 'wallRun' || (jumped >= 0 && r.p.motor.grounded && r.p.motor.modeTime > 0.1), (i) => {
      prev = r.p.motor.mode;
      modes.push(prev);
      if (jumped < 0 && r.p.motor.grounded && 80 - r.p.pos.z < 1.9) jumped = i;
      return jumped < 0 ? { ...input, yaw } : jumpOnto({ ...input, yaw })(i - jumped);
    }, 600);
    return { r, prev, jumped };
  };
  for (const [gait, input] of GAITS)
    it(`head-on jump at ${gait} speed attaches to a climb directly from 'air' (climb wins over a wall run)`, () => {
      const { r, prev } = jumpAtCliff(input, NORTH, { x: 15, y: 0, z: 68 });
      expect(r.p.motor.mode).toBe('climb');
      expect(prev).toBe('air');
    });
  it("a jump straight at the face with moderate forward input (move y 0.6) attaches from 'air' within 30 ticks", () => {
    const r = rig({ x: 15, y: 0, z: 78 }, { yaw: NORTH });
    let prev: MotorMode = 'ground';
    const n = r.until(() => r.p.motor.mode === 'climb', (i) => {
      prev = r.p.motor.mode;
      return jumpOnto({ move: { x: 0, y: 0.6 } })(i);
    }, 30);
    expect(n).toBeGreaterThan(0);
    expect(prev).toBe('air');
  });
  for (const [gait, input] of GAITS.slice(1))
    it(`a glancing jump (≈ 45° off the normal) at ${gait} speed wall-runs along the climbable cliff`, () => {
      const yaw = 0.8;
      const { r } = jumpAtCliff(input, yaw, { x: 8, y: 0, z: 70 });
      expect(r.p.motor.mode).toBe('wallRun');
    });
  it("the step before the first 'climb' step is always 'air' (or 'swim') across the climb tests' entries", () => {
    for (const spawn of [{ x: 15, y: 0, z: 78 }, { x: -10, y: 0, z: 148 }]) {
      const r = rig(spawn, { yaw: NORTH });
      let prev: MotorMode = 'ground';
      r.until(() => r.p.motor.mode === 'climb', (i) => {
        prev = r.p.motor.mode;
        return jumpOnto({ down: ['forward', 'sprint'] })(i);
      }, 120);
      expect(r.p.motor.mode).toBe('climb');
      expect(['air', 'swim']).toContain(prev);
    }
  });
});

describe('j (real kit): a plunge kill is silent', () => {
  it('a plunge kill from the 6.4 m ledge with the real combat kit: silent on every step; a second real ninja 6 m away, facing away, stays unaware', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 6.45, z: 79.05 }, { yaw: Math.PI, combat: kit.combat, settle: 0 });
    const target = createNinja({ id: 50, kind: 'ninja', pos: { x: 0, y: 0, z: 77.3 }, yaw: Math.PI, groupId: 7 }, r.sim.level, { shuriken: kit.shuriken });
    const witness = createNinja({ id: 51, kind: 'ninja', pos: { x: 0, y: 0, z: 71.3 }, yaw: Math.PI, groupId: 8 }, r.sim.level, { shuriken: kit.shuriken });
    r.sim.add(target);
    r.sim.add(witness);
    r.run(10);
    expect(r.p.pos.y).toBeGreaterThan(6.3);
    expect(kit.combat.hud().prompt).toBe('Assassinate');
    r.step({ down: ['attack'], pressed: ['attack'] }); // (assassinate / plunge = attack when the prompt shows; interact is gamepad-only)
    const noise: number[] = [];
    let n = 0;
    while (target.alive() && n++ < 90) {
      r.step();
      noise.push(r.p.stealth().noiseRadius);
    }
    for (let i = 0; i < 30; i++) {
      r.step();
      noise.push(r.p.stealth().noiseRadius);
    }
    expect(target.alive()).toBe(false);
    expect(r.events('assassinate')).toHaveLength(1);
    expect(Math.max(...noise)).toBe(0);
    expect((witness as EnemyActor & { awareness(): string }).awareness()).toBe('unaware');
  });
});

describe('k: jumpBuffered is PROJECTED through the upcoming step (normal dt, half speed, hit-stop)', () => {
  for (const [name, dt] of [
    ['normal dt', DT],
    ['half speed', DT / 2],
    ['hit-stop (dt × 0.1)', DT * 0.1],
  ] as const)
    it(`${name}: whenever jumpBuffered was true on the step combat allowed the jump, the jump fires that step; else not`, () => {
      const span = Math.ceil(MOVE.jumpBuffer / dt) + 3;
      const gate = span + 5;
      let sawTrue = false;
      let sawFalse = false;
      for (let press = gate - span; press < gate; press++) {
        let step = 0;
        const r = rig({ x: -15, y: 0, z: 0 }, { combat: fakeCombat(() => ({ ...FREE, allowJump: step++ >= gate })) , settle: 0 });
        let buffered = false;
        for (let i = 0; i <= gate; i++) {
          if (i === gate) buffered = r.p.motor.jumpBuffered === true; // the previous-step view combat reads at the gate
          const inp = emptyInput();
          if (i === press) {
            inp.pressed.jump = true;
            inp.down.jump = true;
          }
          r.sim.step(inp, dt);
          if (i < gate) expect(r.events('jump')).toHaveLength(0);
        }
        const fired = r.events('jump').length === 1;
        expect(fired, `press at ${press}, gate ${gate}: buffered ${buffered}`).toBe(buffered);
        if (buffered) sawTrue = true;
        else sawFalse = true;
      }
      expect(sawTrue && sawFalse).toBe(true); // the sweep crossed the expiry boundary
    });
});
