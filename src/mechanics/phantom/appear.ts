// Phantom appear-point search (plan §9.2): where the ink portal opens.
//
// Candidates (per search, ≤ 2 × BEARINGS × RADII = 128): a ring of BEARINGS bearings (relative to the player's view yaw)
// × RADII radii in [appearDistMin, appearDistMax] around the player's PERCEIVED position; at each column two heights —
// the highest surface below perceived feet + TOP_REACH (roofs, wall tops, ledges, solid tops) and the surface near the
// player's own level. Each candidate runs the checks below in cost order and stops at the first failure:
//   dist     horizontal distance in range, height within [−DROP_MAX, +TOP_REACH] of the perceived feet
//   leash    the caller's filter (the phantom: within its leash of its post; never across its fort's CLOSED gate)
//   bounds   the footprint inside level.bounds
//   floor    standable: the ground UNDER THE CENTRE is at the feet (a solid top, or terrain flatter than
//            MAX_WALK_SLOPE_DEG by the terrain normal there); every footprint corner within edgeTolerance of the centre
//   hazard   not in deep water / a kill volume (enemies/steer hazardAt)
//   solid    the full body volume (radius × height, so headroom too) free of solids and terrain
//   body     no living body (other than the phantom itself) overlapping the volume (+ margin)
//   los      a clear line from its chest to the perceived chest of the player
//   view     OUT OF VIEW: inPlayerView(ctx, player, chest, appearViewHalfDeg) is false, or ≥ appearAboveMin above the feet
//   leap     the leap to the strike landing point swept free (solids, terrain, other bodies, and the BODY never in a kill
//            volume / deep water), the landing standable + safe + in bounds and
//            within the strike's height band of the perceived feet (so the strike can connect)
// Preference: category 0 above-and-behind, 1 behind, 2 flank, 3 other out-of-view (occluded in front / above in front);
// within a category a deterministic seeded jitter (actor id + search counter) — no Math.random.
import { HUNT_GROUND, HuntGround } from '../shared/huntGround';
import { arriveOnCap, isUnstandableTop, onCapAt } from '../shared/kinematics';
import type { Actor, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, boxesOverlap, forwardFromYaw, Rng } from '../../core/math';
import { passesThroughBodies, type BodyContact } from '../shared/separation';
import { inShrineQuiet, type ShrineQuiet } from '../shared/shrineQuiet';
import { bodyBox, solidOverlaps } from '../../core/physics';
import { groundTop, hazardAt, safeFooting } from '../enemies';
import { inPlayerView, type PlayerCamera } from '../shared/perception';
import { boxInWedge, clearPath, facingWedge } from '../shared/hitbox';
import { MOVE, PHANTOM } from '../shared/tuning';

export const R = BODY_SIZE.ninja.radius;
export const H = BODY_SIZE.ninja.height;
export const CHEST = H * 0.6;

export const APPEAR = {
  bearings: 16,
  radii: [PHANTOM.appearDistMin, (PHANTOM.appearDistMin * 2 + PHANTOM.appearDistMax) / 3, (PHANTOM.appearDistMin + PHANTOM.appearDistMax * 2) / 3, PHANTOM.appearDistMax] as readonly number[],
  topReach: 6, // m above the perceived feet: roofs / wall tops / ledges are candidates up to this height
  dropMax: 2.0, // m: the appear point at most this far below the perceived feet (= strikeUp: low tops are not shelter)
  strikeUp: 2.0, // m: the strike reaches a target whose feet are up to this far above its landing (the wedge's own reach)
  edgeTolerance: 0.3, // m: every footprint corner within this of the centre surface (no hanging over an edge)
  bodyMargin: 0.2, // m kept from other living bodies
  landGap: 1.1, // m: the leap lands this far short of the perceived player (strike radius 2 reaches)
  arc: 0.5, // m: leap arc height above the straight line
  dropHop: 0.3, // m of extra hop per metre dropped (a strike from a roof clears the roof edge first)
  behindDeg: 120, // |bearing from view yaw| beyond this counts as "behind"
} as const;

export type AppearReject = 'dist' | 'leash' | 'shrine' | 'bounds' | 'floor' | 'edge' | 'slope' | 'hazard' | 'solid' | 'body' | 'los' | 'view' | 'leap';
/** A caller's extra acceptance rule for appear points (true = allowed). */
export type AppearFilter = (p: Vec3) => boolean;
export interface AppearCandidate {
  pos: Vec3;
  /** Not ok and without a reason: never looked at (only with `bestOnly`: one the search likes better was good). */
  ok: boolean;
  reason: AppearReject | null;
  /** 0 above-behind, 1 behind, 2 flank, 3 other out of view (only meaningful when ok). */
  category: number;
}
export interface AppearSearch {
  perceived: Vec3;
  view: { from: Vec3; yaw: number };
  candidates: AppearCandidate[];
  chosen: AppearCandidate | null;
  /** Checks run (each a handful of physics queries): the search cost. */
  checks: number;
}

const WALK_NORMAL_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** The player's view: the published camera, else the body (eye + yaw) — exactly what inPlayerView reads. */
export function playerView(player: Actor & { yaw?: number }): { from: Vec3; yaw: number } {
  const cam = (player as Partial<{ camera(): PlayerCamera | null }>).camera?.() ?? null;
  const b = player.bounds();
  return cam ? { from: { ...cam.pos }, yaw: cam.yaw } : { from: { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 }, yaw: player.yaw ?? 0 };
}

/** The strike landing point for a leap from `from` at a player perceived at `target`: landGap short of it, on the ground. */
export function landingFor(ctx: SimContext, from: Vec3, target: Vec3): Vec3 {
  const dx = from.x - target.x;
  const dz = from.z - target.z;
  const l = Math.hypot(dx, dz) || 1;
  const x = target.x + (dx / l) * APPEAR.landGap;
  const z = target.z + (dz / l) * APPEAR.landGap;
  const near = groundAtLanding(ctx, x, z, Math.max(from.y, target.y) + 0.5) ?? { x, y: target.y, z };
  // LOW TOPS: a target more than the old band above the take-off is struck from BESIDE his top, on the striker's own
  // level — the landing steps out from him toward the take-off (within the blade's reach) to the first ground no more
  // than the old band above the take-off from which the strike LANDS (strikeLands); the leap never climbs onto his top.
  // None within reach: the near landing,
  // which strikeReaches(…, from) then refuses. Within the old band: as before.
  if (target.y - from.y <= PHANTOM.strikeHalfHeight + 1e-6 || near.y - from.y <= PHANTOM.strikeHalfHeight + 1e-6) return near;
  for (let s = APPEAR.landGap + 0.05; s <= PHANTOM.strikeRadius + R + 1e-6; s += 0.05) {
    const g = groundAtLanding(ctx, target.x + (dx / l) * s, target.z + (dz / l) * s, Math.max(from.y, target.y) + 0.5);
    // (the first landing beside his top from which the strike LANDS: the one predicate)
    if (g && g.y - from.y <= PHANTOM.strikeHalfHeight + 1e-6 && strikeLands(ctx, g, target)) return g;
  }
  return near;
}

/** The landing under (x, z) from the ground at or below `fromY`: the feet where physics rests the body there (restedY,
 *  + 1 mm), or null when there is none. */
