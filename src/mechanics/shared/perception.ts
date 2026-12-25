// Perception + stealth API (3D): what enemies may know about the player, and the assassination rule.
// Owned by the mechanics lead. Ninjas and the shogun sense the player ONLY through these helpers, and player
// combat finds assassination targets ONLY through findAssassinationTarget(), so stealth rules live in one place.
import { edgeBetween, hitCrossesEdge, standsBy } from './battle';
import type { Actor, Awareness, HitInfo, InputState, SimContext, Solid } from '../../core/contract';
import type { MechanicsHitInfo } from './damage';
import type { Box3, Vec3 } from '../../core/math';
import { boxCenter, clamp, forwardFromYaw, lerp } from '../../core/math';
import { isOpenRail } from '../../core/physics';
import { isBossActor, isEnemyActor } from './enemy';
import { isPlayerActor } from './player';
import { denseDepth, denseSpeed, denseTouched } from './growth';
import { COMBAT, MOVE, NINJA, STEALTH } from './tuning';

/** Published by the player every step (PlayerActor.stealth()). */
export interface StealthProfile {
  /** In the sneak state (crouched, slow, silent) at the end of the previous step. */
  sneaking: boolean;
  /** Concealed (see concealment()): inside a 'thicket', or sneaking inside 'grass' — and not revealed by an attack. Invisible beyond STEALTH.hiddenRevealRange. */
  hidden: boolean;
  /** While `hidden`: how far off (m) he is still seen, when it is not STEALTH.hiddenRevealRange — in dense growth it
   *  depends on his gait (STEALTH.dense.seenSneak / seenWalk / seenRun). Absent = STEALTH.hiddenRevealRange. */
  hiddenRange?: number;
  /** Radius (m) inside which enemies hear the player this step; 0 = silent. */
  noiseRadius: number;
  /** Not there to be perceived at all (the spawn-in ink swipe): never seen, at any distance. Set noiseRadius 0 with it. */
  untargetable?: boolean;
  /** PHASE (still): invisible and undetectable — set together with hidden, untargetable and noiseRadius 0. Light enemies
   *  that cannot perceive a phased attacker may be assassinated whatever their awareness (see isPhased). */
  phased?: boolean;
}

/**
 * What conceals a body at `bounds`: a 'thicket' zone hides it whether it sneaks or not; 'grass' only while sneaking.
 * `depth` = growth.ts denseDepth at its feet: above 0 it stands in DENSE growth, which conceals it at every gait, to a
 * range that depends on the gait (publish StealthProfile.hiddenRange with it).
 * The player sets `StealthProfile.hidden = concealment(…) !== null && !revealed`, where `revealed` is true while
 * attacking / throwing and, inside a thicket, for STEALTH.thicketRevealTime after an attack, a throw or taking a hit.
 */
export function concealment(physics: SimContext['physics'], bounds: Box3, sneaking: boolean, depth = 0): 'dense' | 'thicket' | 'grass' | null {
  if (depth > 0) return 'dense';
  // (at its edge, feet outside: judged by the growth's rule for his gait too, never hidden better than inside it)
  if (physics.inZone(bounds, 'thicket')) return denseTouched(physics, bounds) ? 'dense' : 'thicket';
  return sneaking && physics.inZone(bounds, 'grass') ? 'grass' : null;
}

/**
 * Noise radius (m) of moving at horizontal `speed` on the ground: sneak / walk / run / sprint bands, and the rustle of
 * a 'thicket' (running and sprinting through bamboo is heard further than in the open). `sneaking` is always silent.
 */
export function movementNoise(speed: number, sneaking: boolean, inThicket: boolean, runSpeed: number, walkSpeed: number, dense = false): number {
  if (sneaking || speed < 0.5) return STEALTH.noiseSneak;
  if (speed <= walkSpeed + 0.25) return STEALTH.noiseWalk;
  if (dense) return STEALTH.dense.noiseRun; // (nobody sprints in it)
  if (speed <= runSpeed + 0.25) return inThicket ? STEALTH.noiseThicketRun : STEALTH.noiseRun;
  return inThicket ? STEALTH.noiseThicketSprint : STEALTH.noiseSprint;
}

