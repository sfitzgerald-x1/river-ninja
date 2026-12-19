// Movement pass 5 (re-review of 0250e46): no grounded run-up on climbable faces (B1), corner contacts on trunks climb
// (B2), never wall-run on a tree (S1), jumpBuffered projected with the upcoming dt (S2), reset clears the airtime
// flags (S3).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorMode, type MotorView, type PlayerCombatModule } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { jumpOnto, rig, type InputSpec, type Rig, onTop, reach } from './testkit';

const DT = FIXED_DT;
// NOTREE (user: "trees are scenery you collide with at the base"): a 'trunk' is collision only now — the climbable
// columns here (B1 / B2: narrow climbable faces, corner contacts) are PILLARS; the non-climbable bamboo clump (S1) stays
// a 'trunk'.
const trunkAt = (id: number, x: number, z: number, w: number, h: number, climbable = true): Solid => ({
  id,
  box: box3(x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2),
  material: 'wood',
  climbable,
  tag: climbable ? 'pillar' : 'trunk',
});
/** Flat ground and nothing else but `solids`. */
const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** Feet above the support physics stands on (the highest of the five 0.9 R footprint samples). */
const feetAboveGround = (r: Rig) => {
  const k = 0.35 * 0.9;
  let g = -Infinity;
  for (const [dx, dz] of [[0, 0], [-k, -k], [k, -k], [-k, k], [k, k]]) g = Math.max(g, r.sim.physics.groundHeight(r.p.pos.x + dx, r.p.pos.z + dz, r.p.pos.y + 0.05).y);
  return r.p.pos.y - g;
};

// ================================================================================================= B1
describe('B1: running into a climbable face on the ground never carries the player up', () => {
  const TALL = trunkAt(980, -15, 6, 0.7, 8);
  const FACES: [string, Vec3, ((l: Level) => void)?][] = [
    ['12 m cliff', { x: 15, y: 0, z: 76.5 }],
    ['8 m fort wall', { x: -10, y: 0, z: 146.5 }],
    ['fort tower', { x: 17, y: 0, z: 176.5 }],
    ['tall trunk (0.7 m, 8 m)', { x: -15, y: 0, z: 3.5 }, (l) => l.solids.push(TALL)],
  ];
  const INPUTS: [string, (i: number) => InputSpec][] = [
    ['W', () => ({ down: ['forward'] })],
    ['W + X', () => ({ down: ['forward', 'sprint'] })],
    ['Shift + W', (i) => (i === 0 ? { down: ['forward', 'dodge'], pressed: ['dodge'] } : { down: ['forward', 'dodge'] })],
  ];
  for (const [face, spawn, level] of FACES)
    for (const [name, input] of INPUTS)
      it(`${face} × ${name}: on every tick no 'wallRun' / 'climb', feet within 0.05 m of the ground`, () => {
        const r = rig(spawn, { yaw: 0, level });
        let peak = 0;
        const seen = new Set<MotorMode>();
        for (let i = 0; i < 180; i++) {
          r.step(input(i));
          seen.add(r.p.motor.mode);
          peak = Math.max(peak, feetAboveGround(r));
        }
        expect([...seen].filter((m) => m === 'wallRun' || m === 'climb'), `modes ${[...seen].join(',')}`).toEqual([]);
        expect(peak, `peak feet height above ground ${peak.toFixed(3)} m`).toBeLessThanOrEqual(0.05);
        expect(r.p.body.speedXZ()).toBeLessThan(0.5); // stopped at the face
      });
  it('a glancing 45° grounded sprint along the cliff still wall-runs ALONG it; the feet rise no more than the along-run arc', () => {
    const yaw = 0.8;
    const r = rig({ x: 8, y: 0, z: 70 }, { yaw });
    let ran = false;
    let peak = 0;
    for (let i = 0; i < 180 && r.p.pos.x < 29; i++) {
      // (measured along the cliff only: past its east end at x 30 the run reaches other walls)
      r.step({ down: ['forward', 'sprint'], yaw });
      if (r.p.motor.mode === 'wallRun') ran = true;
      if (r.p.motor.mode === 'climb') throw new Error('climbed from a grounded run');
      peak = Math.max(peak, r.p.pos.y);
    }
    expect(ran).toBe(true);
    const arc = (MOVE.wallRunLift * MOVE.wallRunLift) / (2 * MOVE.gravity * MOVE.wallRunGravityMul);
    expect(peak, `peak ${peak.toFixed(2)} m vs along-run arc ${arc.toFixed(2)} m`).toBeLessThanOrEqual(arc + 0.05);
  });
  it('a NON-climbable tall wall keeps the grounded run-up (the 5 m wall-run wall)', () => {
    const r = rig({ x: 39, y: 0, z: 85 }, { yaw: -Math.PI / 2 });
    let ran = false;
    for (let i = 0; i < 120 && !ran; i++) {
      r.step({ down: ['forward', 'sprint'], yaw: -Math.PI / 2 });
      if (r.p.motor.mode === 'wallRun') ran = true;
    }
    expect(ran).toBe(true);
  });
});

