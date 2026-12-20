// Lock-on state (Q / middle mouse toggles). Owned by combat. Selection rules live in shared/targeting.ts (plan §1.3):
// keep while lockStillValid; drop after COMBAT.lockLoseSight s without line of sight; when the target dies, jump to the
// best target within COMBAT.lockRetargetRange, else unlock. Emits `lockOn` on every change.
import type { Actor, SimContext } from '../../core/contract';
import { dist3, type Vec3 } from '../../core/math';
import { angleTo, chestOf, lockStillValid, lockVisible, pickLockTarget } from '../shared/targeting';
import { COMBAT, PHANTOM } from '../shared/tuning';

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
    const pick = seenOrNull(pickLockTarget(ctx, self, ctx.input, dead));
    if (pick && dist3(chestOf(pick), origin) <= COMBAT.lockRetargetRange) return pick;
    let best: Actor | null = null;
    let bestD: number = COMBAT.lockRetargetRange;
    for (const a of ctx.actors) {
      if (a === self || a === dead || a.faction === self.faction || !a.alive() || !seen(a)) continue;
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
    const alt = seenOrNull(pickLockTarget(ctx, self, ctx.input, cur));
    const centre = (a: Actor) => angleTo(ctx.input.cameraPos, ctx.input.aimDir, a === cur && this.heldPoint ? this.heldPoint : chestOf(a));
    return alt && centre(alt) <= centre(cur) - LOCK_SWITCH_MARGIN + 1e-9 ? alt : null;
  }

  /** While the target is unseen, the point combat aims at it (its chest when last seen): Q's switch rule measures the
   *  current target from here too, so where the hidden body moves changes nothing. */
  heldPoint: Vec3 | null = null;

  /** `hold`: the target is unseen (presence below PHANTOM.hittablePresence: a teleport, a feint) — the lock is KEPT and
   *  neither its range nor its loss-of-sight timer runs (a teleport never breaks it by distance). */
  update(ctx: SimContext, self: Actor, hold = false): void {
    // an unlock decided outside update() (death / respawn) goes out first, even if Q relocks on this same step
    if (this.pendingEvent && !this.target) this.set(ctx, null);
    if (ctx.input.pressed.lock) {
      const cur = this.target;
      if (!cur) this.set(ctx, seenOrNull(pickLockTarget(ctx, self, ctx.input)));
      else this.set(ctx, this.switchCandidate(ctx, self)); // a clearly nearer candidate, else release
      return;
    }
    const t = this.target;
    if (!t) return;
    // UNTARGETABLE (CharacterView.untargetable: a phantom phased out with no possible strike — alive, counted, back only
    // by an ordinary marked arrival): the lock lets go in this very update — the best other lockable enemy, else none.
    // (An ordinary vanish — an attack portal, a teleport — is NOT this: the lock still holds through it, below.)
    if (t.view().untargetable) {
      this.set(ctx, this.retarget(ctx, self, t));
      return;
    }
    // unseen but still there (a phantom's teleport: alive() is false while it is vanished, its HP is not): the lock holds
    if (hold && hiddenButAlive(ctx, t)) return;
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

/**
 * The target is UNSEEN but still there: in the sim, not dead (HP > 0, not 'dead' / 'assassinated'), with its view's
 * presence below PHANTOM.hittablePresence (a phantom mid-teleport — whose alive() is false while vanished — or a feint).
 */
export function hiddenButAlive(ctx: SimContext, t: Actor): boolean {
  if (!ctx.actors.includes(t)) return false;
  const v = t.view();
  if (v.anim === 'dead' || v.anim === 'assassinated') return false;
  const hp = (t as { hp?: () => number }).hp?.();
  if (hp !== undefined && hp <= 0) return false;
  return (v.presence ?? 1) < PHANTOM.hittablePresence;
}

/** Visible enough to be locked (presence ≥ PHANTOM.hittablePresence) and not untargetable: a bodyless / vanished /
 *  phased-out enemy is never a NEW lock, a switch or a retarget (an existing lock still survives an ordinary vanish). */
const seen = (a: Actor): boolean => {
  const v = a.view();
  return (v.presence ?? 1) >= PHANTOM.hittablePresence && !v.untargetable;
};
const seenOrNull = (a: Actor | null): Actor | null => (a && seen(a) ? a : null);