/** Where the player is looking (the third-person camera), published by PlayerActor.camera(); see inPlayerView(). */
export interface PlayerCamera {
  pos: Vec3;
  yaw: number;
}

/**
 * Is `point` inside what the player currently looks at: within ± halfDeg (horizontal) of the camera yaw, as seen from
 * the camera, with a clear line from the camera? Phantoms pick appear points for which this is FALSE. Falls back to
 * the body (feet + eye height, body yaw) for a player without a camera.
 */
export function inPlayerView(ctx: SimContext, player: Actor & { yaw?: number }, point: Vec3, halfDeg: number, skip?: (s: Solid) => boolean): boolean {
  const cam = (player as Partial<{ camera(): PlayerCamera | null }>).camera?.() ?? null;
  const b = player.bounds();
  const from = cam ? cam.pos : { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 };
  const yaw = cam ? cam.yaw : (player.yaw ?? 0);
  const dx = point.x - from.x;
  const dz = point.z - from.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 0.3) {
    const f = forwardFromYaw(yaw);
    if ((dx * f.x + dz * f.z) / flat < Math.cos((halfDeg * Math.PI) / 180)) return false;
  }
  return ctx.physics.lineOfSight(from, point, skip);
}

/** Half the angle (degrees, level) of what counts as in the picture where no projection is published: just inside 60° at 16 : 9. */
export const VIEW_HALF_DEG = 42;
/**
 * Is `point` inside the picture the player has on his screen, whatever stands between? By the projection the game publishes (InputState.fovY /
 * aspect: a phone held upright shows 15° to each side, a wide screen 46°), else the contract's 60° high at 16 : 9. `scale` 0.97: 3 % inside
 * its edge; 1.03: 3 % beyond it.
 */
export function inFrame(input: InputState, point: Vec3, scale = 1): boolean {
  const { fovY, aspect, cameraPos: c, aimDir: a } = input;
  const al = Math.hypot(a.x, a.y, a.z) || 1, fx = a.x / al, fy = a.y / al, fz = a.z / al, flat = Math.hypot(fx, fz);
  if (flat < 1e-6) return false; // (straight up or down: he watches nobody)
  const rx = fz / flat, rz = -fx / flat, ex = point.x - c.x, ey = point.y - c.y, ez = point.z - c.z;
  const depth = ex * fx + ey * fy + ez * fz, side = ex * rx + ez * rz, up = ex * -rz * fy + ey * (rz * fx - rx * fz) + ez * rx * fy;
  const tan = Math.tan((fovY! > 0 ? fovY! : Math.PI / 3) / 2) * scale;
  return depth > 0.1 && Math.abs(side) <= depth * tan * (aspect! > 0 ? aspect! : 16 / 9) && Math.abs(up) <= depth * tan;
}
/**
 * IN HIS VIEW, the one meaning of it: in the picture (inFrame) and with a clear line from the camera. Where no projection is published
 * (scripted inputs, whose camera may stand anywhere): inPlayerView with VIEW_HALF_DEG. A whole figure: ask for his head and his feet.
 */
// (the Lead, 24 Dec: AN OPEN RAIL HIDES NOBODY ON HIS SCREEN. Whoever asks "is this in his picture?" sees through open-work rails unless he
//  passes a `skip` of his own (`() => false` for the bare line). Before, the battle's runner took an archer behind her own rail for out of his
//  picture: spring's high-stage archers for 66 to 91 % of a minute, measured, and as fodder they then opened no warning.)
export function inPicture(ctx: SimContext, point: Vec3, scale = 1, skip: (s: Solid) => boolean = isOpenRail): boolean {
  if (!(ctx.input.aspect! > 0)) return !!ctx.player && inPlayerView(ctx, ctx.player, point, VIEW_HALF_DEG, skip);
  return inFrame(ctx.input, point, scale) && ctx.physics.lineOfSight(ctx.input.cameraPos, point, skip);
}

