// WHERE HE CAN BE AFTER A ROLL ON HER WARNING, and whether an arrow meets him there. Pure functions: archer.ts chooses her aim by them (rollShot).
//
// Everything is counted in steps of FIXED_DT, as the sim takes them: he moves, then the arrow flies its step against the place he has moved to,
// and it flies its first step on the step it is loosed. His ground moves are the motor's own (player/motor.ts dodgeStep, groundRun) on open,
// level ground: the roll at its falling speed, then a new direction taken at groundAccel, a carve at speed, sprintAccel above the run. Walls,
// dense growth, water and a jump are not in it, nor the moment in the roll in which he cannot be hit: what meets him then counts as a hit.
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp } from '../../core/math';
import { ARCHER, MOVE } from '../shared/tuning';
import { ARROW, flightPath, type ArrowShot } from './ballistics';

/** He came at this (m/s) or more: he may well go on that way, or turn round. */
const CAME_MIN = 1;
const ROLL_STEPS = Math.round(MOVE.dodgeTime / FIXED_DT);
const CARVE_COS = Math.cos((MOVE.carveMaxDeg * Math.PI) / 180);

/** The roll, as far as his ways depend on it. */
export interface RollStart {
  /** His feet where he began it. */
  feet: Vec3;
  /** The way he rolls (unit, horizontal). */
  dir: { x: number; z: number };
  /** His velocity as he began it. */
  came: { x: number; z: number };
}
/** His ways while the arrow flies: way `w` has him at (x[w][k], z[w][k]) during step `k` of the flight. */
export interface RollWays {
  x: Float64Array[];
  z: Float64Array[];
  /** The first so many are his LIKELY ways. */
  likely: number;
  feetY: number;
  /** Steps since the roll began, at step 0 of the flight. */
  first: number;
  /** m round his body in which the arrow counts as meeting him (its radius and a hand). */
  pad: number;
}

/** One step of his ground velocity toward `top` m/s along the unit (x, z); `top` 0: he stops. (motor.ts groundRun) */
function steer(v: { x: number; z: number }, x: number, z: number, top: number): void {
  const sp = Math.hypot(v.x, v.z);
  const ahead = sp <= 0.5 || v.x * x + v.z * z >= CARVE_COS * sp;
  const accel = top === 0 ? MOVE.groundDecel : ahead && top > MOVE.runSpeed && sp >= MOVE.runSpeed * 0.98 ? MOVE.sprintAccel : MOVE.groundAccel;
  if (top > 0 && ahead && sp >= MOVE.runSpeed * MOVE.carveMinSpeedFrac) {
    const most = MOVE.sprintCarveRate * FIXED_DT;
    const a = clamp(Math.atan2(v.x * z - v.z * x, v.x * x + v.z * z), -most, most);
    const s = Math.min(top, sp + accel * FIXED_DT) / sp;
    const c = Math.cos(a) * s, q = Math.sin(a) * s, vx = v.x;
    v.x = vx * c - v.z * q;
    v.z = vx * q + v.z * c;
    return;
  }
  const dx = x * top - v.x, dz = z * top - v.z;
  const l = Math.hypot(dx, dz);
  const f = l <= accel * FIXED_DT || l < 1e-9 ? 1 : (accel * FIXED_DT) / l;
  v.x += dx * f;
  v.z += dz * f;
}

