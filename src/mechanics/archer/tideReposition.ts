// TIDE-BOW REPOSITIONING INTO PICTURE & LINE (Lead 5ffa7c53 / ae09756d):
// Only for unposted archers who arrived with a tide (`tideFan(actor) !== undefined`):
// after `TIDE_REPO.standSec` (2.0 s) standing with (clear line && !inPicture) or (!clear line), finds the nearest
// standable place on her act's ground+strip at band distance, >= 4 m from other bows, with BOTH clear line AND
// inPicture(ctx), checked against the player's floor height `P.y` (so an elevated bow comes down to him),
// skipping recently unreached places for 6 s, and routing around the player staying >= 8 m clear (1 or 2 arc waypoints).
import { BODY_SIZE, type Actor, type SimContext } from '../../core/contract';
import { distXZ, wrapAngle, type Vec3 } from '../../core/math';
import { bodyBox, isOpenRail } from '../../core/physics';
import { groundTop, hazardAt } from '../enemies';
import { inArena } from '../shared/battle';
import { inPicture } from '../shared/perception';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const BOW_Y = 1.3;

export const TIDE_REPO = {
  /** s standing unseen-with-line or blind before searching for a picture+line spot. */
  standSec: 2.0,
  /** s she stays once standing with line AND in his picture (unless line is lost). */
  dwellSec: 3.0,
  /** m minimum clearance around the player on the way to the new spot (where ground allows). */
  minClearPlayer: 8.0,
  /** m minimum horizontal separation from any other living bow. */
  bowSep: 4.0,
  /** s between retries when no spot existed. */
  replanSec: 0.4,
  /** s without 1 m progress before abandoning a blocked reposition goal. */
  stallSec: 2.5,
  /** s a blocked/stalled place is remembered and skipped in subsequent searches. */
  unreachMemorySec: 6.0,
  /** m radius around a remembered unreached place that is skipped. */
  unreachRadius: 2.2,
} as const;

export interface TideRepoStats {
  searches: number;
  moved: number;
  noPlace: number;
  unreached: number;
  sightLines: number;
  viewTests: number;
  groundProbes: number;
  otherBowVisits: number;
}

export function emptyTideRepoStats(): TideRepoStats {
  return { searches: 0, moved: 0, noPlace: 0, unreached: 0, sightLines: 0, viewTests: 0, groundProbes: 0, otherBowVisits: 0 };
}

const RADII = [12.0, 15.0, 10.0] as const;
/** Farther ring when the player stands high above her (e.g. summer's +10 m tower) so she stays within `visionUpDeg`. */
const RADII_HIGH = [18.0, 22.0, 26.0] as const;
const CAM_OFFSETS_DEG = [0, 12, -12, 24, -24, 34, -34] as const;

/** Minimum XZ distance from point `p` to segment `a -> b`. */
function segDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const vx = b.x - a.x, vz = b.z - a.z;
  const l2 = vx * vx + vz * vz;
  if (l2 < 1e-6) return distXZ(a, p);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / l2));
  return Math.hypot(a.x + vx * t - p.x, a.z + vz * t - p.z);
}

/** Sample standable ground within 4 m of player's floor `pY` first; if none and `|aY - pY| > 0.5`, try archer's floor `aY`. */
function sampleFloor(phys: SimContext['physics'], x: number, z: number, pY: number, aY: number, stats: TideRepoStats): number | null {
  stats.groundProbes++;
  const g1 = groundTop(phys, x, z, pY + 2.5);
  if (!g1.trunk && Math.abs(g1.y - pY) <= 4.0) return g1.y;
  if (Math.abs(aY - pY) > 0.5) {
    stats.groundProbes++;
    const g2 = groundTop(phys, x, z, aY + 2.5);
    if (!g2.trunk && Math.abs(g2.y - aY) <= 4.0) return g2.y;
  }
  return null;
}

/** Validate a single outer-arc waypoint on ground inside the arena. */
function validArcPoint(
  ctx: SimContext,
  actor: Actor,
  P: Vec3,
  ang: number,
  rArc: number,
  stats: TideRepoStats,
): Vec3 | null {
  const phys = ctx.physics;
  const mx = P.x + Math.sin(ang) * rArc;
  const mz = P.z + Math.cos(ang) * rArc;
  const gy = sampleFloor(phys, mx, mz, P.y, actor.pos.y, stats);
  if (gy === null || !inArena(phys, actor, mx, mz, gy)) return null;
  const mc: Vec3 = { x: mx, y: gy, z: mz };
  if (hazardAt(phys, mc, 0.12) || !phys.isFree(bodyBox({ pos: mc, radius: R, height: H }))) return null;
  return mc;
}

/**
 * Find the nearest standable place on her act's ground+strip at band distance, >= 4 m from `otherBows`,
 * skipping places in `unreached`, with BOTH clear line of sight to `P` AND inside `inPicture(ctx)`.
 * Ground height is checked against the PLAYER's floor `P.y` (so an elevated bow comes down to him).
 * Returns `{ goal, vias }` where `vias` holds 0, 1, or 2 outer-arc waypoints keeping >= 8 m from `P`.
 */
