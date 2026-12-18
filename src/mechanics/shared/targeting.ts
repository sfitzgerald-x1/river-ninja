// Targeting (3D): lock-on selection by screen-centre angle, soft melee targeting, and shuriken aim.
// Owned by the mechanics lead. Pure functions — player combat owns the lock STATE (which target, timers), emits the
// `lockOn` event when it changes, reports CombatHud.lockOn / MotorDirective.targetId, and sends MotorDirective.faceYaw
// so the motor strafes around the target.
import type { Actor, InputState, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { boxCenter, dot3, len3, norm3, sub3, yawOf } from '../../core/math';
import { COMBAT } from './tuning';

/** Chest point of an actor: where reticles, shurikens and sight lines aim (60 % of the body height). */
export function chestOf(a: Actor): Vec3 {
  const b = a.bounds();
  return { x: (b.min.x + b.max.x) / 2, y: b.min.y + (b.max.y - b.min.y) * 0.6, z: (b.min.z + b.max.z) / 2 };
}

/** Angle (radians) between unit direction `dir` and the direction from `from` to `to`. */
export function angleTo(from: Vec3, dir: Vec3, to: Vec3): number {
  const d = sub3(to, from);
  const l = len3(d);
  if (l < 1e-6) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot3(d, dir) / l)));
}

type View = Pick<InputState, 'cameraPos' | 'aimDir'>;

/**
 * LOCK-ON candidate (Q / middle mouse): the living hostile nearest the SCREEN CENTRE — smallest angle between the
 * camera's view direction and the ray camera → target chest — among those within COMBAT.lockRange of the player,
 * within COMBAT.lockMaxAngle of the view direction, and visible from the player's chest. `exclude` skips the
 * current target (for switching). Returns null when nothing qualifies.
 */
export function pickLockTarget(ctx: SimContext, player: Actor, view: View, exclude: Actor | null = null): Actor | null {
  const origin = chestOf(player);
  let best: Actor | null = null;
  let bestAngle = Infinity;
  let bestDist = Infinity;
  for (const a of ctx.actors) {
    if (a === player || a === exclude || a.faction === player.faction || !a.alive()) continue;
    const chest = chestOf(a);
    const dist = len3(sub3(chest, origin));
    if (dist > COMBAT.lockRange) continue;
    const ang = angleTo(view.cameraPos, view.aimDir, chest);
    if (ang > COMBAT.lockMaxAngle) continue;
    if (!ctx.physics.lineOfSight(origin, chest)) continue;
    // strictly by angle; distance only separates genuinely equal angles (never trades angle for nearness)
    if (ang < bestAngle - 1e-9 || (Math.abs(ang - bestAngle) <= 1e-9 && dist < bestDist)) {
      bestAngle = ang;
      bestDist = dist;
      best = a;
    }
  }
  return best;
}

/**
 * Should an existing lock be kept this step? False when the target died or is beyond COMBAT.lockBreakRange.
 * Line of sight is the caller's timer: drop the lock after COMBAT.lockLoseSight seconds of `!lockVisible(...)`.
 */
export function lockStillValid(player: Actor, target: Actor): boolean {
  return target.alive() && len3(sub3(chestOf(target), chestOf(player))) <= COMBAT.lockBreakRange;
}
export const lockVisible = (ctx: SimContext, player: Actor, target: Actor): boolean => ctx.physics.lineOfSight(chestOf(player), chestOf(target));

/**
 * SOFT TARGET for a melee attack when nothing is locked: the living hostile within `range` (chest to chest) and
 * within `halfAngle` of the horizontal direction `wantDir` (move input if any, else camera forward) that is best
 * aligned and nearest, with a clear path. The swipe snaps its yaw to it and its step stops at COMBAT.strikeDistance.
 */