export function groundAtLanding(ctx: SimContext, x: number, z: number, fromY: number): Vec3 | null {
  const g = ctx.physics.groundHeight(x, z, fromY);
  return Number.isFinite(g.y) ? { x, y: restedY(ctx, x, z, g.y) + 0.001, z } : null;
}

/**
 * THE RESTED POSE (the Mechanics Lead's ruling): the height physics stands a body's feet at over (x, z), where the ground
 * under its centre is `gy`: the terrain at the centre and the corners at 0.9 of the half-width (as PhysicsWorld.groundUnder),
 * and a raised solid top a WALKER CAN STEP UP to (at most MOVE.stepHeight over the ground under the centre) that carries a WHOLE
 * SIDE of the body — two neighbouring corners — as a stair's next step or a kerb does. Physics would also hold a body up on a
 * sliver somewhere inside its footprint (the reviewer's 3 × 9 cm block, centre and corners over a 39 cm drop): that is no
 * support, so there the body is judged on the ground under it, and the sliver is a solid inside it. An arrival and a strike's
 * landing are both judged at this pose: judged at the height of the ground under its centre, on a slope or a flight of steps the
 * body's uphill part was "inside" the hill or the next step (measured on main: no arrival on slopes of 20–30°, nor on steep
 * flights such as the palace's, risers 0.278 m on treads up to 0.7 m). Anything taller stays a solid the body may not overlap; how
 * far the footprint may slope or hang over an edge is standable's rule, unchanged.
 */
export function restedY(ctx: SimContext, x: number, z: number, gy: number): number {
  const ph = ctx.physics, q = R * 0.9, cap = gy + MOVE.stepHeight + 1e-6;
  let y = gy;
  for (let i = 0; i < 4; i++) y = Math.max(y, ph.terrain.height(x + (i & 1 ? q : -q), z + (i & 2 ? q : -q)));
  // (no raised top within the step under the footprint: nothing more to ask — the common case, one query)
  if (!ph.querySolids({ min: { x: x - R, y: gy, z: z - R }, max: { x: x + R, y: cap, z: z + R } }).some((s) => s.box.max.y > y && s.box.max.y <= cap)) return y;
  const top = (sx: number, sz: number) => {
    const g = ph.groundHeight(x + sx * q, z + sz * q, cap);
    return isUnstandableTop(g.solid) ? -Infinity : g.y;
  };
  const a = top(-1, -1), b = top(1, -1), c = top(1, 1), d = top(-1, 1);
  return Math.max(y, Math.min(a, b), Math.min(b, c), Math.min(c, d), Math.min(d, a));
}

/** `p` moved to the rested pose over the ground under its centre — unless it stands higher than that (nothing under it). */
export function restedAt(ctx: SimContext, p: Vec3): Vec3 {
  const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2);
  if (!Number.isFinite(g.y) || p.y < g.y - 0.05) return p;
  const y = restedY(ctx, p.x, p.z, g.y);
  return p.y - y > 0.15 ? p : { x: p.x, y: y + 0.001, z: p.z };
}

/** The footprint at `p` inside level.bounds. */
export function inBounds(ctx: SimContext, p: Vec3): boolean {
  const b = ctx.level.bounds;
  return p.x - R >= b.min.x && p.x + R <= b.max.x && p.z - R >= b.min.z && p.z + R <= b.max.z && p.y >= b.min.y && p.y + H <= b.max.y;
}

/** Would a body with its feet at `feet` overlap a kill volume or deep water? */
export function bodyInHazard(ctx: SimContext, feet: Vec3): boolean {
  const b = bodyBox({ pos: { x: feet.x, y: feet.y + 0.03, z: feet.z }, radius: R, height: H - 0.05 });
  return ctx.physics.inZone(b, 'killVolume') || ctx.physics.inZone(b, 'deepWater');
}

/**
 * Point on the leap arc at t ∈ [0, 1]: horizontal linear; vertically a hop of APPEAR.arc on top of the straight rise, or
 * for a DROP (a strike from a roof / ledge) an ease-in descent (t²) with a higher hop (+ dropHop per metre dropped) so
 * the body clears the edge it leaps from before it falls.
 */
export function leapPoint(from: Vec3, to: Vec3, t: number): Vec3 {
  const dy = to.y - from.y;
  const arc = APPEAR.arc + Math.max(0, dy) + APPEAR.dropHop * Math.max(0, -dy);
  const rise = dy >= 0 ? dy * t : dy * t * t;
  return { x: from.x + (to.x - from.x) * t, y: from.y + rise + arc * 4 * t * (1 - t), z: from.z + (to.z - from.z) * t };
}

/** Is a ninja-sized body with its feet at `feet` free of solids / terrain (and, optionally, of other living bodies)? */
export function bodyFree(ctx: SimContext, feet: Vec3, exclude: readonly Actor[], bodies = true): boolean {
  const b = bodyBox({ pos: { x: feet.x, y: feet.y + 0.03, z: feet.z }, radius: R, height: H - 0.05 });
  if (!ctx.physics.isFree(b)) return false;
  if (!bodies) return true;
  const m = APPEAR.bodyMargin;
  const grown = { min: { x: b.min.x - m, y: b.min.y, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } };
  // a vanished body (shared BodyContact.noBodyContact: the Hollow Ronin mid-teleport, another phantom) occupies nothing
  for (const a of ctx.actors) if (a.alive() && !(a as BodyContact).noBodyContact && !exclude.includes(a) && typeof a.bounds === 'function' && boxesOverlap(a.bounds(), grown)) return false;
  return true;
}

/** Scratch for one synchronous sweep only. Even with identical ends the next leap can have different bystanders. */
const leapBodies: Actor[] = [];

/** The whole leap (from → landing) swept free, the landing standable and safe. */
export function leapClear(ctx: SimContext, from: Vec3, to: Vec3, exclude: readonly Actor[]): boolean {
  const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (len / PHANTOM.leapTime > PHANTOM.leapSpeedMax + 1e-6) return false;
  // the SAME path the real leap's body follows (its tick schedule and sub-steps: leapSweep), the same body rule at each
  // point, and solids swept CONTINUOUSLY along every straight sub-step between them (sweptSolidsFree)
  // other bodies: the leap's OWN contact rule (leapBodyContact — the one the real leap stops on), plus the planner's
  // spacing margin (leapBodyFree's grown box) on top
  const self = exclude.filter((a) => a.kind !== 'player');
  // Only XZ is linear. Keep every box that can touch the grown body and every contact circle (centred
  // on pos with the box's X half-width). Leave height to the exact tests: the arc can clear both ends.
  const pad = R + Math.max(APPEAR.bodyMargin, 0.01) + 1e-6;
  const x0 = Math.min(from.x, to.x) - pad, x1 = Math.max(from.x, to.x) + pad;
  const z0 = Math.min(from.z, to.z) - pad, z1 = Math.max(from.z, to.z) + pad;
  try {
    for (const a of ctx.actors) {
      if (!a.alive() || (a as BodyContact).noBodyContact || self.includes(a)) continue;
      const b = a.bounds(), r = (b.max.x - b.min.x) / 2;
      if ((b.max.x >= x0 && b.min.x <= x1 && b.max.z >= z0 && b.min.z <= z1) ||
          (a.pos.x + r >= x0 && a.pos.x - r <= x1 && a.pos.z + r >= z0 && a.pos.z - r <= z1)) leapBodies.push(a);
    }
    const path = { ...ctx, actors: leapBodies };
    let prev = from;
    for (const s of leapSweep(from, to)) {
      if (!sweptSolidsFree(ctx, prev, s, prev === from) || !leapBodyFree(path, s, exclude) || leapBodyContact(path, s, self, prev, prev === from) || bodyInHazard(ctx, s)) return false;
      prev = s;
    }
  } finally {
    leapBodies.length = 0;
  }
  // and the FULL body where physics will rest it at the landing — against solids and every other body, the target's too
  return landingOk(ctx, to) && landingPoseFree(ctx, to, self);
}

