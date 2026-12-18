// Thrown projectile (3D), faction-agnostic: a shuriken (the player's, hitKind 'shuriken'; ninjas reuse it with
// 'enemyShuriken') or an archer's arrow (`spec.kind: 'arrow'`, hitKind 'enemyArrow', own speed / gravity / radius).
// Nothing here switches on the hit kind: it is passed through to deliverHit as given. Owned by combat.
//
// Each step: flat flight for `flatTime`, then gravity; the step's segment is swept and the EARLIEST impact wins —
// a hostile body (segmentBox entry t on its box inflated by the projectile's radius) or a solid / the terrain
// (physics.raycast t). Bodies take the hit through deliverHit (× COMBAT.shurikenSneakMul when a PLAYER shuriken hits an
// enemy that is 'unaware'), knocked back along the flight direction; a body that EVADES it (dodge i-frames) lets it
// fly on through (it never comes back for that body). Solids / terrain catch it: it sticks (view.stuck) for
// COMBAT.shurikenStuckTime.
//
// Stuck view: a stuck shuriken reports vel {0,0,0}; a stuck ARROW reports its flight direction scaled to
// STUCK_DIR_SPEED (1 mm/s) so the renderer can leave it standing in the wall at the angle it hit
// (normalise `vel` when `stuck`; nothing moves at 1 mm/s).
import type { Actor, ProjectileLike, ProjectileView, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { closestPointOnBox, inflateBox, segmentBox } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { ShurikenFactory, ShurikenSpec } from '../shared/enemy';
import { COMBAT } from '../shared/tuning';

/** Knockback (m/s) a shuriken gives the body it hits — a nudge, not a launch. */
const SHURIKEN_KNOCKBACK = 2.5;
/** Spin rate of the view (rad/s); arrows do not spin. */
const SPIN_RATE = 30;
/** |vel| of a stuck arrow's view: the flight direction, for the renderer's pose (see the header). */
export const STUCK_DIR_SPEED = 1e-3;

/** A shuriken that the player's sword can cut out of the air (see playerCombat.ts `cutShurikens`). */
export interface Cuttable extends ProjectileLike {
  /** Destroy it now (cut by a sword). No event — the cutter emits `deflect`. */
  cut(): void;
  /** Collision radius (m): the sword's swept cut test uses it too. */
  readonly radius: number;
}

export const isCuttable = (p: ProjectileLike): p is Cuttable => typeof (p as Partial<Cuttable>).cut === 'function';

export class Shuriken implements Cuttable {
  readonly id: number;
  readonly pos: Vec3;
  readonly vel: Vec3;
  private age = 0;
  private live = true;
  private stuck = false;
  private stuckLeft = 0;
  private spin = 0;
  private readonly gravity: number;
  private readonly flatTime: number;
  private readonly life: number;
  readonly radius: number;
  readonly kind: 'shuriken' | 'arrow';
  /** Bodies that evaded it (i-frames): it passes through them for the rest of its flight. */
  private readonly passed = new Set<number>();
  /** Flight direction at the moment it stuck (arrow view). */
  private stuckDir: Vec3 = { x: 0, y: 0, z: 1 };

  constructor(
    id: number,
    readonly spec: ShurikenSpec,
  ) {
    this.id = id;
    this.pos = { ...spec.pos };
    this.vel = { ...spec.vel };
    this.gravity = spec.gravity ?? COMBAT.shurikenGravity;
    this.flatTime = spec.flatTime ?? COMBAT.shurikenFlatTime;
    this.life = spec.life ?? COMBAT.shurikenLife;
    this.radius = spec.radius ?? COMBAT.shurikenRadius;
    this.kind = spec.kind ?? 'shuriken';
  }

  alive(): boolean {
    return this.live;
  }
  isStuck(): boolean {
    return this.stuck;
  }
  cut(): void {
    this.live = false;
  }

  update(ctx: SimContext): void {
    if (!this.live) return;
    const dt = ctx.dt;
    if (this.stuck) {
      this.stuckLeft -= dt;
      if (this.stuckLeft <= 0) this.live = false;
      return;
    }
    this.age += dt;
    if (this.age > this.flatTime) this.vel.y -= this.gravity * dt;
    const d = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt };
    const next = { x: this.pos.x + d.x, y: this.pos.y + d.y, z: this.pos.z + d.z };
    const wall = ctx.physics.raycast(this.pos, next);
    // the earliest body contact; a body that evades it (i-frames) is passed and the sweep resolves again without it
    for (;;) {
      const contact = this.earliestBody(ctx, d, wall ? wall.t : Infinity);
      if (!contact) break;
      const { target, t } = contact;
      const at = { x: this.pos.x + d.x * t, y: this.pos.y + d.y * t, z: this.pos.z + d.z * t };
      const sneak = this.spec.faction === 'player' && target.awareness() === 'unaware' ? COMBAT.shurikenSneakMul : 1;
      const hit = makeHit({ id: this.spec.ownerId, pos: this.pos }, target, {
        kind: this.spec.hitKind,
        damage: this.spec.damage * sneak,
        knockback: SHURIKEN_KNOCKBACK,
        from: this.pos,
        pos: at,
        lift: 0.2,
        ...(this.spec.poiseDamage !== undefined ? { poiseDamage: this.spec.poiseDamage } : {}),
      });
      // knocked back along the flight direction (horizontal), not away from where it was thrown
      const hl = Math.hypot(this.vel.x, this.vel.z);
      if (hl > 1e-6) hit.knockback = { x: (this.vel.x / hl) * SHURIKEN_KNOCKBACK, y: SHURIKEN_KNOCKBACK * 0.2, z: (this.vel.z / hl) * SHURIKEN_KNOCKBACK };
      const res = deliverHit(ctx, target, hit);
      if (res.evaded) {
        this.passed.add(target.id); // dodged: fly on through this body
        continue;
      }
      const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: true });
      this.pos.x = at.x;
      this.pos.y = at.y;
      this.pos.z = at.z;
      this.live = false;
      return;
    }
    if (wall) {
      const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
      this.stuckDir = { x: this.vel.x / sp, y: this.vel.y / sp, z: this.vel.z / sp };
      this.pos.x = wall.point.x;
      this.pos.y = wall.point.y;
      this.pos.z = wall.point.z;
      this.stuck = true;
      this.stuckLeft = COMBAT.shurikenStuckTime;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: { ...this.pos }, normal: { ...wall.normal }, onEntity: false });
      return;
    }
    this.pos.x = next.x;
    this.pos.y = next.y;
    this.pos.z = next.z;
    if (this.kind === 'shuriken') this.spin += SPIN_RATE * dt;
    if (this.age >= this.life) this.live = false;
  }

  /** Earliest hostile body contact on this step's segment `d` before `limit` (the solid's t), or null. */
  private earliestBody(ctx: SimContext, d: Vec3, limit: number): { target: Actor; t: number } | null {
    let bestT = limit;
    let target: Actor | null = null;
    for (const a of ctx.actors) {
      if (!a.alive() || a.faction === this.spec.faction || a.id === this.spec.ownerId || this.passed.has(a.id)) continue;
      const body = a.bounds();
      const h = segmentBox(this.pos, d, inflateBox(body, this.radius));
      if (!h || h.t >= bestT) continue;
      // the inflated box reaches out by the projectile's radius; thin cover can sit inside that margin, so the contact
      // only counts when the entry point actually sees the body (no damage through a wall the body leans on). When it
      // does not, the same segment may still cross the exposed REAL body further on: fall back to the uninflated box
      // (the solid raycast t still competes, so cover in front of that direct hit wins)
      const entry = { x: this.pos.x + d.x * h.t, y: this.pos.y + d.y * h.t, z: this.pos.z + d.z * h.t };
      let t = h.t;
      if (!ctx.physics.lineOfSight(entry, closestPointOnBox(body, entry))) {
        const direct = segmentBox(this.pos, d, body);
        if (!direct || direct.t >= bestT) continue;
        t = direct.t;
      }
      bestT = t;
      target = a;
    }
    return target ? { target, t: bestT } : null;
  }

  view(): ProjectileView {
    const vel = !this.stuck
      ? { ...this.vel }
      : this.kind === 'arrow'
        ? { x: this.stuckDir.x * STUCK_DIR_SPEED, y: this.stuckDir.y * STUCK_DIR_SPEED, z: this.stuckDir.z * STUCK_DIR_SPEED }
        : { x: 0, y: 0, z: 0 };
    return { id: this.id, kind: this.kind, owner: this.spec.faction, pos: { ...this.pos }, vel, spin: this.spin, stuck: this.stuck };
  }
}

/** Registry-less factory (tests, or any caller that does not need cutting). Use CombatKit.shuriken in the game. */
export const createShuriken: ShurikenFactory = (ctx, spec) => new Shuriken(ctx.nextId(), spec);
