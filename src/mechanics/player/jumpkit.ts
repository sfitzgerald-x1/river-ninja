// Real-motor JUMP DRIVERS for other modules' tests (lead request: the world's closure checks). They play the BEST-KNOWN
// input patterns the motor's own measurement found (airReach.ts → AIR_REACH_MEASURED / MOTOR_REACH.air), so a crossing
// a closure reports can be verified with the real Player instead of random inputs (which never find these patterns):
//   longJump  run (sprint) at a target over an edge, take off inside COYOTE time just past the edge, hold the jump,
//             double-jump LATE and air-dash LATE (≈ 0.6 s / 1.2 s after take-off: more airtime, not height), mantle a
//             grabbed ledge; or a standing jump from the edge (run-up 0)
//   highJump  a standing jump at a face for HEIGHT: held jump, double jump at the apex, ledge grab + mantle optional
// Both take an optional jitter (± ticks on every press, ± heading) and return where he ended and whether he stands.
// Test helper (not game code): import from 'src/mechanics/player/jumpkit'.
import type { Action } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import type { Sim } from '../../core/sim';
import type { Player } from './player';
import { inp } from './testkit';

const DT = 1 / 60;
/** Rises of the measured grid and, per rise, the best (double jump, dash) tick offsets after take-off — from a run-up
 *  (≥ 2 m: every run-up from 2 to 14 m plays the same) and standing at the edge, onto a deck / onto terrain. */
const RISES = [-4, -2, -1, 0, 1, 2, 3, 3.5, 4];
const BEST: Record<'run' | 'stand', Record<'solid' | 'terrain', [number | null, number | null][]>> = {
  run: {
    solid: [[44, 90], [44, 80], [38, 78], [38, 78], [44, 80], [36, 70], [36, 70], [36, 70], [52, 30]],
    terrain: [[44, 90], [44, 80], [44, 80], [36, 70], [36, 70], [52, 30], [44, 30], [44, 30], [null, null]],
  },
  stand: {
    solid: [[44, 90], [44, 79], [44, 81], [44, 79], [44, 79], [37, 71], [52, 30], [52, 30], [52, 30]],
    terrain: [[44, 81], [43, 81], [43, 79], [37, 71], [51, 31], [52, 30], [51, 30], [44, 30], [null, null]],
  },
};
/** Ticks after leaving the edge for the coyote take-off (the motor allows 0.1 s = 6 ticks; the best tries used ≈ 5). */
const COYOTE_TICK = 5;

export interface Jitter {
  /** ± ticks on every press (uniform integer). */
  ticks?: number;
  /** ± radians on the heading (uniform). */
  yaw?: number;
  seed?: number;
}
export interface JumpResult {
  /** Grounded and in ground mode at the end (landed standing, a grab mantled included). */
  standing: boolean;
  /** Where the feet ended. */
  landed: Vec3;
  /** The motor mode at the end. */
  mode: string;
  /** Steps played. */
  ticks: number;
  /** He took off (false: he never left the ground inside maxTicks). */
  jumped: boolean;
}
export interface LongJumpOpts {
  /** A point on the far side: the heading of the run and the jump (world x / z). */
  target: { x: number; z: number };
  /** Landing height minus take-off height (m) — picks the best timing; default 0. */
  rise?: number;
  /** What he lands on — picks the best timing; default 'solid'. */
  onto?: 'solid' | 'terrain';
  /** True: he stands AT the edge — a standing jump at once (run-up 0). Default false: he sprints until the edge. */
  standing?: boolean;
  jitter?: Jitter;
  /** Give up after this many steps (default 600). */
  maxTicks?: number;
}

const yawTo = (p: Player, t: { x: number; z: number }) => Math.atan2(t.x - p.pos.x, t.z - p.pos.z);
function jit(j: Jitter | undefined) {
  const rng = new Rng(j?.seed ?? 1);
  const t = j?.ticks ?? 0;
  const y = j?.yaw ?? 0;
  return { tick: () => (t ? Math.round(rng.range(-t, t)) : 0), yaw: y ? rng.range(-y, y) : 0 };
}

