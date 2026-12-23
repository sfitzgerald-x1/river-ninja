// Projectile ballistics (a copy of the archer's solver, src/mechanics/archer/ballistics.ts, so this boss does not depend on that branch): the
// ARCHER.arrowGravity. The aim solver integrates the SAME discrete 60 Hz flight the combat kit's projectile uses
// (combat/shuriken.ts `flightStep`: flat part, then semi-implicit gravity, the first update on the spawn step), so a
// solved shot passes through its aim point to within a few millimetres at any range — no analytic approximation.
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { inflateBox, segmentBox } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { ARCHER } from '../shared/tuning';

const EPS = 1e-9;

export interface ArrowParams {
  speed: number;
  gravity: number;
  flatTime: number;
  life: number;
}

export const ARROW: ArrowParams = { speed: ARCHER.arrowSpeed, gravity: ARCHER.arrowGravity, flatTime: ARCHER.arrowFlatTime, life: 1.6 }; // (her own life: the archers' grew with their 60 m bow, hers stays)

/** One flight step exactly as the kit's projectile takes it (age at the start of the step → dy and the new vy). */
function step(age: number, vy: number, g: number, flat: number, dt: number): { dy: number; vy: number } {
  let falling = Math.min(dt, Math.max(0, age + dt - flat));
  if (falling < EPS) falling = 0;
  else if (dt - falling < EPS) falling = dt;
  const nvy = vy - g * falling;
  const dy = falling === dt ? nvy * dt : vy * (dt - falling) + nvy * falling;
  return { dy, vy: nvy };
}

/**
 * Height gained (m, relative to the launch point) and time of flight when the arrow, launched at `pitch` (radians, + up),
 * has covered `dist` metres horizontally. Linear inside the last step (positions are linear within a step).
 */
export function heightAt(dist: number, pitch: number, a: ArrowParams = ARROW, dt = FIXED_DT): { y: number; t: number } {
  const vh = a.speed * Math.cos(pitch);
  let vy = a.speed * Math.sin(pitch);
  if (vh <= 1e-6) return { y: 0, t: Infinity };
  const steps = dist / (vh * dt);
  const whole = Math.floor(steps);
  let y = 0;
  let age = 0;
  for (let k = 0; k < whole; k++) {
    const s = step(age, vy, a.gravity, a.flatTime, dt);
    y += s.dy;
    vy = s.vy;
    age += dt;
  }
  const frac = steps - whole;
  if (frac > 0) y += step(age, vy, a.gravity, a.flatTime, dt).dy * frac;
  return { y, t: steps * dt };
}

export interface ArrowShot {
  /** Launch velocity (m/s). */
  vel: Vec3;
  /** Seconds from launch until the arrow is over the aim point. */
  flight: number;
  /** Launch pitch (radians, + up). */
  pitch: number;
  /** Unit launch direction (CharacterView.aim). */
  dir: Vec3;
  /** False when the aim point is beyond the arrow's reach (life) — the solver still returns its best pitch. */
  reachable: boolean;
}

/**
 * Launch velocity that puts the arrow through `target` from `origin` (the low, direct solution). Newton iterations on
 * the pitch against the discrete flight (heightAt); converges in ≤ 6 iterations inside the archer's 30 m band.
 */
export function solveShot(origin: Vec3, target: Vec3, a: ArrowParams = ARROW): ArrowShot {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dz);
  const hx = dist > 1e-6 ? dx / dist : 0;
  const hz = dist > 1e-6 ? dz / dist : 1;
  let pitch = Math.atan2(dy, Math.max(dist, 1e-6));
  if (dist > 0.3) {
    for (let i = 0; i < 8; i++) {
      const f = heightAt(dist, pitch, a).y - dy;
      if (Math.abs(f) < 1e-4) break;
      const h = 1e-4;
      const d = (heightAt(dist, pitch + h, a).y - heightAt(dist, pitch - h, a).y) / (2 * h);
      if (!(Math.abs(d) > 1e-9)) break;
      pitch = Math.max(-1.45, Math.min(1.0, pitch - f / d));
    }
  }
  const { t } = heightAt(dist, pitch, a);
  const c = Math.cos(pitch);
  const dir = { x: hx * c, y: Math.sin(pitch), z: hz * c };
  return { vel: { x: dir.x * a.speed, y: dir.y * a.speed, z: dir.z * a.speed }, flight: dist > 0.3 ? t : 0, pitch, dir, reachable: t <= a.life - FIXED_DT };
}

/**
 * The discrete flight path from `origin` with `vel` for `flight` seconds (+ one step), as segment end points.
 * Debug draw and the clear-path check use it.
 */
export function flightPath(origin: Vec3, vel: Vec3, flight: number, a: ArrowParams = ARROW, dt = FIXED_DT): Vec3[] {
  const pts: Vec3[] = [{ ...origin }];
  let p = { ...origin };
  let vy = vel.y;
  let age = 0;
  const n = Math.min(Math.ceil(flight / dt) + 1, Math.ceil(a.life / dt));
  for (let k = 0; k < n; k++) {
    const s = step(age, vy, a.gravity, a.flatTime, dt);
    vy = s.vy;
    age += dt;
    p = { x: p.x + vel.x * dt, y: p.y + s.dy, z: p.z + vel.z * dt };
    pts.push(p);
  }
  return pts;
}

/**
 * Is the flight from `origin` clear of solids and terrain until it is within `stopShort` m of the aim point? (The
 * last stretch belongs to the target's own surroundings: the ground it stands on, a wall it leans on.)
 */
export function flightClear(phys: PhysicsWorld, origin: Vec3, vel: Vec3, flight: number, stopShort = 0.6, a: ArrowParams = ARROW): boolean {
  const pts = flightPath(origin, vel, flight, a);
  const sp = Math.hypot(vel.x, vel.y, vel.z) || 1;
  const until = Math.max(0, flight - stopShort / sp);
  for (let i = 1; i < pts.length; i++) {
    const t0 = (i - 1) * FIXED_DT;
    if (t0 >= until) break;
    const t1 = i * FIXED_DT;
    let to = pts[i];
    if (t1 > until) {
      const f = (until - t0) / FIXED_DT;
      to = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f };
    }
    if (phys.raycast(pts[i - 1], to)) return false;
  }
  return true;
}

/** Does the straight first `len` metres along `dir` from `origin` pass through any of `boxes` (inflated by `r`)? */
export function pathHitsBoxes(origin: Vec3, dir: Vec3, len: number, boxes: readonly Box3[], r: number): boolean {
  const d = { x: dir.x * len, y: dir.y * len, z: dir.z * len };
  for (const b of boxes) if (segmentBox(origin, d, inflateBox(b, r))) return true;
  return false;
}

/** Does the polyline `pts` pass within `r` of any of `boxes` (each segment against the box inflated by r)? */
export function pathNearBoxes(pts: readonly Vec3[], boxes: readonly Box3[], r: number): boolean {
  for (const b of boxes) {
    const ib = inflateBox(b, r);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      if (segmentBox(a, { x: pts[i].x - a.x, y: pts[i].y - a.y, z: pts[i].z - a.z }, ib)) return true;
    }
  }
  return false;
}
