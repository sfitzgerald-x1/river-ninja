// STEERING EXPERIMENT: headless metrics. Runs scripted keyboard scenarios through the real sim (SteerSession) and
// measures the cameras honestly: positional jerk, view angular velocity, how often terrain / walls hide the player,
// U-turn times, steering arc radii, mouse-look gain and recentre times. The SAME player trajectory (and the same
// scripted mouse deltas) drives three cameras side by side:
//   cam    — the session's own camera, which the sim aims from: by default the MAIN GAME's camera (MainFollowCamera =
//            core ThirdPersonCamera + main.ts followYaw) — the stage-2 port
//   hybrid — stage 1.5's mouse-look chase camera (passive, same mouse)
//   chase  — stage 1's mouse-free chase camera (passive, ignores the mouse)
// `steering: false` runs the game's ORIGINAL camera-relative movement instead (the before-port baseline); scenarios
// supply `keysMain` for it (a stick-toward-the-waypoint bot) where the steering bot's keys would mean something else.
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { angleDiff, yawOf, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import type { MotorMode } from '../mechanics/shared/player';
import { MOVE } from '../mechanics/shared/tuning';
import { MAIN_ROUTE } from '../world';
import { KeyBot, steerKeys, stickKeys } from './bot';
import { ChaseCamera, CHASE } from './chaseCamera';
import { SteerSession, type CameraMode } from './session';

export type CamName = 'cam' | 'chase' | 'hybrid';
const yawKey = (w: CamName) => (w === 'cam' ? 'camYaw' : w === 'chase' ? 'chaseYaw' : 'hybridYaw') as 'camYaw' | 'chaseYaw' | 'hybridYaw';

export interface CamSample {
  pos: Vec3;
  target: Vec3;
  fov: number;
}
export interface Frame {
  t: number;
  feet: Vec3;
  vel: Vec3;
  yaw: number;
  heading: number;
  mode: MotorMode;
  height: number;
  keys: Action[];
  cam: CamSample;
  chase: CamSample;
  hybrid: CamSample;
  camYaw: number;
  chaseYaw: number;
  hybridYaw: number;
  /** Mouse delta this step (pixels) and the yaw it commands at the default sensitivity (rad). */
  mouse: { x: number; y: number };
  lockTarget: Vec3 | null;
}

export interface ScenarioCtx {
  s: SteerSession;
  t: number;
  /** Scenario scratch state. */
  st: Record<string, number | boolean>;
}
export interface Scenario {
  name: string;
  level: 'test' | 'valley';
  spawn?: { pos: Vec3; yaw: number };
  enemies?: boolean;
  duration: number;
  /** Keys held this step. */
  keys(c: ScenarioCtx): Action[];
  /** Mouse movement this step (pixels, at 60 Hz), if the scenario looks around. */
  mouse?(c: ScenarioCtx): { x: number; y: number };
  /** Keys for the ORIGINAL camera-relative movement (steering: false), when they differ from `keys`. */
  keysMain?(c: ScenarioCtx): Action[];
  /** Optional: when the measured manoeuvre starts (U-turns) and the arc window. */
  uturnAt?: number;
  arcWindow?: [number, number];
}

export interface RunOptions {
  camera?: CameraMode;
  /** false = the game's original camera-relative movement (before the port). */
  steering?: boolean;
  /** Called after every step (event taps, probes). */
  onStep?: (s: SteerSession, t: number) => void;
}

export function runScenario(sc: Scenario, level: Level, opts: RunOptions = {}): Frame[] {
  const steering = opts.steering ?? true;
  const s = new SteerSession({ level, spawn: sc.spawn, enemies: sc.enemies ?? false, camera: opts.camera ?? 'main', steering });
  const bot = new KeyBot();
  const hybrid = new ChaseCamera('hybrid');
  hybrid.snap(s.subject(), s.sim.physics);
  const chase = new ChaseCamera('chase');
  chase.snap(s.subject(), s.sim.physics);
  const frames: Frame[] = [];
  const st: Record<string, number | boolean> = {};
  const n = Math.round(sc.duration / FIXED_DT);
  for (let k = 0; k < n; k++) {
    const t = k * FIXED_DT;
    const ctx = { s, t, st };
    const keys = !steering && sc.keysMain ? sc.keysMain(ctx) : sc.keys(ctx);
    const mouse = sc.mouse?.(ctx) ?? { x: 0, y: 0 };
    // as in the game: look deltas reach the camera(s) in the render before this step's camera update
    s.cam.look(mouse.x, mouse.y);
    hybrid.look(mouse.x, mouse.y);
    s.step(bot.sample(keys));
    opts.onStep?.(s, t);
    s.updateCamera(FIXED_DT);
    hybrid.update(s.subject(), FIXED_DT, s.sim.physics);
    chase.update(s.subject(), FIXED_DT, s.sim.physics);
    const m = s.player.motor;
    const lt = s.lockActor();
    frames.push({
      t: t + FIXED_DT,
      feet: { ...m.pos },
      vel: { ...m.vel },
      yaw: m.yaw,
      heading: s.steer.heading,
      mode: m.mode,
      height: m.height,
      keys,
      cam: { pos: { ...s.cam.position }, target: { ...s.cam.target }, fov: s.cam.fov },
      chase: { pos: { ...chase.position }, target: { ...chase.target }, fov: chase.fov },
      hybrid: { pos: { ...hybrid.position }, target: { ...hybrid.target }, fov: hybrid.fov },
      camYaw: viewYaw(s.cam.position, s.cam.target),
      chaseYaw: viewYaw(chase.position, chase.target),
      hybridYaw: viewYaw(hybrid.position, hybrid.target),
      mouse,
      lockTarget: lt ? { x: lt.pos.x, y: lt.pos.y + 1.2, z: lt.pos.z } : null,
    });
  }
  return frames;
}

const viewYaw = (p: Vec3, t: Vec3): number => yawOf({ x: t.x - p.x, y: 0, z: t.z - p.z });

// ------------------------------------------------------------------------------------------------ statistics
const pct = (xs: number[], p: number): number => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
};
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r1 = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

