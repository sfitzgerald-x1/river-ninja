// Perception + stealth API: what enemies may know about the player, and the assassination geometry.
// Owned by the mechanics lead. Ninjas and the shogun both sense the player ONLY through these helpers,
// and player combat finds assassination targets ONLY through findAssassinationTarget(), so stealth rules
// live in one place.
import type { Actor, Awareness, Facing, SimContext } from '../../core/contract';
import { bodyBounds } from '../../core/physics';
import type { Vec2 } from '../../core/math';
import { clamp, lerp } from '../../core/math';
import { COMBAT, STEALTH } from './tuning';

/** Published by the player every step (PlayerActor.stealth()). */
export interface StealthProfile {
  /** Sneak held (crouched, slow, silent). */
  sneaking: boolean;
  /** Sneaking inside a 'grass' zone and not attacking: invisible beyond STEALTH.hiddenRevealRange. */
  hidden: boolean;
  /** Radius (px) inside which enemies hear the player this step; 0 = silent. */
  noiseRadius: number;
}

export const LOUD: Readonly<StealthProfile> = Object.freeze({ sneaking: false, hidden: false, noiseRadius: STEALTH.noiseRun });

/** Stealth profile of any actor: the player's own, or "plainly visible" for everything else. */
export function stealthOf(a: Actor): StealthProfile {
  const s = (a as Partial<{ stealth(): StealthProfile }>).stealth;
  return typeof s === 'function' ? s.call(a) : LOUD;
}

export interface VisionParams {
  /** Max sight distance (px) in the open. */
  range: number;
  /** Half-angle of the cone around facing, degrees. */
  halfAngle: number;
  /** Eye height above the feet. */
  eyeHeight: number;
}

export interface Sighting {
  /** Target is inside the cone, in range, with a clear line of sight and not hidden. */
  seen: boolean;
  dist: number;
  /** Effective range after shadow reduction (px). */
  range: number;
}

/** Points on the target a ray is cast to (head, chest, feet+4): seeing any one counts. */
function sightPoints(target: Actor): Vec2[] {
  const b = target.bounds();
  const x = b.x + b.w / 2;
  return [
    { x, y: b.y + 4 },
    { x, y: b.y + b.h / 2 },
    { x, y: b.y + b.h - 4 },
  ];
}

/**
 * Can `observer` (at `pos`, looking along `facing`) see `target` right now?
 * Rules: distance ≤ range (× STEALTH.shadowRangeMul when the target stands in a 'shadow' zone); target centre
 * inside the vision cone; an unobstructed ray to head, chest or feet; a `hidden` target is only seen within
 * STEALTH.hiddenRevealRange.
 */
export function canSee(ctx: SimContext, observer: { pos: Vec2; facing: Facing }, target: Actor, p: VisionParams): Sighting {
  const eye = { x: observer.pos.x, y: observer.pos.y - p.eyeHeight };
  const tb = target.bounds();
  const tc = { x: tb.x + tb.w / 2, y: tb.y + tb.h / 2 };
  const dx = tc.x - eye.x;
  const dy = tc.y - eye.y;
  const dist = Math.hypot(dx, dy);
  const st = stealthOf(target);
  let range = p.range;
  if (ctx.physics.inZone(tb, 'shadow')) range *= STEALTH.shadowRangeMul;
  if (st.hidden) range = Math.min(range, STEALTH.hiddenRevealRange);
  const out: Sighting = { seen: false, dist, range };
  if (!target.alive() || dist > range) return out;
  // cone test around facing (dist ≈ 0 always passes)
  if (dist > 1) {
    const cos = (dx * observer.facing) / dist;
    if (cos < Math.cos((p.halfAngle * Math.PI) / 180)) return out;
  }
  for (const pt of sightPoints(target)) {
    if (ctx.physics.lineOfSight(eye, pt)) {
      out.seen = true;
      break;
    }
  }
  return out;
}

/**
 * Detection-meter fill rate (per second) for a current sighting: 1/detectTimeNear at ≤ nearDist, falling
 * linearly to 1/detectTimeFar at max range; × STEALTH.sneakDetectMul against a sneaking target.
 * Meter reaches 1 → alert. Callers drain the meter themselves when `!seen`.
 */
export function detectionRate(
  s: Sighting,
  target: Actor,
  p: { detectTimeNear: number; detectTimeFar: number; detectNearDist: number },
): number {
  if (!s.seen) return 0;
  const t = clamp((s.dist - p.detectNearDist) / Math.max(1, s.range - p.detectNearDist), 0, 1);
  const time = lerp(p.detectTimeNear, p.detectTimeFar, t);
  return (stealthOf(target).sneaking ? STEALTH.sneakDetectMul : 1) / time;
}

/** Does `listener` hear `source` this step? (Noise radius only — walls do not block sound.) */
export function canHear(listenerPos: Vec2, source: Actor): boolean {
  const r = stealthOf(source).noiseRadius;
  if (r <= 0) return false;
  const b = source.bounds();
  return Math.hypot(b.x + b.w / 2 - listenerPos.x, b.y + b.h / 2 - listenerPos.y) <= r;
}

