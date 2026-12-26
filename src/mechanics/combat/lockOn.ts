// Lock-on state (Q / middle mouse toggles). Owned by combat. Selection rules live in shared/targeting.ts (plan §1.3):
// keep while lockStillValid; drop after COMBAT.lockLoseSight s without line of sight; when the target dies, jump to the
// best target within COMBAT.lockRetargetRange, else unlock. Emits `lockOn` on every change.
import type { Actor, SimContext } from '../../core/contract';
import { dist3, type Vec3 } from '../../core/math';
import { hitCrossesEdge, standsBy } from '../shared/battle';
import { angleTo, chestOf, lockStillValid, lockVisible, pickLockTarget } from '../shared/targeting';
import { COMBAT, PHANTOM } from '../shared/tuning';

/** CharacterView.untargetable without the allocating view(): an actor that keeps the flag (the phantom's
 *  `untargetableNow()`, the same condition its view publishes) — a phased-out phantom is never aimed at, faced, offered
 *  or chosen; an actor without it is always targetable. */
export function untargetableNow(a: Actor): boolean {
  return (a as { untargetableNow?: () => boolean }).untargetableNow?.() === true;
}

const phantomClassOf = new WeakMap<Actor, boolean>();
/** by his class alone: a red ninja can lie in ambush too, and stays markable as ever */
function isPhantomActor(a: Actor): boolean {
  if (a.kind !== 'ninja') return false;
  let ph = phantomClassOf.get(a);
  if (ph === undefined) phantomClassOf.set(a, (ph = a.view().ninjaClass === 'phantom'));
  return ph;
}

/**
 * Un-agro white ninja (`class: 'phantom'` who has NOT yet gone alert / begun attacking the player: asleep in a hunt,
 * lying in ambush, or unaware/suspicious). Never given away by lock-on, auto-target, throw/Fire reticles, "Lock on"
 * hint, shuriken/Fire auto-aim, or the 2.2–5 m early approach prompt (Captain 7f9cfd40). Real hits still count, and
 * close-range assassination (<= 2.2 m / plunge) still works via `assassinationTargets`.
 */
export function hiddenPhantom(a: Actor): boolean {
  if (!isPhantomActor(a)) return false;
  const p = a as { inAmbush?: () => boolean; huntRole?: () => string; hunter?: boolean; awareness?: () => string };
  if (p.inAmbush?.() === true) return true;
  if (p.hunter && p.huntRole?.() === 'asleep') return true;
  const aw = p.awareness?.() ?? a.awareness();
  if (aw === 'alert' || aw === 'searching') return false;
  return a.view().telegraph === undefined;
}
/** An unwon battle's edge lies between them: it turns every blow of his at this one. One who STANDS BY is not meant: to lock
 *  on to him is the player's choice (the Lead, 39ca8838). (A level without battles: it answers on its first check.) */
const turned = (ctx: SimContext, self: Actor, a: Actor): boolean => hitCrossesEdge(ctx, a, self.id);
/**
 * THE LOCK-ELIGIBILITY RULE (one rule for acquisition, the Q switch, the retarget and its fallback): what main already
 * excluded — not alive, or SEEN below PHANTOM.hittablePresence (vanished, a feint) — plus UNTARGETABLE (a phased-out
 * phantom) and whoever is across a battle's edge (`turned`). NOT `noBodyContact`: a visible enemy whose collision is off (the Hollow Ronin's lock window, a vaulting
 * bandit) is lockable exactly as on main.
 * The NEW exclusions, untargetable and `turned`, are applied BEFORE the ranking (a phased-out phantom at the screen centre never hides
 * the next candidate); main's own exclusions stay where main applies them (the ranking skips the dead; an unseen
 * choice is refused after it), so every fight without a phased-out phantom or a battle locks byte for byte as on main.
 */
function lockableNow(a: Actor, ctx: SimContext, self: Actor): boolean {
  return !untargetableNow(a) && !hiddenPhantom(a) && !turned(ctx, self, a);
}

