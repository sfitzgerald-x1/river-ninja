// Lock-on state (Q / middle mouse toggles). Owned by combat. Selection rules live in shared/targeting.ts (plan §1.3):
// keep while lockStillValid; drop after COMBAT.lockLoseSight s without line of sight; when the target dies, jump to the
// best target within COMBAT.lockRetargetRange, else unlock. Emits `lockOn` on every change.
import type { Actor, SimContext } from '../../core/contract';
import { dist3 } from '../../core/math';
import { angleTo, chestOf, lockStillValid, lockVisible, pickLockTarget } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';

/** Q while locked switches only to a target at least this much nearer the screen centre (plan §1.3). */
export const LOCK_SWITCH_MARGIN = (5 * Math.PI) / 180;

export class LockOn {
  target: Actor | null = null;
  private unseen = 0;
  /** A change made outside update() (drop on death / respawn) still owes its `lockOn` event. */
  private pendingEvent = false;

  /** Drop the lock without a context (interrupt); the `lockOn { null }` event goes out on the next update. */
  drop(): void {
    if (this.target) this.pendingEvent = true;
    this.target = null;
    this.unseen = 0;
  }

  private set(ctx: SimContext, t: Actor | null): void {
    if (t === this.target && !this.pendingEvent) return;
    this.target = t;
    this.unseen = 0;
    this.pendingEvent = false;
    ctx.events.emit('lockOn', { targetId: t ? t.id : null });
  }

  /** Best replacement when the locked target dies: the screen-centre pick if it is close, else the nearest visible hostile. */
  private retarget(ctx: SimContext, self: Actor, dead: Actor): Actor | null {
    const origin = chestOf(self);
    const pick = pickLockTarget(ctx, self, ctx.input, dead);
    if (pick && dist3(chestOf(pick), origin) <= COMBAT.lockRetargetRange) return pick;
    let best: Actor | null = null;
    let bestD: number = COMBAT.lockRetargetRange;
    for (const a of ctx.actors) {
      if (a === self || a === dead || a.faction === self.faction || !a.alive()) continue;
      const d = dist3(chestOf(a), origin);
      if (d <= bestD && lockVisible(ctx, self, a)) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  /**
   * Q while locked: the candidate nearest the screen centre when it is clearly (≥ LOCK_SWITCH_MARGIN) nearer the centre
   * than the current target, else null (Q releases). The 'switchTarget' cue uses this very predicate.
   */
  switchCandidate(ctx: SimContext, self: Actor): Actor | null {
    const cur = this.target;
    if (!cur) return null;
    const alt = pickLockTarget(ctx, self, ctx.input, cur);
    const centre = (a: Actor) => angleTo(ctx.input.cameraPos, ctx.input.aimDir, chestOf(a));
    return alt && centre(alt) <= centre(cur) - LOCK_SWITCH_MARGIN + 1e-9 ? alt : null;
  }

  /** `hold`: the target is unseen (presence below PHANTOM.hittablePresence: a teleport, a feint) — the lock is KEPT and
   *  neither its range nor its loss-of-sight timer runs (a teleport never breaks it by distance). */
  update(ctx: SimContext, self: Actor, hold = false): void {
    // an unlock decided outside update() (death / respawn) goes out first, even if Q relocks on this same step
    if (this.pendingEvent && !this.target) this.set(ctx, null);
    if (ctx.input.pressed.lock) {
      const cur = this.target;
      if (!cur) this.set(ctx, pickLockTarget(ctx, self, ctx.input));
      else this.set(ctx, this.switchCandidate(ctx, self)); // a clearly nearer candidate, else release
      return;
    }
    const t = this.target;
    if (!t) return;
    // dead, or removed from the world (despawned without dying): the target is lost
    if (!t.alive() || !ctx.actors.includes(t)) {
      this.set(ctx, this.retarget(ctx, self, t));
      return;
    }
    if (hold) return;
    if (!lockStillValid(self, t)) {
      this.set(ctx, null);
      return;
    }
    if (lockVisible(ctx, self, t)) this.unseen = 0;
    else {
      this.unseen += ctx.dt;
      if (this.unseen >= COMBAT.lockLoseSight) this.set(ctx, null);
    }
  }
}