// ---------------------------------------------------------------------------
// Assassination
// ---------------------------------------------------------------------------
export type AssassinationKind = 'behind' | 'above';

/**
 * Pure geometry: is `attacker` positioned to assassinate `target`?
 *  - 'above' : attacker's feet COMBAT.assassinAboveMin..Max px above the target's head and within
 *    COMBAT.assassinAboveX horizontally (falling onto it or standing on a perch directly overhead).
 *  - 'behind': attacker on the side the target is NOT facing, its feet centre within COMBAT.assassinBehindRange
 *    of the target's near body edge, bodies overlapping vertically.
 * This ignores stealth state — use assassinationOpening() for the actual rule.
 */
export function assassinationGeometry(attacker: Actor, target: Actor): AssassinationKind | null {
  const tb = target.bounds();
  const ab = attacker.bounds();
  const dx = attacker.pos.x - target.pos.x;
  const headGap = tb.y - attacker.pos.y; // > 0: attacker's feet above the target's head
  if (Math.abs(dx) <= COMBAT.assassinAboveX && headGap >= COMBAT.assassinAboveMin && headGap <= COMBAT.assassinAboveMax) return 'above';
  const verticalOverlap = ab.y < tb.y + tb.h && ab.y + ab.h > tb.y;
  const behind = dx !== 0 && Math.sign(dx) === -target.facing;
  if (behind && verticalOverlap && Math.abs(dx) <= COMBAT.assassinBehindRange + tb.w / 2) return 'behind';
  return null;
}

/**
 * THE assassination rule (contract: "sneak … required for assassinations from the ground"):
 *  - 'above'  needs only the geometry — dropping onto a target or striking from a perch never requires sneak.
 *  - 'behind' additionally requires the attacker to be SNEAKING, read from its published stealth state
 *    (`stealthOf(attacker).sneaking`, i.e. the motor state at the end of the previous step — not raw input).
 *    Pressing sneak and attack on the same step therefore swipes; the player must already be in the sneak state.
 *    An airborne attacker is never sneaking, so in the air only 'above' qualifies.
 * Target awareness is NOT checked here (see canBeAssassinatedBy below).
 *
 * Enemies implement the contract method as:
 *     canBeAssassinatedBy(attacker) { return this.alive() && isUnawareForAssassination(this.awareness())
 *                                        && assassinationOpening(attacker, this) !== null; }
 */
export function assassinationOpening(attacker: Actor, target: Actor): AssassinationKind | null {
  const kind = assassinationGeometry(attacker, target);
  if (kind === 'behind' && !stealthOf(attacker).sneaking) return null;
  return kind;
}

export const isUnawareForAssassination = (a: Awareness): boolean => a === 'unaware' || a === 'suspicious';

export interface AssassinationTarget {
  target: Actor;
  kind: AssassinationKind;
}

/**
 * The best assassination target for `attacker` right now (nearest), or null. Requires, for each hostile actor:
 * its own canBeAssassinatedBy(attacker) (awareness), assassinationOpening() (geometry + sneak rule — enforced here
 * too, so a lax enemy implementation cannot bypass it), and a clear line between the two bodies.
 * Player combat calls this every step: non-null → HUD prompt 'Assassinate', and an attack press performs the
 * assassination instead of a swipe.
 */
export function findAssassinationTarget(ctx: SimContext, attacker: Actor): AssassinationTarget | null {
  let best: AssassinationTarget | null = null;
  let bestD = Infinity;
  const ab = attacker.bounds();
  const ac = { x: ab.x + ab.w / 2, y: ab.y + ab.h / 2 };
  for (const t of ctx.actors) {
    if (t === attacker || t.faction === attacker.faction || !t.alive() || !t.canBeAssassinatedBy?.(attacker)) continue;
    const kind = assassinationOpening(attacker, t);
    if (!kind) continue;
    const tb = t.bounds();
    const tc = { x: tb.x + tb.w / 2, y: tb.y + tb.h / 2 };
    if (!ctx.physics.lineOfSight(ac, tc)) continue;
    const d = Math.hypot(tc.x - ac.x, tc.y - ac.y);
    if (d < bestD) {
      bestD = d;
      best = { target: t, kind };
    }
  }
  return best;
}

/** Where the attacker's feet snap to for a 'behind' kill: just behind the target (MotorDirective.snapTo). */
export function assassinationSnap(target: Actor, bodyW: number): Vec2 {
  const tb = target.bounds();
  return { x: target.pos.x - target.facing * (tb.w / 2 + bodyW / 2 + 4), y: target.pos.y };
}

/** Convenience for tests / AI: feet-centred body box. */
export const boxAt = (pos: Vec2, w: number, h: number) => bodyBounds({ pos, w, h });
