// MOTOR_REACH — the motor's REAL numbers for level design (lead request M-REACH; plan §11.11). Every value is MEASURED
// with the real motor on the flat fixtures built below (reach.test.ts re-measures them and fails on a > 5 % drift).
// { max, comfortable }: max = the largest value that succeeds with exact inputs; comfortable = the largest that succeeds
// on 100 % of 40 runs with ± 3 ticks of input jitter and ± 0.1 rad of heading jitter. Distances in m, times in s.
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { alleyClimb, alleyWalls, flatLevel } from './kickkit';
import { rig, type InputSpec, type Rig } from './testkit';

export const DT = FIXED_DT;
export interface Reach {
  max: number;
  comfortable: number;
}
export interface Jit {
  /** Ticks added to every scripted press (negative = earlier). */
  tick: number;
  /** Radians added to the approach heading. */
  yaw: number;
}
export const NO_JIT: Jit = { tick: 0, yaw: 0 };

let ids = 40_000;
const S = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id: ids++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', ...extra });

// ================================================================================================= fixtures
/** Take-off platform (top 5 m, edge at z 0) and a landing platform from z = gap, top 5 + dh (the floor at 0). */
export const GAP_BASE = 5;
export const gapFixture = (gap: number, dh: number): Solid[] => [S(-8, -1, -40, 8, GAP_BASE, 0), S(-8, -1, gap, 8, GAP_BASE + dh, gap + 30)];
/** A block of top `h` with its face at z 1 (approach from −z); `narrow`: a 1 m-wide pillar (below wallRunMinWidth, so a
 *  head-on jump cannot run up it — the pure jump / double-jump reach). */
export const ledgeFixture = (h: number, narrow = true): Solid[] => [narrow ? S(-0.5, -1, 1, 0.5, h, 6) : S(-8, -1, 1, 8, h, 6)];
/** A plain wall along +z, face at x 1 (normal −x), `len` long from z 0, 10 m tall; a second piece after `gap` (same plane) or
 *  across an alley of width `across` (face at x 1 − across, normal +x) starting at z len + gap. */
export const wallRunFixture = (len: number, gap = -1, across = -1): Solid[] => {
  const out = [S(1, -1, 0, 1.6, 10, len, { material: 'plaster' })];
  if (gap >= 0) out.push(S(1, -1, len + gap, 1.6, 10, len + gap + 40, { material: 'plaster' }));
  if (across > 0) out.push(S(1 - across - 0.6, -1, len + Math.max(0, gap), 1 - across, 10, len + Math.max(0, gap) + 40, { material: 'plaster' }));
  return out;
};
/** A plain wall head-on (face at z 10), `h` tall. */
export const runUpFixture = (h: number): Solid[] => [S(-10, -1, 10, 10, h, 12, { material: 'plaster' })];
/** The test house: a 3.6 m wall (face z −3) under a roof slab 3.6–4.1 m overhanging `eave`. */
export const eaveFixture = (eave: number): Solid[] => [S(-4, 0, -3, 4, 3.6, 3, { material: 'plaster' }), S(-4 - eave, 3.6, -3 - eave, 4 + eave, 4.1, 3 + eave, { material: 'roof' as Solid['material'] })];
/** A climbable face (or a 0.4 m vine strand in a plain wall) at z 10, 12 m tall. */
export const climbFixture = (vine: boolean): Solid[] =>
  vine
    ? [S(-6, -1, 10, -0.2, 12, 10.15, { material: 'plaster' }), S(0.2, -1, 10, 6, 12, 10.15, { material: 'plaster' }), S(-0.2, -1, 10, 0.2, 12, 10.15, { material: 'vine', tag: 'vine', climbable: true }), S(-6, -1, 10.15, 6, 12, 12, { material: 'plaster' })]
    : [S(-10, -1, 10, 10, 12, 12, { climbable: true })];
