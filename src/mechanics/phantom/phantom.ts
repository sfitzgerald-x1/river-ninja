// The PHANTOM ninja class (plan §9.2): an ink assassin. Unaware it guards / patrols and perceives like a blade ninja
// (NINJA vision, detection meter, suspicious → alert, hearing, group shouts). Alert, it vanishes in an ink swipe and leaps
// out of a portal from somewhere the player is not looking:
//
//   alert ─firstVanishDelay→ VANISH (teleport 'vanish', presence 1 → 0 over vanishTime; hittable while presence ≥ 0.5:
//   a hit cancels and staggers) → GONE (unseenTime: no body) → TELL at the appear point (teleport 'appear' +
//   enemyTelegraph 'slash' of appearTell + leapTime, anim 'portal', presence 0 → 1; hittable from 0.5: a hit interrupts)
//   → LEAP (leapTime, swept ballistic arc at the PERCEIVED player, anim 'leapStrike') → STRIKE (strikeRadius / strikeArcDeg
//   wedge, line of sight, 1 pip) → RECOVER (on the ground, open) → COOLDOWN (squad ring, no melee) → vanish again.
//   No valid appear point after PHANTOM.maxTries (one per tryGap s): GROUND LEAP fallback — the same strike without the
//   teleport (melee token + slash reservation, closes to groundLeapMin–Max on foot, tell in place with anim 'windup',
//   telegraph 'leap' of appearTell + leapTime) — and it retries the portal every fallbackRetry s while not committed.
//   Every way a teleport ends early (hit, death, player lost, blocked re-pick, reservation timeout) goes through
//   restoreSafely (a valid spot near where it vanished, else it stays non-physical until one exists) and emits
//   GameEvents.teleportCancelled. Leash: PHANTOM_AI.leash of its post; never across its
//   fort's closed gate.
//
// While its presence is below PHANTOM.hittablePresence (late vanish, gone, early tell) alive() is FALSE: hits, separation,
// soft / lock targeting and squad pruning all skip it; bounds() stays where its body is (or will be).
import { courtFloorOf, FALLEN_M, holdsCourt, LIFT_CLEAR_S, OUT_S } from '../../core/barredGates';
import { claimLiveId } from '../boss/shared/liveIds';
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, Fort, GameEvents, HitInfo, Level, SimContext } from '../../core/contract';
import { ACTIVATION, BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body, type PhysicsWorld } from '../../core/physics';
import { arrivedInAct, battleOf, closedGround, edgeBetween, feetOfThrow, heldGround, inArena, keepsToEdge, onGround, possibleGround, standsBy as standsByNow, wrongSide, type GardenBattleV2 } from '../shared/battle';
import { LEASH_STRETCH, LeashStretch } from '../shared/leashStretch';
import { bodyNearby } from '../shared/rest';
import { TURN } from '../shared/turn';
import { keepOnSide } from '../enemies/edge';
import { FODDER_HP } from '../enemies/ninja';
import { hazardAt, NinjaActor, safeFooting, Squad, squadFor, Steering, type SteerResult } from '../enemies';
import { drillOrder } from '../enemies/drillYard';
import { fanRun } from '../enemies/tideFan';
import { deliverHit, Health, launchOf, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { classVariance, fortOf, isBossActor, isEnemyActor, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { denseDepth } from '../shared/growth';
import { clearPath, facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround, isUnstandableTop, offTrunkTop, onCapAt } from '../shared/kinematics';
import { assassinationOpening, canHear, canSee, detectionRate, inPicture, inRearArc, isPhased, isUnawareForAssassination, REAR_STARTLE, type Sighting, stealthOf, type VisionParams } from '../shared/perception';
import { applySeparation } from '../shared/separation';
import { chestOf, yawToward } from '../shared/targeting';
import { ABILITY, KNOCKDOWN, LAUNCH, MOVE, NINJA, PHANTOM, STEALTH } from '../shared/tuning';
import { inShrineQuiet, type ShrineQuiet } from '../shared/shrineQuiet';
import { APPEAR, nearShrine, arrivalRank, arrivalStays, groundTier, NOTICED_WITHIN, restedAt, searchAhead, searchInFrame, WHITE_ARRIVAL, edgeToleranceFor, HUNT_EDGE_TOLERANCE, checkAppear, playerView, type AppearCandidate, strikeLineAndHeight, bodyFree, bodyInHazard, CHEST, groundAtLanding, H, inBounds, landingFor, landingOk, landingPoseFree, leapBodyContact, leapBodyFree, strikeLands, strikeReaches, leapClear, leapPoint, leapSubsteps, sweptSolidsFree, R, searchAppearPoint, standable, type AppearFilter, type AppearSearch } from './appear';
import { BoundsMemo } from '../boss/shared/boundsmemo';
import { closePending, inDoorway, inwardOf } from '../boss/shared/doorline';
import { HUNT, HUNT_AIM, huntOfSpawn, inQuiet, isHuntMember } from './hunt';
import { huntControllerFor, type Hunter, type HuntController, type HuntRole } from './huntController';
import type { HuntGround } from './hunt';

/** Phantom timings not in the tuning table. */
/** A pushed light enemy may be knocked off a low step but never off a perch (the blades' / archers' limit). */
const FORCED_DROP_MAX = 1.5;

/** (ambush) the sim time each ambush group was last resolved (once per step for the whole group). */
const AMBUSH_RESOLVED = new WeakMap<Squad, number>();
/** (E-SLEEP, Sol #448) THE ROAD TRIGGER keeps its group awake: a hidden member does not sleep while the player's feet are
 *  within any of its group's trigger radii + this margin (m, in plan) — the farthest he can move between two of a thinned
 *  sleeper's updates: a Phase step (instant) plus ACTIVATION.thinEvery steps at 20 m/s, plus a metre. So the spring is
 *  judged at full rate whatever the members' own distance from him (Sol: a trio 87–92 m from the trigger's far side). */
const TRIGGER_WAKE_MARGIN = ABILITY.phase.distance + ACTIVATION.thinEvery * FIXED_DT * 20 + 1;
/** (E-SLEEP, Sol #448 r3) the group's LIVE roster's road triggers — the same members resolveGroup judges (ambushGroup:
 *  flagged, same group, alive, not retired; a member just added counts at once) — gathered once per squad per step. */
const LIVE_TRIGGERS = new WeakMap<Squad, { t: number; list: { x: number; z: number; r: number }[] }>();
/** (ambush) a group re-armed by a shrine resume: 'check' until its first step, then 'exit' while a player who resumed
 *  inside its radius has not yet been beyond radius + 1 m — the road trigger cannot spring it until he has. */
const AMBUSH_REARM = new WeakMap<Squad, 'check' | 'exit'>();
/** (ambush leash) per sprung group: the step it was last judged, since when the player has been beyond the leash, and
 *  whether a player's HIT sprang it (no distance leash then: a shot from beyond it starts a real fight, nothing to farm). */
const AMBUSH_LEASH_AT = new WeakMap<Squad, number>();
const AMBUSH_FAR = new WeakMap<Squad, number>();
const AMBUSH_BY_HIT = new WeakSet<Squad>();
/** (lying in wait, it notices him) per group: the step its waiting members last looked and listened (once per step for all). */
const NOTICE_AT = new WeakMap<Squad, number>();
/** … may its members notice a passer at all, by what the level authored (see noticesPassers). */
const NOTICE_GROUP = new WeakMap<Squad, boolean>();
/** … it sprang by noticing him beyond the leash: until when its leash clock waits for him to come inside once. */
const NOTICE_HOLD = new WeakMap<Squad, number>();
/** … it has just gone home, or he has just resumed: it notices nobody until he has been out of every member's sight and hearing for
 *  noticeRearm (what "he must leave the circle first" is for its circle). The time he was last seen or heard: a single quiet step is
 *  not enough, a roll makes one, and it rose again at a sprinter who was leaving. The pause also ends by NOTICE_FROM. */
const NOTICE_REARM = new WeakMap<Squad, number>();
/** … when that pause began, and how far (m, in plan) he then was from each member's post, by id (null after a respawn): it ends
 *  noticeRearmMax later at the latest, and as soon as he has come nearer to one of them. */
const NOTICE_FROM = new WeakMap<Squad, { t: number; far: Map<number, number> | null }>();
/** How LOUD he is, as one listener keeps it (a waiting group; one on patrol). `s`: how long he has been loud (s, at most noticeLoudFor),
 *  falling off half as fast while he is not; `r`: the noise radius (m) he had when he last was, 0 once nothing of it carries; `at`: when. */
interface Loudness { s: number; r: number; at: number }
/** … what the group has heard of his loudness (see loudRadius). */
const NOTICE_LOUD = new WeakMap<Squad, Loudness>();
/** The eyes of one that lies in wait: every unaware phantom's. */
const WAITING_EYES: VisionParams = { range: NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight };
/** … and of one that stands by: it knows of him and looks round for him, but it needs a clear line. */
const STANDBY_EYES: VisionParams = { ...WAITING_EYES, halfAngleDeg: 180 };
/** When a group last had to do with him: it was sprung, one of it announced a strike, or he hit one (PHANTOM_AI.noticeIdle). */
const FOUGHT_AT = new WeakMap<Squad, number>();
/** (`ambush.leash`) where he stood when a court's group re-armed with him inside its trigger (see courtRearmed). */
const COURT_REARM_FROM = new WeakMap<Squad, Vec3>();
/** (`ambush.leash`) the groups judged at least once: the first time, he may have been put there by a reload. */
const COURT_BEGUN = new WeakSet<Squad>();
/** (`ambush.armAfter`) per listed member: since when its mid-body has been inside a solid or the ground / its feet out of
 *  the barred gate's court, and when it was last seen so (see lasting). */
type Clock = WeakMap<Actor, { since: number; last: number }>;
const ARM_EMBEDDED: Clock = new WeakMap();
const ARM_OUT: Clock = new WeakMap();
/** (a battle) s one who stood by begins nothing after he was let in (enemies/battle.ts BATTLE.joinAfter). */
const JOIN_HOLD = 0.5;
/** (a battle) s between two choices of the place while it waits, gone, for its turn. */
const PLACE_AGAIN = 0.25;
/** (a battle) s a strike from the ground waits for the player to look at it. */
const SHOWN_WAIT = 3;
/** (a battle) s the turn may outlast the cut its warning announced. */
const TURN_SLACK = 0.1;
/** (the door line) s an escort may try to walk clear of a gate / ward box before it vanishes and waits out the close. */
const DOOR_WALK_MAX = 1.0;
/** (pursuit) per group: the step times he was outside the corridor (pruned to the trailing pursueWindow s). */
const PURSUE_OUT = new WeakMap<Squad, number[]>();
/** (pursuit) per group: when the first completed appear search of this pursuit found no point (cleared by a found one). */
const PURSUE_NOGROUND = new WeakMap<Squad, number>();
/** (pursuit) per group: the step of its last completed appear search that found a point. */
const PURSUE_FOUND_AT = new WeakMap<Squad, number>();
/** (pursuit) per group: its first arrival of this pursuit has been led ahead of him. */
const PURSUE_LED = new WeakSet<Squad>();
/** (`pursueArea`) per group: the find it guards was taken in this pursuit: from then on it bars his way out (`barsWay`). */
const PURSUE_THIEF = new WeakSet<Squad>();
/** (pursuit) per group: an event (playerReturned hazard / water, playerDied) ended it; judged on the group's next step. */
const PURSUE_END = new WeakSet<Squad>();
/** (pursuit) THE ONE PURSUIT per world: the group holding the slot. */
const PURSUE_SLOT = new WeakMap<object, { sq: Squad; groupId: number }>();
/** (pursuit) per group: its config — the corridor's points, or null (not pursuing / authoring error → today's leash). */
const PURSUE_CFG = new WeakMap<Squad, Vec3[] | null>();
/** (`pursueArea`) per group: its boxes, or null (no field, an authoring error, or not a pursuing group: as if the field were not there). */
const PURSUE_AREA = new WeakMap<Squad, readonly Box3[] | null>();
/** (across groups) every ambusher's reserved strike landing, per world: openers of two groups awake together (his own hit
 *  woke the second) never land within PHANTOM_AI.strikeSpacing of each other — the squad's own spacing, shared. */
const AMBUSH_SLASHES = new WeakMap<object, Map<number, number>>();
/** (WHITE_ARRIVAL: on) when a member of the hunt — of its group, outside one — last saw or heard the player, by the notice rules */
export const NOTICED_AT = new WeakMap<object, number>();
/** (WHITE_ARRIVAL.courts) THE COURT's BLIND CLOCK, per group: `t` s since it last began a strike at him, or since it rose (`rose`: its
 *  latch then), he alive and inside its box; `at`: the step it was last run. */
const COURT_BLIND = new WeakMap<Squad, { t: number; at: number; rose: number }>();

/**
 * THE WORLD GOES BACK TO THE LAST SAVE POINT (the game, after a death): every enemy has left the simulation and fresh ones follow. Forget
 * what outlives the whites in it: which group holds the one pursuit, and the strikes they had reserved. What they keep per
 * squad goes with the squads (enemies: forgetSquads); the rest hangs on the level and stays true.
 * `groupId`: only this group's hold on the one pursuit (its battle starts over: its old members have left, fresh ones follow under the
 * same id); every other group keeps its own. Its reserved strikes and its places in the search queue need no line: they lapse by themselves.
 */
export function forgetWhites(world: object, groupId?: number): void {
  if (groupId !== undefined) {
    if (PURSUE_SLOT.get(world)?.groupId === groupId) PURSUE_SLOT.delete(world);
    return;
  }
  PURSUE_SLOT.delete(world);
  AMBUSH_SLASHES.delete(world);
  searchBudget.delete(world);
}

/** A court white's return to its post (withdrawnMax). `hidden`: where he has no clear line to it (at its post he
 *  could aim at it before it comes: a hit at every return, for nothing). `close`: s in his clear line it then has to close on him on
 *  foot, its clock not running, while its approach really ends in a strike. `hold`: it stays at the place it came back to and leaves it
 *  only to strike (walking off to look for him it came into his line and was hit, once at every return, for nothing). `mend`: it comes
 *  back whole every time, not only where its court has no place out of his line (the other answer to that; OFF). */
export const COURT_RETURN = { hidden: true, close: 4, hold: true, mend: false };

/** (pursuit) each pursuing group's last strike start: when, and by whom (see PHANTOM_AI.pursueStartGap). */
const pursueLastStart = new WeakMap<object, { t: number; by: PhantomActor }>();
export const PHANTOM_AI = {
  wardClear: 1.0, // m: an appear spot keeps this far from its fort's boss-ward boxes (the Lead's rule for the ward check)
  tryGap: 0.4, // s between appear-point searches (PHANTOM.maxTries of them)
  fallbackRetry: 1.0, // s between searches once the tries ran out (fighting from the ring meanwhile)
  alertFlourish: 0.4,
  // EnemySpawn.ambush (contract; the blades' semantics, a phantoms-only group): hidden and passive until its group springs
  ambushTell: 0.6, // s: the 'ambush' event's tell; a sprung phantom's first vanish waits at least this long
  ambushNoStrike: 0.8, // s after the spring before any strike may START (its vanish + 0.5 s portal tell make it later still)
  ambushFound: 2, // m (XZ; within ambushDy vertically): a player this close to a still-hidden ambusher has FOUND it
  ambushKeep: 3, // m: a found ambusher stays passive while the player remains this close
  ambushDy: 3, // m: the vertical window of the road trigger and of discovery
  // IT LOOKS AND LISTENS (the user ran straight past one that lay in wait; the Mechanics Lead's rules). LOUD = isLoud().
  noticeLoudMul: 2, // × the meter's fill for a LOUD player in view: 1 s at the end of its sight becomes 0.5 s, so no runner crosses it unseen
  noticeLoudFor: 0.2, // s he must have been LOUD for one that lies in wait: a run, never the quick step of a sword stroke (0.08 s, measured)
  noticeAirFor: 1.5, // s after he was last LOUD that a jump out of a run still carries it (a held jump lasts 0.7 s): a long fall is not a run
  noticeHold: 4, // s: a group that noticed him beyond ambushLeash does not let go for that alone before this: time for its vanish, mark and first cut
  noticeRearm: 2, // s out of its sight and hearing before a group that has let go notices him again: longer than any gap in a sprinter's noise
  noticeRearmMax: 4, // s after it let go it may notice him again, though he never left its sight
  noticeNearer: 0.5, // m nearer to a member's post than when it let go: he is coming back, and it may notice him at once (less is a jitter)
  noticeClose: 8, // m from a member's post: whoever is this close when its group lets go is still faced (it stands by, it does not turn its back)
  noticeIdle: 12, // s without a strike announced or a hit of his: such a group is up, but fights him no more (it cannot reach him, or has lost him), and
  // holds no other back. Longer than any pause in a fight (measured: 4.2 s for a group of three, 11.1 s for one alone among trunks)
  noticeShrine: 15, // m round a shrine …
  noticeBossExit: 25, // … and round a boss's exit where one that lies in wait notices nobody (the Lead's 24 m, and a step more)
  noticeHeard: 0.3, // s of hearing a LOUD player before one on patrol is alert, not only suspicious: a run past it, never one footfall
  noticeHeardGap: 0.25, // s of quiet that ends such a hearing: a turn in his run does not (nor a hop: noticeAirFor)
  // THE LEASH (the Mechanics Lead's ruling: an ambush group is tied to its thicket). THE ROAD NEVER SETS MORE THAN ONE
  // GROUP ON HIM: a group sprung by its road trigger (or a squadmate's shout, or its boss) makes every other awake group
  // let go on that tick, and lets go itself when the player has been beyond ambushLeash of its point for ambushLetGo —
  // its living members vanish home and hide, the group re-arms with a fresh cue. WHAT HE WAKES WITH HIS OWN BLADE OR
  // SHURIKEN IS HIS DOING: a hit on a hidden member springs its group at once with its cue, releases nobody, and that
  // group has no distance leash — so two groups are awake together ONLY when his own hit woke the second (their openers
  // still never land within strikeSpacing of each other). 18 m: beyond the farthest hide (17.3 m from its point),
  // so a fight at a hide is never cut; the 1 s hold keeps the edge from flickering.
  // TODO (after the launch; the Mechanics Lead's rulings): (1) an ambusher never repositions to a spot beyond the leash
  // from its group's point, so a player cannot chase them out of their own thicket (today a player who follows them past
  // 18 m makes the group let go and re-spring on re-entry — the forest walk's seed 18); no re-spring cooldown: a cooldown
  // would be safe passage through a let-go group.
  // (2) (the user said yes, after launch) a group's FIRST opener reappears AHEAD of a sprinting player on his line, with
  // its full tell: above run speed (8.5 m/s), at most 8 m ahead (his velocity × the vanish + tell time), within ±60° of
  // his heading, by the ordinary appear checks, today's spot as the fallback — so a sprinter must roll once per group.
  // Five fairness tests (a roll on the tell avoids it; a player who stops or turns is struck at an empty spot, never
  // chased; the tell is in view; never two openers within 0.25 s; a walker unchanged) and the sprinter row again.
  ambushLeash: 18,
  ambushLetGo: 1.0,
  // THE WHITE ASSASSINS' PURSUIT (the Mechanics Lead's design ruling, behind this switch; the contract's
  // `ambush.pursue` / `pursuePath` once the captain lands them). A sprung pursuing group has NO distance leash (neither
  // ambushLeash nor the post leash): it follows him by its own portal sequences. It lets go (cancel with tell, vanish home,
  // re-arm; health kept) when he is inside any fort's seal box or gate box; inside a shrine's clear ground
  // (pursueShrineClear); outside its path's corridor (pursueCorridor) for pursueOutside s CUMULATIVE over the last
  // pursueWindow s; in a kill volume at once; or after pursueNoGround s with no appear point near him (swimming) — while
  // he swims it HOLDS (no strike, it keeps to the road nearest him). ONE GROUP AT A TIME: while a pursuing group is
  // awake, another group's ROAD trigger is held (a sprinter who never fights is chased by the FIRST group only and passes
  // the others); a hit on a hidden member wakes its group (his doing; at most two awake, no third). Its FIRST opener per
  // spring is led along its path ahead of a sprinting player (leadMinSpeed, ≤ leadCap m, within ±leadHalfDeg of his
  // heading; refused → today's spot near him).
  // (THE CONTRACT's numbers — `EnemySpawn.ambush.pursue`, #406 — pinned against its doc by pursuit.test)
  snowPursuit: false, // (the switch: every ambush group pursues along the level's main route — tests / until the field lands)
  pursueCorridor: 25, // m from the nearest segment of `pursuePath` (contract)
  pursueOutside: 3, // s outside the corridor (contract)…
  pursueWindow: 10, // …within the trailing this many s of the pursuit (contract)
  pursueNoGround: 10, // s since the first completed appear search that found nothing (contract)
  pursueHoldRadius: 12, // m: while no appear point exists it keeps to the path point nearest him (ours)
  shrineReach: 4, // m: a resume shrine's reach (the game's checkpoint rule)
  leadMinSpeed: 8.5, // m/s: above run speed
  leadCap: 14, // m ahead at most (the Mechanics Lead: 14 m — a never-dodging sprinter loses 2 pips over the loop, one who rolls 0–1) (his speed × the search → strike time, ≈ 1.65 s: ≈ 20 m at 12.5 m/s)
  leadHalfDeg: 60, // the lead point within this of his heading (the tell on screen)
  patrolPause: 1.5,
  suspiciousPause: 0.6,
  lookSweep: 1.1,
  lookSweepDeg: 70,
  hitRevealRange: 4,
  respawnJump: 6,
  investigateCap: 25,
  strikeSpacing: 0.25, // s: the squad's slash spacing around the phantom's strike (enemies TACTICS.slashSpacing)
  // (pursuit, the Lead's cadence ruling) the minimum gap between strike STARTS (a vanish beginning, a ground leap's tell) by
  // DIFFERENT LIVING members of one pursuing group: a pursuing group presses at a leashed group's rhythm — "they never let
  // go", not "they hit more often". A lone member keeps its own cooldown; a start by a member since dead does not count;
  // it delays a start, never shortens a mark or a tell. Leashed groups and every non-pursuing phantom are untouched.
  pursueStartGap: 2.5,
  maxHold: 2, // s a phantom may stay gone beyond unseenTime waiting for a free slash slot; then it comes back, no strike
  leash: 30, // m (horizontal) from its post: appear points and ground pursuit stay within it
  leashGrace: 2, // s beyond the leash before it walks back
  groundLeapMin: 2.5, // m: the ground-leap fallback commits from this distance…
  groundLeapMax: 6, // …up to this (it closes to ≈ 5 m on foot first)
  restoreRadii: [0.6, 1.2, 1.8, 2.4, 3.0] as readonly number[], // m around where it vanished, 8 bearings each
  holdStallTime: 0.5, // s (pursuit, holding: no portal point exists) inside the ground leap's minimum with no take-off before it strikes from where it stands
  withdrawnMin: 3, // s: a court's white (`ambush.leash`) withdrawn for want of a place stays away at least this long
  withdrawnMax: 30, // s: with no place found all that while, it comes back at its post on foot (so no gate it holds can stay shut for ever)
  placeAsk: 0.5, // s between a court white's searches for a place while it has no strike of its own under way
  exposeMax: 1.0, // s in his clear line, within the last exposeWindow s and since its last place, before a court's white withdraws
  exposeWindow: 6,
  // (WHITE_ARRIVAL.courts) s of the court's blind clock before ONE of its whites may arrive out of his picture, its warning drawn. The
  // Mechanics Lead: a strike BEGINS within 15 s. The longest way there, from the step the clock is due:
  //   3.0  it withdrew on that very step: away for withdrawnMin (its retry interval, fallbackRetry 1.0, runs out inside that)
  // + 0.8  the cue (ambushNoStrike)
  // + 3.8  that one place refused as its portal should open: away for withdrawnMin again, and a second cue
  // = 7.6, and a few steps (the search queue, the step a blind cue waits): 7 + 7.6 + 0.1 = 14.7
  courtBlindAfter: 7,
  areaBlindAfter: 5, // (`pursueArea`) s from the end of its last strike (or its cue), no place in his picture found: then it may arrive out of it, warned of
  // (`pursueArea`, the find it guards taken, he runs: `barsWay`)
  areaLeadCap: 22, // m ahead at most, instead of leadCap: a sprinter's 12.5 m/s x the 1.65 s from the decision to the cut is 20.6
  areaRunRecover: 0.3, // s of recovery once he has run past: with the whole 1.1 s the second strike opens after he is out of the camp
  areaRunPast: 4, // m he must be past it for that, straight or along the path (round a bend he is near and yet gone): nearer, he could still use the opening
  areaPathNear: 4, // m from the path within which he follows it: half a path's width and a roll; farther off he runs straight on
  areaCrossDeg: 80, // a runner this square to the path crosses it and does not follow it (the bend of a path turns him by less)
  areaSolidClear: 1.2, // m from where a runner will be as its body turns solid: two bodies, and what he may turn aside until then
  areaOpen: 0.9, // m inside open ground at every place it arrives at: the sakura maze's path is open to 1.9 m from its line, its lowest sprays hang from about 1.1
  areaBesideDeg: 70, // a place this far off his way, seen from the led point, is taken first: from straight ahead it lands 1.1 m before him, and he is past it 0.1 s later
  perchPhaseOut: 2.0, // s with no valid strike of any kind against a visible, engaged player before it phases out and holds
  fallbackStallTime: 3, // s inside the ground leap's minimum with no valid take-off before it strikes from where it stands
  /** THE HUNT (the contract's `Hunt`): its radii, thresholds and slots (hunt.ts) */
  hunt: HUNT,
} as const;

/** GameEvents.teleportCancelled reasons this actor emits. */
export type TeleportCancelReason = 'hit' | 'death' | 'lost' | 'blocked' | 'timeout' | 'landing-blocked';
export type TeleportCancelled = GameEvents['teleportCancelled'];
function emitTeleportCancelled(ctx: SimContext, e: TeleportCancelled & { reason: TeleportCancelReason }): void {
  ctx.events.emit('teleportCancelled', e);
}

/** 'limbo': a cancelled teleport with no safe spot to come back to yet (non-physical until one exists). */
type Seq = 'none' | 'vanish' | 'gone' | 'tell' | 'leap' | 'recover' | 'limbo';
/** 'down' / 'getUp': knocked down by a leg sweep (KNOCKDOWN): cannot act; hits never extend it. */
type React = 'none' | 'hurt' | 'stagger' | 'down' | 'getUp' | 'launched';
export type PhantomRole = 'guard' | 'patrol' | 'return' | 'investigate' | 'search' | 'chase' | 'ring' | 'sequence';

export interface PhantomDebug {
  awareness: Awareness;
  role: PhantomRole;
  seq: Seq;
  seqT: number;
  presence: number;
  react: React;
  meter: number;
  lastKnown: Vec3 | null;
  /** The last appear-point search (candidates with their verdicts, the view used, the chosen point). */
  search: AppearSearch | null;
  appearAt: Vec3 | null;
  leapTo: Vec3 | null;
  tries: number;
  fallback: boolean;
  /** The current strike is the ground leap (fallback), not a portal. */
  ground: boolean;
  cooldown: number;
  holdsStrike: boolean;
  holdsMelee: boolean;
  leashOut: number;
  searches: number;
  takeoff: Vec3 | null;
}

/**
 * S4: at most SEARCHES_PER_STEP full appear searches per fixed step per Sim (keyed by its physics world), FIFO-fair:
 * a deferred phantom keeps its place in the queue and is served first on a later step. A deferred search does not
 * advance the search seed, the failure counter or the cooldown and holds no lock. Deterministic (no wall clock).
 * One that bars a runner's way (`barsWay`) takes the WHOLE step: its search is the dearest, and Perf's limit is one such a step. Who comes
 * second waits for the next; nobody behind it in the queue goes first.
 */
export const SEARCHES_PER_STEP = 2;
const searchBudget = new WeakMap<
  object,
  { time: number; used: number; battles: Set<number>; queue: { id: number; lastAsk: number; whole: boolean; battle: number | null }[] }
>();
function battleSearchTaken(ctx: SimContext, battle: number): boolean {
  const b = searchBudget.get(ctx.physics);
  return !!b && b.time === ctx.time && b.battles.has(battle);
}
function takeSearch(ctx: SimContext, id: number, whole = false, battle: number | null = null): boolean {
  let b = searchBudget.get(ctx.physics);
  if (!b) searchBudget.set(ctx.physics, (b = { time: NaN, used: 0, battles: new Set(), queue: [] }));
  if (b.time !== ctx.time) {
    b.time = ctx.time;
    b.used = 0;
    b.battles.clear();
    b.queue = b.queue.filter((q) => q.lastAsk >= ctx.time - 1.5 * ctx.dt); // drop those that stopped asking
  }
  let me = b.queue.find((q) => q.id === id);
  if (!me) b.queue.push((me = { id, lastAsk: ctx.time, whole, battle }));
  me.lastAsk = ctx.time;
  me.whole = whole;
  me.battle = battle;
  if (battle !== null && b.battles.has(battle)) return false; // 1 search/step per battle (Lead 5a1519e7)
  const ahead = b.queue.indexOf(me);
  if (b.used >= SEARCHES_PER_STEP || ahead >= SEARCHES_PER_STEP - b.used) return false;
  if (battle !== null && b.queue.slice(0, ahead).some((q) => q.battle === battle)) return false; // preserve FIFO within a battle
  if (whole ? b.used > 0 || ahead > 0 : b.queue.slice(0, ahead).some((q) => q.whole)) return false;
  b.queue.splice(ahead, 1);
  b.used += whole ? SEARCHES_PER_STEP : 1;
  if (battle !== null) b.battles.add(battle);
  return true;
}

/** One phantom per squad sequences at a time: the squad → phantom id holding the "teleport" lock. */
const seqLock = new WeakMap<Squad, number>();
/** A member that wants the lock with PRIORITY (the Hollow Ronin's strikes): phantoms do not start while it waits. */
const seqPriority = new WeakMap<Squad, number>();

/**
 * THE squad teleport-attack lock, shared by phantoms and the Hollow Ronin: one teleport ATTACK sequence at a time in a
 * squad. A member takes part by implementing `sequencing()`; a priority member's pending claim blocks new phantom
 * sequences. Evades are not sequences and never take it.
 */
export interface TeleportSequencer {
  readonly id: number;
  alive(): boolean;
  sequencing(): boolean;
}
const isSequencer = (a: unknown): a is TeleportSequencer => !!a && typeof (a as Partial<TeleportSequencer>).sequencing === 'function';
/** Is the lock free for `id` (no other member sequencing; no other priority claim when `respectPriority`)? */
export function teleportLockFree(sq: Squad, id: number, respectPriority = true): boolean {
  const holder = seqLock.get(sq);
  if (holder !== undefined && holder !== id) {
    const other = sq.members.get(holder);
    if (isSequencer(other) && other.sequencing()) return false;
  }
  if (respectPriority) {
    const pri = seqPriority.get(sq);
    if (pri !== undefined && pri !== id) {
      const want = sq.members.get(pri);
      if (want && want.alive()) return false;
    }
  }
  return true;
}
/** Take the lock (callers check teleportLockFree first). */
export function claimTeleportLock(sq: Squad, id: number): void {
  seqLock.set(sq, id);
  if (seqPriority.get(sq) === id) seqPriority.delete(sq);
}
export function releaseTeleportLock(sq: Squad, id: number): void {
  if (seqLock.get(sq) === id) seqLock.delete(sq);
  if (seqPriority.get(sq) === id) seqPriority.delete(sq);
}
/** A priority member announces (or withdraws) that it wants the lock as soon as it is free. */
export function wantTeleportLock(sq: Squad, id: number, want: boolean): void {
  if (want) seqPriority.set(sq, id);
  else if (seqPriority.get(sq) === id) seqPriority.delete(sq);
}
/**
 * STRIKE INTERVALS (emulates `Squad.reserveInterval(key, ownerId, from, to)` from rn/enemies until it is on main — TODO:
 * replace with it): an owner reserves the whole window in which its strike may touch the player (the Ronin's iai dash);
 * a phantom may not land a strike within the squad's slash spacing of another owner's window.
 */
const intervals = new WeakMap<Squad, Map<number, { from: number; to: number }>>();
export function reserveInterval(sq: Squad, ownerId: number, from: number, to: number): void {
  let m = intervals.get(sq);
  if (!m) intervals.set(sq, (m = new Map()));
  m.set(ownerId, { from, to });
}
export function cancelInterval(sq: Squad, ownerId: number): void {
  intervals.get(sq)?.delete(ownerId);
}
/**
 * (B-RESUME) A FRESH actor taking its squad finds a DIFFERENT member under its own id — its predecessor, removed by the
 * game's resume (the unbeaten boss's whole group re-spawned from the same spawns): drop every claim keyed by that id so
 * the fresh actor inherits nothing — melee / throw / climb tokens, ring slot, slash reservation, the squad's intervals,
 * this module's teleport lock / priority and strike interval. Call BEFORE `join`.
 */
export function purgePredecessor(sq: Squad, self: { id: number; groupId?: number }, ctx: SimContext): void {
  const prev = sq.members.get(self.id);
  if (!prev || prev === (self as unknown)) return;
  // (B-RESUME.4) the id claim (boss/shared/liveIds) has already made this instance the id's owner, so a different member
  // under the id is its predecessor — removed, retired or dead — and only its claims are dropped
  void ctx;
  releaseClaimsOf(sq, self.id);
}
/** Every claim keyed by `id` in `sq`: melee / throw / climb tokens, ring slot, slash reservation, the squad's intervals,
 *  this module's teleport lock / priority and strike interval (the retire of an actor, or its removed predecessor). */
export function releaseClaimsOf(sq: Squad, id: number): void {
  sq.release(id);
  sq.cancelSlash(id);
  sq.releaseIntervalsOf(id);
  releaseTeleportLock(sq, id);
  cancelInterval(sq, id);
}
/** May `id` land a strike at `at` (not within `spacing` of another owner's reserved window)? */
export function intervalAllows(sq: Squad, id: number, at: number, spacing = 0.25): boolean {
  const m = intervals.get(sq);
  if (!m) return true;
  for (const [owner, w] of m) {
    if (owner === id || !sq.members.has(owner)) continue;
    if (at > w.from - spacing && at < w.to + spacing) return false;
  }
  return true;
}
/** Tests / debug: an owner's reserved window. */
export function intervalOf(sq: Squad, ownerId: number): { from: number; to: number } | null {
  return intervals.get(sq)?.get(ownerId) ?? null;
}

/** Tests: the raw lock record (whoever claimed it last and has not released it) and the pending priority claim. */
export function teleportLockRecord(sq: Squad): { holder: number | null; priority: number | null } {
  return { holder: seqLock.get(sq) ?? null, priority: seqPriority.get(sq) ?? null };
}
/** Which member holds the lock while sequencing (debug / tests). */
export function teleportLockHolder(sq: Squad): number | null {
  const holder = seqLock.get(sq);
  if (holder === undefined) return null;
  const other = sq.members.get(holder);
  return isSequencer(other) && other.sequencing() ? holder : null;
}

const deg = (d: number) => (d * Math.PI) / 180;
/** s from the decision for a portal strike (its vanish begins) to its cut */
const DECISION_TO_CUT = PHANTOM.vanishTime + PHANTOM.unseenTime + PHANTOM.appearTell + PHANTOM.leapTime;

/** THE boss-ward clearance for a phantom-sized spot (the phantoms' appear spots and the Shogun master's phantom echoes):
 *  `q` keeps ≥ PHANTOM_AI.wardClear m from — and is never inside — every ward box of `fort` (no fort, no wards: clear). */
export function wardClearOf(fort: { wards?: readonly { min: Vec3; max: Vec3 }[] } | null | undefined, q: Vec3): boolean {
  const wards = fort?.wards;
  if (!wards?.length) return true;
  return wards.every((w) => Math.hypot(Math.max(w.min.x - q.x, 0, q.x - w.max.x), Math.max(w.min.z - q.z, 0, q.z - w.max.z)) >= PHANTOM_AI.wardClear);
}

/** Is the player standing (on the ground or a top), not in the air? (the view's own flag) */
function playerStanding(p: Actor): boolean {
  const v = (p as unknown as { view?: () => { grounded?: boolean } }).view?.();
  return !!v && v.grounded === true;
}

export class PhantomActor implements EnemyActor, Hunter {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  /** Includes runtime waves whose spawns need not be in the original roster. */
  readonly fodder: boolean;
  readonly health: Health;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly variance: { speed: number; cooldown: number };
  private post: Vec3;
  /** #470: where it goes if every exit off an un-standable top is blocked (its validated spawn). */
  private readonly topHome: Vec3;
  private readonly postYaw: number;
  private readonly drills: boolean;
  private order: ReturnType<typeof drillOrder>;
  /** Its post as its spawn has it (`post` may move): where `restart` puts it. */
  private readonly firstPost: Vec3;
  private route: Vec3[] | null;
  private routeIdx = 0;
  private routePause = 0;

  // body
  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };

  // perception
  private aware: Awareness = 'unaware';
  private meter = 0;
  private seen = false;
  private heard = false;
  private sinceSeen = Infinity;
  private lastKnown: Vec3 | null = null;
  private lastKnownVel: Vec3 = { x: 0, y: 0, z: 0 };
  private lastKnownTime = -Infinity;
  private stim: Vec3 | null = null;
  private suspPause = 0;
  private rearStartle = 0;
  rearInquiry?: 'heard' | 'seen';
  private ambushSprung = false;
  private suspTime = 0;
  private arrived = false;
  private lookT = 0;
  private lookBase = 0;
  private lookSide: 1 | -1 = 1;
  private searchT = 0;
  private returning = false;
  private flourish = 0;
  private shoutIn: number | null = null;
  private alertReason: AlertReason = 'sight';
  private prevPlayerPos: Vec3 | null = null;
  private respawned = false;
  private unlisten: (() => void) | null = null;
  /** EnemySpawn.ambush: lies in wait (contract). Null = an ordinary phantom (no change). */
  readonly ambush: { at: Vec3; radius: number; pursue?: boolean; pursuePath?: string | string[]; armAfter?: number[]; leash?: Box3; unseen?: boolean; guardOnly?: boolean } | null;
  private readonly snowAssassin: boolean;
  /** (ambush) the player FOUND it while hidden (within ambushFound; kept within ambushKeep): passive and assassinable */
  private found = false;
  /** (ambush) the player hit something else after finding it: it joins the sprung ambush */
  private hitOther = false;
  private unlistenAmbush: (() => void) | null = null;
  /** (ambush) the player respawned at a shrine (`playerRespawn` — never a hazard return): re-hide on the next update */
  private rehideDue = false;
  /** (lying in wait) it notices him on this step: it hears him run, or its meter is full and it sees him */
  private noticing = false;
  /** (lying in wait) STANDING BY: it has noticed him, and another group's fight with him holds it back; or its own group has just let go of
   *  him within noticeClose of its post. It turns to him at its post, begins
   *  nothing, and cannot be found or assassinated (but by a phased one) — and when it last saw or heard him. */
  private standsBy = false;
  private standsBySensed = 0;
  /** (lying in wait) it sees or hears him on this look. Apart from the clock above, which a let-go starts without either. */
  private senses = false;
  /** (on patrol) s it has heard him LOUD, and s since it last did (PHANTOM_AI.noticeHeard / noticeHeardGap) */
  private heardFor = 0;
  private heardGap = 0;
  /** (on patrol) how loud he is, as it keeps it (loudRadius) */
  private readonly loudness: Loudness = { s: 0, r: 0, at: -Infinity };
  private playerId: number | null = null;
  private role: PhantomRole = 'guard';
  // ---- THE HUNT (the contract's `Hunt`; huntController.ts) — all inert for a phantom that is not a valid hunter
  /** the hunt its spawn names (`ambush.hunt`) */
  private readonly huntNamed: number | null;
  /** a member of a VALID hunt group (MEMBERSHIP, judged from the level's authored spawns) */
  /** an authored hunt member (a valid hunt group): a HUNTER, except while its group ANSWERS from outside the bounds */
  private readonly huntAuthored: boolean;
  /** (FROM OUTSIDE — the Lead's ruling) its group answers a player who hurt it from outside the bounds as main's ORDINARY
   *  LEASHED AMBUSH: no hunt, main's own spring / strike / leash / let-go code, an ANSWER LEASH from its post */
  private huntAnswer = false;
  /** set by its controller every step: he may not target or damage it now (the glade's truce; asleep beyond its answer
   *  leash of him while he is outside) */
  private huntUntouchable = false;
  get hunter(): boolean {
    return this.huntAuthored && !this.huntAnswer;
  }
  /** its hunt's controller (resolved on its first step) */
  private hc: HuntController | null = null;
  private hRole: HuntRole = 'asleep';
  /** a phased SHADOW: gone, harmless, untargetable, no search of its own (the controller draws it or keeps it home) */
  private huntShadow = false;
  /** the controller's draw point (a drawn shadow), or null */
  private huntDrawn: Vec3 | null = null;
  /** the wake cue's time (no telegraph before HUNT.noStrike after it) */
  private huntWakeT = -Infinity;
  /** THE LED CUT: committed when its mark opens against a fast-moving player — where he will be when it lands if he keeps
   *  the velocity he had then; the leap aims there (a stop, a turn or a roll leaves him outside it) */
  private huntAim: Vec3 | null = null;
  /** (THE HUNT: `aim`, view only) where its open strike will cut — published every step from its mark to its cut's step */
  /** (THE HUNT: `strikeAim`) the cut pose its open strike implies, as computed on the step `t` (the launch's own
   *  computation during the tell, the leap's landing or stop, the cut's own pose); the VIEW publishes it only while the
   *  live state is an open strike that can still cut, and only if computed on this very step (huntAimOpen) */
  private huntAimView: { pos: Vec3; yaw: number; t: number } | null = null;
  /** the sim time of this hunter's latest update, and of its latest executed cut */
  private huntUpdT = -Infinity;
  private huntCutStepT = -Infinity;
  /** (THE HUNT: the owed answer) how its last marked strike ended: its cut resolved, HIS applied hit cancelled it (or
   *  killed it during it), or anything else (a third party's hit, a blocked landing, …) — null while one is open */
  private huntEnd: 'cut' | 'his' | 'other' | null = null;
  /** (BREAKING THE TRUCE) its current tell opened while the truce was broken: it plays out, inside a glade or not */
  private huntTellBroken = false;

  // the teleport sequence
  private squad: Squad | null = null;
  private seq: Seq = 'none';
  private seqT = 0;
  private presence = 1;
  private untilVanish = 0; // s: first-vanish delay, then the cooldown
  private nextTry = 0; // s until the next appear search
  private tries = 0;
  private fallback = false;
  private searchCount = 0;
  private lastSearch: AppearSearch | null = null;
  private seqFrom: Vec3 | null = null;
  private appearAt: Vec3 | null = null;
  private leapFrom: Vec3 | null = null;
  private leapTo: Vec3 | null = null;
  private leapStopped = false;
  /** Its landing failed the full landing-pose check at the end of the leap (something arrived under it): no strike. */
  private landBlocked = false;
  private hitOnce = new HitOnce();
  private holdsStrike = false;
  private holdsMelee = false;
  private ground = false;
  private lastPortal: Vec3 | null = null;
  // ---- A PURSUIT TIED TO AN AREA (`ambush.pursueArea`; the Mechanics Lead) — all inert for a group without one
  /** its group's boxes, or null (set each step, and before a hit is judged) */
  private area: readonly Box3[] | null = null;
  private readonly room?: readonly Box3[];
  private readonly roomPair: boolean;
  private roomMark?: { at: Vec3; until: number };
  private roomBlows = 0;
  private roomBlinkAt = -Infinity;
  private roomReply = false;
  /** the step's context, for its search filters (`openGround`) */
  private areaCtx: SimContext | null = null;
  /** … its answers on this step */
  private readonly openSeen = new Map<string, boolean>();
  private openAt = NaN;
  private openOf: Level | null = null;
  private openLevel: Level | null = null;
  /** his hit from outside the area sent it away: gone, untargetable. A fighter until he is inside again; one that waited (unaware) lies
   *  at its post again as soon as he is inside */
  private areaAway = false;
  /** hit from outside in its committed leap by a light blow, which stops no leap: it goes when the leap is over */
  private areaDue = false;
  /** s since its last strike was over, or since its cue, he not hidden (`areaBlindAfter`) */
  private placeT = 0;
  private placeOn = false;
  /** a find inside its boxes was taken: judged on its next step (`findCue`) */
  private findDue = false;
  private leashOut = 0;
  private stretch: LeashStretch | null = null;
  private otherPosts?: EnemySpawn[];
  private knockImmuneUntil = -Infinity;
  private juggles = 0; // air hits that lifted it in this launch
  private clock = 0; // the sim time of its last update (launchable() has no context)
  private getUpFor: number = KNOCKDOWN.getUp; // this get-up's length (LAUNCH.landGetUp after a launch)
  /** Ground-leap fallback below its minimum range: the take-off point it walks to, re-picked every so often. */
  private takeoff: Vec3 | null = null;
  private takeoffAge = 0;
  private fallbackStall = 0;
  /** Full appear searches run (S4 accounting). */
  private searches = 0;
  private readonly fort: Fort | null;
  private gateClosed = false;
  private unlistenGate: (() => void) | null = null;
  /** (B-RESUME.2) the player's alive → dead transition is seen on its own update (a death reset; a living leash is not) */
  /** (ambush) its world (the physics), for the strike spacing shared across ambush groups */
  private world: object | null = null;
  private playerWasAlive = true;
  /** (B-RESUME.2 C) removed from the sim by the game (`retire`): nothing of this instance acts any more */
  retired = false;
  /** (B-RESUME.3) a second LIVE actor with an id already live in this sim: rejected before it registers anything — inert */
  inert = false;
  private idClaimed = false;

  // reactions / death
  private react: React = 'none';
  private reactT = 0;
  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  /** The clip's time — MAIN's clock exactly: 0 on the update its clip changes, else + the step's ACTUAL dt (hit-stop
   *  scales it). (E-SLEEP, Sol #448 r3) added ONCE PER SIM STEP by whichever sees the step first: updateAnim on an awake
   *  step, canSleep on a step it sleeps through (core asks it every step, with that step's own dt, before any update) —
   *  so a thinned update's summed dt is never added twice, and the view is the same asleep or awake. */
  private animTime = 0;
  private animStep = -Infinity;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
    level: Level | null = null,
  ) {
    this.fort = level ? fortOf(level, spawn) : null;
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    const battle = level && battleOf(level, this.groupId);
    if (battle?.room) this.room = battle.ground;
    this.roomPair = !!battle?.room && (battle.lanes?.blades ?? 1) >= 2;
    this.huntNamed = huntOfSpawn(spawn.ambush);
    this.huntAuthored = spawn.class === 'phantom' && isHuntMember(level, this.huntNamed, spawn.groupId);
    // (pursuit: the contract's `pursue` / `pursuePath` kept when the spawn carries them)
    const amb = spawn.ambush;
    this.ambush = amb ? { at: { ...amb.at }, radius: amb.radius, ...(amb.pursue !== undefined ? { pursue: amb.pursue } : {}), ...(amb.guardOnly ? { guardOnly: true } : {}), ...(amb.pursuePath !== undefined ? { pursuePath: amb.pursuePath } : {}), ...(amb.armAfter ? { armAfter: [...amb.armAfter] } : {}), ...(amb.leash ? { leash: { min: { ...amb.leash.min }, max: { ...amb.leash.max } } } : {}), ...(amb.unseen ? { unseen: true } : {}) } : null;
    this.snowAssassin = !!spawn.snowAssassin;
    // the snow assassin (the Lead's ruling, PHANTOM.snow): TOUGHER (and, in endSequence, MORE OFTEN); everything else
    // — strikeDamage, appearTell, the leap, recover, firstVanishDelay, the spacing, the leash, the found-first kill — is
    // the plain phantom's
    this.fodder = !!spawn.fodder;
    const hp = this.ambush ? PHANTOM.snow.hp : PHANTOM.hp;
    // Yard ranks keep the offscreen warning rule, not the garden's health cap.
    this.health = new Health(this.fodder && spawn.debugHp === undefined && !(level && battleOf(level, this.groupId)?.yard) ? Math.min(hp, FODDER_HP) : hp);
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.topHome = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.drills = spawn.rest === 'drill';
    const route = spawn.patrol?.map((p) => ({ ...p })) ?? [];
    if (route.length === 1) {
      this.post = route[0];
      this.route = null;
      this.returning = distXZ(this.pos, this.post) > 0.3;
    } else this.route = route.length > 1 ? route : null;
    this.firstPost = { ...this.post };
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x7a3f) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    this.variance = classVariance(spawn.id);
    void this.deps;
    if (this.ambush?.unseen) this.goUnseen();
  }

  // ---------------------------------------------------------------- Actor basics
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  bounds(): Box3 {
    return this.boundsMemo.get(this.pos, R, H);
  }
  private readonly boundsMemo = new BoundsMemo();
  /** False while dead, or while its presence is below PHANTOM.hittablePresence (no body to hit, push or lock on). */
  alive(): boolean {
    if (this.inert) return false;
    return !this.dead && this.bodyPresent();
  }
  private bodyPresent(): boolean {
    if (this.withdrawn()) return false; // (from the first tick of its withdrawal: nothing hits or bumps into what is fading)
    return this.presence >= PHANTOM.hittablePresence - 1e-9;
  }
  /** shared/separation BodyContact: no body in the world while vanished (pushes nobody, is pushed by nobody). */
  get noBodyContact(): boolean {
    return !this.dead && !this.bodyPresent();
  }
  /** (THE HUNT; the Mechanics Lead's ruling) a member's body blocks HIM only while he can hit it: none for him from the step it
   *  turns untargetable (into a shadow, its body still fading) until it is targetable again. Hunt members only. */
  get noPlayerContact(): boolean {
    return this.hunter && this.untargetableNow();
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness(): Awareness {
    return this.aware;
  }
  /** Light enemy: unaware and not standing by, or the attacker is PHASED (it cannot perceive him) — with the assassination geometry.
   *  (One that lies in wait looks and listens: whoever it has noticed finds it risen or standing by.) */
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.openToApproach(attacker, true) && assassinationOpening(attacker, this) !== null;
  }
  openToApproach(attacker: Actor, contact = false): boolean {
    if (!contact && this.ambush && this.aware === 'unaware') return false; // do not reveal a waiting group
    return this.alive() && ((isUnawareForAssassination(this.awareness()) && !this.ambushSprung && !this.standsBy) || isPhased(attacker));
  }
  isDead(): boolean {
    return this.dead;
  }

  debug(): PhantomDebug {
    return {
      awareness: this.aware,
      role: this.role,
      seq: this.seq,
      seqT: this.seqT,
      presence: this.presence,
      react: this.react,
      meter: this.meter,
      lastKnown: this.lastKnown ? { ...this.lastKnown } : null,
      search: this.lastSearch,
      appearAt: this.appearAt ? { ...this.appearAt } : null,
      leapTo: this.leapTo ? { ...this.leapTo } : null,
      tries: this.tries,
      fallback: this.fallback,
      ground: this.ground,
      cooldown: this.untilVanish,
      holdsStrike: this.holdsStrike,
      holdsMelee: this.holdsMelee,
      leashOut: this.leashOut,
      searches: this.searches,
      takeoff: this.takeoff ? { ...this.takeoff } : null,
    };
  }

  // ---------------------------------------------------------------- awareness
  private setAwareness(ctx: SimContext, level: Awareness, reason: AlertReason): void {
    if (this.aware === level) return;
    this.aware = level;
    if (level !== 'suspicious') this.rearInquiry = undefined;
    this.steer.resetEpisode();
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level, reason });
  }
  private know(at: Vec3, vel: Vec3 | null, time: number): void {
    if (time < this.lastKnownTime) return;
    this.lastKnown = { ...at };
    this.lastKnownVel = vel ? { x: vel.x, y: 0, z: vel.z } : { x: 0, y: 0, z: 0 };
    this.lastKnownTime = time;
  }
  private becomeSuspicious(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.arrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = PHANTOM_AI.suspiciousPause;
    this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious', reason);
  }
  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec3 | null, vel: Vec3 | null = null, time = ctx.time): void {
    if (at) this.know(at, vel, time);
    this.rearStartle = 0;
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware === 'alert') return;
    this.alertReason = reason;
    this.flourish = this.react !== 'none' ? 0 : PHANTOM_AI.alertFlourish;
    if (at) this.wantYaw = yawToward(this.pos, at);
    this.returning = false;
    this.untilVanish = PHANTOM.firstVanishDelay;
    this.tries = 0;
    this.nextTry = 0;
    this.fallback = false;
    this.setAwareness(ctx, 'alert', reason);
    if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
  }
  private becomeSearching(ctx: SimContext): void {
    this.abortSequence(ctx);
    this.blind.length = 0;
    this.meter = 0.5;
    this.searchT = 0;
    this.arrived = false;
    this.setAwareness(ctx, 'searching', this.alertReason);
  }
  /** Its search (or its look at a noise) has found nothing: it turns unaware and goes home. A COURT's risen white does not while he is
   *  alive inside its court (the Mechanics Lead: one of them lost him 0.7 m behind its back and stood there for good): it WITHDRAWS, and
   *  comes back by the withdrawn whites' own rules. */
  private giveUp(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!this.courtBox || !p || !this.nearHome(p.pos) || this.squad?.ambushAt == null || this.seq !== 'none') return this.becomeUnaware(ctx);
    this.withdrawSearching(ctx);
  }
  private withdrawSearching(ctx: SimContext): void {
    this.searchT = this.suspTime = 0; // (back again, it has a whole search before it gives up once more)
    this.arrived = false;
    this.stim = null;
    if (this.aware !== 'searching') this.setAwareness(ctx, 'searching', this.alertReason);
    this.hasPlace();
    this.blind.length = 0;
    this.perchOut(ctx);
  }
  private becomeUnaware(ctx: SimContext): void {
    this.releaseSquad();
    this.meter = 0;
    this.rearStartle = 0;
    this.ambushSprung = false;
    this.stim = null;
    this.returning = true;
    this.routePause = 0;
    this.setAwareness(ctx, 'unaware', this.alertReason);
  }

  // ---------------------------------------------------------------- ambush (EnemySpawn.ambush)
  /** True while it lies in wait (passive). The group's latch is its squad's `ambushAt` (a phantoms-only group). */
  private ambushTick(ctx: SimContext): boolean {
    if (this.aware !== 'unaware' || !this.ambush) return false;
    if (this.areaAway) return true; // (`pursueArea`: sent away by his hit from outside; its group may rise meanwhile, it joins when it is back)
    const sq = this.squad!;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.ensureAmbushListeners(ctx);
    if (!p) return sq.ambushAt === null || this.heldDown(ctx);
    if (this.heldDown(ctx)) return !this.comesUp(ctx, p); // (a battle's `up`: a free place calls it, not its circle)
    if (this.edge(ctx, p)) return sq.ambushAt === null || this.unseenNow; // (he is beyond its battle's edge: hidden it lies still, risen it goes home)
    this.resolveGroup(ctx); // ONCE per step for the whole group, whatever the update order
    if (sq.ambushAt === null) {
      this.hitOther = false;
      return true; // lying in wait
    }
    // sprung: a FOUND one stays passive while the player stays close — unless he has hit something else
    if (this.found && !this.hitOther) return true;
    this.springNow(ctx);
    return false;
  }
  /** (ambush / pursuit) its event listeners — registered once, whatever its awareness (Sol r4: a member alerted by a
   *  cold arbitration before its first update still hears the pursuit's end events). */
  ensureAmbushListeners(ctx: SimContext): void {
    if (this.unlistenAmbush || !this.ambush) return;
      // (pursuit) (b) / (e): a hazard or water return, or his death, ends the pursuit; a respawn re-arms every hidden
      // group so a trigger he respawned inside must be left first
      const offs = [
        ctx.events.on('playerReturned', (e) => {
          if (e.reason !== 'unstuck' && this.squad && PURSUE_SLOT.get(ctx.physics)?.sq === this.squad) PURSUE_END.add(this.squad);
        }),
        ctx.events.on('playerDied', () => {
          if (this.squad && PURSUE_SLOT.get(ctx.physics)?.sq === this.squad) PURSUE_END.add(this.squad);
        }),
        ctx.events.on('playerRespawn', () => {
          if (this.squad && this.squad.ambushAt === null) AMBUSH_REARM.set(this.squad, 'check');
        }),
        ctx.events.on('findTaken', (e) => {
          if (this.area && !this.dead && this.inArea(e.pos)) this.findDue = true;
        }),
      ];
      const offHit = ctx.events.on('hit', (e) => {
        if (this.found && ctx.player && e.attackerId === ctx.player.id && e.targetId !== this.id) this.hitOther = true;
      });
      this.unlistenAmbush = () => {
        offHit();
        for (const o of offs) o();
      };
  }
  /** The flagged, living members of this phantom's ambush group. */
  private ambushGroup(ctx: SimContext): PhantomActor[] {
    return ctx.actors.filter((a): a is PhantomActor => a instanceof PhantomActor && a.groupId === this.groupId && !!a.ambush && (a.alive() || a.unseenNow) && !a.retired);
  }
  // ---- `ambush.unseen`: NOT THERE until its group rises. It waits exactly as a phased-out phantom holds — 'gone', presence
  // 0, no body, untargetable, every hit refused — with its HP and its place kept (its gate counts it), and it never runs its
  // sequence while it lies in wait. It rises by the MARKED, NON-ATTACK return at its post; its strikes follow as any phantom's.
  /** It lies in wait unseen now. */
  private get unseenNow(): boolean {
    return !!this.ambush?.unseen && !this.dead && this.aware === 'unaware' && this.seq === 'gone';
  }
  /** (a battle) It waits unseen and may not rise with its group: it stands by, or its battle has `up` (then a free place calls it). */
  private heldDown(ctx: SimContext): boolean {
    return this.unseenNow && this.bound(ctx) && (standsByNow(ctx.physics, this) || !!battleOf(ctx.level, this.groupId)?.up);
  }
  /** (Battle.up) Does it rise now? The battle has begun (one of them is awake, or nobody is up and he stands on its ground) and there is
   *  a free place. The squad counts them one after another, so two never take the last place in one step. True: it rises in this step. */
  private comesUp(ctx: SimContext, p: Actor): boolean {
    const b = battleOf(ctx.level, this.groupId), sq = this.squad!;
    if (!b || standsByNow(ctx.physics, this) || this.edge(ctx, p) || this.prerequisiteLives(ctx) || battleSearchTaken(ctx, this.groupId)) return false;
    const mates = ctx.actors.filter((a): a is EnemyActor => a !== this && isEnemyActor(a) && a.groupId === this.groupId);
    const up = mates.filter((a) => a.hp() > 0 && !(a instanceof PhantomActor && (a.unseenNow || a.retired)));
    const awake = (a: EnemyActor) => a.awareness() === 'alert' || a.awareness() === 'searching';
    // (without a ground: he stands in its circle, or one of them has fallen and he is still within its leash)
    const near = () => (b.ground ? onGround(b.ground, p.pos.x, p.pos.z) : distXZ(p.pos, this.ambush!.at) <= this.ambush!.radius || (mates.some((a) => a.hp() <= 0) && this.nearHome(p.pos)));
    if (!(up.some(awake) || (!up.length && near())) || !sq.mayRise(ctx, this.id)) return false;
    if (sq.ambushAt === null) this.wakeGroup(ctx, false); // (the cue, once)
    this.springNow(ctx, true);
    return true;
  }
  private goUnseen(): void {
    this.seq = 'gone';
    this.seqT = 0;
    this.presence = 0;
    this.phaseOut = true;
    this.seqFrom = { ...this.pos };
  }
  /** Its arrival has begun: once it stands there, its first vanish comes as after any spring (not a full cooldown later). */
  private rising = false;
  /** The rise: its portal's mark opens now at its post or, when he stands within an ordinary arrival's distance of that or
   *  it is not free, at the nearest point that is valid (the arrival's own checks, inside its box, clear of its mates'
   *  marks). None: it holds out of sight until an ordinary marked arrival exists. */
  private rise(ctx: SimContext, group: PhantomActor[]): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const filter = this.appearFilter(this.post);
    const free = (q: Vec3) =>
      (!p || distXZ(q, p.pos) >= PHANTOM.appearDistMin - 1e-6) &&
      group.every((m) => m === this || m.unseenNow || distXZ(q, m.appearAt ?? m.pos) >= 2 * R + 0.5) &&
      this.spotOk(ctx, q, filter) &&
      landingOk(ctx, q);
    const ok = (q: Vec3) => Math.abs(q.y - this.post.y) <= 1.5 && free(q);
    let at: Vec3 | null = null;
    // (a member of a battle rises where the player sees its portal, if there is such a place)
    if (p && this.bound(ctx) && battleOf(ctx.level, this.groupId)) {
      if (!takeSearch(ctx, this.id, false, this.groupId)) {
        this.rising = true;
        (this.postAt = ctx.time + PHANTOM_AI.withdrawnMax), (this.refused = 0);
        this.backToHold(ctx);
        this.perchRetryAt = ctx.time + ctx.dt;
        return;
      }
      const okInView = (q: Vec3) => free(q) && this.shownAt(ctx, p, q);
      at = (searchInFrame(ctx, this, p, { ...p.pos }, okInView) ?? searchAppearPoint(ctx, this, p, { ...p.pos }, this.id * 1000 + this.searchCount++, okInView, true, { allowView: true })).chosen?.pos ?? null;
    }
    for (let r = 0; r <= 12 && !at; r++)
      for (let i = 0; i < (r ? 16 : 1) && !at; i++) {
        const a = this.postYaw + (i * Math.PI) / 8;
        const g = groundAtLanding(ctx, this.post.x + Math.sin(a) * r, this.post.z + Math.cos(a) * r, this.post.y + 1.5);
        if (g && ok(g)) at = g;
      }
    this.rising = true;
    (this.postAt = ctx.time + PHANTOM_AI.withdrawnMax), (this.refused = 0); // (blocked, or nowhere to rise: it is away from now, never for ever)
    if (!at) return this.backToHold(ctx);
    this.seqFrom = { ...at };
    this.appearAt = at;
    this.perchReturn = true; // (its mark blocked before it turns physical: back out of sight, never an unmarked body)
    this.returnPlain = true;
    // (as its view said while it lay in wait; or not at its post but beside it, out of his picture)
    this.blindRise = this.courtSees && !(this.postSeen && !!p && arrivalRank(ctx, p, at) !== null);
    if (this.blindRise && this.postSeen) return void (this.seqT = PHANTOM.unseenTime); // (its view said "seen": it opens on the next step)
    this.startTell(ctx, p ? { ...p.pos } : null);
  }
  /** May it notice a LOUD passer (PHANTOM_AI.notice*)? Every phantom but: a court's (`leash`), an `unseen` one, a hunter, a
   *  member of a group a barred gate waits for (its keepers are such groups too), of a group with a boss, and one that only guards
   *  (`guardOnly`, the sakura maze's hidden shuriken: the user knows and likes him so). */
  private noticesPassers(ctx: SimContext, sq: Squad): boolean {
    // (`huntNamed`, not `hunter`: one whose group ANSWERS from outside is an ordinary ambusher, but it still notices nobody by itself)
    if (this.huntNamed !== null || this.ambush?.leash || this.ambush?.unseen || this.ambush?.guardOnly) return false;
    let may = NOTICE_GROUP.get(sq);
    if (may === undefined) {
      may = !ctx.level.barredGates?.some((g) => g.groups.includes(this.groupId)) && !ctx.level.spawns.enemies.some((e) => e.groupId === this.groupId && isBossSpawn(e));
      NOTICE_GROUP.set(sq, may);
    }
    return may && !ctx.actors.some((a) => isBossActor(a) && a.groupId === this.groupId);
  }
  /** EVERY waiting member of the group looks and listens, once per step for all: a LOUD player inside his noise's radius is
   *  noticed at once (LOUD: for noticeLoudFor now, and through the hops of such a run); one in view fills its meter, twice as fast when LOUD, and a full one notices him while it sees him.
   *  Hidden or phased he fills nothing. Judged anew every step (`noticing`). One that another group's fight holds back STANDS BY
   *  (`standsBy`) until that is over, and then notices him as soon as it sees him, all round it, or hears him. After a
   *  let-go it stands by through the pause (NOTICE_REARM) in the same way. */
  private lookAndListen(ctx: SimContext, p: Actor, group: PhantomActor[]): void {
    const sq = this.squad!;
    const last = NOTICE_AT.get(sq);
    if (last === ctx.time) return;
    NOTICE_AT.set(sq, ctx.time);
    // (whichever member is first may be a thinned one, whose dt is several steps: never more than has passed since the last look)
    const dt = last === undefined ? ctx.dt : Math.min(ctx.dt, ctx.time - last);
    const st = stealthOf(p);
    // (a run lasts; a stroke's step-in is over at once, and between two it is forgotten: neither eyes nor ears take it for one)
    let l = NOTICE_LOUD.get(sq);
    if (!l) NOTICE_LOUD.set(sq, (l = { s: 0, r: 0, at: -Infinity }));
    const radius = loudRadius(l, p, ctx.time, dt);
    const loud = radius > 0 && l.s >= PHANTOM_AI.noticeLoudFor - 1e-9;
    const perceivable = !st.hidden && !st.phased;
    const rearm = NOTICE_REARM.has(sq);
    let sensed = false;
    for (const a of group) {
      a.noticing = false;
      a.senses = false;
      if (a.aware !== 'unaware' || !a.noticesPassers(ctx, sq)) {
        a.standsBy = false;
        continue;
      }
      const s = perceivable && distXZ(a.pos, p.pos) <= WAITING_EYES.range ? canSee(ctx, a, p, a.standsBy ? STANDBY_EYES : WAITING_EYES) : null;
      const sees = !!s && s.seen;
      const hears = loud && hearsWithin(a.pos, p, radius) && !a.edge(ctx, p);
      a.senses = sees || hears;
      sensed ||= a.senses;
      if (s && sees && !rearm) a.meter = Math.min(1, a.meter + detectionRate(s, p, NINJA) * (loud ? PHANTOM_AI.noticeLoudMul : 1) * dt);
      else a.meter = Math.max(0, a.meter - NINJA.detectDrain * dt);
      a.noticing = !rearm && (hears || (sees && a.meter >= 1 - 1e-9));
      if (!a.standsBy) continue;
      if (sees || hears) a.standsBySensed = ctx.time;
      if (rearm) continue; // (its group has just let go of him: it faces him, no more, until the pause is over)
      if (ctx.time - a.standsBySensed >= PHANTOM_AI.noticeRearm - 1e-9) {
        // (he is gone: it turns back and waits as before)
        a.standsBy = false;
        a.wantYaw = a.postYaw;
      } else if (sees || hears) a.noticing = true;
    }
    if (rearm) {
      if (sensed) NOTICE_REARM.set(sq, ctx.time);
      const from = NOTICE_FROM.get(sq);
      const late = !!from && ctx.time - from.t >= PHANTOM_AI.noticeRearmMax - 1e-9;
      const nearer = !!from?.far && group.some((a) => distXZ(p.pos, a.post) < (from.far!.get(a.id) ?? 0) - PHANTOM_AI.noticeNearer);
      if (late || nearer || ctx.time - NOTICE_REARM.get(sq)! >= PHANTOM_AI.noticeRearm - 1e-9) {
        NOTICE_REARM.delete(sq);
        NOTICE_FROM.delete(sq);
      }
    }
    if (group.some((a) => a.noticing)) {
      // (a pursuit would end on its next step where he is sheltered: none begins there; and nobody notices one who rests at a shrine or has
      //  just come out of a boss's fight. And while another group fights him, or holds the
      //  one pursuit, this one begins nothing: it would call that one home in the middle of its fight. It stands by, unless its group
      //  has sprung already (a found one stays passive) or still waits for others to die)
      const cfg = this.pursuitCfg(ctx);
      const sheltered = (!!cfg && this.sheltered(ctx, p)) || this.atRestPlace(ctx, p);
      // (a group his own hit woke has no distance leash and may stay up for good: once he has left its ground it holds nobody back)
      //  (nor does one that has not had to do with him for noticeIdle: it may stand where it cannot reach him)
      const holdsBack = (o: PhantomActor) => ctx.time - (FOUGHT_AT.get(o.squad!) ?? -Infinity) <= PHANTOM_AI.noticeIdle && (!AMBUSH_BY_HIT.has(o.squad!) || o.livingMembers(ctx).some((a) => distXZ(p.pos, a.post) <= PHANTOM_AI.leash));
      const busy = this.otherAwake(ctx).some(holdsBack) || (!!cfg && sq.ambushAt === null && this.validSlot(ctx) !== null);
      if (sheltered || busy)
        for (const a of group) {
          if (a.noticing && !a.standsBy && !sheltered && sq.ambushAt === null && !a.prerequisiteLives(ctx)) {
            a.standsBy = true;
            a.standsBySensed = ctx.time;
          }
          a.noticing = false;
        }
    }
    // (it keeps facing him while it sees or hears him; one who is phased, hidden or behind a wall it cannot follow: it stays turned to where
    //  it last knew him)
    for (const a of group) if (a.standsBy && a.senses && distXZ(a.pos, p.pos) > 0.3) a.wantYaw = yawToward(a.pos, p.pos);
  }
  /** (the Mechanics Lead) He is at a shrine, or where the game goes on after a boss: only its circle or his hit wakes a waiting one there. */
  private atRestPlace(ctx: SimContext, p: Actor): boolean {
    return inShrineQuiet(ctx.level, p.pos, PHANTOM_AI.noticeShrine) || (ctx.level.checkpoints ?? []).some((c) => c.bossExit !== undefined && distXZ(c.pos, p.pos) <= PHANTOM_AI.noticeBossExit);
  }
  /** Discovery for EVERY hidden member at the player's pose now (found within ambushFound, kept within ambushKeep). One that
   *  notices him on this step, or stands by, is not found: he found it only by coming unnoticed (sneaking, or standing or walking behind it). */
  private discoverAll(ctx: SimContext, group: PhantomActor[]): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p) return;
    this.lookAndListen(ctx, p, group);
    const beyond = this.edge(ctx, p);
    const near = (q: Vec3, r: number) => !beyond && distXZ(p.pos, q) <= r && Math.abs(p.pos.y - q.y) <= PHANTOM_AI.ambushDy;
    for (const a of group) {
      if (a.aware !== 'unaware' || a.unseenNow) continue; // (nothing there to find)
      if (a.noticing || a.standsBy) a.found = false;
      else if (near(a.pos, PHANTOM_AI.ambushFound)) a.found = true;
      else if (a.found && !near(a.pos, PHANTOM_AI.ambushKeep)) a.found = false;
    }
  }
  /** The group's state for this step, decided ONCE from all members: first who notices him and who is FOUND, then whether the
   *  road trigger (any member's `at`) or a member that notices him springs the rest — never member by member in update order. */
  private resolveGroup(ctx: SimContext): void {
    const sq = this.squad!;
    if (AMBUSH_RESOLVED.get(sq) === ctx.time) return;
    AMBUSH_RESOLVED.set(sq, ctx.time);
    const group = this.ambushGroup(ctx);
    this.discoverAll(ctx, group);
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p || sq.ambushAt !== null) return;
    const within = (pad: number) => group.some((a) => a.ambush && !a.heldDown(ctx) && distXZ(p.pos, a.ambush.at) <= a.ambush.radius + pad && Math.abs(p.pos.y - a.ambush.at.y) <= PHANTOM_AI.ambushDy);
    const court = this.ambush!.leash;
    if (court && !COURT_BEGUN.has(sq)) {
      // (a page reload at a shrine sends no `playerRespawn`: where he is on the group's first step is where he resumed)
      COURT_BEGUN.add(sq);
      AMBUSH_REARM.set(sq, 'check');
    }
    if (court && this.courtRearmed(sq, p.pos, court)) AMBUSH_REARM.delete(sq);
    const rearm = AMBUSH_REARM.get(sq);
    // re-armed inside: he walks out first — for a PURSUE group inside the padded region (#406's text), for any other
    // ambush inside the trigger itself (today's rule, unchanged)
    if (rearm === 'check' && within(this.pursuitCfg(ctx) ? 1 : 0)) AMBUSH_REARM.set(sq, 'exit');
    const held = this.prerequisiteLives(ctx); // (every step, wherever he is and whatever suppresses the trigger: its clocks run)
    if (AMBUSH_REARM.get(sq) === 'exit' && within(1)) return; // (a hit on a member still springs it)
    if (rearm) AMBUSH_REARM.delete(sq);
    // (a court's group: from inside its box only — sprung from outside it would let go a second later; `armAfter`: judged on
    //  this check, nothing kept)
    // (a member that NOTICES him springs it exactly as the circle does, under the same conditions; a court's never does)
    const inTrigger = ((within(0) && (!court || inBoxXZ(court, p.pos))) || group.some((a) => a.noticing)) && !held && !this.edge(ctx, p);
    if (inTrigger && this.pursuitCfg(ctx)) {
      // (pursuit) ONE PURSUIT: the slot is resolved for ALL pursuing groups at once (lowest groupId); while a group holds
      // it this ROAD trigger is suppressed (not queued: it is judged again every step)
      this.trySlot(ctx);
      return;
    }
    if (inTrigger) this.wakeGroup(ctx, false);
  }
  /** (`ambush.armAfter`) THE ONE RULE of what holds the road trigger back: an authored spawn of one of the listed groups
   *  (a runtime reinforcement has none) that is still in the sim with HP, neither retired nor gone — hidden, asleep or
   *  phased out alike, so hp(), never alive(). With a `leash` it counts only while its feet are inside the court: the full
   *  `court` box, floor band and all, of the barred gate that waits for this group too (a red knocked up onto a gallery no
   *  longer holds that gate, so he may not hold the whites hidden behind it), else the flat rectangle. It stops counting
   *  after LIFT_CLEAR_S in a row outside, as for the gate: one in the air for a moment still counts. And it stops
   *  counting the moment the gate stops waiting for it (`holdsCourt`: stuck in a wall, or off the floor he can reach, for
   *  OUT_S): a hidden group must never be left unable to rise. */
  private prerequisiteLives(ctx: SimContext): boolean {
    const after = this.ambush?.armAfter;
    if (!after) return false;
    const box = this.ambush!.leash;
    const gate = box && ctx.level.barredGates?.find((g) => g.groups.includes(this.groupId) && inBoxXZ(g.court, box.min) && inBoxXZ(g.court, box.max))?.court;
    const outside = (a: Actor) => (gate ? !inBoxXZ(gate, a.pos) || a.pos.y < gate.min.y || a.pos.y > gate.max.y : !!box && !inBoxXZ(box, a.pos));
    const listed = new Set<number>();
    for (const e of ctx.level.spawns.enemies) if (e.groupId !== undefined && after.includes(e.groupId)) listed.add(e.id);
    const holds = (a: Actor): boolean => {
      const out = outside(a);
      const left = lasting(ARM_OUT, ctx, a, out, LIFT_CLEAR_S);
      // (the gate's own answer, on its own clock: stuck, or off the floor he can reach, for OUT_S; a court with no gate to
      //  hold shut has only the wall check)
      const here = gate ? holdsCourt(ctx, gate, a) : !lasting(ARM_EMBEDDED, ctx, a, embedded(ctx, a), OUT_S);
      return out ? !left : here;
    };
    // (filter, not some: every member's clocks run)
    const holding = ctx.actors.filter((a) => listed.has(a.id) && a.faction === 'enemy' && a.hp() > 0 && !(a as { retired?: boolean }).retired && !a.gone?.() && holds(a));
    return holding.length > 0;
  }
  /** (`ambush.leash`) Is a court's re-arm spent? Its circle covers the whole court — often its shrine and the ground outside
   *  too — so "leave the circle first" could hold the group down for good behind a barred gate. It is spent as soon as he is
   *  outside the box (coming back in springs it), or, if he resumed inside, once he has moved shrineReach from there. */
  private courtRearmed(sq: Squad, him: Vec3, court: Box3): boolean {
    const state = AMBUSH_REARM.get(sq);
    if (!state) return false;
    if (state === 'check' || !COURT_REARM_FROM.has(sq)) COURT_REARM_FROM.set(sq, { ...him });
    return !inBoxXZ(court, him) || distXZ(him, COURT_REARM_FROM.get(sq)!) >= PHANTOM_AI.shrineReach - 1e-9;
  }
  /** A shrine resume: back to hidden at its post, its group's latch cleared — the ambush springs again with its tell.
   *  Dead members stay dead (a group of three with one dead re-springs with two). */
  private rehide(ctx: SimContext): void {
    this.rearStartle = 0;
    this.ambushSprung = false;
    if (this.areaAway && this.aware === 'unaware') this.areaHome();
    this.areaDue = this.findDue = false;
    this.holding = this.footReturn = false;
    this.closeLeft = 0; // (its closing time ends with its group's fight: a fresh rise has none)
    this.rehideDue = false;
    this.huntAnswer = false; // (an answering hunter goes home a sleeping hunter of the hunt again)
    this.hRole = 'asleep';
    this.huntCutAt = this.warpReadyAt = -Infinity;
    this.huntShadow = false;
    this.huntDrawn = null;
    this.respawned = false;
    this.prevPlayerPos = null; // (re-hidden at post: stale player pose must not read as a respawn jump on the next spring)
    if (this.unseenNow) this.seq = 'none'; // (already out of sight: no portal to call off)
    this.abortSequence(ctx);
    this.releaseSquad();
    this.react = 'none';
    this.shoutIn = null;
    this.flourish = 0;
    this.meter = 0;
    this.stim = null;
    this.found = false;
    this.noticing = false;
    this.standsBy = false;
    this.hitOther = false;
    this.returning = false;
    this.stretch = null;
    this.pos = { ...this.post };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = this.wantYaw = this.postYaw;
    this.presence = 1;
    this.setAwareness(ctx, 'unaware', this.alertReason);
    this.rising = false;
    if (this.ambush?.unseen) this.goUnseen();
  }
  /** The group springs (once): discovery is evaluated for the WHOLE group at this pose first; ONE 'ambush' event for the
   *  cover patch; every hidden member not FOUND rises. Every wake of a flagged member goes through here (the cue). */
  private springGroup(ctx: SimContext): void {
    const sq = this.squad!;
    if (sq.ambushAt !== null) return;
    FOUGHT_AT.set(sq, ctx.time);
    const group = this.ambushGroup(ctx);
    this.discoverAll(ctx, group);
    sq.ambushAt = ctx.time;
    NOTICE_REARM.delete(sq);
    NOTICE_FROM.delete(sq);
    for (const a of group) a.standsBy = false;
    PURSUE_LED.delete(sq);
    const c = { x: 0, y: 0, z: 0 };
    for (const a of group) {
      c.x += a.pos.x / group.length;
      c.y += a.pos.y / group.length;
      c.z += a.pos.z / group.length;
    }
    if (group.length) ctx.events.emit('ambush', { groupId: this.groupId, pos: c, duration: PHANTOM_AI.ambushTell });
    for (const a of group) if (!a.found) a.springNow(ctx);
  }
  /** (the leash) Once per step for a sprung group: let go when the player has been beyond the leash for ambushLetGo (not
   *  for a group his hit sprang). */
  private leashGroup(ctx: SimContext): void {
    const sq = this.squad!;
    if (AMBUSH_LEASH_AT.get(sq) === ctx.time) return;
    AMBUSH_LEASH_AT.set(sq, ctx.time);
    if (!this.ambush!.leash && heldGround(ctx.physics, this)) return void AMBUSH_FAR.delete(sq); // (its battle's ground holds it instead)
    if (this.pursuingNow) return this.pursueGroup(ctx);
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const group = this.livingMembers(ctx);
    if (this.ambush!.leash) return this.leashCourt(ctx, p, group);
    if (!p || !group.length) return void AMBUSH_FAR.delete(sq);
    // (FROM OUTSIDE) an answering hunt group: back INSIDE → it rejoins the hunt (its sprung state cleared, no re-arm);
    // else its ANSWER LEASH from its posts, whatever sprang it
    const answering = group.some((a) => a.huntAnswer);
    if (answering) {
      const hc = this.huntCtlAuthored(ctx);
      if (hc && hc.isInside(p)) {
        sq.ambushAt = null;
        AMBUSH_FAR.delete(sq);
        AMBUSH_BY_HIT.delete(sq);
        AMBUSH_REARM.delete(sq);
        hc.rejoin(ctx, group);
        return;
      }
    }
    const home = Math.min(...group.map((a) => distXZ(p.pos, answering ? a.post : a.ambush!.at)));
    // (it noticed him beyond the leash: its clock starts once he has been inside, or noticeHold after the spring)
    const hold = NOTICE_HOLD.get(sq);
    if (hold !== undefined && (home <= PHANTOM_AI.ambushLeash || ctx.time >= hold - 1e-9)) NOTICE_HOLD.delete(sq);
    // (`pursueArea`, woken by his hit while another group held the slot: no leash would ever end the fight of one his hit from outside
    // sent away; he stays outside for as long as ends a pursuit, and it goes home)
    const away = !!this.area && !this.inArea(p.pos) && group.some((a) => a.areaAway && a.aware !== 'unaware');
    const leashOut = answering ? home > HUNT.answerLeash : home > PHANTOM_AI.ambushLeash && !AMBUSH_BY_HIT.has(sq) && !NOTICE_HOLD.has(sq);
    if (leashOut || away) {
      if (!AMBUSH_FAR.has(sq)) AMBUSH_FAR.set(sq, ctx.time);
    } else AMBUSH_FAR.delete(sq);
    const far = AMBUSH_FAR.get(sq);
    if (far !== undefined && ctx.time - far >= (leashOut ? PHANTOM_AI.ambushLetGo : PHANTOM_AI.pursueOutside) - 1e-9) this.letGoGroup(ctx, group);
  }
  /** (`ambush.leash`) the group's let-go in a court: his feet outside the box (XZ, edges inside) for ambushLetGo without a
   *  break, in place of the distance from `at` — however it woke (the Lead: a hit or throw of his is no exemption here). */
  private leashCourt(ctx: SimContext, p: Actor | null, group: PhantomActor[]): void {
    const sq = this.squad!;
    if (!p || !group.length || inBoxXZ(this.ambush!.leash!, p.pos)) return void AMBUSH_FAR.delete(sq);
    const since = AMBUSH_FAR.get(sq) ?? ctx.time;
    AMBUSH_FAR.set(sq, since);
    if (ctx.time - since >= PHANTOM_AI.ambushLetGo - 1e-9) this.letGoGroup(ctx, group);
  }
  /** Every living member of this phantom's ambush group (not alive(): one inside its portal has no body yet). */
  private livingMembers(ctx: SimContext): PhantomActor[] {
    return ctx.actors.filter((a): a is PhantomActor => a instanceof PhantomActor && a.groupId === this.groupId && !!a.ambush && !a.dead && !a.retired);
  }
  /** (one group awake) the OTHER ambush groups awake now: sprung, with a living member — one member of each. (Whites on patrol are no
   *  such group: their fights hold nobody back.) */
  private otherAwake(ctx: SimContext): PhantomActor[] {
    const seen = new Map<number, PhantomActor>();
    for (const a of ctx.actors)
      if (a instanceof PhantomActor && a.ambush && a.groupId !== this.groupId && !a.dead && !a.retired && a.squad && a.squad.ambushAt !== null && !seen.has(a.groupId)) seen.set(a.groupId, a);
    return [...seen.values()];
  }
  /** EVERY spring goes through here. A spring by the player's HIT is his doing: it springs at once with its cue, as on
   *  main, and releases nobody (a hit-sprung group has no distance leash). Any other spring — its road trigger, a
   *  squadmate's shout, its boss — first makes every other awake group let go, on this same tick: the road never sets
   *  more than one group on him. The release is judged in the SPRINGING group's update, so by update order it lands on
   *  the same tick or the next: an already fully-told cut of the released group may land on that tick (fair: its tell
   *  was complete), nothing of it after. */
  private wakeGroup(ctx: SimContext, byHit: boolean): void {
    const sq = this.squad!;
    if (sq.ambushAt !== null) return;
    if (byHit) {
      this.springGroup(ctx);
      AMBUSH_BY_HIT.add(sq);
      return;
    }
    // (pursuit) no other group's spring releases the group holding the pursuit slot
    const holder = PURSUE_SLOT.get(ctx.physics)?.sq;
    for (const o of this.otherAwake(ctx)) if (o.squad !== holder && !heldGround(ctx.physics, o)) o.letGoGroup(ctx, o.livingMembers(ctx));
    this.springGroup(ctx);
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const ms = this.livingMembers(ctx);
    if (p && ms.some((a) => a.noticing) && ms.every((a) => distXZ(p.pos, a.ambush!.at) > PHANTOM_AI.ambushLeash)) NOTICE_HOLD.set(sq, ctx.time + PHANTOM_AI.noticeHold);
  }
  /** The group lets go: a strike under way is cancelled WITH its tell (the sequencer's path); each living member vanishes
   *  home — hidden at its post from this tick, as after a shrine resume; the group re-arms (a fresh cue on re-entry).
   *  One whose post he is close to STANDS BY from this step: else its turned back would be a free kill. */
  private letGoGroup(ctx: SimContext, group: PhantomActor[]): void {
    const sq = this.squad!;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    for (const a of group) {
      if (a.areaAway && a.aware === 'unaware') a.areaHome(); // (`pursueArea`: nothing of it to call off)
      if (a.seq !== 'none') a.cancelSequence(ctx, 'blocked');
      if (a.aware !== 'unaware') ctx.events.emit('teleport', { actorId: a.id, phase: 'vanish', from: { ...a.pos }, to: { ...a.post }, duration: PHANTOM.vanishTime });
      a.rehide(ctx);
      if (!p || distXZ(p.pos, a.post) > PHANTOM_AI.noticeClose || !a.noticesPassers(ctx, sq)) continue;
      a.standsBy = true;
      a.standsBySensed = ctx.time; // (no turn yet: its next look turns it to him if it sees or hears him)
    }
    sq.ambushAt = null;
    AMBUSH_REARM.set(sq, 'check');
    NOTICE_REARM.set(sq, ctx.time);
    NOTICE_FROM.set(sq, { t: ctx.time, far: p ? new Map(group.map((a) => [a.id, distXZ(p.pos, a.post)] as const)) : null });
    NOTICE_HOLD.delete(sq);
    AMBUSH_FAR.delete(sq);
    AMBUSH_BY_HIT.delete(sq);
    PURSUE_OUT.delete(sq);
    PURSUE_NOGROUND.delete(sq);
    PURSUE_LED.delete(sq);
    PURSUE_END.delete(sq);
    PURSUE_THIEF.delete(sq);
    const slot = PURSUE_SLOT.get(ctx.physics);
    if (slot && slot.sq === sq) {
      PURSUE_SLOT.delete(ctx.physics);
      this.trySlot(ctx); // the step the slot frees: the suppressed triggers are judged again now
    }
  }
  // ---------------------------------------------------------------- (the white assassins) pursuit
  /** This step: its group holds the pursuit slot (set in update; read by the leash / goal / appear helpers). */
  private pursuitOn = false;
  private get pursuingNow(): boolean {
    return this.pursuitOn;
  }
  /** The group's pursuit config: the corridor's points, or null — today's leashed ambush. FIELD MODE (any member sets
   *  `ambush.pursue`): every ambush member of the group must set `pursue` and name the same existing `pursuePath`, else
   *  the WHOLE group falls back to the leash (an authoring error the validator reports: `pursuitAuthoringErrors`). SWITCH
   *  MODE (no member sets it): PHANTOM_AI.snowPursuit, along the level's main route through its ambush point. */
  private pursuitCfg(ctx: SimContext): Vec3[] | null {
    const sq = this.squad;
    if (!sq || !this.ambush || this.huntAuthored || battleOf(ctx.level, this.groupId)?.ground) return null; // (a hunter, answering or not, never pursues)
    if (PURSUE_CFG.has(sq)) return PURSUE_CFG.get(sq)!;
    // judged from the level's AUTHORED spawns (as pursuitAuthoringErrors), never only the instantiated actors
    const authored = ctx.level.spawns.enemies.filter((e) => e.groupId === this.groupId);
    const amb = authored.filter((e) => e.ambush);
    const fld = amb.map((e) => e.ambush as { pursue?: boolean; pursuePath?: string | string[] });
    let cfg: Vec3[] | null = null;
    // a pursuing group is phantom-only and shares no boss's groupId (the contract's boss: `boss` set, or kind 'shogun')
    // (THE HUNT, MEMBERSHIP) a group any of whose spawns names a hunt never pursues: valid, its controller owns it; invalid,
    // it is an ordinary LEASHED ambush
    const eligible = !authored.some(isBossSpawn) && amb.every((e) => e.class === 'phantom') && !authored.some((e) => huntOfSpawn(e.ambush) !== null);
    if (!eligible) cfg = null;
    else if (fld.some((f) => f.pursue)) {
      const key = (f: { pursuePath?: string | string[] }) => JSON.stringify(pathIds(f.pursuePath));
      const ok = fld.every((f) => f.pursue === true && key(f) === key(fld[0])) && pathIds(fld[0].pursuePath).length > 0;
      cfg = ok ? joinPaths(ctx.level, pathIds(fld[0].pursuePath)) : null;
    } else if (PHANTOM_AI.snowPursuit) cfg = this.pursuitPath(ctx);
    PURSUE_CFG.set(sq, cfg);
    return cfg;
  }
  /** The group holding the pursuit slot (living, phased out or not), or null; a dead / let-go holder frees it. */
  private validSlot(ctx: SimContext): { sq: Squad; groupId: number } | null {
    const slot = PURSUE_SLOT.get(ctx.physics);
    if (!slot) return null;
    const living = ctx.actors.some((a) => a instanceof PhantomActor && a.groupId === slot.groupId && !!a.ambush && !a.dead && !a.retired);
    if (!living || slot.sq.ambushAt === null) {
      PURSUE_SLOT.delete(ctx.physics);
      return null;
    }
    return slot;
  }
  /**
   * THE SLOT, resolved for every pursuing group at once (never by update order): with no holder, of the `pursue` groups
   * whose ROAD trigger he is inside now, or of whom a member notices him (hidden, re-armed, valid path), the LOWEST
   * groupId springs and takes it; the rest stay suppressed. Run when a group's trigger is judged, and on the step the slot
   * frees (an end, the last death).
   */
  private trySlot(ctx: SimContext): void {
    if (this.validSlot(ctx)) return;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p) return;
    const byGroup = new Map<number, PhantomActor[]>();
    for (const a of ctx.actors) if (a instanceof PhantomActor && a.ambush && !a.dead && !a.retired) byGroup.set(a.groupId, [...(byGroup.get(a.groupId) ?? []), a]);
    for (const g of [...byGroup.keys()].sort((x, y) => x - y)) {
      const ms = byGroup.get(g)!;
      const rep = ms[0];
      for (const a of ms) if (!a.squad) a.squad = squadFor(ctx.physics, a.groupId); // (initialized before arbitration)
      const sq = rep.squad!;
      if (sq.ambushAt !== null || !rep.pursuitCfg(ctx) || rep.edge(ctx, p)) continue;
      if (ms.every((a) => a.areaAway)) continue; // (`pursueArea`: nobody there to rise)
      // its re-arm state judged here as in its own resolve (the padded exit), whatever the update order
      const inPad = ms.some((a) => distXZ(p.pos, a.ambush!.at) <= a.ambush!.radius + 1 && Math.abs(p.pos.y - a.ambush!.at.y) <= PHANTOM_AI.ambushDy);
      const rearm = AMBUSH_REARM.get(sq);
      if (rearm === 'check') {
        if (inPad) {
          AMBUSH_REARM.set(sq, 'exit');
          continue;
        }
        AMBUSH_REARM.delete(sq);
      } else if (rearm === 'exit') {
        if (inPad) continue;
        AMBUSH_REARM.delete(sq);
      }
      const waiting = rep.ambushGroup(ctx);
      rep.lookAndListen(ctx, p, waiting); // (this step's answer, whichever group's update comes first)
      if (!waiting.some((a) => a.noticing) && !ms.some((a) => distXZ(p.pos, a.ambush!.at) <= a.ambush!.radius && Math.abs(p.pos.y - a.ambush!.at.y) <= PHANTOM_AI.ambushDy)) continue;
      if (ms.some((a) => a.prerequisiteLives(ctx))) continue; // (`armAfter`)
      for (const a of ms) a.ensureAmbushListeners(ctx);
      rep.wakeGroup(ctx, false);
      if (sq.ambushAt !== null) this.takeSlot(ctx, sq, g);
      return;
    }
  }
  /** A group that has just sprung takes the free slot, its clocks clear. */
  private takeSlot(ctx: SimContext, sq: Squad, groupId: number): void {
    AMBUSH_LEASH_AT.set(sq, ctx.time); // its ends are first judged on the NEXT step (whatever the update order)
    PURSUE_SLOT.set(ctx.physics, { sq, groupId });
    PURSUE_OUT.delete(sq);
    PURSUE_NOGROUND.delete(sq);
    PURSUE_FOUND_AT.delete(sq);
    PURSUE_LED.delete(sq);
    PURSUE_END.delete(sq);
    PURSUE_THIEF.delete(sq);
  }
  /** Recomputed every step: does its group hold the slot now. */
  private updatePursuit(ctx: SimContext): void {
    const sq = this.squad;
    const slot = sq ? PURSUE_SLOT.get(ctx.physics) : undefined;
    this.pursuitOn = !!slot && slot.sq === sq && sq!.ambushAt !== null;
    this.area = this.areaCfg(ctx);
    this.areaCtx = ctx;
  }
  // ---------------------------------------------------------------- a pursuit tied to an area (`ambush.pursueArea`)
  /** The group's boxes, judged once from the level's AUTHORED spawns, as `pursuitCfg`: null unless it is a valid pursuing group and the
   *  field is right (`pursueAreaOf`, what the validator reports). */
  private areaCfg(ctx: SimContext): readonly Box3[] | null {
    const sq = this.squad;
    if (!sq || !this.ambush?.pursue) return null;
    let a = PURSUE_AREA.get(sq);
    if (a === undefined) PURSUE_AREA.set(sq, (a = this.pursuitCfg(ctx) ? pursueAreaOf(ctx.level, this.groupId).boxes : null));
    return a;
  }
  /** Inside its area (XZ, edges inside); without one, everywhere. */
  private inArea(q: Vec3): boolean {
    return !this.area || inBoxesXZ(this.area, q);
  }
  /** The nearest point of its area to `q` (a goal on foot); `q` itself inside it, or without one. */
  private intoArea(q: Vec3): Vec3 {
    if (this.inArea(q)) return q;
    let best = q, bd = Infinity;
    for (const b of this.area!) {
      const c = { x: clamp(q.x, b.min.x, b.max.x), y: q.y, z: clamp(q.z, b.min.z, b.max.z) }, d = distXZ(c, q);
      if (d < bd) (bd = d), (best = c);
    }
    return best;
  }
  /** Where it may arrive to strike him at `him`: `appearFilter`, and in an area the leap's way to its landing inside the boxes too (its
   *  leap would be cut short, a strike into the air). */
  private placeFilter(him: Vec3): AppearFilter {
    const base = this.appearFilter(), area = this.area;
    if (!area) return base;
    // (never where he is himself as its body turns solid: that strike is called off, a flash and nothing after it)
    const p = this.areaCtx?.player, solid = PHANTOM.appearTell * PHANTOM.hittablePresence;
    // (both ways he may go: straight on, and round the bend with the path)
    const then = p ? [{ x: p.pos.x + p.vel.x * solid, y: p.pos.y, z: p.pos.z + p.vel.z * solid }] : [];
    const round = p && this.barsWay(this.areaCtx!) ? this.barPoint(this.areaCtx!, p, solid) : null;
    if (round) then.push(round);
    return (q) => {
      if (then.some((t) => distXZ(q, t) <= PHANTOM_AI.areaSolidClear) || !base(q)) return false;
      const d = distXZ(q, him), f = d > APPEAR.landGap ? APPEAR.landGap / d : 1;
      return lineLeaves(area, q, { x: him.x + (q.x - him.x) * f, y: him.y, z: him.z + (q.z - him.z) * f }) === null && this.openGround(q); // (the dear question last)
    };
  }
  /** (`pursueArea`; the Mechanics Lead) IN THE OPEN: at least areaOpen m inside the ground the level keeps free of growth (its trails and
   *  clearings: shared/growth). Among the leaves only the flash of its strike was seen, not itself. The drawing's foliage hangs over that
   *  edge and is unknown here, so it keeps off the edge. A level without growth: everywhere. */
  private openGround(q: Vec3): boolean {
    const { physics, time, level } = this.areaCtx!; // (set beside `area` itself: whoever has one has this)
    // (a level has hundreds of dense zones and every question walks them all: only those near this area can answer here)
    if (this.openOf !== level) (this.openOf = level), (this.openLevel = { ...level, zones: level.zones.filter((z) => z.dense && this.area!.some((b) => z.box.min.x <= b.max.x + 5 && z.box.max.x >= b.min.x - 5 && z.box.min.z <= b.max.z + 5 && z.box.max.z >= b.min.z - 5)) });
    const ctx = { level: this.openLevel!, physics };
    if (this.openAt !== time) (this.openAt = time), this.openSeen.clear(); // (a step's searches ask for the same places again)
    const key = `${q.x},${q.y},${q.z}`, known = this.openSeen.get(key);
    if (known !== undefined) return known;
    const e = PHANTOM_AI.areaOpen, d = e * Math.SQRT1_2;
    const open = [[0, 0], [e, 0], [-e, 0], [0, e], [0, -e], [d, d], [d, -d], [-d, d], [-d, -d]].every(([x, z]) => denseDepth(ctx, { x: q.x + x, y: q.y, z: q.z + z }) === 0);
    this.openSeen.set(key, open);
    return open;
  }
  /** Is this hit of his made from outside its area? A throw by where it was let go, where the hit says so; else by where he stands. */
  private hitFromOutside(hit: HitInfo, him: Actor): boolean {
    return !this.inArea((hit as { thrownFrom?: Vec3 }).thrownFrom ?? him.pos);
  }
  /** His hit wakes a waiting group. In an area (he is inside it: judged before) it starts the PURSUIT if the slot is free: a spring by his
   *  hit in every other way (it releases nobody). The slot taken, or no area: a leashed ambush, as ever. */
  private wakeByHit(ctx: SimContext): void {
    if (!this.area || this.validSlot(ctx)) return this.wakeGroup(ctx, true);
    for (const a of this.livingMembers(ctx)) {
      if (!a.squad) a.squad = squadFor(ctx.physics, a.groupId);
      a.ensureAmbushListeners(ctx);
    }
    this.springGroup(ctx);
    this.takeSlot(ctx, this.squad!, this.groupId);
  }
  /** It survived his hit from outside: it vanishes, untargetable from this moment, and wakes nobody. A fighter holds as any phased-out
   *  phantom, but looks for no place before he is inside again. One that waited goes to its post (`areaHome`). */
  private areaLeave(ctx: SimContext): void {
    if (this.seq !== 'none') this.cancelSequence(ctx, 'hit');
    this.react = 'none';
    this.reactT = 0;
    this.flourish = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    this.areaAway = true;
    if (this.aware !== 'unaware') {
      const bodiless = this.seq === 'limbo'; // (nothing there to fade)
      this.perchOut(ctx);
      if (bodiless) (this.seq = 'gone'), (this.presence = 0);
      return;
    }
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...this.post }, duration: PHANTOM.vanishTime });
    this.found = this.hitOther = false;
    this.seq = 'gone';
    this.seqT = 0;
    this.presence = 0;
    this.phaseOut = true;
    this.pos = { ...this.post };
    this.seqFrom = { ...this.post };
    this.yaw = this.wantYaw = this.postYaw;
  }
  /** One that waited lies at its post again, hidden as before and WHOLE: it never went home by an end, so nothing else would heal it (hit,
   *  step in, step out, over and over, would kill it for nothing). */
  private areaHome(): void {
    this.areaAway = false;
    this.phaseOut = false;
    this.seq = 'none';
    this.seqT = 0;
    this.presence = 1;
    this.health.hp = this.health.max;
  }
  /** (WHITE_ARRIVAL) governed, and a pursuer in its area: it looks for a place in his picture for `areaBlindAfter`, then for any. */
  private get areaSees(): boolean {
    return !!this.area && this.pursuingNow && this.governed;
  }
  /** (`pursueArea`; the Mechanics Lead) IT KNOWS WHOM IT CHASES: woken by him and on his heels, it is not asked whether its hunt has noticed
   *  him, as a court's white is not. He is hidden (cover, dense growth, Phase): it is asked, as ever. */
  private knowsHim(ctx: SimContext): boolean {
    return this.areaSees && !!ctx.player && !stealthOf(ctx.player).hidden;
  }
  /** (the Mechanics Lead) TAKING THE FIND IS THE CUE: a group that waits springs its pursuit, by its trigger's own conditions (the slot free,
   *  `armAfter` over; not queued), its FOUND members too. One that pursues drops its cooldown and its waits; a strike under way is
   *  finished first. Its cover's tell is kept whole (the contract: no vanish before the `ambush` cue's 0.6 s are over). */
  private findCue(ctx: SimContext): void {
    const sq = this.squad!;
    if (sq.ambushAt === null) {
      if (this.areaAway || this.validSlot(ctx) || this.prerequisiteLives(ctx)) return;
      for (const a of this.livingMembers(ctx)) {
        if (!a.squad) a.squad = squadFor(ctx.physics, a.groupId);
        a.ensureAmbushListeners(ctx);
      }
      AMBUSH_REARM.delete(sq);
      this.wakeGroup(ctx, false);
      this.takeSlot(ctx, sq, this.groupId);
      this.updatePursuit(ctx);
    }
    if (!this.pursuingNow) return;
    PURSUE_THIEF.add(sq);
    if (this.aware === 'unaware' && !this.areaAway) {
      this.found = false;
      this.springNow(ctx);
    }
    this.untilVanish = Math.min(this.untilVanish, Math.max(0, (sq.ambushAt ?? ctx.time) + PHANTOM_AI.ambushTell - ctx.time));
    this.flourish = Math.min(this.flourish, this.untilVanish);
    this.nextTry = this.tries = 0;
    this.fallback = false;
    this.perchRetryAt = Math.min(this.perchRetryAt, ctx.time);
  }
  /** (the Mechanics Lead) HE BARS THE WAY: his find is taken, and the player runs inside the area, not hidden. While it is so there is no
   *  cooldown (`cooling`), every arrival is led ahead of him (`barPoint`), and the recovery is short once he is past (`ranPast`). */
  private barsWay(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!this.area || !this.pursuingNow || !PURSUE_THIEF.has(this.squad!) || !p || !p.alive()) return false;
    return Math.hypot(p.vel.x, p.vel.z) >= PHANTOM_AI.leadMinSpeed && this.inArea(p.pos) && !stealthOf(p).hidden;
  }
  /** Its first-vanish delay or its cooldown still holds it back (its cover's tell always does). */
  private cooling(ctx: SimContext): boolean {
    return this.untilVanish > 0 && !(this.barsWay(ctx) && ctx.time >= (this.squad!.ambushAt ?? ctx.time) + PHANTOM_AI.ambushTell - 1e-9);
  }
  /** (barsWay) he is more than areaRunPast past it and runs on. Along the path counts as well: round a bend he is near as the crow flies. */
  private ranPast(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.barsWay(ctx)) return false;
    const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
    if (dx * p.vel.x + dz * p.vel.z <= 0) return false;
    if (Math.hypot(dx, dz) > PHANTOM_AI.areaRunPast) return true;
    const path = this.pursuitCfg(ctx);
    if (!path || polyDist(path, p.pos).d > PHANTOM_AI.areaPathNear || polyDist(path, this.pos).d > PHANTOM_AI.areaPathNear) return false;
    return Math.abs(polyAlong(path, p.pos) - polyAlong(path, this.pos)) > PHANTOM_AI.areaRunPast;
  }
  /** (barsWay) where he will be in `secs`, at most areaLeadCap ahead: along the path if he follows it or runs up to it, past its end straight
   *  on, as its last piece led him; away from it straight on. Outside the boxes: back along that line to the last point inside. Null: no
   *  such point (he runs on a roof, or it lies in a shelter): the ordinary search. */
  private barPoint(ctx: SimContext, p: Actor, secs: number): Vec3 | null {
    const path = this.pursuitCfg(ctx), v = p.vel, sp = Math.hypot(v.x, v.z);
    if (!path || sp < 1e-6) return null;
    // (on a roof or a branch: a place on the ground before him would never reach him)
    const under = ctx.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1);
    if (under.solid && under.y - ctx.physics.terrainHeight(p.pos.x, p.pos.z) > APPEAR.strikeUp) return null;
    let dir = { x: v.x / sp, z: v.z / sp }, cur: Vec3 = { ...p.pos }, left = Math.min(PHANTOM_AI.areaLeadCap, sp * secs);
    const near = polyDist(path, p.pos), a = path[near.i], b = path[near.i + 1];
    const turn = ((b.x - a.x) * dir.x + (b.z - a.z) * dir.z) / (distXZ(a, b) || 1);
    const ahead = (near.q.x - p.pos.x) * dir.x + (near.q.z - p.pos.z) * dir.z;
    const follows = near.d <= PHANTOM_AI.areaPathNear || ahead >= near.d * Math.cos(deg(PHANTOM_AI.leadHalfDeg));
    if (follows && Math.abs(turn) >= Math.cos(deg(PHANTOM_AI.areaCrossDeg))) {
      const step = turn >= 0 ? 1 : -1;
      let at: Vec3 = near.q, rest = left - Math.max(0, ahead);
      for (let i = step > 0 ? near.i + 1 : near.i; rest > 1e-6 && i >= 0 && i < path.length; i += step) {
        const to = path[i], d = distXZ(at, to);
        if (d < 1e-6) continue;
        const f = Math.min(d, rest) / d;
        dir = { x: (to.x - at.x) / d, z: (to.z - at.z) / d };
        at = { x: at.x + (to.x - at.x) * f, y: at.y + (to.y - at.y) * f, z: at.z + (to.z - at.z) * f };
        rest -= d * f;
        cur = at;
        left = rest;
      }
    }
    if (left > 1e-6) {
      // (the path itself lies inside the boxes: only this straight piece can leave them)
      const n = Math.ceil(left / 0.25), from = cur;
      const on = (k: number): Vec3 => ({ x: from.x + (dir.x * left * k) / n, y: from.y, z: from.z + (dir.z * left * k) / n });
      let k = n;
      while (k > 0 && !this.inArea(on(k))) k--;
      cur = on(k);
    }
    if (distXZ(cur, p.pos) < 1 || this.shelteredPlace(ctx, cur)) return null;
    const g = ctx.physics.groundHeight(cur.x, cur.z, cur.y + 2);
    return { x: cur.x, y: Number.isFinite(g.y) ? g.y : cur.y, z: cur.z };
  }
  /** (barsWay) a place round the led point `to` and AHEAD of him, in his picture where that is the rule: first one that stays in it and
   *  from which it lands beside him or behind (areaBesideDeg), else any. Null: none. */
  private barSearch(ctx: SimContext, p: Actor, to: Vec3): AppearSearch | null {
    const free = this.placeFilter(to), v = p.vel, sp = Math.hypot(v.x, v.z) || 1;
    const along = (a: Vec3, b: Vec3) => ((b.x - a.x) * v.x + (b.z - a.z) * v.z) / sp;
    const before = (x: number, z: number) => (x - p.pos.x) * v.x + (z - p.pos.z) * v.z > 0;
    let s: AppearSearch | null;
    if (this.arrivesInView) {
      const cos = Math.cos(deg(PHANTOM_AI.areaBesideDeg));
      s = searchAhead(ctx, this, p, to, before, (q) => along(to, q) <= cos * distXZ(to, q), free);
    } else s = searchAppearPoint(ctx, this, p, to, this.id * 1000 + this.searchCount++, (q) => before(q.x, q.z) && free(q), true);
    if (!s?.chosen) return null;
    this.placedBlind = arrivalRank(ctx, p, s.chosen.pos) === null;
    return s;
  }
  /** Each step: the way back of one that waited; a blind strike on foot that never began lapses (as `courtBlind`); a find taken; its clock
   *  for a place in view, from its cue or the end of its last strike until the next one begins. It stands still while he is hidden or it
   *  is sent away. */
  private areaStep(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (this.areaAway && this.aware === 'unaware' && p && this.inArea(p.pos)) this.areaHome();
    if (this.areaDue && this.seq !== 'leap') {
      this.areaDue = false;
      if (p && !this.dead && this.aware !== 'unaware' && !this.inArea(p.pos)) this.areaLeave(ctx);
    }
    if (this.blindStrike && this.seq === 'none' && ctx.time > this.blindAt + 0.25) this.blindStrike = false;
    if (this.findDue) {
      this.findDue = false;
      if (p) this.findCue(ctx);
    }
    if (!this.areaSees) {
      this.placeT = 0;
      this.placeOn = false;
      return;
    }
    // (a strike begun has stopped it, noteStrike: it starts again as soon as that strike is over, cut or called off, whatever comes then)
    if (this.aware === 'alert' && this.seq !== 'tell' && this.seq !== 'leap') this.placeOn = true;
    if (!this.placeOn || this.areaAway || !p || stealthOf(p).hidden) return;
    const due = PHANTOM_AI.areaBlindAfter - 1e-9, was = this.placeT;
    this.placeT += ctx.dt;
    if (was < due && this.placeT >= due) (this.perchRetryAt = Math.min(this.perchRetryAt, ctx.time)), (this.nextTry = 0); // (it asks at once, gone or on its feet)
  }
  private pathCache: Vec3[] | null | undefined = undefined;
  /** The path the pursuit follows: the spawn's `ambush.pursuePath` by id, else the level's MAIN route through its ambush
   *  point — the main paths nearest it, chained end to end with every main path that meets it (a road is authored in
   *  pieces: one piece alone would make the corridor a few metres long). */
  pursuitPath(ctx: SimContext): Vec3[] | null {
    if (this.pathCache !== undefined) return this.pathCache;
    const paths = ctx.level.paths ?? [];
    const want = (this.ambush as { pursuePath?: string } | null)?.pursuePath;
    let best: Vec3[] | null = null;
    if (want) best = paths.find((q) => q.id === want)?.points ?? null;
    else if (this.ambush) {
      const mains = paths.filter((q) => q.main && q.points.length >= 2);
      let start = -1;
      let bd = Infinity;
      mains.forEach((q, i) => {
        const d = polyDist(q.points, this.ambush!.at).d;
        if (d < bd) {
          bd = d;
          start = i;
        }
      });
      if (start >= 0) {
        const used = new Set<number>([start]);
        let line = [...mains[start].points];
        const meet = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z) < 1;
        for (let grew = true; grew; ) {
          grew = false;
          for (let i = 0; i < mains.length; i++) {
            if (used.has(i)) continue;
            const q = mains[i].points;
            if (meet(q[0], line[line.length - 1])) line = [...line, ...q.slice(1)];
            else if (meet(q[q.length - 1], line[0])) line = [...q.slice(0, -1), ...line];
            else continue;
            used.add(i);
            grew = true;
          }
        }
        best = line;
      }
    }
    this.pathCache = best;
    return best;
  }
  /** (pursuit, end (a)) Is he sheltered now: in or at a fort, or at a resume shrine? */
  private sheltered(ctx: SimContext, p: Actor): boolean {
    const at = p.pos;
    const body = p.bounds();
    const inside = (b: Box3, q: Vec3) => q.x >= b.min.x && q.x <= b.max.x && q.y >= b.min.y && q.y <= b.max.y && q.z >= b.min.z && q.z <= b.max.z;
    const overlap = (a: Box3, b: Box3) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
    // (a) SHELTER: a fort's seal box — his bounds' centre in its XZ footprint, as the gate controller's `playerInside` —
    // or his body over the authored gate box (XYZ), open or shut; a resume shrine: a living, grounded player outside any
    // boss fight with his feet within 4 m HORIZONTALLY of it or inside one of its activateZones
    const cx = (body.min.x + body.max.x) / 2;
    const cz = (body.min.z + body.max.z) / 2;
    for (const f of ctx.level.forts ?? []) {
      const c = f.sealInside ?? f.courtyard;
      if ((cx >= c.min.x && cx <= c.max.x && cz >= c.min.z && cz <= c.max.z) || (f.gate && overlap(body, f.gate))) return true;
    }
    // (the real player publishes its grounded state in its view; a stub has its own field)
    const grounded = ((p.view() as { grounded?: boolean }).grounded ?? (p as unknown as { grounded?: boolean }).grounded) !== false;
    const bossFight = ctx.actors.some((a) => (a as unknown as { bossInfo?: () => { engaged: boolean } }).bossInfo?.().engaged === true);
    if (grounded && !bossFight)
      for (const c of ctx.level.checkpoints ?? []) {
        if (!c.shrine) continue;
        // (a shrine that names its own quiet shelters him there and nowhere else: not in its zones either)
        if ((c as ShrineQuiet).quiet ? inShrineQuiet({ checkpoints: [c] } as unknown as Level, at, 0) : distXZ(c.pos, at) <= PHANTOM_AI.shrineReach || (c.activateZones ?? []).some((z) => inside(z, at))) return true;
      }
    return false;
  }
  /** Once per step for the PURSUING group: the contract's ends, first that holds — (e) / (b) by event; (a) shelter;
   *  (c) the corridor; (d) no ground (its clock is started / cleared by the members' completed appear searches). */
  private pursueGroup(ctx: SimContext): void {
    const sq = this.squad!;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const group = this.livingMembers(ctx);
    if (!group.length) return;
    // (`pursueArea`: every end but his death sends its members home WHOLE: hit it, step to a shrine, come back, would wear it down for nothing)
    const end = () => {
      if (p && this.area) for (const a of group) a.health.hp = a.health.max;
      this.letGoGroup(ctx, group);
    };
    if (!p || PURSUE_END.has(sq)) return end();
    const at = p.pos;
    if (this.sheltered(ctx, p)) return end(); // (a)
    // (c) CORRIDOR: his feet farther than pursueCorridor from the path (`pursueArea`: outside every box) for pursueOutside s within the
    // trailing window
    const path = this.pursuitCfg(ctx);
    if (path) {
      const outs = PURSUE_OUT.get(sq) ?? [];
      if (this.area ? !this.inArea(at) : polyDist(path, at).d > PHANTOM_AI.pursueCorridor) outs.push(ctx.time);
      while (outs.length && outs[0] <= ctx.time - PHANTOM_AI.pursueWindow + 1e-9) outs.shift();
      PURSUE_OUT.set(sq, outs);
      if (outs.length * ctx.dt >= PHANTOM_AI.pursueOutside - 1e-9) return end();
    }
    // (d) NO GROUND
    const ng = PURSUE_NOGROUND.get(sq);
    if (ng !== undefined && ctx.time - ng >= PHANTOM_AI.pursueNoGround - 1e-9) return end();
  }
  /** (pursuit) a member's completed appear search: found → the no-ground clock clears; none → it starts (if not running). */
  private noteSearch(ctx: SimContext, found: boolean): void {
    if (!this.pursuingNow) return;
    const sq = this.squad!;
    if (found) {
      PURSUE_NOGROUND.delete(sq);
      PURSUE_FOUND_AT.set(sq, ctx.time); // (a success wins on its step: a later failure that step does not set the clock)
    } else if (!PURSUE_NOGROUND.has(sq) && PURSUE_FOUND_AT.get(sq) !== ctx.time) PURSUE_NOGROUND.set(sq, ctx.time);
  }
  /** (pursuit) a strike that has ACTUALLY STARTED (its tell published) by a living member clears the no-ground clock and
   *  wins its step over a later failure that step, as a found point does (the Lead's (d)). */
  private noteStrike(ctx: SimContext): void {
    if (this.courtBox) (this.hasPlace(), (this.closeLeft = 0));
    const blind = this.squad ? COURT_BLIND.get(this.squad) : undefined;
    if (blind) blind.t = 0; // (WHITE_ARRIVAL.courts: a strike of the group has begun)
    if (this.area) (this.placeT = 0), (this.placeOn = false), (this.refused = 0);
    if (!this.pursuingNow || !this.squad) return;
    PURSUE_NOGROUND.delete(this.squad);
    PURSUE_FOUND_AT.set(this.squad, ctx.time);
  }
  /** (pursuit) no valid appear point exists for the group: no PORTAL arrival starts; it keeps to the road, and one within
   *  reach of him still strikes from where it stands. */
  private get pursueHold(): boolean {
    return this.pursuingNow && PURSUE_NOGROUND.has(this.squad!);
  }
  /** (pursuit) where it waits while holding: the path point nearest him (dry road), pulled toward him to ≤ pursueHoldRadius. */
  private holdPoint(ctx: SimContext, at: Vec3): Vec3 {
    const path = this.pursuitCfg(ctx); // (the same joined line as the corridor)
    if (!path) return this.pos;
    const q = polyDist(path, at).q;
    const d = distXZ(q, at);
    if (d <= PHANTOM_AI.pursueHoldRadius) return q;
    return q;
  }
  /** (pursuit) `q` inside a fort's box or a shrine's shelter: no arrival is led there. */
  private shelteredPlace(ctx: SimContext, q: Vec3): boolean {
    return (ctx.level.forts ?? []).some((f) => inBoxXZ(f.sealInside ?? f.courtyard, q)) || inShrineQuiet(ctx.level, q, PHANTOM_AI.shrineReach);
  }
  /** (pursuit) an arrival's lead: a point AHEAD of a fast-moving player along the path, or null (today's search). */
  private leadPoint(ctx: SimContext, p: Actor): Vec3 | null {
    const path = this.pursuitCfg(ctx); // (the same joined line as the corridor)
    if (!path || path.length < 2) return null;
    const v = p.vel;
    const sp = Math.hypot(v.x, v.z);
    if (sp < PHANTOM_AI.leadMinSpeed) return null;
    // the time from this search to its strike: vanish + unseen + the portal's tell + the leap
    const L = Math.min(PHANTOM_AI.leadCap, sp * (PHANTOM.vanishTime + PHANTOM.unseenTime + PHANTOM.appearTell + PHANTOM.leapTime));
    const near = polyDist(path, p.pos);
    // walk along the path from his nearest point in the direction of his velocity
    const seg = near.i;
    const tx = path[seg + 1].x - path[seg].x;
    const tz = path[seg + 1].z - path[seg].z;
    const fwd = tx * v.x + tz * v.z >= 0;
    let left = L;
    let cur = near.q;
    let i = fwd ? seg + 1 : seg;
    while (left > 0 && i >= 0 && i < path.length) {
      const nx = path[i];
      const d = distXZ(cur, nx);
      if (d >= left) {
        const f = left / Math.max(d, 1e-6);
        cur = { x: cur.x + (nx.x - cur.x) * f, y: cur.y + (nx.y - cur.y) * f, z: cur.z + (nx.z - cur.z) * f };
        left = 0;
        break;
      }
      left -= d;
      cur = { ...nx };
      i += fwd ? 1 : -1;
    }
    if (left > 1e-6) return null; // never beyond the path's end
    if (this.shelteredPlace(ctx, cur)) return null;
    const dx = cur.x - p.pos.x;
    const dz = cur.z - p.pos.z;
    const l = Math.hypot(dx, dz);
    if (l < 1) return null;
    const cos = (dx * v.x + dz * v.z) / (l * sp);
    if (cos < Math.cos((PHANTOM_AI.leadHalfDeg * Math.PI) / 180)) return null;
    const g = ctx.physics.groundHeight(cur.x, cur.z, cur.y + 2);
    return { x: cur.x, y: Number.isFinite(g.y) ? g.y : cur.y, z: cur.z };
  }
  /** Rise: alert at the player, its first vanish no sooner than the ambush tell (no strike before ambushNoStrike). */
  private springNow(ctx: SimContext, place = false): void {
    if (this.aware === 'alert') return;
    if (!place && this.heldDown(ctx)) return; // (`place`: a battle's `up` has a free one for it)
    this.ambushSprung = true;
    if (this.bound(ctx)) this.fresh = true;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const unseen = this.unseenNow;
    this.becomeAlert(ctx, 'group', p ? { ...p.pos } : this.ambush ? { ...this.ambush.at } : null);
    this.untilVanish = Math.max(this.untilVanish, PHANTOM_AI.ambushTell);
    if (unseen) this.rise(ctx, this.livingMembers(ctx));
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.claimId(ctx)) return;
    if (this.dead) return;
    if ((reason !== 'body' && this.edge(ctx, ctx.player)) || this.heldDown(ctx)) return; // (no word of a player beyond a battle's edge; one held down unseen comes by its own rule)
    if (this.hunter && this.hRole === 'asleep') return; // (THE HUNT) only its controller wakes it
    if (this.ambush && this.aware === 'unaware') {
      if (this.areaAway) return; // (`pursueArea`: not there to be told)
      // (ambush) a hidden flagged member is woken ONLY through its group's spring (with the cue): a squadmate's shout, a
      // hit or its boss springs the group; a noise somebody reports and anything else it is blind to while it
      // lies in wait (what it sees and hears of him itself: lookAndListen)
      if (reason === 'group' || reason === 'hit' || reason === 'boss') {
        if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
        // (the barred gate's stall alert: whatever his place in the trigger and the re-arm say, it raises the group — but while
        //  the squad before it still holds down a group a barred gate counts, nothing said to it wakes it: only his own hit on
        //  one of them, which comes by receiveHit. A group no gate counts (the palace's 517): a squad notice alone is held back)
        if ((reason === 'group' || ctx.level.barredGates?.some((g) => g.groups.includes(this.groupId))) && this.prerequisiteLives(ctx)) return;
        this.wakeGroup(ctx, reason === 'hit');
      }
      return;
    }
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.know(at, null, ctx.time);
      this.searchT = 0;
      this.arrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at, reason);
  }

  /** Nearby assassination (shared/perception): wakes this individual (even if lying in wait) to investigate the victim as
   *  suspicious, with no shout, no ambush spring, and no player knowledge; preserves asleep hunter, unseen/not-there, battle, and armAfter gates. */
  noticeAssassination(ctx: SimContext, at: Vec3): void {
    if (!(this.ambush && this.aware === 'unaware')) return this.notice(ctx, at, 'noise');
    if (!this.claimId(ctx) || this.dead) return;
    if (this.held || this.heldDown(ctx) || this.unseenNow || this.areaAway) return;
    if (this.hunter && this.hRole === 'asleep') return;
    if (this.prerequisiteLives(ctx)) return;
    this.becomeSuspicious(ctx, at, 'noise');
  }

  /** The launcher's cue asks the receiver (shared EnemyActor.launchable?): on its feet, physical, not in its leap. */
  /** Is there a kill volume / deep water in the column under its feet at `p` (down to the ground there)? */
  private columnHazard(ctx: SimContext, p: Vec3): boolean {
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.05).y;
    const bottom = Number.isFinite(g) ? g - 0.1 : p.y - 30;
    const col = { min: { x: p.x - R, y: bottom, z: p.z - R }, max: { x: p.x + R, y: p.y + H, z: p.z + R } };
    return ctx.physics.inZone(col, 'killVolume') || ctx.physics.inZone(col, 'deepWater');
  }
  /** Is its body (at its current pose) in a kill volume / deep water it was not in at `before`? */
  private hazardEntered(ctx: SimContext, before: Vec3): boolean {
    const now = this.bounds();
    const was = bodyBox({ pos: before, radius: R, height: H });
    for (const k of ['killVolume', 'deepWater'] as const) if (ctx.physics.inZone(now, k) && !ctx.physics.inZone(was, k)) return true;
    return false;
  }
  launchable(): boolean {
    return this.launchEligible(this.clock);
  }
  /** ONE launch-eligibility rule for the cue (launchable) and the receiver, decided BEFORE any sequence cancellation:
   *  on its feet (grounded), fully physical (not vanishing, not in a portal tell, not bodyless / limbo), not in its leap,
   *  not down / getting up / already launched, and outside the knockdown / launch immunity clock. */
  private launchEligible(time: number): boolean {
    if (this.dead || !this.grounded || !this.bodyPresent()) return false;
    if (this.seq === 'vanish' || this.seq === 'gone' || this.seq === 'tell' || this.seq === 'leap' || this.seq === 'limbo') return false;
    if (this.react === 'down' || this.react === 'getUp' || this.react === 'launched') return false;
    return time >= this.knockImmuneUntil;
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.claimId(ctx)) return NO_HIT;
    if (this.dead || !this.bodyPresent()) return NO_HIT;
    // Judge an outlying throw before it can wake the thicket or start the group's fight clock.
    const player = ctx.player;
    const distance = player && player.id === hit.attackerId ? distXZ(player.pos, this.post) : 0;
    const beyond = distance > PHANTOM_AI.leash && hit.kind !== 'assassination' && !this.huntAuthored &&
      !this.ambush?.leash && !this.ambush?.pursue && !(this.ambush && PHANTOM_AI.snowPursuit) && !battleOf(ctx.level, this.groupId);
    if (player && beyond) {
      if (this.phaseOut && (this.seq === 'vanish' || this.seq === 'gone')) return NO_HIT;
      const launch = (hit as { thrownFrom?: Vec3 }).thrownFrom;
      if (this.protectedGround(ctx, player.pos) || (launch && this.protectedGround(ctx, feetOfThrow(launch)))) return NO_HIT;
      const answer = this.stretch ?? new LeashStretch();
      const reach = PHANTOM.leapSpeedMax * PHANTOM.leapTime + PHANTOM.strikeRadius;
      if (!answer.struck(ctx.time, distance, PHANTOM_AI.leash, reach)) return NO_HIT;
      this.stretch = answer;
      this.leashOut = 0;
      // Remember the thrower's position long enough to decide one portal, even
      // beyond sight range. No live tracking: a sidestep still loses him.
      this.sinceSeen = -PHANTOM.firstVanishDelay;
    }
    if (this.squad && ctx.player && hit.attackerId === ctx.player.id) FOUGHT_AT.set(this.squad, ctx.time);
    // (no free kills) its phase-out is UNTARGETABLE: the vanish into the hold, and the hold, take no hit (an ordinary
    // vanish stays hittable as on main)
    if (this.phaseOut && (this.seq === 'vanish' || this.seq === 'gone')) return NO_HIT;
    const silent = hit.kind === 'assassination';
    // a hit on a hidden member springs its group AT ONCE with its cue and releases nobody (a hit-sprung group has no
    // distance leash): two groups are awake together only when his own hit woke the second
    // (Sol r4: a hit before its first update — for a member of a group authored to PURSUE only; an unmarked ambush as before)
    if (this.ambush?.pursue && !silent && !this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.area = this.areaCfg(ctx);
    this.areaCtx = ctx;
    // (`pursueArea`) his hit from outside it counts once and wakes nobody
    const fromOutside = !!this.area && !!ctx.player && hit.attackerId === ctx.player.id && this.hitFromOutside(hit, ctx.player);
    if (fromOutside && this.areaDue) return NO_HIT; // (it has had its one hit, and goes when its leap is over)
    let fromQuiet = false; // (QUIET PLACES) his hit, made from inside one
    if (this.huntAuthored && ctx.player && hit.attackerId === ctx.player.id) {
      // (the reviewer's read of 6a717ce8 (4)) a projectile of his landing after he died: no damage, no wake, no hunt, no
      // truce event
      if (!ctx.player.alive()) return NO_HIT;
      const hc = this.huntCtlAuthored(ctx);
      // the GLADE's truce, and a sleeper beyond its answer leash of him while he stands outside: no damage, no wake
      // (the truce) a projectile's hit is judged ONLY by where it was released (stamped inside a glade: refused); his own
      // blow, with no source, by where he stands (the glade; the answer range outside the bounds)
      const bySource = !!hc?.bySource(hit as { sourceId?: number });
      if (bySource ? hc!.gladeThrown(hit as { sourceId?: number }) || hc!.untouchable(this, ctx.player, true) : this.huntUntouchable || hc?.untouchable(this, ctx.player)) return NO_HIT;
      if (hc?.quietAway(this)) return NO_HIT; // (QUIET PLACES: his hit from inside has sent it away already)
      if (this.huntStalkingAt(ctx.time)) return NO_HIT; // (R1) a stalking hunter cannot be hurt: the blow passes it
      fromQuiet = !!hc?.quietHit(hit as { sourceId?: number; thrownFrom?: Vec3 }, ctx.player);
      this.huntHitAt = ctx.time;
      hc?.noteHitTime(ctx.time); // (its `hit` follows: the truce's `until` from this hit's own time)
      // FROM OUTSIDE: a hunter he hurts while he stands outside the bounds starts no hunt — it and its group answer him
      // as main's ordinary leashed ambush (main's hit-sprung spring below, with its cue)
      // (not one let go inside a quiet place: its survivor vanishes, a hunter still)
      if (!silent && !fromQuiet && this.hunter && this.hRole === 'asleep' && hc && !hc.isInside(ctx.player)) hc.answer(ctx, this.groupId);
    }
    if (this.hunter) {
      // (THE HUNT) a non-assassination hit on an asleep hunter: its wake is judged at the controller's next step
      if (!silent && this.hRole === 'asleep') this.huntCtl(ctx)?.queueHit(this, !!ctx.player && hit.attackerId === ctx.player.id);
    } else if (this.ambush && !silent && this.squad && this.squad.ambushAt === null && ctx.player && hit.attackerId === ctx.player.id && !fromOutside) this.wakeByHit(ctx);
    const exchanging = this.huntInStrikeAt(ctx.time) && !fromQuiet && !!player && hit.attackerId === player.id;
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    if (fromQuiet && this.hunter && !r.killed) this.hc!.quietStruck(this, r.damage);
    if (fromOutside && !r.killed) {
      // (its LEAP is committed: a light hit lands and does not stop it, from out there as from in here)
      const swept = hit.kind === 'legSweep' && this.react === 'none' && ctx.time >= this.knockImmuneUntil;
      if (this.seq === 'leap' && !hit.heavy && !swept) this.areaDue = true;
      else this.areaLeave(ctx);
      return { applied: true, damage: r.damage, killed: false };
    }
    // (no free kills) struck by him while it has no strike of any kind against him: it phases out as soon as it can act
    const pHit = ctx.player;
    if (!r.killed && !silent && pHit && pHit.alive() && hit.attackerId === pHit.id && this.seq === 'none' && (!!this.courtBox || this.strikeExistsAgainst(ctx, pHit.pos) !== true)) this.struckUnanswered = true;
    // a hit cancels a teleport in progress (vanish / tell; the leap only for a heavy hit): the body is back, fully present,
    // where it safely can be
    // the LEAP is committed (the commit cue): a light hit lands but does not stop it; a heavy one does — and so does a
    // LEG SWEEP that lands on an eligible (not downed, not knockdown-immune) phantom: it knocks a light enemy down
    // whatever it is doing
    const downed = this.react === 'down' || this.react === 'getUp' || this.react === 'launched';
    const sweepDown = hit.kind === 'legSweep' && !downed && ctx.time >= this.knockImmuneUntil;
    // the LAUNCHER (light-light-heavy): a light enemy on its feet is thrown up — never out of its committed leap
    const launchUp = launchOf(hit) > 0 && this.launchEligible(ctx.time); // (an ineligible launch is an ordinary hit)
    const committedLeap = this.seq === 'leap' && !hit.heavy && !r.killed && !sweepDown;
    const interrupted = this.seq === 'vanish' || this.seq === 'tell' || (this.seq === 'leap' && !committedLeap);
    if (this.hunter && interrupted && (this.seq === 'tell' || this.seq === 'leap')) this.huntEnd = ctx.player && hit.attackerId === ctx.player.id ? 'his' : 'other';
    if (interrupted || this.seq === 'recover') this.cancelSequence(ctx, r.killed ? 'death' : 'hit');
    if (r.killed) {
      this.die(ctx, silent);
      if (exchanging) this.hc?.retreat(ctx, this, true);
      return { applied: true, damage: r.damage, killed: true };
    }
    if (committedLeap) {
      this.becomeAlert(ctx, 'hit', { x: hit.pos.x, y: this.pos.y, z: hit.pos.z });
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    if (exchanging && interrupted) this.huntCutAt = ctx.time; // interrupted at its mark: still a hittable opponent
    if (exchanging && !downed && !launchUp && !sweepDown && !hit.heavy && (hit.kind === 'swipe' || hit.kind === 'sprintSlash') && r.damage > 0) {
      this.blows++;
      if (this.blows >= 2 && ctx.time >= this.warpReadyAt && this.hp() * 3 > this.maxHp() && this.slipCut(ctx, player))
        return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    const p0 = ctx.player;
    // No hunt or retreat in a closed battle: both light hits count, even when there is no legal side exit.
    if (this.room && p0?.alive() && this.aware === 'alert' && hit.attackerId === p0.id && !hit.heavy && !downed && !launchUp &&
        (hit.kind === 'swipe' || hit.kind === 'sprintSlash') && r.damage > 0 && !this.edge(ctx, p0)) {
      this.roomBlows++;
      if (this.roomBlows >= 2 && ctx.time >= this.roomBlinkAt && this.roomBlink(ctx, p0))
        return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    const revealAt = !!p0 && p0.alive() && p0.id === hit.attackerId && !this.edge(ctx, p0) && (beyond || distXZ(p0.pos, this.pos) <= PHANTOM_AI.hitRevealRange) ? p0.pos : { x: hit.pos.x, y: this.pos.y, z: hit.pos.z };
    // knocked down: further hits deal damage but never restart or extend it — their push still moves it (a sprint
    // slash, a fire burst), through the same forced-displacement guard as any knockback
    if (downed) {
      if (this.react === 'launched') {
        // JUGGLE (the shared rule): up to LAUNCH.juggleMax air hits lift it, each by juggleVy × juggleFalloff^n; later
        // ones only damage; horizontal knockback stays (the forced-move guard validates it)
        this.vel.x = hit.knockback.x;
        this.vel.z = hit.knockback.z;
        if (this.juggles < LAUNCH.juggleMax) {
          this.vel.y = LAUNCH.juggleVy * Math.pow(LAUNCH.juggleFalloff, this.juggles);
          this.juggles++;
        }
      } else if (hit.knockback.x !== 0 || hit.knockback.z !== 0 || hit.knockback.y > 0) {
        this.vel.x = hit.knockback.x;
        this.vel.z = hit.knockback.z;
        this.vel.y = this.grounded ? hit.knockback.y : Math.min(this.vel.y, hit.knockback.y); // never lifted in the air
        this.grounded = this.grounded && hit.knockback.y <= 0;
      }
      this.becomeAlert(ctx, 'hit', revealAt);
      return { applied: true, damage: r.damage, killed: false, staggered: false };
    }
    // LEG SWEEP (slide attack): knocked down (KNOCKDOWN.down + getUp), its sequence, lock, token and reservation
    // released; within KNOCKDOWN.immunity after getting up another leg cut only flinches
    if (launchUp) {
      // launched: airborne, cannot act (its sequence, lock, token and reservation released); hits in the air deal damage
      // but never extend it; on landing it gets up (KNOCKDOWN.getUp)
      if (this.seq !== 'none') this.cancelSequence(ctx, 'hit');
      this.releaseStrikeWindow();
      this.releaseMelee();
      this.react = 'launched';
      this.reactT = 0;
      this.juggles = 0;
      this.vel = { x: hit.knockback.x, y: launchOf(hit), z: hit.knockback.z };
      this.grounded = false;
      this.flourish = 0;
      this.becomeAlert(ctx, 'hit', revealAt);
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    if (sweepDown) {
      if (this.seq !== 'none') this.cancelSequence(ctx, 'hit');
      this.releaseStrikeWindow();
      this.releaseMelee();
      this.react = 'down';
      this.reactT = 0;
      this.vel = { ...hit.knockback };
      this.grounded = false;
      this.flourish = 0;
      this.becomeAlert(ctx, 'hit', revealAt);
      return { applied: true, damage: r.damage, killed: false, staggered: true };
    }
    // every light hit flinches (no immunity); heavy hits — and any hit that breaks a teleport — stagger
    this.react = hit.heavy || interrupted ? 'stagger' : 'hurt';
    this.reactT = 0;
    const airborne = !this.grounded;
    this.vel = { x: hit.knockback.x, y: airborne ? Math.min(this.vel.y, hit.knockback.y) : hit.knockback.y, z: hit.knockback.z };
    this.grounded = false;
    this.flourish = 0;
    this.becomeAlert(ctx, 'hit', revealAt);
    return { applied: true, damage: r.damage, killed: false, staggered: this.react === 'stagger' };
  }

  private die(ctx: SimContext, silent: boolean): void {
    this.cancelSequence(ctx, 'death');
    if (this.seq === 'limbo') {
      // nowhere safe to put the body: it falls where it stood
      this.phaseOut = false;
      this.seq = 'none';
      this.endSequence(ctx);
    }
    this.releaseSquad();
    this.dead = true;
    this.standsBy = false;
    this.assassinated = silent;
    {
      // (pursuit) the death of the holder's last member frees the slot (re-arming nothing): the suppressed triggers are
      // judged again on this step
      const slot = PURSUE_SLOT.get(ctx.physics);
      if (slot && slot.groupId === this.groupId && !ctx.actors.some((a) => a instanceof PhantomActor && a.groupId === this.groupId && !!a.ambush && !a.dead && !a.retired)) {
        PURSUE_SLOT.delete(ctx.physics);
        this.trySlot(ctx);
      }
    }
    this.presence = 1;
    this.shoutIn = null;
    this.react = 'none';
    this.unlisten?.();
    this.unlisten = null;
    this.unlistenGate?.();
    this.unlistenGate = null;
    this.unlistenAmbush?.();
    this.unlistenAmbush = null;
  }

  /**
   * (B-RESUME.2) The PLAYER DIED while its group's boss is alive and unbeaten: the phantom is RE-SEATED like the boss —
   * its sequence aborted (portals closed, reservations and tokens released), queued alarms dropped, FULL health,
   * unaware, walking back to its post. Only a death does this: a living player leashing the boss changes nothing. A
   * phantom that died stays dead; a beaten boss's phantoms are left as they are.
   */
  private onPlayerDeath(ctx: SimContext): void {
    if (this.dead) return;
    const boss = ctx.actors.find((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && !!(a as { bossInfo?: unknown }).bossInfo);
    if (!boss) return;
    this.abortSequence(ctx);
    this.react = 'none';
    this.shoutIn = null;
    this.health.hp = this.health.max;
    this.becomeUnaware(ctx);
  }

  /**
   * (B-RESUME.2 C) The game is about to REMOVE this living actor (an unbeaten boss's group re-spawned on a resume): its
   * sequence is cancelled (portals closed, no strike), every claim of its id released, its listeners dropped. After
   * this nothing of the instance affects the sim. On a dead phantom: a no-op (it holds nothing).
   */
  /** (B-RESUME.4) its ACTUAL death (a corpse) — not a bodyless moment: a corpse no longer owns its id */
  idDead(): boolean {
    return this.dead;
  }
  /** (B-RESUME.3) the id claim, made before ANY handler, squad join, engagement or hit of this instance */
  private claimId(ctx: SimContext): boolean {
    if (this.inert) return false;
    if (!this.idClaimed) {
      this.idClaimed = true;
      if (!claimLiveId(ctx, this, 'phantom')) return false;
    }
    return true;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    if (this.inert) return; // an inert duplicate holds nothing — and must never release the original's claims
    if (!this.dead) {
      this.cancelSequence(ctx, 'death');
      if (this.seq === 'limbo') {
        this.phaseOut = false;
        this.seq = 'none';
        this.endSequence(ctx);
      }
      this.releaseSquad();
      if (this.squad) releaseClaimsOf(this.squad, this.id);
      this.shoutIn = null;
    }
    // its squad membership (only while it is still this instance's)
    if (this.squad && this.squad.members.get(this.id) === (this as unknown)) {
      this.squad.turn?.drop(this.id, ctx.time);
      this.squad.members.delete(this.id);
    }
    this.unlisten?.();
    this.unlisten = null;
    this.unlistenGate?.();
    this.unlistenGate = null;
    this.unlistenAmbush?.();
    this.unlistenAmbush = null;
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    if (!ctx.level.battles || this.retired || this.inert || !this.bound(ctx)) return this.ownUpdate(ctx);
    const from = { ...this.pos };
    this.edgeWorld = ctx.physics;
    this.held = heldGround(ctx.physics, this);
    this.steer.closed = closedGround(ctx.physics, this);
    this.keeps = !this.dead && standsByNow(ctx.physics, this);
    if (this.keeps) (this.fresh = true), (this.keptAt = ctx.time);
    this.askPlace(ctx);
    this.ownUpdate(ctx);
    // (the edge stops whatever moved it, as a wall does; a leap it stops falls there and cuts from there)
    if (keepOnSide(ctx, this.steer.closed, from, this, R, H) && this.seq === 'leap') this.leapStopped = true;
    this.settleTurn(ctx);
  }

  // ---------------------------------------------------------------- in a battle: the shared turn (shared/turn.ts), its ground, standing by
  // Read afresh at the start of each of its steps; for one no battle binds they stay as here.
  /** The world whose edges it keeps to (null: no battle binds it). */
  private edgeWorld: PhysicsWorld | null = null;
  /** The ground that takes the place of its leash. */
  private held: readonly Box3[] | null = null;
  /** Counters for the act-arena fence (`inArena`, Lead e6d60dc9): total queries and refusals. */
  arenaChecks = 0;
  arenaRefusals = 0;
  /** (Lead aee46b54, battles with acts only) Next search step after an ordinary search found 0 spots may try plain-sight in-view arrival. */
  private tryInViewNext = false;
  /** Counters (Lead aee46b54 / 2d88dc6b): times the battles-with-acts plain-sight fallback ran, and times even it found nothing. */
  inViewFallbackUses = 0;
  inViewFallbackEmpty = 0;
  /** It stands by (Battle.standBy; not `standsBy`, which is the whites' own notice rule). */
  private keeps = false;
  private keptAt = -Infinity;
  /** It has risen or joined and warned of nothing since: its first strike is one the player sees come. */
  private fresh = false;
  /** s its next strike from the ground has waited for the player to look. */
  private unshown = 0;
  /** May it press the player on foot? */
  private mayClose = true;
  /** Where the player last was within its reach since its warning opened: once warned of, the cut lands there. */
  private aimAt: Vec3 | null = null;
  /** The next choice of a place while it waits for its turn, and until when the last one's answer 'none in his view' counts. */
  private placeAgain = -Infinity;
  private noneInView = -Infinity;

  /** Do the battles' rules bind it? A MEMBER of any battle, and one whose class has its part. Anyone else is what it always was. */
  private bound(ctx: SimContext): boolean {
    return !!ctx.level.battles && (!!battleOf(ctx.level, this.groupId) || keepsToEdge(ctx.physics, this));
  }
  /** Does an edge that binds it lie between it and the player, or does its battle sleep? */
  private edge(ctx: SimContext, him: Actor | null): boolean {
    return this.bound(ctx) && edgeBetween(ctx, this, him);
  }
  /** May it begin anything against the player: it does not stand by, no edge lies between them, and it is on its own side. */
  private mayBegin(ctx: SimContext): boolean {
    if (this.stretch && ctx.player && this.protectedGround(ctx, ctx.player.pos)) return false;
    if (!this.arenaOk(ctx.physics, this.pos)) return false;
    return !this.bound(ctx) || (!this.keeps && !edgeBetween(ctx, this, ctx.player) && !wrongSide(ctx.physics, this, this.pos.x, this.pos.z));
  }
  /** (Lead e6d60dc9) Ask shared `inArena` and record queries/refusals. Always true until the runner names this white as arrived. */
  private arenaOk(world: PhysicsWorld, q: Vec3): boolean {
    this.arenaChecks++;
    const ok = inArena(world, this, q.x, q.z, q.y);
    if (!ok) this.arenaRefusals++;
    return ok;
  }
  /** Nearest point inside the open act's ground boxes to `from` (used when clamping a goal or returning from outside `inArena`). */
  private arenaHome(world: PhysicsWorld, from: Vec3 = this.pos): Vec3 | null {
    const b = battleOf(world.level, this.groupId) as GardenBattleV2 | undefined;
    if (!b?.acts) return null;
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (const a of b.acts) {
      if (!a.ground) continue;
      for (const box of a.ground) {
        const cx = clamp(from.x, box.min.x, box.max.x), cz = clamp(from.z, box.min.z, box.max.z);
        if (!inArena(world, this, cx, cz, from.y)) continue;
        const d = (cx - from.x) ** 2 + (cz - from.z) ** 2;
        if (d < bestD) { bestD = d; best = { x: cx, y: from.y, z: cz }; }
      }
    }
    return best;
  }
  /** One warning at a time: may its own begin now? The last question before one. */
  private myTurn(ctx: SimContext): boolean {
    const t = this.squad?.turn;
    if (!t) return true;
    if (this.fresh && ctx.time - this.keptAt < JOIN_HOLD - 1e-9) return false;
    // Both kinds of leap have a fixed warning. Never promise a longer one to
    // get a turn from behind; ask still handles the lane's initial grace.
    const warning = PHANTOM.appearTell + PHANTOM.leapTime;
    if (this.fodder && warning < (t.behindWarning(this.id, ctx.time) ?? 0)) return false;
    return t.ask(this.id, ctx.time, false, warning);
  }
  /** Its warning is out: the turn is its own until the cut is over. */
  private takeTurn(ctx: SimContext, target: Vec3 | null): void {
    if (!this.edgeWorld) return;
    this.fresh = false;
    this.unshown = 0;
    this.aimAt = target ? { ...target } : null;
    this.squad?.turn?.begin(this.id, ctx.time, ctx.time + PHANTOM.appearTell + PHANTOM.leapTime + TURN_SLACK);
  }
  /** THE ONE PLACE WHERE ITS TURN ENDS: it neither warns nor leaps any more (the cut is done, or it was called off). Asked at the end of every
   *  step and of every sequence. The recovery is not part of the turn. */
  private settleTurn(ctx: SimContext): void {
    const t = this.squad?.turn;
    if (!t || !t.mine(this.id) || (!this.dead && ((this.seq === 'tell' && !this.returnPlain) || this.seq === 'leap'))) return;
    if (this.squad!.members.get(this.id) === (this as unknown)) t.end(this.id, ctx.time); // (a corpse never ends the turn of a fresh one)
  }
  /** Would he see it arrive at `q`: its whole figure in his picture, and as the battle's runner asks it (a clear line to its middle)? */
  private shownAt(ctx: SimContext, p: Actor, q: Vec3): boolean {
    const cam = !!(p as Partial<{ camera(): unknown }>).camera?.();
    return (!cam || arrivalRank(ctx, p, q) !== null) && inPicture(ctx, { x: q.x, y: q.y + H / 2, z: q.z });
  }
  /** Non-null when this phantom belongs to a heart battle: at most one member of that battle runs an appear search per step. */
  private battleTicket(ctx: SimContext): number | null {
    return battleOf(ctx.level, this.groupId) ? this.groupId : null;
  }
  /** Gone, a place chosen for its strike: may its portal open now? While it waits the place is kept good: near where he is, free, and in his
   *  view if any place there is free. Its position is that place, so that the runner can tell whether he sees it. */
  private turnWhileGone(ctx: SimContext): boolean {
    const t = this.squad?.turn, p = ctx.player;
    if (!t || !p || !p.alive() || !this.appearAt) return true;
    const show = true; // (every return, not the first alone)
    const filter = this.appearFilter(this.seqFrom ?? this.pos), d = distXZ(this.appearAt, p.pos);
    const unseen = show && !this.shownAt(ctx, p, this.appearAt);
    const stale = unseen || (this.room ? d < 2.5 || d > 6.001 : d < PHANTOM.appearDistMin - 0.5 || d > PHANTOM.appearDistMax + 0.5) || !this.spotOk(ctx, this.appearAt, filter);
    if (stale && ctx.time >= this.placeAgain - 1e-9 && takeSearch(ctx, this.id, false, this.battleTicket(ctx))) {
      this.placeAgain = ctx.time + PLACE_AGAIN;
      this.searches++;
      const okInView = (q: Vec3) => filter(q) && this.shownAt(ctx, p, q);
      let r = show ? searchInFrame(ctx, this, p, { ...p.pos }, okInView, !!this.room) : null;
      if (this.room && !r) return false;
      if (show && !r?.chosen) {
        const v = searchAppearPoint(ctx, this, p, { ...p.pos }, this.id * 1000 + this.searchCount++, okInView, true, { allowView: true });
        if (v.chosen) r = v;
      }
      if (show && !r) this.noneInView = this.placeAgain + 2 * FIXED_DT;
      r ??= searchAppearPoint(ctx, this, p, { ...p.pos }, this.id * 1000 + this.searchCount++, filter, true);
      this.lastSearch = r;
      if (r.chosen) this.appearAt = { ...r.chosen.pos };
    }
    this.pos = { ...this.appearAt };
    // (he has just turned away from it: a place in his view is looked for first)
    if (this.room && !this.roomSpot(ctx, p, this.appearAt)) return false;
    if (show && ctx.time > this.noneInView && !this.shownAt(ctx, p, this.appearAt)) return false;
    return this.myTurn(ctx);
  }
  // Keep the published place clear for the full warning, even after its owner leaps away.
  private roomApart(q: Vec3, now: number): boolean {
    if (this.roomPair && this.squad) for (const a of this.squad.members.values()) {
      if (a instanceof PhantomActor && a !== this && a.roomMark && now < a.roomMark.until && distXZ(q, a.roomMark.at) < 2.5) return false;
    }
    return true;
  }
  private roomSpot(ctx: SimContext, p: Actor, at: Vec3): boolean {
    const d = distXZ(at, p.pos);
    return d >= 2.5 && d <= 6.001 && this.shownAt(ctx, p, at) &&
      ctx.physics.lineOfSight({ ...at, y: at.y + CHEST }, { ...p.pos, y: p.pos.y + CHEST }) &&
      this.spotOk(ctx, at, this.appearFilter());
  }
  private roomBlink(ctx: SimContext, p: Actor): boolean {
    const from = { ...this.pos }, yaw = playerView(p).yaw;
    const side = (from.x - p.pos.x) * Math.cos(yaw) - (from.z - p.pos.z) * Math.sin(yaw) >= 0 ? -1 : 1;
    for (const radius of [4, 3, 5]) for (const angle of [0.65, 0.4, 0.9]) {
      const a = yaw + side * angle;
      const q = groundAtLanding(ctx, p.pos.x + radius * Math.sin(a), p.pos.z + radius * Math.cos(a), this.post.y + 0.2);
      if (!q || distXZ(from, q) < 2 || !this.roomSpot(ctx, p, q) || !sweptSolidsFree(ctx, from, q, true)) continue;
      this.materialize(q);
      this.react = 'none';
      this.steer.resetEpisode();
      this.yaw = this.wantYaw = yawToward(q, p.pos);
      this.roomBlows = 0;
      this.roomBlinkAt = ctx.time + 3;
      if (this.roomPair) this.roomMark = { at: q, until: ctx.time + PHANTOM.appearTell + PHANTOM.leapTime };
      ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from, to: q, duration: 0.16 });
      ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from, to: q, duration: 0.24, portalId: 1 });
      return true;
    }
    return false;
  }
  /** A strike from where it stands: its turn, and the player looks at it (or has not for SHOWN_WAIT s). */
  private turnOnFoot(ctx: SimContext): boolean {
    const p = ctx.player;
    if (this.squad?.turn && p && !this.shownAt(ctx, p, this.pos) && this.unshown < SHOWN_WAIT) {
      this.unshown += ctx.dt;
      return false;
    }
    return this.myTurn(ctx);
  }
  /** Its open warning's target: him while he is in its reach, then where he last was. (What was warned of lands, though he has stepped out.) */
  private warnedAt(ctx: SimContext, target: Vec3 | null): Vec3 | null {
    const beyond = this.edge(ctx, ctx.player);
    if (target && !beyond && this.inReach(target)) this.aimAt = { ...target };
    return this.held || beyond ? this.aimAt ?? target : target;
  }
  /** At most so many press the player on foot: may it? Asked every step it is on its feet and awake. */
  private askPlace(ctx: SimContext): void {
    const t = this.squad?.turn, p = ctx.player;
    this.mayClose = true;
    if (!t || this.dead || this.keeps || !p || !p.alive() || this.aware !== 'alert' || this.seq !== 'none' || this.edge(ctx, p)) return;
    this.mayClose = t.mayPress(this.id, ctx.time, distXZ(this.pos, p.pos));
  }
  /** m from the player outside which it holds off without a place; 0: it has one, or there is no such limit. */
  private offAt(ctx: SimContext): number {
    const near = this.mayClose ? undefined : this.squad?.turn?.limit(ctx.time)?.within;
    return near === undefined ? 0 : near + TURN.clear;
  }
  /** Off its ground all the same (set or pushed there): straight back in before anything else, and nothing begun on the way. */
  private comeIn(ctx: SimContext): boolean {
    if (!wrongSide(ctx.physics, this, this.pos.x, this.pos.z)) return false;
    const ground = battleOf(ctx.level, this.groupId)?.ground;
    if (!ground) return false; // (it stands on another's)
    this.squad!.leaveRing(this.id);
    this.releaseMelee();
    this.flourish = 0;
    this.holding = false;
    this.role = 'return';
    if (this.aware === 'unaware') this.returning = true;
    this.moveTo(ctx, this.inside(ground, this.pos), NINJA.chaseSpeed * this.variance.speed, 0.1);
    return true;
  }
  /** The point of this ground nearest to `p`, a little inside its edge. */
  private inside(ground: readonly Box3[], p: Vec3): Vec3 {
    let best = p, d = Infinity;
    for (const b of ground) {
      const mx = Math.min(0.3, (b.max.x - b.min.x) / 2), mz = Math.min(0.3, (b.max.z - b.min.z) / 2);
      const q = { x: clamp(p.x, b.min.x + mx, b.max.x - mx), y: p.y, z: clamp(p.z, b.min.z + mz, b.max.z - mz) };
      if (distXZ(q, p) < d) [best, d] = [q, distXZ(q, p)];
    }
    return best;
  }
  /** Does the straight way from `a` to `b` leave its side of an edge? */
  private leavesSide(a: Vec3, b: Vec3): boolean {
    const w = this.edgeWorld;
    if (!w) return false;
    const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.2));
    for (let i = 1; i <= n; i++) if (wrongSide(w, this, a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return true;
    return false;
  }
  /** While it stands by: at its post, facing the player; it starts nothing. */
  private keepPost(ctx: SimContext, p: Actor): void {
    const known = !this.edge(ctx, p);
    if (this.aware !== 'alert') this.becomeAlert(ctx, 'group', known ? p.pos : null);
    if (known) this.know(p.pos, p.vel, ctx.time);
    this.sinceSeen = this.flourish = this.leashOut = this.noStrikeT = 0; // (it does not give him up by its own clock)
    this.struckUnanswered = false;
    this.fallback = false;
    this.holding = false;
    this.untilVanish = Math.max(this.untilVanish, PHANTOM.firstVanishDelay);
    this.role = 'guard';
    this.squad!.leaveRing(this.id);
    this.releaseMelee();
    if (distXZ(this.pos, this.post) > 0.4) this.moveTo(ctx, this.post, NINJA.chaseSpeed * this.variance.speed, 0.3);
    else if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
  }
  /** Its battle has no ground and falls asleep (enemies/battle.ts): an open warning, a vanish and an arrival still to come are over at once, it
   *  stands there whole, and the turn is free. A leap that has begun still cuts. */
  callOff(ctx: SimContext): void {
    if (this.dead || this.retired || this.inert || this.unseenNow) return;
    this.shoutIn = null;
    if (this.seq === 'vanish' || this.seq === 'gone' || this.seq === 'tell') this.cancelSequence(ctx, 'blocked');
    this.settleTurn(ctx);
  }
  /** As at the start of the level: whole, at its post, unaware, unseen again if it waits so; nothing of the last fight is kept, and the turn is
   *  free. Without `ctx` it says nothing to anybody. */
  restart(ctx?: SimContext): void {
    if (this.retired || this.inert) return;
    if (ctx && !this.dead && !this.unseenNow && (this.seq === 'vanish' || this.seq === 'gone' || (this.seq === 'tell' && !this.ground)))
      emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...(this.seq === 'tell' ? this.pos : this.seqFrom ?? this.pos) }, reason: 'lost' });
    const sq = this.squad, now = sq?.members.get(this.id);
    if (sq && (!now || now === (this as unknown))) {
      this.releaseSquad();
      releaseClaimsOf(sq, this.id);
      if (ctx) sq.turn?.drop(this.id, ctx.time);
      else sq.turn?.drop(this.id);
    }
    this.holdsStrike = this.holdsMelee = false;
    // the body
    this.health.reset();
    this.dead = this.assassinated = false;
    this.deadTime = 0;
    this.react = 'none';
    this.reactT = this.juggles = 0;
    this.knockImmuneUntil = -Infinity;
    this.getUpFor = KNOCKDOWN.getUp;
    this.stretch = null;
    this.post = { ...this.firstPost };
    this.pos = { ...this.firstPost };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = this.wantYaw = this.postYaw;
    this.placed = this.grounded = false;
    this.wish = { x: 0, z: 0 };
    this.steer.clearOutputs();
    this.steer.resetEpisode();
    // what it knows
    if (ctx) this.setAwareness(ctx, 'unaware', this.alertReason);
    this.aware = 'unaware';
    this.rearInquiry = undefined;
    this.alertReason = 'sight';
    this.meter = 0;
    this.seen = this.heard = false;
    this.sinceSeen = Infinity;
    this.lastKnown = this.stim = this.prevPlayerPos = null;
    this.lastKnownVel = { x: 0, y: 0, z: 0 };
    this.lastKnownTime = -Infinity;
    this.suspPause = this.suspTime = this.searchT = this.flourish = this.lookT = this.rearStartle = 0;
    this.ambushSprung = false;
    this.arrived = this.returning = this.respawned = this.rehideDue = false;
    this.shoutIn = null;
    this.routeIdx = this.routePause = 0;
    this.heardFor = this.heardGap = 0;
    Object.assign(this.loudness, { s: 0, r: 0, at: -Infinity });
    this.found = this.hitOther = this.noticing = this.standsBy = this.senses = this.strikeNoticed = false;
    this.roomReply = false;
    this.roomBlows = 0;
    this.roomBlinkAt = -Infinity;
    this.roomMark = undefined;
    this.standsBySensed = 0;
    this.role = 'guard';
    // its sequence, and every way it waits or comes back
    this.seq = 'none';
    this.seqT = 0;
    this.presence = 1;
    this.untilVanish = this.nextTry = this.tries = 0;
    this.fallback = this.ground = this.leapStopped = this.landBlocked = this.noLand = false;
    this.lastSearch = null;
    this.seqFrom = this.appearAt = this.leapFrom = this.leapTo = this.lastPortal = this.takeoff = null;
    this.hitOnce = new HitOnce();
    this.leashOut = this.takeoffAge = this.fallbackStall = this.noStrikeT = this.closeLeft = this.doorStuck = 0;
    this.phaseOut = this.rising = this.holding = this.footReturn = this.perchWait = this.perchReturn = this.returnPlain = this.waitingClose = false;
    this.waitFort = this.returnFort = null;
    this.settleWalk = null;
    this.returnTries = this.waitRetryAt = this.perchRetryAt = this.refused = 0;
    this.withdrawnAt = this.cueUntil = this.placeAskAt = this.footAskAt = -Infinity;
    this.postAt = Infinity;
    this.footThere = false;
    this.hasPlace();
    this.blind.length = 0;
    // its part in the battle
    this.keeps = this.fresh = false;
    this.keptAt = this.placeAgain = this.noneInView = -Infinity;
    this.tryInViewNext = false;
    this.unshown = 0;
    this.mayClose = true;
    this.aimAt = null;
    // (its group lies in wait again once none of it is up any more: started over one after another, the last of them clears it)
    if (sq && ![...sq.members.values()].some((m) => m !== (this as unknown) && m instanceof PhantomActor && !m.dead && m.aware !== 'unaware')) {
      sq.ambushAt = null;
      for (const kept of [AMBUSH_REARM, AMBUSH_FAR, NOTICE_HOLD, NOTICE_REARM, NOTICE_FROM]) kept.delete(sq);
      AMBUSH_BY_HIT.delete(sq);
    }
    if (this.ambush?.unseen) this.goUnseen();
  }

  private ownUpdate(ctx: SimContext): void {
    if (this.hunter) edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => this.updateBody(ctx));
    else this.updateBody(ctx);
  }
  private updateBody(ctx: SimContext): void {
    if (this.retired) return;
    this.huntUpdT = ctx.time;
    if (this.hunter) this.huntTick(ctx); // (THE HUNT) its controller's step, before this hunter acts
    if (!this.claimId(ctx)) return;
    const dt = ctx.dt;
    this.clock = ctx.time;
    if (this.stretch && !this.returnPlain && !this.stretch.stretched(ctx.time) &&
        (distXZ(this.pos, this.post) <= PHANTOM_AI.leash || (ctx.player?.alive() && distXZ(ctx.player.pos, this.post) <= PHANTOM_AI.leash))) this.stretch = null;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
      // (THE HUNT, the reviewer's read of c654a272 (3)) a hunter's REST SPOT is ONE function of the level and its authored
      // post — that post snapped to the ground as at its placement — used on every path it comes home by
      if (this.huntAuthored) this.post = huntRestSpot(ctx.physics, this.post);
    }
    this.world = ctx.physics;
    if (!this.dead && !this.unlisten)
      this.unlisten = ctx.events.on('playerRespawn', () => {
        this.stretch = null;
        this.respawned = true;
        if (this.ambush) {
          this.rehideDue = true; // (ambush) a shrine resume: back to hidden — each member on its next update, before it acts
          // THE GROUP re-arms at once (before any trigger is evaluated): its latch cleared; a player who resumed INSIDE
          // its radius must first get beyond radius + 1 m before the road trigger can spring it
          if (this.squad) {
            this.squad.ambushAt = null;
            AMBUSH_REARM.set(this.squad, 'check');
            NOTICE_REARM.set(this.squad, ctx.time);
            NOTICE_HOLD.delete(this.squad);
            AMBUSH_FAR.delete(this.squad);
            AMBUSH_BY_HIT.delete(this.squad);
          }
        }
      });
    if (this.rehideDue && !this.dead) {
      this.rehide(ctx);
      if (this.squad) {
        // (the pause's clock starts here: the listener above holds the context of this one's first step, whose time is long past)
        NOTICE_REARM.set(this.squad, ctx.time);
        NOTICE_FROM.set(this.squad, { t: ctx.time, far: null });
      }
    }
    {
      // (B-RESUME.2) the player's death: re-seat (its group's boss is resetting too); while he is dead no alarm is raised
      const pAlive = !!ctx.player && ctx.player.alive();
      if (this.playerWasAlive && !pAlive && ctx.player) this.onPlayerDeath(ctx);
      if (!pAlive && ctx.player) this.shoutIn = null;
      this.playerWasAlive = pAlive;
    }
    if (this.fort && !this.unlistenGate && !this.dead) {
      const fortId = this.fort.id;
      this.unlistenGate = ctx.events.on('gate', (e) => {
        if (e.fortId === fortId) this.gateClosed = e.closed;
      });
    }
    if (!this.squad) {
      this.squad = squadFor(ctx.physics, this.groupId);
      purgePredecessor(this.squad, this, ctx); // (B-RESUME) a re-spawned group inherits nothing of the removed one
    }
    if (!this.dead) this.squad.join(this); // (B-RESUME.4) a corpse never rejoins: a fresh same-id phantom takes the id over
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };

    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    // (the door line) its boss's fort while that fort's close is pending — null otherwise (and for a phantom with no boss)
    this.doorFort = this.doorFortNow(ctx);
    // (the door line: THE SETTLE CHECK — the boss reviewer's reads) while the close is pending, a phantom whose BODY
    // overlaps the gate's or a ward's box (what the gate controller tests), outside any sequence, leaves it at once — to
    // the nearest standing point ≥ its radius + 0.3 m inside the line: by its own WALK (doorGoal: it arrives with its body
    // clear) when that point is a step away along a clear line, for at most doorWalkMax s; one that cannot walk clear (the
    // ground outside the wall, a wall top with no walk in, or the walk ran out) does an ORDINARY VANISH and WAITS OUT THE
    // CLOSE out of sight — until the court is sealed or the close is abandoned — and then comes back by its ordinary
    // appear (its full 0.5 s mark, its normal distance rules) inside the court, where the fight is (the Lead's ruling on
    // #407: no destination of its own, no re-pick, no retry clock). One in a RECOVERY there finishes it and then walks
    // out: a recovery is the player's opening.
    this.settleWalk = null;
    if (this.doorFort && this.grounded && this.seq === 'none' && inDoorway(this.doorFort, this.pos, R, 0.1)) {
      const to = inwardOf(ctx, this.doorFort, this.pos, R);
      // a walk only when that point is a step away AND the straight way to it is clear (outside the wall, the inward point
      // is the court's floor beyond it at the same height: no walk reaches it)
      const knee = 0.5;
      const blocked = !!ctx.physics.raycast({ x: this.pos.x, y: this.pos.y + knee, z: this.pos.z }, { x: to.x, y: to.y + knee, z: to.z });
      this.doorStuck += ctx.dt;
      if (blocked || Math.abs(to.y - this.pos.y) > MOVE.stepHeight + 0.05 || this.doorStuck >= DOOR_WALK_MAX) this.waitOutClose(ctx);
      else this.settleWalk = to; // the walk out replaces this step's role behaviour (a searching phantom stands still)
    } else this.doorStuck = 0;
    // (ambush leash) a sprung group tied to its thicket — judged once per step for the whole group
    this.updatePursuit(ctx);
    if (this.ambush && this.squad.ambushAt !== null) this.leashGroup(ctx);
    this.updatePursuit(ctx);
    if (this.area) this.areaStep(ctx);
    if (this.courtSees) {
      this.courtBlind(ctx);
      if (this.unseenNow) this.postSeen = !!ctx.player?.alive() && arrivalStays(ctx, ctx.player, this.post);
    }
    // EnemySpawn.ambush: hidden and passive until its group springs (it looks and listens there, in resolveGroup; no behaviour)
    this.ensureAmbushListeners(ctx);
    if (this.hunter ? this.hRole === 'asleep' : this.ambush && !(this.keeps && !this.unseenNow) && this.ambushTick(ctx)) {
      // (THE HUNT) asleep: hidden at its post — its normal perception is off; its controller evaluates notice. Its body
      // is AT its rest spot (no integration: a held sleeper and an updated one are bit-equal, whichever path re-armed it)
      if (this.hunter) {
        this.pos = { ...this.post };
        this.vel = { x: 0, y: 0, z: 0 };
        this.grounded = true;
      } else {
        // (turned back after standing by: exactly at its post's yaw, so that it can sleep again)
        if (!this.standsBy && !this.turning()) this.yaw = this.wantYaw;
        this.integrate(ctx);
      }
      this.updateAnim(dt);
      return;
    }
    // (THE HUNT) a shadow not yet phased (its cover tell; a demoted striker that has resolved): phase as soon as it is free
    // (and never inside its ordinary RECOVERY after a cut, even one a hit cut short: a lull never shortens the punish window)
    if (this.hunter && this.hRole === 'shadow' && !this.huntShadow && this.seq === 'none' && this.react === 'none' && ctx.time >= this.huntWakeT + HUNT.coverTell - 1e-9 && !this.huntStanding(ctx)) this.huntPhaseOut(ctx);
    this.flourish = Math.max(0, this.flourish - dt);
    if (this.rising && this.seq === 'none') {
      // (it stands there now: it knows of him what a member that was there all along knew at the spring — he may be across a
      //  100 m court, out of its sight)
      this.rising = false;
      this.untilVanish = PHANTOM.firstVanishDelay;
      if (this.aware === 'alert' && ctx.player && ctx.player.alive()) {
        this.sinceSeen = -PHANTOM.maxTries * PHANTOM_AI.tryGap; // (for as long as its first searches take: trackGrace alone ends with that delay)
        this.know({ ...ctx.player.pos }, ctx.player.vel, ctx.time);
      }
    }
    if (this.aware === 'alert' && this.seq === 'none') {
      // the first-vanish delay / cooldown and the search retry run from the moment it is alert (flourish included)
      this.untilVanish = Math.max(0, this.untilVanish - dt);
      this.nextTry = Math.max(0, this.nextTry - dt);
    }
    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    const courtOut = this.courtClock(ctx);
    if (this.react !== 'none') {
      this.reactT += dt;
      const lim = this.react === 'hurt' ? NINJA.hurtTime : this.react === 'stagger' ? NINJA.staggerTime : this.react === 'down' ? KNOCKDOWN.down : this.getUpFor;
      if (this.react === 'launched') {
        // until it lands (a frame of air at least), then it gets up
        if (this.grounded && this.reactT > 0.1) {
          this.react = 'getUp';
          this.reactT = 0;
          this.getUpFor = LAUNCH.landGetUp;
        }
      } else if (this.reactT >= lim - 1e-9) {
        if (this.react === 'down') {
          this.react = 'getUp';
          this.reactT = 0;
          this.getUpFor = KNOCKDOWN.getUp;
        } else {
          if (this.react === 'getUp') this.knockImmuneUntil = ctx.time + KNOCKDOWN.immunity;
          this.react = 'none';
        }
      }
    } else if (courtOut) void 0; // (it has just withdrawn: its vanish runs from the next step)
    else if (this.seq !== 'none') this.runSequence(ctx);
    else if (this.keeps && ctx.player?.alive()) this.keepPost(ctx, ctx.player);
    else if (this.edgeWorld && this.comeIn(ctx)) void 0;
    else if (this.room && this.roomReply && this.mayClose && ctx.player?.alive() && this.mayBegin(ctx) &&
        ctx.time - this.huntCutAt < 2.3 && !stealthOf(ctx.player).untargetable) {
      // Moving recovery, then one on-foot answer through the ordinary blade turn (never a third cut).
      const p = ctx.player, elapsed = ctx.time - this.huntCutAt;
      const a = playerView(p).yaw + (this.id % 2 ? 1 : -1) * 0.85 * Math.cos((elapsed - 0.85) * 2.6);
      this.moveTo(ctx, { x: p.pos.x + 3.8 * Math.sin(a), y: p.pos.y, z: p.pos.z + 3.8 * Math.cos(a) }, 4.8, 0.12);
      this.wantYaw = yawToward(this.pos, p.pos);
      if (this.grounded && elapsed >= 0.85) this.tryGroundLeap(ctx, p.pos);
    }
    else if (this.stretch && !this.stretch.stretched(ctx.time) && distXZ(this.pos, this.post) > PHANTOM_AI.leash) {
      // The ordinary two-second grace is for being knocked out, not a second extension.
      this.squad.leaveRing(this.id);
      this.releaseMelee();
      this.role = 'return';
      // A portal can take him down a cliff (the maple den). Never ask the
      // walker to climb it: return with his non-attacking mark, not a reset.
      if (this.post.y - this.pos.y > H && this.spotOk(ctx, this.post, this.appearFilter())) {
        this.startVanish(ctx, this.post);
        this.returnPlain = true;
      } else this.moveTo(ctx, this.post, NINJA.chaseSpeed * this.variance.speed, 0.5);
    } else if (this.huntStanding(ctx) && ctx.player?.alive()) {
      this.fightOnFoot(ctx, ctx.player);
    } else if (this.hunter && this.hRole === 'shadow') {
      // (THE HUNT) a woken shadow in its cover tell: it stands facing him (no attack of its own)
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else if (this.holding) this.holdPlace(ctx);
    else if (this.settleWalk) {
      // (the door line's settle check) out of the doorway first, whatever its role — an alert flourish (its stand-and-react
      // pose; not an attack tell: its first strike keeps its own delay and its full portal tell) ends at once there
      this.flourish = 0;
      this.moveTo(ctx, this.settleWalk, NINJA.chaseSpeed * this.variance.speed, 0.2);
    } else if (this.stepFanRun(ctx)) {
      // Fan out on foot first, without an alert pause or a leap behind his back.
    } else if (this.flourish > 0) {
      if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
    } else {
      switch (this.aware) {
        case 'unaware':
          this.behaveUnaware(ctx);
          break;
        case 'suspicious':
          this.investigate(ctx);
          break;
        case 'alert':
          this.combat(ctx);
          break;
        case 'searching':
          this.search(ctx);
          break;
      }
    }
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  /** (WHITE_ARRIVAL) whose notice counts for its strike: every member's of its hunt, or of its group. */
  noticeKey(): object {
    return this.hc ?? this.squad!;
  }
  /** (WHITE_ARRIVAL) it sees or hears him from where it is, at his gait and depth: the notice rules as they are, asked of one that is
   *  gone too (what it knows of him does not change by it; a shadow perceives nothing and is not asked). */
  private noticesNow(ctx: SimContext, p: Actor): boolean {
    if (canHear(this.pos, p) && !this.edge(ctx, p)) return true;
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    return canSee(ctx, this, p, { range: alertish ? NINJA.visionRangeAlert : NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight }).seen;
  }
  /** (WHITE_ARRIVAL) may a strike be decided now: he is noticed, or was within NOTICED_WITHIN. */
  private noticed(ctx: SimContext): boolean {
    return ctx.time - (NOTICED_AT.get(this.noticeKey()) ?? -Infinity) <= NOTICED_WITHIN + 1e-9;
  }
  /** (WHITE_ARRIVAL) THE CLASS RULE: do the switches govern this one? The whites (spawned with `ambush`): hunters and the ambushers of the
   *  roads; a white with a court of its own (`ambush.leash`) only with `courts` on too — off, its place, its return and its clocks stay
   *  as its court was measured (the Mechanics Lead, 2026-12-22). And no ordinary phantom, whose marks are drawn: the Hollow Ronin's
   *  escorts, a squad's own.
   *  A GUARD OF A FIND (`ambush.pursueArea`) has it always, whatever the switch says (the captain, 2026-12-23): his fights were measured so.
   *  LATER (the user, 2026-12-22: no attack warning is painted on the ground, for every enemy): the day an ordinary phantom's arrival mark
   *  goes, it needs this too, for the reason the whites do. Its own change, with the Hollow Ronin's fight measured again. */
  private get governed(): boolean {
    return (WHITE_ARRIVAL.inView || !!this.area) && !!this.ambush && (!this.ambush.leash || WHITE_ARRIVAL.courts);
  }
  /** (WHITE_ARRIVAL) THE STRIKE's RULE: this strike must open in his picture, and only then may its warnings go undrawn (view). */
  get arrivesInView(): boolean {
    return this.governed && !this.blindStrike && !this.blindRise && !(this.unseenNow && !this.postSeen);
  }
  /** (WHITE_ARRIVAL.courts; the Mechanics Lead) A RISING FOLLOWS THE SAME RULE, though it strikes nobody: silent only where he sees it. The
   *  group's first rising opens in the step that wakes it, so one that lies in wait unseen says beforehand, every step, whether he sees
   *  its post (`postSeen`, with arrivalStays' margin); `blindRise`: its rising or its return on foot is out of his picture, to its end. */
  private postSeen = false;
  private blindRise = false;
  /** (WHITE_ARRIVAL.courts) governed, and a court's. */
  private get courtSees(): boolean {
    return !!this.courtBox && this.governed;
  }
  /** (WHITE_ARRIVAL.courts) THIS STRIKE MAY OPEN OUT OF HIS PICTURE, so it is warned of. The drawing reads `arrivesInView` in the view of
   *  the step before, so it is set at least one whole step before the strike's first warning (its cue, its portal, its tell) and stays
   *  until the strike is over: recovered, called off, withdrawn, dead, hidden again. A court's whites, and a pursuer in its area
   *  (`areaBlindAfter`); one of a group at a time. */
  private blindStrike = false;
  /** (placeSearch) its last place was chosen without asking his picture */
  private placedBlind = false;
  /** when a blind strike on foot was announced to the view (it lapses if the strike does not follow: courtBlind) */
  private blindAt = -Infinity;
  /** its blind return is chosen, its cue plays on the next step (blindStrike: the view first) */
  private cueOwed = false;
  /** (tests) the blind clock of its group, s */
  get blindClock(): number {
    return (this.squad && COURT_BLIND.get(this.squad)?.t) ?? 0;
  }
  /** (WHITE_ARRIVAL.courts) each step: a blind strike on foot that never began lapses; the group's blind clock runs, once a step. */
  private courtBlind(ctx: SimContext): void {
    if (this.blindStrike && this.seq === 'none' && ctx.time > this.blindAt + 0.25) this.blindStrike = false;
    const sq = this.squad!;
    if (sq.ambushAt === null) return void COURT_BLIND.delete(sq);
    let c = COURT_BLIND.get(sq);
    if (!c || c.rose !== sq.ambushAt) COURT_BLIND.set(sq, (c = { t: 0, at: ctx.time, rose: sq.ambushAt }));
    if (c.at === ctx.time) return;
    c.at = ctx.time;
    if (ctx.player && ctx.player.alive() && this.nearHome(ctx.player.pos)) c.t += ctx.dt;
  }
  /** (WHITE_ARRIVAL.courts) may it choose a place out of his picture now: the group's clock is due, and no mate has a blind strike.
   *  (`pursueArea`: its own clock, and he is not hidden: then he is searched for as ever.) */
  private blindDue(ctx: SimContext): boolean {
    if (this.areaSees) return this.placeT >= PHANTOM_AI.areaBlindAfter - 1e-9 && !!ctx.player && !stealthOf(ctx.player).hidden && !this.livingMembers(ctx).some((m) => m !== this && m.blindStrike);
    const c = this.courtSees && this.squad ? COURT_BLIND.get(this.squad) : undefined;
    return !!c && c.t >= PHANTOM_AI.courtBlindAfter - 1e-9 && !this.livingMembers(ctx).some((m) => m !== this && m.blindStrike);
  }
  /** The search for a strike's place. Any other than a governed court's white: the ordinary one, as ever. That one: a place in his picture
   *  or none; `blind`: any place at all, but still one in his picture first (unless he has already turned away from one: `refused`).
   *  `placedBlind` says which it was. (`pursueArea`: a pursuer in its area as a court's once its clock is due, before that the ordinary
   *  one: its portal does not open out of his picture, startTell.) */
  private placeSearch(ctx: SimContext, p: Actor, target: Vec3, seed: number, accept: AppearFilter, blind: boolean): AppearSearch {
    if (this.room) return searchInFrame(ctx, this, p, p.pos, accept, true) ?? { perceived: { ...p.pos }, view: playerView(p), candidates: [], chosen: null, checks: 0 };
    if (!this.courtSees && !(this.areaSees && blind)) {
      // (Lead aee46b54, battles with acts only) When the ordinary out-of-view search finds nothing, defer ONE plain-sight
      // in-view search to the next step (never two searches in one step; passes shownAt and inArena via accept).
      const inActs = !!battleOf(ctx.level, this.groupId)?.acts?.length;
      if (inActs && this.tryInViewNext) {
        this.tryInViewNext = false;
        this.inViewFallbackUses++;
        const okInView = (q: Vec3) => accept(q) && this.shownAt(ctx, p, q);
        const r = searchInFrame(ctx, this, p, target, okInView) ?? searchAppearPoint(ctx, this, p, target, seed, okInView, true, { allowView: true });
        if (!r.chosen) this.inViewFallbackEmpty++;
        return r;
      }
      const r = searchAppearPoint(ctx, this, p, target, seed, accept, true);
      if (inActs) this.tryInViewNext = !r.chosen;
      return r;
    }
    this.placedBlind = false;
    if (blind) {
      const v = this.refused === 0 && !this.blindStrike ? searchInFrame(ctx, this, p, target, accept) : null;
      if (v?.chosen) return v;
      this.placedBlind = true;
      return searchAppearPoint(ctx, this, p, target, seed, accept, true, { allowView: true });
    }
    return searchInFrame(ctx, this, p, target, accept) ?? { perceived: { ...target }, view: playerView(p), candidates: [], chosen: null, checks: 0 };
  }
  /** (WHITE_ARRIVAL) so it was when its strike was decided: as it vanished for it, or as its hold chose its return. */
  private strikeNoticed = false;
  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.seen = false;
    this.heard = false;
    this.playerId = p ? p.id : null;
    if (!p) {
      this.heardFor = 0;
      this.sinceSeen += dt;
      if (this.seq !== 'none') this.abortSequence(ctx);
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    if (this.hunter && this.huntShadow && this.seq === 'gone') {
      // (THE HUNT) a phased SHADOW perceives nothing (a held one is not even updated): only its pose of him is kept, so
      // its promotion acts the same with activation on and off — his jumps meanwhile (a hazard return) never abort it
      this.prevPlayerPos = { ...p.pos };
      return;
    }
    const jumped = !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > PHANTOM_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      const respawned = this.respawned;
      this.respawned = false;
      // (a door-line WAIT ends itself — the close abandoned, or a fresh return around where he is — so a respawn or a
      //  long jump of his neither aborts nor un-alerts a waiting escort)
      // (nor does a long jump of his — put back on the bank after the moat — bring a court's withdrawn white back unannounced)
      // (nor one his hit from outside its area sent away)
      if (!this.waitingClose && !(this.withdrawn() && !respawned) && !(this.areaAway && !respawned)) {
        if (this.aware === 'alert') this.becomeSearching(ctx);
        else this.abortSequence(ctx);
      }
    }
    if ((WHITE_ARRIVAL.inView || !!this.area) && this.aware !== 'unaware' && this.noticesNow(ctx, p)) NOTICED_AT.set(this.noticeKey(), ctx.time);
    if (this.seq === 'gone' || this.seq === 'limbo' || (this.seq === 'vanish' && !this.bodyPresent())) {
      // no eyes while gone: the perceived position is the remembered one
      this.sinceSeen += dt;
      return;
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s: Sighting = canSee(ctx, this, p, {
      range: alertish ? NINJA.visionRangeAlert : NINJA.visionRange,
      halfAngleDeg: NINJA.visionHalfAngleDeg,
      upDeg: NINJA.visionUpDeg,
      downDeg: NINJA.visionDownDeg,
      eyeHeight: NINJA.eyeHeight,
    });
    const beyond = this.edge(ctx, p); // (canSee asks it itself)
    this.heard = canHear(this.pos, p) && !beyond;
    // A released fighter gets a group report, not new sight or hearing.
    const order = drillOrder(this);
    this.order = order && (order.last || order.close) && !beyond && !isPhased(p) && !stealthOf(p).untargetable ? order : undefined;
    if (this.order && (!s.seen || this.aware !== 'alert')) this.becomeAlert(ctx, 'group', p.pos, p.vel);
    // (on patrol or standing, not yet alert) a LOUD player it hears or sees
    // (`hears`: on the ground just what `heard` says; through a hop out of a run, by the radius that run had)
    const radius = this.ambush ? 0 : loudRadius(this.loudness, p, ctx.time, dt);
    const hears = radius > 0 && hearsWithin(this.pos, p, radius) && !beyond;
    const loud = !alertish && (hears || s.seen) && radius > 0 && this.noticesPassers(ctx, this.squad!);
    if (loud && hears) {
      this.heardFor += dt;
      this.heardGap = 0;
    } else {
      this.heardGap += dt;
      if (this.heardGap >= PHANTOM_AI.noticeHeardGap - 1e-9) this.heardFor = 0;
    }
    // (pursuit) a sprung pursuing group TRACKS him (it never loses him while the group holds on)
    if (this.unleashed && !beyond && (this.aware === 'alert' || this.aware === 'searching')) {
      this.heard = true;
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time);
      if (this.aware === 'searching') this.becomeAlert(ctx, 'group', p.pos, p.vel);
    }
    // (no free kills) a member he STANDS above (on a top: a jump does not count; more than the old band) and can hit — his throw line reaches its body —
    // keeps track of him though a top's edge hides his chest from its eyes: it stays in the fight (strikes, or its clock
    // runs and it phases out) instead of searching beneath him. Alert / searching members only; within the old band, as before.
    if ((this.aware === 'alert' || this.aware === 'searching') && !s.seen && !beyond && playerStanding(p) && p.pos.y - this.pos.y > PHANTOM.strikeHalfHeight + 1e-6 && this.nearHome(p.pos) && clearPath(ctx, { x: p.pos.x, y: p.pos.y + CHEST, z: p.pos.z }, this.bounds())) {
      this.heard = true;
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time);
      if (this.aware === 'searching') this.becomeAlert(ctx, 'group', p.pos, p.vel);
    }
    if (s.seen) {
      this.seen = true;
      if (this.rearInquiry) this.rearInquiry = 'seen';
      this.rearStartle = 0;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * (loud ? PHANTOM_AI.noticeLoudMul : 1) * dt);
      this.sinceSeen = 0;
      this.know(p.pos, p.vel, ctx.time);
      if (this.aware === 'alert') this.squad?.share(p.pos, ctx.time, 3);
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
    }
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (this.rearStartle <= 1e-9 && this.heardFor >= PHANTOM_AI.noticeHeard - 1e-9) this.becomeAlert(ctx, 'noise', p.pos);
        else if (s.seen && this.meter >= NINJA.suspiciousAt) this.becomeSuspicious(ctx, p.pos, 'sight');
        else if (this.aware === 'unaware' && !s.seen && this.heard && inRearArc(this, p)) {
          this.rearStartle = REAR_STARTLE;
          this.rearInquiry = 'heard';
          this.becomeSuspicious(ctx, p.pos, 'noise');
          this.wantYaw = this.yaw;
        } else if (this.heard) this.becomeSuspicious(ctx, p.pos, 'noise');
        break;
      case 'alert':
        if (!s.seen && this.heard) {
          this.know(p.pos, null, ctx.time);
          this.squad?.share(p.pos, ctx.time, 2);
        }
        if (this.sinceSeen >= NINJA.trackGrace + NINJA.loseSightTime && this.seq === 'none') this.becomeSearching(ctx);
        break;
      case 'searching':
        if (s.seen) this.becomeAlert(ctx, 'sight', p.pos, p.vel);
        else if (this.heard) {
          this.know(p.pos, null, ctx.time);
          this.searchT = 0;
          this.arrived = false;
        }
        break;
    }
  }

  /**
   * The PERCEIVED player position: the live one while seen / heard, else (within NINJA.trackGrace) the last observed
   * one extrapolated with its observed velocity, else the squad's freshest shared position. Never the live position of
   * an unperceived player.
   */
  perceivedTarget(ctx: SimContext): Vec3 | null {
    const p = ctx.player;
    if (!p || !p.alive()) return null;
    if (this.seen || this.heard) return { ...p.pos };
    const sq = this.squad;
    const lk = this.lastKnown;
    if (sq?.center && (!lk || sq.centerTime > this.lastKnownTime)) return { ...sq.center };
    if (!lk) return null;
    const t = Math.min(ctx.time - this.lastKnownTime, NINJA.trackGrace);
    return { x: lk.x + this.lastKnownVel.x * t, y: lk.y, z: lk.z + this.lastKnownVel.z * t };
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    const at = this.lastKnown ?? this.pos;
    const observedAt = this.lastKnown ? this.lastKnownTime : ctx.time;
    this.squad?.share(at, observedAt, 0);
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (dist3(a.pos, this.pos) > NINJA.groupAlertRange) continue;
      if (a instanceof NinjaActor) a.relay(ctx, at, observedAt);
      else a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- unaware / suspicious / searching (on foot)
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number): SteerResult {
    // (the door line) EVERY role's walk — search, return, investigate, chase, the ring — is redirected while its boss's
    // close is pending: never a goal in the doorway, and out of it first when it stands there
    goal = this.intoArea(this.doorGoal(ctx, goal)); // (`pursueArea`: no goal outside it)
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  private behaveUnaware(ctx: SimContext): void {
    const v = this.variance.speed;
    if (this.returning) {
      this.role = 'return';
      if (this.route) {
        this.returning = false;
      } else {
        const r = this.moveTo(ctx, this.post, NINJA.patrolSpeed * v, 0.25);
        if (r !== 'moving') {
          if (r === 'blocked') this.post = { ...this.pos };
          this.returning = false;
          this.wantYaw = this.postYaw;
        }
        return;
      }
    }
    if (!this.route) {
      this.role = 'guard';
      this.wantYaw = this.postYaw;
      return;
    }
    this.role = 'patrol';
    if (this.routePause > 0) {
      this.routePause -= ctx.dt;
      if (this.routePause <= 0) this.routeIdx = (this.routeIdx + 1) % this.route.length;
      else this.wantYaw = yawToward(this.pos, this.route[(this.routeIdx + 1) % this.route.length]);
      return;
    }
    const r = this.moveTo(ctx, this.route[this.routeIdx], NINJA.patrolSpeed * v, 0.2);
    if (r === 'arrived') this.routePause = PHANTOM_AI.patrolPause;
    else if (r === 'blocked') this.routeIdx = (this.routeIdx + 1) % this.route.length;
  }

  private lookAround(dt: number): void {
    this.lookT += dt;
    if (this.lookT >= PHANTOM_AI.lookSweep) {
      this.lookT = 0;
      this.lookSide = this.lookSide === 1 ? -1 : 1;
    }
    this.wantYaw = this.lookBase + this.lookSide * deg(PHANTOM_AI.lookSweepDeg);
  }
  private startLook(): void {
    this.lookT = 0;
    this.lookBase = this.yaw;
    this.lookSide = this.rng.chance(0.5) ? 1 : -1;
  }

  private investigate(ctx: SimContext): void {
    this.role = 'investigate';
    if (this.rearStartle > 1e-9) {
      this.rearStartle = Math.max(0, this.rearStartle - ctx.dt);
      this.wantYaw = this.yaw;
      return;
    }
    const stim = this.stim ?? this.pos;
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.wantYaw = yawToward(this.pos, stim);
    } else if (!this.arrived) {
      const r = this.moveTo(ctx, this.leashed(stim), NINJA.investigateSpeed * this.variance.speed, 0.6);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else {
      this.suspTime += ctx.dt;
      this.lookAround(ctx.dt);
      if (this.suspTime >= NINJA.suspiciousTime) this.giveUp(ctx);
    }
  }

  private search(ctx: SimContext): void {
    this.role = 'search';
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    if (!this.arrived) {
      const r = this.moveTo(ctx, this.leashed(lk), NINJA.investigateSpeed * this.variance.speed, 0.8);
      if (r !== 'moving') {
        this.arrived = true;
        this.startLook();
      }
    } else this.lookAround(ctx.dt);
    if (this.searchT >= NINJA.searchTime) this.giveUp(ctx);
  }

  // ---------------------------------------------------------------- alert: ring + the teleport sequence
  /** Run on foot to the assigned fan bearing; no warning or leap while running. */
  private stepFanRun(ctx: SimContext): boolean {
    if (this.seq !== 'none') return false;
    const fan = fanRun(ctx, this);
    if (!fan) return false;
    this.flourish = 0;
    this.role = 'ring';
    const goal = !this.arenaOk(ctx.physics, this.pos) ? (this.arenaHome(ctx.physics, this.pos) ?? this.leashed(this.pos)) : this.leashed(fan);
    if (this.moveTo(ctx, goal, NINJA.chaseSpeed * this.variance.speed, 0.4) !== 'moving') {
      const p = ctx.player && ctx.player.alive() ? ctx.player : null;
      if (p) this.wantYaw = yawToward(this.pos, p.pos);
    }
    return true;
  }

  private combat(ctx: SimContext): void {
    // (Lead e6d60dc9) If an arrived white is ever found outside the open act's arena while on foot, walk back inside and open no warning out there
    if (this.seq === 'none' && !this.arenaOk(ctx.physics, this.pos)) {
      this.moveTo(ctx, this.arenaHome(ctx.physics, this.pos) ?? this.leashed(this.pos), NINJA.chaseSpeed * this.variance.speed, 0.5);
      return;
    }
    const squad = this.squad!;
    const speed = NINJA.chaseSpeed * this.variance.speed;
    // LEASH: beyond it for leashGrace → walk back to its post (no teleports meanwhile)
    this.leashOut = !this.unleashed && !this.nearHome(this.pos) ? this.leashOut + ctx.dt : 0;
    if (this.leashOut > PHANTOM_AI.leashGrace) {
      squad.leaveRing(this.id);
      this.releaseMelee();
      this.role = 'return';
      this.moveTo(ctx, this.post, speed, 0.5);
      return;
    }
    const target = this.perceivedTarget(ctx);
    if (!target || (!this.seen && !this.heard && this.sinceSeen > NINJA.trackGrace)) {
      // (no free kills) lost him — a top's edge can hide him — yet standing in his throw line: no strike of any kind
      // exists for it either; the same clock and phase-out as below
      const pl = ctx.player && ctx.player.alive() ? ctx.player : null;
      const inFight = !!pl && !this.courtBox && this.mayBegin(ctx) && (this.hunter || this.nearHome(pl.pos)) && !this.strikeExistsAgainst(ctx, pl.pos, false);
      const exposed = inFight && clearPath(ctx, { x: pl!.pos.x, y: pl!.pos.y + CHEST, z: pl!.pos.z }, this.bounds());
      if (!inFight) this.noStrikeT = 0;
      else if ((exposed || this.hunter) && this.grounded) this.noStrikeT += ctx.dt;
      const due = (this.noStrikeT >= PHANTOM_AI.perchPhaseOut - 1e-9 || (this.struckUnanswered && inFight)) && this.grounded && this.lockFree();
      if (due) {
        const has = this.strikeExistsAgainst(ctx, pl!.pos);
        if (has === true) {
          this.noStrikeT = 0; // (a portal exists after all: no phase-out)
          this.struckUnanswered = false;
        } else if (has === false) {
          this.noStrikeT = 0;
          this.struckUnanswered = false;
          this.perchOut(ctx);
          return;
        }
        // has === null (throttled): decide nothing — noStrikeT and struckUnanswered stay intact, probe runs next step
      }
      // lost the player: run to the last observed position, inside the leash (the lose-sight timer runs)
      squad.leaveRing(this.id);
      this.releaseMelee();
      this.role = 'chase';
      const out = this.offAt(ctx); // (no place near him: it looks from outside)
      if (this.lastKnown) this.moveTo(ctx, this.doorGoal(ctx, this.leashed(this.lastKnown)), speed, out > 0 ? out + 1 : 0.8);
      return;
    }
    if (this.pursueHold) {
      // (pursuit) no appear point exists near him: it keeps to the road nearest him, facing him; its searches go on (a
      // found point clears the clock and the strike goes as normal); nothing else is started against him
      squad.leaveRing(this.id);
      this.releaseMelee();
      this.role = 'chase';
      // within reach of him it closes to strike from where it stands (the ground leap, its full tell); else the road.
      // Inside the ground leap's minimum it does what the ordinary fallback does: walks to a validated take-off point, and
      // after fallbackStallTime with none reached it strikes from where it stands (never an idle member beside him)
      const dHim = distXZ(this.pos, target);
      const near = dHim <= PHANTOM_AI.groundLeapMax; // (beyond the ground strike's reach: the line)
      const tooClose = near && dHim < PHANTOM_AI.groundLeapMin;
      let holdClosing = false;
      if (tooClose) {
        this.takeoffAge += ctx.dt;
        if (!this.takeoff || (this.takeoffAge >= 0.5 && !this.takeoffOk(ctx, this.takeoff, target))) this.takeoff = this.pickTakeoff(ctx, target);
        if (this.takeoffAge >= 0.5) this.takeoffAge = 0;
        this.fallbackStall += ctx.dt;
      } else if (dHim > PHANTOM_AI.groundLeapMin + 0.5) {
        // (the stall clock is not reset by a small step out of the minimum: only clear of it by 0.5 m — the Lead's (a))
        this.takeoff = null;
        this.fallbackStall = 0;
      }
      if (tooClose && this.takeoff) {
        if (this.moveTo(ctx, this.takeoff, speed, 0.2) !== 'moving') this.wantYaw = yawToward(this.pos, target);
      } else if (near) {
        if (dHim > PHANTOM_AI.groundLeapMin + 0.5 && this.moveTo(ctx, target, speed, PHANTOM_AI.groundLeapMax - 1) === 'moving') {
          holdClosing = true;
        } else this.wantYaw = yawToward(this.pos, target);
      } else if (this.moveTo(ctx, this.holdPoint(ctx, target), speed, 0.8) !== 'moving') this.wantYaw = yawToward(this.pos, target);
      // (no free kills) holding with no strike of any kind — no portal point (the hold's own premise), not closing on him,
      // no take-off, no ground leap in reach — it does not stand in his throw line: the same clock as in combat
      if (this.noFreeKills(ctx, target, holdClosing || !!(tooClose && this.takeoff) || (near && this.groundStrikeExists(ctx, target)))) return;
      if (this.huntStanding(ctx) || !this.mayBegin(ctx)) return; // (THE HUNT) its stand after a cut: no new strike from it; (a battle) nor across an edge
      if (this.cooling(ctx) || !this.grounded || !this.inReach(target)) return;
      if (near && distXZ(this.pos, target) <= PHANTOM_AI.groundLeapMax) {
        this.tryGroundLeap(ctx, target); // (no portal arrival while the clock is set; a strike from where it stands may)
        if (this.seq !== 'none') return;
      }
      const ph = ctx.player!;
      if (this.nextTry <= 0 && this.lockFree() && this.startGapOk(ctx)) {
        if (!takeSearch(ctx, this.id, this.barsWay(ctx), this.battleTicket(ctx))) return; // a throttled search neither starts nor resets the clock
        this.claimStrikeWindow(ctx);
        this.searches++;
        const blind = this.areaSees && (this.blindStrike || this.blindDue(ctx));
        const seed = this.id * 1000 + this.searchCount++;
        const bar = this.barsWay(ctx) ? this.barPoint(ctx, ph, DECISION_TO_CUT) : null;
        const inActs = !!battleOf(ctx.level, this.groupId)?.acts?.length;
        const search = (bar && this.barSearch(ctx, ph, bar)) || (blind || inActs ? this.placeSearch(ctx, ph, target, seed, this.placeFilter(target), blind) : searchAppearPoint(ctx, this, ph, target, seed, this.placeFilter(target), true));
        this.noteSearch(ctx, !!search.chosen);
        this.lastSearch = search;
        if (search.chosen) {
          if (blind) this.blindStrike = this.placedBlind;
          this.tries = 0;
          this.fallback = false;
          this.tryInViewNext = false;
          this.startVanish(ctx, search.chosen.pos);
          return;
        }
        this.releaseStrikeWindow();
        this.nextTry = this.tryInViewNext ? ctx.dt : PHANTOM_AI.tryGap;
      }
      return;
    }
    // keep to the squad's ring and face the player; in the fallback (no portal point) close to ground-leap range
    this.role = 'ring';
    const d = distXZ(this.pos, target);
    const cooling = this.cooling(ctx);
    const fallbackReady = this.fallback && !cooling;
    const closing = fallbackReady && d > PHANTOM_AI.groundLeapMax - 0.3;
    // S2: inside the ground leap's minimum range → walk to a validated take-off point instead of the ring slot
    const tooClose = fallbackReady && d < PHANTOM_AI.groundLeapMin;
    if (tooClose) {
      this.takeoffAge += ctx.dt;
      // sticky: re-picked only when it is no longer valid (checked every 0.5 s)
      if (!this.takeoff || (this.takeoffAge >= 0.5 && !this.takeoffOk(ctx, this.takeoff, target))) this.takeoff = this.pickTakeoff(ctx, target);
      if (this.takeoffAge >= 0.5) this.takeoffAge = 0;
      // the stall clock runs until it actually reaches its minimum range (a valid take-off it cannot walk to counts too)
      this.fallbackStall += ctx.dt;
    } else {
      this.takeoff = null;
      this.fallbackStall = 0;
    }
    let goal: Vec3;
    let arrive = 0.35;
    if (tooClose && this.takeoff) {
      goal = this.takeoff;
      arrive = 0.2;
    } else if (closing) {
      goal = this.leashed(target);
      arrive = PHANTOM_AI.groundLeapMax - 1;
    } else goal = this.leashed(tooClose ? this.pos : (squad.ringSlot(this.id, ctx.time, ctx.physics) ?? target));
    // (a battle's `pressing`: no place near him on foot) it backs out of the limit, or waits outside it, facing him; its portals go on
    const off = this.offAt(ctx);
    if (off > 0) {
      const l = d || 1, far = off + 1;
      goal = d < off || d > off + 3 ? this.leashed({ x: target.x + ((this.pos.x - target.x) / l) * far, y: this.pos.y, z: target.z + ((this.pos.z - target.z) / l) * far }) : { ...this.pos };
      arrive = 0.4;
    }
    // A straggler makes for the player rather than a stale ring slot. Of
    // the last three, walk into leap range even without a pressing place.
    // No change to portal choice or the turn check on either kind of tell.
    if (this.order && d > (this.order.last ? PHANTOM_AI.groundLeapMax : 12)) {
      goal = this.leashed(target);
      arrive = this.order.last ? PHANTOM_AI.groundLeapMax - 1 : 9;
    }
    // (the door line) never a ring slot / take-off / approach point that rests in the doorway while the close is pending
    const doorFix = !!this.doorFort && (inDoorway(this.doorFort, this.pos, R, 0.1) || inDoorway(this.doorFort, goal, R, 0.1));
    if (doorFix) {
      goal = this.doorGoal(ctx, goal);
      arrive = 0.2;
    }
    if (!doorFix && off === 0 && tooClose && this.takeoff) {
      // the take-off point is a short walk around the player (validated): straight at it, then face him
      const dx = this.takeoff.x - this.pos.x;
      const dz = this.takeoff.z - this.pos.z;
      const l = Math.hypot(dx, dz);
      if (l > arrive) {
        const v = Math.min(speed, l / ctx.dt);
        this.wish = { x: (dx / l) * v, z: (dz / l) * v };
        this.wantYaw = yawToward(this.pos, this.takeoff);
      } else this.wantYaw = yawToward(this.pos, target);
    } else if (this.moveTo(ctx, goal, speed, arrive) !== 'moving') this.wantYaw = yawToward(this.pos, target);
    // NO FREE KILLS FROM ANY HEIGHT: no valid strike of ANY kind (no appear point — its fallback —, no take-off, no
    // ground leap in reach from where it stands, nothing to close on) against a visible, engaged player for perchPhaseOut
    // continuous → it phases out (today's vanish) and holds gone until a strike exists (runSequence 'gone')
    // (he is in its fight and it stands in his throw line: a clear path from his chest to its body — the test a hit uses —
    //  not its own sight of him, which a top's edge can hide while his shurikens still reach it)
    if (this.noFreeKills(ctx, target, !fallbackReady || off > 0 || closing || !!(tooClose && this.takeoff) || this.groundStrikeExists(ctx, target))) return;
    if (this.huntStanding(ctx) || !this.mayBegin(ctx)) return; // (THE HUNT) its stand after a cut: no new strike from it; (a battle) nor across an edge
    if (cooling || !this.grounded) return;
    // a player beyond its leash is out of its reach: no portal, no ground leap (it holds the edge, facing him)
    if (!this.inReach(target)) return;
    const p = ctx.player!;
    if (this.nextTry <= 0 && this.lockFree() && this.startGapOk(ctx)) {
      if (!takeSearch(ctx, this.id, this.barsWay(ctx), this.battleTicket(ctx))) return; // S4: deferred to a later step (no seed / counter / cooldown / lock change)
      this.claimStrikeWindow(ctx);
      this.searches++;
      // (pursuit) EVERY arrival at a fast-moving player is led ahead of him along its path (the Lead's ruling)
      // (its find taken: farther ahead, and led once more as its portal opens: startTell)
      const lead = !this.pursuingNow ? null : this.barsWay(ctx) ? this.barPoint(ctx, p, DECISION_TO_CUT) : this.leadPoint(ctx, p);
      let search = this.hunter ? this.huntSearch(ctx, p, target, PHANTOM.vanishTime + PHANTOM.unseenTime + PHANTOM.appearTell + PHANTOM.leapTime) : lead ? searchAppearPoint(ctx, this, p, lead, this.id * 1000 + this.searchCount++, this.placeFilter(lead), true) : null;
      if (lead && search?.chosen) PURSUE_LED.add(this.squad!);
      if (this.areaSees && lead && search?.chosen) this.placedBlind = arrivalRank(ctx, p, search.chosen.pos) === null;
      const blind = this.blindStrike || this.blindDue(ctx);
      if (!search?.chosen && !this.hunter) search = this.placeSearch(ctx, p, target, this.id * 1000 + this.searchCount++, this.placeFilter(target), blind);
      search ??= searchAppearPoint(ctx, this, p, target, this.id * 1000 + this.searchCount++, this.appearFilter(), true);
      this.noteSearch(ctx, !!search.chosen);
      this.lastSearch = search;
      if (search.chosen) {
        this.tries = 0;
        this.fallback = false;
        this.tryInViewNext = false;
        this.blindStrike = blind && this.placedBlind; // (its vanish comes long before its portal)
        this.releaseMelee(); // a teleport never holds a melee token
        this.startVanish(ctx, search.chosen.pos);
        return;
      }
      this.releaseStrikeWindow();
      if (this.tryInViewNext) {
        this.nextTry = ctx.dt;
        return;
      }
      this.tries++;
      if (this.tries >= PHANTOM.maxTries) this.fallback = true;
      this.nextTry = this.fallback ? PHANTOM_AI.fallbackRetry : PHANTOM_AI.tryGap;
    }
    if (this.fallback && off === 0) this.tryGroundLeap(ctx, target);
  }

  /**
   * S2: a take-off point for the ground leap around the player (deterministic: 16 bearings from its own, radii from the
   * minimum outward): standable, body-free, in reach of its leash / gate side, a clear line, and the intended leap from
   * there validated. The nearest to it wins; null when none exists (a room too small).
   */
  /** (no free kills) a ground leap in reach from where it stands: a clear line to him, the landing within the strike's
   *  reach, the leap itself clear. */
  private groundStrikeExists(ctx: SimContext, target: Vec3): boolean {
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: target.x, y: target.y + CHEST, z: target.z })) return false;
    // the strike from where it stands (its stall fallback): he is within its blade's reach of it
    if (distXZ(this.pos, target) <= PHANTOM.strikeRadius + R && strikeLands(ctx, this.pos, target)) return true;
    return this.leapLands(ctx, this.pos, target);
  }
  /** (no free kills) seconds with no valid strike of any kind against a visible, engaged player. */
  private noStrikeT = 0;
  /** (no free kills) its current vanish / gone is a PHASE-OUT (the hold, or an escort's door-line wait it entered this way):
   *  untargetable until it is back. */
  private phaseOut = false;
  /** (no free kills) struck by him while it had no strike of any kind against him: it phases out as soon as it can act. */
  private struckUnanswered = false;
  /** (no free kills) THE clock, for every branch where a member faces him (combat, and the pursuit's hold): engaged (he is
   *  inside its leash) with no strike of any kind (`strikeNow` false), it runs while the member stands in his throw line
   *  (clearPath from his chest to its body — the test his hit uses); it pauses off that line (milling at a top's foot
   *  flickers it) and resets when a strike exists or he is out of its fight. At perchPhaseOut — or at once after a hit from
   *  him that it cannot answer — it phases out (today's vanish) and holds gone. True when it did. */
  private noFreeKills(ctx: SimContext, target: Vec3, strikeNow: boolean): boolean {
    const ply = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (this.courtBox) return false; // (a court's white: courtClock, every step)
    const engaged = !!ply && this.mayBegin(ctx) && (this.hunter || this.nearHome(target));
    if (!engaged || strikeNow) this.noStrikeT = 0;
    // (it runs while it stands in his sight — its eyes on him — or in his throw line; it pauses only while neither)
    else if (this.grounded && (this.hunter || this.seen || clearPath(ctx, { x: ply!.pos.x, y: ply!.pos.y + CHEST, z: ply!.pos.z }, this.bounds()))) this.noStrikeT += ctx.dt;
    // (struck by him with no answer: the hit's own verdict — no portal point found by its probe search, no take-off, no
    //  ground strike — needs no wait for its own searches to run out; a strike that exists NOW still cancels it)
    const struck = this.struckUnanswered && engaged && !this.strikeExistsAgainst(ctx, target, false);
    if (this.struckUnanswered && !struck) this.struckUnanswered = false;
    if (!((this.noStrikeT >= PHANTOM_AI.perchPhaseOut - 1e-9 || struck) && this.grounded && this.lockFree())) return false;
    // (an ESCORT whose boss's close is pending: its phase-out is the door line's wait — gone until the close is over, then
    //  the door line's return, a fresh appear inside the sealed court, never during a closing)
    const df = this.doorFortNow(ctx);
    if (df) {
      this.noStrikeT = 0;
      this.struckUnanswered = false;
      this.doorFort = df; // (the fort it waits on: its boss's, not only when it stands in the doorway)
      this.waitOutClose(ctx);
      this.phaseOut = true;
      return true;
    }
    this.perchOut(ctx);
    return true;
  }
  /** (no free kills) does any strike of its own exist against him at `him`? still closing from beyond ground-leap range,
   *  a valid take-off, a ground leap in reach from where it stands, or (with `probe`) a portal point found by an ordinary
   *  appear search around him — distance alone is not a strike. */
  private strikeExistsAgainst(ctx: SimContext, him: Vec3, probe = true): boolean | null {
    if (this.takeoff && this.takeoffOk(ctx, this.takeoff, him)) return true;
    if (this.groundStrikeExists(ctx, him)) return true;
    if (!probe) return false;
    // the ground leap from where its own approach stops (it closes on foot to groundLeapMax − 1 m on its line to him):
    // a leap from there whose cut LANDS (the one predicate)
    if (this.approachLeapExists(ctx, him)) return true;
    // a portal: an ordinary appear search around him (a probe: its own counters and seed untouched)
    const p = ctx.player;
    const bt = this.battleTicket(ctx);
    if (bt !== null && !takeSearch(ctx, this.id, false, bt)) return null; // throttled: caller decides nothing this step (Lead 9117200e)
    return !!p && !!searchAppearPoint(ctx, this, p, him, this.id * 1000 + 900_000 + this.probes++, this.placeFilter(him), true).chosen;
  }
  private probes = 0;
  /** (no free kills) where its own approach stops — on its line to him, groundLeapMax − 1 m out (it closes there on foot),
   *  on ground of its own level — would a ground leap land a cut that LANDS (landingFor, strikeReaches with the climb
   *  rule, leapClear)? The place it will actually strike from, not a spot it never goes to. */
  private approachLeapExists(ctx: SimContext, him: Vec3): boolean {
    const d = distXZ(this.pos, him);
    if (d < 1e-6) return false;
    const r = Math.min(d, PHANTOM_AI.groundLeapMax - 1);
    const gx = him.x + ((this.pos.x - him.x) / d) * r, gz = him.z + ((this.pos.z - him.z) / d) * r;
    const g = groundAtLanding(ctx, gx, gz, this.pos.y + PHANTOM.strikeHalfHeight);
    if (!g || Math.abs(g.y - this.pos.y) > PHANTOM.strikeHalfHeight + 1e-6 || !bodyFree(ctx, g, [this], false)) return false;
    return this.leapLands(ctx, g, him);
  }
  /** (the contract's CharacterView.untargetable) phased out for want of a strike: from its first tick (the vanish) to the
   *  tick its marked return opens (endSequence / its appear clear `phaseOut`); never once dead. */
  untargetableNow(): boolean {
    return !this.dead && ((this.phaseOut && (this.seq === 'vanish' || this.seq === 'gone')) || this.huntUntouchable || (!!this.hc && (this.hc.quietAway(this) || this.huntStalkingAt(this.hc.now()))) || (this.hunter && this.hRole !== 'asleep' && !this.bodyPresent()));
  }
  // ---- A COURT's WHITES WITHDRAW (`ambush.leash` groups only; the Mechanics Lead's ruling for the palace, where he could stand
  // out of their reach and throw at them): the same phase-out and hold as any phantom's, but (1) what keeps one in the fight is a
  // PLACE to arrive at him from, found by an actual search, or a strike it has started — never a strike on foot that only looks
  // possible; (2) it comes back only by a marked arrival from such a place, not before withdrawnMin, with the `ambush` cue first,
  // every time; (3) while away its position is its post, so its barred gate goes on counting it.
  private get courtBox(): Box3 | null {
    return this.ambush?.leash ?? null;
  }
  /** Withdrawn for want of a place, still hunting him: from its phase-out's first tick until its return's portal opens or its
   *  group lets him go. (The barred gate's last count and shared/engagement read this.) Never true outside a court's group. */
  withdrawn(): boolean {
    return !!this.courtBox && this.aware !== 'unaware' && !this.waitingClose && this.untargetableNow();
  }
  /** Lying in wait for its group's ambush, nothing noticed and not found: hidden at its post, with a body or `unseen`. (The game's gate mark
   *  asks, as of the red blades.) Not once its group has sprung: one that has lost him walks home `unaware`, but in the open; back in hiding
   *  — let go, a resume — it is again. */
  inAmbush(): boolean {
    return !this.dead && !!this.ambush && this.aware === 'unaware' && !this.found && (this.squad?.ambushAt ?? null) === null;
  }
  private placeAskAt = -Infinity;
  /** THE COURT's CLOCK (the Mechanics Lead's rule, on the combat coder's stand on the drill yard's wall-walk, where two whites leapt
   *  at its foot for ever, in his sight only in mid-air): what counts is EXPOSURE, whatever the white is doing. Every step a risen one
   *  is in his clear line with no place to arrive at him from (the real search) and no strike under way counts; separate glimpses add
   *  up; only a place or a strike begun clears them. exposeMax of it within exposeWindow, or a hit it cannot answer, or a jump at a
   *  wall it could not strike him from, and it withdraws, in the air too. One he cannot see or throw at is not hurried, and where a
   *  place exists nothing changes. True when it has just withdrawn. */
  private courtClock(ctx: SimContext): boolean {
    if (!this.courtBox) return false;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p || this.aware === 'unaware' || this.seq !== 'none' || !this.nearHome(p.pos) || !this.mayBegin(ctx)) {
      this.hasPlace();
      this.blind.length = 0;
      return false;
    }
    // (WHITE_ARRIVAL.courts: the blind clock is due and it has lost him, no mate withdrawn who would come: its whole search first would
    // make the strike late. It withdraws now and comes back as any withdrawn white does. He is hidden: searched for as ever)
    const lost = this.aware !== 'alert' || (!this.seen && !this.heard && this.sinceSeen > NINJA.trackGrace);
    if (lost && this.react === 'none' && this.blindDue(ctx) && !stealthOf(p).hidden && !this.livingMembers(ctx).some((m) => m !== this && m.withdrawn())) {
      this.withdrawSearching(ctx);
      return true;
    }
    if (ctx.time >= this.placeAskAt - 1e-9 && takeSearch(ctx, this.id, false, this.battleTicket(ctx))) {
      this.placeAskAt = ctx.time + PHANTOM_AI.placeAsk;
      // (the question its strike would ask: a place in his picture counts, one behind his camera only once the blind clock is due)
      if (this.placeSearch(ctx, p, { ...p.pos }, this.id * 1000 + 900_000 + this.probes++, this.appearFilter(), this.blindStrike || this.blindDue(ctx)).chosen) this.hasPlace();
      else this.noPlace++;
    }
    const inLine = this.alive() && clearPath(ctx, { x: p.pos.x, y: p.pos.y + CHEST, z: p.pos.z }, this.bounds());
    if (this.aware !== 'searching') this.blind.length = 0; // (each search is counted for itself)
    // (back at its post after withdrawnMax: it closes on foot — `fallback`: its strikes from the ground — and is given the time)
    if (inLine && this.closeLeft > 0 && this.inTime(p.pos) && (this.groundStrikeExists(ctx, p.pos) || this.approachLeapExists(ctx, p.pos) || this.footStrike(ctx, p.pos))) {
      this.closeLeft -= ctx.dt;
      this.fallback = true;
      this.blind.length = 0; // (its time to close in comes first, and nothing is saved up meanwhile)
      return false;
    }
    // (it SEARCHES, he in its clear line and not hidden: it has only lost its facing — a place to strike him from does not count, for it
    // will not use one. Hidden — cover, dense growth, Phase — he is searched for on foot as ever; an unaware white never comes here.
    // The step that sends it away is itself such a step: never while it is hurt, or he is hidden, or it has just seen him)
    while (this.blind.length && this.blind[0].t < ctx.time - PHANTOM_AI.exposeWindow - 1e-9) this.blind.shift();
    if (inLine && this.aware === 'searching' && this.react === 'none' && !stealthOf(p).hidden) {
      this.blind.push({ t: ctx.time, dt: ctx.dt });
      if (this.blind.reduce((s, q) => s + q.dt, 0) >= PHANTOM_AI.exposeMax - 1e-9) {
        this.blindOuts++;
        this.withdrawSearching(ctx);
        return true;
      }
    }
    if (inLine) this.exposed.push({ t: ctx.time, dt: ctx.dt });
    while (this.exposed.length && this.exposed[0].t < ctx.time - PHANTOM_AI.exposeWindow - 1e-9) this.exposed.shift();
    const out = (this.noPlace >= 1 && this.struckUnanswered) || (this.noPlace >= 2 && (this.futileJump || this.exposed.reduce((s, q) => s + q.dt, 0) >= PHANTOM_AI.exposeMax - 1e-9));
    if (!out || this.react !== 'none') return false;
    this.hasPlace();
    this.perchOut(ctx);
    return true;
  }
  /** (courtClock) the steps it was in his clear line since it last had a place; searches in a row that found none; a jump refused. */
  private exposed: { t: number; dt: number }[] = []; // (each with its own length: a hit-stop's steps are shorter)
  private blind: { t: number; dt: number }[] = []; // (the same, while it searched for him in its own clear line)
  /** (tests) how often that sent it away */
  blindOuts = 0;
  private noPlace = 0;
  private futileJump = false;
  /** (courtClock) it has a place, or a strike under way, or its fight is over: nothing is counted against it. */
  private hasPlace(): void {
    this.exposed.length = 0;
    this.noPlace = 0;
    this.futileJump = false;
    this.struckUnanswered = false;
  }
  private withdrawnAt = -Infinity;
  private cueUntil = -Infinity;
  /** when, still with no place, it comes back at its post */
  private postAt = Infinity; // (its own clock, from the withdrawal: a cancelled return does not start it again)
  /** (tests) its cues that no arrival followed: a rise or a return announced and then called off */
  emptyCues = 0;
  /** returns to strike cancelled since it withdrew */
  private refused = 0;
  /** Its court's group has risen for him and has not let him go (he is still inside the box): his hearts do not come back, though it
   *  has given up its search and stands there unaware (shared/engagement). Not one that has fallen out of the world, is stuck inside a
   *  solid or is outside its court: its gate gives such a one up after a while (core/barredGates), so it never holds his hearts longer
   *  than its gate (then only the ordinary rule counts it, by its awareness). */
  courtAwake(ctx: SimContext): boolean {
    if (!this.courtBox || this.dead || this.retired || !this.squad || this.squad.ambushAt === null) return false;
    return inBoxXZ(this.courtBox, this.pos) && this.pos.y >= ctx.physics.terrainHeight(this.pos.x, this.pos.z) - FALLEN_M && !embedded(ctx, this);
  }
  /** s in his clear line it still has to close on him on foot (COURT_RETURN.close) */
  private closeLeft = 0;
  /** its return under way is the one on foot after withdrawnMax */
  private footReturn = false;
  /** (COURT_RETURN.hold) back on foot after withdrawnMax, at the place it came back to, until it leaves it to strike */
  private holding = false;
  /** It stands there, facing him, and waits for him as it did while it was withdrawn (it knows where he is): until an arrival spot
   *  exists — then its ordinary portal strike — or its approach on foot really ends in a strike it can be in time for. Meanwhile its
   *  exposure clock runs as ever: should he come to where he has a clear line to it, it is gone again after exposeMax. */
  private holdPlace(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    if (!p || this.aware === 'unaware' || !this.nearHome(p.pos)) return void (this.holding = false);
    this.role = 'guard';
    this.squad!.leaveRing(this.id);
    this.releaseMelee();
    if (this.aware !== 'alert') this.setAwareness(ctx, 'alert', this.alertReason); // (it withdrew searching for him: its tries run only while alert)
    this.know({ ...p.pos }, p.vel, ctx.time);
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    this.wantYaw = yawToward(this.pos, p.pos);
    if (!this.grounded || !this.inReach(p.pos) || !this.mayBegin(ctx)) return;
    if (this.closeLeft > 0 && this.inTime(p.pos) && (this.groundStrikeExists(ctx, p.pos) || this.approachLeapExists(ctx, p.pos))) {
      this.holding = false;
      this.fallback = true;
      return;
    }
    if (this.nextTry > 0 || !this.lockFree() || !this.startGapOk(ctx) || !takeSearch(ctx, this.id, false, this.battleTicket(ctx))) return;
    this.claimStrikeWindow(ctx);
    this.searches++;
    const blind = this.blindStrike || this.blindDue(ctx);
    const search = this.placeSearch(ctx, p, { ...p.pos }, this.id * 1000 + this.searchCount++, this.appearFilter(), blind);
    this.noteSearch(ctx, !!search.chosen);
    this.lastSearch = search;
    if (search.chosen) {
      this.blindStrike = blind && this.placedBlind;
      this.holding = false;
      this.tries = 0;
      this.fallback = false;
      this.startVanish(ctx, search.chosen.pos);
      return;
    }
    this.releaseStrikeWindow();
    this.nextTry = PHANTOM_AI.placeAsk;
    if (this.closeLeft > 0 && this.inTime(p.pos) && this.footStrikeExists(ctx, p.pos)) {
      this.holding = false;
      this.fallback = true;
    }
  }
  /** Its approach need not be the straight line from where it holds: from some ground of its own level round him, where its leap
   *  begins, the cut would land. */
  private footStrike(ctx: SimContext, him: Vec3): boolean {
    if (ctx.time >= this.footAskAt - 1e-9) {
      this.footAskAt = ctx.time + 0.25;
      this.footThere = this.footStrikeExists(ctx, him);
    }
    return this.footThere;
  }
  /** (asked four times a second while it closes: what lets it leave its place must also give it the time) */
  private footAskAt = -Infinity;
  private footThere = false;
  private footStrikeExists(ctx: SimContext, him: Vec3): boolean {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8, r = PHANTOM_AI.groundLeapMax - 1;
      const g = groundAtLanding(ctx, him.x + Math.sin(a) * r, him.z + Math.cos(a) * r, this.pos.y + PHANTOM.strikeHalfHeight);
      if (g && Math.abs(g.y - this.pos.y) <= PHANTOM.strikeHalfHeight + 1e-6 && bodyFree(ctx, g, [this], false) && this.leapLands(ctx, g, him)) return true;
    }
    return false;
  }
  /** It can still be at him within what is left of its closing time: at its run, then its leap (farther off, its clock runs). */
  private inTime(him: Vec3): boolean {
    return distXZ(this.pos, him) <= this.closeLeft * NINJA.chaseSpeed * this.variance.speed + PHANTOM_AI.groundLeapMax;
  }
  /** It can come back on foot at `q`: inside its court, off every shrine's ground, standable, and he is not standing there. */
  private postOk(ctx: SimContext, q: Vec3, him: Vec3): boolean {
    return inBoxXZ(this.courtBox!, q) && !nearShrine(ctx, q) && (distXZ(q, him) >= 2 * R + 0.3 || Math.abs(q.y - him.y) >= H) && this.spotOk(ctx, q) && landingOk(ctx, q);
  }
  /** Which step of `postReturn` its last return on foot came from (tests; `last`: its post, in his clear line). */
  returnStep: 'post' | 'near' | 'court' | 'last' | null = null;
  /** Where it comes back to on foot, never within reach of a shrine: its post if that is out of his clear line, else the nearest
   *  place that is, on its own floor and one it can walk from — about its post first, then anywhere in its court — and only where the
   *  whole court has none its post in his line (it comes back whole there), so that the wait is bounded wherever he stands. Null: none
   *  of them is free now. */
  private postReturn(ctx: SimContext, him: Vec3): Vec3 | null {
    // (never where a mate has announced its own: only one of the two portals could open there)
    const taken = this.livingMembers(ctx).filter((m) => m !== this && m.appearAt && m.seq !== 'none').map((m) => m.appearAt!);
    const eye = { x: him.x, y: him.y + CHEST, z: him.z }, ok = (q: Vec3) => taken.every((c) => distXZ(q, c) >= 2 * R + 0.5) && this.postOk(ctx, q, him);
    const hidden = (q: Vec3) => !clearPath(ctx, eye, { min: { x: q.x - R, y: q.y, z: q.z - R }, max: { x: q.x + R, y: q.y + H, z: q.z + R } });
    const from = (step: typeof this.returnStep, q: Vec3) => ((this.returnStep = step), { ...q });
    this.returnStep = null;
    if (!COURT_RETURN.hidden || hidden(this.post)) {
      if (ok(this.post)) return from('post', this.post);
      if (!COURT_RETURN.hidden) return null;
    }
    // (walk from: the connected floor its barred gate keeps, made at load)
    const court = ctx.level.barredGates?.find((g) => g.groups.includes(this.groupId))?.court;
    const floor = court && courtFloorOf(ctx.physics, court), own = floor?.(this.post);
    const at = (x: number, z: number): Vec3 | null => {
      const g = groundAtLanding(ctx, x, z, this.post.y + 1);
      if (!g || Math.abs(g.y - this.post.y) > 1 || !hidden(g) || !ok(g)) return null;
      return !floor || !own?.size || [...floor(g)].some((k) => own.has(k)) ? g : null;
    };
    // (right about its post first, then over its whole court on a 1.5 m grid)
    for (let r = 1; r <= 3; r++)
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8, g = at(this.post.x + Math.sin(a) * r, this.post.z + Math.cos(a) * r);
        if (g) return from('near', g);
      }
    const box = this.courtBox!, cells: { x: number; z: number; d: number }[] = [];
    for (let x = box.min.x + 1; x < box.max.x; x += 1.5) for (let z = box.min.z + 1; z < box.max.z; z += 1.5) cells.push({ x, z, d: Math.hypot(x - this.post.x, z - this.post.z) });
    for (const c of cells.sort((p, q) => p.d - q.d)) {
      const g = c.d > 3 ? at(c.x, c.z) : null;
      if (g) return from(c.d <= 20 ? 'near' : 'court', g);
    }
    return ok(this.post) ? from('last', this.post) : null;
  }

  /** (no free kills) a return that cannot be made as chosen (no slot, its strike or its spot gone): back to holding —
   *  never an unmarked restore. `again`: he only turned away from its place (WHITE_ARRIVAL.courts): withdrawnMin does not start afresh. */
  private backToHold(ctx: SimContext, again = false): void {
    this.squad?.cancelSlash(this.id);
    if (this.perchReturn && !this.returnPlain) this.refused++;
    if (this.courtBox && this.perchReturn) this.emptyCues++;
    this.footReturn = false;
    this.perchReturn = false;
    this.returnPlain = false;
    this.perchWait = true;
    this.appearAt = null;
    this.seqT = PHANTOM.unseenTime;
    this.perchRetryAt = ctx.time + PHANTOM_AI.fallbackRetry;
    if (!again) this.withdrawnAt = ctx.time;
    this.blindStrike = this.blindRise = this.cueOwed = false;
  }
  /** Every return of a court's white is announced as its first rise was (the contract: no strike starts within ambushNoStrike of the cue). */
  private cueReturn(ctx: SimContext): void {
    this.cueOwed = false;
    this.cueUntil = ctx.time + PHANTOM_AI.ambushNoStrike;
    ctx.events.emit('ambush', { groupId: this.groupId, pos: { ...this.appearAt! }, duration: PHANTOM_AI.ambushTell });
  }
  /** (no free kills) PHASED OUT: gone, holding, until an ordinary appear search finds a strike again. */
  perchWait = false;
  /** (no free kills) its return from a hold is in progress (a chosen mark not yet opened). */
  private perchReturn = false;
  private perchRetryAt = 0;
  /** (tests) how many times it has phased out for want of any strike. */
  perchOuts = 0;
  /** Today's vanish, then a hold in 'gone' (runSequence): nothing is chosen until a search finds a strike. */
  private perchOut(ctx: SimContext): void {
    this.holding = false;
    this.struckUnanswered = false;
    this.noStrikeT = 0;
    this.perchWait = true;
    this.perchReturn = false;
    this.blindStrike = this.blindRise = this.cueOwed = false;
    this.perchOuts++;
    this.withdrawnAt = ctx.time;
    this.postAt = ctx.time + PHANTOM_AI.withdrawnMax;
    this.refused = 0;
    this.phaseOut = true;
    this.takeoff = null;
    this.fallbackStall = 0;
    this.releaseMelee();
    this.startVanish(ctx, this.pos);
    this.appearAt = null;
    this.perchRetryAt = ctx.time + PHANTOM_AI.fallbackRetry;
  }

  private takeoffOk(ctx: SimContext, g: Vec3, target: Vec3): boolean {
    const p = ctx.player;
    if (!this.spotOk(ctx, g, this.appearFilter())) return false;
    if (!ctx.physics.lineOfSight({ x: g.x, y: g.y + CHEST, z: g.z }, { x: target.x, y: target.y + CHEST, z: target.z })) return false;
    void p;
    return this.leapLands(ctx, g, target);
  }

  private pickTakeoff(ctx: SimContext, target: Vec3): Vec3 | null {
    const base = Math.atan2(this.pos.x - target.x, this.pos.z - target.z);
    let best: Vec3 | null = null;
    let bestD = Infinity;
    const consider = (x: number, z: number) => {
      const g = groundAtLanding(ctx, x, z, target.y + 1.5);
      if (!g || !this.takeoffOk(ctx, g, target)) return;
      const d = distXZ(this.pos, g);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    };
    for (const r of [PHANTOM_AI.groundLeapMin + 0.2, PHANTOM_AI.groundLeapMin + 0.8, PHANTOM_AI.groundLeapMin + 1.5]) {
      // 16 bearings around its own, plus the four fixed world diagonals (the corners of a small room)
      for (let i = 0; i < 16; i++) {
        const a = base + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8;
        consider(target.x + Math.sin(a) * r, target.z + Math.cos(a) * r);
      }
      for (const [sx, sz] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ])
        consider(target.x + (sx * r) / Math.SQRT2, target.z + (sz * r) / Math.SQRT2);
    }
    return best;
  }

  /** The squad's phantom lock is free for this phantom (nobody else is sequencing). */
  /** (pursuit) may a strike start now? Only a different LIVING member's start within pursueStartGap holds it back. */
  private startGapOk(ctx: SimContext): boolean {
    // (THE HUNT) its tell would open vanish + unseen after this start: judged against the hunt-wide telegraph clock
    if (this.hunter && this.hc) return this.hc.tellGapOk(this, ctx.time + PHANTOM.vanishTime + PHANTOM.unseenTime) && !this.hc.punishHeld(this, ctx.time);
    if (!this.pursuingNow || !this.squad) return true;
    const last = pursueLastStart.get(this.squad);
    if (!last || last.by === this || last.by.dead) return true;
    return ctx.time - last.t >= PHANTOM_AI.pursueStartGap - 1e-9;
  }
  /** (pursuit) a strike started: the group's clock */
  private stampStart(ctx: SimContext): void {
    if (this.pursuingNow && this.squad) pursueLastStart.set(this.squad, { t: ctx.time, by: this });
  }
  private lockFree(): boolean {
    const sq = this.squad!;
    if (!teleportLockFree(sq, this.id)) return false;
    // Paired rooms count live sequences instead of overwriting a single holder. The
    // shared turn still decides which of these two can open a warning, and when.
    if (this.roomPair) {
      let other = 0;
      for (const a of sq.members.values()) {
        if (a instanceof PhantomActor && a !== this && a.sequencing() && ++other >= 2) return false;
      }
    }
    return true;
  }

  /** TeleportSequencer: a teleport attack sequence in progress (vanish → recovery). */
  sequencing(): boolean {
    // (a member holding gone for want of any strike does not hold its squad's teleport lock)
    return !this.dead && this.seq !== 'none' && !this.perchWait;
  }

  /** Only the extra ring. Existing edge, ward, and closed-gate checks still apply inside it. */
  private protectedGround(ctx: SimContext, q: Vec3): boolean {
    if (distXZ(q, this.post) <= PHANTOM_AI.leash) return false;
    if (inShrineQuiet(ctx.level, q, PHANTOM_AI.shrineReach)) return true;
    for (const b of ctx.level.battles ?? []) {
      const ground = possibleGround(b);
      if (ground && onGround(ground, q.x, q.z, 4)) return true;
    }
    // The Ronin's three escorts have posts inside the seal but no fortId.
    for (const f of ctx.level.forts) {
      const seal = f.sealInside ?? f.courtyard;
      if (inBoxXZ(seal, this.post) !== inBoxXZ(seal, q) || (f.gate && inBoxXZ(f.gate, q))) return true;
    }
    // Same live-post clearance as the knight; keep the portal as well as his feet out.
    const clearance = 18;
    this.otherPosts ??= ctx.level.spawns.enemies.filter(e => e.groupId !== this.groupId &&
      distXZ(e.pos, this.post) < PHANTOM_AI.leash * LEASH_STRETCH.factor + clearance);
    return this.otherPosts.some(e => distXZ(q, e.pos) < clearance && ctx.actors.some(a =>
      isEnemyActor(a) && a.groupId === e.groupId && a.alive()));
  }

  private get postRadius(): number {
    return this.stretch?.leash(this.clock, PHANTOM_AI.leash) ?? PHANTOM_AI.leash;
  }

  private withinPost(q: Vec3, tolerance = 0): boolean {
    return distXZ(q, this.post) <= this.postRadius + tolerance && !(this.stretch && this.protectedGround(this.areaCtx!, q));
  }

  private barredStep(ctx: SimContext, from: Vec3, q: Vec3): boolean {
    if (this.room && !onGround(this.room, q.x, q.z)) return true;
    if (!this.stretch) return false;
    const d = distXZ(q, this.post);
    if (d <= PHANTOM_AI.leash) return false;
    return (d > this.postRadius && d > distXZ(from, this.post)) || this.protectedGround(ctx, q);
  }

  /** Its individual distance limit: its court's box (`ambush.leash`) when it has one, else the current post radius. */
  private nearHome(q: Vec3): boolean {
    if (this.area && this.pursuingNow) return true; // (`pursueArea`: it is in his fight wherever he is, however far its post; (c) and (d) end it)
    const court = this.ambush?.leash;
    if (this.edgeWorld && !this.arenaOk(this.edgeWorld, q)) return false;
    if (this.held) return onGround(this.held, q.x, q.z) && (!court || inBoxXZ(court, q)); // (its battle's ground, in place of the leash)
    return court ? inBoxXZ(court, q) : this.withinPost(q);
  }

  /** Within its reach: the post leash, or (a pursuing group) anywhere — its corridor is judged for the group. */
  private inReach(q: Vec3): boolean {
    return this.unleashed || this.nearHome(q);
  }
  /** No post leash: a pursuing group, or (THE HUNT) an awake hunter (no leash inside its bounds). */
  private get unleashed(): boolean {
    return !this.held && (this.pursuingNow || (this.hunter && this.hRole !== 'asleep'));
  }
  /** Goals are clamped inside the leash (not for a pursuing group). */
  private leashed(p: Vec3): Vec3 {
    if (this.unleashed) return p;
    if (this.edgeWorld && !this.arenaOk(this.edgeWorld, p)) {
      const box = this.ambush?.leash, q = box && !inBoxXZ(box, p) ? { x: clamp(p.x, box.min.x, box.max.x), y: p.y, z: clamp(p.z, box.min.z, box.max.z) } : p;
      const home = this.arenaHome(this.edgeWorld, q);
      if (home) {
        let lo = 0, hi = 1;
        for (let k = 0; k < 5; k++) {
          const m = (lo + hi) * 0.5;
          if (inArena(this.edgeWorld, this, home.x + (q.x - home.x) * m, home.z + (q.z - home.z) * m, q.y)) lo = m;
          else hi = m;
        }
        return { x: home.x + (q.x - home.x) * lo, y: q.y, z: home.z + (q.z - home.z) * lo };
      }
    }
    if (this.held) {
      const box = this.ambush?.leash, q = box && !inBoxXZ(box, p) ? { x: clamp(p.x, box.min.x, box.max.x), y: p.y, z: clamp(p.z, box.min.z, box.max.z) } : p;
      return onGround(this.held, q.x, q.z) ? q : this.inside(this.held, q);
    }
    const dx = p.x - this.post.x;
    const dz = p.z - this.post.z;
    const court = this.ambush?.leash;
    if (court) return inBoxXZ(court, p) ? p : { x: clamp(p.x, court.min.x, court.max.x), y: p.y, z: clamp(p.z, court.min.z, court.max.z) };
    const d = Math.hypot(dx, dz);
    const limit = this.stretch && this.protectedGround(this.areaCtx!, p) ? PHANTOM_AI.leash : this.postRadius;
    if (d <= limit) return p;
    return { x: this.post.x + (dx / d) * limit, y: p.y, z: this.post.z + (dz / d) * limit };
  }
  /**
   * Which side of its fort's gate `p` is on: inside the outer bounds AND on the courtyard's side of the gate PLANE (the
   * outer bounds alone count the strip in front of a closed gate as "inside"). A fort without a gate: the bounds.
   */
  private insideFort(p: Vec3): boolean {
    const f = this.fort!;
    const b = f.bounds;
    const inBounds = p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
    if (!f.gate) return inBounds;
    const g = f.gate;
    const c = f.courtyard;
    const axis: 'x' | 'z' = g.max.z - g.min.z < g.max.x - g.min.x ? 'z' : 'x';
    const mid = (g.min[axis] + g.max[axis]) / 2;
    const inner = (c.min[axis] + c.max[axis]) / 2;
    return inBounds && (p[axis] - mid) * (inner - mid) >= 0;
  }
  /** Appear / restore points: inside the leash, and never across its fort's CLOSED gate from `from` (where it vanished). */
  private appearFilter(from: Vec3 = this.pos): AppearFilter {
    const side = this.fort && this.gateClosed ? this.insideFort(from) : null;
    const door = this.doorFort; // (the door line) no appear spot / landing in the gate or a ward strip while the close is pending
    // (THE HUNT) never an appear point or a landing inside a glade, in a quiet place (whatever the truce, wherever he is) or outside the
    // hunt's bounds
    const hg = this.hunter && this.hc ? this.hc.ground : null;
    const edges = this.edgeWorld; // (a battle) never a point on the wrong side of its edge
    const fence = edges && arrivedInAct(edges, this) ? edges : null; // (Lead e6d60dc9) arrived in open act -> no portal/restore/backstep outside inArena
    // (`pursueArea`: no arrival, no landing outside its boxes)
    // Ground boxes are XZ only. The room's flat floor is at its posts, not on the stacked crates.
    return (q) => (!this.room || (Math.abs(q.y - this.post.y) < 0.1 && onGround(this.room, q.x, q.z) && this.roomApart(q, this.clock)))
      && !(edges && wrongSide(edges, this, q.x, q.z)) && (!fence || this.arenaOk(fence, q)) && this.inArea(q) && (this.unleashed || !!this.held || !!this.ambush?.leash || this.withinPost(q, 1e-6)) && (side === null || this.insideFort(q) === side) && this.wardClear(q) && !(door && inDoorway(door, q, R)) && !(hg && ((hg.glade(q.x, q.z) && !this.hc!.truceBroken(this.clock)) || this.huntQuietAt(q) || !hg.inside(q.x, q.z))) && (!this.ambush?.leash || inBoxXZ(this.ambush.leash, q));
  }
  /** (the door line) its group's boss's fort, while the boss is engaged and that fort's gate is not yet solid. */
  private doorFort: Fort | null = null;
  /** Its group's boss is engaged (fighting him). */
  private bossEngaged(ctx: SimContext): boolean {
    const boss = ctx.actors.find((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && !!(a as { bossInfo?: unknown }).bossInfo) as { bossInfo(): { engaged: boolean } } | undefined;
    return !!boss && boss.bossInfo().engaged;
  }
  private doorFortNow(ctx: SimContext): Fort | null {
    const boss = ctx.actors.find((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId && !!(a as { bossInfo?: unknown }).bossInfo) as { bossInfo(): { fortId: number; engaged: boolean } } | undefined;
    if (!boss) return null;
    const info = boss.bossInfo();
    const f = ctx.level.forts.find((q) => q.id === info.fortId);
    return closePending(ctx, f, info.engaged) ? f : null;
  }
  /** (the door line: the settle check) the point it walks to this step to leave the doorway (null: none). */
  private settleWalk: Vec3 | null = null;
  /** (the door line) seconds its body has spent in the doorway this pending close without walking clear. */
  private doorStuck = 0;
  /** (the door line) WAITING OUT THE CLOSE: vanished, out of sight, until its boss's close is no longer pending. */
  waitingClose = false;
  private waitFort: Fort | null = null;
  /** (the door line) its return after waiting out a close: the fort whose court it must appear in (until its leap). */
  private returnFort: Fort | null = null;
  /** (the door line) its return is a NON-ATTACK reposition (no leap existed): a marked appear that ends without a strike. */
  private returnPlain = false;
  /** (the door line) its return marks intercepted this wait (withdrawn because he came within 4.5 m, or by the beat):
   *  from the 2nd on it returns by the non-attack reposition to the FARTHEST valid point in the court from him. */
  private returnTries = 0;
  /** (the door line) no return search before this time (one try a second after a failed or cancelled return). */
  private waitRetryAt = 0;
  /** (tests) its returns' marks: where, and his distance at the mark and when it turned physical. */
  returnMarks: { pos: Vec3; markDist: number; physDist: number | null; inCourt: boolean; cancelled: boolean }[] = [];
  /** (tests) how many times it has waited out a close. */
  waits = 0;
  /** An ORDINARY VANISH (its phase-out, its normal event) that then waits out the close in 'gone' (runSequence). */
  private waitOutClose(ctx: SimContext): void {
    this.doorStuck = 0;
    this.perchWait = false; // (the door line's wait and the no-free-kills hold are one state at a time: the door line's)
    this.perchReturn = false;
    this.waitingClose = true;
    this.waitFort = this.doorFort;
    this.waits++;
    this.returnTries = 0;
    this.releaseMelee();
    this.startVanish(ctx, this.pos);
    this.appearAt = null; // (nothing is chosen until the close is over: its return is a fresh, ordinary search)
  }
  /** Inside the court (the seal box's XZ footprint) of `f`. */
  private inCourt(f: Fort, q: Vec3): boolean {
    const c = f.sealInside ?? f.courtyard;
    return q.x >= c.min.x && q.x <= c.max.x && q.z >= c.min.z && q.z <= c.max.z;
  }
  /** Back to waiting (gone, out of sight) after a failed or cancelled return: one try a second, no restore. */
  private rewait(ctx: SimContext, f: Fort, intercepted = false): void {
    if (intercepted) this.returnTries++;
    this.waitingClose = true;
    this.waitFort = f;
    this.returnFort = null;
    this.returnPlain = false;
    this.appearAt = null;
    this.squad?.cancelSlash(this.id);
    this.releaseStrikeWindow();
    this.seq = 'gone';
    this.seqT = PHANTOM.unseenTime;
    this.presence = 0;
    this.waitRetryAt = ctx.time + 1;
  }
  /** Its return after the close: a FRESH ordinary appear search, judged from inside the court (the court's centre is its
   *  origin for the gate's side) and kept inside the court; none → it waits on (no restore). True when a mark is chosen. */
  private returnSearch(ctx: SimContext, f: Fort, target: Vec3): boolean {
    const p = ctx.player;
    if (!p || ctx.time < this.waitRetryAt - 1e-9 || !takeSearch(ctx, this.id)) return false;
    const c = f.sealInside ?? f.courtyard;
    const cx = (c.min.x + c.max.x) / 2;
    const cz = (c.min.z + c.max.z) / 2;
    const g = ctx.physics.groundHeight(cx, cz, c.max.y);
    const from = { x: cx, y: Number.isFinite(g.y) ? g.y : this.pos.y, z: cz };
    const base = this.appearFilter(from);
    this.searches++;
    // after two intercepted marks: straight to the non-attack reposition, as FAR from him as the court allows
    const far = this.returnTries >= 2;
    const r = far ? null : searchAppearPoint(ctx, this, p, target, this.id * 1000 + this.searchCount++, (q) => base(q) && this.inCourt(f, q), true);
    if (r) this.lastSearch = r;
    let at: Vec3 | null = r?.chosen ? { ...r.chosen.pos } : null;
    this.returnPlain = false;
    if (far) {
      at = this.plainSpot(ctx, f, p.pos, base, true);
      this.returnPlain = !!at;
    } else if (!at) {
      // no attack leap from anywhere: an ORDINARY NON-ATTACK reposition — a marked appear at any valid standing point
      // inside the court ≥ appearDistMin from him (the nearest to his ordinary ring), ending without a strike. It never
      // depends on a viable leap.
      at = this.plainSpot(ctx, f, p.pos, base);
      this.returnPlain = !!at;
    }
    if (!at) {
      this.waitRetryAt = ctx.time + 1;
      return false;
    }
    this.seqFrom = from;
    this.appearAt = at;
    this.returnFort = f;
    return true;
  }
  /** (the door line) a valid standing point inside `f`'s court, ≥ appearDistMin from `him`, nearest his ordinary ring
   *  (deterministic: a 1 m grid over the court, every standable height the physics reports). */
  private plainSpot(ctx: SimContext, f: Fort, him: Vec3, base: AppearFilter, farthest = false): Vec3 | null {
    const c = f.sealInside ?? f.courtyard;
    const ring = (PHANTOM.appearDistMin + PHANTOM.appearDistMax) / 2;
    let best: Vec3 | null = null;
    let bestK = Infinity;
    for (let x = Math.ceil(c.min.x) + 0.5; x <= c.max.x - 0.5; x += 1)
      for (let z = Math.ceil(c.min.z) + 0.5; z <= c.max.z - 0.5; z += 1) {
        const d = Math.hypot(x - him.x, z - him.z);
        if (d < PHANTOM.appearDistMin + 1e-6) continue;
        const k = farthest ? -d : Math.abs(d - ring);
        if (k >= bestK) continue;
        const g = ctx.physics.groundHeight(x, z, c.max.y);
        if (!Number.isFinite(g.y)) continue;
        const q = { x, y: g.y, z };
        if (!this.inCourt(f, q) || !this.spotOk(ctx, q, base)) continue;
        best = q;
        bestK = k;
      }
    return best;
  }

  /** (the door line) a goal that would rest in the doorway — or any goal while it stands in it — is moved inward. */
  private doorGoal(ctx: SimContext, goal: Vec3): Vec3 {
    const f = this.doorFort;
    if (!f) return goal;
    // (it starts leaving 0.1 m before its body reaches a box: the measure is the body's overlap, the trigger is earlier)
    if (inDoorway(f, this.pos, R, 0.1)) return inwardOf(ctx, f, this.pos, R);
    // and no goal OUTSIDE the seal box: an escort never walks out through an open gap while the close is pending
    const seal = f.sealInside ?? f.courtyard;
    const out = goal.x < seal.min.x || goal.x > seal.max.x || goal.z < seal.min.z || goal.z > seal.max.z;
    return out || inDoorway(f, goal, R, 0.1) ? inwardOf(ctx, f, goal, R) : goal;
  }
  /** (the boss ward) never an appear spot within PHANTOM_AI.wardClear m of — or inside — one of its fort's ward boxes */
  private wardClear(q: Vec3): boolean {
    return wardClearOf(this.fort, q);
  }

  /**
   * The fallback when no portal point exists: the same strike from where it stands (no teleport). Needs a clear line,
   * ground-leap range, the squad phantom lock, a melee token and the slash reservation of its landing.
   */
  /** how long it stands too close with no take-off before it strikes from there: short where no portal point exists (a pursuer's hold; a
   *  court's white back at its post on foot) */
  private get stallTime(): number {
    return this.pursueHold || this.closeLeft > 0 ? PHANTOM_AI.holdStallTime : PHANTOM_AI.fallbackStallTime;
  }
  private tryGroundLeap(ctx: SimContext, target: Vec3, counter = false): void {
    if (!this.inArea(this.pos)) return; // (`pursueArea`: thrown out of it, it walks back in first)
    const d = distXZ(this.pos, target);
    // below the minimum only when no take-off point has existed for fallbackStallTime (a room too small)
    const minD = this.fallbackStall >= this.stallTime ? 0 : PHANTOM_AI.groundLeapMin;
    if (d < minD || d > PHANTOM_AI.groundLeapMax) return;
    if (!this.startGapOk(ctx) || !this.huntTellOk(ctx)) return;
    if (this.hunter && ctx.player && ((counter && distXZ(this.pos, ctx.player.pos) < HUNT.closeRing[0]) || !this.shownAt(ctx, ctx.player, this.pos))) return;
    // (WHITE_ARRIVAL) its warning is not drawn: it strikes on foot only from where he sees it stand (a court's, the blind clock due: from
    // anywhere, warned of)
    if (this.room && (!ctx.player || !this.shownAt(ctx, ctx.player, this.pos))) return;
    const unseen = this.arrivesInView && !!ctx.player?.alive() && arrivalRank(ctx, ctx.player, this.pos) === null;
    if (unseen && !this.blindDue(ctx)) return;
    if (this.huntLandsInGlade(ctx, this.pos, target)) return; // (THE HUNT) no landing inside a glade
    // (low tops) the line to him: within the old height band main's chest-to-chest sight line; above it the hit's own wall
    // rule (strikeReaches from where it stands) — the same test its no-strike clock counts
    const above = target.y - this.pos.y > PHANTOM.strikeHalfHeight + 1e-6;
    if (above ? !strikeLands(ctx, this.pos, target) && !this.leapLands(ctx, this.pos, target) : !ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: target.x, y: target.y + CHEST, z: target.z })) return;
    // (low tops) no tell for a strike that cannot reach him: his feet beyond the strike's reach of its landing (from where
    // it stands, after its stall), or above the old band with no clear line
    const minStand = this.fallbackStall >= this.stallTime && d <= PHANTOM.strikeRadius + R;
    // (no tell for a cut that cannot land: judged at the leap's OWN final landing, or — the stall's strike — where it stands)
    if (!this.leapLands(ctx, this.pos, target) && !(minStand && strikeLands(ctx, this.pos, target))) return;
    if (unseen) {
      this.blindStrike = true; // (the view says so first: its tell opens on the next step)
      this.blindAt = ctx.time;
      return;
    }
    if (!this.claimStrikeWindow(ctx)) return;
    const sq = this.squad!;
    const landAt = ctx.time + PHANTOM.appearTell + PHANTOM.leapTime;
    // S3: the slash slot first (the squad's and, an ambusher, the shared one), then the token — a rejected attempt never
    // keeps a token
    if (!this.strikeAllowed(landAt)) {
      this.releaseStrikeWindow();
      this.releaseMelee();
      return;
    }
    // (a battle: the last question; refused it holds nothing and keeps its attack)
    if (!this.turnOnFoot(ctx)) {
      this.releaseStrikeWindow();
      return;
    }
    if (!this.holdsMelee) {
      if (!sq.requestMelee(this.id)) {
        this.releaseStrikeWindow();
        return;
      }
      this.holdsMelee = true;
    }
    this.commitStrike(landAt);
    sq.leaveRing(this.id);
    this.role = 'sequence';
    this.ground = true;
    this.roomReply = false;
    this.seq = 'tell';
    this.seqT = 0;
    this.seqFrom = { ...this.pos };
    this.appearAt = { ...this.pos };
    if (this.roomPair) this.roomMark = { at: { ...this.pos }, until: ctx.time + PHANTOM.appearTell + PHANTOM.leapTime };
    this.presence = 1;
    this.hitOnce = new HitOnce();
    this.wantYaw = yawToward(this.pos, target);
    if (this.squad) FOUGHT_AT.set(this.squad, ctx.time);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'leap', duration: PHANTOM.appearTell + PHANTOM.leapTime });
    this.takeTurn(ctx, target);
    if (this.hunter) {
      this.hc?.stampTell(this, ctx.time, counter);
      this.countered = counter;
      this.huntEnd = null;
      this.huntTellBroken = !!this.hc && (this.hc.truceBroken(ctx.time) || !this.hc.sheltered(ctx.player ?? null, ctx.time)); // (R2: its tell opened while he was unsheltered — or the truce broken — plays out)
      this.huntCommitAim(ctx);
        this.huntPublishAim(ctx, target); // (`strikeAim` from the step its mark opens)
    }
    this.noteStrike(ctx); // (its tell is published: the strike has started)
    this.stampStart(ctx);
  }

  /**
   * One phantom per squad sequences at a time, except for a room with paired blades. The strike's slash spacing is
   * the squad's slash-landing reservation (enemies v2.1 Squad.canSlash / reserveSlash), taken when the tell starts
   * (reserveStrike).
   */
  private claimStrikeWindow(ctx: SimContext): boolean {
    void ctx;
    if (!this.lockFree()) return false;
    this.holdsStrike = true;
    if (!this.roomPair) claimTeleportLock(this.squad!, this.id);
    return true;
  }

  /**
   * THE strike-spacing hook (one function): may the strike land at `landAt`, and if so reserve it with the squad so no
   * other member's slash lands within TACTICS.slashSpacing of it (and it of theirs).
   */
  private reserveStrike(landAt: number): boolean {
    if (!this.strikeAllowed(landAt)) return false;
    this.commitStrike(landAt);
    return true;
  }
  /** May a strike of its land at `landAt`: the squad's spacing and intervals — and, for an ambusher, the spacing shared
   *  ACROSS ambush groups (two awake only when his hit woke the second). EVERY strike path checks here: the portal
   *  (reserveStrike) and the ground-leap fallback. */
  private strikeAllowed(landAt: number): boolean {
    const sq = this.squad!;
    if (!sq.canSlash(this.id, landAt) || !intervalAllows(sq, this.id, landAt)) return false;
    const shared = this.ambush && this.world ? AMBUSH_SLASHES.get(this.world) : undefined;
    if (shared) for (const [id, t] of shared) if (id !== this.id && Math.abs(t - landAt) < PHANTOM_AI.strikeSpacing - 1e-9) return false;
    return true;
  }
  /** Reserves the landing with the squad, and (an ambusher) in the shared record. */
  private commitStrike(landAt: number): void {
    if (this.ambush && this.world) {
      const shared = AMBUSH_SLASHES.get(this.world) ?? new Map<number, number>();
      shared.set(this.id, landAt);
      AMBUSH_SLASHES.set(this.world, shared);
    }
    this.squad!.reserveSlash(this.id, landAt);
  }

  private releaseStrikeWindow(): void {
    const sq = this.squad;
    this.holdsStrike = false;
    if (this.world) AMBUSH_SLASHES.get(this.world)?.delete(this.id);
    if (!sq) return;
    sq.cancelSlash(this.id);
    releaseTeleportLock(sq, this.id);
  }

  private releaseMelee(): void {
    if (!this.holdsMelee) return;
    this.holdsMelee = false;
    this.squad?.releaseMelee(this.id);
  }

  private releaseSquad(): void {
    this.releaseStrikeWindow();
    this.releaseMelee();
    this.squad?.release(this.id);
  }

  private startVanish(ctx: SimContext, to: Vec3): void {
    this.strikeNoticed = this.noticed(ctx) || this.knowsHim(ctx);
    this.stampStart(ctx);
    this.squad!.leaveRing(this.id);
    this.role = 'sequence';
    this.seq = 'vanish';
    this.seqT = 0;
    this.seqFrom = { ...this.pos };
    this.appearAt = { ...to };
    this.hitOnce = new HitOnce();
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...to }, duration: PHANTOM.vanishTime });
  }

  private runSequence(ctx: SimContext): void {
    const dt = ctx.dt;
    this.seqT += dt;
    let target = this.perceivedTarget(ctx);
    if (this.edgeWorld) {
      if (this.seq === 'tell' && !this.returnPlain) target = this.warnedAt(ctx, target);
      // (nothing goes on to a warning once he is beyond the edge, or it stands by: it is back at once; one still to rise stays out of sight,
      //  a court's withdrawn one keeps its own rules)
      else if ((this.seq === 'vanish' || this.seq === 'gone') && !this.waitingClose && !this.returnFort && !(this.returnPlain && this.stretch) && !this.mayBegin(ctx)) {
        if (this.rising) return void (this.seqT = Math.min(this.seqT, PHANTOM.unseenTime));
        if (!(this.courtBox && this.perchWait)) return this.cancelSequence(ctx, 'lost');
      }
    }
    switch (this.seq) {
      case 'vanish': {
        this.presence = clamp(1 - this.seqT / PHANTOM.vanishTime, 0, 1);
        if (this.seqT >= PHANTOM.vanishTime - 1e-9) {
          this.presence = 0;
          this.seq = 'gone';
          this.seqT = 0;
        }
        break;
      }
      case 'gone': {
        this.presence = 0;
        if (this.seqT < PHANTOM.unseenTime - 1e-9) break;
        // (an escort held by the no-free-kills rule whose boss's close becomes pending: the door line's wait governs it —
        //  the same gone, then the door line's return inside the sealed court)
        const pendingFort = this.perchWait ? this.doorFortNow(ctx) : null;
        if (pendingFort) {
          this.perchWait = false;
          this.waitingClose = true;
          this.waitFort = pendingFort;
          this.waits++;
          this.returnTries = 0;
        }
        if (this.cueOwed) this.cueReturn(ctx); // (a blind return, chosen on the step before)
        if (this.areaAway) {
          // (`pursueArea`) sent away by his hit from outside: away until he is inside again, then a hold as any
          if (ctx.player?.alive() && !this.inArea(ctx.player.pos)) break;
          this.areaAway = false;
          this.perchRetryAt = ctx.time;
        }
        if (this.perchWait && !this.waitingClose && this.huntShadow) break; // (THE HUNT) a shadow: no search of its own
        if (this.perchWait && !this.waitingClose) {
          // (no free kills) holding, gone: he died or left its leash → the ordinary abort (home, re-arm); else an ORDINARY
          // appear search on the fallback cadence — a chosen point is its return by the normal marked arrival
          const ply = ctx.player && ctx.player.alive() ? ctx.player : null;
          const him = ply ? { ...ply.pos } : null; // (where he is: it holds for him, as the door line's return does)
          if (this.courtBox) this.pos = { ...this.post }; // (no body anywhere: its place in its court)
          if (this.courtBox && ply && !this.nearHome(him!)) break; // (outside its box: away until he is back, or its group lets go)
          if (!ply || !him || (!this.hunter && !this.nearHome(him))) {
            this.perchWait = false;
            this.abortSequence(ctx);
            break;
          }
          const postDue = !!this.courtBox && ctx.time >= this.postAt - 1e-9; // (then one last search, now)
          if (this.courtBox && !postDue && ctx.time < this.withdrawnAt + PHANTOM_AI.withdrawnMin - 1e-9) break;
          if (ctx.time < this.perchRetryAt - 1e-9 && !postDue) break;
          if (this.governed && !this.courtBox && !this.noticed(ctx) && !this.knowsHim(ctx)) {
            // (nobody has noticed him: no strike is decided on where he is; it stays out of sight and asks again. A court's white comes
            // back by its court's own clock, noticed or not)
            this.perchRetryAt = ctx.time + PHANTOM_AI.fallbackRetry;
            WHITE_ARRIVAL.kept.lost++;
            break;
          }
          if (!takeSearch(ctx, this.id, this.barsWay(ctx), this.battleTicket(ctx))) break;
          this.strikeNoticed = true;
          this.perchRetryAt = ctx.time + PHANTOM_AI.fallbackRetry;
          this.searches++;
          // (a court's white: never where a mate has announced its own return, or it would announce one that cannot open)
          const ground = this.placeFilter(him);
          const taken = this.courtBox ? this.livingMembers(ctx).filter((m) => m !== this && m.appearAt && m.seq !== 'none').map((m) => m.appearAt!) : [];
          const blind = this.blindDue(ctx);
          const bar = this.barsWay(ctx) ? this.barPoint(ctx, ply, PHANTOM.appearTell + PHANTOM.leapTime) : null;
          // (a hunter's held search: its tell opens as soon as its slot allows — the lead is the tell and the leap)
          const r = this.hunter
            ? this.huntSearch(ctx, ply, him, PHANTOM.appearTell + PHANTOM.leapTime)
            : (bar && this.barSearch(ctx, ply, bar)) || this.placeSearch(ctx, ply, him, this.id * 1000 + this.searchCount++, taken.length ? (q) => ground(q) && taken.every((c) => distXZ(q, c) >= 2 * R + 0.5) : ground, blind);
          this.noteSearch(ctx, !!r.chosen); // (a held search IS a completed appear-point search: the pursuit's rule (d))
          this.lastSearch = r;
          // (it holds FOR HIM — searching from where he is): its knowledge of him is where he is, so its return's mark,
          // tell and leap judge the strike against him (not the stale spot it lost him at)
          this.know(him, ply.vel, ctx.time);
          target = him; // (Sol, #429 r4) and this tick's tell (its portal or its plain return) is judged against him, now
          // (withdrawnMax over and a return of its own already cancelled: its post, not one more place that may fail as well)
          if (!r.chosen || (postDue && this.refused > 0)) {
            // (Sol, #429) no portal point — but a GROUND strike exists from where it holds (the spot it vanished from: from
            // there, or the leap from where its approach stops — the predicates its phase-out clock judged by): it
            // comes back there by a MARKED, NON-ATTACK return (the door line's plain return: the mark, no tell, no strike),
            // and its ordinary ground strike follows with its own full tell — a held member always returns once any
            // strike exists. (Never an unmarked restore: a held spot no longer standable keeps it holding.)
            if (!this.courtBox && (this.groundStrikeExists(ctx, him) || this.approachLeapExists(ctx, him)) && this.spotOk(ctx, this.pos) && !this.huntQuietAt(this.pos) && this.inArea(this.pos)) {
              this.perchWait = false;
              this.perchReturn = true;
              this.returnPlain = true;
              this.appearAt = { ...this.pos };
              this.seqT = PHANTOM.unseenTime;
            } else if (postDue) {
              // (a court's white: withdrawnMax without a place: back at its post by the same plain marked return, its cue first)
              this.postAt = ctx.time + PHANTOM_AI.withdrawnMin; // (nothing free now, or called off at its portal: tried again then)
              const at = this.postReturn(ctx, him);
              if (at) {
                this.footReturn = true;
                if (this.returnStep === 'last' || COURT_RETURN.mend) this.health.hp = this.health.max; // (he can aim at it before it comes: a hit at each return must not add up)
                this.perchWait = false;
                this.perchReturn = true;
                this.returnPlain = true;
                this.appearAt = at;
                this.seqT = PHANTOM.unseenTime;
                this.blindRise = this.courtSees && !arrivalStays(ctx, ply, at);
                if (this.blindRise) (this.cueOwed = true), (this.cueUntil = Infinity); // (the view says so first)
                else this.cueReturn(ctx);
              }
            }
            break;
          }
          this.perchWait = false;
          this.perchReturn = true;
          this.returnPlain = false;
          this.appearAt = { ...r.chosen.pos };
          this.seqT = PHANTOM.unseenTime; // (its slot wait starts now)
          this.blindStrike = blind && this.placedBlind;
          if (this.blindStrike && !this.courtBox) break; // (`pursueArea`: the view says so first, its portal opens on the next step; a pursuit has no cue)
          if (this.blindStrike) (this.cueOwed = true), (this.cueUntil = Infinity); // (the view says so first: its cue plays on the next step)
          else if (this.courtBox) this.cueReturn(ctx);
        }
        if (this.courtBox && this.perchReturn && ctx.time < this.cueUntil - 1e-9) {
          this.seqT = PHANTOM.unseenTime;
          break;
        }
        if (this.waitingClose) {
          // (the door line) waiting out the close: out of sight while it is pending — nothing brings it back early; then
          // its return is an ORDINARY appear: a fresh search inside the court, the full mark, the ordinary distances
          if (this.doorFortNow(ctx)) break;
          if (!this.bossEngaged(ctx)) {
            // the close was ABANDONED (his boss reset / disengaged, he died): the same path as any phantom whose
            // sequence loses its fight — the ordinary abort (teleportCancelled, a valid spot near where it vanished),
            // then its ordinary AI (home, re-arm)
            this.waitingClose = false;
            this.waitFort = null;
            this.abortSequence(ctx);
            break;
          }
          const f = this.waitFort;
          // its boss is fighting him in the court: the squad's group notice (as when the boss engages) — its return is
          // searched around where he is, not where it last saw him before it vanished
          const ply = ctx.player && ctx.player.alive() ? ctx.player : null;
          if (ply && this.bossEngaged(ctx) && this.aware !== 'alert') this.notice(ctx, { ...ply.pos }, 'group');
          const tgt = ply && this.bossEngaged(ctx) ? { ...ply.pos } : target;
          if (f && tgt) {
            if (!this.returnSearch(ctx, f, tgt)) break; // none yet: it waits on (one try a second)
            // (Sol, #429 r2) its return was planned against THIS target: its knowledge is that target, so the tell's
            // check and its leap judge the same one (never a stale group sighting)
            if (ply && tgt !== target) this.know(tgt, ply.vel, ctx.time);
            target = tgt; // (Sol, #429 r3) and this tick's tell is validated against that same target, on the first attempt
            this.waitingClose = false;
            this.waitFort = null;
          } else {
            this.waitingClose = false;
            this.waitFort = null;
            this.abortSequence(ctx); // (no target: the close was abandoned with him gone — the ordinary abort)
            break;
          }
        }
        // a chosen return whose seal no longer holds (his boss reset / disengaged; a new close pending): back to waiting
        if (this.returnFort && (this.doorFortNow(ctx) || !this.bossEngaged(ctx))) {
          this.rewait(ctx, this.returnFort);
          break;
        }
        // a non-attack return needs no slash slot: its mark opens at once
        if (this.returnPlain && (this.returnFort || this.courtBox || this.stretch)) {
          this.startTell(ctx, target);
          break;
        }
        // (a battle) its turn first: until it has it, it stays gone and nothing of its attack is given up (no maxHold); then it strikes at
        // where he is
        if (this.edgeWorld && !this.returnPlain) {
          if (!this.turnWhileGone(ctx)) {
            this.seqT = PHANTOM.unseenTime;
            break;
          }
          if (this.squad?.turn && ctx.player?.alive()) {
            target = { ...ctx.player.pos };
            this.know(target, ctx.player.vel, ctx.time);
          }
        }
        // the strike must land clear of every squad-mate's slash: hold the portal shut until a slot is free
        if (this.huntTellOk(ctx) && this.reserveStrike(ctx.time + PHANTOM.appearTell + PHANTOM.leapTime)) this.startTell(ctx, target);
        // (THE HUNT) a hunter's wait also covers the hunt-wide 2.5 s gap: several strikers vanish together, one tells,
        // the others tell as the gap opens — never a wasted attempt timed out for want of it
        else if (this.seqT >= PHANTOM.unseenTime + PHANTOM_AI.maxHold + (this.hunter ? HUNT.startGap : 0) - 1e-9) {
          if (this.returnFort) this.rewait(ctx, this.returnFort);
          else if (this.perchReturn) this.backToHold(ctx); // (no free kills) no slash slot for its return: back to holding
          else this.restoreSafely(ctx, 'timeout');
        }
        break;
      }
      case 'limbo': {
        this.presence = 0;
        const spot = this.findRestSpot(ctx);
        if (spot) this.materialize(spot);
        break;
      }
      case 'tell': {
        // (Lead e6d60dc9 #3) If displaced beyond the strip mid-warning, abort the warning cleanly (no frozen attack, no hit from outside)
        if (!this.returnPlain && !this.arenaOk(ctx.physics, this.pos)) {
          this.cancelSequence(ctx, 'lost');
          return;
        }
        const next = this.ground ? 1 : clamp(this.seqT / PHANTOM.appearTell, 0, 1);
        // (the door line) an open return mark whose SEAL no longer holds (a reset / disengage; a new close pending) is
        // withdrawn at once — it waits for the new seal (or, with its boss no longer engaged, takes the ordinary abort)
        if (this.returnFort && !this.ground && !this.bodyPresent() && (this.doorFortNow(ctx) || !this.bossEngaged(ctx))) {
          const rec = this.returnMarks[this.returnMarks.length - 1];
          if (rec) rec.cancelled = true;
          // (its open mark is withdrawn NOW, with its event — whether a new close is already pending or its boss has only
          //  disengaged: he may re-engage before the gone handler's abandon path would run)
          emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason: 'blocked' });
          this.rewait(ctx, this.returnFort); // (no boss engaged: the gone handler's abandon path then takes the ordinary abort)
          return;
        }
        // B1: the portal turns PHYSICAL at hittablePresence — revalidate it then (a gate may have closed on it, a body
        // run into it): no longer valid → back near where it vanished
        if (!this.ground && !this.bodyPresent() && next >= PHANTOM.hittablePresence - 1e-9) {
          const rf = this.returnFort;
          if (rf) {
            // (the door line) its return turns physical only inside the court and at the ordinary distance from him; else
            // the mark is withdrawn (teleportCancelled) and it waits again — one try a second, never a restore
            const ply = ctx.player;
            const d = ply ? distXZ(this.pos, ply.pos) : Infinity;
            const rec = this.returnMarks[this.returnMarks.length - 1];
            const ok = d >= PHANTOM.appearDistMin - 1e-6 && this.inCourt(rf, this.pos) && this.spotOk(ctx, this.pos, this.appearFilter(this.seqFrom!));
            if (rec) rec.physDist = d;
            if (!ok) {
              if (rec) rec.cancelled = true;
              emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason: 'blocked' });
              this.rewait(ctx, rf, true);
              return;
            }
          } else if (this.perchReturn) {
            // (no free kills; Sol, #429 r2) its return mark turns physical only where it still may stand; else the mark is
            // withdrawn (teleportCancelled) and it goes back to holding — gone, untargetable — never an unmarked restore
            // (judged AT ITS MARK: a body pushed off its mark — a solid appeared on it — is blocked, never materialized off it)
            const mark = this.appearAt ?? this.pos;
            if (distXZ(this.pos, mark) > 0.05 || !this.spotOk(ctx, mark, this.returnPlain ? undefined : this.appearFilter(this.seqFrom!))) {
              emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason: 'blocked' });
              this.seq = 'gone';
              this.presence = 0;
              this.phaseOut = true;
              this.backToHold(ctx);
              return;
            }
          } else if (!this.spotOk(ctx, this.pos, this.appearFilter(this.seqFrom!))) {
            this.restoreSafely(ctx, 'blocked');
            return;
          }
        }
        this.presence = next;
        if (target) this.wantYaw = yawToward(this.pos, target);
        if (this.seqT >= PHANTOM.appearTell - 1e-9 && this.returnPlain) {
          const onFoot = this.footReturn; // (withdrawnMax's return alone: its group's first rise comes this way too, and is not one)
          this.footReturn = false;
          // (the door line) a non-attack return: it stands there, fully present — no leap, no strike
          this.returnPlain = false;
          this.returnFort = null;
          this.presence = 1;
          this.endSequence(ctx);
          if (this.stretch && !this.stretch.stretched(ctx.time) && !(ctx.player?.alive() && this.nearHome(ctx.player.pos))) {
            // Do not chase the last sighting back down the cliff.
            this.becomeUnaware(ctx);
          }
          if (onFoot) (this.closeLeft = COURT_RETURN.close), (this.untilVanish = 0), (this.holding = COURT_RETURN.hold); // (no wait: its strike has its own full tell)
          break;
        }
        this.huntPublishAim(ctx, target); // (THE HUNT: `strikeAim`) where its cut would land if it launched now
        if (this.seqT >= PHANTOM.appearTell - 1e-9) {
          // S1: re-check the PERCEIVED target right before launching: gone, or beyond its leash → cancelled
          if (!target || !this.inReach(target)) {
            this.cancelSequence(ctx, 'lost');
            return;
          }
          this.startLeap(ctx, target);
        }
        break;
      }
      case 'leap': {
        this.leapStep(ctx);
        if (this.hunter && HUNT_AIM.publish && this.leapTo) this.huntAimView = { pos: this.leapStopped ? { ...this.pos } : { ...this.leapTo }, yaw: this.yaw, t: ctx.time };
        if (this.seqT >= PHANTOM.leapTime - 1e-9) {
          // the announced strike time is kept; only an unsafe spot (a hazard under it) cancels the strike
          if (this.hunter && this.hc?.heIsInQuiet() && this.huntQuietAt(this.pos)) {
            // (QUIET PLACES: his body stopped the leap in there on this very step: no cut)
            this.landBlocked = false;
            ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...this.pos }, reason: 'landing-blocked' });
          } else if (this.landBlocked) {
            // (its landing was taken after launch: no strike from that pose — the warning is settled as cancelled)
            this.landBlocked = false;
            ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...this.pos }, reason: 'landing-blocked' });
          } else if (!hazardAt(ctx.physics, this.pos) && !bodyInHazard(ctx, this.pos)) {
            const cuts = !this.noLand;
            if (this.hunter && cuts && HUNT_AIM.publish) this.huntAimView = { pos: { ...this.pos }, yaw: this.yaw, t: ctx.time }; // (on the cut's step: exactly where it cuts)
            this.strike(ctx);
            if (this.hunter && cuts) {
              this.huntEnd = 'cut';
              this.huntCutStepT = ctx.time;
            }
          }
          if (this.hunter && this.huntEnd === null) this.huntEnd = 'other'; // (no cut executes — a blocked landing, a hazard, no line)
          this.vel = { x: 0, y: Math.min(0, this.vel.y), z: 0 };
          this.seq = 'recover';
          this.roomReply = !!this.room && !this.ground;
          this.seqT = 0;
          this.huntCutAt = ctx.time; // (THE HUNT) its cut resolved: it stands its full recovery before it may phase
        }
        break;
      }
      case 'recover': {
        if (this.room && this.grounded && this.seqT >= 0.30 - 1e-9) {
          this.endSequence(ctx);
          break;
        }
        // the recovery counts on the ground: a strike that ended above it first falls (gravity) and lands. It waits only
        // while it is actually FALLING — one supported on an edge (a run face's top) that the physics does not call
        // grounded is not falling and recovers (the forest bench: frozen in 'recover' for 55 s on run face #11's top)
        // (that edge rule applies to an actively PURSUING phantom only — every other phantom keeps the ground rule as before)
        if (!this.grounded && (!this.pursuingNow || this.vel.y < -0.05)) this.seqT = 0;
        // (`pursueArea`: the punish window is for one who stays: he has run past it with the find, and nobody is there to use it)
        if (this.seqT >= (this.hunter ? HUNT.recover : PHANTOM.recover) - 1e-9 || (this.seqT >= PHANTOM_AI.areaRunRecover - 1e-9 && this.ranPast(ctx))) this.endSequence(ctx);
        break;
      }
      case 'none':
        break;
    }
  }

  private startTell(ctx: SimContext, target: Vec3 | null): void {
    // the chosen point must still be PHYSICALLY valid (a body walked into it, a gate closed, …): else search again from
    // here. (A player who turned toward it meanwhile earned the warning: the view is not re-checked.)
    let at = this.appearAt!;
    const p = ctx.player;
    const rf = this.returnFort;
    // (`pursueArea`, its find taken) where he will be when this strike's cut falls: its place is led by the way he runs NOW
    const bar = p && !rf && !this.returnPlain && this.barsWay(ctx) ? this.barPoint(ctx, p, PHANTOM.appearTell + PHANTOM.leapTime) : null;
    // (THE HUNT) a LED arrival's mark opens where its cut will fall FROM NOW (a slot or gap wait since its search would
    // otherwise leave it behind him — the reviewer's later marks): the led point for the tell and the leap; none legal
    // (he slowed below the lead speed; beyond the bounds, in a glade) → the chosen point, as any mark. An UNLED arrival
    // keeps its ordinary mark (a sprinter may outrun it, as on main).
    if (this.hunter && this.huntLed && p && p.alive() && !this.returnPlain) {
      const re = this.huntLeadMark(ctx, p, PHANTOM.appearTell + PHANTOM.leapTime);
      if (re?.chosen) at = re.chosen.pos;
    }
    // (WHITE_ARRIVAL: on; the Mechanics Lead) WHETHER it strikes is what its hunt has NOTICED: no strike opens if, when it was decided,
    // no member saw or heard him or had within NOTICED_WITHIN (one out of notice never gets an arrival that knows where he is): the
    // ordinary abort. WHERE it appears is the truth: its place is chosen again, once, round where he really is and by what his camera
    // shows (since it vanished he has turned, or walked past the first choice), never moved after. No search left this step: it waits
    // for one. Nothing valid in view: no strike, for any of them (the Lead: silent only where he sees it come; its warnings are not
    // drawn, `arrivesInView`). A court's white is not asked whether he was noticed (its court has its own clocks), and one RETURNING keeps
    // the place its cue played at: the court's own check below. A blind strike comes to neither: it is warned of.
    // Even with painted warnings on, a live maze camera must see the opening. Keep the renderer switch independent.
    const huntCamera = this.hunter && (ctx.input.aspect ?? 0) > 0;
    if ((this.arrivesInView || huntCamera) && p && p.alive() && !rf && !this.returnPlain && !(this.courtBox && this.perchReturn)) {
      if (this.arrivesInView && !this.courtBox && !this.strikeNoticed) {
        WHITE_ARRIVAL.kept.lost++;
        if (this.perchReturn) this.backToHold(ctx);
        else this.abortSequence(ctx);
        return;
      }
      target = { ...p.pos };
      // (a LED place, ahead of a runner: kept if it is in view now — he is on his way to it; he has turned: chosen again as any)
      const led = this.hunter && this.huntLed;
      if (!led || arrivalRank(ctx, p, at) === null) {
        if (!takeSearch(ctx, this.id, this.barsWay(ctx), this.battleTicket(ctx))) {
          WHITE_ARRIVAL.kept.waited++;
          this.squad?.cancelSlash(this.id); // (S4, as below: stay gone, the reservation released and tried again; maxHold bounds it)
          return;
        }
        const v = (bar && this.barSearch(ctx, p, bar)) || searchInFrame(ctx, this, p, { ...p.pos }, this.placeFilter(p.pos), !!this.room);
        if (v?.chosen) {
          at = v.chosen.pos;
          this.huntLed = false;
        } else {
          WHITE_ARRIVAL.kept.noSpot++;
          if (this.hunter) {
            // (nothing in view: no strike; it paces as a shadow and asks again after fallbackRetry)
            this.phaseOut = true;
            this.backToHold(ctx);
            return;
          }
          if (this.courtBox) {
            // (a court's: it stays away and asks again after fallbackRetry — put back on its feet it would stand in his line)
            if (!this.withdrawn()) (this.postAt = ctx.time + PHANTOM_AI.withdrawnMax), (this.refused = 0);
            this.releaseStrikeWindow();
            this.phaseOut = true;
            this.backToHold(ctx, true);
            return;
          }
          if (this.areaSees) {
            // (`pursueArea`: a pursuer in its area stays out of sight and asks again after fallbackRetry, until its clock lets it come from anywhere)
            if (!this.perchReturn) this.refused = 0;
            this.releaseStrikeWindow();
            this.phaseOut = true;
            this.backToHold(ctx);
            return;
          }
          this.abortSequence(ctx); // (a road's white: called off as any strike whose point is gone; it tries again)
          return;
        }
      }
    }
    // (a court's white, back from its withdrawal to strike: judged HERE, as its portal would open, against where he is NOW — its footing
    // below, and the strike's line and height — so stepping up out of reach at its cue leaves it withdrawn; a fresh cue is due for
    // the next try. Farther off is a dodge, as for any mark. The return to its post strikes nobody: its footing alone)
    if (this.courtBox && this.perchReturn && !rf) {
      if (!p || !p.alive() || !this.nearHome(p.pos) || (this.returnPlain && !this.postOk(ctx, at, p.pos))) {
        this.backToHold(ctx);
        return;
      }
      // (…its return on foot: he has turned away since its cue: it opens all the same, on the next step, no longer silent)
      if (this.arrivesInView && this.returnPlain && arrivalRank(ctx, p, at) === null) {
        this.blindRise = true;
        this.seqT = PHANTOM.unseenTime;
        return;
      }
      // (WHITE_ARRIVAL.courts: he has turned away from the place its cue announced: no silent strike behind him, it asks again)
      if (this.arrivesInView && !this.returnPlain && arrivalRank(ctx, p, at) === null) {
        WHITE_ARRIVAL.kept.noSpot++;
        this.backToHold(ctx, true);
        return;
      }
      target = { ...p.pos };
      this.know(target, p.vel, ctx.time);
    }
    // THE TELL GATE (the Mechanics Lead's rule, replacing #429 r1's re-plan): at the mark, against his position then, a tell
    // opens only where the strike's LINE and HEIGHT exist from the leap's own final landing (a solid came between; he
    // climbed: settled ONCE, no tell, no swing). RANGE lost by his own movement is a dodge: the mark, the full tell, the
    // swing at the marked ground — as on main. No re-plan.
    // (a place led ahead of a runner is judged against where he will be: it is the nearer of the two)
    const cutAt = (q: Vec3, him: Vec3) => (bar && distXZ(q, bar) < distXZ(q, him) ? bar : him);
    const structure = (q: Vec3) => this.returnPlain || !target || (this.leapLineAndHeight(ctx, q, cutAt(q, target), this.seqFrom ?? q) && !this.huntLandsInGlade(ctx, q, target));
    if (this.returnPlain && !rf) {
      // (no free kills) its plain return to its held spot: still standable, else back to holding (no strike to check)
      if (!this.spotOk(ctx, at, this.stretch ? this.appearFilter() : undefined)) {
        if (this.stretch) return this.restoreSafely(ctx, 'blocked');
        this.backToHold(ctx);
        return;
      }
    } else if (rf) {
      // (the door line) its return: revalidated as chosen (inside the court, from the court's side); else it waits again
      const okR = this.spotOk(ctx, at, this.appearFilter(this.seqFrom!)) && this.inCourt(rf, at) && (!p || distXZ(at, p.pos) >= PHANTOM.appearDistMin - 1e-6) && structure(at);
      if (!okR) {
        this.rewait(ctx, rf, true);
        return;
      }
      this.returnMarks.push({ pos: { ...at }, markDist: p ? distXZ(at, p.pos) : Infinity, physDist: null, inCourt: this.inCourt(rf, at), cancelled: false });
    } else if (this.courtBox && this.perchReturn && !this.spotOk(ctx, at, this.appearFilter())) {
      this.backToHold(ctx); // (a withdrawn white's return: where its cue played or nowhere — away again, at least withdrawnMin)
      return;
    } else if (!this.spotOk(ctx, at, this.appearFilter())) {
      if (p && target && !takeSearch(ctx, this.id, this.barsWay(ctx), this.battleTicket(ctx))) {
        // S4: no search allowance this step — stay gone (the reservation is released and retried; maxHold bounds it)
        this.squad?.cancelSlash(this.id);
        return;
      }
      if (p && target) this.searches++;
      // (its portal opens on this step: too late to become a blind strike, only one that is already may use any place)
      const again = p && target ? this.placeSearch(ctx, p, target, this.id * 1000 + this.searchCount++, this.placeFilter(target), this.blindStrike) : null;
      if (again) {
        this.lastSearch = again;
        this.noteSearch(ctx, !!again.chosen); // (pursuit) a completed re-search counts for the no-ground clock
      }
      if (!again?.chosen) {
        if (this.perchReturn) this.backToHold(ctx); // (no free kills) its return: back to holding, never an unmarked restore
        else this.restoreSafely(ctx, 'blocked'); // nowhere to appear: back near where it vanished, no strike
        return;
      }
      at = again.chosen.pos;
    }
    // He may have run up to a led place while the hunter waited for a slot, then stopped. Judge the final
    // portal against his feet now, before spending a wave start or publishing a mark. Retry as for no place.
    if (this.hunter && p && !this.returnPlain && (distXZ(at, p.pos) < HUNT.closeRing[0] - 1e-6 || (huntCamera && !this.shownAt(ctx, p, at)))) {
      this.phaseOut = true;
      this.backToHold(ctx);
      return;
    }
    // (the tell gate; the replacement portal is judged like the first) no line or no height at the mark: settled once —
    // its return back to holding; an ordinary attack restored, its warning never lit ('landing-blocked')
    if (!rf && !structure(at)) {
      if (this.perchReturn) this.backToHold(ctx);
      else this.restoreSafely(ctx, 'landing-blocked');
      return;
    }
    // The player may have run round the inside corner while the shared turn was busy.
    if (this.room && (!p || !this.roomSpot(ctx, p, at))) {
      this.releaseStrikeWindow();
      this.placeAgain = ctx.time;
      this.seqT = PHANTOM.unseenTime;
      return;
    }
    this.appearAt = { ...at };
    this.lastPortal = { ...at };
    if (this.roomPair) this.roomMark = { at: this.lastPortal, until: ctx.time + PHANTOM.appearTell + PHANTOM.leapTime };
    this.pos = { ...at };
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = true;
    if (target) this.yaw = this.wantYaw = yawToward(this.pos, target);
    this.seq = 'tell';
    this.seqT = 0;
    this.presence = 0;
    this.phaseOut = false; // (back: targetable again from its mark)
    ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.seqFrom! }, to: { ...at }, duration: PHANTOM.appearTell });
    if (this.hunter) {
      this.huntDrawn = null; // (a drawn shadow's flag clears when its marked arrival opens)
      this.huntShadow = false;
    }
    if (!this.returnPlain) {
      if (this.squad) FOUGHT_AT.set(this.squad, ctx.time);
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...at }, kind: 'leap', duration: PHANTOM.appearTell + PHANTOM.leapTime });
      this.takeTurn(ctx, target);
      if (p) {
        WHITE_ARRIVAL.marks++; // (a count for the bench: no state, no event)
        const rank = arrivalRank(ctx, p, at), seen = rank !== null;
        const stays = arrivalStays(ctx, p, at);
        if (seen && !stays) WHITE_ARRIVAL.kept.leaves++;
        if (seen) WHITE_ARRIVAL.onScreen++;
        else if (this.governed) WHITE_ARRIVAL.fallbacks++; // (a court's blind strikes)
        WHITE_ARRIVAL.strikes.set(this.id, { time: ctx.time, inView: seen, rank, tier: groundTier(ctx, at.x, at.z), led: this.hunter && this.huntLed, stays });
      }
      if (this.hunter) {
        this.hc?.stampTell(this, ctx.time);
        this.countered = false;
        this.huntEnd = null;
        this.huntTellBroken = !!this.hc && (this.hc.truceBroken(ctx.time) || !this.hc.sheltered(ctx.player ?? null, ctx.time)); // (R2: its tell opened while he was unsheltered — or the truce broken — plays out)
        this.huntCommitAim(ctx);
        this.huntPublishAim(ctx, target); // (`strikeAim` from the step its mark opens)
      }
      this.noteStrike(ctx); // (its tell is published: the strike has started)
    }
  }

  private startLeap(ctx: SimContext, target: Vec3 | null): void {
    this.returnFort = null;
    this.presence = 1;
    this.seq = 'leap';
    this.seqT = 0;
    this.leapFrom = { ...this.pos };
    this.leapStopped = false;
    this.landBlocked = false;
    this.noLand = false;
    this.grounded = false;
    // at the PERCEIVED player; never further than leapSpeedMax × leapTime. The FINAL path runs the same checks as the
    // appear search (swept body, hazards, landing standable / safe / in bounds); else shortened along the line, sampling
    // the ground under each shortened point; else it strikes from where it stands.
    const p = ctx.player;
    const exclude: Actor[] = p ? [this, p] : [this];
    // (pursuit) at a FAST-MOVING player the leap aims where he will be when it lands (his velocity × the leap time): a
    // player who runs on into it is struck; one who stops, turns or rolls clears it (its mark and tell unchanged)
    if (target) target = this.leapTargetFor(ctx, target);
    this.huntAim = null;
    const to = target ? this.finalLanding(ctx, this.pos, target, exclude, this.seqFrom ?? this.pos) : { ...this.pos };
    this.leapTo = to;
    if (target) this.yaw = this.wantYaw = yawToward(this.pos, target);
    // (the tell gate, at launch) no LINE or no HEIGHT from the final landing (he stepped behind a top's edge; a solid came
    // between): no swing — its warning settled as cancelled. A DISTANCE shortfall (he ran on) swings at the marked ground,
    // as on main.
    if (target && !strikeLineAndHeight(ctx, to, target)) this.noLand = true;
  }
  /** (THE HUNT: `strikeAim`, view only) the cut pose its leap would use if launched this step — the launch's own
   *  computation (leapTargetFor → finalLanding; the yaw from here to that target), no state changed. None for a
   *  plain return (no cut). */
  private huntPublishAim(ctx: SimContext, target: Vec3 | null): void {
    if (!this.hunter || !HUNT_AIM.publish) return;
    if (!target || this.returnPlain) return;
    const tt = this.leapTargetFor(ctx, target), pl = ctx.player;
    this.huntAimView = { pos: this.finalLanding(ctx, this.pos, tt, pl ? [this, pl] : [this], this.seqFrom ?? this.pos), yaw: yawToward(this.pos, tt), t: ctx.time };
  }
  /** The leap's aim at a perceived `target`: (pursuit) at a FAST-MOVING player, where he will be when it lands (his velocity
   *  × the leap time): a player who runs on into it is struck; one who stops, turns or rolls clears it (its mark and tell
   *  unchanged); (THE HUNT: the LED CUT) committed at its mark: where he would be had he kept that velocity. Pure. */
  private leapTargetFor(ctx: SimContext, target: Vec3): Vec3 {
    const p = ctx.player;
    let t = target;
    if (p && p.alive() && this.pursuingNow && Math.hypot(p.vel.x, p.vel.z) >= PHANTOM_AI.leadMinSpeed)
      t = { x: t.x + p.vel.x * PHANTOM.leapTime, y: t.y, z: t.z + p.vel.z * PHANTOM.leapTime };
    // (`barsWay`) round the bend with him, not straight on: the point its place was chosen for (a leap straight on met what stands at the bend,
    // and ended 1.5 m from its portal). He turns off, stops or rolls: he clears it, as ever
    const bar = p && this.barsWay(ctx) ? this.barPoint(ctx, p, PHANTOM.leapTime) : null;
    if (bar) t = { x: bar.x, y: t.y, z: bar.z };
    if (this.hunter && this.huntAim) t = { x: this.huntAim.x, y: t.y, z: this.huntAim.z };
    return t;
  }
  /** THE LEAP's FINAL LANDING from `from` at `target` — the one the real leap takes and every "does a strike exist" probe
   *  judges (the boss reviewer's read: the probes judged the unshortened landing, the leap a shortened one): at the
   *  landing, never further than leapSpeedMax × leapTime; the final path runs the appear search's checks (swept body,
   *  hazards, landing standable / safe / in bounds); else shortened along the line, sampling the ground under each
   *  shortened point; else where it stands. */
  private finalLanding(ctx: SimContext, from: Vec3, target: Vec3, exclude: readonly Actor[], filterFrom: Vec3 = from): Vec3 {
    let to = landingFor(ctx, from, target);
    const max = PHANTOM.leapSpeedMax * PHANTOM.leapTime;
    const d = dist3(from, to);
    if (d > max) {
      const g = groundAtLanding(ctx, from.x + ((to.x - from.x) * max) / d, from.z + ((to.z - from.z) * max) / d, Math.max(from.y, to.y) + 0.5);
      to = g ?? { ...from };
    }
    const filter = this.appearFilter(filterFrom), area = this.area;
    // (`pursueArea`: its way there inside the boxes too; a battle: never across its edge)
    const within = (q: Vec3) => filter(q) && !this.leavesSide(from, q) && (!area || lineLeaves(area, from, q) === null);
    let ok = leapClear(ctx, from, to, exclude) && within(to);
    for (let k = 0; k < 10 && !ok; k++) {
      const g = groundAtLanding(ctx, from.x + (to.x - from.x) * 0.8, from.z + (to.z - from.z) * 0.8, Math.max(from.y, to.y) + 0.5);
      if (!g) break;
      to = g;
      ok = leapClear(ctx, from, to, exclude) && within(to);
    }
    return ok ? to : { ...from };
  }
  /** Would a ground leap from `from` at `target` land a cut that LANDS — judged at the leap's own final landing? */
  private leapLands(ctx: SimContext, from: Vec3, target: Vec3, filterFrom: Vec3 = from): boolean {
    const p = ctx.player;
    const to = this.finalLanding(ctx, from, target, p ? [this, p] : [this], filterFrom);
    return strikeReaches(ctx, to, target, from);
  }
  /** THE TELL GATE (the Mechanics Lead's rule): from the leap's own final landing at `target`, the strike's LINE and
   *  HEIGHT exist (strikeLineAndHeight) — its reach is not asked: range lost by his own movement is a dodge (main's
   *  whiff), never a cancellation or a re-plan. */
  private leapLineAndHeight(ctx: SimContext, from: Vec3, target: Vec3, filterFrom: Vec3 = from): boolean {
    const p = ctx.player;
    return strikeLineAndHeight(ctx, this.finalLanding(ctx, from, target, p ? [this, p] : [this], filterFrom), target);
  }
  /** (tops) this leap's cut cannot land (startLeap's verdict): no swing at its end. */
  private noLand = false;


  /**
   * One swept step along the arc: stops at the first sample that is not free of solids / terrain, would touch a body
   * (cylinder contact; a rolling player passes) or would put the body in a kill volume / deep water. Once stopped it
   * brakes and falls (gravity) for the rest of the leap.
   */
  private leapStep(ctx: SimContext): void {
    if (this.leapStopped || !this.leapFrom || !this.leapTo) return;
    const t = clamp(this.seqT / PHANTOM.leapTime, 0, 1);
    const next = leapPoint(this.leapFrom, this.leapTo, t);
    const from = { ...this.pos };
    const passed: Vec3[] = [from];
    // (the same sub-steps the leap planner sweeps: appear.ts leapSubsteps / leapSweep)
    for (const s of leapSubsteps(from, next)) {
      // (the same body rule as the leap planner's: solids swept continuously along the sub-step and unlifted at its end,
      //  walkable terrain ridden — the plan and the leap agree)
      const prev = this.pos;
      const fromRest = prev.x === this.leapFrom.x && prev.y === this.leapFrom.y && prev.z === this.leapFrom.z;
      if (this.barredStep(ctx, prev, s) || !sweptSolidsFree(ctx, prev, s, fromRest) || !leapBodyFree(ctx, s, [this], false) || bodyInHazard(ctx, s) || leapBodyContact(ctx, s, [this], prev, fromRest)) {
        this.leapStopped = true;
        this.vel = { x: 0, y: 0, z: 0 };
        return;
      }
      this.pos = s;
      passed.push(s);
    }
    // AT THE LANDING, before the strike: the SAME full landing-pose check the planner ran (a ward or gate rising, a kerb
    // or a body arriving under the landing during the leap). Failed: the leap ends at the latest of this tick's poses that
    // is free, and no strike is made (leapCase: the warning settled as cancelled).
    if (t >= 1 - 1e-9 && !landingPoseFree(ctx, this.pos, [this])) {
      let back = from;
      for (let i = passed.length - 2; i >= 0; i--) if (landingPoseFree(ctx, passed[i], [this])) { back = passed[i]; break; }
      this.pos = { ...back };
      this.leapStopped = true;
      this.landBlocked = true;
      this.vel = { x: 0, y: 0, z: 0 };
      return;
    }
    this.vel = { x: (next.x - from.x) / ctx.dt, y: (next.y - from.y) / ctx.dt, z: (next.z - from.z) / ctx.dt };
  }

  private strikeWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    return { ...facingWedge(c, this.yaw, PHANTOM.strikeRadius, PHANTOM.strikeArcDeg, 0), yMin: c.y - PHANTOM.strikeHalfHeight, yMax: c.y + PHANTOM.strikeHalfHeight };
  }

  private strike(ctx: SimContext): void {
    if (this.noLand) {
      // (tops) no swing for a cut that cannot land: its warning settles as cancelled
      this.noLand = false;
      emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason: 'blocked' });
      this.vel = { x: 0, y: 0, z: 0 };
      return;
    }
    const w = this.strikeWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 15), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo('enemy'))) {
      // (the one predicate, live) his feet at most strikeUp (2.0 m) above its feet at contact
      if (t.pos.y - this.pos.y > APPEAR.strikeUp + 1e-6) continue;
      if (this.hunter && t === ctx.player && this.hc?.sheltered(t, ctx.time) && !this.huntTellBroken) continue; // (THE HUNT) nothing damages him in a glade's shelter (a cut telegraphed while the truce was broken still lands)
      if (!this.hitOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: PHANTOM.strikeDamage, knockback: PHANTOM.strikeKnockback }));
    }
    this.vel = { x: 0, y: 0, z: 0 };
  }

  /** End the sequence (completed or cancelled): the cooldown starts; the squad reservation and token are released. */
  private endSequence(ctx: SimContext): void {
    this.waitingClose = false;
    this.waitFort = null;
    this.returnFort = null;
    this.returnPlain = false;
    this.perchWait = false;
    this.perchReturn = false;
    this.phaseOut = false;
    this.blindStrike = this.blindRise = this.cueOwed = false;
    this.areaAway = false;
    this.seq = 'none';
    this.seqT = 0;
    this.presence = 1;
    this.ground = false;
    this.leapFrom = this.leapTo = null;
    this.leapStopped = false;
    this.landBlocked = false;
    this.releaseStrikeWindow();
    this.releaseMelee();
    this.untilVanish = (this.ambush ? PHANTOM.snow.cooldown : PHANTOM.cooldown) * this.variance.cooldown;
    this.nextTry = 0;
    this.role = 'ring';
    this.settleTurn(ctx); // (a battle: called off, its turn is free in this very step)
  }

  /**
   * Cancel whatever the sequence is doing, for `reason`:
   *   vanish / gone / limbo → restoreSafely (teleportCancelled; a valid spot near where it vanished, else limbo);
   *   tell → it stays at the portal, fully present, no strike (teleportCancelled for a portal tell);
   *   leap → it brakes (no leap velocity is kept) and lands under gravity; recover → ends.
   */
  private cancelSequence(ctx: SimContext, reason: TeleportCancelReason): void {
    if (this.hunter && (this.seq === 'tell' || this.seq === 'leap') && this.huntEnd === null) this.huntEnd = 'other';
    this.waitingClose = false;
    this.waitFort = null;
    switch (this.seq) {
      case 'none':
        this.blindStrike = false; // (one on foot, announced and not begun)
        this.releaseStrikeWindow();
        this.releaseMelee();
        return;
      case 'vanish':
      case 'gone':
      case 'limbo':
        this.restoreSafely(ctx, reason);
        return;
      case 'tell':
        // B1: a portal still non-physical whose spot is no longer valid (a gate closed on it) is not restored in place
        if (!this.ground && !this.bodyPresent() && !this.spotOk(ctx, this.pos, this.appearFilter(this.seqFrom ?? this.pos))) {
          this.restoreSafely(ctx, reason);
          return;
        }
        if (!this.ground) emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason });
        break;
      case 'leap':
        this.vel = { x: 0, y: Math.min(0, this.vel.y), z: 0 };
        this.grounded = false;
        break;
      case 'recover':
        break;
    }
    this.endSequence(ctx);
  }

  /** A teleport SEQUENCER of the squad (the Hollow Ronin's half-health beat) cancels this phantom's strike under way,
   *  its tell with it (cancelSequence's rules); a phantom not mid-sequence is untouched. */
  interruptForSequencer(ctx: SimContext): void {
    if (this.dead || this.inert || this.seq === 'none') return; // (not alive(): a phantom in its portal has no body yet)
    // (the door line) the beat never brings a waiting escort back; it WITHDRAWS a return mark not yet physical
    // (teleportCancelled) and leaves it waiting — it never materialises it
    if (this.waitingClose) return;
    if (this.returnFort && !this.bodyPresent()) {
      if (this.seq === 'tell') emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...this.pos }, reason: 'blocked' });
      const rec = this.returnMarks[this.returnMarks.length - 1];
      if (rec && this.seq === 'tell') rec.cancelled = true;
      this.rewait(ctx, this.returnFort, true);
      return;
    }
    this.cancelSequence(ctx, 'blocked');
  }

  /** Abort (player death / respawn / lost): no strike. */
  private abortSequence(ctx: SimContext): void {
    this.cancelSequence(ctx, 'lost');
  }

  /**
   * THE return path of every teleport that ends without its strike: revalidate where it vanished → the last valid
   * portal point → a bounded deterministic search around where it vanished (body clearance, support, hazards, bounds,
   * the closed-gate side); none → it stays non-physical ('limbo') and retries every step.
   */
  private restoreSafely(ctx: SimContext, reason: TeleportCancelReason): void {
    if (this.seq !== 'limbo') emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...(this.seqFrom ?? this.pos) }, reason });
    const spot = this.findRestSpot(ctx), wasAway = this.withdrawn();
    this.endSequence(ctx);
    const p = ctx.player;
    if (spot) this.materialize(spot);
    else if (this.courtBox && this.aware !== 'unaware' && p && p.alive() && this.nearHome(p.pos)) {
      // (a court's white with nowhere to stand withdraws, bounded as every withdrawal, where another would wait bodiless)
      this.seq = 'gone';
      this.presence = 0;
      this.phaseOut = true;
      if (!wasAway) (this.postAt = ctx.time + PHANTOM_AI.withdrawnMax), (this.refused = 0);
      this.backToHold(ctx);
    } else {
      this.seq = 'limbo';
      this.seqT = 0;
      this.presence = 0;
    }
  }

  private materialize(spot: Vec3): void {
    this.phaseOut = false;
    this.seq = 'none';
    this.seqT = 0;
    this.pos = { ...spot };
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = false; // recomputed by the next moveAndCollide
    this.presence = 1;
  }

  /** A body can stand at `p` (and, optionally, `filter` allows it). */
  private spotOk(ctx: SimContext, p: Vec3, filter?: AppearFilter): boolean {
    return inBounds(ctx, p) && !hazardAt(ctx.physics, p) && !bodyInHazard(ctx, p) && standable(ctx, p) === null && bodyFree(ctx, p, [this]) && (!filter || filter(p));
  }

  private findRestSpot(ctx: SimContext): Vec3 | null {
    const origin = this.seqFrom ?? this.pos;
    const filter = this.appearFilter(origin);
    const p = ctx.player;
    if (this.room && p?.alive() && !this.edge(ctx, p)) {
      // A cancelled mark is not permission to pop back unseen at the old post.
      if (!takeSearch(ctx, this.id, false, this.battleTicket(ctx))) return null;
      return searchInFrame(ctx, this, p, p.pos, q => filter(q) && this.shownAt(ctx, p, q), true)?.chosen?.pos ?? null;
    }
    const list: Vec3[] = [origin];
    if (this.lastPortal) list.push(this.lastPortal);
    const last = this.area || this.stretch ? [this.post] : []; // (`pursueArea`: thrown out of it and nothing of it near: its post, never bodiless for good)
    for (const r of PHANTOM_AI.restoreRadii) {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const g = groundAtLanding(ctx, origin.x + Math.sin(a) * r, origin.z + Math.cos(a) * r, origin.y + 1.5);
        if (g) list.push(g);
      }
    }
    for (const c of [...list, ...last]) if (this.spotOk(ctx, c, filter) && landingOk(ctx, c)) return c;
    return null;
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.dead && (this.seq === 'gone' || this.seq === 'vanish' || this.seq === 'limbo' || (this.seq === 'leap' && !this.leapStopped))) {
      // gone / dissolving / limbo: no body physics; the leap is kinematic (leapStep) until it stops
      if (this.seq !== 'leap') this.vel = { x: 0, y: 0, z: 0 };
      if (this.seq !== 'leap' && !this.huntDrawnNow()) this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
      return;
    }
    const rooted = this.dead || this.flourish > 0 || this.seq === 'tell' || this.seq === 'leap' || this.seq === 'recover';
    const reacting = this.react !== 'none';
    const want = rooted || reacting ? { x: 0, z: 0 } : this.wish;
    const rate = (this.grounded ? NINJA.accel : NINJA.accel * 0.5) * (reacting || this.dead ? 0.35 : 1) * dt;
    const dx = want.x - this.vel.x;
    const dz = want.z - this.vel.z;
    const l = Math.hypot(dx, dz);
    if (l <= rate) {
      this.vel.x = want.x;
      this.vel.z = want.z;
    } else {
      this.vel.x += (dx / l) * rate;
      this.vel.z += (dz / l) * rate;
    }
    if (this.courtBox && this.noPlace >= 2 && this.steer.jump) this.futileJump = true; // (courtClock: it withdraws instead)
    else if (!this.dead && !reacting && !rooted && this.steer.jump && this.grounded) {
      this.vel.y = NINJA.jumpSpeed;
      this.grounded = false;
    }
    if (!this.dead) {
      const before = { ...this.pos };
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      const pushed = this.pos.x !== before.x || this.pos.z !== before.z;
      if (pushed && !safeFooting(ctx.physics, before, this.pos.x, this.pos.z) && safeFooting(ctx.physics, before, before.x, before.z)) this.pos = before;
      // job 3.4: an AIRBORNE body's separation push is judged like any airborne travel, against the PRE-separation pose:
      // it may not put the body into a kill volume / deep water, nor its landing column over one, that it was not in /
      // above before — only the unsafe push is rejected (the vertical motion stays; nothing is restored from a saved column)
      // (job 3.5: GROUNDED bodies too — separation can step a body UP a kerb before any check runs; a rejected push
      // restores the FULL pre-separation pose, x, y and z, never x / z alone)
      else if (pushed && (this.hazardEntered(ctx, before) || (!this.grounded && this.columnHazard(ctx, this.pos) && !this.columnHazard(ctx, before)))) this.pos = before;
      if (pushed && this.barredStep(ctx, before, this.pos)) this.pos = before;
      if (this.area && pushed && this.inArea(before) && !this.inArea(this.pos)) this.pos = before; // (`pursueArea`: nobody jostles it out)
    }
    if (this.area && !this.dead && !reacting && this.inArea(this.pos)) {
      // (`pursueArea`: its goals lie inside, the straight way to one round a bend need not: it keeps to the edge. A blow of his may throw it out)
      if (!this.inArea({ x: this.pos.x + this.vel.x * dt, y: 0, z: this.pos.z })) this.vel.x = 0;
      if (!this.inArea({ x: this.pos.x + this.vel.x * dt, y: 0, z: this.pos.z + this.vel.z * dt })) this.vel.z = 0;
    }
    if (!this.dead && (this.vel.x !== 0 || this.vel.z !== 0)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      if (!safeFooting(ctx.physics, this.pos, nx, nz) && safeFooting(ctx.physics, this.pos, this.pos.x, this.pos.z)) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    // (THE HUNT) a DRAWN shadow's facing is written by its controller alone (one code path: activation on = off exactly)
    if (!this.dead && !reacting && !this.huntDrawnNow()) this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, NINJA.turnRate, dt));
    this.vel.y = applyGravity(this.vel.y, dt);
    const pre = { ...this.pos };
    const preVy = this.vel.y; // post-gravity: the vertical-only retry starts from it, not from the rejected pass
    const wasGrounded = this.grounded;
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    let c = ctx.physics.moveAndCollide(body, dt, { wasGrounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    let rejected: { x: number; z: number } | null = null;
    // FORCED-DISPLACEMENT GUARD on the COLLISION-RESOLVED position (knockback, sprint push, fire push, a stopped leap,
    // walking): a step that would leave its support more than FORCED_DROP_MAX below where it stood, or put its support or
    // body in deep water / a kill volume, is undone and retried with vertical motion only (a low step is fine; a perch
    // or a riverbank is not)
    if (!this.dead && (this.pos.x !== pre.x || this.pos.z !== pre.z) && (this.barredStep(ctx, pre, this.pos) || !this.displacementOk(ctx, pre))) {
      const mx = this.pos.x - pre.x;
      const mz = this.pos.z - pre.z;
      const ml = Math.hypot(mx, mz) || 1;
      rejected = { x: mx / ml, z: mz / ml };
      this.pos.x = pre.x;
      this.pos.y = pre.y;
      this.pos.z = pre.z;
      this.vel.x = 0;
      this.vel.y = preVy;
      this.vel.z = 0;
      c = ctx.physics.moveAndCollide(body, dt, { wasGrounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    }
    // B1: the COLLISION-RESOLVED airborne footprint is checked on EVERY step — pure vertical motion included (a launch
    // straight up under a kill volume / into deep water): a step that would put its body into a hazard it was not in is
    // undone; a rising step stops at the last safe pose (vy = 0, then it falls) — and that fallback is revalidated
    // B1 (job 3.2): AIRBORNE horizontal travel (a juggle's carry, a knockback) never takes its LANDING COLUMN over a
    // hazard it was not already above (the blades' push rule): the horizontal part is undone, the vertical kept
    if (!this.dead && !c.grounded && (this.pos.x !== pre.x || this.pos.z !== pre.z) && this.columnHazard(ctx, this.pos) && !this.columnHazard(ctx, pre)) {
      this.pos.x = pre.x;
      this.pos.z = pre.z;
      this.vel.x = 0;
      this.vel.z = 0;
    }
    // (job 3.3: NO TELEPORT of any kind — a DESCENT is never redirected: a phantom that got above a hazard some other
    // way falls under gravity wherever physics takes it; the guards above keep a rise, a drift or a juggle carry from
    // ENTERING a hazard column, and the one below only ever undoes a rise or a sideways step — it never holds a fall)
    if (!this.dead && this.hazardEntered(ctx, pre) && (this.pos.y > pre.y + 1e-9 || this.pos.x !== pre.x || this.pos.z !== pre.z)) {
      this.pos.x = pre.x;
      this.pos.y = pre.y;
      this.pos.z = pre.z;
      this.vel.x = 0;
      this.vel.z = 0;
      if (this.vel.y > 0 || preVy > 0) this.vel.y = 0;
      c = ctx.physics.moveAndCollide(body, dt, { wasGrounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      if (this.hazardEntered(ctx, pre) && this.pos.y > pre.y + 1e-9) {
        // (cannot happen with vy ≤ 0 — belt and braces: stay at the safe pose)
        this.pos.x = pre.x;
        this.pos.y = pre.y;
        this.pos.z = pre.z;
        this.vel.y = 0;
      }
    }
    // a tree trunk's or a boss ward's top is never a standing place: off it at once (shared rule)
    if (c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.topHome, ...(this.edgeWorld ? { shut: this.steer.closed } : {}) }); // (a trunk / ward top, or core's capStop: #470)
    this.grounded = c.grounded;
    // a rejected step is a WALL to steering (a blocking contact facing the move): it deflects, follows the edge, gives up
    // on an unreachable waypoint — instead of pushing at the drop forever
    this.steer.observeWalls(rejected ? [...c.walls, { normal: { x: -rejected.x, y: 0, z: -rejected.z }, solid: null }] : c.walls);
    if (this.dead) return;
    if (ctx.physics.inZone(this.bounds(), 'killVolume') || this.pos.y < ctx.level.bounds.min.y + 2) {
      this.health.damage(this.health.hp);
      this.die(ctx, false);
    }
  }

  /** Is the resolved position after a horizontal move acceptable (see the forced-displacement guard in integrate)? */
  private displacementOk(ctx: SimContext, pre: Vec3): boolean {
    const phys = ctx.physics;
    const gPre = phys.groundHeight(pre.x, pre.z, pre.y + 0.2);
    const sPre = gPre.y;
    const sNow = phys.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.2).y;
    // (off an un-standable top — a trunk, a ward — the drop is the way down, not a ledge to guard)
    if (Number.isFinite(sPre) && !isUnstandableTop(gPre.solid) && (!Number.isFinite(sNow) || sPre - sNow > FORCED_DROP_MAX)) return false;
    const preBad = hazardAt(phys, { x: pre.x, y: sPre, z: pre.z }) || this.bodyInDanger(phys, pre);
    if (preBad) return true; // already in it: never trap it there
    if (Number.isFinite(sNow) && hazardAt(phys, { x: this.pos.x, y: sNow, z: this.pos.z })) return false;
    return !this.bodyInDanger(phys, this.pos);
  }
  private bodyInDanger(phys: SimContext['physics'], p: Vec3): boolean {
    const b = bodyBox({ pos: p, radius: R, height: H });
    return phys.inZone(b, 'deepWater') || phys.inZone(b, 'killVolume');
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    if (this.react === 'hurt') return clamp(this.reactT / NINJA.hurtTime, 0, 1);
    if (this.react === 'stagger') return clamp(this.reactT / NINJA.staggerTime, 0, 1);
    if (this.react === 'down') return clamp(this.reactT / KNOCKDOWN.down, 0, 1);
    if (this.react === 'getUp') return clamp(this.reactT / this.getUpFor, 0, 1);
    switch (this.seq) {
      case 'vanish':
        return clamp(this.seqT / PHANTOM.vanishTime, 0, 1);
      case 'tell':
        return clamp(this.seqT / PHANTOM.appearTell, 0, 1);
      case 'leap':
        return clamp(this.seqT / PHANTOM.leapTime, 0, 1);
      case 'recover':
        return clamp(this.seqT / (this.hunter ? HUNT.recover : PHANTOM.recover), 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / PHANTOM_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    if (this.react === 'hurt') return 'hurt';
    if (this.react === 'stagger') return 'stagger';
    if (this.react === 'launched') return 'launched';
    if (this.react === 'down') return 'knockdown';
    if (this.react === 'getUp') return 'getUp';
    switch (this.seq) {
      case 'vanish':
      case 'gone':
      case 'limbo':
        return 'portal';
      case 'tell':
        return this.ground ? 'windup' : 'portal';
      case 'leap':
        return 'leapStrike';
      case 'recover':
        return 'recover';
      case 'none':
        break;
    }
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed > NINJA.investigateSpeed + 0.5) return 'run';
    if (speed > 0.3) return 'walk';
    if (this.aware === 'suspicious' || this.aware === 'searching') return 'suspicious';
    return 'idle';
  }

  private updateAnim(dt: number): void {
    // (main: `animTime = 0` on a clip change, else `+= dt`) — the step's dt added once (see animTime)
    if (this.animStep !== this.clock) {
      this.animStep = this.clock;
      this.animTime += dt;
    }
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    }
  }

  /** Not yet facing the way it wants to. */
  private turning(): boolean {
    return Math.abs(wrapAngle(this.wantYaw - this.yaw)) > 1e-3;
  }
  /**
   * E-SLEEP (RestingActor, shared/rest.ts): this white assassin is doing NOTHING — the class's own sleep conditions
   * without the group check (squad-mates of any class may ask it). Only a HIDDEN AMBUSH MEMBER lying in wait sleeps:
   * placed and in its squad, unaware with an empty meter, not FOUND, not marked by a hit on something else, no re-hide
   * due, no sequence (vanish / tell / leap / gone) and no reaction, on the ground, motionless (no speed, no wish), no
   * shout pending. So may a LONE GUARD who has never noticed anything (`lonePost`: the Mechanics Lead, 2026-12-25),
   * and a member of a battle that nobody has stirred yet. Every other phantom (a patrol, a leashed fighter, a pursuer, a boss's escort) never sleeps.
   * NOTHING DRAWN MAY BE RUNNING (the boss reviewer): what the player SEES of a sleeper is its view(), so every view
   * field must hold still or be derived from absolute time: `hitFlash` (health.flash: 0), the post-hit mercy (health.invuln:
   * 0), `presence` (exactly 1), `animProgress` (no reaction, no sequence; the flourish is not stepped while hidden),
   * `anim` / `animTime` (absolute: see updateAnim), `pos` / `vel` / `yaw` (motionless, no turn: one that stands by, or is still
   * turning back from it, is not at rest),
   * `hp` (no regeneration on this class), `awareness` / `telegraph` / `untargetable` (unaware, no sequence).
   */
  /** (a member of a battle) His battle may have begun: from then on he keeps running for good, whether it was fought, lost or left. As its runner begins one
   *  (enemies/battle.ts): the player has stood on its ground, noticed or not, or one of them is hurt or down; or one of them has known of him. */
  private battleStirred = false;
  private watchBattle(ctx?: SimContext): void {
    if (this.battleStirred || this.ambush || !this.squad) return;
    const c = ctx ?? (this.squad.lastContext as SimContext | null);
    if (!c || !battleOf(c.level, this.groupId)?.ground) return;
    if (c.player?.alive() && !edgeBetween(c, this, c.player)) this.battleStirred = true;
    for (const mate of this.squad.members.values()) {
      const m = mate as unknown as { alive(): boolean; awareness?: () => string; hp?: () => number; maxHp?: () => number };
      if (!m.alive() || (m.awareness?.() ?? 'unaware') !== 'unaware' || (m.hp && m.maxHp && m.hp() < m.maxHp())) this.battleStirred = true;
    }
  }
  /**
   * A LONE GUARD: he stands at his post with no road trigger, route, fort, hunt or area of his own and no living mate, and has not
   * noticed anything since he was placed. Then his update changes nothing: he looks and listens (16 m and 13 m at most, and within
   * ACTIVATION.full, 60 m, he is updated on every step), and turns to his post's yaw, which he has reached exactly. One who has
   * once noticed something keeps running, as before: his clocks (since he last saw, the way home) are not worth proving.
   */
  private lonePost(): boolean {
    if (this.huntAuthored || this.route || this.fort || this.area || this.stretch || this.returning || this.respawned || this.rising) return false;
    if (this.sinceSeen !== Infinity || this.lastKnown !== null || this.stim !== null || this.flourish !== 0 || this.leashOut !== 0) return false;
    if (distXZ(this.pos, this.post) > 0.4 || wrapAngle(dampAngle(this.yaw, this.postYaw, NINJA.turnRate, FIXED_DT)) !== this.yaw) return false;
    // (one of a battle with a ground of its own has mates, and rests with them until it begins)
    const c = this.squad!.lastContext as SimContext | null;
    // An all-white room already knows its floor; no blade seeds lastContext before the first rest check.
    if (this.room || (c && battleOf(c.level, this.groupId)?.ground)) return !this.battleStirred;
    for (const m of this.squad!.members.values()) if ((m as unknown) !== this && m.alive()) return false;
    return true;
  }
  atRest(): boolean {
    if (this.retired || this.dead) return true;
    if (!this.placed || !this.squad || !(this.ambush || this.lonePost())) return false;
    if (this.aware !== 'unaware' || this.meter !== 0 || this.found || this.hitOther || this.rehideDue || this.standsBy || this.turning()) return false;
    const unseen = this.unseenNow; // (out of sight, bodyless, still: at rest)
    if (this.health.flash !== 0 || this.health.invuln !== 0 || (this.presence !== 1 && !unseen)) return false;
    // (Sol, #448 r4) its PUBLISHED clip matches its state: a member re-hidden by a later-updating squad's spring (after its
    // own update) still shows its last clip ('alerted') until one full update resets it — it does not sleep before that
    if (this.anim !== this.currentAnim()) return false;
    if (!unseen && (this.seq !== 'none' || !this.grounded)) return false;
    if (this.react !== 'none') return false;
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.steer.wish.x !== 0 || this.steer.wish.z !== 0) return false;
    return this.shoutIn === null;
  }
  /**
   * E-SLEEP (Actor.canSleep; core's activation thins / pauses a sleeper more than ACTIVATION.full from the player). True
   * ONLY while skipping its update cannot be noticed: it is at rest (above), its group is NOT SPRUNG and has no re-arm
   * pending (a re-arm's check / exit transitions must happen on the same step as at full rate), its group does not hold
   * the pursuit slot, the player is alive (his death / respawn is handled in update), he is not within any of its group's
   * road-trigger radii + TRIGGER_WAKE_MARGIN (so the spring is judged at full rate), no other body is close enough to
   * push it, and its squad is wholly at rest (Squad.atRest: nobody stirred, no boss in the group — so a boss's escorts
   * never sleep). While all that holds its update is a no-op: hidden, he out of its sight and hearing, the group resolved by whichever
   * member is awake. A dead body keeps ticking (its clock); a retired instance never acts. Events (a hit, a squad-mate's
   * shout, the group's spring) change these fields directly, so the very next evaluation sees them without an update.
   */
  canSleep(ctx?: SimContext): boolean | 'hold' {
    return this.hunter ? edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => this.canSleepBody(ctx)) : this.canSleepBody(ctx);
  }
  private canSleepBody(ctx?: SimContext): boolean | 'hold' {
    if (this.hunter && ctx) this.huntCtl(ctx)?.step(ctx, this); // (THE HUNT) controller before any hunter acts
    this.watchBattle(ctx);
    const sleeps = this.hunter ? this.huntHold(ctx) : this.sleepNow(ctx);
    if (sleeps) this.sleptStep(ctx);
    // Skip even thin ticks for a still room post. Beyond them let Sim cache dormant sleepers as usual.
    if (this.room && sleeps && ctx?.player) {
      const d = distXZ(this.pos, ctx.player.pos);
      if (d > ACTIVATION.full && d <= ACTIVATION.dormant) return 'hold';
    }
    return sleeps;
  }
  /** Not asked (Actor.sleepsOn). A hunter's question drives its hunt: it is asked on every step. */
  sleepsOn(ctx: SimContext): boolean {
    if (this.hunter) return false;
    if (!this.retired) {
      if (this.dead || this.findDue || !this.squad || this.squad.ambushAt !== null || !this.atRest()) return false;
      this.squad.observe(ctx);
    }
    this.sleptStep(ctx);
    return true;
  }
  /** What a step it sleeps through does. */
  private sleptStep(ctx?: SimContext): void {
    // (view only) a step it sleeps through still runs its clip's clock, with that step's own dt — once (see animTime)
    if (ctx && this.animStep !== ctx.time) {
      this.animStep = ctx.time;
      this.animTime += ctx.dt;
    }
    // (a lone guard) and keeps an eye on where he is, as each of its updates would: alerted out of its sleep, an old place would read
    // as a jump of his (perceive: a respawn), and it would give him up on the very next step. (One lying in wait does not look either way)
    if (ctx?.player?.alive() && !this.ambush && !this.dead) this.prevPlayerPos = Object.assign(this.prevPlayerPos ?? { x: 0, y: 0, z: 0 }, ctx.player.pos);
  }
  private sleepNow(ctx?: SimContext): boolean {
    if (this.retired) return true;
    if (this.dead || this.findDue || !this.atRest()) return false;
    const sq = this.squad!;
    if (sq.ambushAt !== null || AMBUSH_REARM.has(sq)) return false;
    const c = ctx ?? (sq.lastContext as SimContext | null);
    if (!c || !c.player || !c.player.alive() || !this.playerWasAlive) return false;
    if (PURSUE_SLOT.get(c.physics)?.sq === sq) return false;
    if (!this.ambush && battleOf(c.level, this.groupId) && !battleOf(c.level, this.groupId)!.ground) return false; // (no ground says when: it may be called up in any step)
    if (battleOf(c.level, this.groupId)?.ground && !edgeBetween(c, this, c.player)) return false; // (he is on its battle's ground: it may be called up in any step)
    // (Sol, #448) the group's ROAD TRIGGER: never asleep while he could reach it before its next update
    // (Sol r3) every LIVE member's own trigger — the same roster resolveGroup judges (a member just added counts at once)
    let live = LIVE_TRIGGERS.get(sq);
    if (!live || live.t !== c.time) {
      const list = c.actors.filter((a): a is PhantomActor => a instanceof PhantomActor && a.groupId === this.groupId && !!a.ambush && (a.alive() || a.unseenNow) && !a.retired).map((a) => ({ x: a.ambush!.at.x, z: a.ambush!.at.z, r: a.ambush!.radius }));
      LIVE_TRIGGERS.set(sq, (live = { t: c.time, list }));
    }
    const pp = c.player.pos;
    if (live.list.some((t) => Math.hypot(pp.x - t.x, pp.z - t.z) <= t.r + TRIGGER_WAKE_MARGIN)) return false;
    if (ctx) sq.observe(ctx);
    if (bodyNearby(c, this)) return false;
    return sq.atRest(ctx?.time);
  }
  // ---------------------------------------------------------------- THE HUNT (Hunter: what its controller drives)
  /** Its controller, resolved once (null: no such valid hunt). */
  private huntCtl(ctx: SimContext): HuntController | null {
    if (!this.hunter) return null;
    this.hc ??= huntControllerFor(ctx, this.huntNamed!);
    return this.hc;
  }
  /** its controller whether or not its group is answering (the answer's own bookkeeping) */
  private huntCtlAuthored(ctx: SimContext): HuntController | null {
    if (!this.huntAuthored) return null;
    this.hc ??= huntControllerFor(ctx, this.huntNamed!);
    return this.hc;
  }
  /** when he last damaged it (the answer window before a LEFT end) */
  private huntHitAt = -Infinity;
  huntHitRecently(t: number): boolean {
    return t - this.huntHitAt <= HUNT.answerWindow + 1e-9;
  }
  huntSetUntouchable(v: boolean): void {
    this.huntUntouchable = v;
  }
  huntAnswering(): boolean {
    return this.huntAnswer;
  }
  /** (FROM OUTSIDE) it answers as an ordinary leashed ambusher: an asleep hunter is sprung by the hit that follows (main's
   *  wakeGroup(byHit), its cue); an awake one he hurt in the answer window before a LEFT end keeps fighting, its group
   *  marked sprung-by-hit — never a hunter's shadow or drawn pose again until it goes home or he comes back in */
  huntBeginAnswer(ctx: SimContext): void {
    if (this.huntAnswer || this.dead) return;
    this.huntAnswer = true;
    this.huntUntouchable = false;
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    if (this.hRole !== 'asleep') {
      // (an awake striker / phased shadow of the hunt) back to an ordinary awake member: a shadow appears where it is
      this.hRole = 'asleep'; // (not a hunter role while it answers)
      this.huntDrawn = null;
      if (this.huntShadow) {
        this.huntShadow = false;
        this.perchWait = false;
        this.materialize(this.shadowStand(ctx) ?? this.post);
      }
      const sq = this.squad;
      if (sq.ambushAt === null) {
        sq.ambushAt = ctx.time;
        AMBUSH_BY_HIT.add(sq);
      }
    }
  }
  /** (#470; the movement coder's scan) WHERE A SHADOW TURNS SOLID: it was only DRAWN where it is (`drawShadows`: the ground under a
   *  point of the band, which may be a slide-off cap's top or the floor inside a tall rock). There if a body fits, on the ground
   *  and on no cap; else the nearest such place round it; null: none (its post, which is one: huntRestSpot). */
  private shadowStand(ctx: SimContext): Vec3 | null {
    for (const r of [0, ...PHANTOM_AI.restoreRadii])
      for (let i = 0; i < (r === 0 ? 1 : 8); i++) {
        const a = (i * Math.PI) / 4;
        const q = placeOnGround(ctx.physics, { x: this.pos.x + Math.sin(a) * r, y: this.pos.y, z: this.pos.z + Math.cos(a) * r }, R);
        if (inBounds(ctx, q) && !hazardAt(ctx.physics, q) && !bodyInHazard(ctx, q) && !onCapAt(ctx.physics, q.x, q.y, q.z, R, H) && bodyFree(ctx, q, [this])) return q;
      }
    return null;
  }
  /** (FROM OUTSIDE) he came back inside while it answered: it rejoins the hunt as an awake member (its controller makes
   *  it a striker if a slot is free, else a shadow by the ordinary demotion) */
  huntEndAnswer(ctx: SimContext): void {
    if (!this.huntAnswer) return;
    this.huntAnswer = false;
    this.hc ??= huntControllerFor(ctx, this.huntNamed!);
  }
  /** The controller's step (guarded once per sim step inside), from its canSleep and its update. */
  private huntTick(ctx: SimContext): void {
    this.huntCtl(ctx)?.step(ctx);
  }
  /** HELD ('hold') while nothing it could do this step can be noticed: asleep and at rest at its post, or a phased shadow
   *  (the controller moves a drawn one). Its first update after a hold runs with that step's dt: its at-rest state is
   *  time-independent (a promoted shadow's gone clock is set on promotion). */
  private huntHold(ctx?: SimContext): boolean | 'hold' {
    if (this.retired) return true;
    if (this.dead || !this.placed || !this.squad) return false;
    const c = ctx ?? (this.squad.lastContext as SimContext | null);
    if (!c || !c.player || !c.player.alive() || !this.playerWasAlive) return false;
    if (this.react !== 'none' || this.health.flash !== 0 || this.health.invuln !== 0 || this.rehideDue) return false;
    if (this.hRole === 'shadow' && this.huntShadow && this.seq === 'gone' && this.presence === 0) return 'hold';
    if (this.hRole !== 'asleep' || this.aware !== 'unaware' || this.meter !== 0 || this.presence !== 1) return false;
    if (this.anim !== this.currentAnim() || this.seq !== 'none' || !this.grounded || this.shoutIn !== null) return false;
    if (this.vel.x !== 0 || this.vel.z !== 0 || this.steer.wish.x !== 0 || this.steer.wish.z !== 0) return false;
    if (!this.hc?.takeClearPost(c, this) && bodyNearby(c, this)) return false;
    return 'hold';
  }
  /** May it open a telegraph now? The hunt-wide gap, and never before HUNT.noStrike after its wake cue. */
  private huntTellOk(ctx: SimContext): boolean {
    if (!this.hunter || !this.hc) return true;
    return ctx.time >= this.huntWakeT + HUNT.noStrike - 1e-9 && this.hc.tellGapOk(this, ctx.time) && !this.hc.punishHeld(this, ctx.time);
  }
  /** Would a leap from `from` at `target` land inside a glade, or in a quiet place? (its own final landing) */
  private huntLandsInGlade(ctx: SimContext, from: Vec3, target: Vec3): boolean {
    if (!this.hunter || !this.hc) return false;
    const glades = !(!(this.hc.hunt.glades ?? []).length || this.hc.truceBroken(ctx.time) || ((this.seq === 'tell' || this.seq === 'leap') && this.huntTellBroken));
    if (!glades && !this.hc.quiet) return false;
    const to = this.finalLanding(ctx, from, target, [this], from);
    return (glades && this.hc.ground.glade(to.x, to.z) !== null) || this.huntQuietAt(to);
  }
  /** (QUIET PLACES) is `q` inside one of its hunt's? */
  private huntQuietAt(q: Vec3): boolean {
    const quiet = this.hunter && this.hc ? this.hc.quiet : null;
    return !!quiet && inQuiet(quiet, q.x, q.z);
  }
  huntStandsAt(): Vec3 | null {
    if (this.dead || this.seq === 'gone') return null;
    return this.seq === 'limbo' ? (this.seqFrom ?? this.pos) : this.pos; // (limbo: it looks for a place round there)
  }
  huntQuietStrike(ctx: SimContext): void {
    const p = ctx.player, target = this.lastKnown;
    const to = this.seq === 'leap' ? (this.leapStopped ? this.pos : this.leapTo) : target && !this.returnPlain ? this.finalLanding(ctx, this.pos, this.leapTargetFor(ctx, target), p ? [this, p] : [this], this.seqFrom ?? this.pos) : this.pos;
    if (to && this.huntQuietAt(to)) this.cancelSequence(ctx, 'blocked');
  }
  huntMend(hp: number): void {
    this.health.heal(hp);
  }
  huntLeave(ctx: SimContext, struck: boolean): void {
    this.hRole = 'shadow';
    if (this.huntShadow) return; // (on its way, or gone)
    if (this.seq === 'vanish' || this.seq === 'gone') return this.huntFallBack(ctx, null);
    if (struck && this.huntTelling() && this.huntEnd === null) this.huntEnd = 'his'; // (his hit ends that strike: an owed one is settled)
    if (this.seq !== 'none') this.cancelSequence(ctx, 'blocked');
    this.react = 'none';
    this.reactT = 0;
    this.flourish = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    const bodiless = this.seq === 'limbo'; // (nothing there to fade)
    this.huntPhaseOut(ctx);
    if (bodiless) {
      this.seq = 'gone';
      this.presence = 0;
    }
  }
  /** THE HUNT's ARRIVALS: (1) at or above the lead speed, THE LED MARK — the appear point AT his predicted cut point
   *  (his position + his XZ velocity × `lead` s, the scheduled time from this search to its cut, at most HUNT.leadCap), or
   *  within HUNT.leadRings of it, so mark and landing agree at every led speed and a runner who holds course meets the
   *  cut; with no valid led point, (2) the ordinary search; (3) none out of his view: a point in his view. */
  private huntSearch(ctx: SimContext, p: Actor, target: Vec3, lead: number): AppearSearch {
    const seed = () => this.id * 1000 + this.searchCount++;
    const led = this.huntLeadMark(ctx, p, lead);
    this.huntLed = !!led;
    if (led) return led;
    const r = searchAppearPoint(ctx, this, p, target, seed(), this.appearFilter(), true);
    if (r.chosen) return r;
    const v = searchAppearPoint(ctx, this, p, target, seed(), this.appearFilter(), true, { allowView: true });
    if (v.chosen) return v;
    return this.huntCloseRing(ctx, p, target) ?? v;
  }
  /** (THE HUNT) when its last cut resolved (its leap ended): the full recovery runs from here before it may phase */
  private huntCutAt = -Infinity;
  private countered = false;
  private blows = 0;
  private warpReadyAt = -Infinity;

  /** Both hits already landed. A defensive blink never reserves a slash, hides a body or opens a warning. */
  private slipCut(ctx: SimContext, p: Actor): boolean {
    const from = { ...this.pos }, yaw = playerView(p).yaw, filter = this.appearFilter();
    const side = (from.x - p.pos.x) * Math.cos(yaw) - (from.z - p.pos.z) * Math.sin(yaw) >= 0 ? -1 : 1;
    for (const r of [5.4, 4.3, 6.5]) for (const angle of [0.65, 0.42, 0.9]) {
      const a = yaw + side * angle;
      const q = groundAtLanding(ctx, p.pos.x + r * Math.sin(a), p.pos.z + r * Math.cos(a), p.pos.y + 1.25);
      if (!q || Math.abs(q.y - p.pos.y) > 1.5 || distXZ(from, q) < 2 || !this.spotOk(ctx, q, filter) || arrivalRank(ctx, p, q) === null) continue;
      this.materialize(q);
      this.react = 'none';
      this.steer.resetEpisode();
      this.yaw = this.wantYaw = yawToward(q, p.pos);
      this.blows = 0;
      this.warpReadyAt = ctx.time + HUNT.warpCooldown;
      // Distinct strokes: opening the exit on this same step must not close the puff at the origin.
      ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from, to: q, duration: 0.16 });
      ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from, to: q, duration: 0.24, portalId: 1 });
      return true;
    }
    return false; // a boxed-in hunter takes the hit in place
  }

  /** Stay solid for the punish window. Work across his view, not round his back. A runner can leave us. */
  private fightOnFoot(ctx: SimContext, p: Actor): void {
    if (this.hp() * 3 <= this.maxHp()) {
      this.hc?.retreat(ctx, this, false);
      return;
    }
    if (this.hc && (this.hc.heIsInQuiet() || this.hc.sheltered(p, ctx.time) || !this.hc.isInside(p))) {
      this.huntLeave(ctx, false);
      return;
    }
    const elapsed = ctx.time - this.huntCutAt;
    // Come in at an angle, so the player’s own silhouette does not mask the final part of the leap.
    // After the reply, yield the centre to the partner rather than crossing its leap.
    const angle = this.countered ? 0.95 + 0.32 * Math.sin(elapsed * 3.2) : 0.85 * Math.cos((elapsed - HUNT.counterAfter) * 2.6);
    const yaw = playerView(p).yaw + (this.id % 2 ? 1 : -1) * angle;
    const goal = { x: p.pos.x + 3.8 * Math.sin(yaw), y: p.pos.y, z: p.pos.z + 3.8 * Math.cos(yaw) };
    if (this.huntQuietAt(goal) || this.hc?.ground.glade(goal.x, goal.z)) {
      this.huntLeave(ctx, false);
      return;
    }
    this.moveTo(ctx, goal, 4.8, 0.12);
    this.wantYaw = yawToward(this.pos, p.pos);
    if (!this.countered && this.hRole === 'striker' && this.grounded && elapsed >= HUNT.counterAfter &&
        elapsed < 2.3 && this.mayBegin(ctx) && !stealthOf(p).untargetable && this.huntTellOk(ctx))
      this.tryGroundLeap(ctx, p.pos, true);
  }
  /** Its mobile punish window outlasts the planted recovery. A lull stops new cuts but leaves the body hittable. */
  private huntStanding(ctx: SimContext): boolean {
    return this.huntStandingAt(ctx.time);
  }
  /** (R1, the Mechanics Lead's f66d3c38) IN ITS OWN STRIKE on him: from its mark's cue (the tell) through its leap, cut,
   *  recovery and stand */
  huntInStrikeAt(t: number): boolean {
    return this.hunter && !this.dead && (this.seq === 'tell' || this.seq === 'leap' || this.seq === 'recover' || this.huntStandingAt(t));
  }
  /** its strike on him has not yet resolved (its tell or its leap) */
  huntTelling(): boolean {
    return this.seq === 'tell' || this.seq === 'leap';
  }
  /** `strikeAim` is published IF AND ONLY IF this hunter is in an OPEN STRIKE THAT CAN STILL CUT — its mark open (the
   *  tell of a strike, not a plain return), its leap, or the step its cut executes — with the pose computed
   *  on this very step. Computed when the view is built, from the live state: no path sets or clears it. */
  huntAimOpen(): boolean {
    if (!this.hunter || !HUNT_AIM.publish || !this.huntAimView || this.huntAimView.t !== this.huntUpdT) return false;
    // (the reviewer's read of d9791eb8, 1) an EXECUTED cut's pose is a fact of its step: published through that step whatever
    // happens to the cutter later in it (a nonlethal hit ending its recovery, its death), cleared on the next
    if (this.huntCutStepT === this.huntUpdT) return true;
    if (this.dead) return false;
    if (this.seq === 'tell') return !this.returnPlain;
    // (2) a leap COMMITTED TO NO CUT — its line or height gone at launch (`noLand`, fixed at launch and never re-judged: it
    // will not swing whatever he does next), or its landing taken after launch (`landBlocked`) — is no warning from that step
    if (this.seq === 'leap') return !this.noLand && !this.landBlocked;
    return false;
  }
  /** (the owed answer) how its last marked strike ended (null while one is open) */
  huntStrikeEnd(): 'cut' | 'his' | 'other' | null {
    return this.huntEnd;
  }
  /** (R1) A STALKING HUNTER CANNOT BE HURT: awake, NOT in its own strike on him (waiting, pacing, travelling — drawn or
   *  phased), past its wake cue: his blows pass it (no `hit`), and its view is `untargetable` */
  huntStalkingAt(t: number): boolean {
    return this.hunter && !!this.hc?.active && this.hRole !== 'asleep' && this.huntLiving() && !this.huntAnswer && t >= this.huntWakeT + HUNT.coverTell - 1e-9 && !this.huntInStrikeAt(t);
  }
  huntStandingAt(t: number): boolean {
    // (and its body present: a phased one stands nothing — the hold ends the moment it phases)
    return this.hunter && !this.dead && !this.phaseOut && this.bodyPresent() && t >= this.huntCutAt - 1e-9 && t < this.huntCutAt + HUNT.recover + HUNT.stand.after - 1e-9;
  }
  /** its arrival was LED at its search: its mark is re-placed when it opens */
  private huntLed = false;
  /** (4) THE CLOSE RING (the reviewer's wide top at a legal height): with no point in the ordinary band, points closer to
   *  him — HUNT.closeRing, 16 bearings, every other appear check kept — so a hunter ARRIVES ON his top when it has room
   *  (a top too narrow is answered from below by the ordinary search). */
  private huntCloseRing(ctx: SimContext, p: Actor, target: Vec3): AppearSearch | null {
    const filter = this.appearFilter();
    const count = { n: 0 };
    const candidates: AppearCandidate[] = [];
    const base = Math.atan2(this.pos.x - target.x, this.pos.z - target.z);
    for (const r of HUNT.closeRing)
      for (let k = 0; k < 16; k++) {
        const a = base + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 8;
        const x = target.x + Math.sin(a) * r, z = target.z + Math.cos(a) * r;
        for (const top of [target.y + 0.5, target.y - 0.5]) {
          const gy = ctx.physics.groundHeight(x, z, top + 0.05).y;
          if (!Number.isFinite(gy)) continue;
          const pos = restedAt(ctx, { x, y: gy + 0.001, z });
          const reason = checkAppear(ctx, this, p, target, pos, count, filter, { allowView: true, atMark: true });
          candidates.push({ pos, ok: reason === null, reason, category: 0 });
          if (reason === null) return { perceived: { ...target }, view: playerView(p), candidates, chosen: candidates[candidates.length - 1], checks: count.n };
        }
      }
    return null;
  }

  /** The led mark (see huntSearch): the predicted cut point, else the nearest valid point on its rings (8 bearings each,
   *  from his travel's bearing); null below the lead speed, beyond the bounds, in a glade or a quiet place, or with no valid point. */
  private huntLeadMark(ctx: SimContext, p: Actor, lead: number): AppearSearch | null {
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (sp < PHANTOM_AI.leadMinSpeed - 1e-9 || !this.hc) return null;
    const L = Math.min(HUNT.leadCap, sp * lead);
    const cx = p.pos.x + (p.vel.x / sp) * L, cz = p.pos.z + (p.vel.z / sp) * L;
    if (!this.hc.ground.inside(cx, cz) || (this.hc.ground.glade(cx, cz) && !this.hc.truceBroken(ctx.time)) || this.huntQuietAt({ x: cx, y: 0, z: cz })) return null;
    const g = ctx.physics.groundHeight(cx, cz, p.pos.y + 2);
    if (!Number.isFinite(g.y)) return null;
    const C = { x: cx, y: g.y, z: cz };
    const ux = p.vel.x / sp, uz = p.vel.z / sp;
    const M = { x: cx + ux * HUNT.leadAhead, z: cz + uz * HUNT.leadAhead }; // (ahead of the committed point)
    const filter = this.appearFilter();
    const count = { n: 0 };
    const candidates: AppearCandidate[] = [];
    const base = Math.atan2(p.vel.x, p.vel.z);
    for (const r of HUNT.leadRings) {
      for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
        const a = base + (k * Math.PI) / 4;
        const x = M.x + Math.sin(a) * r, z = M.z + Math.cos(a) * r;
        const gy = ctx.physics.groundHeight(x, z, C.y + 1.5).y;
        if (!Number.isFinite(gy)) continue;
        const pos = restedAt(ctx, { x, y: gy + 0.001, z });
        const reason = checkAppear(ctx, this, p, C, pos, count, filter, { allowView: true, atMark: true });
        candidates.push({ pos, ok: reason === null, reason, category: 0 });
        if (reason === null) return { perceived: { ...C }, view: playerView(p), candidates, chosen: candidates[candidates.length - 1], checks: count.n };
      }
    }
    return null;
  }
  /** THE LED CUT's aim, committed when its mark opens: against a player at or above the lead speed, where he will be when
   *  it lands if he keeps his velocity (tell + leap); else none (the ordinary aim at launch). */
  private huntCommitAim(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const sp = p ? Math.hypot(p.vel.x, p.vel.z) : 0;
    const T = PHANTOM.appearTell + PHANTOM.leapTime;
    this.huntAim = p && sp >= PHANTOM_AI.leadMinSpeed - 1e-9 ? { x: p.pos.x + p.vel.x * T, y: p.pos.y, z: p.pos.z + p.vel.z * T } : null;
  }
  /** Into a SHADOW: today's vanish, then gone and held — phased, harmless, untargetable, no search of its own. */
  private huntPhaseOut(ctx: SimContext): void {
    this.perchWait = true;
    this.perchReturn = false;
    this.returnPlain = false;
    this.phaseOut = true;
    this.huntShadow = true;
    this.takeoff = null;
    this.fallbackStall = 0;
    this.releaseMelee();
    this.startVanish(ctx, this.pos);
    this.appearAt = null;
  }
  /** Its facing is its controller's alone: a phased hunter DRAWN, or a phased SHADOW home at its post (one code path for
   *  the facing, held or updated: activation on = off exactly). */
  private huntDrawnNow(): boolean {
    return this.hunter && this.huntPhased() && (!!this.huntDrawn || this.huntShadow);
  }
  hunterOf(): number | null {
    return this.hunter ? this.huntNamed : null;
  }
  huntAuthoredOf(): number | null {
    return this.huntAuthored ? this.huntNamed : null;
  }
  huntPost(): Vec3 {
    return this.post;
  }
  /** (huntArrivalExists) its arrival search for him at `p`, as an AWAKE hunter (no lead: he is still); nothing of it kept */
  /** (the arrival predicate) does ANY point of the hunt's own bands accept an arrival against `p` standing still: the
   *  ordinary rings (appearDistMin–appearDistMax, in view allowed: the in-view fallback) and the close ring, every 0.1 m
   *  of radius and every 1° of bearing (in the canes, legal points come in pockets a few decimetres wide: seed 7's
   *  (60, 587) has 20 in 11,160), every ground level from +6.5 m to −2.5 m — every appear check (`checkAppear`) as a live
   *  search applies it. Run only when the hunt's own randomised pass found none. */
  arrivalSweep(ctx: SimContext, p: Actor, closeInner?: number): boolean {
    return edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => {
      const role = this.hRole;
      this.hc ??= huntControllerFor(ctx, this.huntNamed!);
      this.hRole = 'striker';
      try {
        const T = p.pos, filter = this.appearFilter();
        const rings: [number, boolean][] = [];
        const cr = HUNT.closeRing;
        for (let r = closeInner ?? cr[0]; r <= cr[cr.length - 1] + 1e-9; r += 0.1) rings.push([r, true]);
        for (let r = PHANTOM.appearDistMin; r <= PHANTOM.appearDistMax + 1e-9; r += 0.1) rings.push([r, false]);
        for (const [r, atMark] of rings)
          for (let k = 0; k < 360; k++) {
            const a = (k * Math.PI) / 180, x = T.x + Math.sin(a) * r, z = T.z + Math.cos(a) * r;
            let last = Infinity;
            for (const top of [T.y + 6.5, T.y + 4, T.y + 2, T.y + 0.5, T.y - 1, T.y - 2.5]) {
              const g = ctx.physics.groundHeight(x, z, top + 0.05).y;
              if (!Number.isFinite(g) || Math.abs(g - last) < 0.05) continue;
              last = g;
              if (checkAppear(ctx, this, p, T, restedAt(ctx, { x, y: g + 0.001, z }), undefined, filter, { allowView: true, atMark }) === null) return true;
            }
          }
        return false;
      } finally {
        this.hRole = role;
      }
    });
  }
  arrivalProbe(ctx: SimContext, p: Actor): boolean {
    return edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => this.arrivalProbeBody(ctx, p));
  }
  private arrivalProbeBody(ctx: SimContext, p: Actor): boolean {
    const role = this.hRole, count = this.searchCount, led = this.huntLed;
    this.hc ??= huntControllerFor(ctx, this.huntNamed!);
    this.hRole = 'striker';
    try {
      return !!this.huntSearch(ctx, p, p.pos, PHANTOM.appearTell + PHANTOM.leapTime).chosen;
    } finally {
      this.hRole = role;
      this.searchCount = count;
      this.huntLed = led;
    }
  }
  huntNotices(ctx: SimContext, p: Actor): boolean {
    return this.huntLiving() && this.noticesNow(ctx, p);
  }
  huntPosNow(): Vec3 {
    return this.pos;
  }
  huntPostYaw(): number {
    return this.postYaw;
  }
  huntRole(): HuntRole {
    return this.hRole;
  }
  huntLiving(): boolean {
    return !this.dead && !this.retired && !this.inert && this.health.hp > 0;
  }
  huntFound(): boolean {
    return this.found;
  }
  huntRefreshFound(p: Actor): void {
    const near = (r: number) => distXZ(p.pos, this.pos) <= r && Math.abs(p.pos.y - this.pos.y) <= PHANTOM_AI.ambushDy;
    if (near(PHANTOM_AI.ambushFound)) this.found = true;
    else if (this.found && !near(PHANTOM_AI.ambushKeep)) this.found = false;
  }
  huntWake(ctx: SimContext, role: 'striker' | 'shadow'): void {
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.hRole = role;
    this.blows = 0;
    this.huntWakeT = ctx.time;
    this.found = false;
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.prevPlayerPos = p ? { ...p.pos } : null; // (asleep it perceived nothing: no stale pose reads as a respawn jump)
    this.becomeAlert(ctx, 'group', p ? { ...p.pos } : { ...this.post }, p ? p.vel : null);
    this.untilVanish = Math.max(this.untilVanish, HUNT.coverTell); // (no opening vanish before the cover tell ends)
  }
  huntPromote(ctx: SimContext): void {
    this.blows = 0;
    this.hRole = 'striker';
    // (a HELD shadow perceived nothing while held: its last pose of him is refreshed, so his travel meanwhile is not read
    //  as a respawn jump — the same with activation on and off)
    this.prevPlayerPos = ctx.player && ctx.player.alive() ? { ...ctx.player.pos } : null;
    if (!this.huntShadow) return; // (still in its cover tell: it simply fights)
    // phased: its next step searches around him — the ordinary marked arrival (the gone clock set, whatever it held)
    this.huntShadow = false;
    this.perchRetryAt = ctx.time;
    this.seqT = PHANTOM.unseenTime;
  }
  huntFallBack(ctx: SimContext, ground: HuntGround | null): void {
    this.hRole = 'shadow'; // (demoted at once for the slots; a tell allowed to finish phases after it resolves)
    if ((this.seq === 'vanish' || this.seq === 'gone') && !this.huntShadow) {
      // a pending arrival that has not appeared: cancelled ('teleportCancelled' for its portal); it stays gone, a shadow
      if (this.appearAt || this.perchReturn) emitTeleportCancelled(ctx, { actorId: this.id, pos: { ...(this.appearAt ?? this.pos) }, reason: 'blocked' });
      this.releaseStrikeWindow();
      this.perchWait = true;
      this.perchReturn = false;
      this.returnPlain = false;
      this.phaseOut = true;
      this.huntShadow = true;
      this.appearAt = null;
      return;
    }
    if (ground && this.seq === 'tell' && !this.ground && this.appearAt && this.lastKnown) {
      // an open tell finishes only if its actual landing is outside every glade
      const to = this.finalLanding(ctx, this.appearAt, this.lastKnown, [this], this.seqFrom ?? this.appearAt);
      if (ground.glade(to.x, to.z) && !this.huntTellBroken) this.cancelSequence(ctx, 'blocked');
    }
  }
  huntHome(ctx: SimContext): void {
    if (this.seq !== 'none' && !this.huntShadow) this.cancelSequence(ctx, 'blocked');
    if (this.presence > 0 && this.aware !== 'unaware') ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...this.post }, duration: PHANTOM.vanishTime });
    this.phaseOut = false;
    this.perchWait = false;
    this.perchReturn = false;
    this.rehide(ctx); // home hidden at its post, its CURRENT health, asleep
  }
  /** Phased and drawable: a SHADOW, or a STRIKER phased out for want of any strike (it paces in the band while it holds,
   *  its held search bringing it back by a marked arrival). */
  huntPhased(): boolean {
    return this.seq === 'gone' && (this.huntShadow || (this.hRole === 'striker' && this.perchWait && this.phaseOut));
  }
  /** The controller's draw: its position AND its facing (toward him) — a pure function of the two, written every step,
   *  so a held shadow and an updated one look the same (activation on = off). Undrawn: a shadow home at its post, facing
   *  its post's way; a phased-out striker where it is. */
  huntDraw(at: Vec3 | null, him: Vec3 | null): void {
    this.huntDrawn = at ? { ...at } : null;
    if (at) {
      this.pos = { ...at };
      this.yaw = this.wantYaw = him ? Math.atan2(him.x - at.x, him.z - at.z) : this.yaw;
    } else if (this.huntShadow) {
      this.pos = { ...this.post };
      this.yaw = this.wantYaw = this.postYaw;
    }
  }

  view(): CharacterView {
    const drill = this.drills && !this.route && this.anim === 'idle' && this.aware === 'unaware' && this.grounded
      && distXZ(this.pos, this.post) <= 0.4 && Math.abs(wrapAngle(this.yaw - this.postYaw)) < 0.2;
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'phantom',
      // (THE HUNT) a DRAWN shadow: presence 0, untargetable (below), and `shadow` — a walking silhouette
      ...(this.hunter && this.huntDrawn && this.huntPhased() ? { shadow: true } : {}),
      // (THE HUNT) `strikeAim`: where its open strike will cut (the contract's CharacterView.strikeAim; never on a phantom outside a hunt)
      ...(this.huntAimOpen() ? { strikeAim: { pos: { ...this.huntAimView!.pos }, yaw: this.huntAimView!.yaw } } : {}),
      // the white snow assassin (user 2026-12-19): every phantom SPAWNED WITH `ambush`, for its whole life — hidden,
      // sprung, phasing, let go and re-armed, after a shrine resume, dead (`ambush` is set once from the spawn and never
      // cleared). Keyed on `ambush` because the journey's only phantom ambushers are leg 4's nine in the snowy bamboo
      // forest (legs 2 and 3 ambush with blade ninjas). Ordinary phantoms (the Ronin's escorts, the leg-one squads) and
      // summoned echoes (not PhantomActors) never publish it.
      // TODO: move this to a spawn field (e.g. EnemySpawn.variant) if a non-snow phantom ambush is ever placed.
      ...(this.ambush || this.snowAssassin ? { snowAssassin: true } : {}),
      ...(this.arrivesInView ? { arrivesInView: true as const } : {}), // (only then may its warnings go undrawn; absent for a blind strike)
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: drill ? 'drill' : this.anim,
      // (main's clock; with activation on the same, asleep or awake — see animTime)
      // animStep observes the same ctx.time on updates and sleptStep alike.
      animTime: drill ? Math.max(0, this.animStep) : this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.progress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: !this.dead && !this.bodyPresent(),
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: null,
      targetId: this.aware === 'alert' && !this.dead ? this.playerId : null,
      // (no free kills) a phase-out is UNTARGETABLE from its first tick to the tick its marked return opens (the contract's
      // `untargetable`: combat's lock-on drops / retargets it, pick skips it) — set ONLY then: an ordinary attack vanish, a
      // portal step, the pursuit's hold on its line and the door line's own wait keep today's lock rule. An escort that
      // phased out for want of a strike and is then held by the door line's wait stays flagged until its mark opens.
      ...(this.untargetableNow() ? { untargetable: true } : {}),
      // (no free kills) a phase-out is UNTARGETABLE from its first tick: presence below the lockable threshold (no new lock)
      ...(this.phaseOut && (this.seq === 'vanish' || this.seq === 'gone') ? { presence: Math.min(this.presence, PHANTOM.hittablePresence * 0.5) } : this.presence < 1 ? { presence: this.presence } : {}),
      // the announced warning is the whole tell + leap (it ends on the strike)
      // (a PLAIN return — the mark, no attack — publishes no attack cue: Sol, #429 r3)
      ...((this.seq === 'tell' && !this.returnPlain) || this.seq === 'leap' ? { telegraph: 'leap' as const } : {}),
      // commit cue: any hit from hittablePresence interrupts the tell, so the strike is committed only during the leap
      telegraphCommitted: !this.dead && this.seq === 'leap',
    };
  }
}

/** EnemyFactory for phantoms (wire it as byClass({ …, phantom: createPhantom })). Actor id = spawn.id. */
/** (THE HUNT, the reviewer's read of c654a272 (2)) CAN A HUNTER ARRIVE for a player standing at `at`? The hunt's OWN
 *  arrival search — the ordinary rings, the in-view fallback, the close ring, the reach rule, the bounds and glades — run
 *  by an awake hunter of the level's hunt in a probe world holding only it and a still body at `at`. A pure function of
 *  the level and the position (its probe world is built once per level); a level with no hunt answers true.
 *  It is the CONSERVATIVE side: true means an arrival exists; FALSE means NO ARRIVAL IS GUARANTEED — the live hunt may
 *  still reach him there (seed 1's west foot told once at 3.22 s): a live hunter re-searches with a fresh seeded jitter
 *  each attempt, from wherever its body is, and when its searches fail it fights on foot from the ring (walking in to a
 *  ground strike), none of which this one probe from a still body counts. So a level that passes this has no refuge. */
/** `opts.closeInner` (THE ROCKS experiment, the Lead's f81a4bc3 — the PREDICATE only, no live change): the close ring's
 *  inner radius for the sweep (default HUNT.closeRing[0], 2.5 m) */
export function huntArrivalExists(level: Level, at: Vec3, opts: { closeInner?: number } = {}): boolean {
  let probe = ARRIVAL_PROBES.get(level);
  if (probe === undefined) {
    const spawn = level.spawns.enemies.find((e) => e.class === 'phantom' && isHuntMember(level, huntOfSpawn(e.ambush), e.groupId));
    if (!spawn) probe = null;
    else {
      const sim = new Sim(level);
      const ph = new PhantomActor(spawn, {} as EnemyDeps, level);
      const pos = { ...at };
      const body = {
        id: 1, kind: 'player', faction: 'player', pos, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
        bounds: () => bodyBox({ pos, radius: BODY_SIZE.player.radius, height: BODY_SIZE.player.height }),
        alive: () => true, hp: () => 1, maxHp: () => 1, update: () => undefined, receiveHit: () => NO_HIT,
      } as unknown as Actor;
      sim.add(body);
      sim.add(ph);
      probe = { sim, ph, body };
    }
    ARRIVAL_PROBES.set(level, probe);
  }
  if (!probe) return true;
  // (the Lead's ruling on the survivors probe) HE STANDS WHERE PHYSICS RESTS HIM: on a slope or a rock's edge his feet are
  // on the highest ground under his footprint, not at the terrain height of its centre (up to 0.66 m higher measured)
  const ph0 = probe.sim.physics, r = BODY_SIZE.player.radius;
  let y = at.y;
  for (const [dx, dz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]]) {
    const g = ph0.groundHeight(at.x + dx, at.z + dz, at.y + 1).y;
    if (Number.isFinite(g) && g > y && g <= at.y + 1 + 1e-9) y = g;
  }
  Object.assign(probe.body.pos, { x: at.x, y, z: at.z });
  const ctx = probe.sim.context(emptyInput(), FIXED_DT);
  // the hunt's own searches (one randomised pass each, as a live hunter's single attempt) — else EVERY point of the hunt's
  // own bands, deterministically: a live hunter searches again and again with new seeds until one is found (the
  // survivors: their live arrivals came 6.5–7.5 m off, from points a single pass had missed)
  return probe.ph.arrivalProbe(ctx, probe.body) || probe.ph.arrivalSweep(ctx, probe.body, opts.closeInner);
}
const ARRIVAL_PROBES = new WeakMap<Level, { sim: Sim; ph: PhantomActor; body: Actor } | null>();
/** (THE HUNT) a hunter's REST SPOT: its authored post snapped to the ground exactly as at its placement — one function of
 *  the level and the post, on every path a hunter comes home by (placed, held or updated, a shadow, a striker, one
 *  answering outside). */
export function huntRestSpot(physics: PhysicsWorld, post: Vec3): Vec3 {
  return placeOnGround(physics, { ...post }, R);
}
export const createPhantom = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): PhantomActor => new PhantomActor(spawn, deps, level);

export const isPhantom = (a: Actor): a is PhantomActor => a instanceof PhantomActor;

/** Chest of the player as the phantom would aim at it (debug draw). */
export const phantomChestOf = chestOf;
export const PHANTOM_APPEAR = APPEAR;
export const phantomForward = (p: PhantomActor): Vec3 => forwardFromYaw(p.yaw);

/** LOUD: he makes a run's noise or more and moves faster than a walk (a stroke of his sword on the spot is as loud, and as before
 *  wakes nobody but by its hit), and neither sneaks nor is hidden or phased. */
function isLoud(p: Actor): boolean {
  const st = stealthOf(p);
  return st.noiseRadius >= STEALTH.noiseRun && fasterThanWalk(p) && !st.sneaking && !st.hidden && !st.phased;
}

/** The radius (m) within which he is heard as LOUD on this step, 0 = he is not; keeps `l` (call it once per step). On the ground his own
 *  noise. IN THE AIR he makes none, so there his LOUDNESS CARRIES: whoever leaves the ground loud keeps that radius while he flies faster
 *  than a walk, for noticeAirFor at most, and his clock runs on as on the ground (its readers ask whether it is full). A jump
 *  from standing, walking or sneaking carries nothing. */
function loudRadius(l: Loudness, p: Actor, now: number, dt: number): number {
  if (isLoud(p)) {
    l.s = Math.min(PHANTOM_AI.noticeLoudFor, l.s + dt);
    l.r = stealthOf(p).noiseRadius;
    l.at = now;
    return l.r;
  }
  const st = stealthOf(p);
  if (l.r > 0 && now - l.at <= PHANTOM_AI.noticeAirFor + 1e-9 && !playerStanding(p) && fasterThanWalk(p) && !st.sneaking && !st.hidden && !st.phased) {
    l.s = Math.min(PHANTOM_AI.noticeLoudFor, l.s + dt); // (a hop goes on with the run: whoever only touches the ground for a step at a time is no quieter)
    return l.r;
  }
  l.r = 0;
  l.s = Math.max(0, l.s - dt / 2);
  return 0;
}
/** canHear's own measure of distance, for a given radius. */
function hearsWithin(from: Vec3, p: Actor, r: number): boolean {
  const b = p.bounds();
  return Math.hypot((b.min.x + b.max.x) / 2 - from.x, (b.min.y + b.max.y) / 2 - from.y - 1, (b.min.z + b.max.z) / 2 - from.z) <= r;
}
function fasterThanWalk(p: Actor): boolean {
  return Math.hypot(p.vel.x, p.vel.z) > MOVE.walkSpeed + 0.25;
}

/** (`ambush.leash`) `p` inside the closed rectangle, in XZ only. */
function inBoxXZ(b: Box3, p: Vec3): boolean {
  return p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
}

/** (`pursueArea`) `p` inside one of the closed boxes, in XZ only. */
function inBoxesXZ(boxes: readonly Box3[], p: Vec3): boolean {
  return boxes.some((b) => inBoxXZ(b, p));
}
/** (`pursueArea`) the first point of the straight way from `a` to `b` outside every box, looked at every 0.25 m and at both ends; null: none. */
function lineLeaves(boxes: readonly Box3[], a: Vec3, b: Vec3): Vec3 | null {
  const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.25));
  for (let i = 0; i <= n; i++) {
    const q = i === n ? b : { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
    if (!inBoxesXZ(boxes, q)) return { ...q };
  }
  return null;
}

/** Is its mid-body (a 10 cm cube, the barred gate's test) inside a solid or the ground now? */
function embedded(ctx: SimContext, a: Actor): boolean {
  const b = a.bounds();
  const y = (b.min.y + b.max.y) / 2;
  return !ctx.physics.isFree({ min: { x: a.pos.x - 0.05, y: y - 0.05, z: a.pos.z - 0.05 }, max: { x: a.pos.x + 0.05, y: y + 0.05, z: a.pos.z + 0.05 } });
}
/** Has `now` held for `a` for `secs` in a row, by checks no more than half a second apart? */
function lasting(clock: Clock, ctx: SimContext, a: Actor, now: boolean, secs: number): boolean {
  if (!now) {
    clock.delete(a);
    return false;
  }
  const was = clock.get(a);
  const since = was && ctx.time - was.last <= 0.5 ? was.since : ctx.time;
  clock.set(a, { since, last: ctx.time });
  return ctx.time - since >= secs - 1e-9;
}

/** The nearest point of a polyline to `p` (XZ): its distance, the point, and the segment index. */
function polyDist(pts: Vec3[], p: Vec3): { d: number; q: Vec3; i: number } {
  let best = { d: Infinity, q: pts[0], i: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const l2 = ex * ex + ez * ez;
    const t = l2 > 0 ? clamp(((p.x - a.x) * ex + (p.z - a.z) * ez) / l2, 0, 1) : 0;
    const q = { x: a.x + ex * t, y: a.y + (b.y - a.y) * t, z: a.z + ez * t };
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < best.d) best = { d, q, i };
  }
  return best;
}

/** m along a polyline to its point nearest `p` (XZ). */
function polyAlong(pts: Vec3[], p: Vec3): number {
  const { q, i } = polyDist(pts, p);
  let s = distXZ(pts[i], q);
  for (let k = 0; k < i; k++) s += distXZ(pts[k], pts[k + 1]);
  return s;
}

/** (`pursueArea`, the contract's authoring rule) a group's boxes, or null where the field is absent or wrong anywhere, and what is wrong.
 *  Every ambush member pursues and names the same boxes; the posts, the trigger centres and the whole line of `pursuePath` lie inside
 *  them. A wrong path itself is `pursuitAuthoringErrors`' to report. */
function pursueAreaOf(level: Level, groupId: number): { boxes: readonly Box3[] | null; errors: string[] } {
  const errors: string[] = [], ms = level.spawns.enemies.filter((e) => e.ambush && e.groupId === groupId);
  const named = ms.filter((m) => m.ambush!.pursueArea !== undefined);
  if (!named.length) return { boxes: null, errors };
  const say = (what: string) => void errors.push(`ambush group ${groupId}: ${what}`), xz = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`;
  if (ms.some((m) => m.ambush!.pursue !== true)) say('pursueArea on a group that does not pursue');
  if (ms.some((m) => huntOfSpawn(m.ambush) !== null)) say('pursueArea on a hunter');
  if (ms.some((m) => m.ambush!.leash)) say('pursueArea with a leash');
  const key = (m: EnemySpawn) => JSON.stringify((m.ambush!.pursueArea ?? []).map((b) => [b.min.x, b.min.z, b.max.x, b.max.z].join(' ')).sort());
  if (named.length < ms.length || new Set(named.map(key)).size > 1) say('its members do not all name the same pursueArea');
  const boxes = named[0].ambush!.pursueArea!;
  if (named.some((m) => !m.ambush!.pursueArea!.length)) say('an empty pursueArea');
  const good = boxes.filter((b) => (['x', 'y', 'z'] as const).every((k) => b.min[k] <= b.max[k]));
  if (good.length < boxes.length) say('a pursueArea box with min above max');
  if (good.length) {
    for (const m of ms) {
      if (!inBoxesXZ(good, m.pos)) say(`the post of ${m.id} ${xz(m.pos)} lies outside its pursueArea`);
      if (!inBoxesXZ(good, m.ambush!.at)) say(`the trigger centre of ${m.id} ${xz(m.ambush!.at)} lies outside its pursueArea`);
    }
    // (the joined line, its joins included, as the pursuit walks it)
    const path = joinPaths(level, pathIds(named[0].ambush!.pursuePath));
    for (let i = 0; path && i + 1 < path.length; i++) {
      const out = lineLeaves(good, path[i], path[i + 1]);
      if (!out) continue;
      say(`its pursuePath leaves the pursueArea at ${xz(out)}`);
      break;
    }
  }
  return { boxes: errors.length ? null : boxes, errors };
}

/**
 * (pursuit, the contract's authoring rule for `ambush.pursue` / `pursuePath`) every ambush member of a group in which ANY
 * member sets `pursue` must set it and name the SAME EXISTING `LevelPath.id`; a missing, unknown or conflicting path is
 * an authoring error — at run time the whole group falls back to today's leashed ambush. For the level validators.
 */
export function pursuitAuthoringErrors(level: Level): string[] {
  const out: string[] = [];
  const groups = new Map<number, EnemySpawn[]>();
  for (const e of level.spawns.enemies) if (e.ambush) groups.set(e.groupId ?? -1, [...(groups.get(e.groupId ?? -1) ?? []), e]);
  for (const [g, ms] of groups) {
    out.push(...pursueAreaOf(level, ms[0].groupId).errors);
    const f = ms.map((m) => m.ambush as { pursue?: boolean; pursuePath?: string | string[] });
    if (!f.some((x) => x.pursue)) continue;
    if (f.some((x) => x.pursue !== true)) out.push(`ambush group ${g}: some members set pursue, some do not`);
    const keys = new Set(f.map((x) => JSON.stringify(pathIds(x.pursuePath))));
    if (f.some((x) => pathIds(x.pursuePath).length === 0)) out.push(`ambush group ${g}: a pursuing member names no pursuePath`);
    if (keys.size > 1) out.push(`ambush group ${g}: conflicting pursuePath (${[...keys].join(' vs ')})`);
    for (const id of new Set(f.flatMap((x) => pathIds(x.pursuePath)))) {
      const hits = (level.paths ?? []).filter((q) => q.id === id);
      if (hits.length === 0) out.push(`ambush group ${g}: unknown pursuePath '${id}'`);
      else if (hits.length > 1) out.push(`ambush group ${g}: pursuePath '${id}' names more than one path`);
      else if (hits[0].points.length < 2) out.push(`ambush group ${g}: pursuePath '${id}' has fewer than two points`);
    }
    if (ms.some((m) => m.class !== 'phantom')) out.push(`ambush group ${g}: a pursuing group must be phantoms only`);
    if (level.spawns.enemies.some((e) => e.groupId === g && isBossSpawn(e))) out.push(`ambush group ${g}: a pursuing group must not share a boss's groupId`);
  }
  return out;
}

/** (pursuit) `pursuePath` as a list of ids in walking order. */
function pathIds(v: string | string[] | undefined): string[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}
/** (pursuit) the named paths' points joined end to end (each id must name exactly ONE path with ≥ 2 points), or null. */
function joinPaths(level: Level, ids: string[]): Vec3[] | null {
  const out: Vec3[] = [];
  for (const id of ids) {
    const hits = (level.paths ?? []).filter((q) => q.id === id);
    if (hits.length !== 1 || hits[0].points.length < 2) return null;
    out.push(...hits[0].points);
  }
  return out.length >= 2 ? out : null;
}
/** The contract's boss: a spawn with `boss` set, or the legacy `kind: 'shogun'`. */
function isBossSpawn(e: EnemySpawn): boolean {
  return !!e.boss || e.kind === 'shogun';
}