/** THE leap's contact rule with other living bodies, shared by the planner (leapClear) and the real leap (its stop),
 *  CONTINUOUS along one straight sub-step from `from` to `feet`: the body touches another when their heights overlap
 *  (feet .. feet + H against its box) while their centres are closer in x / z than R + its half-width + 1 cm, at any
 *  instant of the sub-step (a quadratic for the moving centre against the contact circle, intersected with the height
 *  interval). Bodies in `skip`, and bodies that pass through others (a rolling player), do not count. With `fromRest`
 *  (the leap's first sub-step) a body already touching at the take-off counts only if it still touches at its end, as
 *  the sampled rule did. `from` omitted: the point test at `feet`. */
export function leapBodyContact(ctx: SimContext, feet: Vec3, skip: readonly Actor[], from: Vec3 = feet, fromRest = false): boolean {
  const dx = feet.x - from.x, dy = feet.y - from.y, dz = feet.z - from.z;
  for (const a of ctx.actors) {
    if (skip.includes(a) || !a.alive() || passesThroughBodies(a)) continue;
    const b = a.bounds();
    const C = R + (b.max.x - b.min.x) / 2 + 0.01;
    const touchAt = (q: Vec3) => !(b.max.y <= q.y || b.min.y >= q.y + H) && Math.hypot(a.pos.x - q.x, a.pos.z - q.z) < C;
    if (fromRest && touchAt(from)) {
      if (touchAt(feet)) return true;
      continue;
    }
    // heights: b.min.y < y(t) + H and b.max.y > y(t)
    const ty = slabT(from.y, dy, b.min.y - H, b.max.y);
    if (!ty) continue;
    // x / z: |c(t) − a| < C, c(t) = from + d·t
    const px = from.x - a.pos.x, pz = from.z - a.pos.z;
    const A2 = dx * dx + dz * dz, B = 2 * (px * dx + pz * dz), Cq = px * px + pz * pz - C * C;
    let t0: number, t1: number;
    if (A2 < 1e-12) {
      if (Cq >= 0) continue;
      t0 = 0;
      t1 = 1;
    } else {
      const disc = B * B - 4 * A2 * Cq;
      if (disc <= 0) continue;
      const sq = Math.sqrt(disc);
      t0 = Math.max(0, (-B - sq) / (2 * A2));
      t1 = Math.min(1, (-B + sq) / (2 * A2));
    }
    if (Math.max(t0, ty[0]) < Math.min(t1, ty[1])) return true;
  }
  return false;
}

/** The leap body's box against solids at `feet`, unlifted, as the real leap carries it (3 cm over the feet, 5 cm short). */
export function leapSolidBox(feet: Vec3): { min: Vec3; max: Vec3 } {
  return bodyBox({ pos: { x: feet.x, y: feet.y + 0.03, z: feet.z }, radius: R, height: H - 0.05 });
}

/** CONTINUOUS solids test for one straight sub-step: the leap body's box translated from `a` to `b` overlaps no solid at
 *  ANY instant. Exact for a translating box: per axis, the interval of t ∈ [0, 1] in which the moving box overlaps the
 *  solid's extent; a collision is a non-empty intersection of the three — so no feature, however thin, can lie between
 *  two samples unseen (broad phase: the solids overlapping the union of the two end boxes, which contains the whole
 *  swept volume). With `fromRest` (the leap's first sub-step, from where physics stood the body) a solid the box already
 *  touches at `a` is skipped, as the sampled sweep never tested the start pose. Shared by the planner and the real leap. */
export function sweptSolidsFree(ctx: SimContext, a: Vec3, b: Vec3, fromRest = false): boolean {
  const A = leapSolidBox(a);
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const U = {
    min: { x: Math.min(A.min.x, A.min.x + d.x), y: Math.min(A.min.y, A.min.y + d.y), z: Math.min(A.min.z, A.min.z + d.z) },
    max: { x: Math.max(A.max.x, A.max.x + d.x), y: Math.max(A.max.y, A.max.y + d.y), z: Math.max(A.max.z, A.max.z + d.z) },
  };
  for (const sol of ctx.physics.querySolids(U)) {
    // the start-pose exception only for a TRUE overlap of the shapes at the take-off (a cylinder by its circle, not its box)
    if (fromRest && solidOverlaps(sol, A)) continue;
    if (sweptHits(A, d, sol)) return false;
  }
  return true;
}

const SWEEP_E = 1e-6;
/** t ∈ [0, 1] interval in which lo < v0 + dv·t < hi (open); null when empty. */
function slabT(v0: number, dv: number, lo: number, hi: number): [number, number] | null {
  if (Math.abs(dv) < 1e-12) return v0 > lo && v0 < hi ? [0, 1] : null;
  let t0 = (lo - v0) / dv, t1 = (hi - v0) / dv;
  if (t0 > t1) [t0, t1] = [t1, t0];
  t0 = Math.max(0, t0);
  t1 = Math.min(1, t1);
  return t0 < t1 ? [t0, t1] : null;
}
/** Does box `A` translated by `d` (t ∈ [0, 1]) overlap solid `sol` for any positive time? Boxes: the exact per-axis
 *  interval test. Cylinders (vertical, inscribed in the box's x / z footprint, as physics treats them): the y interval
 *  intersected with the times the circle's centre lies inside the body's square grown by the radius — two rectangles and
 *  four corner discs (a slab test each, a quadratic each). Exact: nothing the body passes through is missed. */
function sweptHits(A: { min: Vec3; max: Vec3 }, d: Vec3, sol: { box: { min: Vec3; max: Vec3 }; shape?: string }): boolean {
  const S = sol.box, E = SWEEP_E;
  const ty = slabT(0, d.y, S.min.y + E - A.max.y, S.max.y - E - A.min.y);
  if (!ty) return false;
  if (sol.shape !== 'cylinder') {
    const tx = slabT(0, d.x, S.min.x + E - A.max.x, S.max.x - E - A.min.x);
    const tz = slabT(0, d.z, S.min.z + E - A.max.z, S.max.z - E - A.min.z);
    if (!tx || !tz) return false;
    return Math.max(ty[0], tx[0], tz[0]) < Math.min(ty[1], tx[1], tz[1]);
  }
  const cx = (S.min.x + S.max.x) / 2, cz = (S.min.z + S.max.z) / 2;
  const r = Math.min(S.max.x - S.min.x, S.max.z - S.min.z) / 2 - E;
  const hx = (A.max.x - A.min.x) / 2, hz = (A.max.z - A.min.z) / 2;
  // the circle's centre relative to the body's centre: q(t) = q0 − d·t
  const q0x = cx - (A.min.x + A.max.x) / 2, q0z = cz - (A.min.z + A.max.z) / 2;
  const within = (iv: [number, number] | null) => !!iv && Math.max(iv[0], ty[0]) < Math.min(iv[1], ty[1]);
  const both = (u: [number, number] | null, v: [number, number] | null): [number, number] | null => {
    if (!u || !v) return null;
    const lo = Math.max(u[0], v[0]), hi = Math.min(u[1], v[1]);
    return lo < hi ? [lo, hi] : null;
  };
  // the two rectangles of the grown square
  if (within(both(slabT(q0x, -d.x, -(hx + r), hx + r), slabT(q0z, -d.z, -hz, hz)))) return true;
  if (within(both(slabT(q0x, -d.x, -hx, hx), slabT(q0z, -d.z, -(hz + r), hz + r)))) return true;
  // the four corner discs
  const A2 = d.x * d.x + d.z * d.z;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = q0x - sx * hx, pz = q0z - sz * hz; // centre relative to this corner at t = 0; moves by −d
    const C = px * px + pz * pz - r * r;
    if (A2 < 1e-12) { if (C < 0 && within([0, 1])) return true; continue; }
    const B = -2 * (px * d.x + pz * d.z);
    const disc = B * B - 4 * A2 * C;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const t0 = Math.max(0, (-B - sq) / (2 * A2)), t1 = Math.min(1, (-B + sq) / (2 * A2));
    if (t0 < t1 && within([t0, t1])) return true;
  }
  return false;
}