export const LOUD: Readonly<StealthProfile> = Object.freeze({ sneaking: false, hidden: false, noiseRadius: STEALTH.noiseRun });

/** Stealth profile of any actor: the player's own, or "plainly visible" for everything else. */
export function stealthOf(a: Actor): StealthProfile {
  const s = (a as Partial<{ stealth(): StealthProfile }>).stealth;
  return typeof s === 'function' ? s.call(a) : LOUD;
}

export interface VisionParams {
  /** Max sight distance (m) in the open. */
  range: number;
  /** Horizontal half-angle of the cone around the observer's yaw, degrees. */
  halfAngleDeg: number;
  /** Targets above this elevation angle (degrees) are not seen — perches and rooftops are blind spots. */
  upDeg: number;
  /** Targets below this depression angle (degrees) are not seen. */
  downDeg: number;
  /** Eye height above the feet. */
  eyeHeight: number;
  /** Keen sentries can see even a motionless target in dense cover up to this distance, still inside the cone. */
  denseReveal?: number;
}

export interface Sighting {
  /** Target is inside the cone, in range, with a clear line of sight and not hidden. */
  seen: boolean;
  dist: number;
  /** Effective range after shadow / hidden reduction (m). */
  range: number;
}

/** Points on the target a ray is cast to (head, chest, shins): seeing any one counts. */
function sightPoints(target: Actor): Vec3[] {
  const b = target.bounds();
  const c = boxCenter(b);
  return [
    { x: c.x, y: b.max.y - 0.15, z: c.z },
    c,
    { x: c.x, y: Math.min(b.min.y + 0.35, c.y), z: c.z },
  ];
}

/**
 * Can `observer` (feet at `pos`, looking along `yaw`) see `target` right now?
 * Rules: distance (eye → body centre) ≤ range (× STEALTH.shadowRangeMul when the target stands in a 'shadow' zone;
 * capped at its hiddenRange, else STEALTH.hiddenRevealRange, for a `hidden` target); the target's centre inside the horizontal cone
 * (± halfAngleDeg around yaw) and between −downDeg and +upDeg of elevation; an unobstructed ray to head, chest or shins.
 */
export function canSee(ctx: SimContext, observer: { pos: Vec3; yaw: number }, target: Actor, p: VisionParams, skip?: (s: Solid) => boolean): Sighting {
  const eye = { x: observer.pos.x, y: observer.pos.y + p.eyeHeight, z: observer.pos.z };
  const tb = target.bounds();
  const tc = boxCenter(tb);
  const dx = tc.x - eye.x;
  const dy = tc.y - eye.y;
  const dz = tc.z - eye.z;
  const dist = Math.hypot(dx, dy, dz);
  const st = stealthOf(target);
  let range = p.range;
  if (ctx.physics.inZone(tb, 'shadow')) range *= STEALTH.shadowRangeMul;
  if (st.hidden) {
    const close = p.denseReveal && denseDepth(ctx, target.pos) > 0 ? p.denseReveal : 0;
    range = Math.min(range, Math.max(close, st.hiddenRange ?? STEALTH.hiddenRevealRange));
  }
  const out: Sighting = { seen: false, dist, range };
  if (!target.alive() || st.untargetable || dist > range || edgeBetween(ctx, observer, target)) return out;
  const flat = Math.hypot(dx, dz);
  if (flat > 0.3) {
    const f = forwardFromYaw(observer.yaw);
    if ((dx * f.x + dz * f.z) / flat < Math.cos((p.halfAngleDeg * Math.PI) / 180)) return out;
  }
  if (dist > 1) {
    const elev = (Math.atan2(dy, flat) * 180) / Math.PI;
    if (elev > p.upDeg || elev < -p.downDeg) return out;
  }
  for (const pt of sightPoints(target)) {
    if (ctx.physics.lineOfSight(eye, pt, skip)) {
      out.seen = true;
      break;
    }
  }
  return out;
}