describe('B1: the crate stack under the new rule (crates are climbable)', () => {
  const WEST = -Math.PI / 2; // camera yaw: forward = −X, into the crates' +X faces
  for (const [name, input] of [
    ['W', { down: ['forward'] }],
    ['sprint', { down: ['forward', 'sprint'] }],
  ] as [string, InputSpec][])
    it(`${name} head-on into the 3 m crate: stops, no wall run, feet on the ground every tick`, () => {
      const r = rig({ x: 14, y: 0, z: 28 }, { yaw: WEST });
      for (let i = 0; i < 150; i++) {
        r.step({ ...input, yaw: WEST });
        expect(r.p.motor.mode).not.toBe('wallRun');
        expect(r.p.motor.mode).not.toBe('climb');
        expect(feetAboveGround(r), `tick ${i}`).toBeLessThanOrEqual(0.05);
      }
      expect(r.p.pos.x).toBeCloseTo(11.5 + 0.35, 1);
    });
  it('jumping onto the 3 m crate, then onto the 2 m crate on top: climb / ledge grab from the air → mantle → on top (y ≈ 5)', () => {
    const r = rig({ x: 13.5, y: 0, z: 28 }, { yaw: WEST });
    let lastJump = -100;
    const attachFrom: MotorMode[] = [];
    let prev: MotorMode = 'ground';
    const n = reach(r, () => onTop(r, 5, (s) => s.tag === 'crate'), (i) => {
      const m = r.p.motor.mode;
      if ((m === 'climb' || m === 'ledgeHang') && prev !== m && prev !== 'climb' && prev !== 'ledgeHang') attachFrom.push(prev);
      prev = m;
      // stopped against the next crate face: jump onto it (holding toward it)
      if (r.p.motor.grounded && i - lastJump > 30 && r.p.body.speedXZ() < 0.5 && i > 5) lastJump = i;
      return jumpOnto({ down: ['forward'], yaw: WEST })(i - lastJump < 30 ? i - lastJump : 99);
    }, 900, 'standing on the 2 m crate on top of the stack');
    expect(n).toBeGreaterThan(0);
    expect(r.p.pos.y).toBeCloseTo(5, 1);
    expect(attachFrom.length).toBeGreaterThanOrEqual(2);
    for (const m of attachFrom) expect(m).toBe('air');
  });
  it('a grounded run-up still works on a genuinely NON-climbable wall: wall run up → ledge hang → mantle', () => {
    const WALL: Solid = { id: 985, box: box3(-24, 0, 10, -10, 4, 12), material: 'stone' }; // 4 m, not climbable
    const r = rig({ x: -17, y: 0, z: 0 }, { yaw: 0, level: (l) => l.solids.push(WALL) });
    const seen: MotorMode[] = [];
    const n = reach(r, () => onTop(r, 4, (s) => s.id === WALL.id), () => {
      if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
      return { down: ['forward', 'sprint'] };
    }, 300, 'standing on the non-climbable 4 m wall');
    expect(n).toBeGreaterThan(0);
    expect(seen).toContain('wallRun');
    expect(seen).toContain('mantle');
    expect(seen).not.toContain('climb');
    expect(r.events('jump')).toHaveLength(0);
  });
});