/** The real leap's sub-steps from `from` to this tick's arc point (≤ 0.2 m): PhantomActor's leap step uses this too. */
export function leapSubsteps(from: Vec3, next: Vec3): Vec3[] {
  const n = Math.max(1, Math.ceil(Math.hypot(next.x - from.x, next.y - from.y, next.z - from.z) / LEAP_SUBSTEP));
  const out: Vec3[] = [];
  for (let i = 1; i <= n; i++) out.push({ x: from.x + ((next.x - from.x) * i) / n, y: from.y + ((next.y - from.y) * i) / n, z: from.z + ((next.z - from.z) * i) / n });
  return out;
}
export const LEAP_SUBSTEP = 0.2;

/** Every point the real leap's body passes through, tick by tick at FIXED_DT, exactly as PhantomActor's leap step moves it
 *  (its timer advances, then it steps to the arc point at that time through leapSubsteps), to the landing. */
export function leapSweep(from: Vec3, to: Vec3): Vec3[] {
  const out: Vec3[] = [];
  let pos = from, seqT = 0;
  for (let k = 0; k < 10_000; k++) {
    seqT += FIXED_DT;
    const next = leapPoint(from, to, Math.max(0, Math.min(1, seqT / PHANTOM.leapTime)));
    for (const s of leapSubsteps(pos, next)) out.push(s);
    pos = next;
    if (seqT >= PHANTOM.leapTime - 1e-9) break;
  }
  return out;
}

/** Physics' own support height for a body with its feet at (x, z): the terrain under its centre and corners at 0.9 of the
 *  half-width (as PhysicsWorld.isFree / groundUnder), or a solid top under the centre. */
export function supportAt(ctx: SimContext, p: Vec3): number {
  const t = ctx.physics.terrain, rx = R * 0.9;
  let y = Math.max(t.height(p.x, p.z), t.height(p.x + rx, p.z + rx), t.height(p.x + rx, p.z - rx), t.height(p.x - rx, p.z + rx), t.height(p.x - rx, p.z - rx));
  const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2);
  if (g.solid && Number.isFinite(g.y)) y = Math.max(y, g.y);
  return y;
}

/** The FULL body (feet to head) at the landing `to` — unlifted, and standing where physics rests it on its support — is
 *  clear of every solid, and on its support of every living body but `self` (the target included: a landing never puts it
 *  inside the player). */
export function landingPoseFree(ctx: SimContext, to: Vec3, self: readonly Actor[]): boolean {
  // (Sol r3) the FULL body UNLIFTED at the landing too — a low kerb under it would otherwise slip between the sweep box
  // (3 cm over the feet) and the supported pose, and physics would push the landed body sideways out of it
  if (ctx.physics.querySolids(bodyBox({ pos: { x: to.x, y: to.y + 0.001, z: to.z }, radius: R, height: H })).length) return false;
  const y = Math.max(to.y, supportAt(ctx, to));
  if (arriveOnCap(ctx.physics, to.x, y, to.z, R, H)) return false; // (#470 gate B: the landing pose on a slideTop cap — checked at the planner AND at the landing)
  const b = bodyBox({ pos: { x: to.x, y: y + 0.001, z: to.z }, radius: R, height: H });
  if (ctx.physics.querySolids(b).length) return false;
  for (const a of ctx.actors) if (a.alive() && !(a as BodyContact).noBodyContact && !self.includes(a) && boxesOverlap(a.bounds(), b)) return false;
  return true;
}

/** The most WALKABLE terrain may rise under a body's footprint above its feet (m): the walk slope's rise over the body's
 *  radius (R · tan MAX_WALK_SLOPE_DEG ≈ 0.42 m). */
export const TERRAIN_RIDE = R * Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/**
 * Is a leaping body with its feet at `feet` free? THE ONE RULE both the leap planner (leapClear) and the real leap
 * (PhantomActor's leap step) use, so the planned landing and the leap's end agree (the slope-landing fix):
 *  - SOLIDS and other living BODIES are tested against the UNLIFTED body — where the leap really puts it (a kerb, a step,
 *    a wall, a squadmate block exactly as they would block the real leap) — and solids also against the body standing on
 *    its terrain support (where physics will rest it);
 *  - TERRAIN is tested as physics stands a body on it (the support under its centre and corners) but the body may RIDE
 *    walkable terrain: its support may rise up to TERRAIN_RIDE above the feet where the terrain under every corner is
 *    within the walk limit (a body landing on a gentle slope stands on it; tested 3 cm over the ground, on more than ~4–5°
 *    its uphill corners were "inside" the hill and no phantom could arrive at, or strike, a player standing there).
 *    Terrain rising more than that, or steeper than the walk limit (a terrace's step, a bank), still blocks.
 */
export function leapBodyFree(ctx: SimContext, feet: Vec3, exclude: readonly Actor[], bodies = true): boolean {
  const b = bodyBox({ pos: { x: feet.x, y: feet.y + 0.03, z: feet.z }, radius: R, height: H - 0.05 });
  if (ctx.physics.querySolids(b).length) return false;
  const t = ctx.physics.terrain;
  const rx = R * 0.9; // (physics' own support footprint: centre + corners at 0.9 of the half-width)
  const centre = t.height(feet.x, feet.z);
  let support = centre;
  for (const [ox, oz] of RIDE_CORNERS) support = Math.max(support, t.height(feet.x + ox * rx, feet.z + oz * rx));
  const under = support - b.min.y;
  if (under > 1e-6) {
    // RIDDEN only: the feet not below the terrain under the centre (a body standing on the slope, not sunk into it), the
    // rise within TERRAIN_RIDE, and the terrain walkable under the centre, the edge midpoints and the corners
    if (feet.y < centre - 0.01 || under > TERRAIN_RIDE + 1e-9) return false;
    for (const [ox, oz] of WALK_SAMPLES) if (t.normal(feet.x + ox * R, feet.z + oz * R).y < WALK_NORMAL_Y - 1e-9) return false;
    // and where physics will stand it — on its terrain support — no solid either
    const up = { min: { ...b.min, y: b.min.y + under }, max: { ...b.max, y: b.max.y + under } };
    if (ctx.physics.querySolids(up).length) return false;
  }
  if (!bodies) return true;
  const m = APPEAR.bodyMargin;
  const grown = { min: { x: b.min.x - m, y: b.min.y, z: b.min.z - m }, max: { x: b.max.x + m, y: b.max.y, z: b.max.z + m } };
  for (const a of ctx.actors) if (a.alive() && !(a as BodyContact).noBodyContact && !exclude.includes(a) && typeof a.bounds === 'function' && boxesOverlap(a.bounds(), grown)) return false;
  return true;
}
/** where walkability is sampled (× R): the centre, the four edge midpoints, the four corners */
const WALK_SAMPLES: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const RIDE_CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** A leap landing: in bounds, not a hazard, standable under its centre (+ corners, slope), safe footing. */
export function landingOk(ctx: SimContext, to: Vec3): boolean {
  if (!inBounds(ctx, to) || hazardAt(ctx.physics, to)) return false;
  return standable(ctx, to) === null && safeFooting(ctx.physics, to, to.x, to.z);
}

