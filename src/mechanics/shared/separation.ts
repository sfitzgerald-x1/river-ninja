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
//   - an actor with `noPlayerContact` (set only by a hunt member, while it is untargetable: into a shadow, its body still
//     fading) and THE PLAYER ignore each other both ways; every other body still meets it;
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
  /** no contact with THE PLAYER, either way, while true: it neither blocks nor pushes him, nor is pushed by him; every
   *  other body still meets it (a hunt member he cannot hit). */
  readonly noPlayerContact?: boolean;
}
const passesThrough = passesThroughBodies;

export interface SeparationOptions {
  /** Fraction of an overlap removed per step by the yielding body (default 1: resolved at once, up to maxSpeed). */
  stiffness?: number;
  /** Cap on the push speed, m/s (default 14 — above sprint speed, so nobody runs through a body). */
  maxSpeed?: number;
  /** Extra actors to ignore (e.g. a target being assassinated, a squad-mate in the same lunge). It may only look
   *  something up and must change nothing: it is asked only of actors near enough to touch, not of every actor. */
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

/** Half the width of the widest body box there is, with room to spare (m): two bodies farther apart than this plus the
 *  asking body's own half width cannot touch. A wider body needs a bigger number here. */
export const WIDEST_BODY = 4;

// The contacts of the last `contacts` call: the first `n` entries of a pool reused every call (no per-step arrays or
// objects: perf, 2026-12-21, ≈ 17 KiB a sim step on the journey). Valid until the next call; every caller reads them at
// once.
const pool: Contact[] = [];

/** Fill the pool with `self`'s contacts; returns how many (the first n entries of `pool`). */
function contacts(ctx: SimContext, self: Actor, opts: SeparationOptions): number {
  let n = 0;
  if (!self.alive() || passesThrough(self)) return n;
  const sb = self.bounds();
  const sr = (sb.max.x - sb.min.x) / 2;
  const sw = bodyWeightOf(self);
  const far = sr + WIDEST_BODY;
  for (const o of ctx.actors) {
    if (o === self) continue;
    // (the distance first: every awake body asks this of every actor each step, and nearly all of them are far away)
    const fx = self.pos.x - o.pos.x;
    const fz = self.pos.z - o.pos.z;
    if (fx * fx + fz * fz > far * far) continue;
    if (!o.alive() || passesThrough(o) || opts.ignore?.(o)) continue;
    const ob = o.bounds();
    if (ob.max.y <= sb.min.y || ob.min.y >= sb.max.y) continue;
    const or = (ob.max.x - ob.min.x) / 2;
    let dx = self.pos.x - o.pos.x;
    let dz = self.pos.z - o.pos.z;
    // clearly apart (squared distance beyond the radii sum with a 1e-6 margin): no contact, without Math.hypot (it
    // allocates in V8). Anything nearer takes the exact Math.hypot below, so every contact is computed as before.
    const reach = sr + or;
    if (dx * dx + dz * dz > reach * reach * (1 + 1e-6) + 1e-12) continue;
    if (((o as BodyContact).noPlayerContact && isPlayerActor(self)) || ((self as BodyContact).noPlayerContact && isPlayerActor(o))) continue;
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
    const c = pool[n] ?? (pool[n] = { nx: 0, nz: 0, depth: 0, yielding: 0 });
    c.nx = dx / d;
    c.nz = dz / d;
    c.depth = depth;
    c.yielding = sw >= ow * 5 ? 0 : ow / (sw + ow);
    n++;
  }
  return n;
}

/** Horizontal push velocity (m/s) for `self` this step; {0,0,0} when nothing overlaps or `self` passes through. */
export function separationPush(ctx: SimContext, self: Actor, opts: SeparationOptions = {}): Vec3 {
  return pushInto(ctx, self, opts, { x: 0, y: 0, z: 0 });
}

/** separationPush into `out` (its x / z set, y 0); returns `out`. */
function pushInto(ctx: SimContext, self: Actor, opts: SeparationOptions, out: Vec3): Vec3 {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  const k = (opts.stiffness ?? 1) / Math.max(ctx.dt, 1e-4);
  for (let i = 0, n = contacts(ctx, self, opts); i < n; i++) {
    const c = pool[i];
    out.x += c.nx * c.depth * c.yielding * k;
    out.z += c.nz * c.depth * c.yielding * k;
  }
  const max = opts.maxSpeed ?? 14;
  // (the exact Math.hypot only when the push may exceed the cap: within a 1e-6 margin of it or beyond)
  if (out.x * out.x + out.z * out.z >= max * max * (1 - 1e-6)) {
    const l = Math.hypot(out.x, out.z);
    if (l > max) {
      out.x *= max / l;
      out.z *= max / l;
    }
  }
  return out;
}
const pushScratch: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Make `self` solid against the bodies it overlaps. Call once per step BEFORE the actor's own moveAndCollide:
 *   1. BLOCK: when `body.vel` is given, the part of the actor's own horizontal velocity that points INTO an overlapped
 *      body it must yield to is removed (so running at a body stops at it instead of tunnelling through);
 *   2. PUSH OUT: the body is moved by the separation push through physics (nobody is pushed into a wall).
 * Returns true when a contact was resolved. A dodging player is unaffected and affects nobody.
 */
export function applySeparation(ctx: SimContext, self: Actor, body: { pos: Vec3; vel?: Vec3; radius: number; height: number }, grounded: boolean, opts: SeparationOptions = {}): boolean {
  const nc = contacts(ctx, self, opts);
  if (nc === 0) return false;
  if (body.vel) {
    for (let i = 0; i < nc; i++) {
      const c = pool[i];
      if (c.yielding === 0) continue;
      const into = -(body.vel.x * c.nx + body.vel.z * c.nz); // > 0: moving toward the other body
      if (into > 0) {
        body.vel.x += c.nx * into;
        body.vel.z += c.nz * into;
      }
    }
  }
  const push = pushInto(ctx, self, opts, pushScratch);
  if (push.x !== 0 || push.z !== 0) ctx.physics.moveAndCollide({ pos: body.pos, vel: push, radius: body.radius, height: body.height }, ctx.dt, { wasGrounded: grounded });
  return true;
}