/**
 * Detection-meter fill rate (per second) for a current sighting: 1/detectTimeNear at ≤ detectNearDist, falling
 * linearly to 1/detectTimeFar at max range; × STEALTH.sneakDetectMul against a sneaking target.
 * Meter reaches 1 → alert. Callers drain the meter themselves when `!seen`.
 */
export function detectionRate(s: Sighting, target: Actor, p: { detectTimeNear: number; detectTimeFar: number; detectNearDist: number }): number {
  if (!s.seen) return 0;
  const t = clamp((s.dist - p.detectNearDist) / Math.max(0.01, s.range - p.detectNearDist), 0, 1);
  const time = lerp(p.detectTimeNear, p.detectTimeFar, t);
  return (stealthOf(target).sneaking ? STEALTH.sneakDetectMul : 1) / time;
}

/** Does a listener at `listenerPos` (feet) hear `source` this step? Noise radius only — walls do not block sound.
 *  `hearing`: the listener's share of that radius (a class that hears less well). */
export function canHear(listenerPos: Vec3, source: Actor, hearing = 1): boolean {
  const r = stealthOf(source).noiseRadius * hearing;
  if (r <= 0) return false;
  return hearsAt(listenerPos, boxCenter(source.bounds()), r);
}
function hearsAt(listener: Vec3, sound: Vec3, radius: number): boolean {
  return Math.hypot(sound.x - listener.x, sound.y - listener.y - 1, sound.z - listener.z) <= radius;
}

// The exception to ordinary suspicious kills lasts one investigation, not a timer or an actor's lifetime.
// One listener per simulation; neither an actor nor a reused id carries it into another awareness episode.
const inquiries = new WeakMap<SimContext['events'], Set<number>>();
const witnesses = new WeakMap<Actor, Set<number>>();
export function investigatingAssassination(actor: Actor): boolean {
  return witnesses.get(actor)?.has(actor.id) === true && actor.awareness() === 'suspicious';
}

/** A lethal assassination makes one small sound at the victim, not a report of the player's position.
 *  Unlike footfalls a wall or a floor muffles it completely. No squad call and no change to a fight in progress. */
export function assassinationNoise(ctx: SimContext, victim: Actor): void {
  const sound = { ...victim.pos, y: victim.pos.y + 1 };
  for (const a of ctx.actors) {
    if (a === victim || !isEnemyActor(a) || !hearsAt(a.pos, sound, 5) || !a.alive() || isBossActor(a)) continue;
    if (a.awareness() !== 'unaware' && !investigatingAssassination(a)) continue;
    if (standsBy(ctx.physics, a) || edgeBetween(ctx, a, ctx.player && { id: ctx.player.id, pos: victim.pos })) continue;
    if (!ctx.physics.lineOfSight({ ...a.pos, y: a.pos.y + 1 }, sound)) continue;
    if (a.noticeAssassination) a.noticeAssassination(ctx, victim.pos);
    else a.notice(ctx, victim.pos, 'noise');
    if (a.awareness() !== 'suspicious') continue;
    let ids = inquiries.get(ctx.events);
    if (!ids) {
      const active = new Set<number>();
      ctx.events.on('awareness', ({ enemyId }) => active.delete(enemyId));
      inquiries.set(ctx.events, ids = active);
    }
    ids.add(a.id);
    witnesses.set(a, ids);
  }
}

// ---------------------------------------------------------------------------
// Waiting enemies (EnemySpawn.ambush) and DENSE growth
// ---------------------------------------------------------------------------
/** The speed (m/s) an enemy ON FOOT makes at `pos` when it wants `speed`: the player's own limits and blend in dense growth
 *  (MOVE.dense.walk for a walk, by his bands; else MOVE.dense.run), so running neither shakes a chaser nor lets it run him
 *  down. Clear of dense growth: `speed`, unchanged. Not for the white assassins (they arrive), nor for lunges and pushes. */