/** A long river (surface 0, 2 m deep) from z 5 on (its centre line z 20 → 200, 30 m wide), a dry stone deck before it. */
export const waterLevel = (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 1, 121, 281, () => -2);
  l.rivers = [{ points: [{ x: 0, y: 20 }, { x: 0, y: 200 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
  l.solids = [S(-20, -3, -60, 20, 0, 5)];
  l.zones = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};

// ================================================================================================= helpers
const ON = (r: Rig, top: number) => r.p.motor.grounded && Math.abs(r.p.pos.y - top) < 0.08;
const hold = (r: Rig) => !r.p.motor.grounded && r.p.vel.y > 0;
/** Bisect the largest x in [lo, hi] (resolution `res`) with ok(x) true (assumed monotone), from a known-good lo. */
export function bisectMax(ok: (x: number) => boolean, lo: number, hi: number, res = 0.05): number {
  if (!ok(lo)) return 0;
  let a = lo;
  let b = hi;
  if (ok(b)) return b;
  while (b - a > res) {
    const m = (a + b) / 2;
    if (ok(m)) a = m;
    else b = m;
  }
  return a;
}
/** The largest x ≤ max (stepping down by `step`) with ok(x, jitter) true for 40 jittered runs. */
export function comfortable(max: number, ok: (x: number, j: Jit) => boolean, step = 0.1, seed = 7): number {
  for (let x = max; x > 0; x = Math.round((x - step) * 1000) / 1000) {
    const rng = new Rng(seed);
    let all = true;
    for (let n = 0; n < 40 && all; n++) all = ok(x, { tick: Math.round(rng.range(-3, 3)), yaw: rng.range(-0.1, 0.1) });
    if (all) return x;
  }
  return 0;
}

// ================================================================================================= jumps
export type JumpKind = 'run' | 'sprint' | 'sprint+double' | 'sprint+dash' | 'sprint+double+dash';
/** The tick at which the body's front reaches the take-off edge (z 0), running in from z −25. */
function edgeTick(kind: JumpKind, yaw: number): number {
  const r = rig({ x: 0, y: GAP_BASE, z: -25 }, { yaw, level: flatLevel(gapFixture(50, 0)) });
  const run: Action[] = kind === 'run' ? ['forward'] : ['forward', 'sprint'];
  for (let i = 0; i < 400; i++) {
    if (r.p.pos.z >= -0.36) return i;
    r.step({ yaw, down: run });
  }
  return -1;
}
/** Run / sprint off the edge and reach the far platform (standing on it, a grab + mantle included). */
export function tryGap(kind: JumpKind, gap: number, dh: number, j: Jit = NO_JIT): boolean {
  const yaw = j.yaw;
  const T = edgeTick(kind, yaw) - 1 + j.tick;
  const r = rig({ x: 0, y: GAP_BASE, z: -25 }, { yaw, level: flatLevel(gapFixture(gap, dh)) });
  const run: Action[] = kind === 'run' ? ['forward'] : ['forward', 'sprint'];
  const dbl = kind.includes('double');
  const dash = kind.includes('dash');
  let jumped = -1;
  let apex1 = -1;
  let apex2 = -1;
  for (let i = 0; i < 420; i++) {
    const pressed: Action[] = [];
    if (i === T && jumped < 0) {
      pressed.push('jump');
      jumped = i;
    }
    if (jumped >= 0 && i > jumped + 2 && apex1 < 0 && r.p.vel.y <= 0) apex1 = i;
    if (dbl && apex1 >= 0 && i === apex1 + Math.max(0, j.tick)) pressed.push('jump');
    if (dbl && apex1 >= 0 && i > apex1 + 3 && apex2 < 0 && r.p.vel.y <= 0) apex2 = i;
    const dashAt = dbl ? apex2 : apex1;
    if (dash && dashAt >= 0 && i === dashAt + Math.max(0, j.tick)) pressed.push('dodge');
    const down: Action[] = [...run, ...(pressed.includes('jump') || hold(r) ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    r.step({ yaw, down, pressed });
    if (r.p.motor.mode === 'ledgeHang' && r.p.pos.z > gap - 1) r.step({ yaw, down: ['forward'], pressed: ['jump'] });
    if (r.p.pos.z > gap + 0.1 && ON(r, GAP_BASE + dh)) return true;
    if (r.p.pos.y < Math.min(GAP_BASE, GAP_BASE + dh) - 1.5) return false;
  }
  return false;
}
/** Jump from standing 0.6 m from a block face (or running at `run`) and stand on it: `grab` false → feet must clear
 *  the top without a hang; true → a ledge grab / mantle counts. */
export function tryLedge(h: number, double: boolean, grab: boolean, j: Jit = NO_JIT): boolean {
  const yaw = j.yaw;
  const r = rig({ x: 0, y: 0, z: 0.05 }, { yaw, level: flatLevel(ledgeFixture(h)) });
  let hung = false;
  let apex = -1;
  for (let i = 0; i < 300; i++) {
    const pressed: Action[] = [];
    const t0 = 3 + Math.max(0, j.tick);
    if (i === t0) pressed.push('jump');
    if (i > t0 + 2 && apex < 0 && r.p.vel.y <= 0) apex = i;
    if (double && apex >= 0 && i === apex + Math.max(0, j.tick)) pressed.push('jump');
    r.step({ yaw, down: ['forward', ...(pressed.length || hold(r) ? (['jump'] as Action[]) : [])], pressed });
    if (r.p.motor.mode === 'ledgeHang' || r.p.motor.mode === 'mantle') {
      hung = true;
      if (!grab) return false;
    }
    if (r.p.motor.mode === 'ledgeHang') r.step({ yaw, down: ['forward'], pressed: ['jump'] });
    if (ON(r, h) && r.p.pos.z > 1.2) return grab || !hung;
  }
  return false;
}

// ================================================================================================= wall run
export interface AlongRun {
  started: boolean;
  length: number;
  dy: number;
  time: number;
}
/** Sprint in at `angleDeg` to the wall plane, jump ≈ 1.2 m before it, and run along it (`len` long). */
export function alongRun(angleDeg: number, len = 60, j: Jit = NO_JIT): AlongRun {
  const a = (angleDeg * Math.PI) / 180 + j.yaw;
  const r = rig({ x: 1 - 7 * Math.sin(a), y: 0, z: 2 - 7 * Math.cos(a) }, { yaw: a, level: flatLevel(wallRunFixture(len)) });
  let jumped = false;
  let start: { z: number; y: number; i: number } | null = null;
  for (let i = 0; i < 400; i++) {
    const press = !jumped && r.p.motor.grounded && 1 - r.p.pos.x <= 0.35 + 1.2 * Math.sin(a) + 0.2 && i > 3 + Math.max(0, j.tick);
    if (press) jumped = true;
    r.step({ yaw: a, down: ['forward', 'sprint', ...(press || hold(r) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
    if (!start && r.p.motor.mode === 'wallRun' && r.p.view().anim !== 'wallRunUp') start = { z: r.p.pos.z, y: r.p.pos.y, i };
    if (start && r.p.motor.mode !== 'wallRun') return { started: true, length: r.p.pos.z - start.z, dy: r.p.pos.y - start.y, time: (i - start.i) * DT };
  }
  return { started: !!start, length: 0, dy: 0, time: 0 };
}
/** The approach angles (to the wall plane, deg) that start an ALONG-run (a steeper contact is a cling / run up). */
export function alongAngles(): { min: number; max: number } {
  const ok = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70].filter((d) => alongRun(d).started);
  return { min: ok.length ? Math.min(...ok) : 0, max: ok.length ? Math.max(...ok) : 0 };
}
/** Run along wall 1 (`len1`), Space near its end, reach a run on wall 2 after `gap` (same side) or across `across`. */
export function tryWallChain(len1: number, gap: number, across: number, j: Jit = NO_JIT): boolean {
  const a = (30 * Math.PI) / 180 + j.yaw;
  const r = rig({ x: 1 - 7 * Math.sin(a), y: 0, z: 2 - 7 * Math.cos(a) }, { yaw: a, level: flatLevel(wallRunFixture(len1, across > 0 ? 0 : gap, across)) });
  let jumped = false;
  let kicked = false;
  for (let i = 0; i < 400; i++) {
    const m = r.p.motor;
    const press = (!jumped && m.grounded && 1 - r.p.pos.x <= 0.35 + 1.2 * Math.sin(a) + 0.2) || (!kicked && m.mode === 'wallRun' && r.p.pos.z >= len1 - 1.2 + j.tick * 0.2);
    if (press && jumped) kicked = true;
    if (press) jumped = true;
    const yaw = kicked && across > 0 ? -Math.PI / 4 : 0;
    r.step({ yaw: kicked ? yaw : a, down: ['forward', 'sprint', ...(press || hold(r) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
    if (kicked && m.mode === 'wallRun' && r.p.pos.z > len1 + Math.max(0, across > 0 ? 0 : gap)) return true;
    if (m.grounded && kicked) return false;
  }
  return false;
}

// ================================================================================================= run-up
/** Ground jump head-on into a plain wall (`h` tall) at run speed: max feet height, whether its top was reached. */
export function runUp(h: number, j: Jit = NO_JIT): { maxFeet: number; topped: boolean; time: number } {
  const yaw = j.yaw;
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw, level: flatLevel(runUpFixture(h)) });
  let jumped = false;
  let maxFeet = 0;
  let t0 = -1;
  let t1 = -1;
  for (let i = 0; i < 360; i++) {
    const press = !jumped && r.p.pos.z >= 10 - 0.35 - 1.3 + j.tick * 0.14;
    if (press) jumped = true;
    r.step({ yaw, down: ['forward', ...(press || hold(r) ? (['jump'] as Action[]) : [])], pressed: press || r.p.motor.mode === 'ledgeHang' ? ['jump'] : [] });
    maxFeet = Math.max(maxFeet, r.p.pos.y);
    if (t0 < 0 && r.p.view().anim === 'wallRunUp') t0 = i;
    if (t0 >= 0 && t1 < 0 && r.p.view().anim !== 'wallRunUp') t1 = i;
    if (ON(r, h) && r.p.pos.z > 10) return { maxFeet, topped: true, time: (t1 - t0) * DT };
    if (jumped && r.p.motor.grounded && r.p.pos.y < 0.1 && i > 60) break;
  }
  return { maxFeet, topped: false, time: t0 >= 0 && t1 >= 0 ? (t1 - t0) * DT : 0 };
}

// ================================================================================================= kicks
/** One cling kick off a single plain wall: rise from the kick to the apex and the distance out at the apex. */
export function singleKick(): { rise: number; out: number; flight: number } {
  const a = Math.PI / 3; // 60° to the wall plane: a cling
  const r = rig({ x: 1 - 5 * Math.sin(a), y: 0, z: 2 - 5 * Math.cos(a) }, { yaw: a, level: flatLevel(wallRunFixture(60)) });
  let jumped = false;
  let kick: { y: number; x: number; i: number } | null = null;
  let apexY = -Infinity;
  let apexX = 0;
  for (let i = 0; i < 300; i++) {
    const m = r.p.motor;
    const press = (!jumped && m.grounded && 1 - r.p.pos.x <= 1.6) || (!kick && jumped && (m.mode === 'wallSlide' || m.mode === 'wallRun') && m.modeTime > 0.03);
    if (press && jumped && !kick) kick = { y: r.p.pos.y, x: r.p.pos.x, i };
    if (press) jumped = true;
    r.step({ yaw: a, down: ['forward', 'sprint', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
    if (kick && r.p.pos.y > apexY) {
      apexY = r.p.pos.y;
      apexX = r.p.pos.x;
    }
    if (kick && r.p.motor.grounded) return { rise: apexY - kick.y, out: kick.x - apexX, flight: (i - kick.i) * DT };
  }
  return { rise: 0, out: 0, flight: 0 };
}
/** The 4-kick alley ladder (Space on each contact, sprint entry): total rise, kicks, rise per kick, travel per kick. */
export function alleyKicks(w: number): { maxFeet: number; kicks: number } {
  const o = alleyClimb(w, 30, { gait: 'sprint' });
  return { maxFeet: o.maxFeet, kicks: o.kicks };
}
export const alleyTops = (w: number, h: number): boolean => alleyClimb(w, h, { gait: 'sprint' }).top;

// ================================================================================================= eaves
/** A running jump from 1 m out (`fromWall` false) or a jump from against the wall (true) onto the eave's roof. */
export function tryEave(eave: number, fromWall: boolean, j: Jit = NO_JIT): boolean {
  const yaw = j.yaw;
  const start = fromWall ? -3.36 : -3 - 1 - 0.35 - 8;
  const r = rig({ x: 0, y: 0, z: start }, { yaw, level: flatLevel(eaveFixture(eave)) });
  let jumped = false;
  for (let i = 0; i < 400; i++) {
    const press = (!jumped && (fromWall ? i >= 3 + Math.max(0, j.tick) : r.p.pos.z >= -3 - 1 - 0.35 + j.tick * 0.14)) || (r.p.motor.mode === 'ledgeHang' && r.p.motor.modeTime > 0.2);
    if (press) jumped = true;
    r.step({ yaw, down: [...(fromWall ? [] : (['forward'] as Action[])), ...(press || hold(r) ? (['jump'] as Action[]) : [])], move: { x: 0, y: 1 }, pressed: press ? ['jump'] : [] });
    if (ON(r, 4.1)) return true;
    if (jumped && i > 200) break;
  }
  return false;
}

// ================================================================================================= climb, water, times
export function climbSpeeds(vine: boolean): { up: number; side: number; leap: number } {
  const r = rig({ x: 0, y: 0, z: 7.5 }, { yaw: 0, level: flatLevel(climbFixture(vine)) });
  r.until(() => r.p.pos.z > 8.6, { down: ['forward'] }, 120);
  r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
  r.until(() => r.p.motor.mode === 'climb', { down: ['jump'], move: { x: 0, y: 1 } }, 60);
  r.run(10, { move: { x: 0, y: 1 } });
  const y0 = r.p.pos.y;
  r.run(60, { move: { x: 0, y: 1 } });
  const up = (r.p.pos.y - y0) / 1;
  let side = 0;
  if (!vine) {
    const x0 = r.p.pos.x;
    r.run(60, { move: { x: 1, y: 0 } });
    side = Math.abs(r.p.pos.x - x0);
  }
  const yl = r.p.pos.y;
  r.step({ move: { x: 0, y: 1 }, down: ['jump'], pressed: ['jump'] });
  let peak = yl;
  for (let i = 0; i < 40; i++) {
    r.step({ move: { x: 0, y: 1 } });
    peak = Math.max(peak, r.p.pos.y);
  }
  return { up, side, leap: peak - yl };
}
export function skimDistance(): number {
  const r = rig({ x: 0, y: 0, z: -30 }, { yaw: 0, level: waterLevel });
  let start = -1;
  for (let i = 0; i < 900; i++) {
    r.step({ down: ['forward', 'sprint'] });
    if (start < 0 && r.p.motor.skimming) start = r.p.pos.z;
    if (start >= 0 && !r.p.motor.skimming) return r.p.pos.z - start;
  }
  return 0;
}
export function swimSpeed(): number {
  const r = rig({ x: 0, y: -0.4, z: 60 }, { yaw: 0, level: waterLevel });
  r.until(() => r.p.motor.mode === 'swim', { down: ['forward'] }, 200);
  r.run(60, { down: ['forward'] });
  const z0 = r.p.pos.z;
  r.run(60, { down: ['forward'] });
  return r.p.pos.z - z0;
}
export function jumpAirtime(double: boolean): number {
  const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([]) });
  r.step({ down: ['jump'], pressed: ['jump'] });
  let apex = -1;
  for (let i = 1; i < 200; i++) {
    const press = double && apex < 0 && r.p.vel.y <= 0;
    if (press) apex = i;
    r.step({ down: press || hold(r) ? ['jump'] : [], pressed: press ? ['jump'] : [] });
    if (r.p.motor.grounded) return (i + 1) * DT;
  }
  return 0;
}

/** Shorthand for scripted specs in tests. */
export type { InputSpec };
export { alleyWalls };

// ================================================================================================= ladder detail, times
/** The alley ladder with per-kick detail: Space on each contact (sprint in at 40°, ± `j`), 4 kicks. */
export function alleyLadder(w: number, h = 30, j: Jit = NO_JIT): { top: boolean; maxFeet: number; kicks: number; risePerKick: number; travelPerKick: number } {
  const a = ((40 + (j.yaw * 180) / Math.PI * 0.6) * Math.PI) / 180;
  const r = rig({ x: w / 2 - 0.5, y: 0, z: 2 }, { yaw: -a, level: flatLevel(alleyWalls(w, h)) });
  const jumpX = -w / 2 + 0.36 + 1.4 * Math.sin(a);
  let jumped = false;
  let contact = -1;
  let maxFeet = 0;
  const at: { y: number; z: number }[] = [];
  for (let i = 0; i < 480; i++) {
    const m = r.p.motor;
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    let press = false;
    if (!jumped && m.grounded && r.p.pos.x <= jumpX) press = jumped = true;
    else if (jumped) {
      const touching = onWall || (m.mode === 'air' && Math.abs(r.p.pos.x) >= w / 2 - 0.38);
      if (touching && contact < 0) contact = i;
      if (!touching) contact = -1;
      if (touching && contact >= 0 && i - contact >= 2 + Math.max(0, j.tick) && r.p.body.kickCount < 4) {
        press = true;
        contact = 1e9;
      } else if (m.mode === 'ledgeHang') press = true;
    }
    const k0 = r.p.body.kickCount;
    r.step({ yaw: -a, down: ['forward', 'sprint', ...(press || hold(r) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
    if (r.p.body.kickCount > k0) at.push({ y: r.p.pos.y, z: r.p.pos.z });
    maxFeet = Math.max(maxFeet, r.p.pos.y);
    if (r.p.motor.grounded && Math.abs(r.p.pos.y - h) < 0.2) return { top: true, maxFeet, kicks: at.length, risePerKick: 0, travelPerKick: 0 };
    if (jumped && i > 30 && r.p.motor.grounded && r.p.pos.y < 0.05) break;
  }
  const n = at.length;
  return { top: false, maxFeet, kicks: n, risePerKick: n ? maxFeet / n : 0, travelPerKick: n > 1 ? (at[n - 1].z - at[0].z) / (n - 1) : 0 };
}
/** Hang on a 3 m wall, Space: seconds until standing on top. */
export function mantleTime(): number {
  const r = rig({ x: 0, y: 0, z: 0.05 }, { yaw: 0, level: flatLevel(ledgeFixture(3, false)) });
  r.step({ down: ['jump'], pressed: ['jump'] });
  r.until(() => r.p.motor.mode === 'ledgeHang' || r.p.motor.mode === 'mantle', { down: ['jump', 'forward'] }, 120);
  let t = 0;
  while (r.p.motor.mode !== 'mantle' && t < 60) {
    r.step({ down: ['jump'], pressed: ['jump'] });
    t++;
  }
  let n = 0;
  while (r.p.motor.mode === 'mantle' && n < 120) {
    r.step({});
    n++;
  }
  return (n + 1) * DT;
}
/** Sprint over a 1 m wall: seconds in the vault. */
export function vaultTime(): number {
  const r = rig({ x: 0, y: 0, z: -10 }, { yaw: 0, level: flatLevel([S(-5, 0, 0, 5, 1, 0.5)]) });
  let n = 0;
  for (let i = 0; i < 200; i++) {
    r.step({ down: ['forward', 'sprint'] });
    if (r.p.motor.mode === 'mantle') n++;
    else if (n > 0) break;
  }
  return n * DT;
}

// ================================================================================================= the whole table
const r2 = (x: number) => Math.round(x * 100) / 100;
const R = (max: number, comf: number): Reach => ({ max: r2(max), comfortable: r2(comf) });
/** Measure every entry (jitter: also the comfortable values — the 40-run sweeps; else comfortable = max). */
export function measureAll(jitter: boolean) {
  const comf = (max: number, ok: (x: number, j: Jit) => boolean, step = 0.1) => (jitter ? comfortable(max, ok, step) : max);
  const kinds: [string, JumpKind][] = [['run', 'run'], ['sprint', 'sprint'], ['sprintDouble', 'sprint+double'], ['sprintDash', 'sprint+dash'], ['sprintDoubleDash', 'sprint+double+dash']];
  const gap: Record<string, Record<string, Reach>> = {};
  for (const [name, k] of kinds) {
    gap[name] = {};
    for (const dh of [-2, -1, 0, 1, 2]) {
      const max = bisectMax((g) => tryGap(k, g, dh), 0.5, 25, 0.05);
      gap[name][String(dh)] = R(max, comf(max, (g, j) => tryGap(k, g, dh, j), 0.25));
    }
  }
  const land = (dbl: boolean, lo: number) => {
    const max = bisectMax((h) => tryLedge(h, dbl, false), lo, 9, 0.02);
    return R(max, comf(max, (h, j) => tryLedge(h, dbl, false, j), 0.05));
  };
  const grab = (dbl: boolean, lo: number) => {
    const max = bisectMax((h) => tryLedge(h, dbl, true), lo, 9, 0.02);
    return R(max, comf(max, (h, j) => tryLedge(h, dbl, true, j), 0.05));
  };
  const along = alongRun(30);
  const alongMin = jitter ? Math.min(...Array.from({ length: 40 }, (_, n) => alongRun(30, 60, { tick: 0, yaw: ((n % 9) - 4) * 0.025 }).length)) : along.length;
  const acrossMax = bisectMax((w) => tryWallChain(12, 0, w), 1.5, 12, 0.05);
  const runUpTop = bisectMax((h) => runUp(h).topped, 2, 8, 0.02);
  const ru = runUp(20);
  const alley: Record<string, { totalRise: number; risePerKick: number; travelPerKick: number; ledgeTopped: Reach }> = {};
  for (const w of [2.5, 3, 3.5, 4]) {
    const d = alleyLadder(w);
    const top = bisectMax((h) => alleyLadder(w, h).top, 3, 9, 0.05);
    alley[String(w)] = { totalRise: r2(d.maxFeet), risePerKick: r2(d.risePerKick), travelPerKick: r2(d.travelPerKick), ledgeTopped: R(top, comf(top, (h, j) => alleyLadder(w, h, j).top, 0.1)) };
  }
  const sk = singleKick();
  const eRun = bisectMax((e) => tryEave(e, false), 0.2, 2, 0.02);
  const eWall = bisectMax((e) => tryEave(e, true), 0.1, 2, 0.02);
  const cl = climbSpeeds(false);
  const vi = climbSpeeds(true);
  return {
    jump: {
      /** Edge-to-edge gap cleared (the far platform `dh` m higher / lower), by approach and air move. */
      gap,
      /** Highest block top a standing jump lands ON (feet clear the top, no grab), from 0.6 m away. */
      landOn: { jump: land(false, 0.5), double: land(true, 3) },
      /** Highest ledge top GRABBED (then mantled) from a standing jump at a narrow face (no run up). */
      ledgeGrab: { jump: grab(false, 2.5), double: grab(true, 3) },
    },
    wallRun: {
      /** Along-run on a plain wall from a sprint jump in: distance along the wall, height change start → end, seconds. */
      length: R(along.length, alongMin),
      rise: r2(along.dy),
      time: r2(along.time),
      /** Approach angles to the wall plane that start an along-run (steeper: cling / run up). */
      entryAngleDeg: alongAngles(),
      /** The shortest wall that still gives ≥ 0.25 s of run. */
      minWallLength: r2((() => { let lo = 0.5; let hi = 12; while (hi - lo > 0.05) { const m = (lo + hi) / 2; if (alongRun(30, m).time >= 0.25) hi = m; else lo = m; } return hi; })()),
      /** Widest alley a kick off an along-run crosses into a run on the opposite wall. The SAME side does not chain:
       *  coplanar pieces are one face (one run per airtime). */
      crossToOpposite: R(acrossMax, comf(acrossMax, (w, j) => tryWallChain(12, 0, w, j), 0.1)),
    },
    runUp: { topFeet: r2(ru.maxFeet), wallTopped: R(runUpTop, comf(runUpTop, (h, j) => runUp(h, j).topped, 0.05)), time: r2(ru.time) },
    kicks: { alley, single: { rise: r2(sk.rise), out: r2(sk.out), flight: r2(sk.flight) } },
    eave: { runningJump: R(eRun, comf(eRun, (e, j) => tryEave(e, false, j), 0.05)), fromWall: R(eWall, comf(eWall, (e, j) => tryEave(e, true, j), 0.05)) },
    climb: { up: r2(cl.up), side: r2(cl.side), leap: r2(cl.leap), vineUp: r2(vi.up), vineLeap: r2(vi.leap), shimmy: 0 /* not built */ },
    water: { skimDistance: r2(skimDistance()), swimSpeed: r2(swimSpeed()) },
    times: { jump: r2(jumpAirtime(false)), doubleJump: r2(jumpAirtime(true)), mantle: r2(mantleTime()), vault: r2(vaultTime()), alongRun: r2(along.time), runUp: r2(ru.time), kickFlight: r2(sk.flight), climbPerMetre: r2(1 / cl.up) },
  };
}