// ================================================================================================= B2
describe('B2: jumps onto trunk corners and from every direction attach to a climb', () => {
  /** Run at the trunk centre from direction `yaw` at `input` speed; Space when the body centre is `jumpAt` m from the
   *  aimed point (a corner or the centre); hold. Returns the modes seen after the jump and any invalid pose. */
  function jumpAtTrunk(w: number, h: number, yaw: number, input: InputSpec, aim: Vec3, jumpAt: number) {
    const T = trunkAt(990, 0, 20, w, h);
    const back = jumpAt + 4; // a short run-up (walk speed is reached within ~0.3 s)
    const start = { x: aim.x - Math.sin(yaw) * back, y: 0, z: aim.z - Math.cos(yaw) * back };
    const r = rig(start, { yaw, level: flat([T]) });
    let jumped = -1;
    let speedAtJump = 0;
    let invalid = 0;
    const after: MotorMode[] = [];
    let prev: MotorMode = 'ground';
    let entryFrom: MotorMode | null = null;
    for (let i = 0; i < 600; i++) {
      const d = Math.hypot(r.p.pos.x - aim.x, r.p.pos.z - aim.z);
      if (jumped < 0 && d <= jumpAt && r.p.motor.grounded) {
        jumped = i;
        speedAtJump = r.p.body.speedXZ();
      }
      const spec = jumped < 0 ? { ...input, yaw } : jumpOnto({ ...input, yaw })(i - jumped);
      prev = r.p.motor.mode;
      r.step(spec);
      if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
      if (jumped >= 0) after.push(r.p.motor.mode);
      if (r.p.motor.mode === 'climb' && entryFrom === null) entryFrom = prev;
      if (jumped >= 0 && (r.p.motor.mode === 'climb' || r.p.motor.mode === 'ledgeHang' || r.p.motor.mode === 'mantle')) break;
      if (jumped >= 0 && i - jumped > 90) break;
    }
    return { after, invalid, entryFrom, jumped, speedAtJump };
  }
  const SPEEDS: [string, InputSpec][] = [
    ['walk', { move: { x: 0, y: 0.4 } }],
    ['run', { down: ['forward'] }],
    ['sprint', { down: ['forward', 'sprint'] }],
  ];
  const attached = (m: MotorMode[]) => m.some((x) => x === 'climb' || x === 'ledgeHang' || x === 'mantle');
  it("the reviewer's repro: running at 45° (yaw π/4) at a 0.7 m trunk, Space at (−3.201, 16.799) → climb, not a wall slide", () => {
    const T = trunkAt(991, 0, 20, 0.7, 5.5);
    const yaw = Math.PI / 4;
    const r = rig({ x: -3.201 - Math.sin(yaw) * 8, y: 0, z: 16.799 - Math.cos(yaw) * 8 }, { yaw, level: flat([T]) });
    r.until(() => r.p.pos.x >= -3.201, { down: ['forward'], yaw }, 200);
    const seen: MotorMode[] = [];
    r.until(() => r.p.motor.mode === 'climb' || r.p.motor.mode === 'ledgeHang', (i) => {
      seen.push(r.p.motor.mode);
      return jumpOnto({ down: ['forward'], yaw })(i);
    }, 90);
    expect(seen).not.toContain('wallSlide');
    expect(['climb', 'ledgeHang']).toContain(r.p.motor.mode);
  });
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
    for (const dist of [1.5, 2.5, 3.5])
      for (const [speed, input] of SPEEDS)
        it(`corner (${cx}, ${cz}) from ${dist} m at ${speed} speed: never a locked wall slide; attaches when the jump reaches`, () => {
          const w = 0.7;
          const corner = { x: (cx * w) / 2, y: 0, z: 20 + (cz * w) / 2 };
          const yaw = Math.atan2(-cx, -cz); // aimed through the corner at the centre
          const { after, invalid, entryFrom, speedAtJump } = jumpAtTrunk(w, 5.5, yaw, input, corner, dist);
          expect(invalid).toBe(0);
          expect(after).not.toContain('wallSlide');
          // attach required whenever the jump can physically cover the gap to the corner contact (body corner ≈ 0.5 m)
          const reach = speedAtJump * ((2 * MOVE.jumpSpeed) / MOVE.gravity) * 0.9;
          const reaches = dist - 0.35 * Math.SQRT2 <= reach;
          if (reaches) expect(attached(after), `modes ${[...new Set(after)].join(',')}`).toBe(true);
          if (entryFrom) expect(entryFrom).toBe('air');
        });
  it('sweep: 16 directions × 3 speeds on 0.5 / 0.7 / 0.8 m trunks — ≥ 95 % attach, 0 invalid poses', () => {
    const stats: string[] = [];
    let total = 0;
    let ok = 0;
    let invalidAll = 0;
    const misses: string[] = [];
    for (const w of [0.5, 0.7, 0.8]) {
      let wOk = 0;
      let wTotal = 0;
      for (let d = 0; d < 16; d++)
        for (const [, input] of SPEEDS) {
          const yaw = (d / 16) * Math.PI * 2;
          const { after, invalid } = jumpAtTrunk(w, 5.5, yaw, input, { x: 0, y: 0, z: 20 }, w / 2 + 0.35 + 0.9);
          invalidAll += invalid;
          wTotal++;
          if (attached(after)) wOk++;
          else misses.push(`${w} m dir ${d} ${input.down?.join('+') ?? 'walk'}: ${[...new Set(after)].join('>')}`);
        }
      stats.push(`${w} m: ${wOk}/${wTotal}`);
      total += wTotal;
      ok += wOk;
    }
    console.info(`B2 trunk sweep attach rate: ${stats.join(', ')} → ${ok}/${total} (${((100 * ok) / total).toFixed(1)} %); misses: ${misses.join(' | ')}`);
    expect(invalidAll).toBe(0);
    expect(ok / total, stats.join(', ')).toBeGreaterThanOrEqual(0.95);
  });
});