export interface CamStats {
  jerkP50: number;
  jerkP95: number;
  jerkMax: number;
  angVelMean: number;
  angVelP95: number;
  angVelMax: number;
  angAccP95: number;
  /** Fraction of frames where BOTH chest and head rays from the eye are blocked (terrain or any solid). */
  hidden: number;
  /** Fraction with at least one of the two blocked. */
  partly: number;
  /** Mean eye distance to the player's chest (m). */
  meanDist: number;
}

function viewDir(c: CamSample): Vec3 {
  const d = { x: c.target.x - c.pos.x, y: c.target.y - c.pos.y, z: c.target.z - c.pos.z };
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  return { x: d.x / l, y: d.y / l, z: d.z / l };
}

/** `mask` (per frame): aggregate only those frames (e.g. while the mouse is moving); series stay continuous. */
export function camStats(frames: Frame[], which: CamName, physics: PhysicsWorld, skip = 10, mask?: boolean[]): CamStats {
  const dt = FIXED_DT;
  const keep = (i: number) => !mask || mask[i + skip];
  const F = frames.slice(skip);
  const jerk: number[] = [];
  for (let i = 3; i < F.length; i++) {
    if (!keep(i)) continue;
    const p0 = F[i - 3][which].pos, p1 = F[i - 2][which].pos, p2 = F[i - 1][which].pos, p3 = F[i][which].pos;
    const j = Math.hypot(p3.x - 3 * p2.x + 3 * p1.x - p0.x, p3.y - 3 * p2.y + 3 * p1.y - p0.y, p3.z - 3 * p2.z + 3 * p1.z - p0.z) / dt ** 3;
    jerk.push(j);
  }
  const avAll: number[] = [0];
  for (let i = 1; i < F.length; i++) {
    const a = viewDir(F[i - 1][which]), b = viewDir(F[i][which]);
    const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
    avAll.push((Math.acos(dot) * 180) / Math.PI / dt);
  }
  const av = avAll.filter((_, i) => i > 0 && keep(i));
  const acc: number[] = [];
  for (let i = 2; i < avAll.length; i++) if (keep(i)) acc.push(Math.abs(avAll[i] - avAll[i - 1]) / dt);
  let hidden = 0, partly = 0;
  const dists: number[] = [];
  const kept = F.filter((_, i) => keep(i));
  for (const f of kept) {
    const eye = f[which].pos;
    const chest = { x: f.feet.x, y: f.feet.y + f.height * 0.7, z: f.feet.z };
    const head = { x: f.feet.x, y: f.feet.y + f.height * 0.95, z: f.feet.z };
    const bc = physics.raycast(eye, chest) !== null;
    const bh = physics.raycast(eye, head) !== null;
    if (bc && bh) hidden++;
    if (bc || bh) partly++;
    dists.push(Math.hypot(eye.x - chest.x, eye.y - chest.y, eye.z - chest.z));
  }
  return {
    jerkP50: r1(pct(jerk, 0.5)),
    jerkP95: r1(pct(jerk, 0.95)),
    jerkMax: r1(Math.max(0, ...jerk)),
    angVelMean: r1(mean(av)),
    angVelP95: r1(pct(av, 0.95)),
    angVelMax: r1(Math.max(0, ...av)),
    angAccP95: r1(pct(acc, 0.95)),
    hidden: r1(hidden / Math.max(1, kept.length), 3),
    partly: r1(partly / Math.max(1, kept.length), 3),
    meanDist: r1(mean(dists), 2),
  };
}

