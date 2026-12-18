// Actor-vs-actor separation (3D): characters are solid to each other without rigid-body physics.
// Owned by the mechanics lead.
//
// Each actor, once per step BEFORE its own moveAndCollide, asks for the push that takes it out of the living actors it
// overlaps and moves by it (`applySeparation`). Rules:
//   - bodies are vertical cylinders: radius = half the body box width, overlapping only when their heights overlap;
//   - heavier bodies do not yield: a shogun (weight 10) is never pushed by a ninja or the player (weight 1) — they slide
//     around him; equal weights share the correction (each actor applies only ITS share);
//   - a dodging player (motor.dodgeInvulnerable) passes through everyone and nobody is pushed by him: rolling through
//     an enemy is the core defensive move;
//   - dead actors, and actors the caller excludes, are ignored.
// The push is a position correction expressed as a velocity for this step only — never add it to the actor's own vel.
import type { Actor, CharacterKind, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { isPlayerActor } from './player';

export const BODY_WEIGHT: Record<CharacterKind, number> = { player: 1, ninja: 1, shogun: 10 };

const passesThrough = (a: Actor): boolean => isPlayerActor(a) && a.motor.dodgeInvulnerable;

export interface SeparationOptions {
  /** Fraction of the overlap removed per second (default 14: an overlap is mostly gone in ~0.1 s). */
  rate?: number;
  /** Cap on the push speed, m/s (default 7). */
  maxSpeed?: number;
  /** Extra actors to ignore (e.g. a target being assassinated, a squad-mate in the same lunge). */
  ignore?: (other: Actor) => boolean;
}

/** Horizontal push velocity (m/s) for `self` this step; {0,0,0} when nothing overlaps or `self` passes through. */
export function separationPush(ctx: SimContext, self: Actor, opts: SeparationOptions = {}): Vec3 {
  const out = { x: 0, y: 0, z: 0 };
  if (!self.alive() || passesThrough(self)) return out;
  const rate = opts.rate ?? 14;
  const sb = self.bounds();
  const sr = (sb.max.x - sb.min.x) / 2;
  const sw = BODY_WEIGHT[self.kind];
  for (const o of ctx.actors) {
    if (o === self || !o.alive() || passesThrough(o) || opts.ignore?.(o)) continue;
    const ob = o.bounds();
    if (ob.max.y <= sb.min.y || ob.min.y >= sb.max.y) continue;
    const or = (ob.max.x - ob.min.x) / 2;
    let dx = self.pos.x - o.pos.x;
    let dz = self.pos.z - o.pos.z;
    let d = Math.hypot(dx, dz);
    const depth = sr + or - d;
    if (depth <= 0) continue;
    if (d < 1e-4) {
      // exactly stacked: separate along a direction that differs per pair but is stable
      const a = ((self.id * 7919 + o.id * 104729) % 360) * (Math.PI / 180);
      dx = Math.sin(a);
      dz = Math.cos(a);
      d = 1;
    }
    const ow = BODY_WEIGHT[o.kind];
    const share = ow / (sw + ow); // how much of the correction is mine
    const yielding = sw >= ow * 5 ? 0 : share; // I am much heavier: I do not move at all
    const k = depth * rate * yielding;
    out.x += (dx / d) * k;
    out.z += (dz / d) * k;
  }
  const max = opts.maxSpeed ?? 7;
  const l = Math.hypot(out.x, out.z);
  if (l > max) {
    out.x *= max / l;
    out.z *= max / l;
  }
  return out;
}

/**
 * Move `self`'s body by the separation push through physics (so nobody is pushed into a wall or off its ground
 * snapping). Call once per step before the actor's own moveAndCollide. Returns true when a push was applied.
 */
export function applySeparation(ctx: SimContext, self: Actor, body: { pos: Vec3; radius: number; height: number }, grounded: boolean, opts: SeparationOptions = {}): boolean {
  const push = separationPush(ctx, self, opts);
  if (push.x === 0 && push.z === 0) return false;
  ctx.physics.moveAndCollide({ pos: body.pos, vel: push, radius: body.radius, height: body.height }, ctx.dt, { wasGrounded: grounded });
  return true;
}