/** Run at `target`, take off over the edge with the best-known pattern for (run-up, rise), and land. */
export function longJump(sim: Sim, p: Player, o: LongJumpOpts): JumpResult {
  const J = jit(o.jitter);
  const rise = o.rise ?? 0;
  const k = RISES.reduce((b, r, i) => (Math.abs(r - rise) < Math.abs(RISES[b] - rise) ? i : b), 0);
  const [dj0, dash0] = BEST[o.standing ? 'stand' : 'run'][o.onto ?? 'solid'][k];
  const dj = dj0 === null ? null : Math.max(1, dj0 + J.tick());
  const dash = dash0 === null ? null : Math.max(1, dash0 + J.tick());
  const coyote = Math.max(0, Math.min(COYOTE_TICK, COYOTE_TICK + J.tick()));
  const yaw = yawTo(p, o.target) + J.yaw;
  const run: Action[] = o.standing ? ['forward'] : ['forward', 'sprint'];
  let off = -1; // ticks since he left the ground (running)
  let jt = -1;
  let i = 0;
  const y0 = p.pos.y;
  for (; i < (o.maxTicks ?? 600); i++) {
    const pressed: Action[] = [];
    if (jt < 0) {
      if (o.standing) pressed.push('jump');
      else if (!p.motor.grounded) {
        off++;
        if (off >= coyote) pressed.push('jump');
      }
      if (pressed.length) jt = i;
    } else {
      if (dj !== null && i === jt + dj) pressed.push('jump');
      if (dash !== null && i === jt + dash) pressed.push('dodge');
    }
    const rising = !p.motor.grounded && p.vel.y > 0;
    const down: Action[] = [...run, ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    if (jt >= 0 && i > jt + 3 && p.motor.grounded) break;
    if (p.pos.y < y0 - 40) break;
  }
  return { standing: p.motor.grounded && p.motor.mode === 'ground', landed: { ...p.pos }, mode: p.motor.mode, ticks: i, jumped: jt >= 0 };
}

export interface HighJumpOpts {
  /** A point on the face (or beyond it): the heading. */
  toward: { x: number; z: number };
  /** Spend the double jump at the apex (default true). */
  double?: boolean;
  /** A ledge grab + mantle counts (default true); false: a hang is released (only landing ON the top counts). */
  grab?: boolean;
  jitter?: Jitter;
  maxTicks?: number;
}
/** A standing jump at a face for height: held jump, double jump at the apex, then (optionally) the grab + mantle. */
export function highJump(sim: Sim, p: Player, o: HighJumpOpts): JumpResult & { peak: number } {
  const J = jit(o.jitter);
  const yaw = yawTo(p, o.toward) + J.yaw;
  const late = J.tick();
  const y0 = p.pos.y;
  let peak = y0;
  let apex = -1;
  let doubled = o.double === false;
  let i = 0;
  for (; i < (o.maxTicks ?? 300); i++) {
    const pressed: Action[] = i === 0 ? ['jump'] : [];
    if (i > 2 && apex < 0 && p.vel.y <= 0 && !p.motor.grounded) apex = i;
    if (!doubled && apex >= 0 && i >= apex + Math.max(0, late)) {
      pressed.push('jump');
      doubled = true;
    }
    const rising = !p.motor.grounded && p.vel.y > 0;
    sim.step(inp({ yaw, down: ['forward', ...(pressed.length || rising ? (['jump'] as Action[]) : [])], pressed }), DT);
    peak = Math.max(peak, p.pos.y);
    if (p.motor.mode === 'ledgeHang') {
      if (o.grab === false) sim.step(inp({ yaw, down: ['sneak'], pressed: ['sneak'] }), DT);
      else sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    }
    if (i > 3 && p.motor.grounded) break;
    if (p.pos.y < y0 - 40) break;
  }
  return { standing: p.motor.grounded && p.motor.mode === 'ground', landed: { ...p.pos }, mode: p.motor.mode, ticks: i, jumped: true, peak };
}

// ================================================================================================= wall run (M-WALL)
/** Best-known exit timings (ticks after leaving the wall) measured by wallReach.ts: for the farthest reach the double
 *  jump goes at the apex of the exit (or at once when the exit has no rise) and the air dash late. */
export const WALL_EXIT_TIMING = { kick: { dj: 34, dash: 58 }, jumpOff: { dj: 6, dash: 42 } } as const;

export interface WallRunOpts {
  /** The runnable face on the ground plane: he runs from `from` toward `to` (the side he approaches from is the side he runs on). */
  wall: { from: { x: number; z: number }; to: { x: number; z: number } };
  /** 'sprint' / 'run': a ground entry (he runs into the face); 'jump': a sprint jump ≈ 1.2 m before it; 'onWall': he is
   *  already running on it (a chained section). Default 'jump'. */
  entry?: 'sprint' | 'run' | 'jump' | 'onWall';
  /** 'kick': Space mid-run (a kick away), then steer at `target`; 'jumpOff': run off the face's end, then steer at
   *  `target`; 'toWall': kick, steer at `target` (default: 45° across, forward) and run on the opposite face; 'none':
   *  only the run. */
  exit: 'kick' | 'jumpOff' | 'toWall' | 'none';
  /** Where the exit heads (world x / z). Required except for 'none'. */
  target?: { x: number; z: number };
  /** Seconds into the run for a 'kick' / 'toWall' exit (default 0.45). */
  kickAfter?: number;
  /** Spend the double jump / the air dash after the exit (default true / true), at these ticks after leaving the wall
   *  (default WALL_EXIT_TIMING). */
  double?: boolean;
  dash?: boolean;
  djTick?: number;
  dashTick?: number;
  /** The aim point on the face for the approach, metres from `from` along it (default 2.5). */
  aimAlong?: number;
  jitter?: Jitter;
  maxTicks?: number;
}
export interface WallRunResult {
  /** A wall run started on the face. */
  ran: boolean;
  /** Metres run along the face (projected on from → to) and the feet's height change over the run. */
  ranAlong: number;
  runDy: number;
  runTime: number;
  /** 'toWall': a run started on the opposite face. */
  onWall: boolean;
  /** Grounded in ground mode at the end (a grab mantled counts). */
  standing: boolean;
  /** Where the feet ended. */
  ended: Vec3;
  /** The pose he left the (first) wall at (null: he never ran / never left). */
  exitAt: Vec3 | null;
  /** The first pose he stood on after leaving the wall (null: none — 'toWall' / 'none', or he never landed). */
  firstGround: Vec3 | null;
  /** He touched water (feet at or below a surface) after the run began. */
  wet: boolean;
  mode: string;
  ticks: number;
}

/** Drive the real player through one wall-run section (see WallRunOpts). */
export function wallRun(sim: Sim, p: Player, o: WallRunOpts): WallRunResult {
  const J = jit(o.jitter);
  const f = o.wall.from;
  const t = o.wall.to;
  const L = Math.hypot(t.x - f.x, t.z - f.z);
  const u = { x: (t.x - f.x) / L, z: (t.z - f.z) / L };
  let n = { x: -u.z, z: u.x };
  if ((p.pos.x - f.x) * n.x + (p.pos.z - f.z) * n.z < 0) n = { x: -n.x, z: -n.z };
  const along = (q: { x: number; z: number }) => (q.x - f.x) * u.x + (q.z - f.z) * u.z;
  const off = (q: { x: number; z: number }) => (q.x - f.x) * n.x + (q.z - f.z) * n.z;
  const entry = o.entry ?? 'jump';
  const aim = { x: f.x + u.x * (o.aimAlong ?? 2.5), z: f.z + u.z * (o.aimAlong ?? 2.5) };
  const runYaw = Math.atan2(u.x, u.z);
  const approachYaw = (entry === 'onWall' ? runYaw : yawTo(p, aim)) + J.yaw;
  const a = Math.abs(Math.asin(Math.max(-1, Math.min(1, Math.sin(approachYaw) * n.x + Math.cos(approachYaw) * n.z))));
  const sprint = entry !== 'run';
  const kickTick = Math.max(1, Math.round((o.kickAfter ?? 0.45) / DT) + J.tick());
  const timing = o.exit === 'kick' || o.exit === 'toWall' ? WALL_EXIT_TIMING.kick : WALL_EXIT_TIMING.jumpOff;
  const dj = o.double === false ? null : Math.max(1, (o.djTick ?? timing.dj) + J.tick());
  const dash = o.dash === false ? null : Math.max(1, (o.dashTick ?? timing.dash) + J.tick());
  const jumpAt = J.tick() * 0.05;
  let jumped = entry === 'onWall';
  let runStart = -1;
  let runA0 = 0;
  let runY0 = 0;
  let ranAlong = 0;
  let runDy = 0;
  let runTime = 0;
  let left = -1; // tick he left the (first) wall
  let kicked = false;
  let onWall = false;
  let wet = false;
  let firstGround: Vec3 | null = null;
  let exitAt: Vec3 | null = null;
  const y0 = p.pos.y;
  let i = 0;
  for (; i < (o.maxTicks ?? 600); i++) {
    const m = p.motor;
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && off(p.pos) <= 0.35 + 1.2 * Math.sin(a) + 0.2 + jumpAt) {
      pressed.push('jump');
      jumped = true;
    }
    if (runStart < 0 && m.mode === 'wallRun') {
      runStart = i;
      runA0 = along(p.pos);
      runY0 = p.pos.y;
    }
    const running = runStart >= 0 && left < 0;
    if (running && m.mode === 'wallRun' && (o.exit === 'kick' || o.exit === 'toWall') && !kicked && i - runStart >= kickTick) {
      pressed.push('jump');
      kicked = true;
    }
    if (running && m.mode !== 'wallRun') {
      left = i;
      exitAt = { ...p.pos };
      ranAlong = along(p.pos) - runA0;
      runDy = p.pos.y - runY0;
      runTime = (i - runStart) * DT;
    }
    if (left >= 0 && o.exit !== 'toWall' && o.exit !== 'none') {
      if (dj !== null && i === left + dj) pressed.push('jump');
      if (dash !== null && i === left + dash) pressed.push('dodge');
    }
    // ('toWall' without a target: 45° across the slot, forward along the wall)
    const across = Math.atan2(u.x - n.x, u.z - n.z);
    const exitYaw = o.target ? yawTo(p, o.target) : across;
    let yaw = running ? runYaw : left >= 0 && (o.target || o.exit === 'toWall') ? exitYaw : approachYaw;
    if (running && kicked) yaw = exitYaw;
    const rising = !m.grounded && p.vel.y > 0 && m.mode !== 'wallRun';
    const down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : []), ...(pressed.includes('jump') || (rising && runStart < 0) ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (runStart >= 0) {
      const w = sim.physics.waterAt(p.pos.x, p.pos.z);
      if (w && p.pos.y <= w.surfaceY) wet = true;
    }
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    if (o.exit === 'none' && left >= 0) break;
    if (o.exit === 'toWall' && kicked && left >= 0 && p.motor.mode === 'wallRun' && i > left + 2) {
      onWall = true;
      break;
    }
    if (left >= 0 && p.motor.grounded && p.motor.mode === 'ground') {
      firstGround = { ...p.pos };
      break;
    }
    if (runStart < 0 && jumped && p.motor.grounded && i > 20) break; // (never stuck: no run)
    if (p.pos.y < y0 - 40) break;
  }
  if (runStart >= 0 && left < 0) {
    ranAlong = along(p.pos) - runA0;
    runDy = p.pos.y - runY0;
    runTime = (i - runStart) * DT;
  }
  return { ran: runStart >= 0, ranAlong, runDy, runTime, onWall, standing: p.motor.grounded && p.motor.mode === 'ground', ended: { ...p.pos }, exitAt, firstGround, wet, mode: p.motor.mode, ticks: i };
}