/** Surely farther than `reach` (m) from `from`? By the feet, with 3 m of room for chests that are not over them (as pickConeTarget).
 *  THE 3 m ARE AN ASSUMPTION: no body's measuring point (`chestOf`: the middle of its box) is farther than that sideways from its feet.
 *  Today it is 0 for every class but the archer, 0.8 m at most as she leans out over her cover (ARCHER_AI.lean.reach). A buried
 *  wraith's box is nowhere, but he is untargetable, and every search refuses him. A class that breaks it needs a bigger number here. */
export function beyond(from: Vec3, a: Actor, reach: number): boolean {
  return Math.abs(a.pos.x - from.x) > reach + 3 || Math.abs(a.pos.z - from.z) > reach + 3;
}

/** `ctx` itself when every actor passes `keep`, else a reused context whose actors are only those that do — so a ranking
 *  over the actors (the shared pickers) never meets an excluded one: it is FILTERED BEFORE RANKING, not after (no
 *  allocation unless something is excluded; the context and its list are reused). */
export class ActorFilter {
  private readonly buf: Actor[] = [];
  private readonly scan = {} as SimContext;
  constructor(private readonly keep: (a: Actor, ctx: SimContext, self: Actor) => boolean) {}
  /** `self`: the one who aims. `reach` (m, chest to chest): how far the picker that gets the list looks. Whoever is farther is
   *  no answer of its anyway and is left out unasked: `keep` tests battles' edges, and most of the map is far away. */
  of(ctx: SimContext, self: Actor, reach: number): SimContext {
    let all = true;
    for (const a of ctx.actors)
      if (beyond(self.pos, a, reach) || !this.keep(a, ctx, self)) {
        all = false;
        break;
      }
    if (all) return ctx;
    this.buf.length = 0;
    for (const a of ctx.actors) if (!beyond(self.pos, a, reach) && this.keep(a, ctx, self)) this.buf.push(a);
    Object.assign(this.scan, ctx);
    (this.scan as { actors: Actor[] }).actors = this.buf;
    return this.scan;
  }
}
/** Every actor but the untargetable ones and those across a battle's edge (the soft pick, the assassination opening, …). */
export const targetables = new ActorFilter(lockableNow);
/** Close-range assassination targets (<= 2.2 m / plunge): excludes untargetable & battle-edge, but STILL allows
 *  assassinating an un-agro white ninja spotted by eye (never used for locks, reticles, or the 2.2–5 m prompt). */
export const assassinationTargets = new ActorFilter((a, ctx, self) => !untargetableNow(a) && !turned(ctx, self, a));
/** Active targetables only (excluding `standsBy` waiters): used by `AUTO.on = false` soft cone and kill auto-retarget. */
export const activeTargetables = new ActorFilter((a, ctx, self) => lockableNow(a, ctx, self) && !standsBy(ctx.physics, a));

/** Q while locked switches only to a target at least this much nearer the screen centre (plan §1.3). */
export const LOCK_SWITCH_MARGIN = (5 * Math.PI) / 180;

export class LockOn {
  target: Actor | null = null;
  /** The candidates a lock may rank: targetable and bodied (filtered BEFORE the ranking — a phased-out phantom at the
   *  screen centre never hides the next valid candidate). */
  private readonly lockables = new ActorFilter(lockableNow);
  /** Automatic retarget on kill prefers active enemies over one who stands by (the Lead, 8a923a08). */
  private readonly activeLockables = new ActorFilter((a, ctx, self) => lockableNow(a, ctx, self) && !standsBy(ctx.physics, a));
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