/** Frames where the mouse is moving (this step or within the last `hold` s). */
export function lookingMask(frames: Frame[], hold = 0.1): boolean[] {
  let last = -Infinity;
  return frames.map((f) => {
    if (f.mouse.x || f.mouse.y) last = f.t;
    return f.t - last <= hold + 1e-9;
  });
}

/** Mouse-look response: camera yaw turned per yaw the mouse commanded (1 = direct), over the mouse-moving frames, and
 *  the frames of lag before the camera first responds. */
export function lookGain(frames: Frame[], which: CamName): { gain: number; lagFrames: number | null } {
  const key = yawKey(which);
  let cmd = 0, got = 0;
  let first = -1, lag: number | null = null;
  for (let i = 1; i < frames.length; i++) {
    const m = frames[i].mouse.x * CHASE.mouseSensitivity;
    if (!m) continue;
    cmd += Math.abs(m);
    const d = angleDiff(frames[i - 1][key], frames[i][key]);
    got += -Math.sign(m) * d; // mouse right (+x) turns the view right (yaw decreasing)
    if (first < 0) first = i;
  }
  if (first >= 0) {
    for (let i = first; i < frames.length; i++) {
      if (Math.abs(angleDiff(frames[first - 1][key], frames[i][key])) > 1e-4) {
        lag = i - first;
        break;
      }
    }
  }
  return { gain: r1(got / Math.max(cmd, 1e-9), 3), lagFrames: lag };
}

/** Seconds until a camera has turned a full 360° (accumulated view-yaw change) from `t0`, or null. */
export function time360(frames: Frame[], which: CamName, t0 = 0): number | null {
  const key = yawKey(which);
  let acc = 0;
  const i0 = Math.max(1, frames.findIndex((f) => f.t >= t0));
  for (let i = i0; i < frames.length; i++) {
    acc += Math.abs(angleDiff(frames[i - 1][key], frames[i][key]));
    if (acc >= 2 * Math.PI) return r1(frames[i].t - frames[i0 - 1].t, 2);
  }
  return null;
}

/** Seconds after `t0` until a camera is back within `tol` of the player's facing, or null. */
export function recentreTime(frames: Frame[], which: CamName, t0: number, tol = (15 * Math.PI) / 180): number | null {
  const key = yawKey(which);
  for (const f of frames) if (f.t >= t0 && Math.abs(angleDiff(f[key], f.yaw)) < tol) return r1(f.t - t0, 2);
  return null;
}

