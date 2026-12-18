// Movement v3 "flow", stage A item 2 (plan §9.3): flow window, speed vault, speed mantle, wall-run chains in alleys,
// the wall run up after a jump, vines. Numbers are printed (console.info) as measurement evidence.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { FLOW_END_Z, FLOW_START, flowLevel, flowScript } from './flowline';
import { LOCAL } from './motor';
import { onTop, rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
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
const RUN: InputSpec = { down: ['forward'] };
const SPRINT: InputSpec = { down: ['forward', 'sprint'] };
const wall = (id: number, x0: number, z0: number, x1: number, z1: number, h: number, extra: Partial<Solid> = {}): Solid => ({
  id,
  box: box3(x0, 0, z0, x1, h, z1),
  material: 'stone',
  ...extra,
});

// ================================================================================================= a. flow window
describe('a: flow window — a parkour move pauses the overspeed bleed for 0.8 s', () => {
  it('after a slide long jump at run (no sprint key), the landing keeps the boosted speed while the window lasts, then bleeds', () => {
    const r = rig({ x: 0, y: 0, z: -40 }, { level: flat([]) });
    r.until(() => r.p.body.speedXZ() >= MOVE.runSpeed - 1e-6, RUN, 60);
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('slide');
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] }); // long jump: a flow move
    expect(r.p.body.flowT).toBeCloseTo(LOCAL.flowWindow, 6);
    r.until(() => r.p.motor.grounded, { down: ['forward', 'jump'] }, 120);
    const landed = r.p.body.speedXZ();
    expect(landed).toBeGreaterThan(MOVE.runSpeed + 0.5);
    let kept = 0;
    for (;;) {
      r.step(RUN);
      if (r.p.body.flowT <= 0) break; // (the window ran out at the start of this step: it bleeds again)
      expect(r.p.body.speedXZ()).toBeGreaterThanOrEqual(landed - 1e-6);
      kept++;
    }
    expect(kept).toBeGreaterThan(5);
    const before = r.p.body.speedXZ();
    r.run(6, RUN);
    expect(r.p.body.speedXZ()).toBeLessThan(before - 0.3); // the window expired: the normal bleed again
    console.info(`flow window: landed at ${landed.toFixed(2)} m/s, held for ${kept} ticks, then bled`);
  });
});

// ================================================================================================= b. speed vault
describe('b: speed vault', () => {
  const vaultAt = (input: InputSpec, solids: Solid[], z0 = 6) => {
    const r = rig({ x: 0, y: 0, z: z0 }, { level: flat(solids) });
    let entry = -1;
    let frames = 0;
    let exit = -1;
    let prev: MotorMode = 'ground';
    let prevSpeed = 0;
    for (let i = 0; i < 200; i++) {
      r.step(input);
      const m = r.p.motor.mode;
      if (m === 'mantle' && prev !== 'mantle') entry = prevSpeed;
      if (m === 'mantle') frames++;
      if (prev === 'mantle' && m !== 'mantle') {
        exit = r.p.body.speedXZ();
        break;
      }
      prev = m;
      prevSpeed = r.p.body.speedXZ();
    }
    return { entry, exit, frames, r };
  };
  for (const [name, input] of [
    ['run', RUN],
    ['sprint', SPRINT],
  ] as const) {
    it(`${name}: a 1 m garden wall (1 m thick) is vaulted with exit speed = entry speed`, () => {
      const t = vaultAt(input, [wall(1201, -5, 15, 5, 16, 1)]);
      console.info(`speed vault ${name} (1 m thick): entry ${t.entry.toFixed(2)} exit ${t.exit.toFixed(2)} in ${t.frames} frames`);
      expect(t.entry).toBeGreaterThan(MOVE.runSpeed - 0.1);
      expect(t.exit).toBeCloseTo(t.entry, 2);
      expect(t.frames * DT).toBeLessThanOrEqual(MOVE.vaultTime + 1e-9);
    });
    it(`${name}: a thin fence (0.2 m) goes by in one quick arc (≤ 0.3 s), exit speed = entry speed`, () => {
      const t = vaultAt(input, [wall(1202, -5, 15, 5, 15.2, 1)]);
      console.info(`speed vault ${name} (fence): entry ${t.entry.toFixed(2)} exit ${t.exit.toFixed(2)} in ${t.frames} frames (${(t.frames * DT).toFixed(3)} s)`);
      expect(t.exit).toBeCloseTo(t.entry, 2);
      expect(t.frames * DT).toBeLessThanOrEqual(0.3);
      expect(t.r.p.pos.z).toBeGreaterThan(15.2);
    });
  }
  it('a slower approach (0.7 stick) is the ordinary 0.3 s vault', () => {
    const t = vaultAt({ move: { x: 0, y: 0.7 } }, [wall(1203, -5, 15, 5, 16, 1)]);
    expect(t.frames).toBe(Math.round(MOVE.vaultTime / DT));
  });
});