export function walkerSpeed(ctx: SimContext, pos: Vec3, speed: number): number {
  const depth = denseDepth(ctx, pos);
  return depth > 0 ? denseSpeed(speed, speed <= MOVE.walkSpeed + 0.25 ? MOVE.dense.walk : MOVE.dense.run, depth) : speed;
}
/** He sneaks, concealed, in dense growth: a waiting ambush's road circle does not notice him. (Revealed — an attack, a
 *  throw, a hit taken — he is not `hidden`, and the circle counts again.) */
export function quietInDense(ctx: SimContext, player: Actor): boolean {
  const st = stealthOf(player);
  return st.sneaking && st.hidden && denseDepth(ctx, player.pos) > 0;
}
/** Does a waiting enemy notice a player who is quietInDense: inside its front cone, within the range a sneaker is seen at
 *  (his published hiddenRange), with a clear line? The cone is every class's (NINJA.visionHalfAngleDeg). */
export function noticesSneaker(ctx: SimContext, waiting: { pos: Vec3; yaw: number }, player: Actor): boolean {
  return canSee(ctx, waiting, player, WAITING_EYES).seen;
}
const WAITING_EYES: VisionParams = { range: NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight };

/** Why a waiting group springs on this step: he is in its road circle ('circle': exactly the rule without dense growth);
 *  a member saw him sneaking in dense growth ('noticed'); or one heard him run or roll in it ('heard'). */
export type SpringCause = 'circle' | 'noticed' | 'heard';
/** Does this ONE waiting enemy notice him itself while he is in dense growth: a sneaker in front of it (noticesSneaker), or
 *  a run or a roll it hears (`hearing`: the class's share of a noise's radius)? That he has "found" it (stood close beside
 *  it) does not blind or deafen it: from behind he stays unseen, and silent, by the same rule. */
export function sensesWaiting(ctx: SimContext, player: Actor, w: { pos: Vec3; yaw: number }, hearing = 1): boolean {
  if (denseDepth(ctx, player.pos) <= 0) return false;
  if (quietInDense(ctx, player)) return noticesSneaker(ctx, w, player);
  return stealthOf(player).noiseRadius >= STEALTH.dense.noiseRun && canHear(w.pos, player, hearing);
}
/**
 * THE decision for a waiting group's road trigger, every class. `inside` = his feet are in the circle (the class's own
 * test). `waiting` = the group's living members still lying in wait, found or not. With no dense growth where he stands it
 * is exactly `inside`. Re-arm and "he must leave first" rules stay the caller's, on the plain circle.
 * What a member senses comes before the circle: heard on the very step he enters it, he was HEARD. After 'noticed' or
 * 'heard' the group begins at the spot he was at, not at its road point (it still has to see or hear him to attack), and
 * every member that senses him (sensesWaiting) rises, one he had found too.
 */
export function springsWaiting(ctx: SimContext, player: Actor, inside: boolean, waiting: Iterable<{ pos: Vec3; yaw: number }>, hearing = 1): SpringCause | null {
  if (denseDepth(ctx, player.pos) <= 0) return inside ? 'circle' : null;
  const quiet = quietInDense(ctx, player);
  for (const w of waiting) if (sensesWaiting(ctx, player, w, hearing)) return quiet ? 'noticed' : 'heard';
  return inside && !quiet ? 'circle' : null;
}

// ---------------------------------------------------------------------------
// Assassination
// ---------------------------------------------------------------------------
export type AssassinationKind = 'behind' | 'above';