/** Time (s after `t0`) until the velocity heading has reversed (within 20°) at ≥ 60 % run speed, and until the camera
 *  yaw has followed (within 20° of the reversed heading). */
export function uturnTimes(frames: Frame[], t0: number): { reverse: number | null; camera: number | null; chaseCamera: number | null; minSpeed: number } {
  const i0 = frames.findIndex((f) => f.t >= t0);
  const h0 = yawOf(frames[i0].vel);
  const back = h0 + Math.PI;
  let reverse: number | null = null;
  let camera: number | null = null;
  let chase: number | null = null;
  let minSpeed = Infinity;
  for (let i = i0; i < frames.length; i++) {
    const f = frames[i];
    const sp = Math.hypot(f.vel.x, f.vel.z);
    if (reverse === null) minSpeed = Math.min(minSpeed, sp);
    if (reverse === null && sp >= 0.6 * MOVE.runSpeed && Math.abs(angleDiff(yawOf(f.vel), back)) < (20 * Math.PI) / 180) reverse = r1(f.t - t0, 2);
    if (camera === null && Math.abs(angleDiff(f.camYaw, back)) < (20 * Math.PI) / 180) camera = r1(f.t - t0, 2);
    if (chase === null && Math.abs(angleDiff(f.chaseYaw, back)) < (20 * Math.PI) / 180) chase = r1(f.t - t0, 2);
  }
  return { reverse, camera, chaseCamera: chase, minSpeed: r1(minSpeed, 2) };
}

/** Steady-state arc: mean speed, mean |turn rate| of the velocity, radius = speed / rate. */
export function arcRadius(frames: Frame[], w: [number, number]): { speed: number; turnDegS: number; radius: number } {
  const F = frames.filter((f) => f.t >= w[0] && f.t <= w[1]);
  const sp: number[] = [];
  const rate: number[] = [];
  for (let i = 1; i < F.length; i++) {
    sp.push(Math.hypot(F[i].vel.x, F[i].vel.z));
    rate.push(Math.abs(angleDiff(yawOf(F[i - 1].vel), yawOf(F[i].vel))) / FIXED_DT);
  }
  const s = mean(sp), r = mean(rate);
  return { speed: r1(s, 2), turnDegS: r1((r * 180) / Math.PI), radius: r1(s / Math.max(r, 1e-6), 2) };
}

/** Fraction of locked frames where both the player's chest and the target are inside the frame (|ndc| ≤ 0.95). */
export function lockFraming(frames: Frame[], aspect = 16 / 9): { lockedFrac: number; bothInFrame: number } {
  const L = frames.filter((f) => f.lockTarget);
  let both = 0;
  for (const f of L) {
    const inF = (p: Vec3) => {
      const c = f.cam;
      const fw = viewDir(c);
      let r = { x: -fw.z, y: 0, z: fw.x }; // cross(fw, up) — right-handed, +Y up
      const rl = Math.hypot(r.x, r.z) || 1;
      r = { x: r.x / rl, y: 0, z: r.z / rl };
      const u = { x: r.y * fw.z - r.z * fw.y, y: r.z * fw.x - r.x * fw.z, z: r.x * fw.y - r.y * fw.x };
      const v = { x: p.x - c.pos.x, y: p.y - c.pos.y, z: p.z - c.pos.z };
      const z = v.x * fw.x + v.y * fw.y + v.z * fw.z;
      if (z <= 0.1) return false;
      const th = Math.tan(((c.fov * Math.PI) / 180) / 2);
      const x = (v.x * r.x + v.y * r.y + v.z * r.z) / (z * th * aspect);
      const y = (v.x * u.x + v.y * u.y + v.z * u.z) / (z * th);
      return Math.abs(x) <= 0.95 && Math.abs(y) <= 0.95;
    };
    if (inF({ x: f.feet.x, y: f.feet.y + 1.2, z: f.feet.z }) && inF(f.lockTarget!)) both++;
  }
  return { lockedFrac: r1(L.length / Math.max(1, frames.length), 3), bothInFrame: r1(both / Math.max(1, L.length), 3) };
}