/** (THE HUNT; the Mechanics Lead's ruling on the slope facts, variant b1) a HUNT MEMBER's appear point / landing footprint
 *  tolerance follows the body's own slope limit: every footprint corner within R·√2·tan(MAX_WALK_SLOPE_DEG) of the
 *  centre (0.59 m) — a hunter arrives on any ground a body can stand on. Every other phantom keeps APPEAR.edgeTolerance. */
export const HUNT_EDGE_TOLERANCE = R * Math.SQRT2 * Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** the footprint tolerance in force (APPEAR.edgeTolerance unless a hunt member's step set its own: edgeToleranceFor) */
let edgeTolNow: number = APPEAR.edgeTolerance;
/** Run `fn` with `tol` as the footprint tolerance of every appear / landing / standable check inside it (a hunt member's
 *  update, canSleep and arrival probe: one constant path for the live hunt and `huntArrivalExists`); restored after. */
export function edgeToleranceFor<T>(tol: number, fn: () => T): T {
  const prev = edgeTolNow;
  edgeTolNow = tol;
  try {
    return fn();
  } finally {
    edgeTolNow = prev;
  }
}
/** null if a body can stand with its feet at `p` (solid top, or walkable terrain, whole footprint supported), else why not. */
export function standable(ctx: SimContext, p: Vec3): 'floor' | 'edge' | 'slope' | null {
  // the ground UNDER THE CENTRE (never the highest footprint sample: a corner on a ledge must not hold a body whose
  // centre hangs over a drop or sits on a cliff)
  const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2);
  // (the feet on that ground — or at the body's rested pose over it: restedY)
  if (!Number.isFinite(g.y) || p.y < g.y - 0.05 || (p.y - g.y > 0.15 && p.y - restedY(ctx, p.x, p.z, g.y) > 0.002)) return 'floor';
  if (isUnstandableTop(g.solid)) return 'floor'; // (a tree trunk's or a boss ward's top: never an appear spot)
  if (onCapAt(ctx.physics, p.x, g.y, p.z, R, BODY_SIZE.ninja.height)) return 'floor'; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
  const tol = edgeTolNow;
  for (const [sx, sz] of [
    [-R, -R],
    [R, -R],
    [-R, R],
    [R, R],
  ]) {
    if (Math.abs(ctx.physics.groundHeight(p.x + sx, p.z + sz, Math.min(p.y, g.y + 0.15) + 0.2).y - g.y) > tol) return 'edge';
  }
  if (!g.solid && ctx.physics.terrain.normal(p.x, p.z).y < WALK_NORMAL_Y) return 'slope';
  return null;
}

/**
 * Check one appear point for a phantom (`self`, may be null) against a player perceived at `perceived`. Returns the
 * first failed check or null; `count` is bumped per check run.
 */
/** `allowView`: a point in his view is not rejected — the hunt's in-view fallback and its lead (contract); a court's blind strike. */
export interface AppearOptions {
  allowView?: boolean;
  /** (the hunt's LED MARK) the point is placed AT the predicted cut point (`perceived`): the ordinary distance band is
   *  not applied; every other check is */
  atMark?: boolean;
}
export function checkAppear(ctx: SimContext, self: Actor | null, player: Actor & { yaw?: number }, perceived: Vec3, p: Vec3, count?: { n: number }, accept?: AppearFilter, opts?: AppearOptions): AppearReject | null {
  const bump = () => count && count.n++;
  const exclude: Actor[] = self ? [self, player] : [player];
  bump();
  const d = Math.hypot(p.x - perceived.x, p.z - perceived.z);
  if ((!opts?.atMark && (d < PHANTOM.appearDistMin - 1e-6 || d > PHANTOM.appearDistMax + 1e-6)) || p.y - perceived.y > APPEAR.topReach + 1e-6 || perceived.y - p.y > APPEAR.dropMax + 1e-6) return 'dist';
  if (accept && !accept(p)) return 'leash';
  if (nearShrine(ctx, p)) return 'shrine';
  if (!inBounds(ctx, p)) return 'bounds';
  bump();
  const st = standable(ctx, p);
  if (st) return st;
  bump();
  if (hazardAt(ctx.physics, p)) return 'hazard';
  bump();
  if (!bodyFree(ctx, p, exclude, false)) return 'solid';
  bump();
  if (!bodyFree(ctx, p, self ? [self] : [])) return 'body';
  bump();
  const chest = { x: p.x, y: p.y + CHEST, z: p.z };
  const target = { x: perceived.x, y: perceived.y + CHEST, z: perceived.z };
  if (!ctx.physics.lineOfSight(chest, target)) return 'los';
  bump();
  if (!opts?.allowView && p.y - perceived.y < PHANTOM.appearAboveMin - 1e-6 && inPlayerView(ctx, player, chest, PHANTOM.appearViewHalfDeg)) return 'view';
  bump();
  const land = landingFor(ctx, p, perceived);
  // the strike must be able to connect: the landing within the strike's reach of the perceived feet (and, above the old
  // band, a clear line from the landing to him: no strike up through a floor or across a top's edge)
  if (!strikeReaches(ctx, land, perceived, p) || land.y > perceived.y + PHANTOM.strikeHalfHeight * 0.5) return 'leap';
  if (!leapClear(ctx, p, land, exclude)) return 'leap';
  return null;
}

/** LOW TOPS ARE NOT SHELTER: can a strike from `land` reach a target standing at `target`? His feet at most strikeUp above
 *  the landing (with `from`, the leap's take-off: the landing no more than the old band above it); above the old band
 *  (strikeHalfHeight) only with a clear line — the hit's own wall rule — from the blade's
 *  apex at the landing to his body: a player back from a top's edge, or on a deck over the striker, is not reached.
 *  Within the old band: as before. */
export function strikeReaches(ctx: SimContext, land: Vec3, target: Vec3, from?: Vec3): boolean {
  // (a leap from `from` never climbs more than the old band onto his top: landingFor found no landing beside it)
  if (from && target.y - from.y > PHANTOM.strikeHalfHeight + 1e-6 && land.y - from.y > PHANTOM.strikeHalfHeight + 1e-6) return false;
  return strikeLands(ctx, land, target);
}