export function pickSoftTarget(ctx: SimContext, attacker: Actor, wantDir: Vec3, range: number = COMBAT.softRange, halfAngle: number = COMBAT.softHalfAngle): Actor | null {
  const origin = chestOf(attacker);
  const w = norm3({ x: wantDir.x, y: 0, z: wantDir.z });
  let best: Actor | null = null;
  let bestScore = Infinity;
  for (const a of ctx.actors) {
    if (a === attacker || a.faction === attacker.faction || !a.alive()) continue;
    const chest = chestOf(a);
    const dx = chest.x - origin.x;
    const dz = chest.z - origin.z;
    const flat = Math.hypot(dx, dz);
    if (flat > range + 1e-9 || Math.abs(chest.y - origin.y) > 2.5) continue; // inclusive boundary, stable across world positions
    const ang = flat < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * w.x + dz * w.z) / flat)));
    if (ang > halfAngle) continue;
    if (!ctx.physics.lineOfSight(origin, chest)) continue;
    const score = ang / halfAngle + flat / range;
    if (score < bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Yaw that faces `target` from `from` (horizontal). */
export const yawToward = (from: Vec3, target: Vec3): number => yawOf({ x: target.x - from.x, y: 0, z: target.z - from.z });

/**
 * Forward speed for a swipe step that must not run through its target: at most `step`, and no more than what covers
 * the gap down to COMBAT.strikeDistance (surface to surface) in `time` seconds. 0 when already inside it.
 */
export function stepTowardTarget(attacker: Actor, target: Actor, step: number, time: number): number {
  const ab = attacker.bounds();
  const tb = target.bounds();
  const gap = Math.hypot(target.pos.x - attacker.pos.x, target.pos.z - attacker.pos.z) - (ab.max.x - ab.min.x) / 2 - (tb.max.x - tb.min.x) / 2;
  return Math.max(0, Math.min(step, (gap - COMBAT.strikeDistance) / Math.max(time, 1e-3)));
}

/**
 * The world point under the screen centre: the first solid / terrain hit along the camera ray within COMBAT.aimRange,
 * else the far end of the ray. Starts the ray past the player so the camera never aims at his own back.
 */
export function aimPoint(ctx: SimContext, view: View, playerChest: Vec3): Vec3 {
  const along = Math.max(0, dot3(sub3(playerChest, view.cameraPos), view.aimDir));
  const start = { x: view.cameraPos.x + view.aimDir.x * along, y: view.cameraPos.y + view.aimDir.y * along, z: view.cameraPos.z + view.aimDir.z * along };
  const end = { x: view.cameraPos.x + view.aimDir.x * COMBAT.aimRange, y: view.cameraPos.y + view.aimDir.y * COMBAT.aimRange, z: view.cameraPos.z + view.aimDir.z * COMBAT.aimRange };
  const hit = ctx.physics.raycast(start, end);
  return hit ? hit.point : end;
}

/**
 * Unit direction for a thrown shuriken leaving `origin` (the player's chest):
 *   1. a lock-on target → its chest;
 *   2. else a living hostile within COMBAT.aimAssistAngle of the camera ray (and visible) → its chest (aim assist);
 *   3. else the point under the screen centre (aimPoint).
 */
export function throwDirection(ctx: SimContext, player: Actor, origin: Vec3, view: View, lockTarget: Actor | null): Vec3 {
  let goal: Vec3 | null = lockTarget && lockTarget.alive() ? chestOf(lockTarget) : null;
  if (!goal) {
    let bestAng: number = COMBAT.aimAssistAngle;
    for (const a of ctx.actors) {
      if (a === player || a.faction === player.faction || !a.alive()) continue;
      const chest = chestOf(a);
      if (len3(sub3(chest, origin)) > COMBAT.aimRange) continue;
      const ang = angleTo(view.cameraPos, view.aimDir, chest);
      if (ang <= bestAng && ctx.physics.lineOfSight(origin, chest)) {
        bestAng = ang;
        goal = chest;
      }
    }
  }
  if (!goal) goal = aimPoint(ctx, view, origin);
  const d = norm3(sub3(goal, origin));
  return d.x === 0 && d.y === 0 && d.z === 0 ? { ...view.aimDir } : d;
}

/** Has this actor not noticed the player? (enemies publish awareness(); anything else — dummies, turrets — counts as aware) */
function isOblivious(a: Actor): boolean {
  const aw = (a as { awareness?: () => string }).awareness;
  if (typeof aw !== 'function') return false;
  const v = aw.call(a);
  return v === 'unaware' || v === 'suspicious';
}

/**
 * AUTO-TARGET for a throw or a Fire bolt with no lock-on (user: "shuriken and fireball should auto lock on the enemy in
 * your line of sight with some margin of error, if no good candidate is found, it should then auto lock on the nearest
 * valid enemy instead"). Two tiers; a tier-1 candidate always beats a tier-2 one:
 *   1. AIM: the valid hostile closest to the camera's aim ray (3D angle camera → chest), within
 *      throwAimConeDeg + atan(throwAimMargin / distance from the camera), capped at throwAimMaxDeg — a fixed cone plus
 *      a margin in metres, so a near enemy does not need a pixel-perfect aim. Best = smallest angle.
 *   2. NEAREST: else the nearest valid hostile within throwAutoConeDeg of the camera HEADING (horizontal: what is on
 *      screen; nobody behind the camera, so the HUD mark is always visible). Best = smallest distance from `origin`.
 * Valid: alive, hostile, within `range` of `origin` (the chest) and visible from `origin`. An enemy that has NOT
 * noticed the player (awareness 'unaware' / 'suspicious') is valid only in tier 1 and only within throwAutoUnawareDeg
 * of the aim ray: aim decides in stealth, a throw aimed past a patrol still flies where it is aimed.
 * `prev` (last step's pick) is kept while it stays valid IN THE SAME TIER as the best candidate unless that candidate
 * scores below throwAutoSwitch × its score, so the pick does not flicker; a new tier-1 candidate replaces a tier-2
 * `prev` at once. Combat calls it every step while a throw is possible and reports CombatHud.throwTarget; a lock-on
 * target always overrides it. Allocation-free apart from Actor.bounds().
 */
const _chest: Vec3 = { x: 0, y: 0, z: 0 };
let _tier = 0; // of the last throwScore() call: 1 aim, 2 nearest, 0 not valid
function throwScore(ctx: SimContext, player: Actor, origin: Vec3, view: View, hx: number, hz: number, range: number, a: Actor, beatTier: number, beatScore: number): number {
  _tier = 0;
  if (a === player || a.faction === player.faction || !a.alive()) return Infinity;
  const b = a.bounds();
  const cx = (b.min.x + b.max.x) / 2;
  const cy = b.min.y + (b.max.y - b.min.y) * 0.6;
  const cz = (b.min.z + b.max.z) / 2;
  const dx = cx - origin.x;
  const dy = cy - origin.y;
  const dz = cz - origin.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > range) return Infinity;
  // 3D angle off the aim ray, from the camera
  const ex = cx - view.cameraPos.x;
  const ey = cy - view.cameraPos.y;
  const ez = cz - view.cameraPos.z;
  const el = Math.hypot(ex, ey, ez);
  const aim = el < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, (ex * view.aimDir.x + ey * view.aimDir.y + ez * view.aimDir.z) / el)));
  const oblivious = isOblivious(a);
  const tol = Math.min((COMBAT.throwAimMaxDeg * Math.PI) / 180, (COMBAT.throwAimConeDeg * Math.PI) / 180 + Math.atan2(COMBAT.throwAimMargin, Math.max(el, 1e-6)));
  let tier = 0;
  let score = Infinity;
  if (aim <= (oblivious ? Math.min(tol, (COMBAT.throwAutoUnawareDeg * Math.PI) / 180) : tol)) {
    tier = 1;
    score = aim + dist * 1e-4; // the angle decides; distance only breaks ties
  } else if (!oblivious) {
    const flat = Math.hypot(dx, dz);
    const head = flat < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * hx + dz * hz) / flat)));
    if (head <= (COMBAT.throwAutoConeDeg * Math.PI) / 180) {
      tier = 2;
      score = dist;
    }
  }
  if (tier === 0) return Infinity;
  // the sight line is the expensive part: only for a candidate that could win
  if (beatTier !== 0 && (tier > beatTier || (tier === beatTier && score >= beatScore))) return Infinity;
  _chest.x = cx;
  _chest.y = cy;
  _chest.z = cz;
  if (!ctx.physics.lineOfSight(origin, _chest)) return Infinity;
  _tier = tier;
  return score;
}

