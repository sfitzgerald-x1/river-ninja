// Shuriken projectile (3D), faction-agnostic: the player throws it with hitKind 'shuriken', ninjas reuse it with
// 'enemyShuriken'. Owned by combat.
//
// Each step: flat flight for `flatTime`, then gravity; the step's segment is swept and the EARLIEST impact wins —
// a hostile body (segmentBox entry t on its box inflated by COMBAT.shurikenRadius) or a solid / the terrain
// (physics.raycast t). Bodies take the hit through deliverHit (× COMBAT.shurikenSneakMul when a PLAYER shuriken hits an
// enemy that is 'unaware'); solids / terrain catch it: it sticks (view.stuck) for COMBAT.shurikenStuckTime.
import type { Actor, ProjectileLike, ProjectileView, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { closestPointOnBox, inflateBox, segmentBox } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { ShurikenFactory, ShurikenSpec } from '../shared/enemy';
import { COMBAT } from '../shared/tuning';

/** Knockback (m/s) a shuriken gives the body it hits — a nudge, not a launch. */
const SHURIKEN_KNOCKBACK = 2.5;
/** Spin rate of the view (rad/s). */
const SPIN_RATE = 30;

/** A shuriken that the player's sword can cut out of the air (see playerCombat.ts `cutShurikens`). */
export interface Cuttable extends ProjectileLike {
  /** Destroy it now (cut by a sword). No event — the cutter emits `deflect`. */
  cut(): void;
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
    let bestT = wall ? wall.t : Infinity;
    let target: Actor | null = null;
    for (const a of ctx.actors) {
      if (!a.alive() || a.faction === this.spec.faction || a.id === this.spec.ownerId) continue;
      const body = a.bounds();
      const h = segmentBox(this.pos, d, inflateBox(body, COMBAT.shurikenRadius));
      if (!h || h.t >= bestT) continue;
      // the inflated box reaches out by the shuriken's radius; thin cover can sit inside that margin, so the contact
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
    if (target) {
      const at = { x: this.pos.x + d.x * bestT, y: this.pos.y + d.y * bestT, z: this.pos.z + d.z * bestT };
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
      deliverHit(ctx, target, hit);
      const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: true });
      this.pos.x = at.x;
      this.pos.y = at.y;
      this.pos.z = at.z;
      this.live = false;
      return;
    }
    if (wall) {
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
    this.spin += SPIN_RATE * dt;
    if (this.age >= this.life) this.live = false;
  }

  view(): ProjectileView {
    return { id: this.id, kind: 'shuriken', owner: this.spec.faction, pos: { ...this.pos }, vel: this.stuck ? { x: 0, y: 0, z: 0 } : { ...this.vel }, spin: this.spin, stuck: this.stuck };
  }
}

/** Registry-less factory (tests, or any caller that does not need cutting). Use CombatKit.shuriken in the game. */
export const createShuriken: ShurikenFactory = (ctx, spec) => new Shuriken(ctx.nextId(), spec);