/**
 * Pure geometry: is `attacker` positioned to assassinate `target`?
 *  - 'above' : attacker's feet COMBAT.assassinAboveMin..Max m above the target's head and within
 *    COMBAT.assassinAboveRadius horizontally (falling past it, or standing on a wall / roof / ledge overhead).
 *  - 'behind': attacker's feet within COMBAT.assassinBehindRange horizontally and COMBAT.assassinLevelTolerance
 *    vertically of the target's feet, inside the cone of COMBAT.assassinBehindHalfAngle around the target's back.
 * This ignores stealth state — use assassinationOpening() for the actual rule.
 */
export function assassinationGeometry(attacker: Actor, target: Actor): AssassinationKind | null {
  const tb = target.bounds();
  const dx = attacker.pos.x - target.pos.x;
  const dz = attacker.pos.z - target.pos.z;
  const flat = Math.hypot(dx, dz);
  const headGap = attacker.pos.y - tb.max.y; // > 0: attacker's feet above the target's head
  if (flat <= COMBAT.assassinAboveRadius && headGap >= COMBAT.assassinAboveMin && headGap <= COMBAT.assassinAboveMax) return 'above';
  if (flat > COMBAT.assassinBehindRange || flat < 1e-6) return null;
  if (Math.abs(attacker.pos.y - target.pos.y) > COMBAT.assassinLevelTolerance) return null;
  return inRearArc(target, attacker) ? 'behind' : null;
}

/** A first footfall heard in the existing rear arc: hold still in suspicion before turning. */
export const REAR_STARTLE = 0.6;
export function inRearArc(enemy: Actor, player: Actor): boolean {
  const dx = player.pos.x - enemy.pos.x, dz = player.pos.z - enemy.pos.z;
  const flat = Math.hypot(dx, dz);
  const f = forwardFromYaw(enemy.yaw);
  return flat >= 1e-6 && -(dx * f.x + dz * f.z) / flat >= Math.cos(COMBAT.assassinBehindHalfAngle);
}

/**
 * An approach from behind is open at any grounded gait. A plunge needs only the geometry.
 * Phase keeps its old exceptions. An investigation of another assassination closes both ordinary openings.
 * Target awareness is NOT checked here (see canBeAssassinatedBy below).
 *
 * Enemies implement the contract method as:
 *     canBeAssassinatedBy(attacker) { return this.alive() && isUnawareForAssassination(this.awareness())
 *                                        && assassinationOpening(attacker, this) !== null; }
 */
export function assassinationOpening(attacker: Actor, target: Actor): AssassinationKind | null {
  const kind = assassinationGeometry(attacker, target);
  if (kind && investigatingAssassination(target) && !isPhased(attacker)) return null;
  if (kind === 'behind' && !isPhased(attacker)) {
    if (isEnemyActor(target) && target.rearInquiry === 'seen') return null;
    if (!(isPlayerActor(attacker) && attacker.motor?.grounded) && !stealthOf(attacker).sneaking) return null;
  }
  return kind;
}

export const isUnawareForAssassination = (a: Awareness): boolean => a === 'unaware' || a === 'suspicious';
/**
 * Is `attacker` a PHASED player (the Phase ability's invisibility)? Enemy modules use it in canBeAssassinatedBy:
 * `isUnawareForAssassination(awareness) || isPhased(attacker)` — light enemies only; majors are filtered by
 * findAssassinationTarget. Duck-typed so perception.ts does not import the player seam.
 */
export const isPhased = (attacker: Actor): boolean => {
  const st = (attacker as { stealth?: () => StealthProfile }).stealth;
  return attacker.faction === 'player' && typeof st === 'function' && st.call(attacker).phased === true;
};

/** A light backstab is worth at least three ordinary first swipes. The receiver applies its ordinary light armour. */
export const BACKSTAB_DAMAGE = COMBAT.backstabMul * COMBAT.swipes[0].damage;

/** Special responses to an opener. Ordinary assassination targets and both kinds of wisp have none. */
export function stealthResponse(target: Actor): 'backstab' | 'dodge' | 'warp' | 'none' {
  if (target.kind !== 'ninja' || isBossActor(target)) return 'none';
  switch (target.view().ninjaClass) {
    case 'heavy': case 'berserker': case 'lieutenant': return 'backstab';
    case 'wanderer': return 'dodge';
    case 'sorcerer': case 'sorceress': return 'warp';
    default: return 'none';
  }
}

