// STRUCK BY A STAR, HE MOVES (docs/mechanics/star-guard.md): the first shuriken of the player's lands, then for STAR.guard s every further one that
// finds him free is evaded. The one hook is deliverHit (damage.ts). HOW A CLASS TAKES THE RULE:
//  1. `readonly starGuard = makeStarGuard('<class>')` on the actor. A class without it is step for step as before. Bosses never take it.
//  2. `starBusy(ctx)`: true from the first step of his own warning to the end of that attack's recovery, and while staggered, down, getting
//     up, launched or airborne. NOT in a star's own flinch, or in a mere cooldown. (The 0.5 s after a cut of the sword are added here.)
//     Nor in a stagger or a fall that a star caused, where no further star lands: answer 'star'. Nor in the rise a star woke him into, where
//     one more does: answer 'rise'. The rest only spark on him, he does not move, until he is free and evades; the count is kept here. A hit
//     that is not the player's star ends such a state (from then on the answer is true, or false).
//  3. `evadeStar(ctx, star)`: `star.landed` = one has just struck him: remember it, begin to move within STAR.react s once the flinch is over,
//     return null. Otherwise he evades NOW: turn to `star.from` as after a hit (`notice`), start the move, return its kind and its length in s
//     (STAR.evade at most). `star.near`: answer in place, do not leave the sword's reach. WHERE THE MOVE MAY NOT GO: over a battle's edge or out of
//     his own box, into a keep-out, off a drop deeper than 1.5 m, into water deeper than he wades, through anything solid. If his only way is one
//     of those, he has no room: he answers in place.
//  4. In update, while his evasion runs: no attack begun, no turn or token asked for, none he holds given up. An applied hit ends the evasion.
//     An evasion never cancels, delays or shortens a warning he has already begun: then he is busy (2), and the star lands.
//  5. `clearStarGuard(this.starGuard)` on his death, on `retire`, on a reset and on the player's respawn.
//  6. In view(): `const starEvade = starEvadeView(this.starGuard, now)`, set on the view only when there is one.
import type { Actor, CharacterView, HitKind, SimContext } from '../../core/contract';
import { boxCenter, clamp, dist3, yawOf, type Vec3 } from '../../core/math';
import type { MechanicsHitInfo } from './damage';
import type { EnemyActor } from './enemy';
import { STAR } from './tuning';

export type StarKind = NonNullable<CharacterView['starEvade']>['kind'];

/** What a class answers to a star it evades: its way, and how long that lasts (s). */
export interface StarEvasion {
  kind: StarKind;
  time: number;
}

/** A star that has struck him (`landed`) or that he is to evade now. */
export interface StarThrow {
  /** Where it was let go from (world); without that knowledge, where the player stands. */
  from: Vec3;
  /** The yaw from him toward that place: the direction the star came from. */
  fromYaw: number;
  /** Thrown from within STAR.near m: he answers in place. */
  near: boolean;
  landed: boolean;
  hit: MechanicsHitInfo;
}

/** One enemy's state under the rule. The shared part makes and changes it, the class holds it. */
export interface StarGuard {
  /** (for the tests' switch STAR_RULE_OFF) */
  readonly cls: string;
  /** On guard until this sim time. */
  until: number;
  /** When the player's sword last hit him. */
  swordAt: number;
  /** In the rise a star woke him into: the one more star that may land has landed. */
  extra: boolean;
  /** Stars evaded so far. Never set back: the drawing restarts whenever it changes. */
  n: number;
  /** The last evasion, a new object for each evaded star; null once a hit or a reset has ended it. */
  last: { n: number; kind: StarKind; fromYaw: number; at: number; time: number } | null;
}

export const makeStarGuard = (cls: string): StarGuard => ({ cls, until: -Infinity, swordAt: -Infinity, extra: false, n: 0, last: null });

export function clearStarGuard(g: StarGuard): void {
  g.until = -Infinity;
  g.swordAt = -Infinity;
  g.extra = false;
  g.last = null;
}

/** FOR TESTS ONLY: the classes (makeStarGuard's name) for which the rule is off. */
export const STAR_RULE_OFF = new Set<string>();

const EPS = 1e-6; // s: sums of 1/60 against the round numbers of the table
type Ruled = EnemyActor & Required<Pick<EnemyActor, 'starGuard' | 'starBusy' | 'evadeStar'>>;

/** The target as one who has taken the rule, else null. */
export function underStarRule(target: Actor): Ruled | null {
  const e = target as Partial<Ruled>;
  return e.starGuard && e.starBusy && e.evadeStar && !STAR_RULE_OFF.has(e.starGuard.cls) ? (target as Ruled) : null;
}

