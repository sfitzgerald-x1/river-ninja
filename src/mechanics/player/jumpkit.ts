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