function openToStealth(target: Actor): boolean {
  return target.kind === 'ninja' && isUnawareForAssassination(target.awareness()) && !investigatingAssassination(target);
}

/** A drop from any direction, or an actual sword contact at the back. Not a projectile, fire or hazard.
 *  Phase changes neither the target's awareness nor the angle. The receiver owns the response. */
export function isStealthAttempt(ctx: SimContext, target: Actor, hit: HitInfo): boolean {
  const p = ctx.player;
  if (!p || hit.attackerId !== p.id || !openToStealth(target) || stealthResponse(target) === 'none') return false;
  switch (hit.kind) {
    case 'drop': return hit.heavy; // direct impact only; not the peripheral wave
    case 'swipe': case 'heavy': case 'launcher': case 'sprintSlash': case 'legSweep': case 'spin': case 'rush': case 'assassination':
      return inRearArc(target, p);
    default: return false;
  }
}

export function isBackstabHit(ctx: SimContext, target: Actor, hit: HitInfo): boolean {
  const p = ctx.player;
  if (!p || hit.kind !== 'swipe' || hit.heavy || hit.attackerId !== p.id || !openToStealth(target)) return false;
  if (!inRearArc(target, p) || stealthResponse(target) !== 'backstab') return false;
  return (hit as MechanicsHitInfo).backstab === true || stealthOf(p).sneaking || isPhased(p);
}

/** Prompt for the ordinary first swipe only. No snap; the actual contact still has to land. */
export function findBackstabTarget(ctx: SimContext, attacker: Actor): Actor | null {
  if (!stealthOf(attacker).sneaking && !isPhased(attacker)) return null;
  let best: Actor | null = null;
  let nearest: number = COMBAT.swipes[0].radius;
  for (const t of ctx.actors) {
    if (t.faction === attacker.faction || !t.alive() || !openToStealth(t)) continue;
    const d = Math.hypot(t.pos.x - attacker.pos.x, t.pos.z - attacker.pos.z);
    if (d > nearest || assassinationGeometry(attacker, t) !== 'behind') continue;
    if (stealthResponse(t) !== 'backstab') continue;
    if (standsBy(ctx.physics, t) || hitCrossesEdge(ctx, t, attacker.id) || !ctx.physics.lineOfSight(boxCenter(attacker.bounds()), boxCenter(t.bounds()))) continue;
    best = t;
    nearest = d;
  }
  return best;
}

export interface AssassinationTarget {
  target: Actor;
  kind: AssassinationKind;
}

/**
 * The best assassination target for `attacker` right now (nearest), or null. Requires, for each hostile actor:
 * its own canBeAssassinatedBy(attacker) (awareness), assassinationOpening() (geometry + grounded rule — enforced here
 * too, so a lax enemy implementation cannot bypass it), and a clear line between the two bodies.
 * Player combat calls this every step: non-null → HUD prompt 'Assassinate', and `attack` (left click / F) performs
 * the assassination instead of a swipe (E is the shuriken key now; `interact` is gamepad-only). Majors are skipped.
 */
/**
 * MAJOR enemies can never be assassinated (user: "assassination should not work on major enemies"): every boss
 * (kind 'shogun'), the heavy samurai (ninjaClass 'heavy'), and anything that declares `major: true`.
 * Only heavies and berserkers keep their AMBUSH bonus. They and lieutenants can take a backstab;
 * bosses get neither a stealth prompt nor an opening bonus, behind or above.
 */
export function isMajorEnemy(a: Actor): boolean {
  if (a.kind === 'shogun' || (a as { major?: boolean }).major === true) return true;
  if (a.kind !== 'ninja') return false;
  // a ninja's class never changes: read it from its view once (perf: building every ninja's view every step for this
  // was the assassination scan's largest allocation)
  let heavy = heavyOf.get(a);
  if (heavy === undefined) heavyOf.set(a, (heavy = a.view().ninjaClass === 'heavy'));
  return heavy;
}
const heavyOf = new WeakMap<Actor, boolean>();