export function pickThrowTarget(ctx: SimContext, player: Actor, origin: Vec3, view: View, prev: Actor | null = null, range: number = COMBAT.throwAutoRange): Actor | null {
  const hl = Math.hypot(view.aimDir.x, view.aimDir.z);
  const hx = hl > 1e-6 ? view.aimDir.x / hl : 0;
  const hz = hl > 1e-6 ? view.aimDir.z / hl : 1;
  let best: Actor | null = null;
  let bestTier = 0;
  let bestScore = Infinity;
  for (const a of ctx.actors) {
    const s = throwScore(ctx, player, origin, view, hx, hz, range, a, bestTier, bestScore);
    if (_tier !== 0) {
      best = a;
      bestTier = _tier;
      bestScore = s;
    }
  }
  if (prev && best && prev !== best) {
    const ps = throwScore(ctx, player, origin, view, hx, hz, range, prev, 0, Infinity);
    // sticky inside a tier (the + 0.02 keeps two near-zero aim angles from trading places every frame)
    if (_tier === bestTier && bestScore + 0.02 >= (ps + 0.02) * COMBAT.throwAutoSwitch) return prev;
  }
  return best;
}

/**
 * Where to throw at `target` so a shuriken leaving `origin` meets it: its chest led by its velocity (horizontal speed
 * capped at COMBAT.throwLeadSpeedCap, like the archers' lead on the player) over the flight time at `speed` (the projectile's own: shurikenSpeed by default, ABILITY.fire.boltSpeed for Fire).
 */
