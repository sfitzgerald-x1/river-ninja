// Real-motor JUMP DRIVERS for other modules' tests (lead request: the world's closure checks). They play the BEST-KNOWN
// input patterns the motor's own measurement found (airReach.ts → AIR_REACH_MEASURED / MOTOR_REACH.air), so a crossing
// a closure reports can be verified with the real Player instead of random inputs (which never find these patterns):
//   longJump  run (sprint) at a target over an edge, take off inside COYOTE time just past the edge, hold the jump,
//             double-jump LATE and air-dash LATE (≈ 0.6 s / 1.2 s after take-off: more airtime, not height), mantle a
//             grabbed ledge; or a standing jump from the edge (run-up 0)
//   highJump  a standing jump at a face for HEIGHT: held jump, double jump at the apex, ledge grab + mantle optional
//   wallRun   one wall-run section: a ground (sprint / run) or jump entry along a face, then a kick / jump-off / a run
//             onto the opposite face, optional double jump + air dash after (M-WALL: WALL_RUN_DESIGN)
//   slotChain a SLOT CANYON: run face A, kick across, run face B, … exactly N exchanges, ride the last run out onto the
//             far deck, optional double jump + dash after (WALL_RUN_DESIGN.required.slotGorge)
// Both take an optional jitter (± ticks on every press, ± heading) and return where he ended and whether he stands.
// Test helper (not game code): import from 'src/mechanics/player/jumpkit'.
import type { Action } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import type { Sim } from '../../core/sim';
import { createCombatKit } from '../combat/kit';
import type { PlayerCombatModule } from '../shared/player';
import type { Player } from './player';
import { inp } from './testkit';

/** PHASE in the drivers: the REAL combat kit with Phase granted (the Ronin's bell) — pass it as the player's combat
 *  (`createPlayer({ …, combat: phaseKit() })`). The drivers press F (`ability3`) with the stick held: every rule of the
 *  step stays the game's own (combat's press rules, the motor's 0.5 s lockout, two air steps per airborne period,
 *  refused while attached). A player without Phase simply never steps. */
export function phaseKit(): PlayerCombatModule {
  const kit = createCombatKit();
  kit.combat.ab.grant('phase');
  return kit.combat;
}
/** The measured best Phase timings (slotPhase.ts, every-tick refinement): a long jump with two air steps (ticks after
 *  take-off), and one wall + the kit + two steps (ticks after leaving the wall). */
export const PHASE_BEST = { jump: { dj: 40, dash: 79, steps: [32, 78] }, wall: { dj: 13, dash: 37, steps: [25, 59] } } as const;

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
  /** Air Phase steps (needs `phaseKit()`): ticks after take-off for each press, forward along the heading; `true`: the
   *  measured best (PHASE_BEST.jump, its double jump and dash too). */
  phase?: true | readonly number[];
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
  const [dj0, dash0] = o.phase === true ? [PHASE_BEST.jump.dj, PHASE_BEST.jump.dash] : BEST[o.standing ? 'stand' : 'run'][o.onto ?? 'solid'][k];
  const steps = (o.phase === true ? PHASE_BEST.jump.steps : o.phase ?? []).map((q) => Math.max(1, q + J.tick()));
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
      if (steps.includes(i - jt)) pressed.push('ability3');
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
  /** Air Phase steps after the exit (needs `phaseKit()`): ticks after leaving the wall, toward `target`; `true`: the
   *  measured best (PHASE_BEST.wall, its double jump and dash too unless djTick / dashTick are given). */
  phase?: true | readonly number[];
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
  const ph = o.phase === true;
  const dj = o.double === false ? null : Math.max(1, (o.djTick ?? (ph ? PHASE_BEST.wall.dj : timing.dj)) + J.tick());
  const dash = o.dash === false ? null : Math.max(1, (o.dashTick ?? (ph ? PHASE_BEST.wall.dash : timing.dash)) + J.tick());
  const wallSteps = (o.phase === true ? PHASE_BEST.wall.steps : o.phase ?? []).map((q) => Math.max(1, q + J.tick()));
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
      if (wallSteps.includes(i - left)) pressed.push('ability3');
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

