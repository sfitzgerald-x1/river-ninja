// DROP ATTACK helpers (plan §10.4; numbers from shared `DROP`): how much air is under the player, where a dive would
// land (with the soft aim), and what a landing from a given height does. The action itself lives in playerCombat.ts.
import type { Actor, AnimState, HitKind, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, lerp } from '../../core/math';
import { hitCrossesEdge, standsBy } from '../shared/battle';
import { DROP, PHANTOM } from '../shared/tuning';

/**
 * No body to land on: an actor with `noBodyContact` (a vaulting henchman, a teleporting boss, a phantom mid-vanish)
 * or one below PHANTOM.hittablePresence. The drop never measures clearance against it, never picks it as a dive
 * target, never treats its head as a landing surface.
 */
export function bodyless(a: Actor): boolean {
  return (a as { noBodyContact?: boolean }).noBodyContact === true || (a.view().presence ?? 1) < PHANTOM.hittablePresence;
}

export const DROP_ANIM: AnimState = 'dropAttack';
export const DROP_LAND_ANIM: AnimState = 'dropLand';
/** The direct hit's HitKind (blades read it as heavy; FEEL.drop applies). */
export const DROP_HIT_KIND: HitKind = 'drop';

/** Gravity-free "near the apex" allowance: a rise slower than this (m/s) counts as falling (≈ 0.1 s of gravity). */
export const APEX_VY = 3.2;
/** D1: the airtime must have begun from a surface at least this far above the landing surface (or be a wall kick). */
export const LAUNCH_RISE = DROP.launchRise;
/** D4: a landing whose only damage was the shockwave (no direct body hit): this recovery, no combo step. */
export const LAND_GRAZE = DROP.landGraze;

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
    if (b.max.y <= feet.y + 0.05 && b.max.y > y && !bodyless(a)) y = b.max.y; // (last: it builds his whole view)
  }
  return { height: Math.max(0, feet.y - y), below: { x: feet.x, y, z: feet.z } };
}

/**
 * Where the dive lands: the point below, or — soft aim — the locked target, else the nearest hostile whose feet lie
 * within DROP.aimRadius (horizontal) of that point and within DROP.aimMaxAngleDeg of straight down from the feet —
 * and only a target the dive can REACH (its horizontal speed is capped at DROP.diveSpeed, so the horizontal offset
 * must not exceed the drop to its head) with nothing solid between the feet and its head.
 * `surfaceY` = the LANDING SURFACE: the ground / roof the target stands on (its feet), else the ground below.
 */
export function diveTarget(ctx: SimContext, self: Actor, feet: Vec3, below: Vec3, lock: Actor | null, cone?: { yaw: number; half: number }): { to: Vec3; target: Actor | null; surfaceY: number } {
  // B3 (V2.1): an UNLOCKED target is assisted only inside the camera cone (one straight below always qualifies)
  const inCone = (a: Actor) => {
    if (!cone) return true;
    const dx = a.pos.x - feet.x;
    const dz = a.pos.z - feet.z;
    if (Math.hypot(dx, dz) < 0.5) return true;
    const d = Math.atan2(dx, dz) - cone.yaw;
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) <= cone.half + 1e-9;
  };
  const ok = (a: Actor) => {
    if (a === self || !a.alive() || a.faction === self.faction || bodyless(a) || hitCrossesEdge(ctx, a, self.id)) return false;
    const dx = a.pos.x - below.x;
    const dz = a.pos.z - below.z;
    const h = Math.hypot(dx, dz);
    if (h > DROP.aimRadius) return false;
    const head = a.bounds().max.y;
    const drop = feet.y - head;
    if (drop <= 0) return false;
    const off = Math.hypot(a.pos.x - feet.x, a.pos.z - feet.z);
    if (off > drop + 1e-6) return false; // out of the dive's reach
    if ((Math.atan2(off, feet.y - a.pos.y) * 180) / Math.PI > DROP.aimMaxAngleDeg) return false;
    return ctx.physics.lineOfSight({ x: feet.x, y: feet.y + 0.05, z: feet.z }, { x: a.pos.x, y: head - 0.05, z: a.pos.z });
  };
  let target: Actor | null = lock && ok(lock) ? lock : null;
  if (!target) {
    let best = Infinity;
    let waiter: Actor | null = null;
    let waiterBest = Infinity;
    for (const a of ctx.actors) {
      if (!ok(a) || !inCone(a)) continue;
      const waits = standsBy(ctx.physics, a);
      if (waits && target) continue; // active enemies outrank waiters (as in autoTarget / riposte)
      const d = Math.hypot(a.pos.x - below.x, a.pos.z - below.z);
      if (waits) {
        if (d < waiterBest) {
          waiterBest = d;
          waiter = a;
        }
      } else if (d < best) {
        best = d;
        target = a;
      }
    }
    target ??= waiter;
  }
  return target ? { to: { x: target.pos.x, y: target.pos.y, z: target.pos.z }, target, surfaceY: target.pos.y } : { to: { ...below }, target: null, surfaceY: below.y };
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