/** Early cue only. The real opening, strike and snap remain confined to assassinBehindRange. */
export const APPROACH_RANGE = 5;
export function findApproachTarget(ctx: SimContext, attacker: Actor, heading?: (target: Actor) => boolean): AssassinationTarget | null {
  let best: AssassinationTarget | null = null;
  if (!isPlayerActor(attacker) || !attacker.motor?.grounded) return null;
  let nearest = APPROACH_RANGE;
  for (const t of ctx.actors) {
    if (!isEnemyActor(t) || !t.openToApproach) continue;
    const d = Math.hypot(t.pos.x - attacker.pos.x, t.pos.z - attacker.pos.z);
    if (d <= COMBAT.assassinBehindRange || d > nearest || Math.abs(attacker.pos.y - t.pos.y) > COMBAT.assassinLevelTolerance) continue;
    if (!inRearArc(t, attacker) || (heading && !heading(t)) || isMajorEnemy(t) || !t.openToApproach(attacker)) continue;
    if ((t.rearInquiry === 'seen' || investigatingAssassination(t)) && !isPhased(attacker)) continue;
    if (hitCrossesEdge(ctx, t, attacker.id) || standsBy(ctx.physics, t)) continue;
    const from = boxCenter(attacker.bounds()), tb = t.bounds(), to = boxCenter(tb);
    if (!ctx.physics.lineOfSight(from, to) && !ctx.physics.lineOfSight(from, { ...to, y: tb.max.y - 0.1 })) continue;
    best = { target: t, kind: 'behind' };
    nearest = d;
  }
  return best;
}

export function findAssassinationTarget(ctx: SimContext, attacker: Actor): AssassinationTarget | null {
  let best: AssassinationTarget | null = null;
  let bestD = Infinity;
  const ab = attacker.bounds();
  const ac = boxCenter(ab);
  // 'above' openings are also tested from the attacker's head: on a crate or wall top the chest-level line is cut by the edge
  const ah = { x: ac.x, y: ab.max.y - 0.1, z: ac.z };
  for (const t of ctx.actors) {
    if (t === attacker || t.faction === attacker.faction || !t.alive() || isMajorEnemy(t) || !t.canBeAssassinatedBy?.(attacker) || hitCrossesEdge(ctx, t, attacker.id) || standsBy(ctx.physics, t)) continue;
    const kind = assassinationOpening(attacker, t);
    if (!kind) continue;
    const tb = t.bounds();
    const tc = boxCenter(tb);
    const th = { x: tc.x, y: tb.max.y - 0.1, z: tc.z };
    const clear = ctx.physics.lineOfSight(ac, tc) || ctx.physics.lineOfSight(ac, th) || (kind === 'above' && (ctx.physics.lineOfSight(ah, th) || ctx.physics.lineOfSight(ah, tc)));
    if (!clear) continue;
    const d = Math.hypot(tc.x - ac.x, tc.y - ac.y, tc.z - ac.z);
    if (d < bestD) {
      bestD = d;
      best = { target: t, kind };
    }
  }
  return best;
}

/**
 * Where the attacker stands for a 'behind' kill: directly behind the target, touching, facing its back.
 * Use as MotorDirective.snapTo + snapYaw on the first step.
 */
export function assassinationSnap(target: Actor, attackerRadius: number): { pos: Vec3; yaw: number } {
  const tb = target.bounds();
  const f = forwardFromYaw(target.yaw);
  const gap = (tb.max.x - tb.min.x) / 2 + attackerRadius + 0.15;
  return { pos: { x: target.pos.x - f.x * gap, y: target.pos.y, z: target.pos.z - f.z * gap }, yaw: target.yaw };
}