/** THE HIT CHECK — "a strike exists" means a strike that can land (the Lead's ruling on the boss reviewer's read): a phantom
 *  standing with its feet at `feet`, facing him, would hit a body standing at `target` with its LIVE strike — the same
 *  wedge as the strike itself (its chest, strikeRadius, strikeArcDeg, chest ± strikeHalfHeight), the same wall check
 *  (hitbox clearPath from the wedge's apex to his body), and his feet at most strikeUp (2.0 m) above its feet (the live
 *  strike enforces that too). It answers every "does a strike exist" probe (the no-free-kills clock, the ground leap's
 *  choice). It does NOT gate a tell: the tell is gated by strikeLineAndHeight (line and height, not reach) — a mark whose
 *  cut falls short because he moved plays its full tell and swings at the marked ground: an intentional whiff, as on main. */
export function strikeLands(ctx: SimContext, feet: Vec3, target: Vec3): boolean {
  if (target.y - feet.y > APPEAR.strikeUp + 1e-6) return false;
  const c = { x: feet.x, y: feet.y + CHEST, z: feet.z };
  const yaw = Math.atan2(target.x - feet.x, target.z - feet.z);
  const w = { ...facingWedge(c, yaw, PHANTOM.strikeRadius, PHANTOM.strikeArcDeg, 0), yMin: c.y - PHANTOM.strikeHalfHeight, yMax: c.y + PHANTOM.strikeHalfHeight };
  const b = bodyBox({ pos: target, radius: R, height: H });
  return boxInWedge(b, w) && clearPath(ctx, c, b);
}

/** NO ARRIVAL ON A SHRINE (the Mechanics Lead's ruling): no white assassin appears within `clear` m (XZ) of a RESUME shrine
 *  (`Checkpoint.shrine`), nor over or under one within `dy` m (a roof over a shrine is still the shrine), whoever it is: a hunter,
 *  a road or a court ambusher. Plain checkpoints do not count. A shrine that names its own quiet: in its boxes, and nowhere else. */
export const SHRINE_CLEAR = { clear: 3, dy: 6 };
const SHRINES = new WeakMap<object, { readonly plain: readonly Vec3[]; readonly boxed: Level }>();
export function nearShrine(ctx: SimContext, p: Vec3): boolean {
  let l = SHRINES.get(ctx.level);
  if (!l) {
    const all = (ctx.level.checkpoints ?? []).filter((c) => c.shrine);
    const boxed = { checkpoints: all.filter((c) => (c as ShrineQuiet).quiet) } as unknown as Level;
    SHRINES.set(ctx.level, (l = { plain: all.filter((c) => !(c as ShrineQuiet).quiet).map((c) => ({ ...c.pos })), boxed }));
  }
  if (inShrineQuiet(l.boxed, p, 0)) return true;
  // (the circle is asked here: its edge lies outside it, and inShrineQuiet counts the edge in)
  for (const q of l.plain) if (Math.hypot(p.x - q.x, p.z - q.z) < SHRINE_CLEAR.clear && Math.abs(p.y - q.y) <= SHRINE_CLEAR.dy) return true;
  return false;
}

/** THE STRIKE's STRUCTURE from `feet` at `target` — its HEIGHT (his feet ≤ APPEAR.strikeUp above) and, where he is
 *  within the blade's reach, its LINE (the blade's clear path from the chest to his body: the live hit's wall check) —
 *  WITHOUT its reach. The tell gate (the Mechanics Lead's rule): a tell opens only where line and height exist; RANGE lost
 *  by his own movement is a dodge (main's whiff) — and beyond the blade's reach distance governs: a solid between a short
 *  landing and him decides nothing the whiff has not already decided. */
export function strikeLineAndHeight(ctx: SimContext, feet: Vec3, target: Vec3): boolean {
  if (target.y - feet.y > APPEAR.strikeUp + 1e-6) return false;
  if (Math.hypot(target.x - feet.x, target.z - feet.z) > PHANTOM.strikeRadius + R + 1e-6) return true;
  const c = { x: feet.x, y: feet.y + CHEST, z: feet.z };
  return clearPath(ctx, c, bodyBox({ pos: target, radius: R, height: H }));
}

/**
 * ARRIVING IN VIEW (the Mechanics Lead's option A, for a white assassin whose drawn marks are off: its ink burst and its wind-up
 * are then all the warning there is). OFF by default: nothing of it runs. ON: every white assassin — a hunter of the forest, a
 * road or a court ambusher — chooses, among the valid arrival points at today's distances, the one nearest the centre of the
 * GAME CAMERA's frame with a clear line from the camera to its chest (solids and terrain, and his own body; the planted canes
 * are drawn only and unknown here), judged again when its strike opens; none there → today's rule, out of his view.
 * Inside a hunt, OPEN GROUND FIRST (the canes hide him, and only the drawing knows where they stand): the best tier that has a
 * point in the frame (`groundTier`), then the nearest the centre within that tier.
 * WHAT COUNTS AS IN VIEW (`arrivalRank`): his chest seen and his WHOLE FIGURE inside the frame; first where he stands no nearer to the
 * lens than the player does (never looming between the two), then at least `LENS_MIN` m from it; that before the ground's tier.
 * BEFORE ALL OF IT, that it STAYS (`arrivalStays`): the first of these holds at the mark and STAY_S later, the player and his camera
 * carried on at the velocity he has now. None stays: the best as above, counted in `kept.leaves`.
 * A LED strike (ahead of a runner, who is on his way to it) keeps its place if that is in view as the mark opens; else it is chosen again
 * like any other. NOTHING VALID IN VIEW: a hunter does not strike, it holds as a shadow and tries again (`kept.noSpot`).
 * `kept` counts, as a strike would open: nobody had noticed him (no strike), it waited a step for a search, nothing valid was in view
 * (a hunter holds; any other's first choice stood), its place would leave the frame.
 * `marks` / `onScreen` / `fallbacks` count its strikes' openings by portal, whatever the switch says (reset them freely), and
 * `strikes` holds each assassin's LATEST one, by its id: a hit of his is looked up there. For the bench; nothing reads them.
 * `courts`, A SECOND SWITCH, OFF BY DEFAULT: the whites with a court of their own (`ambush.leash`) are governed only with both on. They
 * strike in his picture too, but one of them may arrive out of it, WARNED OF, once the court has struck nobody for long
 * (PhantomActor.blindStrike, PHANTOM_AI.courtBlindAfter).
 */
export const WHITE_ARRIVAL = { inView: false, courts: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map<number, ArrivalRecord>(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } };
/** s: WHITE_ARRIVAL: a strike is decided only if any member of its hunt (its group, outside a hunt) sees or hears the player, or did within this */
export const NOTICED_WITHIN = 1.0;
/** s: WHITE_ARRIVAL: its place must still be in the frame this much later, he and his camera carried on as they move now (0.25 to read
 *  the assassin, 0.25 to react) */
export const STAY_S = 0.5;
/** time: when its mark opened (s) · inView: it was in view then (arrivalRank) · rank: how well (null: not) · tier: the ground it opened on · led: a hunter's led mark · stays: arrivalStays */
export type ArrivalRecord = { time: number; inView: boolean; rank: 0 | 1 | null; tier: GroundTier; led: boolean; stays: boolean };
/** 0 on a hunt's trail or in a clearing · 1 within `OPEN_BAND` m of one · 2 anywhere else: in the canes, in a glade (never open
 *  ground here: no strike opens into one), or outside every hunt */
