// TIDE FAN-OUT PLACE FOR AN ARCHER (garden-tides.md):
// Picks the nearest clear, standable firing place >= 12 m from the player along/near the archer's assigned fan bearing,
// biased AWAY from the adjacent red (`side`: +1 toward increasing yaw, -1 toward decreasing yaw, exact yaw 0° first),
// inside the active battle's ground (when any), with no overlap with another bow's claimed ground (`taken`).
// Returns `undefined` when no clear standable place exists (no unverified/blind fallback).
import { BODY_SIZE, type Actor, type SimContext } from '../../core/contract';
import { distXZ, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, isOpenRail } from '../../core/physics';
import { groundTop, hazardAt } from '../enemies';
import { bowInside } from '../enemies/tideFan';
import { battleOf, onActiveGround } from '../shared/battle';
import { isEnemyActor } from '../shared/enemy';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const BOW_Y = 1.3;

/** Minimum horizontal separation (m) from any other bow's already-claimed fan ground (`taken`). */
export const BOW_FAN_SEP = 4.0;
/** Minimum horizontal distance (m) from the player for a tide archer's fan place. */
export const BOW_FAN_MIN_DIST = 12.0;

const RADII = [12.0, 14.5, 17.0] as const;
/** Outward offsets from exact bearing (0° first, then rotating strictly away from the adjacent red via `side`). */
const OUTWARD_DEG = [0, 14, 28, 42, 56] as const;
const MAX_PROBES = 15;

/**
 * Pick the nearest clear place >= 12 m from the player for a tide archer, avoiding overlap with `taken`.
 * `target` is 12 m from the player along her assigned bearing; `taken` holds other bows' claimed points;
 * `side` is +1 to rotate alternate candidates toward increasing yaw, -1 toward decreasing yaw (away from middle).
 * Returns `undefined` if no clear standable candidate exists.
 */
export function bowFanPlace(
  ctx: SimContext,
  actor: Actor,
  target: Vec3,
  taken: readonly Vec3[],
  side: number,
  ground: readonly Box3[],
  exact = false,
): Vec3 | undefined {
  const phys = ctx.physics;
  const p = ctx.player;
  const origin = p ? p.pos : actor.pos;
  const dx0 = target.x - origin.x;
  const dz0 = target.z - origin.z;
  const baseYaw = Math.hypot(dx0, dz0) > 1e-3 ? Math.atan2(dx0, dz0) : actor.yaw;
  const dir = side >= 0 ? 1 : -1;
  const pChest = p ? { x: p.pos.x, y: p.pos.y + BODY_SIZE.player.height * 0.6, z: p.pos.z } : null;

  const gid = isEnemyActor(actor) ? actor.groupId : undefined;
  const bat = battleOf(ctx.level, gid);
  const checkAct = !!bat?.ground;
  const refY = actor.pos.y; // exit/hide ground height (player may stand 10 m up on summer's tower)

  let bestSight: Vec3 | null = null;
  let bestSightD = Infinity;

  let probes = 0;
  for (const r of RADII) {
    for (const deg of exact ? [0] : OUTWARD_DEG) {
      if (probes >= MAX_PROBES) break;
      probes++;
      const ang = baseYaw + (dir * deg * Math.PI) / 180;
      const cx = origin.x + Math.sin(ang) * r;
      const cz = origin.z + Math.cos(ang) * r;

      // Cheap rejection before any physics query: >= 12 m from player and >= BOW_FAN_SEP from other bows' ground
      if (p && distXZ({ x: cx, y: 0, z: cz }, p.pos) < BOW_FAN_MIN_DIST - 0.05) continue;
      let clash = false;
      for (const t of taken) {
        if (distXZ({ x: cx, y: 0, z: cz }, t) < BOW_FAN_SEP) { clash = true; break; }
      }
      if (clash) continue;

      if (!bowInside(ground, cx, cz)) continue;
      const g = groundTop(phys, cx, cz, refY + 2.5);
      if (g.trunk) continue;
      if (Math.abs(g.y - refY) > 4.0) continue;
      if (checkAct && !onActiveGround(phys, bat, cx, cz, g.y, false)) continue;

      const cand: Vec3 = { x: cx, y: g.y, z: cz };
      if (hazardAt(phys, cand, 0.12)) continue;
      if (!phys.isFree(bodyBox({ pos: cand, radius: R, height: H }))) continue;

      const clear =
        !pChest ||
        phys.lineOfSight({ x: cx, y: g.y + BOW_Y, z: cz }, pChest, isOpenRail);
      if (!clear) continue;

      const dTarget = distXZ(cand, target);
      if (dTarget < bestSightD) {
        bestSightD = dTarget;
        bestSight = cand;
        if (r === RADII[0] && dTarget <= 0.5) return bestSight;
      }
    }
    if (bestSight) return bestSight;
  }

  return undefined;
}