  /** Best replacement when the locked target dies: the screen-centre pick if it is close, else the nearest visible hostile.
   *  In a heart battle, automatic retarget prefers active enemies over one who stands by (only moving to a waiter if nobody
   *  else is within lockRetargetRange; manual Q press and switch remain unchanged — the Lead, 8a923a08). */
  private retarget(ctx: SimContext, self: Actor, dead: Actor): Actor | null {
    const origin = chestOf(self);
    const findFrom = (filter: ActorFilter, skipWaiters: boolean): Actor | null => {
      const pick = seenOrNull(pickLockTarget(filter.of(ctx, self, COMBAT.lockRange), self, ctx.input, dead));
      if (pick && dist3(chestOf(pick), origin) <= COMBAT.lockRetargetRange) return pick;
      let best: Actor | null = null;
      let bestD: number = COMBAT.lockRetargetRange;
      for (const a of ctx.actors) {
        if (a === self || a === dead || a.faction === self.faction || !a.alive() || !lockableNow(a, ctx, self) || (skipWaiters && standsBy(ctx.physics, a)) || !seen(a)) continue; // (the same rule as the pick)
        const d = dist3(chestOf(a), origin);
        if (d <= bestD && lockVisible(ctx, self, a)) {
          bestD = d;
          best = a;
        }
      }
      return best;
    };
    if (!ctx.level.battles) return findFrom(this.lockables, false);
    return findFrom(this.activeLockables, true) ?? findFrom(this.lockables, false);
  }

  /**
   * Q while locked: the candidate nearest the screen centre when it is clearly (≥ LOCK_SWITCH_MARGIN) nearer the centre
   * than the current target, else null (Q releases). The 'switchTarget' cue uses this very predicate.
   */
  switchCandidate(ctx: SimContext, self: Actor): Actor | null {
    const cur = this.target;
    if (!cur) return null;
    const alt = seenOrNull(pickLockTarget(this.lockables.of(ctx, self, COMBAT.lockRange), self, ctx.input, cur));
    const centre = (a: Actor) => angleTo(ctx.input.cameraPos, ctx.input.aimDir, a === cur && this.heldPoint ? this.heldPoint : chestOf(a));
    return alt && centre(alt) <= centre(cur) - LOCK_SWITCH_MARGIN + 1e-9 ? alt : null;
  }

  /** While the target is unseen, the point combat aims at it (its chest when last seen): Q's switch rule measures the
   *  current target from here too, so where the hidden body moves changes nothing. */
  heldPoint: Vec3 | null = null;

  /** The HURT path (the Player calls combat's tickClocks instead of update while he is in hitstun): only the lock's
   *  validity — a target that turned untargetable, or that a battle's edge now protects (he was knocked over it), is
   *  let go here too (no press is read). Returns whether it changed. */
  releaseUntargetable(ctx: SimContext, self: Actor): boolean {
    const t = this.target;
    if (!t) return false;
    if (turned(ctx, self, t)) {
      this.set(ctx, null);
      return true;
    }
    if (!t.view().untargetable && !hiddenPhantom(t)) return false;
    this.set(ctx, this.retarget(ctx, self, t));
    return true;
  }

  /** `hold`: the target is unseen (presence below PHANTOM.hittablePresence: a teleport, a feint) — the lock is KEPT and
   *  neither its range nor its loss-of-sight timer runs (a teleport never breaks it by distance). */
  update(ctx: SimContext, self: Actor, hold = false): void {
    // an unlock decided outside update() (death / respawn) goes out first, even if Q relocks on this same step
    if (this.pendingEvent && !this.target) this.set(ctx, null);
    if (ctx.input.pressed.lock) {
      const cur = this.target;
      if (!cur) this.set(ctx, seenOrNull(pickLockTarget(this.lockables.of(ctx, self, COMBAT.lockRange), self, ctx.input)));
      else this.set(ctx, this.switchCandidate(ctx, self)); // a clearly nearer candidate, else release
      return;
    }
    const t = this.target;
    if (!t) return;
    // A BATTLE'S EDGE lies between them now: the lock lets go, and takes nobody else
    if (turned(ctx, self, t)) {
      this.set(ctx, null);
      return;
    }
    // UNTARGETABLE (CharacterView.untargetable: a phantom phased out with no possible strike — alive, counted, back only
    // by an ordinary marked arrival): the lock lets go in this very update — the best other lockable enemy, else none.
    // (An ordinary vanish — an attack portal, a teleport — is NOT this: the lock still holds through it, below.)
    if (t.view().untargetable || hiddenPhantom(t)) {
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
