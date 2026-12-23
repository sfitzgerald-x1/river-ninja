// STRUCK BY A STAR, THE RED MOVES (docs/mechanics/star-guard.md, shared/starGuard.ts): what of it needs no body. When he is busy, and which way he
// rolls. ninja.ts asks, moves him and draws him; nothing here runs before a shuriken of the player's has struck him.
import { BODY_SIZE } from '../../core/contract';
import { forwardFromYaw, type Box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { MOVE, STAR } from '../shared/tuning';
import { groundTopY, surfaceTravel } from './steer';
import { TACTICS } from './tactics';

const H = BODY_SIZE.ninja.height;
const rad = (d: number): number => (d * Math.PI) / 180;

/** The actions in which a star finds him free. Every other one is busy: a warning, its strike and its recovery, reeling, down, launched,
 *  climbing, standing up… (a new action is busy until it is written here). His flinch is free, or a second star would land in it. */
const FREE: ReadonlySet<string> = new Set(['none', 'hurt', 'backstep', 'starRoll', 'starParry']);
export const starFree = (action: string): boolean => FREE.has(action);

/** The move he owes since a star landed on him: begun as soon as the flinch is over, let be after `by`. */
export interface StarOwed {
  from: Vec3;
  fromYaw: number;
  near: boolean;
  by: number;
}

/** A roll under way: `len` m from `start` along `dir`, on the surface `support` m high. */
export interface StarRoll {
  start: Vec3;
  dir: Vec3;
  len: number;
  support: number;
  /** Where he was on the last step, how far it was to take him, and for how many steps he has been held up. */
  last: Vec3 | null;
  asked: number;
  stuck: number;
}

/** What holds him besides the ground itself. */
export interface StarBounds {
  /** His guard box (XZ), or null. */
  box: Box3 | null;
  /** A battle's edge (Steering.closed), or undefined. */
  closed: ((from: Vec3, x: number, z: number) => boolean) | undefined;
  /** m free of other bodies along a direction. */
  clear(dir: Vec3): number;
}

/** May his feet be at x/z, as far as his box, a battle's edge and the water go? (`y`: the height he rolls on.) */
export function starPlace(phys: PhysicsWorld, from: Vec3, x: number, y: number, z: number, box: StarBounds['box'], closed: StarBounds['closed']): boolean {
  if (box !== null && (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z)) return false;
  if (closed?.(from, x, z)) return false;
  const w = phys.waterAt(x, z);
  return !w || w.surfaceY - groundTopY(phys, x, z, y + MOVE.stepHeight + 0.05) <= TACTICS.starWade;
}

/** How far (≤ want) he may roll along `dir`: the back-step's own rule for surface, solids and drops, no hazard, nobody's body, and starPlace. */
export function starRoom(phys: PhysicsWorld, from: Vec3, dir: Vec3, want: number, b: StarBounds): number {
  const clear = Math.min(want, b.clear(dir));
  if (clear < TACTICS.starRollMin) return 0;
  const most = surfaceTravel(phys, from, dir, clear, TACTICS.defensiveMaxDrop, true, true);
  let ok = 0;
  for (let s = TACTICS.starSample; ok < most - 1e-6; s += TACTICS.starSample) {
    const at = Math.min(s, most);
    if (!starPlace(phys, from, from.x + dir.x * at, from.y, from.z + dir.z * at, b.box, b.closed)) break;
    ok = at;
  }
  return ok;
}

/**
 * The best way out of the throw's line: across it before along it, away from him before toward him, behind cover if there is any, on in the
 * direction he is going. Only a way that takes him STAR.step m across the line, or out of the thrower's sight, counts; null: there is none.
 */
export function starWay(phys: PhysicsWorld, id: number, pos: Vec3, vel: Vec3, star: Pick<StarOwed, 'from' | 'fromYaw'>, b: StarBounds): { dir: Vec3; len: number } | null {
  const away = star.fromYaw + Math.PI;
  const side = id % 2 ? 1 : -1; // (of two equal ways not every red takes the same one; no random number)
  let best: { dir: Vec3; len: number } | null = null;
  let bestScore = -Infinity;
  for (let a = 0; a <= 180; a += TACTICS.starBearingDeg)
    for (let k = 0; k < (a % 180 ? 2 : 1); k++) {
      const dir = forwardFromYaw(away + rad(a * (k ? -side : side)));
      const across = Math.sin(rad(a));
      // (a slanting way is longer, so that it too ends far enough across)
      const len = starRoom(phys, pos, dir, Math.min(TACTICS.starRollMax, TACTICS.starRollAcross / Math.max(across, 1e-3)), b);
      if (len < TACTICS.starRollMin) continue;
      const x = pos.x + dir.x * len;
      const z = pos.z + dir.z * len;
      const y = groundTopY(phys, x, z, pos.y + MOVE.stepHeight + 0.05);
      const hidden = !phys.lineOfSight(star.from, { x, y: y + H * 0.6, z });
      if (!hidden && len * across < STAR.step) continue;
      const score = len * across + 0.3 * Math.cos(rad(a)) + (hidden ? 1.5 : 0) + 0.06 * (dir.x * vel.x + dir.z * vel.z);
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = { dir, len };
      }
    }
  return best;
}