// ================================================================================================= S1
describe('S1: never wall-run on a tree', () => {
  const BAMBOO = trunkAt(995, 0, 20, 1.4, 6, false); // a 1.4 m non-climbable bamboo clump
  for (const [name, yaw] of [
    ['head-on', 0],
    ['glancing (45°)', 0.8],
  ] as const)
    it(`sprinting ${name} at a 1.4 m bamboo clump: no wall run (stop / deflect)`, () => {
      const r = rig({ x: -Math.sin(yaw) * 10, y: 0, z: 20 - Math.cos(yaw) * 10 }, { yaw, level: flat([BAMBOO]) });
      const seen = new Set<MotorMode>();
      for (let i = 0; i < 150; i++) {
        r.step({ down: ['forward', 'sprint'], yaw });
        seen.add(r.p.motor.mode);
        expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      }
      expect(seen.has('wallRun')).toBe(false);
      expect(seen.has('climb')).toBe(false);
    });
});

// ================================================================================================= S2
describe('S2: jumpBuffered is projected with the upcoming step’s dt (dt changes on the deciding step)', () => {
  for (const [name, dtBefore, dtGate] of [
    ['hit-stop → normal', DT * 0.1, DT],
    ['normal → hit-stop', DT, DT * 0.1],
  ] as const)
    it(`${name}: the value combat reads at the gate matches whether the jump fires that step`, () => {
      const span = Math.ceil(MOVE.jumpBuffer / dtBefore) + 3;
      const gate = span + 5;
      let sawTrue = false;
      let sawFalse = false;
      for (let press = gate - span; press < gate; press++) {
        let step = 0;
        let atGate: boolean | null = null;
        const combat: PlayerCombatModule = {
          update: (_c, _s, m: MotorView) => {
            if (step === gate) atGate = m.jumpBuffered === true; // read inside combat.update, as combat does
            return { ...FREE, allowJump: step++ >= gate };
          },
          interrupt: () => {},
          hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
        };
        const r = rig({ x: -15, y: 0, z: 0 }, { combat, settle: 0 });
        for (let i = 0; i <= gate; i++) {
          const inp = emptyInput();
          if (i === press) {
            inp.pressed.jump = true;
            inp.down.jump = true;
          }
          r.sim.step(inp, i === gate ? dtGate : dtBefore);
        }
        const fired = r.events('jump').length === 1;
        expect(fired, `press ${press}, gate ${gate}: combat read ${atGate}`).toBe(atGate);
        if (atGate) sawTrue = true;
        else sawFalse = true;
      }
      expect(sawTrue && sawFalse).toBe(true);
    });
});

