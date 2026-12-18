// DROP ATTACK helpers (plan §10.4; numbers from shared `DROP`): how much air is under the player, where a dive would
// land (with the soft aim), and what a landing from a given height does. The action itself lives in playerCombat.ts.
import type { Actor, AnimState, HitKind, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, lerp } from '../../core/math';
import { DROP } from '../shared/tuning';

export const DROP_ANIM: AnimState = 'dropAttack';
export const DROP_LAND_ANIM: AnimState = 'dropLand';
/** The direct hit's HitKind (blades read it as heavy; FEEL.drop applies). */
export const DROP_HIT_KIND: HitKind = 'drop';

/** Gravity-free "near the apex" allowance: a rise slower than this (m/s) counts as falling (≈ 0.1 s of gravity). */
export const APEX_VY = 3.2;
/** Holding sneak + attack in the air forces the dive from this height (the "down + attack" shortcut). */
export const FORCED_MIN_HEIGHT = 1.5;

export interface Ground {
  /** Metres of air between the feet and what is below (terrain, a solid top, or a hostile's head). */
  height: number;
  /** The point straight below the feet (on that surface). */
  below: Vec3;
}

/** Air under the feet: a ray straight down to terrain / solids, or a hostile's head under the body (whichever is higher). */
export function airUnder(ctx: SimContext, self: Actor, feet: Vec3): Ground {
  const from = { x: feet.x, y: feet.y + 0.05, z: feet.z };
  const hit = ctx.physics.raycast(from, { x: feet.x, y: feet.y - 60, z: feet.z });
  let y = hit ? hit.point.y : feet.y - 60;
  for (const a of ctx.actors) {
    if (a === self || !a.alive() || a.faction === self.faction) continue;
    const b = a.bounds();
    if (feet.x < b.min.x || feet.x > b.max.x || feet.z < b.min.z || feet.z > b.max.z) continue;
    if (b.max.y <= feet.y + 0.05 && b.max.y > y) y = b.max.y;
  }
  return { height: Math.max(0, feet.y - y), below: { x: feet.x, y, z: feet.z } };
}

/**
 * Where the dive lands: the point below, or — soft aim — the locked target, else the nearest hostile whose feet lie
 * within DROP.aimRadius (horizontal) of that point and within DROP.aimMaxAngleDeg of straight down from the feet.
 */
export function diveTarget(ctx: SimContext, self: Actor, feet: Vec3, below: Vec3, lock: Actor | null): { to: Vec3; target: Actor | null } {
  const ok = (a: Actor) => {
    if (a === self || !a.alive() || a.faction === self.faction) return false;
    const dx = a.pos.x - below.x;
    const dz = a.pos.z - below.z;
    const h = Math.hypot(dx, dz);
    if (h > DROP.aimRadius) return false;
    const drop = feet.y - a.bounds().max.y;
    if (drop <= 0) return false;
    return (Math.atan2(Math.hypot(a.pos.x - feet.x, a.pos.z - feet.z), feet.y - a.pos.y) * 180) / Math.PI <= DROP.aimMaxAngleDeg;
  };
  let target: Actor | null = lock && ok(lock) ? lock : null;
  if (!target) {
    let best = Infinity;
    for (const a of ctx.actors) {
      if (!ok(a)) continue;
      const d = Math.hypot(a.pos.x - below.x, a.pos.z - below.z);
      if (d < best) {
        best = d;
        target = a;
      }
    }
  }
  return { to: target ? { x: target.pos.x, y: target.pos.y, z: target.pos.z } : { ...below }, target };
}

/** What a landing after falling `fallen` metres during the dive does (linear from minHeight to fullHeight). */
export function dropNumbers(fallen: number) {
  const h = clamp(fallen, DROP.minHeight, DROP.fullHeight);
  const f = (h - DROP.minHeight) / (DROP.fullHeight - DROP.minHeight);
  return {
    height: h,
    factor: f,
    directDamage: lerp(DROP.directDamageMin, DROP.directDamageMax, f),
    directPoise: lerp(DROP.directPoiseMin, DROP.directPoiseMax, f),
    waveRadius: lerp(DROP.waveRadiusMin, DROP.waveRadiusMax, f),
    waveDamage: lerp(DROP.waveDamageMin, DROP.waveDamageMax, f),
  };
}
