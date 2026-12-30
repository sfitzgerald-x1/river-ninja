// THROW AUTO-TARGET (plan §11.9; T1, user: "shuriken and fireball should auto lock on the enemy in your line of sight
// with some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy
// instead"): the shared two-tier pickThrowTarget — ONE sticky pick and ONE range (COMBAT.throwAutoRange) for the
// shuriken AND Fire (T1.1 ruling: E and R on one step go to the same enemy, and the mark is that enemy), kept every
// step either weapon could fire. Allocation-free per step: the eligibility filter fills a reused actor list inside a
// reused context object.
import type { Actor, InputState, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { chestOf, isStairGuard, pickThrowTarget, throwAim } from '../shared/targeting';
import { COMBAT, PHANTOM } from '../shared/tuning';
import { beyond } from './lockOn';

/** What the auto-target reads from the input: the camera ray. */
export type View = Pick<InputState, 'cameraPos' | 'aimDir'>;

export class AutoAim {
  /** The current pick (shared pickThrowTarget, sticky through `prev`), or null. */
  target: Actor | null = null;
  /** (reused every step: the filtered actor list and the context that carries it) */
  private readonly buf: Actor[] = [];
  private readonly scan = {} as SimContext;

  /** @param range the weapon's reach from the chest (the shuriken's by default). */
  constructor(readonly range: number = COMBAT.throwAutoRange) {}

  /** Re-pick from `origin` (the throwing hand / chest) with the camera `view`; the previous pick is the sticky candidate. */
  update(ctx: SimContext, player: Actor, origin: Vec3, view: View, eligible?: (a: Actor) => boolean): Actor | null {
    let scan = ctx;
    if (eligible) {
      this.buf.length = 0;
      // (who is out of range is no candidate of the pick below: left out before `eligible`, which tests battles' edges)
      for (const a of ctx.actors) if (!beyond(origin, a, this.range) && eligible(a)) this.buf.push(a);
      Object.assign(this.scan, ctx);
      (this.scan as { actors: Actor[] }).actors = this.buf;
      scan = this.scan;
    }
    const prev = this.target && this.target.alive() && scan.actors.includes(this.target) ? this.target : null;
    const pick = pickThrowTarget(scan, player, origin, view, prev, this.range);
    // an enemy the player cannot see (presence below PHANTOM.hittablePresence: mid-teleport, a feint) is never picked —
    // with an eligibility filter the prefilter already guarantees it (no second check, no view() call)
    this.target = pick && !eligible && (pick.view().presence ?? 1) < PHANTOM.hittablePresence ? null : pick;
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
    if (lock && lock.alive() && ctx.physics.lineOfSight(origin, chestOf(lock), isStairGuard)) return lock;
    return this.target && this.target.alive() ? this.target : null;
  }

  /** Unit throw direction from `origin` (shared throwAim: lock → auto → straight along the aim; moving targets are led). */
  direction(ctx: SimContext, origin: Vec3, view: View, lock: Actor | null): Vec3 {
    return throwAim(ctx, origin, view, lock && lock.alive() ? lock : null, this.target);
  }
}