export type GroundTier = 0 | 1 | 2;
/** m: the thinned band beside a trail or a clearing */
export const OPEN_BAND = 2.5;
const OPEN_GROUND = new WeakMap<object, { ground: HuntGround; wide: HuntGround }[]>();
export function groundTier(ctx: SimContext, x: number, z: number): GroundTier {
  let l = OPEN_GROUND.get(ctx.level);
  if (!l) {
    l = (ctx.level.hunts ?? []).map((h) => ({
      ground: new HuntGround(ctx.level, h),
      // (the same exact test on the same hunt, its trails and clearings wider by the band)
      wide: new HuntGround(ctx.level, { ...h, trailHalf: (h.trailHalf ?? HUNT_GROUND.trailHalf) + OPEN_BAND, clearings: (h.clearings ?? []).map((c) => ({ ...c, radius: c.radius + OPEN_BAND })) }),
    }));
    OPEN_GROUND.set(ctx.level, l);
  }
  const g = l.find((q) => q.ground.inside(x, z));
  if (!g || g.ground.glade(x, z)) return 2;
  return g.ground.onTrail(x, z) ? 0 : g.wide.onTrail(x, z) ? 1 : 2;
}
/** The camera's frame this step as the game supplies it (a phone held upright is narrow), as tangents of its half-angles; absent
 *  (scripted inputs): 60° high and 16:9, as the contract says. */
export function cameraFrame(ctx: SimContext): { v: number; h: number } {
  const v = Math.tan((ctx.input.fovY ?? Math.PI / 3) / 2);
  return { v, h: v * (ctx.input.aspect ?? 16 / 9) };
}
/** m from the lens: nearer than this an arrival is never chosen for being in view */
export const LENS_MIN = 3;
/** An arrival with its feet at `pos`, for the player's eye: 0 = its whole figure in the frame, its chest seen, no nearer to the lens
 *  than the player; 1 = the same, nearer than he is but at least LENS_MIN from the lens; null = not in view. */
export function arrivalRank(ctx: SimContext, player: Actor & { yaw?: number }, pos: Vec3, by: Vec3 = STILL): 0 | 1 | null {
  const { from: eye, yaw } = playerView(player), chest = { x: pos.x, y: pos.y + CHEST, z: pos.z }, b = player.bounds();
  const from = { x: eye.x + by.x, y: eye.y, z: eye.z + by.z };
  const lens = Math.hypot(chest.x - from.x, chest.y - from.y, chest.z - from.z);
  if (lens < LENS_MIN) return null;
  const rx = Math.cos(yaw) * R, rz = -Math.sin(yaw) * R; // (its width, square to the camera)
  for (const y of [pos.y, pos.y + H]) for (const s of [-1, 1]) if (frameOffset(ctx, player, { x: pos.x + s * rx, y, z: pos.z + s * rz }, by) === null) return null;
  if (inCameraFrame(ctx, player, chest, by) === null) return null;
  return lens >= Math.hypot((b.min.x + b.max.x) / 2 - eye.x, b.min.y + CHEST - eye.y, (b.min.z + b.max.z) / 2 - eye.z) - 1e-9 ? 0 : 1; // (he moves with it)
}
const STILL: Vec3 = { x: 0, y: 0, z: 0 };
/** An arrival at `pos` is in view as well as can be now (arrivalRank 0) and still will be STAY_S from now, he and his camera carried on at
 *  the velocity he has. */
export function arrivalStays(ctx: SimContext, player: Actor & { yaw?: number }, pos: Vec3): boolean {
  const v = player.vel;
  return arrivalRank(ctx, player, pos) === 0 && arrivalRank(ctx, player, pos, { x: v.x * STAY_S, y: 0, z: v.z * STAY_S }) === 0;
}

/** How far `point` lies from the centre of the camera's frame (0 = the centre, 1 = its edge), or null: outside it, or hidden from
 *  the camera by a solid, the terrain or the player's own body. */