// ================================================================================================= c. speed mantle
describe('c: speed mantle', () => {
  // a 3 m roof edge (a shed) at z 20
  const SHED = wall(1301, -5, 20, 5, 30, 3);
  /** Run / sprint at the shed and jump `d` m before it; forward held (or released at contact when `neutral`). */
  const at = (input: InputSpec, d: number, neutral = false) => {
    const r = rig({ x: 0, y: 0, z: 6 }, { level: flat([SHED]) });
    let jumped = false;
    const modes: MotorMode[] = [];
    let mantleFrames = 0;
    let entry = 0;
    let exit = -1;
    for (let i = 0; i < 200; i++) {
      let spec: InputSpec = input;
      if (!jumped && r.p.pos.z >= 20 - 0.35 - d) {
        spec = { ...input, down: [...(input.down ?? []), 'jump'], pressed: ['jump'] };
        jumped = true;
      } else if (jumped) spec = { ...input, down: [...(input.down ?? []), 'jump'] };
      if (neutral && jumped && r.p.pos.z > 19) spec = {};
      const was = r.p.motor.mode;
      const sp = r.p.body.speedXZ();
      r.step(spec);
      const m = r.p.motor.mode;
      if (modes.at(-1) !== m) modes.push(m);
      if (m === 'mantle' && was !== 'mantle') entry = sp;
      if (m === 'mantle') mantleFrames++;
      if (was === 'mantle' && m !== 'mantle') exit = r.p.body.speedXZ();
      if (onTop(r, 3, (s) => s.id === 1301) && exit >= 0) break;
    }
    return { r, modes, mantleFrames, entry, exit };
  };
  for (const [name, input] of [
    ['run', RUN],
    ['sprint', SPRINT],
  ] as const)
    it(`${name}: reaching the 3 m roof edge with forward held pulls straight over in 0.25 s, no hang, and leaves at ≥ run speed`, () => {
      let found: ReturnType<typeof at> | null = null;
      for (const d of [0.8, 1.2, 1.6, 2.0, 2.4, 2.8]) {
        const t = at(input, d);
        if (t.modes.includes('mantle') && !t.modes.includes('ledgeHang')) {
          found = t;
          break;
        }
      }
      expect(found, 'some jump distance ends in a speed mantle').not.toBeNull();
      const t = found!;
      console.info(`speed mantle ${name}: ${t.modes.join('>')} — ${t.mantleFrames} frames, entry ${t.entry.toFixed(2)}, exit ${t.exit.toFixed(2)} m/s`);
      expect(t.mantleFrames).toBe(Math.round(LOCAL.speedMantleTime / DT));
      expect(t.exit).toBeGreaterThanOrEqual(MOVE.runSpeed - 1e-6);
      expect(onTop(t.r, 3, (s) => s.id === 1301)).toBe(true);
    });
  it('a slow (walking) jump at the same edge still grabs and hangs: the hold-to-hang behaviour is unchanged', () => {
    const r = rig({ x: 0, y: 0, z: 18.6 }, { level: flat([SHED]) });
    const seen: MotorMode[] = [];
    r.step({ move: { x: 0, y: 0.4 }, down: ['jump'], pressed: ['jump'] });
    for (let i = 0; i < 60; i++) {
      r.step({ move: { x: 0, y: 0.4 }, down: ['jump'] });
      if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
      if (r.p.motor.mode === 'ledgeHang') break;
    }
    expect(seen).toContain('ledgeHang');
  });
});