/** Mode time shares (which parkour states a scenario really exercised). */
export function modeShare(frames: Frame[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of frames) out[f.mode] = (out[f.mode] ?? 0) + FIXED_DT;
  for (const k of Object.keys(out)) out[k] = r1(out[k], 2);
  return out;
}

// ------------------------------------------------------------------------------------------------ scenarios
/** The valley bot: follow MAIN_ROUTE (sprint held), jump at risers / when stuck, slide under trunks. `dir` = the movement
 *  keys toward the next waypoint for the control scheme under test. */
function valleyKeys({ s, st }: ScenarioCtx, dir: (p: Vec3, wp: { x: number; z: number }) => Action[]): Action[] {
  let i = (st.wp as number) ?? 1;
  const p = s.player.pos;
  while (i < MAIN_ROUTE.length && Math.hypot(MAIN_ROUTE[i].x - p.x, MAIN_ROUTE[i].z - p.z) < 3) i++;
  st.wp = i;
  if (i >= MAIN_ROUTE.length) return [];
  const wp = MAIN_ROUTE[i];
  const k: Action[] = ['sprint', ...dir(p, wp)];
  const d = Math.hypot(wp.x - p.x, wp.z - p.z);
  // stuck against something for 0.4 s (a riser, a rock): jump, like a player would
  const sp = Math.hypot(s.player.vel.x, s.player.vel.z);
  st.stuck = sp < 2 && s.player.motor.grounded ? ((st.stuck as number) ?? 0) + 1 / 60 : 0;
  const wantJump = ((wp.move === 'jumpUp' || wp.move === 'gap') && d < 6 && s.player.motor.grounded) || (wp.move === 'climb' && d < 3) || (st.stuck as number) > 0.4;
  if (wantJump && !st.jprev) k.push('jump'); // fresh presses (a held key jumps once)
  st.jprev = wantJump && !st.jprev;
  if (wp.move === 'slide' && d < 5) k.push('sneak');
  return k;
}

const W: Action[] = ['forward'];
const OPEN = { pos: { x: -30, y: 0, z: -20 }, yaw: 0 };