export function inCameraFrame(ctx: SimContext, player: Actor & { yaw?: number }, point: Vec3, by: Vec3 = STILL): number | null {
  const o = frameOffset(ctx, player, point, by);
  if (o === null) return null;
  const { from } = playerView(player);
  // (`by`: he and his camera moved on by that much; his own body by the same, so it is the point that is moved back for it)
  if (!clearOfPlayer(player, from, { x: point.x - by.x, y: point.y, z: point.z - by.z })) return null;
  return ctx.physics.lineOfSight({ x: from.x + by.x, y: from.y, z: from.z + by.z }, point) ? o : null;
}
function frameOffset(ctx: SimContext, player: Actor & { yaw?: number }, point: Vec3, by: Vec3 = STILL): number | null {
  const { from, yaw } = playerView(player);
  // the frame's axes: ahead along the camera's yaw and pitch (its forward is the input's aim), its right level, its up square to both
  const a = ctx.input.aimDir, flat = Math.hypot(a.x, a.z), pitch = flat > 1e-6 ? Math.atan2(a.y, flat) : 0;
  const c = Math.cos(pitch), s = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
  const dx = point.x - by.x - from.x, dy = point.y - from.y, dz = point.z - by.z - from.z;
  const ahead = dx * sy + dz * cy, depth = ahead * c + dy * s;
  if (depth < 0.1) return null;
  const f = cameraFrame(ctx), x = Math.abs(dx * cy - dz * sy) / depth / f.h, y = Math.abs(dy * c - ahead * s) / depth / f.v;
  return x <= 1 && y <= 1 ? Math.hypot(x, y) : null;
}
/** Does the line from the camera to `point` miss the player's own body? */
function clearOfPlayer(player: Actor, from: Vec3, point: Vec3): boolean {
  const b = player.bounds(), d = { x: point.x - from.x, y: point.y - from.y, z: point.z - from.z };
  let t0 = 0, t1 = 1;
  for (const k of ['x', 'y', 'z'] as const) {
    if (Math.abs(d[k]) < 1e-9) {
      if (from[k] <= b.min[k] || from[k] >= b.max[k]) return true;
      continue;
    }
    const u = (b.min[k] - from[k]) / d[k], v = (b.max[k] - from[k]) / d[k];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 >= t1;
}
/** The valid arrival point in view (WHITE_ARRIVAL): one that stays (arrivalStays), else any; then the best arrivalRank, then the best ground tier, then nearest the frame's centre;
 *  null: none. */
export function searchInFrame(ctx: SimContext, self: Actor | null, player: Actor & { yaw?: number }, perceived: Vec3, accept?: AppearFilter, room = false): AppearSearch | null {
  // Indoor radii replace the ordinary 4.5–7.5 m band, not the clearance or strike checks.
  const radii = room ? [3, 4, 5, 6] : APPEAR.radii;
  const options = { allowView: true, atMark: room };
  const view = playerView(player), count = { n: 0 }, candidates: AppearCandidate[] = [];
  let chosen: AppearCandidate | null = null, best = Infinity;
  for (let i = 0; i < 2 * APPEAR.bearings; i++) {
    const f = forwardFromYaw(view.yaw + (i * Math.PI) / APPEAR.bearings); // (twice as fine as the ordinary search: few are in the frame)
    for (const r of radii) {
      const x = perceived.x + f.x * r, z = perceived.z + f.z * r;
      let last = NaN;
      for (const g of [groundTop(ctx.physics, x, z, perceived.y + APPEAR.topReach), groundTop(ctx.physics, x, z, perceived.y + 1.5)]) {
        if (!Number.isFinite(g.y) || g.y === last) continue;
        last = g.y;
        const pos = restedAt(ctx, { x, y: g.y + 0.001, z }), chest = { x, y: pos.y + CHEST, z };
        const o = frameOffset(ctx, player, chest), rank = o === null ? null : arrivalRank(ctx, player, pos);
        const off = o === null || rank === null ? null : 100 * rank + 10 * groundTier(ctx, x, z) + o; // (an offset is at most √2)
        if (off === null || off >= best) continue; // (the frame first: it is cheap)
        const cost = arrivalStays(ctx, player, pos) ? off : 1000 + off;
        if (cost >= best) continue;
        const reason = checkAppear(ctx, self, player, perceived, pos, count, accept, options);
        const c: AppearCandidate = { pos, ok: reason === null, reason, category: categoryOf(pos, perceived, view) };
        candidates.push(c);
        if (c.ok) {
          best = cost;
          chosen = c;
        }
      }
    }
  }
  return chosen ? { perceived: { ...perceived }, view, candidates, chosen, checks: count.n } : null;
}

/** `searchInFrame` for one that bars a runner's way: of the places that stay in his picture and lie `beside` the led point the best; none
 *  such: the best of all. The very places two searches one after the other would choose, in one pass and with the dear questions last:
 *  `quick` (in plan) drops a place before anything is asked of the ground, and what cannot beat the best so far is not looked at.
 *  Perf's limit is 3 ms a step: two passes took up to 9. */
export function searchAhead(ctx: SimContext, self: Actor | null, player: Actor & { yaw?: number }, perceived: Vec3, quick: (x: number, z: number) => boolean, beside: (q: Vec3) => boolean, accept: AppearFilter): AppearSearch | null {
  const view = playerView(player), count = { n: 0 }, candidates: AppearCandidate[] = [], v = player.vel, soon = { x: v.x * STAY_S, y: 0, z: v.z * STAY_S };
  let chosen: AppearCandidate | null = null, best = Infinity;
  for (let i = 0; i < 2 * APPEAR.bearings; i++) {
    const f = forwardFromYaw(view.yaw + (i * Math.PI) / APPEAR.bearings);
    for (const r of APPEAR.radii) {
      const x = perceived.x + f.x * r, z = perceived.z + f.z * r;
      if (!quick(x, z)) continue;
      let last = NaN;
      for (const g of [groundTop(ctx.physics, x, z, perceived.y + APPEAR.topReach), groundTop(ctx.physics, x, z, perceived.y + 1.5)]) {
        if (!Number.isFinite(g.y) || g.y === last) continue;
        last = g.y;
        const pos = restedAt(ctx, { x, y: g.y + 0.001, z }), o = frameOffset(ctx, player, { x, y: pos.y + CHEST, z });
        if (o === null) continue;
        // (its cost is at least this, whatever its rank: 100 a rank, 10 a tier, an offset of at most √2; SECOND for every place of the second kind)
        const near = beside(pos), least = (near ? 0 : SECOND) + 10 * groundTier(ctx, x, z) + o;
        if (least >= best) continue;
        const rank = arrivalRank(ctx, player, pos);
        if (rank === null || least + 100 * rank >= best) continue;
        const stays = rank === 0 && arrivalRank(ctx, player, pos, soon) === 0; // (arrivalStays, its first half known)
        const cost = near && !stays ? least + 100 * rank + SECOND + 1000 : least + 100 * rank + (stays ? 0 : 1000);
        if (cost >= best) continue;
        const reason = checkAppear(ctx, self, player, perceived, pos, count, accept, { allowView: true });
        const c: AppearCandidate = { pos, ok: reason === null, reason, category: categoryOf(pos, perceived, view) };
        candidates.push(c);
        if (c.ok) {
          best = cost;
          chosen = c;
        }
      }
    }
  }
  return chosen ? { perceived: { ...perceived }, view, candidates, chosen, checks: count.n } : null;
}
const SECOND = 2000;

/** 0 above-and-behind, 1 behind, 2 flank, 3 other (occluded in front / above in front). */
export function categoryOf(p: Vec3, perceived: Vec3, view: { yaw: number }): number {
  const bearing = Math.atan2(p.x - perceived.x, p.z - perceived.z);
  const off = Math.abs(angleDiff(view.yaw, bearing)) * (180 / Math.PI);
  const above = p.y - perceived.y >= PHANTOM.appearAboveMin - 1e-6;
  if (off >= APPEAR.behindDeg) return above ? 0 : 1;
  if (off >= PHANTOM.appearViewHalfDeg) return 2;
  return 3;
}

/** The places' numbers, the lowest score first; of two equal ones the earlier. */
export function bestFirst(scores: readonly number[]): number[] {
  return scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b] || a - b);
}

/**
 * Search the appear point for `self` against `player` perceived at `perceived` (never the live position). `seed`
 * (actor id + a counter) orders equally good candidates. Deterministic. Every candidate gets its verdict; with `bestOnly` (the game) the search
 * stops at the one it chooses, the same one, and leaves the rest unlooked at.
 */
export function searchAppearPoint(ctx: SimContext, self: Actor | null, player: Actor & { yaw?: number }, perceived: Vec3, seed: number, accept?: AppearFilter, bestOnly = false, opts?: AppearOptions): AppearSearch {
  // (PhantomActor.arrivesInView, the rule for THIS strike: a court's blind strike does not ask his picture first, and a court's white
  // with `courts` off keeps the rules its court was measured with)
  if (((self as { arrivesInView?: boolean } | null)?.arrivesInView ?? WHITE_ARRIVAL.inView) && !opts?.allowView) {
    const v = searchInFrame(ctx, self, player, perceived, accept);
    if (v?.chosen) return v;
  }
  const view = playerView(player);
  const rng = new Rng((Math.imul(seed, 2654435761) ^ 0x9e3779b9) >>> 0);
  const count = { n: 0 };
  const candidates: AppearCandidate[] = [];
  const scores: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < APPEAR.bearings; i++) {
    const f = forwardFromYaw(view.yaw + Math.PI + (i * 2 * Math.PI) / APPEAR.bearings); // start straight behind the view
    for (const r of APPEAR.radii) {
      const x = perceived.x + f.x * r;
      const z = perceived.z + f.z * r;
      const tops = [groundTop(ctx.physics, x, z, perceived.y + APPEAR.topReach), groundTop(ctx.physics, x, z, perceived.y + 1.5)];
      for (const g of tops) {
        if (!Number.isFinite(g.y)) continue;
        const key = `${i}:${r}:${g.y.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pos = restedAt(ctx, { x, y: g.y + 0.001, z });
        const category = categoryOf(pos, perceived, view);
        candidates.push({ pos, ok: false, reason: null, category });
        scores.push(category * 10 + rng.next()); // seeded tie-break within a category (rng advances for every candidate)
      }
    }
  }
  let chosen: AppearCandidate | null = null;
  // (which place it likes best is known before the dear part, the checks: so the best one is checked first, and the first good one is it. All
  // of them checked cost 8 to 18 ms in one step in the forest)
  for (const i of bestFirst(scores)) {
    const c = candidates[i];
    c.reason = checkAppear(ctx, self, player, perceived, c.pos, count, accept, opts);
    c.ok = c.reason === null;
    if (c.ok) chosen ??= c;
    if (chosen && bestOnly) break;
  }
  return { perceived: { ...perceived }, view, candidates, chosen, checks: count.n };
}