/** Every way he may plausibly go, for an arrow loosed on step `first` of the roll and after it. `hand`: m of clearance she leaves him. */
export function waysOf(roll: RollStart, first: number, hand: number): RollWays {
  const { dir, came, feet } = roll;
  const gos: { x: number; z: number; top: number }[] = [];
  // (one who rolls the way he runs has the same way twice: it counts once)
  const add = (x: number, z: number, top: number): void => {
    if (!gos.some((g) => g.top === top && (top === 0 || g.x * x + g.z * z > 0.9999))) gos.push({ x, z, top });
  };
  const sp = Math.hypot(came.x, came.z);
  const ran = sp >= CAME_MIN;
  const cx = ran ? came.x / sp : 0, cz = ran ? came.z / sp : 0;
  add(dir.x, dir.z, 0);
  for (const top of [MOVE.runSpeed, MOVE.sprintSpeed]) {
    add(dir.x, dir.z, top);
    if (ran) add(cx, cz, top);
  }
  const likely = gos.length;
  if (ran) add(-cx, -cz, MOVE.runSpeed);
  add(-dir.x, -dir.z, MOVE.runSpeed);
  add(-dir.x, -dir.z, MOVE.sprintSpeed); // (11 of the last 32 it struck sprinted straight back)
  const steps = Math.ceil(ARROW.life / FIXED_DT);
  const ways: RollWays = { x: [], z: [], likely, feetY: feet.y, first, pad: ARCHER.arrowRadius + hand };
  const v = { x: 0, z: 0 };
  for (const g of gos) {
    const xs = new Float64Array(steps), zs = new Float64Array(steps);
    let x = feet.x, z = feet.z;
    for (let n = 1; n < first + steps; n++) {
      if (n <= ROLL_STEPS) {
        const s = MOVE.dodgeSpeedStart + ((MOVE.dodgeSpeedEnd - MOVE.dodgeSpeedStart) * (n - 1)) / ROLL_STEPS;
        v.x = dir.x * s;
        v.z = dir.z * s;
      } else steer(v, g.x, g.z, g.top);
      x += v.x * FIXED_DT;
      z += v.z * FIXED_DT;
      if (n < first) continue;
      xs[n - first] = x;
      zs[n - first] = z;
    }
    ways.x.push(xs);
    ways.z.push(zs);
  }
  return ways;
}

/** The arrow's height at the end of every step of its whole life ([0]: the bow). The same for every shot of one pitch, whichever way it is turned. */
export const arrowHeights = (bow: Vec3, shot: ArrowShot): number[] => flightPath(bow, shot.vel, ARROW.life).map((p) => p.y);

/** Does the step from (x, z) by (dx, dz) touch the square of half width `half` round (cx, cz) between the fractions `from` and `to` of it? */
function touches(x: number, z: number, dx: number, dz: number, cx: number, cz: number, half: number, from: number, to: number): boolean {
  if (Math.abs(dx) < 1e-12) {
    if (Math.abs(x - cx) > half) return false;
  } else {
    const a = (cx - half - x) / dx, b = (cx + half - x) / dx;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  if (Math.abs(dz) < 1e-12) {
    if (Math.abs(z - cz) > half) return false;
  } else {
    const a = (cz - half - z) / dz, b = (cz + half - z) / dz;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to;
}

/** On which of his ways does the arrow meet him, anywhere in its flight? `likely`: on how many of the likely ones; `any`: on one at all. */
export function meets(ways: RollWays, bow: Vec3, shot: ArrowShot, heights: readonly number[]): { likely: number; any: boolean } {
  const n = ways.x.length;
  const dx = shot.vel.x * FIXED_DT, dz = shot.vel.z * FIXED_DT;
  const half = BODY_SIZE.player.radius + ways.pad;
  const feet = ways.feetY;
  let met = 0; // (a bit for each way)
  for (let k = 0; k + 1 < heights.length && k < ways.x[0].length; k++) {
    const y = heights[k], dy = heights[k + 1] - y;
    if (y < feet && dy <= 0) break; // it is in the ground
    const top = feet + (ways.first + k <= ROLL_STEPS ? CROUCH_HEIGHT : BODY_SIZE.player.height) + ways.pad;
    // the part of this step in which it is between his feet and his head
    let from = 0, to = 1;
    if (Math.abs(dy) < 1e-12) {
      if (y > top) continue;
    } else {
      const a = (feet - y) / dy, b = (top - y) / dy;
      from = Math.max(0, Math.min(a, b));
      to = Math.min(1, Math.max(a, b));
      if (from > to) continue;
    }
    for (let w = 0; w < n; w++) if (!(met & (1 << w)) && touches(bow.x + dx * k, bow.z + dz * k, dx, dz, ways.x[w][k], ways.z[w][k], half, from, to)) met |= 1 << w;
  }
  let likely = 0;
  for (let w = 0; w < ways.likely; w++) if (met & (1 << w)) likely++;
  return { likely, any: met !== 0 };
}