export function findTideSpot(
  ctx: SimContext,
  actor: Actor,
  P: Vec3,
  otherBows: readonly Vec3[],
  unreached: readonly Vec3[],
  stats: TideRepoStats,
): { goal: Vec3; vias: Vec3[] } | null {
  stats.searches++;
  const phys = ctx.physics;
  const camYaw = ctx.input.cameraYaw ?? (ctx.player?.yaw ?? 0);
  const pChest: Vec3 = { x: P.x, y: P.y + BODY_SIZE.player.height * 0.6, z: P.z };
  const refY = P.y; // checked against player's floor so a bow up on a walk/ledge comes down to his level

  let best: Vec3 | null = null;
  let bestD = Infinity;

  const radii = P.y - actor.pos.y > 6 ? RADII_HIGH : RADII;
  for (const r of radii) {
    for (const deg of CAM_OFFSETS_DEG) {
      const ang = camYaw + (deg * Math.PI) / 180;
      const cx = P.x + Math.sin(ang) * r;
      const cz = P.z + Math.cos(ang) * r;

      // 1. Cheap arithmetic filters first: view test (at player floor or bow floor), unreached memory, bow separation
      stats.viewTests++;
      const picOk =
        inPicture(ctx, { x: cx, y: refY + BOW_Y, z: cz }) ||
        (Math.abs(actor.pos.y - refY) > 0.5 && inPicture(ctx, { x: cx, y: actor.pos.y + BOW_Y, z: cz }));
      if (!picOk) continue;

      let skip = false;
      for (const u of unreached) {
        if (distXZ({ x: cx, y: 0, z: cz }, u) < TIDE_REPO.unreachRadius) { skip = true; break; }
      }
      if (skip) continue;

      for (const b of otherBows) {
        if (distXZ({ x: cx, y: 0, z: cz }, b) < TIDE_REPO.bowSep) { skip = true; break; }
      }
      if (skip) continue;

      if (!inArena(phys, actor, cx, cz, refY) && (Math.abs(actor.pos.y - refY) <= 0.5 || !inArena(phys, actor, cx, cz, actor.pos.y))) continue;

      // 2. Ground & clearance: player's floor P.y first (brings walk bows down), else archer's floor actor.pos.y (tower player)
      const gy = sampleFloor(phys, cx, cz, refY, actor.pos.y, stats);
      if (gy === null || !inArena(phys, actor, cx, cz, gy)) continue;
      if (Math.abs(pChest.y - (gy + BOW_Y)) > r * 0.7) continue; // stay inside archer's vertical sight cone (~35°)

      const cand: Vec3 = { x: cx, y: gy, z: cz };
      if (hazardAt(phys, cand, 0.12)) continue;
      if (!phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;

      // 3. Re-verify view test at true ground height + clear line of sight
      stats.viewTests++;
      if (!inPicture(ctx, { x: cx, y: gy + BOW_Y, z: cz })) continue;

      stats.sightLines++;
      if (!phys.lineOfSight({ x: cx, y: gy + BOW_Y, z: cz }, pChest, isOpenRail)) continue;

      const dSelf = distXZ(actor.pos, cand);
      if (dSelf < bestD) {
        bestD = dSelf;
        best = cand;
      }
    }
  }

  if (!best) {
    stats.noPlace++;
    return null;
  }

  // Outer-arc waypoints keeping >= 8 m clear of P on every chord (1 midpoint if both sub-chords >= 8 m, else 2 midpoints)
  const vias: Vec3[] = [];
  if (segDistXZ(actor.pos, best, P) < TIDE_REPO.minClearPlayer) {
    const a0 = Math.atan2(actor.pos.x - P.x, actor.pos.z - P.z);
    const a1 = Math.atan2(best.x - P.x, best.z - P.z);
    const shortDelta = wrapAngle(a1 - a0);
    const longDelta = shortDelta >= 0 ? shortDelta - Math.PI * 2 : shortDelta + Math.PI * 2;
    const rArc = Math.max(TIDE_REPO.minClearPlayer + 2.5, Math.min(15.0, Math.max(distXZ(actor.pos, P), distXZ(best, P))));

    for (const delta of [shortDelta, longDelta]) {
      // Try 1 midpoint first; accept only if BOTH sub-chords stay >= 8 m from P
      const m1 = validArcPoint(ctx, actor, P, a0 + delta * 0.5, rArc, stats);
      if (m1 && segDistXZ(actor.pos, m1, P) >= TIDE_REPO.minClearPlayer && segDistXZ(m1, best, P) >= TIDE_REPO.minClearPlayer) {
        vias.push(m1);
        break;
      }
      // Otherwise use 2 arc midpoints (t = 1/3, 2/3): rArc >= 10.5 -> chord clearance >= 10.5 * cos(30°) = 9.09 m > 8 m
      const mA = validArcPoint(ctx, actor, P, a0 + delta / 3, rArc, stats);
      const mB = validArcPoint(ctx, actor, P, a0 + (delta * 2) / 3, rArc, stats);
      if (mA && mB) {
        vias.push(mA, mB);
        break;
      }
      if (m1) {
        vias.push(m1);
        break;
      }
    }
  }

  stats.moved++;
  return { goal: best, vias };
}