// ============================================================================================ slotChain
export interface SlotChainOpts {
  /** The FIRST face on the ground plane: he runs from `from` toward `to` on the side he approaches from. */
  wall: { from: { x: number; z: number }; to: { x: number; z: number } };
  /** Exchanges (across to the other face): runs = exchanges + 1. A further run (he touched a face again) is reported as
   *  extraRun. */
  exchanges: number;
  /** How he crosses to the other face: 'kick' (default; a wall kick late in each run) or 'phase' (needs `phaseKit()`:
   *  he rides each run out, then Phase-steps toward the other face `stepAt` ticks after leaving it, at `across`). */
  exchange?: 'kick' | 'phase';
  /** 'phase': ticks after leaving a run before the step across (default 3; at 35° the window is 1–6). */
  stepAt?: number;
  /** 'sprint': a ground entry (he sprints into the face at ≈ 30°); 'jump': a sprint jump ≈ 1.2 m before it. Default 'sprint'. */
  entry?: 'sprint' | 'jump';
  /** Seconds into each run before the kick across (default 0.95 — late in the 1.1 s run: the measured best; a ± 3–7 /
   *  + 8 tick window still chains). */
  kickAfter?: number;
  /** Heading across, radians off the run line toward the other face (default 30° for a kick, 35° for a Phase step: on
   *  the real kit, 35° crosses a 4.0 m slot 10 / 10 jittered for a step 1–6 ticks after the run; 25° only 4–6 / 10). */
  across?: number;
  /** After the last run: the double jump / air dash this many ticks after leaving it (default none). */
  djTick?: number;
  dashTick?: number;
  /** The aim point on the first face for the approach, metres from `from` along it (default 2.5). */
  aimAlong?: number;
  jitter?: Jitter;
  maxTicks?: number;
}
export interface SlotChainResult {
  /** Runs made (each: seconds on the wall, metres along it, feet at its start / highest). */
  runs: { time: number; length: number; y0: number; yMax: number }[];
  /** More runs than exchanges + 1 started (he touched a face after the last run). */
  extraRun: boolean;
  /** The first pose he stood on after the last run (null: none — he fell). */
  firstGround: Vec3 | null;
  standing: boolean;
  ended: Vec3;
  /** Highest feet above where he started. */
  maxRise: number;
  mode: string;
  ticks: number;
}
/** Drive the real player through a slot canyon (see SlotChainOpts). He starts on the approach, facing roughly along it. */
export function slotChain(sim: Sim, p: Player, o: SlotChainOpts): SlotChainResult {
  const J = jit(o.jitter);
  const f = o.wall.from;
  const t = o.wall.to;
  const L = Math.hypot(t.x - f.x, t.z - f.z);
  const u = { x: (t.x - f.x) / L, z: (t.z - f.z) / L };
  let n = { x: -u.z, z: u.x };
  if ((p.pos.x - f.x) * n.x + (p.pos.z - f.z) * n.z < 0) n = { x: -n.x, z: -n.z }; // (n: from face A toward his side)
  const off = (q: { x: number; z: number }) => (q.x - f.x) * n.x + (q.z - f.z) * n.z;
  const along = (q: { x: number; z: number }) => (q.x - f.x) * u.x + (q.z - f.z) * u.z;
  const aim = { x: f.x + u.x * (o.aimAlong ?? 2.5), z: f.z + u.z * (o.aimAlong ?? 2.5) };
  const runYaw = Math.atan2(u.x, u.z);
  const approachYaw = yawTo(p, aim) + J.yaw;
  const a = Math.abs(Math.asin(Math.max(-1, Math.min(1, Math.sin(approachYaw) * n.x + Math.cos(approachYaw) * n.z))));
  const entry = o.entry ?? 'sprint';
  const viaPhase = o.exchange === 'phase';
  const across = (o.across ?? (viaPhase ? (35 * Math.PI) / 180 : Math.PI / 6)) + (o.jitter?.yaw ? J.yaw : 0);
  const kickT = Array.from({ length: o.exchanges }, () => Math.max(1, Math.round((o.kickAfter ?? 0.95) / DT) + J.tick()));
  const stepT = Array.from({ length: o.exchanges }, () => Math.max(1, (o.stepAt ?? 3) + J.tick()));
  let stepDue = -1;
  const dj = o.djTick === undefined ? null : Math.max(1, o.djTick + J.tick());
  const dash = o.dashTick === undefined ? null : Math.max(1, o.dashTick + J.tick());
  const jumpAt = J.tick() * 0.05;
  const y0 = p.pos.y;
  const runs: SlotChainResult['runs'] = [];
  let jumped = false;
  let idx = -1;
  let onRun = false;
  let start = 0;
  let a0 = 0;
  let cur: SlotChainResult['runs'][number] | null = null;
  let kicked = false;
  let sideA = true; // the run in progress is on face A
  let left = -1;
  let extraRun = false;
  let firstGround: Vec3 | null = null;
  let maxY = p.pos.y;
  let i = 0;
  for (; i < (o.maxTicks ?? 900); i++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (!jumped && entry === 'jump' && m.grounded && off(p.pos) <= 0.35 + 1.2 * Math.sin(a) + 0.2 + jumpAt) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      idx++;
      if (idx > o.exchanges) extraRun = true;
      start = i;
      a0 = along(p.pos);
      sideA = off(p.pos) < 1.0; // (face A is at off 0; the opposite face is further out along n)
      cur = { time: 0, length: 0, y0: p.pos.y, yMax: p.pos.y };
      kicked = false;
    }
    if (onRun && cur) cur.yMax = Math.max(cur.yMax, p.pos.y);
    if (i === stepDue) pressed.push('ability3');
    if (!viaPhase && onRun && wall && !kicked && idx < o.exchanges && i - start >= kickT[idx]) {
      pressed.push('jump');
      kicked = true;
    }
    if (onRun && !wall) {
      onRun = false;
      if (cur) {
        cur.time = (i - start) * DT;
        cur.length = along(p.pos) - a0;
        runs.push(cur);
        cur = null;
      }
      if (idx >= o.exchanges) left = i;
      else if (viaPhase) stepDue = i + stepT[idx];
    }
    if (left >= 0) {
      if (dj !== null && i === left + dj) pressed.push('jump');
      if (dash !== null && i === left + dash) pressed.push('dodge');
    }
    let yaw: number;
    if (idx < 0) yaw = approachYaw;
    else if (onRun && !kicked) yaw = runYaw;
    else if (idx < o.exchanges) {
      // toward the other face: away from face A (+n) when he was on A, back toward it (−n) when on the opposite face
      const s = sideA ? 1 : -1;
      yaw = Math.atan2(u.x * Math.cos(across) + n.x * s * Math.sin(across), u.z * Math.cos(across) + n.z * s * Math.sin(across));
    } else yaw = runYaw;
    const rising = !m.grounded && p.vel.y > 0 && !wall && idx < 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    sim.step(inp({ yaw, down, pressed }), DT);
    if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), DT);
    maxY = Math.max(maxY, p.pos.y);
    if (idx >= 0 && !onRun && p.motor.grounded && p.motor.mode === 'ground') {
      firstGround = { ...p.pos };
      break;
    }
    if (p.pos.y < y0 - 40) break;
  }
  return { runs, extraRun, firstGround, standing: p.motor.grounded && p.motor.mode === 'ground', ended: { ...p.pos }, maxRise: maxY - y0, mode: p.motor.mode, ticks: i };
}