/** The player's blade, whatever the stroke (combat's own list, and the finisher, which may land as an ordinary cut). */
export const SWORD: ReadonlySet<HitKind> = new Set<HitKind>(['swipe', 'spin', 'heavy', 'launcher', 'sprintSlash', 'legSweep', 'drop', 'finisher']);
const byPlayer = (ctx: SimContext, hit: MechanicsHitInfo): boolean => !!ctx.player && hit.attackerId === ctx.player.id;
/** (An Ink Fire bolt is thrown too, but it is of kind 'fire'; an enemy's star is 'enemyShuriken'.) */
const isHisStar = (ctx: SimContext, hit: MechanicsHitInfo): boolean => hit.kind === 'shuriken' && byPlayer(ctx, hit);

/** Is he on guard now? (He may still be busy.) */
export const onStarGuard = (g: StarGuard, now: number): boolean => now < g.until - EPS;

function starThrow(ctx: SimContext, him: Actor, hit: MechanicsHitInfo, landed: boolean): StarThrow {
  const from = hit.thrownFrom ? { ...hit.thrownFrom } : boxCenter(ctx.player!.bounds());
  const d = { x: from.x - him.pos.x, y: 0, z: from.z - him.pos.z };
  const k = hit.knockback;
  // (thrown from straight above him: the star's own way says where it came from)
  const fromYaw = Math.hypot(d.x, d.z) > 1e-3 ? yawOf(d) : Math.hypot(k.x, k.z) > 1e-6 ? yawOf({ x: -k.x, y: 0, z: -k.z }) : him.yaw;
  // (in three dimensions: a man on a tower is out of the sword's reach of one at its foot)
  return { from, fromYaw, near: dist3(from, boxCenter(him.bounds())) <= STAR.near, landed, hit };
}

/** deliverHit asks before the hit is given: is this a star he evades? If so he is already evading it, and the hit must not reach him; the answer is his way of
 *  it. (Or one too many in a state a star caused: it only sparks, 'guard'.) Null: it is none, the hit is given. */
export function evadesStar(ctx: SimContext, him: Ruled, hit: MechanicsHitInfo): StarKind | null {
  const g = him.starGuard;
  if (!isHisStar(ctx, hit) || !him.alive()) return null;
  if (him.turnsStar?.(ctx, starThrow(ctx, him, hit, false))) return 'guard'; // (no evasion: it begins no 3 s and counts none)
  if (!onStarGuard(g, ctx.time)) {
    g.extra = false; // (the first star, it lands: if he rises from it, one more may)
    return null;
  }
  if (ctx.time - g.swordAt <= STAR.afterSword + EPS) return null;
  const busy = him.starBusy(ctx);
  if (busy === 'star' || (busy === 'rise' && g.extra)) {
    g.until = ctx.time + STAR.guard;
    return 'guard'; // (it only sparks: he is in no state to move, and `n` counts evasions)
  }
  if (busy) {
    g.extra = busy === 'rise'; // (this one lands; in a state of his own making, or the sword's, every one does)
    return null;
  }
  g.extra = false;
  const star = starThrow(ctx, him, hit, false);
  const how: StarEvasion = him.evadeStar(ctx, star) ?? { kind: 'guard', time: STAR.evade };
  g.until = ctx.time + STAR.guard;
  g.last = { n: ++g.n, kind: how.kind, fromYaw: star.fromYaw, at: ctx.time, time: clamp(how.time, 1e-3, STAR.evade) };
  return how.kind;
}

/** deliverHit tells him of a star of the player's that was turned, by whichever rule, once: is it time to tell the player to use his sword? */
export const starWasted = (ctx: SimContext, him: Ruled, hit: MechanicsHitInfo): boolean => isHisStar(ctx, hit) && !!him.starWasted?.();

/** deliverHit tells after a hit he took and survived. */
export function struckUnderStarRule(ctx: SimContext, him: Ruled, hit: MechanicsHitInfo): void {
  const g = him.starGuard;
  g.last = null; // (struck, he is no longer evading)
  if (!byPlayer(ctx, hit)) return;
  if (SWORD.has(hit.kind)) g.swordAt = ctx.time;
  if (!isHisStar(ctx, hit)) return;
  g.until = ctx.time + STAR.guard;
  him.evadeStar(ctx, starThrow(ctx, him, hit, true));
}

/** The contract's CharacterView.starEvade at sim time `now`; undefined when no reaction is running. */
export function starEvadeView(g: StarGuard, now: number): CharacterView['starEvade'] {
  const e = g.last;
  if (!e || now - e.at > e.time + EPS) return undefined;
  return { n: e.n, kind: e.kind, fromYaw: e.fromYaw, t: clamp((now - e.at) / e.time, 0, 1) };
}