export const SCENARIOS: Scenario[] = [
  {
    name: 'slalom',
    level: 'test',
    spawn: OPEN,
    duration: 8,
    keys: ({ t }) => (t < 1 ? W : [...W, Math.floor((t - 1) / 0.9) % 2 === 0 ? 'left' : 'right']),
  },
  {
    name: 'arc-run',
    level: 'test',
    spawn: { pos: { x: -40, y: 0, z: 0 }, yaw: 0 },
    duration: 7,
    arcWindow: [2.5, 7],
    keys: ({ t }) => (t < 1 ? W : [...W, 'right']),
  },
  {
    name: 'arc-sprint',
    level: 'test',
    spawn: { pos: { x: -40, y: 0, z: 0 }, yaw: 0 },
    duration: 7,
    arcWindow: [2.5, 7],
    keys: ({ t }) => (t < 1 ? ['forward', 'sprint'] : ['forward', 'sprint', 'right']),
  },
  {
    name: 'uturn-pivot (S)',
    level: 'test',
    spawn: OPEN,
    duration: 5,
    uturnAt: 2,
    keys: ({ t }) => (t < 2 ? W : ['back']),
  },
  {
    name: 'uturn-arc (W+D, run)',
    level: 'test',
    spawn: OPEN,
    duration: 5,
    uturnAt: 2,
    keys: ({ t }) => (t < 2 ? W : [...W, 'right']),
  },
  {
    name: 'uturn-arc (W+D, sprint)',
    level: 'test',
    spawn: OPEN,
    duration: 6,
    uturnAt: 2,
    keys: ({ t }) => (t < 2 ? ['forward', 'sprint'] : ['forward', 'sprint', 'right']),
  },
  {
    name: 'turn-in-place (D only)',
    level: 'test',
    spawn: OPEN,
    duration: 5,
    keys: ({ t }) => (t > 0.5 && t < 4.5 ? ['right'] : []),
  },
  {
    name: 'wallrun',
    level: 'test',
    spawn: { pos: { x: 38, y: 0, z: 58 }, yaw: -0.25 },
    duration: 6,
    keys: ({ s, t, st }) => {
      const k: Action[] = ['forward', 'sprint'];
      if (s.player.motor.mode === 'wallRun') st.ran = true;
      if (!st.ran) k.push(...steerKeys(s.steer.heading, s.player.pos, { x: 33.6, z: 74 }));
      if (!st.jumped && s.player.pos.z > 67 && s.player.motor.grounded) {
        st.jumped = true;
        k.push('jump');
      }
      if (t > 4.5) return [];
      return k;
    },
  },
  {
    name: 'climb cliff',
    level: 'test',
    spawn: { pos: { x: 15, y: 0, z: 76 }, yaw: 0 },
    duration: 6.5,
    keys: ({ t, s }) => {
      const k: Action[] = ['forward'];
      if (t > 1.2 && t < 1.3 && s.player.motor.grounded) k.push('jump');
      return k;
    },
  },
  {
    name: 'fort wall',
    level: 'test',
    spawn: { pos: { x: -10, y: 0, z: 141 }, yaw: 0 },
    duration: 7,
    keys: ({ s, st }) => {
      const k: Action[] = ['forward'];
      if (!st.j && s.player.pos.z > 147.6 && s.player.motor.grounded) {
        st.j = true;
        k.push('jump');
      }
      return k;
    },
  },
  {
    name: 'lock-on circle',
    level: 'test',
    spawn: { pos: { x: 6, y: 0, z: 26 }, yaw: 0 },
    enemies: true,
    duration: 6,
    keys: ({ t }) => {
      if (t > 0.3 && t < 0.4) return ['lock'];
      if (t > 0.8 && t < 4.5) return ['right'];
      if (t >= 4.5) return ['left', 'back'];
      return [];
    },
  },
  {
    name: 'valley route',
    level: 'valley',
    duration: 40,
    keys: (c) => valleyKeys(c, (p, wp) => ['forward', ...steerKeys(c.s.steer.heading, p, wp)]),
    // the original movement: point the stick (8-way, camera-relative) at the waypoint, as a player would
    keysMain: (c) => valleyKeys(c, (p, wp) => stickKeys(c.s.viewYaw(), p, wp)),
  },
];

// ------------------------------------------------------------------------------------------------ mouse-look scenarios
/** px per step for a side-to-side look: amplitude A px/step, period P s, between t0 and t1. */
const sweep = (A: number, P: number, t0: number, t1: number) => ({ t }: ScenarioCtx) => (t >= t0 && t < t1 ? { x: A * Math.sin((2 * Math.PI * (t - t0)) / P), y: 0 } : { x: 0, y: 0 });
const scen = (name: string): Scenario => SCENARIOS.find((s) => s.name === name)!;
/** Pixels of mouse travel for a full 360° at the default sensitivity. */
export const PX_PER_360 = (2 * Math.PI) / CHASE.mouseSensitivity;