export function leadPoint(origin: Vec3, target: Actor, speed: number = COMBAT.shurikenSpeed): Vec3 {
  const chest = chestOf(target);
  const v = (target as { vel?: Vec3 }).vel;
  if (!v) return chest;
  const sp = Math.hypot(v.x, v.z);
  const k = sp > COMBAT.throwLeadSpeedCap ? COMBAT.throwLeadSpeedCap / sp : 1;
  let p = chest;
  for (let i = 0; i < 2; i++) {
    const t = len3(sub3(p, origin)) / speed;
    p = { x: chest.x + v.x * k * t, y: chest.y, z: chest.z + v.z * k * t };
  }
  return p;
}

/**
 * Unit direction for a throw (replaces throwDirection once combat adopts auto-targeting):
 *   1. the lock-on target → its led chest;  2. else `auto` (pickThrowTarget) → its led chest;
 *   3. else the point under the screen centre (aimPoint) — straight along the aim, as before.
 */
export function throwAim(ctx: SimContext, origin: Vec3, view: View, lockTarget: Actor | null, auto: Actor | null, speed: number = COMBAT.shurikenSpeed): Vec3 {
  const target = lockTarget && lockTarget.alive() ? lockTarget : auto && auto.alive() ? auto : null;
  const goal = target ? leadPoint(origin, target, speed) : aimPoint(ctx, view, origin);
  const d = norm3(sub3(goal, origin));
  return d.x === 0 && d.y === 0 && d.z === 0 ? { ...view.aimDir } : d;
}

/** Body centre of an actor (hit contact default). */
export const centerOf = (a: Actor): Vec3 => boxCenter(a.bounds());