// ================================================================================================= S3
describe('S3: reset clears the airtime flags (jumpAir, runAir, fallT)', () => {
  const TREE = trunkAt(996, -15, 6, 0.7, 8);
  const beside = { x: -15, y: 0.2, z: 6 - 0.35 - 0.36 };
  const noClimbAfter = (r: Rig) => {
    for (let i = 0; i < 40; i++) {
      r.step({ down: ['forward'], yaw: 0 });
      expect(r.p.motor.mode).not.toBe('climb');
    }
  };
  it('teleport from a jumped airtime to 0.2 m above the ground beside a trunk: no climb', () => {
    const r = rig({ x: -15, y: 0, z: -5 }, { level: (l) => l.solids.push(TREE) });
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(5, { down: ['jump'] });
    r.p.teleport(beside, r.sim.context(emptyInput(), DT), 0);
    r.p.pos.y = 0.2; // airborne, just above the ground
    r.p.body.grounded = false;
    (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
    noClimbAfter(r);
  });
  it('teleport from a wall run: no climb', () => {
    const r = rig({ x: 39, y: 0, z: 85 }, { yaw: -Math.PI / 2, level: (l) => l.solids.push(TREE) });
    r.until(() => r.p.motor.mode === 'wallRun', { down: ['forward', 'sprint'], yaw: -Math.PI / 2 }, 120);
    r.p.teleport(beside, r.sim.context(emptyInput(), DT), 0);
    r.p.pos.y = 0.2;
    r.p.body.grounded = false;
    (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
    noClimbAfter(r);
  });
  it('respawn into the air beside a trunk: no climb', () => {
    const r = rig({ x: -15, y: 0, z: -5 }, { level: (l) => l.solids.push(TREE) });
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(5, { down: ['jump'] });
    r.p.respawn(beside, r.sim.context(emptyInput(), DT));
    r.p.pos.y = 0.2;
    r.p.body.grounded = false;
    (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
    noClimbAfter(r);
  });
});

// ================================================================================================= M3
describe('M3: a partial stick behaves like a full one for attach / stay-attached / auto-mantle', () => {
  const WEST = -Math.PI / 2;
  const CASES: [string, Vec3, number, number, (s: Solid) => boolean, ((l: Level) => void)?][] = [
    // (a strong stick's jump may grab the TOP crate's ledge directly: standing on either crate of the stack counts)
    ['crate stack', { x: 13.5, y: 0, z: 28 }, WEST, 3, (s) => s.tag === 'crate'],
    ['the 12 m cliff’s 6.4 m ledge', { x: 0, y: 0, z: 78 }, 0, 6.4, (s) => s.tag === 'ledge'],
    ['a 0.7 m trunk top (5.5 m)', { x: -15, y: 0, z: 4.6 }, 0, 5.5, (s) => s.id === 997, (l) => l.solids.push(trunkAt(997, -15, 6, 0.7, 5.5))],
  ];
  for (const [name, spawn, yaw, top, solid, level] of CASES)
    for (const stick of [0.3, 0.6, 0.7, 1.0])
      it(`${name}, stick ${stick} toward the face from the jump on: climb → mantle → standing on top, no wallSlide`, () => {
        const r = rig(spawn, { yaw, level });
        const seen: MotorMode[] = [];
        // ONE jump (jumpOnto presses Space on step 0 only), then the stick held toward the face; success = standing
        // ON the intended solid (footprint + top + grounded + supported by it); inputs stop there
        const n = reach(r, () => onTop(r, top, solid) || (name === 'crate stack' && onTop(r, 5, solid)), (i) => {
          if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
          return jumpOnto({ move: { x: 0, y: stick }, yaw })(i);
        }, 900, `standing on the ${name}`);
        expect(n, `modes ${seen.join('>')}`).toBeGreaterThan(0);
        expect(seen).not.toContain('wallSlide');
        // (it may attach and mantle, grab the ledge, or — from the crate's hillside spawn — land straight on top; the
        // until() above already proves it ends grounded on top)
      });
});

// ================================================================================================= M4
describe('M4: deepWater hazard zones catch a swimmer through the water column', () => {
  // river along X at z 40, surface 0, 12 m wide: deep bed −3 in the middle, a −0.7 wading shelf at |z − 40| 4…6,
  // sloping banks; a height-aware hazard (ceiling 1.05 m under the surface) only over x −10…10
  const river = (l: Level) => {
    const h = (z: number) => {
      const d = Math.abs(z - 40);
      return d < 4 ? -3 : d < 6 ? -0.7 : Math.min(0.5, (d - 6) * 0.5);
    };
    l.terrain = terrainFromFn(-60, 0, 1, 121, 81, (_x, z) => h(z));
    l.rivers = [{ points: [{ x: -70, y: 40 }, { x: 70, y: 40 }], widths: [12, 12], surfaceY: [0, 0], flow: 0 }];
    l.zones = [{ id: 998, kind: 'deepWater', box: box3(-10, -5, 34, 10, -1.05, 46) }];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  /** v5.0 (water never hurts): a deepWater 'hit' is now a return, and never a damage event */
  const dmg = (r: Rig) => {
    expect(r.events('playerDamaged')).toHaveLength(0);
    return r.p.hazardReturns;
  };
  it('swimming over the zone: returned (no damage, v5.0) within the first steps in it, ≤ 3 m from the last dry pose, then no more returns idle', () => {
    const r = rig({ x: 0, y: 0, z: 30 }, { yaw: 0, level: river });
    let lastDry: Vec3 = { ...r.p.pos };
    let swimSteps = 0;
    r.until(() => dmg(r) > 0, () => {
      const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
      if (r.p.motor.grounded && (!w || r.p.pos.y > w.surfaceY + 0.02)) lastDry = { ...r.p.pos };
      if (r.p.motor.mode === 'swim') swimSteps++;
      return { down: ['forward'] };
    }, 900);
    expect(dmg(r)).toBe(1);
    expect(swimSteps).toBeLessThanOrEqual(2);
    expect(Math.hypot(r.p.pos.x - lastDry.x, r.p.pos.z - lastDry.z)).toBeLessThanOrEqual(3);
    r.run(Math.ceil((4 * 0.8 + 1) / DT));
    expect(dmg(r)).toBe(1);
  });
  it('swimming in deep water beside the zone (no hazard under you) is free for 600 steps', () => {
    const r = rig({ x: 20, y: 0, z: 30 }, { level: river });
    r.p.teleport({ x: 20, y: -3, z: 40 }, r.sim.context(emptyInput(), DT), Math.PI / 2);
    for (let i = 0; i < 600; i++) r.step({ down: ['forward'], yaw: Math.PI / 2 }); // swim +X, away from the zone
    expect(r.p.motor.mode).toBe('swim');
    expect(dmg(r)).toBe(0);
  });
  it('wading at depth 0.7 above the zone costs nothing', () => {
    const r = rig({ x: -8, y: 0, z: 35 }, { level: river });
    expect(r.p.body.wading || r.sim.physics.waterAt(-8, 35) !== null).toBe(true);
    for (let i = 0; i < 300; i++) r.step({ down: ['forward'], yaw: Math.PI / 2 }); // along the shelf, over the zone
    expect(dmg(r)).toBe(0);
  });
  it('a water run across the hazard stretch costs nothing; sinking in the middle → a return (no damage, v5.0)', () => {
    const run = rig({ x: 0, y: 0, z: 22 }, { yaw: 0, level: river });
    run.until(() => run.p.pos.z > 49, { down: ['forward', 'sprint'] }, 400);
    expect(dmg(run)).toBe(0);
    const sink = rig({ x: 0, y: 0, z: 22 }, { yaw: 0, level: river });
    sink.until(() => sink.p.body.skimming && sink.p.pos.z > 38, { down: ['forward', 'sprint'] }, 400);
    // end the run mid-river (Shift on the water = air dash along the river; landing on the water again → swim)
    sink.step({ down: ['forward'], pressed: ['dodge'], move: { x: -1, y: 0 } });
    expect(sink.p.motor.mode).toBe('airDash');
    sink.until(() => dmg(sink) > 0, {}, 300);
    expect(dmg(sink)).toBe(1);
    expect(sink.p.motor.mode).toBe('ground');
    expect(sink.sim.physics.waterAt(sink.p.pos.x, sink.p.pos.z) === null || sink.p.pos.y > 0).toBe(true);
  });
  it('a 20 m fall into the zoned pool: a return (no damage, v5.0), not death', () => {
    const r = rig({ x: 0, y: 0, z: 30 }, { level: river });
    r.p.teleport({ x: 0, y: 20, z: 40 }, r.sim.context(emptyInput(), DT));
    r.p.pos.y = 20;
    r.p.body.grounded = false;
    (r.p.body as unknown as { setMode(m: MotorMode): void }).setMode('air');
    r.until(() => dmg(r) > 0, {}, 300);
    expect(dmg(r)).toBe(1);
    expect(r.p.alive()).toBe(true);
    expect(r.p.motor.mode).toBe('ground');
  });
});

// ================================================================================================= M1 / M2 (world reports)
describe('M1: stepping onto a bridge deck 0.02–0.3 m above the ground never flaps between modes', () => {
  for (const top of [0.02, 0.1, 0.2, 0.3])
    for (const [gait, input] of [
      ['walk', { move: { x: 0, y: 0.4 } }],
      ['run', { down: ['forward'] }],
    ] as [string, InputSpec][])
      for (const yaw of [0, Math.PI / 6])
        it(`deck top ${top} m, ${gait}, ${yaw ? '30°' : 'head-on'}: ≤ 1 airborne frame, ends on the deck`, () => {
          const r = rig({ x: 0, y: 0, z: 5 }, { yaw, level: flat([{ id: 999, box: box3(-20, -1, 10, 20, top, 30), material: 'wood' }]) });
          let notGround = 0;
          for (let i = 0; i < 240; i++) {
            r.step({ ...input, yaw });
            if (r.p.motor.mode !== 'ground') notGround++;
          }
          expect(notGround).toBeLessThanOrEqual(1);
          if (r.p.pos.z > 10.4 && r.p.pos.z < 29.6) expect(r.p.pos.y).toBeCloseTo(top, 2);
        });
});

describe('M2: walking off the edges of a thin wall top never moves the body more than speed × dt + 0.05 m per step', () => {
  const WALLTOP: Solid = { id: 1000, box: box3(-20, 0, 0, 20, 4, 1.5), material: 'stone' }; // 1.5 m thick, 40 m long
  const GAITS: [string, (i: number) => InputSpec][] = [
    ['sneak', () => ({ down: ['back', 'sneak'] })],
    ['walk', () => ({ move: { x: 0, y: -0.4 } })],
    ['run', () => ({ down: ['back'] })],
    ['sprint', () => ({ down: ['back', 'sprint'] })],
    ['slide', (i) => (i === 20 ? { down: ['back', 'sprint', 'sneak'], pressed: ['sneak'] } : { down: ['back', 'sprint'] })],
    ['dodge roll', (i) => (i === 10 ? { down: ['back'], pressed: ['dodge'] } : { down: ['back'] })],
  ];
  for (const [gait, input] of GAITS)
    it(`${gait} off the long edge at x −15 / −3.3 / 0 / 7.77 / 18`, () => {
      for (const x of [-15, -3.3, 0, 7.77, 18]) {
        const r = rig({ x, y: 4, z: gait === 'slide' || gait === 'sprint' ? 1.2 : 0.75 }, { level: flat([WALLTOP]) });
        let prev = { ...r.p.pos };
        for (let i = 0; i < 120; i++) {
          r.step(input(i));
          const d = Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z);
          const lim = Math.max(r.p.body.speedXZ(), Math.hypot(r.p.vel.x, r.p.vel.z)) * DT + 0.05;
          expect(d, `x ${x} step ${i}: moved ${d.toFixed(3)} m`).toBeLessThanOrEqual(lim);
          expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
          prev = { ...r.p.pos };
        }
      }
    });
});