SCENARIOS.push(
  {
    // a brisk, steady mouse sweep: 3000 px/s (e.g. ≈ 3.75 in/s on an 800 DPI mouse) while standing still
    name: 'look-360 (mouse 3000 px/s)',
    level: 'test',
    spawn: OPEN,
    duration: 2.5,
    keys: () => [],
    mouse: ({ t }) => (t >= 0.5 ? { x: 50, y: 0 } : { x: 0, y: 0 }),
  },
  {
    // run, flick the view 180° to look behind (0.4 s), let go of the mouse: how long until the view is behind again
    name: 'look-back while running',
    level: 'test',
    spawn: OPEN,
    duration: 5,
    keys: () => W,
    mouse: ({ t }) => (t >= 1 && t < 1.4 ? { x: PX_PER_360 / 2 / 24, y: 0 } : { x: 0, y: 0 }),
  },
  { ...scen('slalom'), name: 'slalom+look', mouse: sweep(35, 1.6, 1, 7) },
  { ...scen('wallrun'), name: 'wallrun+look', mouse: sweep(30, 2, 0.5, 5) },
  { ...scen('climb cliff'), name: 'climb+look', mouse: sweep(30, 2, 1.3, 6) },
  { ...scen('lock-on circle'), name: 'lock-on+nudge', mouse: ({ t }) => (t >= 2 && t < 2.4 ? { x: 15, y: -4 } : { x: 0, y: 0 }) },
  { ...scen('valley route'), name: 'valley route+look', mouse: ({ t }) => (t % 6 >= 3 && t % 6 < 4.6 ? { x: 40 * Math.sin((2 * Math.PI * ((t % 6) - 3)) / 1.6), y: 6 * Math.sin((2 * Math.PI * ((t % 6) - 3)) / 0.8) } : { x: 0, y: 0 }) },
);


// ------------------------------------------------------------------------------------------------ attack aim
export type AimVariant = 'stand' | 'run W' | 'run W+D' | 'sprint W';
/**
 * Attack aim against the crosshair: the body faces yaw 0, the mouse turns the view by `deltaDeg`, the player presses
 * attack (light) while doing `variant`; returns the angle (°) between the strike bearing — the `swipe` event's dir, else
 * the body yaw two steps after the press (combat snaps it on the first frame) — and the camera view yaw at the press.
 */
export function aimError(level: Level, deltaDeg: number, variant: AimVariant): { errDeg: number; source: 'swipe' | 'body'; kind: string } {
  const pressAt = variant === 'sprint W' ? 1.6 : 1.0;
  const keysFor = (t: number): Action[] => {
    const k: Action[] = variant === 'stand' ? [] : variant === 'run W' ? ['forward'] : variant === 'run W+D' ? ['forward', 'right'] : ['forward', 'sprint'];
    if (t >= pressAt && t < pressAt + FIXED_DT * 0.5) k.push('attack');
    return k;
  };
  const px = (deltaDeg * Math.PI) / 180 / CHASE.mouseSensitivity;
  const sc: Scenario = {
    name: `aim ${deltaDeg} ${variant}`,
    level: 'test',
    spawn: OPEN,
    duration: pressAt + 0.25,
    keys: ({ t }) => keysFor(t),
    // turn the view over 0.2 s, and keep nudging it 1 px a step so main's follow (0.7 s mouse idle) never pulls it back
    mouse: ({ t }) => (t >= 0.2 && t < 0.4 ? { x: -px / 12, y: 0 } : t >= 0.4 ? { x: (Math.floor(t * 60) % 2 ? 1 : -1) * 1e-3, y: 0 } : { x: 0, y: 0 }),
  };
  let camAtPress: number | null = null;
  let swipeYaw: number | null = null;
  let kind = 'swipe';
  let bodyAfter: number | null = null;
  let pressStep = -1;
  runScenario(sc, level, {
    onStep: (s, t) => {
      if (pressStep < 0 && t >= pressAt) {
        pressStep = 0;
        camAtPress = s.viewYaw();
        s.sim.events.on('swipe', (e) => {
          if (swipeYaw === null && e.ownerId === s.player.id) swipeYaw = Math.atan2(e.dir.x, e.dir.z);
        });
      } else if (pressStep >= 0) {
        pressStep++;
        if (pressStep === 2) {
          bodyAfter = s.player.yaw;
          kind = s.player.view().anim;
        }
      }
    },
  });
  // the swipe event fires at the active frame; the body yaw two steps in is the snapped bearing
  const yaw = swipeYaw ?? bodyAfter ?? 0;
  const err = Math.abs(angleDiff(camAtPress ?? 0, yaw)) * (180 / Math.PI);
  return { errDeg: Math.round(err * 10) / 10, source: swipeYaw !== null ? 'swipe' : 'body', kind };
}
