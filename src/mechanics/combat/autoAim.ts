// THROW AUTO-TARGET (plan §11.9; user: "shurikens should auto lock on the nearest eligible enemy when within range"):
// ONE sticky pick state per player, kept every step while a throw is possible. The shuriken uses it today; the Fire
// ability's bolt reuses the same instance (a second projectile type, the same target choice).
import type { Actor, InputState, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { chestOf, pickThrowTarget, throwAim } from '../shared/targeting';
import { PHANTOM } from '../shared/tuning';

/** What the auto-target reads from the input: the camera ray. */
export type View = Pick<InputState, 'cameraPos' | 'aimDir'>;

export class AutoAim {
  /** The current pick (shared pickThrowTarget, sticky through `prev`), or null. */
  target: Actor | null = null;

  /** Re-pick from `origin` (the throwing hand / chest) with the camera `view`; the previous pick is the sticky candidate. */
  update(ctx: SimContext, player: Actor, origin: Vec3, view: View, eligible?: (a: Actor) => boolean): Actor | null {
    const scan = eligible ? { ...ctx, actors: ctx.actors.filter(eligible) } : ctx;
    const prev = this.target && this.target.alive() && scan.actors.includes(this.target) ? this.target : null;
    const pick = pickThrowTarget(scan, player, origin, view, prev);
    // an enemy the player cannot see (presence below PHANTOM.hittablePresence: mid-teleport, a feint) is never picked
    this.target = pick && (pick.view().presence ?? 1) < PHANTOM.hittablePresence ? null : pick;
    return this.target;
  }

  clear(): void {
    this.target = null;
  }

  /**
   * Who a throw from `origin` would go to now: the lock target (alive and in sight) first, then the auto pick, else
   * null (straight along the aim).
   */
  intended(ctx: SimContext, origin: Vec3, lock: Actor | null): Actor | null {
    if (lock && lock.alive() && ctx.physics.lineOfSight(origin, chestOf(lock))) return lock;
    return this.target && this.target.alive() ? this.target : null;
  }

  /** Unit throw direction from `origin` (shared throwAim: lock → auto → straight along the aim; moving targets are led). */
  direction(ctx: SimContext, origin: Vec3, view: View, lock: Actor | null): Vec3 {
    return throwAim(ctx, origin, view, lock && lock.alive() ? lock : null, this.target);
  }
}
