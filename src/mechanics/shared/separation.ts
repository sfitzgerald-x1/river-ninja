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
//   - an actor with `noBodyContact` (vanished: a teleporting boss or phantom) is ignored both ways;
//   - dead actors, and actors the caller excludes, are ignored.
// The push is a position correction expressed as a velocity for this step only — never add it to the actor's own vel.
// Overlaps are resolved in one step (up to 14 m/s) and the inward part of the actor's own velocity is removed, so a
// sprinting player cannot run through a ninja, and nobody can walk through the shogun.
import type { Actor, CharacterKind, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { isPlayerActor } from './player';

export const BODY_WEIGHT: Record<CharacterKind, number> = { player: 1, ninja: 1, shogun: 10 };
/** A body's push weight: its own `bodyWeight` if it declares one (the heavy samurai: 3), else its kind's. */
export const bodyWeightOf = (a: Actor): number => (a as { bodyWeight?: number }).bodyWeight ?? BODY_WEIGHT[a.kind];

/** True while `a` ignores body contact both ways: a player in dodge i-frames, or one not there yet (the spawn-in ink
 *  swipe: `stealth().untargetable`). Use it when clipping your own planned travel (lunges, dashes) against other
 *  bodies, so the rule matches applySeparation. */
export const passesThroughBodies = (a: Actor): boolean =>
  (a as BodyContact).noBodyContact === true || (isPlayerActor(a) && (a.motor.dodgeInvulnerable || !!a.stealth().untargetable));

/**
 * Optional on any actor: `noBodyContact` true while the actor has no body in the world — a boss or phantom that has
 * vanished (teleport, feint, limbo) and has not yet turned physical at a validated point. Separation then ignores it
 * BOTH ways (it pushes nobody and is pushed by nobody). This is about collision only: whether it can be hit, seen or
 * locked is the actor's own business (`presence`, receiveHit).
 */
export interface BodyContact {
  readonly noBodyContact?: boolean;
}
const passesThrough = passesThroughBodies;

export interface SeparationOptions {
  /** Fraction of an overlap removed per step by the yielding body (default 1: resolved at once, up to maxSpeed). */
  stiffness?: number;
  /** Cap on the push speed, m/s (default 14 — above sprint speed, so nobody runs through a body). */
  maxSpeed?: number;
  /** Extra actors to ignore (e.g. a target being assassinated, a squad-mate in the same lunge). */
  ignore?: (other: Actor) => boolean;
}

interface Contact {
  /** Unit horizontal direction from the other body toward self. */
  nx: number;
  nz: number;
  depth: number;
  /** 0..1: the part of the correction that is mine (0 = I am much heavier and do not yield). */
  yielding: number;
}

function contacts(ctx: SimContext, self: Actor, opts: SeparationOptions): Contact[] {
  const out: Contact[] = [];
  if (!self.alive() || passesThrough(self)) return out;
  const sb = self.bounds();
  const sr = (sb.max.x - sb.min.x) / 2;
  const sw = bodyWeightOf(self);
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
    const ow = bodyWeightOf(o);
    out.push({ nx: dx / d, nz: dz / d, depth, yielding: sw >= ow * 5 ? 0 : ow / (sw + ow) });
  }
  return out;
}

/** Horizontal push velocity (m/s) for `self` this step; {0,0,0} when nothing overlaps or `self` passes through. */
export function separationPush(ctx: SimContext, self: Actor, opts: SeparationOptions = {}): Vec3 {
  const out = { x: 0, y: 0, z: 0 };
  const k = (opts.stiffness ?? 1) / Math.max(ctx.dt, 1e-4);
  for (const c of contacts(ctx, self, opts)) {
    out.x += c.nx * c.depth * c.yielding * k;
    out.z += c.nz * c.depth * c.yielding * k;
  }
  const max = opts.maxSpeed ?? 14;
  const l = Math.hypot(out.x, out.z);
  if (l > max) {
    out.x *= max / l;
    out.z *= max / l;
  }
  return out;
}

/**
 * Make `self` solid against the bodies it overlaps. Call once per step BEFORE the actor's own moveAndCollide:
 *   1. BLOCK: when `body.vel` is given, the part of the actor's own horizontal velocity that points INTO an overlapped
 *      body it must yield to is removed (so running at a body stops at it instead of tunnelling through);
 *   2. PUSH OUT: the body is moved by the separation push through physics (nobody is pushed into a wall).
 * Returns true when a contact was resolved. A dodging player is unaffected and affects nobody.
 */
export function applySeparation(ctx: SimContext, self: Actor, body: { pos: Vec3; vel?: Vec3; radius: number; height: number }, grounded: boolean, opts: SeparationOptions = {}): boolean {
  const cs = contacts(ctx, self, opts);
  if (cs.length === 0) return false;
  if (body.vel) {
    for (const c of cs) {
      if (c.yielding === 0) continue;
      const into = -(body.vel.x * c.nx + body.vel.z * c.nz); // > 0: moving toward the other body
      if (into > 0) {
        body.vel.x += c.nx * into;
        body.vel.z += c.nz * into;
      }
    }
  }
  const push = separationPush(ctx, self, opts);
  if (push.x !== 0 || push.z !== 0) ctx.physics.moveAndCollide({ pos: body.pos, vel: push, radius: body.radius, height: body.height }, ctx.dt, { wasGrounded: grounded });
  return true;
}