// ================================================================================================= d. wall-run chains
describe('d: wall-run chains in alleys', () => {
  /** Two plain 20 m walls `w` m apart along +Z; enter at 30° into the left wall, then Space after 0.25 s of each run. */
  function alley(w: number, input: InputSpec, steer: boolean) {
    const solids = [wall(1401, -w / 2 - 1, 0, -w / 2, 80, 20), wall(1402, w / 2, 0, w / 2 + 1, 80, 20)];
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flat(solids) });
    let runs = 0;
    let prev: MotorMode = 'ground';
    let side = 1; // stick +x → toward −X
    const speeds: number[] = [];
    const heights: number[] = [];
    let first = 0;
    for (let i = 0; i < 500; i++) {
      const m = r.p.motor.mode;
      const sx = i < 20 ? 0 : runs === 0 || steer ? side * 0.55 : 0;
      let spec: InputSpec = { ...input, move: { x: sx, y: sx === 0 ? 1 : 0.85 } };
      if (m === 'wallRun' && r.p.motor.modeTime >= 0.25) {
        side = -side;
        spec = { ...input, down: [...(input.down ?? []), 'jump'], pressed: ['jump'], move: steer ? { x: side * 0.55, y: 0.85 } : { x: 0, y: 1 } };
      }
      r.step(spec);
      const mm = r.p.motor.mode;
      if (mm === 'wallRun' && prev !== 'wallRun') {
        runs++;
        if (runs === 1) first = r.p.body.speedXZ();
        else speeds.push(r.p.body.speedXZ());
        heights.push(r.p.pos.y);
      }
      prev = mm;
      if (runs >= 4 && mm !== 'wallRun') break;
      if (r.p.motor.grounded && runs > 0) break;
    }
    return { runs, first, speeds, heights };
  }
  for (const w of [3, 4, 5, 6])
    for (const [name, input] of [
      ['run', RUN],
      ['sprint', SPRINT],
    ] as const)
      it(`${w} m alley at ${name}, forward held after each wall jump: 4 wall runs, ≥ 95 % of the entry speed, height held or gained`, () => {
        const t = alley(w, input, false);
        console.info(`alley ${w} m ${name} (forward held): runs ${t.runs}, entry ${t.first.toFixed(2)}, run speeds ${t.speeds.map((v) => v.toFixed(2)).join(' ')}, run heights ${t.heights.map((v) => v.toFixed(2)).join(' ')}`);
        expect(t.runs).toBe(4);
        for (const v of t.speeds) expect(v).toBeGreaterThanOrEqual(0.95 * t.first);
        for (let i = 1; i < t.heights.length; i++) expect(t.heights[i]).toBeGreaterThanOrEqual(t.heights[i - 1] - 0.05);
      });
  it('the same wall twice still needs the ground (R1): wall-jumping back onto the wall just used gives no new run', () => {
    const solids = [wall(1403, -3, 0, -2, 80, 20)];
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flat(solids) });
    let runs = 0;
    let prev: MotorMode = 'ground';
    for (let i = 0; i < 300; i++) {
      const m = r.p.motor.mode;
      let spec: InputSpec = { ...SPRINT, move: { x: i < 20 ? 0 : 0.55, y: 0.85 } };
      if (m === 'wallRun' && r.p.motor.modeTime >= 0.25) spec = { ...SPRINT, down: ['forward', 'sprint', 'jump'], pressed: ['jump'], move: { x: 0.55, y: 0.85 } };
      r.step(spec);
      if (r.p.motor.mode === 'wallRun' && prev !== 'wallRun') runs++;
      prev = r.p.motor.mode;
      if (r.p.motor.grounded && runs > 0) break;
    }
    expect(runs).toBe(1);
  });
});

// ================================================================================================= e. wall run up after a jump
describe('e: wall run up after a jump', () => {
  /** A plain wall at z 10 `h` m tall (a roof edge on top); can the method get onto it? */
  function reach(h: number, how: 'ground' | 'jump' | 'double'): boolean {
    const solids = [wall(1501, -5, 10, 5, 20, h)];
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flat(solids) });
    const jumpAt = how === 'ground' ? null : 10 - 0.35 - 1.2;
    let jumped = 0;
    for (let i = 0; i < 400; i++) {
      let spec: InputSpec = { down: ['forward', 'sprint', 'jump'] };
      if (jumpAt !== null && jumped === 0 && r.p.motor.grounded && r.p.pos.z >= jumpAt) {
        spec = { ...spec, pressed: ['jump'] };
        jumped = 1;
      } else if (how === 'double' && jumped === 1 && !r.p.motor.grounded && r.p.vel.y < 1) {
        spec = { ...spec, pressed: ['jump'] };
        jumped = 2;
      }
      r.step(spec);
      if (onTop(r, h, (s) => s.id === 1501)) return true;
      if (r.p.motor.grounded && r.p.pos.y < h - 0.5 && i > 60) return false; // back on the ground below
    }
    return false;
  }
  it('reports the tallest edge reachable from the ground by a sprint run-up, a jump + run-up and a double jump + run-up', () => {
    const tallest = (how: 'ground' | 'jump' | 'double') => {
      let best = 0;
      for (let h = 2; h <= 9.01; h += 0.25) if (reach(h, how)) best = h;
      return best;
    };
    const g = tallest('ground');
    const j = tallest('jump');
    const d = tallest('double');
    console.info(`tallest reachable edge: sprint run-up ${g} m, jump + run-up ${j} m, double jump + run-up ${d} m`);
    expect(g).toBeGreaterThanOrEqual(4.5);
    expect(j).toBeGreaterThanOrEqual(5.5);
    expect(d).toBeGreaterThanOrEqual(j);
  });
  it('once per airtime: after the run up ends, wall-jumping to a facing plain wall head-on does not run up again', () => {
    // two facing plain walls 3 m apart across X; jump head-on into the left one, run up, wall jump to the right one
    const solids = [wall(1502, -4, 0, -1.5, 30, 12), wall(1503, 1.5, 0, 4, 30, 12)];
    const r = rig({ x: 0, y: 0, z: 10 }, { yaw: -Math.PI / 2, level: flat(solids) });
    const yaw = -Math.PI / 2; // forward = −X
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw });
    const ups = () => r.log.filter(([t]) => t === 'wallContact').length;
    let runUps = 0;
    let prev: MotorMode = 'air';
    for (let i = 0; i < 200; i++) {
      const m = r.p.motor.mode;
      let spec: InputSpec = { down: ['forward', 'jump'], yaw: m === 'wallSlide' || prev === 'wallSlide' ? Math.PI / 2 : yaw };
      if (m === 'wallSlide' && r.p.motor.modeTime > 0.05 && runUps === 1) spec = { down: ['jump'], pressed: ['jump'], yaw: Math.PI / 2 };
      r.step(spec);
      if (r.p.view().anim === 'wallRunUp' && prev !== 'wallRun') runUps++;
      prev = r.p.motor.mode;
      if (r.p.motor.grounded) break;
    }
    void ups;
    expect(runUps).toBe(1);
  });
  it('never on trees: a jump head-on into a 1.4 m bamboo clump does not run up it', () => {
    const clump: Solid = { id: 1504, box: box3(-0.7, 0, 9.3, 0.7, 8, 10.7), material: 'wood', tag: 'trunk' };
    const r = rig({ x: 0, y: 0, z: 6 }, { level: flat([clump]) });
    let up = false;
    for (let i = 0; i < 90; i++) {
      r.step(i === 5 ? { down: ['forward', 'jump'], pressed: ['jump'] } : { down: ['forward', 'jump'] });
      if (r.p.motor.mode === 'wallRun') up = true;
    }
    expect(up).toBe(false);
  });
  it('a standing jump head-on into a plain wall runs up ≈ 2.5 m more (it did not before)', () => {
    const r = rig({ x: 0, y: 0, z: 9.3 }, { level: flat([wall(1505, -5, 10, 5, 20, 12)]) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    let peak = 0;
    let ran = false;
    for (let i = 0; i < 90; i++) {
      r.step({ down: ['forward', 'jump'] });
      if (r.p.motor.mode === 'wallRun') ran = true;
      peak = Math.max(peak, r.p.pos.y);
    }
    console.info(`standing jump + run-up: peak feet ${peak.toFixed(2)} m`);
    expect(ran).toBe(true);
    expect(peak).toBeGreaterThan(3.5); // a plain jump peaks at ≈ 2.2 m
  });
});

// ================================================================================================= f. vines
describe('f: vines', () => {
  const climbRate = (material: 'vine' | 'stone') => {
    const face = wall(1601, -5, 10, 5, 12, 12, { material, climbable: true });
    const r = rig({ x: 0, y: 0, z: 8.4 }, { level: flat([face]) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.mode === 'climb', { down: ['forward', 'jump'] }, 60);
    expect(r.p.motor.mode).toBe('climb');
    r.run(5, { move: { x: 0, y: 1 } });
    const y0 = r.p.pos.y;
    r.run(30, { move: { x: 0, y: 1 } });
    return (r.p.pos.y - y0) / (30 * DT);
  };
  it('a vine face is an ordinary climbable face, climbed 1.15× faster', () => {
    const v = climbRate('vine');
    const s = climbRate('stone');
    console.info(`climb speed: vine ${v.toFixed(2)} m/s, stone ${s.toFixed(2)} m/s`);
    expect(v / s).toBeCloseTo(LOCAL.vineClimbMul, 2);
  });
});

export type { Rig };

// ================================================================================================= the flow line
describe('the FLOW LINE (fence → shed roof → alley wall-run chain → 6 m building → roof gap), sprint held', () => {
  it('runs end to end at ≥ 10 m/s average (main’s motor before flow A: stuck at the 6 m building after 15 s)', () => {
    const r = rig(FLOW_START, { level: flowLevel, settle: 0 });
    const script = flowScript();
    const seen: string[] = [];
    let i = 0;
    let invalid = 0;
    for (; i < 900 && r.p.pos.z < FLOW_END_Z; i++) {
      const m = r.p.body;
      r.step(script({ pos: r.p.pos, grounded: m.grounded, mode: m.mode, modeTime: m.modeTime }));
      if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
      if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
    }
    const t = i * DT;
    const avg = (r.p.pos.z - FLOW_START.z) / t;
    console.info(`flow line: ${t.toFixed(2)} s, ${avg.toFixed(2)} m/s average — ${seen.join('>')}`);
    expect(r.p.pos.z, `stopped at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThanOrEqual(FLOW_END_Z);
    expect(avg).toBeGreaterThanOrEqual(10);
    expect(invalid).toBe(0);
    expect(seen.filter((m) => m === 'wallRun').length).toBeGreaterThanOrEqual(2);
    expect(r.p.pos.y).toBeGreaterThan(5); // on the far roof, across the gap
  });
});
