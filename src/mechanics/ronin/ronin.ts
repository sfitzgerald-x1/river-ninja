// THE HOLLOW RONIN (boss 3 of the run; plan §11.4 item 3; numbers: shared RONIN). Spectral blue and grey, a katana and
// teleportation. Hard to hit except right after a teleport:
//
//   POISED (default): any hit that WOULD land (sword, spin, drop, rush, shuriken, a fireball burst — not burning-ground
//     ticks) makes him EVADE: no damage (the shared EVADED result), a 0.3 s teleport (vanish 0.15 s → appear 0.15 s) to
//     a valid point 4.5–8 m away (support, clearance, no hazard, never in fire, inside his arena, never across a closed
//     gate; out of a fireball's burst). Evades have no cooldown and never wait for the squad.
//   EXPOSED: during every attack recovery: he cannot evade and takes × RONIN.exposedDamageMul; view().exposed === true.
//     AN EVADE OPENS NOTHING (rework): he reappears poised — by the evade's own arrival or by limbo's fallback — and may
//     answer at once. Also no evade while staggered, mid-strike (the cut, the dash), or when no valid point exists.
//   THE CUT'S OPENING (rework): the step-strike / feint recovery is always RONIN.stepStrike.recover; a player who dodged
//     THROUGH the cut on purpose (a roll's / an air dash's / a Phase step's i-frames: the hit result's `evadedBy`) deals
//     × RONIN_AI.cutOpening.throughMul in it, one out of its reach × waitedMul; any other answer (hit; post-hit mercy;
//     a hazard return's grace; Berserk; a finisher's or assassination's protection) the ordinary × exposedDamageMul.
//
//   STEP-STRIKE  vanish 0.3 s → a portal behind / beside the player out of camera view when possible → tell 0.5 s
//                (telegraph 'leap', anim 'portal', presence 0 → 1; a hit from presence 0.5 → he evades, the strike is
//                cancelled) → the CUT (120° / 2.6 m, 2 pips) → recovery 1.0 s (exposed). Cooldown 3 s.
//   IAI DASH     from ≥ 5 m: a sheathed tell 0.6 s (telegraph 'rush', anim 'windup', facing locked from 0.35 s; a hit is
//                DEFLECTED by the sheathed draw: no damage, no evade, the dash follows — rework) → a 10 m line in 0.18 s
//                (half-width 0.9 m, RONIN.iaiDash.damage pips 'enemyRush'; stops at solids and ledges) → recovery 1.1 s
//                (exposed).
//   FEINT        phase 2 (≤ 60 % HP): three portals open at once; only the real one fills (presence > 0 from 0.3 s of
//                its 0.6 s tell) → the cut from it.
//
// His step-strikes and feints take the squad's teleport lock (shared with his phantoms, with priority); every strike
// reserves its landing through the squad's slash spacing. A PHASED player is lost, not gone: he stays engaged, finishes
// a committed strike, makes ONE step-strike at the last known position, then holds the arena centre, turning.
import { claimLiveId } from '../boss/shared/liveIds';
import type { Actor, AnimState, CharacterView, EnemySpawn, Fort, GameEvents, HitInfo, Level, SimContext } from '../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../core/contract';
import { emitGroundTellEnd, LIT_FLARE, nextTellId, padField, WEDGE_PAD } from '../boss/groundTells';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, clamp, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { type Body } from '../../core/physics';
import { hazardAt, Squad, squadFor, Steering } from '../enemies';
import { cancelInterval, claimTeleportLock, isPhantom, purgePredecessor, releaseClaimsOf, releaseTeleportLock, reserveInterval, teleportLockFree, wantTeleportLock } from '../phantom';
import { WISP, WispCoven, type Escort, type WispHost } from '../wisp';
import { takeCemeteryWisps } from '../wisp/cemeteryWisps';
import { blinkSpotOk, findEvadePoint, findPortal, gateSideOf, handoffGapFor, handoffPoint, portalCandidates, safePointNear, type Blinker, type PortalPass } from './blink';
import { DELIBERATE_EVADES, deliverHit, EVADED, Health, isThrownHit, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, isEnemyActor, type AlertReason, type BossActor, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInWedge } from '../shared/hitbox';
import { applyGravity, isUnstandableTop, offTrunkTop, placeOnGround } from '../shared/kinematics';
import { canSee, stealthOf } from '../shared/perception';
import { applySeparation } from '../shared/separation';
import { yawToward } from '../shared/targeting';
import { ABILITY, COMBAT, MOVE, NINJA, RONIN } from '../shared/tuning';
import { BoundsMemo } from '../boss/shared/boundsmemo';

export const R = RONIN.radius;
export const H = RONIN.height;
const CHEST = H * 0.62;

/** Ronin timings not in the shared table (propose to the lead after measuring). */
export const RONIN_AI = {
  vision: { range: 22, halfAngleDeg: 80, upDeg: 50, downDeg: 60, eyeHeight: H - 0.15 },
  hold: 3.6, // m he keeps from the player while poised and waiting for his next attack
  feel: 4.6, // m (x/z): an ENGAGED player this close counts as seen whatever blocks the line (hold + 1 m; never a phased one)
  // (deck stall, Lead e2c6c7d9 / a64fc7fb) PRESSED: idle, the player alive, engaged, not phased and his bounds' centre inside
  // the seal box (`sealInside ?? courtyard`, the gate controller's test), unseen and unfelt this long since his last attack
  // START: he counts the player as seen for CHOOSING only (as `feel`), and a pressed cut opens only where the player can
  // see its mark. Nothing else changes: no new move, no cooldown, the same priority wait and attack gap.
  pressAfter: 4.5, // s: so a pressed START lands within 6 s of the last (with the lock-priority wait and the attack gap)
  attackGap: 1.0, // s after a recovery (or an evade) before the next attack may start (1.2 before the rework)
  /** THE CUT'S OPENING (rework, the Lead's ruling: an evade opens nothing; the opening is EARNED at the cut). His recovery
   *  after a step-strike / feint cut is always RONIN.stepStrike.recover; what the player deals in it depends on how he
   *  answered the cut: dodged THROUGH it on purpose (inside its wedge; the result's `evadedBy` is a roll, an air dash or a
   *  Phase step) → × throughMul; out of its reach (rolled away / waited it out) → × waitedMul; anything else (hit by it,
   *  refused by mercy / grace / Berserk / a finisher's protection, withheld by the squad's spacing) → the ordinary
   *  recovery's RONIN.exposedDamageMul. A damage reward, not a time
   *  window: a tenth of a second of window swung the average player's wins by 9 of 40; ±0.2 of multiplier moves nothing.
   *  Measured with attackGap 1.0, abilities kit (Berserk + Fire), his three phantoms: decent 71 / 120 (seeds 0–119,
   *  median wins 80–92 s), skilled 38 / 40 (62–63 s), Berserk rush / spam / kiter 0 / 20, invisible stander 2 / 40;
   *  before the rework decent 36 / 40 at 50 s alone. attackGap 0.8 / 0.9 / 1.0 → 71 / 74 / 71 of 120 (a plateau). */
  cutOpening: { throughMul: 1.6, waitedMul: 1.0 },
  dashCooldown: 3.0,
  stepRadii: [1.7, 2.0, 2.3] as readonly number[], // m from the player: a portal the cut (2.6 m) reaches
  feintSpacing: 1.6, // m between the three feint portals
  feintChance: 0.45, // phase 2: share of portal attacks that are feints
  leashTime: 6, // s with the player outside his arena before he disengages
  poiseRegenDelay: 2.0,
  poiseRegen: 15, // /s
  lostStrikeWithin: 1.5, // s: after losing a phased player, the one step-strike at the last known position starts by then
  turnRate: 6, // rad/s (he is quick on his feet)
  holdTurnRate: 1.2, // rad/s while holding the arena centre for a lost player
  evadeHalf: RONIN.evade.time / 2,
  shoutRange: 30,
  counterWindow: 1.0, // s after an evade during which he answers at once (ignoring his attack gap and cooldowns)
  risingCutBelow: 2.6,
  unseenLimit: 1.0, // s at most out of sight in a failed teleport; then the encounter resets at his post
  unreachableAfter: 1.5, // s with no portal / rising cut / dash reaching the player → UNREACHABLE (he holds, cuts projectiles)
  unreachableReset: 20, // s unreachable continuously → the encounter resets
  feintBand: 0.5, // m: a feint's three portals sit within this of one distance from the player…
  feintSpreadDeg: 80, // …and at least this far apart around him
  priorityMax: 0.5, // s a pending priority claim on the teleport lock may block his phantoms
  priorityBackoff: 1.0, // s before he claims priority again after one expired // m: a portal may open this far below a perched player; the cut then rises to reach him
  /** MARKED TELEPORT STRINGS (the user: "marked teleport strings + a visible half-health change"; the Lead's approved
   *  design). In his second half a step-strike is a STRING of cuts (two; three in his last third): every cut's spot is
   *  MARKED on the ground (groundTell 'cutWedge') for `mark` s before it lands, its facing locked at the mark; cut to
   *  cut = `gap` bodyless + `mark`. Each next spot is a valid portal ≥ `turnDeg` round the player from the last (never
   *  on a 'ronin-rock' top); none → the cut just landed was the last. Only the LAST cut opens him (today's recovery).
   *  Cuts deal `damage[i]` (a player who stands through a string of three loses 4 of 5). */
  strings: { gap: 0.3, mark: 0.6, damage: [2, 1, 1] as readonly number[], turnDeg: 60, lastThird: 1 / 3 },
  /** THE HALF-HEALTH BEAT: the hit that takes him to half is clamped at exactly half; for `time` s he is untouchable:
   *  he fades (0 … `vanish`), the court centre's portal is open and marked (`vanish` … `form`), he forms (`form` …
   *  `time`) in his second-half look. No attack starts for `breath` s after it. Replaces the unannounced 60 % switch:
   *  its two effects (feints, `bossPhase` 2) move to it. */
  beat: { at: 0.5, time: 1.0, vanish: 0.3, form: 0.9, breath: 1.0 },
} as const;

/** BENCH SWITCHES (test builds only: the rows compare with / without). Shipped: both on. */
export const RONIN_REWORK2 = { strings: true, beat: true };

type State =
  | 'dormant'
  | 'idle'
  | 'evade'
  | 'stepVanish'
  | 'stepTell'
  | 'dashWindup'
  | 'dash'
  | 'recover'
  | 'stagger'
  | 'return'
  | 'waiting'
  | 'limbo' // a teleport that went bad: unseen, untouchable, looking for a safe point (≤ unseenLimit, then a reset)
  | 'beat' // the half-health change: untouchable, fades, re-forms at the court centre (RONIN_AI.beat)
  | 'dead';
type Attack = 'step' | 'feint' | 'dash';

export interface RoninDebug {
  state: State;
  stateT: number;
  exposed: boolean;
  exposedT: number;
  poised: boolean;
  poise: number;
  phase: 1 | 2 | 3;
  /** The cut in progress' place in its string (1 = first; 0 = not a string). */
  stringIndex: number;
  secondHalf: boolean;
  attack: Attack | null;
  portal: Vec3 | null;
  fakePortals: Vec3[];
  evadeTo: Vec3 | null;
  evadeCandidates: { pos: Vec3; ok: boolean }[];
  dashLine: { a: Vec3; b: Vec3 } | null;
  holdsLock: boolean;
  lostPlayer: boolean;
  evades: number;
  unreachable: boolean;
  noBodyContact: boolean;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** (rework) A hit on his iai's sheathed tell: turned by the blade (a GUARD deflect; shared HitResultEx.deflected). */
const IAI_DEFLECT: Readonly<HitResultEx> = Object.freeze({ applied: false, damage: 0, killed: false, deflected: true });

/** (R2) Berserk as it is AT THE HIT'S IMPACT: combat's own ability state (`hud().abilities`, Berserk's `active` seconds),
 *  not the view — the player publishes `view().berserk` only after combat's update, so for a sword hit resolved inside
 *  that update the view is one tick stale (a swipe landing on the tick Berserk starts read false; on the tick it ends,
 *  true). Falls back to the view for a player without a HUD. */
export function berserkLive(p: Actor): boolean {
  const h = (p as unknown as { hud?(): { abilities?: { id: string; active?: number }[] } }).hud?.();
  if (h?.abilities) return (h.abilities.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
  return (p.view() as { berserk?: boolean }).berserk === true;
}

/** HIS HEALTH: shared RONIN.hp as is (620, the rework's final number, measured in shared tuning; his own × 1.4 is gone). */
export const RONIN_HP = RONIN.hp;

/** (deck stall, Sol #445 r2) a pressed choice's visibility rule: see HollowRonin.pressView. */
type PressView = 'mark' | 'dash' | 'body' | 'any';

export class HollowRonin implements BossActor, WispHost {
  /** (test hook) R2 switched off */
  static r2Off = false;
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly major = true;
  readonly bodyWeight = 3;
  readonly health = new Health(RONIN_HP);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  poise: number = RONIN.poise;

  private readonly rng: Rng;
  private readonly steer: Steering;
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly fort: Fort | null;
  private readonly name = BOSS_NAMES.hollowRonin;
  private gateClosed = false;
  private unlisten: (() => void)[] = [];
  /** (B-RESUME.2 C) removed from the sim by the game (`retire`): nothing of this instance acts any more */
  retired = false;
  /** (B-RESUME.3) a second LIVE actor with an id already live in this sim: rejected before it registers anything — inert */
  inert = false;
  private idClaimed = false;

  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private squad: Squad | null = null;

  private state: State = 'dormant';
  private stateT = 0;
  private engaged = false;
  private phase: 1 | 2 | 3 = 1;
  /** STRINGS: the cut in progress' place (1-based; 0 = a single cut), the string's planned length, the bearing (from the
   *  player) of the last cut's spot, the cut's locked facing (the mark's), and the second half's look. */
  private stringIdx = 0;
  private stringMax = 0;
  /** The spot the string's last cut was made from (the next is ≥ turnDeg round the player from it, seen from where the
   *  player is when the next spot is chosen). */
  private stringPrevSpot: Vec3 | null = null;
  private markedYaw: number | null = null;
  /** The opening the string's last LANDED cut earned (its recovery multiplier; null = the ordinary × exposedDamageMul). */
  private lastCutEarned: number | null = null;
  /** s the current portal attack's vanish lasts: RONIN.evade.time for an attack's first, the string's gap after a cut. */
  private vanishLen: number = RONIN.evade.time;
  private secondHalf = false;
  private beatFrom: Vec3 | null = null;
  private presence = 1;
  private exposedT = 0;
  private poiseIdle = Infinity;
  private defeatedSent = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  // perception
  private seen = false;
  private lastKnown: Vec3 | null = null;
  private leashOut = 0;
  private lost = false; // the player is phased (lost, not gone)
  private lostStrikeDone = false;

  // attacks
  private attack: Attack | null = null;
  private cooldown = 0;
  private stepCooldown = 0;
  private dashCooldown = 0;
  private portal: Vec3 | null = null;
  private fakePortals: Vec3[] = [];
  private vanishFrom: Vec3 | null = null;
  private hitOnce = new HitOnce();
  private holdsLock = false;
  private reserved = false;
  private dashYaw = 0;
  private dashFrom: Vec3 | null = null;
  private dashLeft = 0;
  private dashTravelled = 0;
  private dashStopped = false;
  private recoverFor = 0;
  /** Sliding off a trunk / ward top (shared offTrunkTop acted) and not yet on real ground. */
  private topExit = false;
  /** (rework) the damage multiplier of the current cut's recovery (RONIN_AI.cutOpening); null outside one */
  private cutMul: number | null = null;
  private cutTargetY = -Infinity;

  // evade
  private evadeTo: Vec3 | null = null;
  private evadeCandidates: { pos: Vec3; ok: boolean }[] = [];
  private evades = 0;
  /** The last portal search's rejections by reason (debug). */
  portalRejects = { ground: 0, spot: 0, line: 0 };
  private counterUntil = -Infinity;
  private lostAt = -Infinity;
  private lastValid: Vec3 | null = null; // where he last stood physical and valid: the safe-return anchor
  private limboSince = -Infinity;
  private unreachableT = 0;
  private unreachable = false;
  private reachCheckAt = -Infinity;
  private reachCache = true;
  /** (deck stall) s idle, unseen, with the player inside the seal box, since his last attack START (RONIN_AI.pressAfter). */
  // ================================================================ THE DECK STALL (pressed choice) — the Mechanics Lead's rule
  // THE BOUND: inside his seal, a pressed Ronin starts within 6 s of IDLE time NOT COUNTING ticks on which an escort holds
  // the teleport lock; he starts on the FIRST tick the lock is free (while pressed his priority claim on the lock never
  // lapses: no escort takes it ahead of him). The press clock runs only while he is idle — never in a tell, a recovery, a
  // dash, a stagger or his phase change; at pressAfter 4.5 s he counts the player as seen for CHOOSING. The longest one
  // escort holds the lock: its whole sequence, vanish 0.35 + unseen 0.5 + its slash-slot wait ≤ maxHold 2.0 + its tell 0.5
  // + leap 0.3 + recover 1.1 = 4.75 s (recover runs on only while it falls): the stated worst case on the wall clock is
  // 4.5 + 4.75 s + one tick. A pressed choice, in order: (0) a portal whose GROUND MARK
  // the player sees → the marked step-strike (never the dash); (1) the warned iai dash, its lane clear AND the player seeing
  // him; (2) a portal where his ARRIVING BODY is in the player's view; (3) the ordinary step-strike, as a seen Ronin chooses
  // it, only when 0–2 are all empty (else a permanent refuge). A start is re-checked at its open tick by the rule it was
  // planned under. BLOCKERS on this rule: a pressed Ronin idle > 6 s in his real court, or a hit with no tell at all.
  // STATED LIMITS (accepted, the Lead 2026-12-21): when no in-view spot remains at the open tick of a tier-0/2 start his
  // vanish shows and nothing follows (the next pressed start comes within the bound); a tier-3 cut may open where the player
  // cannot see its mark (the alternative is a refuge); start-to-start after a pressed DASH can exceed 6 s (the dash's own
  // tell and recovery, ~2.2 s, plus the idle press) — the bound is on idle time.
  private pressT = 0;
  /** (deck stall) this step's choice is PRESSED: portal spots must show their mark to the player (`markSeen`). */
  private pressed = false;
  /** (deck stall, tests) whether his last attack START was a pressed one. */
  lastStartPressed = false;
  /** (deck stall, Sol #445 r2) the visibility rule of this pressed choice — the bounded fallback's tier: 'mark' (its ground
   *  mark in the player's view), 'body' (his arriving body — the chest at that spot — in view), 'any' (the ordinary choice);
   *  and the rule the last pressed START was planned under (its open-tick re-check judges by the same rule). */
  private pressView: PressView = 'mark';
  lastPressView: PressView = 'mark';
  private feint: { portals: Vec3[]; realId: number; pending: boolean } | null = null;
  private frame = 0;
  private priorityAt = -Infinity;
  private priorityBackoff = -Infinity;
  private tellLen: number = RONIN.stepStrike.tell;
  private feintCentre: Vec3 | null = null;
  /** WISPS (his second half): his ghost ninjas — when and where they rise, their one charge claim (src/mechanics/wisp) */
  readonly coven = new WispCoven(this);
  /** the sim time his reserved cut lands (a step-strike / feint / string cut in progress) */
  private cutAt = -Infinity;

  constructor(spawn: EnemySpawn, level: Level, private readonly deps: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.fort = fortOf(level, spawn);
    const gs = this.coven.gravesOf(level);
    if (gs.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const g of gs) { x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x); z0 = Math.min(z0, g.z); z1 = Math.max(z1, g.z); }
      this.cemeteryBox = { min: { x: x0 - 2, y: -100, z: z0 - 2 }, max: { x: x1 + 2, y: 200, z: z1 + 2 } };
    } else this.cemeteryBox = null;
    this.coven.warmCourtProps(level);
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x6a09) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    // TEST BUILDS ONLY (`?bosshp=N`, a practice run): EnemySpawn.debugHp is his starting AND max health; his phase-2
    // threshold (a share of his health) follows the max and his resets restore it. Absent / not positive: nothing changes.
    if (typeof spawn.debugHp === 'number' && spawn.debugHp > 0) {
      this.health.max = spawn.debugHp;
      this.health.hp = spawn.debugHp;
    }
    void this.deps;
  }

  // ---------------------------------------------------------------- Actor / boss basics
  /** An immutable snapshot; the same object may be returned while the actor has not moved. */
  bounds(): Box3 {
    return this.boundsMemo.get(this.pos, R, H);
  }
  private readonly boundsMemo = new BoundsMemo();
  alive(): boolean {
    if (this.inert) return false;
    return this.state !== 'dead';
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  awareness() {
    return this.engaged || this.state === 'waiting' ? ('alert' as const) : ('unaware' as const);
  }
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false; // boss: immune to assassination and stealth ambush
  }
  bossInfo() {
    return { name: this.name, fortId: this.fortId(), engaged: this.engaged && this.alive(), phase: this.phase as 1 | 2 | 3, boss: 'hollowRonin' as const };
  }
  currentState(): State {
    return this.state;
  }
  // ---------------------------------------------------------------- WispHost (src/mechanics/wisp)
  /** His string or feint is live (first mark to last cut), or the beat: no wisp starts a windup. */
  wispQuiet(): boolean {
    if (!this.engaged) return true;
    if (this.state === 'beat') return true;
    return (this.state === 'stepVanish' || this.state === 'stepTell') && (this.attack === 'step' || this.attack === 'feint');
  }
  /** Sim times of his cuts still to land: the reserved one and his string's later ones (each gap + mark after it). */
  plannedCuts(): readonly number[] {
    if (!this.reserved || !(this.state === 'stepVanish' || this.state === 'stepTell') || !(this.attack === 'step' || this.attack === 'feint')) return [];
    const out = [this.cutAt];
    const per = RONIN_AI.strings.gap + RONIN_AI.strings.mark;
    for (let k = this.stringIdx + 1; this.stringIdx > 0 && k <= this.stringMax; k++) out.push(this.cutAt + (k - this.stringIdx) * per);
    return out;
  }
  private readonly cemeteryBox: Box3 | null;
  /** Inside his court (or the adjoining cemetery graves when authored on the level), and ≥ 2 m clear of his gate box. */
  wispInCourt(p: Vec3): boolean {
    const inCem = !!this.cemeteryBox && p.x >= this.cemeteryBox.min.x && p.x <= this.cemeteryBox.max.x && p.z >= this.cemeteryBox.min.z && p.z <= this.cemeteryBox.max.z;
    if (!this.inArena(p) && !inCem) return false;
    const g = this.fort?.gate;
    if (g && p.x > g.min.x - 2 && p.x < g.max.x + 2 && p.z > g.min.z - 2 && p.z < g.max.z + 2) return false;
    return true;
  }
  wispCourtCentre(): Vec3 {
    return this.arenaCentre();
  }
  wispSquad(): Squad | null {
    return this.squad;
  }
  /** His group's escort phantoms (any state: the coven notes their deaths). */
  private escorts(ctx: SimContext): Escort[] {
    const out: Escort[] = [];
    for (const a of ctx.actors) if (a !== this && isPhantom(a) && (a as { groupId?: number }).groupId === this.groupId) out.push(a as unknown as Escort);
    return out;
  }

  /** TeleportSequencer (the squad's teleport-attack lock, shared with phantoms). */
  sequencing(): boolean {
    return this.holdsLock && (this.state === 'beat' || this.state === 'stepVanish' || this.state === 'stepTell' || (this.state === 'recover' && (this.attack === 'step' || this.attack === 'feint')));
  }
  exposed(): boolean {
    return this.alive() && (this.exposedT > 0 || this.state === 'recover');
  }
  /** Seconds left in the current exposed window (the post-teleport window or the recovery, whichever ends later). */
  exposedLeft(): number {
    return Math.max(this.exposedT, this.state === 'recover' ? Math.max(0, this.recoverFor - this.stateT) : 0);
  }
  /** Could a hit landing now be evaded (POISED, body present, a free state)? (The point search may still fail.) */
  poised(): boolean {
    if (!this.alive() || !this.engaged || this.exposed() || this.presence < 0.5) return false;
    return this.state === 'idle' || this.state === 'stepTell' || this.state === 'dashWindup' || this.state === 'waiting' || this.state === 'return';
  }
  private fortId(): number {
    return this.fort?.id ?? -1;
  }

  debug(): RoninDebug {
    return {
      state: this.state,
      stateT: this.stateT,
      exposed: this.exposed(),
      exposedT: this.exposedT,
      poised: this.poised(),
      poise: this.poise,
      phase: this.phase,
      stringIndex: this.stringIdx,
      secondHalf: this.secondHalf,
      attack: this.attack,
      portal: this.portal ? { ...this.portal } : null,
      fakePortals: this.fakePortals.map((p) => ({ ...p })),
      evadeTo: this.evadeTo ? { ...this.evadeTo } : null,
      evadeCandidates: this.evadeCandidates,
      dashLine: this.state === 'dashWindup' || this.state === 'dash' ? this.dashLineNow() : null,
      holdsLock: this.holdsLock,
      lostPlayer: this.lost,
      evades: this.evades,
      unreachable: this.unreachable,
      noBodyContact: this.noBodyContact,
    };
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.claimId(ctx)) return;
    if (!this.alive() || this.state === 'limbo') return; // no body yet: nothing engages him
    if (!ctx.player || !ctx.player.alive()) return; // (B-RESUME.2) a queued alarm during the death beat engages nothing
    if (reason === 'hit' || reason === 'boss' || reason === 'group' || reason === 'sight') {
      this.lastKnown = { ...at };
      this.engage(ctx);
    }
  }

  // ---------------------------------------------------------------- arena, footing, points
  private inArena(p: Vec3): boolean {
    if (this.fort) {
      const c = this.fort.courtyard;
      return p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z;
    }
    return distXZ(p, this.post) <= RONIN.leash;
  }
  /** THE LEASH's area (the Lead): where the gate controller counts the player as inside — the fort's `sealInside` (the
   *  walls' inner faces) when it has one, else its whole enclosure (its bounds); not the court rectangle inset from the
   *  walls. A player in the band along the inside of his walls is "in"; one in a wall-gap nook, in the doorway, on a wall
   *  top or outside is not, and all of it counts toward the same leashTime (a nook / doorway loop resets him with his
   *  full heal instead of chipping a Ronin whose wards never rise). Read by the leash only. */
  private inRing(p: Vec3): boolean {
    if (!this.fort) return this.inArena(p);
    const b = (this.fort as { sealInside?: Box3 }).sealInside ?? this.fort.bounds;
    return p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
  }
  private arenaCentre(): Vec3 {
    if (this.fort) {
      const c = this.fort.courtyard;
      return { x: (c.min.x + c.max.x) / 2, y: this.post.y, z: (c.min.z + c.max.z) / 2 };
    }
    return { ...this.post };
  }
  private gateSide(p: Vec3): boolean | null {
    return gateSideOf(this.fort, this.gateClosed, p);
  }


  /**
   * Can his body stand at `p`? In bounds and in his arena; the ground under the centre at the feet (corners within
   * 0.3 m, walkable slope); body clear of solids and of other living bodies; no hazard; never in enemy-burning fire;
   * never across a closed gate from where he is now.
   */
  /** This body as the shared blink rules see it (ronin/blink.ts). */
  /** `sideRef`: the position whose side of a closed gate counts (a teleport keeps the side it started on). */
  private blinker(sideRef?: Vec3): Blinker {
    const side = this.gateSide(sideRef ?? this.pos);
    return {
      self: this,
      pos: this.pos,
      yaw: this.yaw,
      radius: R,
      height: H,
      chest: CHEST,
      inArena: (p) => this.inArena(p),
      sameSide: (p) => side === null || this.gateSide(p) === side,
    };
  }
  spotOk(ctx: SimContext, p: Vec3, opts: { ignore?: Actor; sideRef?: Vec3 } = {}): boolean {
    return blinkSpotOk(ctx, this.blinker(opts.sideRef), p, opts.ignore);
  }

  /** The evade point (blink.findEvadePoint): 4 radii distanceMin…Max, away from the hit's source; out of a burst. */
  private findEvadePoint(ctx: SimContext, from: Vec3, avoid?: { at: Vec3; radius: number }): Vec3 | null {
    const e = RONIN.evade;
    const radii = [e.distanceMin, (e.distanceMin * 2 + e.distanceMax) / 3, (e.distanceMin + e.distanceMax * 2) / 3, e.distanceMax];
    this.evadeCandidates = [];
    return findEvadePoint(ctx, this.blinker(), from, radii, avoid, this.evadeCandidates);
  }

  /** A step-strike portal (blink.findPortal): the player's level first, then below a perched player (a RISING cut). */
  /** Portal passes in order: around the player at his level; ON a perch's surface right beside him (small radii); then
   *  below a perched player (a RISING cut). */
  private static readonly PASSES: readonly PortalPass[] = [
    { radii: RONIN_AI.stepRadii, below: -1.0, above: 1.0 },
    { radii: [0.95, 1.15, 1.4], below: -0.4, above: 0.4 },
    { radii: RONIN_AI.stepRadii, below: -RONIN_AI.risingCutBelow, above: -1.0 },
  ];
  /** `inView`: a PRESSED choice's rule (its mark in the player's view) — for pressed PLANNING and OPENING only, never for
   *  geometric reachability (Sol, #445: a hidden mark must not make a reachable player "unreachable" and reset him). */
  private findPortal(ctx: SimContext, target: Vec3, preferHidden: boolean, exclude: Vec3[] = [], inView: PressView | false = this.pressed ? this.pressView : false): Vec3 | null {
    const gap = this.handoffGap(ctx);
    // (stall2) in his second half a cut is MARKED and never opens on a 'ronin-rock' top: the search itself skips those
    // spots — so the next pass (a rising cut from below the rock) is found, and reachability agrees with what he can
    // actually start (before, a rock-top portal counted as "reachable" while the marked cut refused it: he stood idle)
    const rock = this.marked();
    const press = inView === 'any' ? false : inView;
    const accept = rock || press ? (q: Vec3) => (!rock || !this.onRock(ctx, q)) && (!press || this.seenFor(ctx, q, press)) : undefined;
    const hit = findPortal(ctx, this.blinker(), target, preferHidden, { radii: RONIN_AI.stepRadii, exclude, spacing: RONIN_AI.feintSpacing, bands: [], passes: HollowRonin.PASSES, accept }, this.portalRejects);
    return hit && (!ctx.player || distXZ(hit, ctx.player.pos) >= gap) ? hit : null;
  }
  /** shared/separation BodyContact: true from the moment he vanishes (evade, step-strike / feint, limbo) until the
   *  validated physical hand-off — he pushes nobody and is pushed by nobody. (Targetability is separate: combat freezes
   *  a lock on him while `presence` < 0.5 without clearing it.) */
  get noBodyContact(): boolean {
    return this.alive() && this.bodyless();
  }
  private bodyless(): boolean {
    return this.state === 'evade' || this.state === 'stepVanish' || this.state === 'limbo' || this.state === 'beat' || (this.state === 'stepTell' && this.presence < 0.5);
  }
  /** A projectile's thrower out of his reach (above him with no portal / rising cut reaching him)? */
  private attackerUnreachable(ctx: SimContext, hit: HitInfo): boolean {
    const a = ctx.actors.find((x) => x.id === hit.attackerId);
    if (!a) return false;
    return !this.reachable(ctx, a.pos);
  }
  /**
   * GEOMETRIC reachability (squad timing ignored — reservations only delay an attack): a valid portal around / onto /
   * below the target (step-strike or rising cut), else a valid dash lane to him. Height alone never decides it.
   */
  private reachable(ctx: SimContext, tp: Vec3): boolean {
    return this.findPortal(ctx, tp, false, [], false) !== null || this.dashReaches(ctx, tp);
  }
  /** (deck stall) a PRESSED cut's mark must be in the player's view: a clear line from his eyes (the top of his bounds,
   *  less 0.15 m: crouched or standing) to just above the portal spot. */
  /** (deck stall, Sol #445 r2) the pressed visibility rule `view` for a portal spot q. */
  private seenFor(ctx: SimContext, q: Vec3, view: PressView): boolean {
    return view === 'any' || (view === 'body' ? this.bodySeen(ctx, q) : this.markSeen(ctx, q)); // ('dash' opens no portal)
  }
  /** (deck stall, Sol #445 r2: the fallback's second tier) his ARRIVING BODY at q in the player's view: a clear line from
   *  his eyes to the chest of a body standing at q (a low parapet may hide the ground mark, not the man). */
  private bodySeen(ctx: SimContext, q: Vec3): boolean {
    const p = ctx.player;
    if (!p) return false;
    const b = p.bounds();
    const eye = { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 };
    return ctx.physics.lineOfSight(eye, { x: q.x, y: q.y + 1.3, z: q.z });
  }
  /** (deck stall, the Lead's ruling on tier 1) the player can SEE HIM: a clear line from the player's eyes to his chest — a
   *  0.6 s telegraph nobody can see is not a warning. (A clear dash lane already needs chest-to-chest sight; a crouched
   *  player's eyes can sit below that line, so it is checked from his eyes.) */
  private seesHim(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p) return false;
    const b = p.bounds();
    const eye = { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 };
    return ctx.physics.lineOfSight(eye, { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z });
  }
  private markSeen(ctx: SimContext, q: Vec3): boolean {
    const p = ctx.player;
    if (!p) return false;
    const b = p.bounds();
    const eye = { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 };
    return ctx.physics.lineOfSight(eye, { x: q.x, y: q.y + 0.3, z: q.z });
  }
  /** (deck stall) the gate controller's "inside" test: the player's bounds' centre in the seal box's XZ footprint. */
  private inSealBox(p: Actor): boolean {
    if (!this.fort) return this.inArena(p.pos);
    const c = (this.fort as { sealInside?: Box3 }).sealInside ?? this.fort.courtyard;
    const b = p.bounds();
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z;
  }
  /** He never turns physical closer than this to the player (bodies apart). */
  private handoffGap(ctx: SimContext): number {
    return handoffGapFor(ctx, R);
  }


  // ---------------------------------------------------------------- safe return
  /** The validated same-side anchor: where he last stood physical and valid, else his post. */
  private anchor(): Vec3 {
    return this.lastValid ? { ...this.lastValid } : { ...this.post };
  }
  /** A safe point near the anchor: the anchor itself, else rings of 1–3 m around it (a clear waist line FROM the anchor —
   *  never a ray from inside a solid), on the anchor's side of a closed gate, never on top of the player. */
  private safePoint(ctx: SimContext, from?: Vec3): Vec3 | null {
    const a = from ?? this.anchor();
    return safePointNear(ctx, this.blinker(a), a, this.handoffGap(ctx));
  }
  /** A teleport went bad: cancelled at once; he waits UNSEEN (limbo) until a safe point exists — for at most unseenLimit,
   *  then the encounter resets at his post. Never untargetable for long, never collision inside geometry. */
  private enterLimbo(ctx: SimContext): void {
    this.cancelMarks(ctx);
    this.cancelAttack(ctx, 'blocked');
    this.presence = 0;
    this.limboSince = ctx.time;
    this.setState('limbo');
    this.tryLeaveLimbo(ctx);
  }
  private tryLeaveLimbo(ctx: SimContext): void {
    const q = this.safePoint(ctx);
    if (q) {
      this.pos = q;
      this.vel = { x: 0, y: 0, z: 0 };
      this.presence = 1;
      if (this.engaged) {
        // (rework) NO evade arrival opens him, whatever its route — this fallback included
        this.setState('idle');
      } else this.setState('return');
      return;
    }
    if (this.engaged && ctx.time - this.limboSince >= RONIN_AI.unseenLimit - 1e-9) this.resetAtPost(ctx);
  }
  /** Nowhere safe in time: he reappears at his post and the encounter resets (one bossDisengaged). */
  private resetAtPost(ctx: SimContext): void {
    this.disengage(ctx, true);
  }
  /** The physical hand-off at `here`: valid for his body, apart from the player — else shifted back along his facing
   *  (away from the player), else null. */
  private handoffAt(ctx: SimContext, here: Vec3, sideRef: Vec3): Vec3 | null {
    return handoffPoint(ctx, this.blinker(sideRef), here, this.handoffGap(ctx));
  }

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || !this.alive() || this.state === 'limbo') return; // re-engagement only once he stands physical
    this.engaged = true;
    this.coven.adopt(takeCemeteryWisps(ctx), ctx);
    this.coven.armGraves(ctx.time + 2.0);
    if (this.state === 'dormant' || this.state === 'waiting' || this.state === 'return') this.setState('idle');
    this.cooldown = 0.8;
    this.leashOut = 0;
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId(), name: this.name, boss: 'hollowRonin' });
    // his phantoms answer at once
    const at = this.lastKnown ?? ctx.player?.pos ?? this.pos;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (distXZ(a.pos, this.pos) > RONIN_AI.shoutRange) continue;
      a.notice(ctx, at, 'group');
    }
  }

  /**
   * THE reset (player death, leash): every outstanding portal closed (`teleportCancelled` each), claim and reservation
   * released, HP / phase / poise / presence / timers restored, a body that was mid-teleport put back where it can
   * stand — then exactly one `bossDisengaged`.
   */
  private disengage(ctx: SimContext, preferPost = false): void {
    this.cancelMarks(ctx); // (announced tells) settled on the tick the fight ends for them
    const midTeleport = this.bodyless() || this.state === 'stepTell';
    this.coven.end(ctx, true); // (wisps) they dissolve; a fresh engagement starts their count over
    this.cancelAttack(ctx, 'lost');
    if (this.squad) {
      this.squad.cancelSlash(this.id); // unconditionally (a strike's recovery may still own one)
      cancelInterval(this.squad, this.id);
    }
    this.priorityBackoff = -Infinity;
    // a body only on a VALIDATED free point; none → he waits bodyless (disengaged limbo) until one is free
    let body: Vec3 | null = { ...this.pos };
    if (midTeleport) body = preferPost ? (this.safePoint(ctx, this.post) ?? this.safePoint(ctx)) : (this.safePoint(ctx) ?? this.safePoint(ctx, this.post));
    this.unreachable = false;
    this.unreachableT = 0;
    this.pressT = 0;
    this.pressed = false;
    this.pressView = 'mark';
    this.feint = null;
    this.engaged = false;
    this.health.hp = this.health.max;
    this.phase = 1;
    this.secondHalf = false;
    this.stringIdx = 0;
    this.stringMax = 0;
    this.markedYaw = null;
    this.poise = RONIN.poise;
    this.poiseIdle = Infinity;
    this.exposedT = 0;
    this.cooldown = 0;
    this.stepCooldown = 0;
    this.dashCooldown = 0;
    this.counterUntil = -Infinity;
    this.lostStrikeDone = false;
    this.lostAt = -Infinity;
    this.leashOut = 0;
    this.evadeTo = null;
    this.priorityAt = -Infinity;
    this.vel = { x: 0, y: 0, z: 0 };
    if (body) {
      this.pos = body;
      this.presence = 1;
      this.setState('return');
    } else {
      this.pos = { ...this.post };
      this.presence = 0;
      this.limboSince = ctx.time;
      this.setState('limbo');
    }
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
  }

  private setState(s: State): void {
    this.cutMul = null; // (a cut's recovery sets its own after entering 'recover')
    this.state = s;
    this.stateT = 0;
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.claimId(ctx)) return NO_HIT;
    if (!this.alive()) return NO_HIT;
    // NO BODY, NO HIT: from the first fade frame of any vanish (evade, step-strike, feint, limbo) until the validated
    // hand-off, nothing lands — projectiles already in flight and burning-ground ticks included. (An accepted evade is
    // therefore atomic; the exposed window opens at arrival.)
    if (this.bodyless() || this.state === 'evade') return EVADED;
    // an UNREACHABLE player cannot hurt him: projectiles are cut out of the air (no evade, no exposure, no damage).
    // The one exception is deliberate: the opening hit on a DORMANT Ronin is the AMBUSH (it lands and engages him) —
    // from then on this rule applies.
    if (isThrownHit(hit) && (this.unreachable || (!this.engaged && this.state !== 'dormant' && this.attackerUnreachable(ctx, hit)))) {
      return { applied: false, damage: 0, killed: false }; // cut: shared delivery emits the single `deflect`
    }
    // not physically there (vanishing / gone / early portal): the hit finds nothing
    if (this.presence < 0.5) return EVADED;
    const fireTick = hit.kind === 'fire' && poiseOf(hit) === 0;
    // (rework, the Lead's ruling) THE IAI'S SHEATHED DRAW DEFLECTS: during the dash's tell a hit does no damage, builds no
    // poise and causes no evade — the dash follows its tell. Published as a GUARD deflect (`deflected`: deliverHit emits
    // `deflect` with guard: true, the player's swing bounces, a thrown weapon ricochets). Not a burning-ground tick.
    if (this.state === 'dashWindup' && !fireTick && this.poised()) return IAI_DEFLECT;
    // the dormant opener from a thrower he cannot reach: the projectile guard arms at once ("every later one is cut")
    if (this.state === 'dormant' && isThrownHit(hit) && this.attackerUnreachable(ctx, hit)) {
      this.unreachable = true; // the guard arms now; the reset clock is NOT preloaded (it still resets at unreachableReset)
    }
    // POISED: any hit that would land (not a burning-ground tick) → he evades it, untouched — a thrown Fire's burst SPLASH
    // too (job 3.5b ruling): the evade is a teleport like any other, so Fire can FORCE one and open his exposed window
    if (!fireTick && this.poised()) {
      const src = ctx.actors.find((a) => a.id === hit.attackerId)?.pos ?? hit.pos;
      const avoid = hit.kind === 'fire' ? { at: hit.pos, radius: COMBAT_FIRE_BURST } : undefined;
      const to = this.findEvadePoint(ctx, src, avoid);
      if (to) {
        this.startEvade(ctx, to);
        return EVADED;
      }
    }
    // a major is never assassinated: an 'assassination' hit counts as a sword finisher
    const asFinisher = hit.kind === 'assassination';
    const raw = asFinisher ? COMBAT.swipes[2].damage : hit.damage;
    const poiseHit = asFinisher ? COMBAT.swipes[2].poise : poiseOf(hit);
    const mul = this.state === 'recover' && this.cutMul !== null ? this.cutMul : this.exposed() ? RONIN.exposedDamageMul : 1;
    // THE BEAT CANNOT BE SKIPPED: in his first half a hit takes him at most to exactly half (the rest is lost)
    const half = RONIN_AI.beat.at * this.health.max;
    const toHalf = RONIN_REWORK2.beat && this.phase === 1 && this.health.hp > half ? this.health.hp - half : Infinity;
    const r = this.health.damage(Math.min(raw * mul, toHalf));
    if (!this.engaged) {
      this.lastKnown = ctx.actors.find((a) => a.id === hit.attackerId)?.pos ?? hit.pos;
      this.engage(ctx);
    }
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poiseIdle = 0;
    if (this.updatePhase(ctx)) return { applied: true, damage: r.damage, killed: false };
    // leg sweeps and sprint slashes: poise only (no knockdown, no push); every other hit: poise too
    let staggered = false;
    if (this.state !== 'stagger') {
      // (R2, the Lead's ruling on Berserk at double rate) a hit the player lands during his BERSERK builds no poise: the
      // doubled rate bought a stagger a fight and a third to a half of the Berserk damage landed inside it
      const berserkHit = !HollowRonin.r2Off && !!ctx.player && hit.attackerId === ctx.player.id && berserkLive(ctx.player);
      this.poise -= berserkHit ? 0 : poiseHit;
      if (this.poise <= 0) {
        this.poise = 0;
        this.cancelAttack(ctx, 'hit');
        this.setState('stagger');
        staggered = true;
      }
    }
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  private die(ctx: SimContext): void {
    this.cancelMarks(ctx);
    this.pressT = 0; // (deck stall, Sol #445) the pressed clock dies with him
    this.pressed = false;
    this.cancelAttack(ctx, 'death'); // his portals close; his phantoms are not touched
    this.coven.end(ctx, false); // (wisps) his ghosts dissolve with him
    this.presence = 1;
    this.exposedT = 0;
    this.setState('dead');
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    if (!this.defeatedSent) {
      this.defeatedSent = true;
      ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId(), boss: 'hollowRonin' });
    }
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  /** His phase from his health; true when the half-health BEAT started (the hit's reaction is the beat). */
  private updatePhase(ctx: SimContext): boolean {
    const beatOn = RONIN_REWORK2.beat;
    if (this.phase === 1 && this.health.hp <= (beatOn ? RONIN_AI.beat.at : RONIN.feint.belowHpFrac) * this.health.max + 1e-9) {
      this.phase = 2;
      if (beatOn) {
        this.startBeat(ctx);
        return true;
      }
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 2, boss: 'hollowRonin' });
    }
    if (RONIN_REWORK2.strings && this.phase === 2 && this.state !== 'beat' && this.health.hp <= RONIN_AI.strings.lastThird * this.health.max + 1e-9) {
      this.phase = 3;
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 3, boss: 'hollowRonin' });
    }
    return false;
  }

  // ---------------------------------------------------------------- the half-health beat
  /** The beat's first tick: whatever he was doing is cancelled (its portals and marks close), he holds the squad's
   *  teleport lock (no phantom starts a teleport attack meanwhile), turns untouchable and starts to fade. */
  private startBeat(ctx: SimContext): void {
    this.cancelAttack(ctx, 'phase');
    this.stringIdx = 0;
    this.stringMax = 0;
    this.markedYaw = null;
    this.exposedT = 0;
    this.feint = null;
    const sq = this.squad;
    if (sq) {
      // his PHANTOMS' strikes already under way are cancelled with their tells (the beat is safe), then he holds the
      // squad's teleport lock and an interval over the whole beat: none of them starts one meanwhile
      for (const m of sq.members.values()) {
        const ph = m as unknown as { interruptForSequencer?: (c: SimContext) => void };
        if ((m as unknown) !== this && typeof ph.interruptForSequencer === 'function') ph.interruptForSequencer(ctx);
      }
      if (teleportLockFree(sq, this.id, true)) {
        claimTeleportLock(sq, this.id);
        this.holdsLock = true;
      }
      reserveInterval(sq, this.id, ctx.time, ctx.time + RONIN_AI.beat.time);
    }
    this.secondHalf = true;
    this.beatFrom = { ...this.pos };
    this.vel = { x: 0, y: this.vel.y, z: 0 };
    this.setState('beat');
    emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 2, boss: 'hollowRonin', beat: RONIN_AI.beat.time });
    const c = this.arenaCentre();
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...c }, duration: RONIN_AI.beat.vanish });
  }
  private runBeat(ctx: SimContext): void {
    const B = RONIN_AI.beat;
    const t = this.stateT;
    if (t < B.vanish - 1e-9) {
      this.presence = clamp(1 - t / B.vanish, 0, 1);
      return;
    }
    if (this.beatFrom) {
      // the centre's portal opens: where he will form (the centre, else the nearest valid point; never on the player)
      const at = this.safePoint(ctx, this.arenaCentre()) ?? this.safePoint(ctx) ?? { ...this.beatFrom };
      ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.beatFrom }, to: { ...at }, duration: B.time - B.vanish });
      this.pos = at;
      this.beatFrom = null;
      const p = ctx.player;
      if (p) this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
    }
    // before he forms and again before his body returns: the spot once more, never inside the player — HE moves (a
    // valid point near it), the player never does; none yet → he stays bodyless and looks again next tick
    if (t >= B.form - 1e-9 && (this.stateT - ctx.dt < B.form - 1e-9 || t >= B.time - 1e-9)) {
      const at = this.handoffAt(ctx, this.pos, this.pos) ?? this.safePoint(ctx, this.pos);
      if (!at) {
        this.presence = 0;
        if (t > B.time + RONIN_AI.unseenLimit) this.enterLimbo(ctx); // (nowhere at all: the limbo's own search / reset)
        return;
      }
      this.pos = at;
    }
    this.presence = t < B.form - 1e-9 ? 0 : clamp((t - B.form) / (B.time - B.form), 0, 1);
    if (t >= B.time - 1e-9) {
      if (this.squad) cancelInterval(this.squad, this.id);
      this.presence = 1;
      this.releaseLock();
      this.poise = RONIN.poise;
      this.poiseIdle = Infinity;
      this.cooldown = Math.max(this.cooldown, B.breath); // a breath after the change: nothing starts for 1.0 s
      this.coven.arm(ctx.time + B.breath); // (wisps) they rise once the breath is over
      this.setState('idle');
      this.updatePhase(ctx); // (a last-third crossing during the beat is announced now)
    }
  }

  // ---------------------------------------------------------------- evade
  private startEvade(ctx: SimContext, to: Vec3): void {
    this.cancelAttack(ctx, 'hit');
    this.evades++;
    this.evadeTo = { ...to };
    this.vanishFrom = { ...this.pos };
    this.setState('evade');
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...to }, duration: RONIN_AI.evadeHalf });
  }

  /**
   * (B-RESUME.2 C) The game is about to REMOVE this living Ronin (his unbeaten group re-spawned on a resume): his attack
   * or sequence is aborted, every claim of his id released, his listeners dropped, and if he is engaged `bossDisengaged`
   * is emitted so the gate controller OPENS. After this nothing of the instance affects the sim. On a dead (beaten)
   * Ronin: a no-op.
   */
  /** (B-RESUME.4) its ACTUAL death (a corpse) — not a bodyless moment: a corpse no longer owns its id */
  idDead(): boolean {
    return this.state === 'dead';
  }
  /** (B-RESUME.3) the id claim, made before ANY handler, squad join, engagement or hit of this instance */
  private claimId(ctx: SimContext): boolean {
    if (this.inert) return false;
    if (!this.idClaimed) {
      this.idClaimed = true;
      if (!claimLiveId(ctx, this, 'Hollow Ronin')) return false;
    }
    return true;
  }

  retire(ctx: SimContext): void {
    if (this.retired) return;
    this.retired = true;
    this.pressT = 0; // (deck stall, Sol #445) a retired Ronin keeps no pressed clock
    this.pressed = false;
    this.cancelMarks(ctx); // (announced marks) none outlives him
    this.coven.settleTells(ctx); // (announced tells) his wisps' too — BEFORE bossDisengaged (the boss reviewer's read of 7a8f5e3e)
    if (this.inert) return; // an inert duplicate holds nothing — and must never release the original's claims
    if (this.alive()) {
      const wasEngaged = this.engaged;
      this.cancelAttack(ctx, 'hit');
      if (this.squad) releaseClaimsOf(this.squad, this.id);
      if (wasEngaged) {
        this.engaged = false;
        ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
      }
    }
    this.coven.remove(ctx); // (wisps) removed with him (their live marks cancelled)
    if (this.squad && this.squad.members.get(this.id) === (this as unknown)) this.squad.members.delete(this.id);
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    if (this.retired) return;
    if (!this.claimId(ctx)) return;
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
      if (this.fort) {
        const fortId = this.fort.id;
        this.unlisten.push(ctx.events.on('gate', (e) => e.fortId === fortId && (this.gateClosed = e.closed)));
      }
      // (announced tells) the player's death settles every pending tell of his — his marks and his wisps' — ON ITS TICK,
      // not on a next update (a held or removed owner may never get one)
      this.unlisten.push(
        ctx.events.on('playerDied', () => {
          this.cancelMarks(ctx);
          this.coven.settleTells(ctx);
        }),
      );
    }
    if (!this.squad) {
      this.squad = squadFor(ctx.physics, this.groupId);
      purgePredecessor(this.squad, this, ctx); // (B-RESUME) a re-spawned group inherits nothing of the removed one
    }
    if (this.state !== 'dead') this.squad.join(this); // (B-RESUME.4) a corpse never rejoins
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.stateT += dt;
    // (announced marks) any other way out of his tell (a reset, a stagger) settles them as cancelled
    if (this.marksPending.length && this.state !== 'stepTell') this.cancelMarks(ctx);
    if (this.state === 'dead') {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }
    this.exposedT = Math.max(0, this.exposedT - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.stepCooldown = Math.max(0, this.stepCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.perceive(ctx);
    if (this.state !== 'stagger' && !this.lost) {
      // (no regeneration while the player is phased: lost, not gone)
      this.poiseIdle += dt;
      if (this.poiseIdle >= RONIN_AI.poiseRegenDelay) this.poise = Math.min(RONIN.poise, this.poise + RONIN_AI.poiseRegen * dt);
    }
    // the encounter's end is decided BEFORE any state runs: the player dead or gone, or outside the arena too long
    if (this.engaged) {
      const p = ctx.player;
      if (!p || !p.alive()) {
        this.disengage(ctx);
      } else if (!this.lost) {
        // (the Lead) the leash timer FILLS outside his ring and DRAINS inside it — but on a fort with a gate and a seal box
        // it drains only once that gate is SHUT: inside with the gate still open it HOLDS (a body on the gate's line keeps
        // it open; time there pays nothing back). A fort without a gate or a sealInside drains as before (no gate events →
        // gateClosed stays false; the hold never applies there).
        const inside = this.inRing(p.pos);
        const sealed = !!this.fort?.gate && !!(this.fort as { sealInside?: Box3 }).sealInside;
        if (!inside) this.leashOut += dt;
        else if (!sealed || this.gateClosed) this.leashOut = Math.max(0, this.leashOut - dt);
        if (this.leashOut >= RONIN_AI.leashTime) this.disengage(ctx);
      }
    }
    const pl = ctx.player;
    if (pl && !this.engaged && this.alive() && this.inRing(pl.pos)) this.coven.adopt(takeCemeteryWisps(ctx), ctx);
    this.run(ctx);
    if (this.engaged) {
      const hasG = this.coven.hasGraves(ctx.level);
      const cap = hasG
        ? (this.phase >= 2 ? (this.coven.maxAlive === WISP.coven.maxAlive ? 3 : this.coven.maxAlive) : Math.min(this.coven.maxAlive, 2))
        : this.coven.maxAlive;
      this.coven.update(ctx, this.escorts(ctx), this.state !== 'beat' && this.state !== 'limbo', cap, hasG);
    }
    this.integrate(ctx);
    this.updateAnim(dt);
    // the safe-return anchor: where he stands physical and valid (checked every few steps)
    this.frame++;
    const physical = this.presence >= 1 && this.grounded && (this.state === 'idle' || this.state === 'recover' || this.state === 'return' || this.state === 'waiting' || this.state === 'dormant');
    if (physical && this.frame % 6 === 0 && this.spotOk(ctx, this.pos, { ignore: ctx.player ?? undefined, sideRef: this.pos })) this.lastValid = { ...this.pos };
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player;
    this.seen = false;
    this.pressed = false;
    if (!p || !p.alive()) return;
    const st = stealthOf(p);
    const nowLost = this.engaged && !!st.phased;
    if (nowLost && !this.lost) {
      this.lostAt = ctx.time; // the loss is timed from the transition
      this.lostStrikeDone = false;
    }
    this.lost = nowLost;
    if (st.untargetable || st.phased) return;
    if (this.state === 'limbo') return; // no body: he perceives nothing that could engage him
    const s = canSee(ctx, this, p, { range: RONIN_AI.vision.range, halfAngleDeg: RONIN_AI.vision.halfAngleDeg, upDeg: RONIN_AI.vision.upDeg, downDeg: RONIN_AI.vision.downDeg, eyeHeight: RONIN_AI.vision.eyeHeight });
    // he FEELS an engaged player within RONIN_AI.feel in plan (3.5 m before): perched on a deck top over a player in the
    // lane below it (its edge between them), he never saw him again and both held their distance to the cap (the
    // bench's timeouts in his real shrine). It only lets him CHOOSE an attack: every attack still needs its own clear
    // line — a portal spot is valid only with a line to the player, the dash only with a line and a walkable path.
    const close = distXZ(p.pos, this.pos) < RONIN_AI.feel;
    if (s.seen || (this.engaged && close)) {
      this.seen = true;
      this.lastKnown = { ...p.pos };
      if (!this.engaged && this.inArena(p.pos)) this.engage(ctx);
    }
    // (deck stall) PRESSED: the clock runs only while he is IDLE (never in a tell, a recovery, a stagger or his phase
    // change), engaged, and the unseen player is inside the seal box; a sight / feel or an attack START restarts it.
    // At pressAfter he counts the player as seen for CHOOSING only; the choice itself is unchanged (priority wait, the
    // attack gap) except that a pressed cut opens only where its mark is in the player's view (findPortal's accept).
    if (this.seen) this.pressT = 0;
    else if (this.engaged && this.state === 'idle' && !this.topExit && this.inSealBox(p)) {
      this.pressT += ctx.dt;
      if (this.pressT >= RONIN_AI.pressAfter) {
        this.pressed = true;
        this.seen = true;
        this.lastKnown = { ...p.pos };
      }
    }
  }

  private target(ctx: SimContext): Actor | null {
    const p = ctx.player;
    return p && p.alive() && !this.lost ? p : null;
  }

  private run(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player;
    switch (this.state) {
      case 'dormant':
        this.wantYaw = this.postYaw;
        return;
      case 'waiting':
        if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
        return;
      case 'return': {
        if (this.moveTo(ctx, this.post, RONIN.walkSpeed, 0.4) !== 'moving') {
          this.wantYaw = this.postYaw;
          this.setState('waiting');
        }
        return;
      }
      case 'beat':
        this.runBeat(ctx);
        return;
      case 'evade': {
        const half = RONIN_AI.evadeHalf;
        if (this.stateT < half) this.presence = clamp(1 - this.stateT / half, 0, 1);
        else {
          if (this.evadeTo && distXZ(this.pos, this.evadeTo) > 1e-6) {
            // re-check the destination BEFORE relocating (a gate may have closed over it, fire been lit on it)
            if (!this.spotOk(ctx, this.evadeTo, { sideRef: this.vanishFrom ?? this.pos })) {
              this.enterLimbo(ctx);
              return;
            }
            ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...this.evadeTo! }, duration: half });
            this.pos = { ...this.evadeTo! };
            this.vel = { x: 0, y: 0, z: 0 };
            if (p) this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
          }
          this.presence = clamp((this.stateT - half) / half, 0, 1);
          if (this.stateT >= RONIN.evade.time - 1e-9) {
            // …and AGAIN before becoming physical (the player included: never inside his body)
            const at = this.handoffAt(ctx, this.pos, this.vanishFrom ?? this.pos);
            if (!at) {
              this.enterLimbo(ctx);
              return;
            }
            this.pos = at;
            this.presence = 1;
            this.evadeTo = null;
            // (rework) AN EVADE OPENS NOTHING: he reappears poised — the opening is earned at his own attacks
            // an evade is a COUNTER: he answers at once (a chasing masher runs into the iai dash)
            this.cooldown = 0;
            this.counterUntil = ctx.time + RONIN_AI.counterWindow;
            this.setState('idle');
          }
        }
        return;
      }
      case 'limbo':
        this.presence = 0;
        this.tryLeaveLimbo(ctx);
        return;
      case 'stagger':
        if (this.stateT >= RONIN.staggerTime - 1e-9) {
          this.poise = RONIN.poise;
          this.poiseIdle = Infinity;
          this.cooldown = RONIN_AI.attackGap;
          this.setState('idle');
        }
        return;
      case 'recover':
        if (this.stateT >= this.recoverFor - 1e-9) {
          // the strike is long past its spacing margin: drop its reservation (and the lock)
          this.squad?.cancelSlash(this.id);
          if (this.squad) cancelInterval(this.squad, this.id);
          this.reserved = false;
          this.releaseLock();
          this.attack = null;
          this.cooldown = RONIN_AI.attackGap;
          this.setState('idle');
        }
        return;
      case 'stepVanish': {
        this.presence = clamp(1 - this.stateT / this.vanishLen, 0, 1);
        if (this.stateT >= this.vanishLen - 1e-9) this.openPortal(ctx);
        return;
      }
      case 'stepTell': {
        const tell = this.tellLen;
        // the real portal fills: step-strike 0 → 1 over its tell; feint: nothing for the first half, then 0 → 1
        const startFill = this.attack === 'feint' ? tell / 2 : 0;
        const next = clamp((this.stateT - startFill) / (tell - startFill), 0, 1);
        // a feint: only when the fill begins does the body move to the real exit
        if (this.feint?.pending && this.stateT >= startFill - 1e-9) {
          const real = this.feint.portals[this.feint.realId];
          if (!this.spotOk(ctx, real, { ignore: ctx.player ?? undefined, sideRef: this.vanishFrom ?? this.pos })) {
            this.abortPortal(ctx, 'blocked');
            return;
          }
          this.feint.pending = false;
          this.pos = { ...real };
          const tg = ctx.player;
          if (tg) this.yaw = this.wantYaw = yawToward(this.pos, tg.pos);
        }
        // the PHYSICAL hand-off (presence reaching 0.5): the spot once more, and never inside the player's body
        if (this.presence < 0.5 && next >= 0.5) {
          const at = this.handoffAt(ctx, this.pos, this.vanishFrom ?? this.pos);
          // a MARKED cut lands only from its marked spot: a hand-off that would move him (the player stepped into the
          // portal) cancels it — a string's later cut ends the string with the opening its last landed cut earned
          if (!at || (this.markedYaw !== null && distXZ(at, this.pos) > 0.05)) {
            if (this.stringIdx >= 2) this.endStringEarly(ctx, at ? 'moved' : 'blocked');
            else this.abortPortal(ctx, at ? 'moved' : 'blocked');
            return;
          }
          this.pos = at;
        }
        this.presence = next;
        const tgt = this.target(ctx);
        if (this.markedYaw !== null && !this.feint?.pending) this.yaw = this.wantYaw = this.markedYaw; // the marked facing
        else if (!this.feint?.pending) {
          if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
          else if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
        }
        if (this.stateT >= tell - 1e-9) this.cut(ctx);
        return;
      }
      case 'dashWindup': {
        const tgt = this.target(ctx);
        if (this.stateT < 0.35 && tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        else if (this.stateT >= 0.35 && this.dashYaw === Infinity) {
          this.dashYaw = this.yaw;
          // facing locked: re-predict the contact and move the reservation there if the squad allows it
          if (tgt) {
            const at = this.dashContactAt(ctx, tgt, ctx.time + (RONIN.iaiDash.telegraph - this.stateT));
            if (this.squad!.canSlash(this.id, at)) this.squad!.reserveSlash(this.id, at);
          }
        }
        if (this.stateT >= RONIN.iaiDash.telegraph - 1e-9) {
          if (this.dashYaw === Infinity) this.dashYaw = this.yaw;
          this.yaw = this.dashYaw;
          this.dashFrom = { ...this.pos };
          this.dashLeft = RONIN.iaiDash.time;
          this.dashTravelled = 0;
          this.dashStopped = false;
          this.setState('dash');
        }
        return;
      }
      case 'dash':
        // the dash itself runs in integrate (kinematic); here: its end
        if (this.dashLeft <= 1e-9 || this.dashStopped) {
          this.recoverFor = RONIN.iaiDash.recover;
          this.setState('recover');
        }
        return;
      case 'idle':
        this.idle(ctx, dt);
        return;
      case 'dead':
        return;
    }
  }

  private idle(ctx: SimContext, dt: number): void {
    const p = ctx.player;
    const sq = this.squad!;
    if (!p || !p.alive() || !this.engaged) return; // (the reset ran before dispatch)
    if (this.topExit) return; // (sliding off a trunk / ward top: nothing of his starts until real ground)
    // LOST (phased): a committed attack has finished (he is idle); ONE step-strike at the last known position, whose
    // wind-up (the vanish) must START within lostStrikeWithin of the later of the loss and this idle — never inside his
    // own exposed window, only holding the lock — then he holds the centre, turning
    if (this.lost) {
      this.withdrawPriority(sq);
      if (!this.lostStrikeDone && this.lastKnown) {
        const base = Math.max(this.lostAt, ctx.time - this.stateT);
        if (ctx.time - base > RONIN_AI.lostStrikeWithin) this.lostStrikeDone = true;
        else if (this.exposedT <= 0 && this.cooldown <= 0) {
          const plan = this.planPortal(ctx, this.lastKnown, 'step', false);
          if (plan && teleportLockFree(sq, this.id, false)) {
            this.commitPortal(ctx, plan);
            this.lostStrikeDone = true;
            return;
          }
        }
      }
      const c = this.arenaCentre();
      if (distXZ(this.pos, c) > 0.8) this.moveTo(ctx, c, RONIN.walkSpeed, 0.6);
      else this.wantYaw = this.yaw + RONIN_AI.holdTurnRate * dt;
      return;
    }
    const tp = p.pos;
    const d = distXZ(this.pos, tp);
    this.wantYaw = yawToward(this.pos, tp);
    // REACHABILITY: a portal (his level, ON a perch, or a rising cut below it), a dash within the blade's vertical reach,
    // or simply ground he can walk to. None for unreachableAfter → UNREACHABLE: he holds the arena centre, poised and
    // facing the player, cutting projectiles out of the air; unreachableReset of it → the encounter resets.
    if (ctx.time - this.reachCheckAt >= 0.15) {
      this.reachCheckAt = ctx.time;
      this.reachCache = this.reachable(ctx, tp);
    }
    if (!this.reachCache) {
      this.unreachableT += dt;
      if (!this.unreachable && this.unreachableT >= RONIN_AI.unreachableAfter) this.unreachable = true;
      if (this.unreachableT >= RONIN_AI.unreachableReset) {
        this.disengage(ctx);
        return;
      }
    } else if (this.unreachable || this.unreachableT > 0) {
      if (this.unreachable) {
        this.stepCooldown = 0; // reachable again: normal play at once
        this.cooldown = Math.min(this.cooldown, 0.2);
      }
      this.unreachable = false;
      this.unreachableT = 0;
    }
    if (this.unreachable) {
      this.withdrawPriority(sq);
      const c = this.arenaCentre();
      if (distXZ(this.pos, c) > 0.8) this.moveTo(ctx, c, RONIN.walkSpeed, 0.6);
      this.wantYaw = yawToward(this.pos, tp);
      return;
    }
    // keep his distance while poised
    if (d > RONIN_AI.hold + 0.8) this.moveTo(ctx, tp, RONIN.walkSpeed, RONIN_AI.hold);
    else if (d < RONIN_AI.hold - 1.0) {
      const away = { x: this.pos.x + ((this.pos.x - tp.x) / (d || 1)) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - tp.z) / (d || 1)) * 2 };
      if (this.inArena(away)) this.moveTo(ctx, away, RONIN.walkSpeed * 0.7, 0.3);
    }
    this.wantYaw = yawToward(this.pos, tp);
    if (this.cooldown > 0 || !this.grounded || !this.seen) {
      this.withdrawPriority(sq);
      return;
    }
    // choose: the dash from range (clear line, not more often than its cooldown), else a portal attack; right after an
    // evade (the counter window) neither cooldown holds him back
    const counter = ctx.time < this.counterUntil;
    // (deck stall, Sol #445) a PRESSED choice is the marked portal step-strike only: never the iai dash
    if (!this.pressed && d >= RONIN.iaiDash.minRange && (this.dashCooldown <= 0 || counter) && this.dashReaches(ctx, tp)) {
      if (this.startDash(ctx, p)) {
        this.counterUntil = -Infinity;
        return;
      }
    }
    // never vanish during the post-teleport window: it is the player's (only the dash counters inside it)
    if (this.exposedT > 0 || (this.stepCooldown > 0 && !counter)) {
      this.withdrawPriority(sq);
      return;
    }
    // (Sol, #445 r3) the tiers are RECOMPUTED on every planning attempt (a plan held back by the lock or the priority wait
    // never carries its tier into a later attempt); the tier is stored only when an attack STARTS (lastPressView)
    if (this.pressed) this.pressView = 'mark';
    const kind: Attack = this.phase >= 2 && this.rng.chance(RONIN_AI.feintChance) ? 'feint' : 'step';
    let plan = this.planPortal(ctx, tp, kind, true);
    // (deck stall, Sol #445 r2) THE BOUNDED FALLBACK: pressed, with no portal whose ground mark he can see, he still acts —
    // (1) the warned iai dash when its lane is clear; else (2) a portal where his ARRIVING BODY is in the player's view; else
    // (3) the ordinary step-strike, as a seen Ronin would choose it (its full tell). Never idle with a strike available.
    if (!plan && this.pressed) {
      if (d >= RONIN.iaiDash.minRange && (this.dashCooldown <= 0 || counter) && this.dashReaches(ctx, tp) && this.seesHim(ctx)) {
        this.pressView = 'dash';
        if (this.startDash(ctx, p)) {
          this.counterUntil = -Infinity;
          return;
        }
      }
      for (const view of ['body', 'any'] as const) {
        this.pressView = view;
        plan = this.planPortal(ctx, tp, 'step', true);
        if (plan) break;
      }
      if (!plan) this.pressView = 'mark';
    }
    if (!plan) {
      // no portal right now: no priority claimed (his phantoms keep fighting); the reachability clock decides the rest
      this.withdrawPriority(sq);
      return;
    }
    if (teleportLockFree(sq, this.id, false)) {
      this.commitPortal(ctx, plan);
      this.counterUntil = -Infinity;
      return;
    }
    // (deck stall, the Lead's ruling on #445) PRESSED and waiting on an escort's lock: his priority claim HOLDS until he gets
    // the lock (no priorityMax, no backoff) — no escort may take it ahead of him; one already inside its sequence finishes.
    // Only while pressed: ordinary fights keep the claim's limits below, tick for tick.
    if (this.pressed) {
      if (this.priorityAt === -Infinity) this.priorityAt = ctx.time;
      wantTeleportLock(sq, this.id, true);
      return;
    }
    // a viable portal, but a phantom holds the lock: PRIORITY, for at most priorityMax, then back off
    if (ctx.time < this.priorityBackoff) return;
    if (this.priorityAt === -Infinity) {
      this.priorityAt = ctx.time;
      wantTeleportLock(sq, this.id, true);
    } else if (ctx.time - this.priorityAt > RONIN_AI.priorityMax) {
      this.withdrawPriority(sq);
      this.priorityBackoff = ctx.time + RONIN_AI.priorityBackoff;
    }
  }

  /** Withdraw a pending priority claim on the squad's teleport lock (failed retry, dash start, exit, reset). */
  private withdrawPriority(sq: Squad): void {
    wantTeleportLock(sq, this.id, false);
    this.priorityAt = -Infinity;
  }

  // ---------------------------------------------------------------- portal attacks (step-strike / feint)
  /** A viable portal attack now: a portal (and, for a feint, TWO more valid ones — else a plain step-strike), and a free
   *  strike slot in the squad. Null = not viable (no priority is claimed for it). */
  private planPortal(ctx: SimContext, target: Vec3, kind: Attack, preferHidden: boolean): PortalPlan | null {
    const sq = this.squad!;
    let portal: Vec3 | null = null;
    const fakes: Vec3[] = [];
    let triple: Vec3[] | null = null;
    if (kind === 'feint') {
      triple = this.feintTriple(ctx, target);
      if (!triple) kind = 'step';
      else {
        // the real one is drawn AFTER the three are placed; ids follow the bearing order (independent of which is real)
        const realId = this.rng.int(0, triple.length - 1);
        portal = triple[realId];
        triple.forEach((q, k) => k !== realId && fakes.push(q));
        this.pendingFeint = { portals: triple, realId, pending: true };
      }
    }
    if (!portal) portal = this.findPortal(ctx, target, preferHidden);
    if (!portal) return null;
    // a MARKED cut (his second half) never opens on a 'ronin-rock' top
    if (this.marked() && this.onRock(ctx, portal)) return null;
    const tell = kind === 'feint' ? RONIN.feint.tell : this.marked() ? RONIN_AI.strings.mark : RONIN.stepStrike.tell;
    const landAt = ctx.time + RONIN.evade.time + tell;
    if (!sq.canSlash(this.id, landAt)) return null;
    return { kind, portal, fakes, tell, landAt, target: { ...target } };
  }
  private pendingFeint: { portals: Vec3[]; realId: number; pending: boolean } | null = null;
  /** Three COMPARABLE feint portals: valid, all within feintBand of one distance from the player, at least feintSpreadDeg
   *  apart around him, ordered by bearing. Null when no such triple exists (a plain step-strike then). */
  private feintTriple(ctx: SimContext, target: Vec3): Vec3[] | null {
    let cands = portalCandidates(ctx, this.blinker(), target, HollowRonin.PASSES[0], this.handoffGap(ctx));
    // (deck stall) a PRESSED feint shows all three marks to the player, else it is a plain step-strike
    if (this.pressed) cands = cands.filter((c) => this.seenFor(ctx, c.pos, this.pressView));
    const spread = (RONIN_AI.feintSpreadDeg * Math.PI) / 180;
    const sep = (a: number, b: number) => Math.abs(angleDiff(a, b));
    for (let i = 0; i < cands.length; i++)
      for (let j = i + 1; j < cands.length; j++) {
        if (Math.abs(cands[i].dist - cands[j].dist) > RONIN_AI.feintBand || sep(cands[i].angle, cands[j].angle) < spread) continue;
        for (let k = j + 1; k < cands.length; k++) {
          const c = cands[k];
          if (Math.abs(c.dist - cands[i].dist) > RONIN_AI.feintBand || Math.abs(c.dist - cands[j].dist) > RONIN_AI.feintBand) continue;
          if (sep(c.angle, cands[i].angle) < spread || sep(c.angle, cands[j].angle) < spread) continue;
          return [cands[i], cands[j], c].sort((a, b) => a.angle - b.angle).map((q) => q.pos);
        }
      }
    return null;
  }
  private commitPortal(ctx: SimContext, plan: PortalPlan): void {
    const sq = this.squad!;
    this.pressT = 0; // (deck stall) an attack START
    this.lastStartPressed = this.pressed;
    this.lastPressView = this.pressView;
    this.pressView = 'mark';
    this.pressed = false;
    this.withdrawPriority(sq);
    claimTeleportLock(sq, this.id);
    this.holdsLock = true;
    sq.reserveSlash(this.id, plan.landAt);
    this.reserved = true;
    this.cutAt = plan.landAt;
    this.attack = plan.kind;
    this.portal = plan.portal;
    this.tellLen = plan.tell;
    this.cutTargetY = plan.target.y;
    this.fakePortals = plan.fakes;
    this.feintCentre = plan.target;
    this.feint = plan.kind === 'feint' ? this.pendingFeint : null;
    this.pendingFeint = null;
    // a STRING (his second half; a feint stays a single cut): its first cut, its planned length
    this.stringIdx = plan.kind === 'step' && this.marked() ? 1 : 0;
    this.stringMax = this.phase >= 3 ? 3 : 2;
    this.stringPrevSpot = null;
    this.markedYaw = null;
    this.vanishFrom = { ...this.pos };
    this.hitOnce = new HitOnce();
    this.stepCooldown = RONIN.stepStrike.cooldown;
    this.setState('stepVanish');
    // a feint's vanish names the PLAYER's position (nothing points at the real exit); a step-strike names its portal
    const to = plan.kind === 'feint' ? { ...plan.target } : { ...plan.portal };
    this.vanishLen = RONIN.evade.time;
    emitPortal(ctx, 'teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to, duration: RONIN.evade.time }, plan.kind === 'feint' ? undefined : 0);
  }
  /** His second half's MARKED portal attacks (RONIN_AI.strings). */
  private marked(): boolean {
    return RONIN_REWORK2.strings && this.phase >= 2;
  }
  /** A spot on a 2.4 m rock's top ('ronin-rock'): never a marked cut's. */
  private onRock(ctx: SimContext, q: Vec3): boolean {
    return ctx.physics.groundHeight(q.x, q.z, q.y + 0.05).solid?.tag === 'ronin-rock';
  }
  /** A string's next spot: a valid portal (his portal passes, in order) at least turnDeg round the player from the last
   *  cut's, never on a rock top — the one nearest 120° round. Null = none (the string ends). */
  private findStringSpot(ctx: SimContext): { pos: Vec3; angle: number } | null {
    const p = ctx.player;
    if (!p) return null;
    const turn = deg(RONIN_AI.strings.turnDeg);
    const gap = this.handoffGap(ctx);
    const prev = this.stringPrevSpot ?? this.pos;
    const prevAngle = Math.atan2(prev.x - p.pos.x, prev.z - p.pos.z);
    for (const pass of HollowRonin.PASSES) {
      let best: { pos: Vec3; angle: number } | null = null;
      let score = Infinity;
      for (const c of portalCandidates(ctx, this.blinker(), p.pos, pass, gap)) {
        const a = Math.atan2(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
        const sep = Math.abs(angleDiff(a, prevAngle));
        if (sep < turn - 1e-9 || this.onRock(ctx, c.pos)) continue;
        // nearest 120° round, at the player's own level first (a metre of height counts as ~57°)
        const sc = Math.abs(sep - deg(120)) + Math.abs(c.pos.y - p.pos.y);
        if (sc < score) {
          score = sc;
          best = { pos: c.pos, angle: a };
        }
      }
      if (best) return best;
    }
    return null;
  }
  /** A string's LATER cut that cannot land as marked (its spot blocked in the bodyless gap, or the hand-off would move
   *  him): it is cancelled — never an unmarked cut — and the string ends with the opening its last LANDED cut earned
   *  (today's recovery, at that cut's multiplier), from a safe point near where that cut was made. */
  private endStringEarly(ctx: SimContext, reason: string): void {
    this.cancelMarks(ctx);
    const at = this.safePoint(ctx, this.vanishFrom ?? this.pos) ?? this.safePoint(ctx);
    if (!at) {
      this.abortPortal(ctx, reason);
      return;
    }
    emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...(this.portal ?? this.pos) }, reason }, 0);
    const sq = this.squad;
    if (sq && this.reserved) sq.cancelSlash(this.id);
    this.reserved = false;
    this.portal = null;
    this.stringIdx = 0;
    this.markedYaw = null;
    this.pos = at;
    this.presence = 1;
    this.vel = { x: 0, y: 0, z: 0 };
    this.exposedT = 0;
    this.recoverFor = RONIN.stepStrike.recover;
    this.setState('recover');
    this.cutMul = this.lastCutEarned;
  }
  /** The ground MARK of a cut he will make from `at` facing `yaw` (contract: groundTell 'cutWedge'), ANNOUNCED: a warning
   *  that cannot hurt until `groundTellLit` on his cut's tick (before its damage), then `groundTellEnd` after it; a mark
   *  whose cut never comes (a feint's decoy at the cut, an aborted portal, his death) is `groundTellCancel`led.
   *  `dangerStart` is a LOWER BOUND on the cut's age, exact in the ordinary case: his tell counts from the step AFTER
   *  this one (stateT), so the cut lands at age ≥ ctx.dt + tell − FIXED_DT (no step is longer than FIXED_DT). */
  private emitMark(ctx: SimContext, at: Vec3, yaw: number, duration: number, portalId: number, index: number, real: boolean): void {
    const tellId = nextTellId(ctx, this.id);
    this.marksPending.push(tellId);
    if (real) this.realMark = tellId;
    const dangerStart = ctx.dt + duration - FIXED_DT;
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'cutWedge', a: { ...at }, radius: RONIN.stepStrike.range, duration: dangerStart + LIT_FLARE, dangerStart, tellId, litEvent: true, ...padField(WEDGE_PAD), startTime: ctx.time, yaw, halfAngleDeg: RONIN.stepStrike.arcDeg / 2, portalId, ...(index > 0 ? { index } : {}) });
  }
  /** Tests / POC: plan + commit in one (returns whether it started). */
  private tryPortalAttack(ctx: SimContext, target: Vec3, kind: Attack, preferHidden: boolean): boolean {
    if (!teleportLockFree(this.squad!, this.id, false)) return false;
    const plan = this.planPortal(ctx, target, kind, preferHidden);
    if (!plan) return false;
    this.commitPortal(ctx, plan);
    return true;
  }

  private openPortal(ctx: SimContext): void {
    // a string's NEXT cut: its spot is chosen now, against where the player is (≥ turnDeg round him from the last cut's);
    // none now → the one found at the last cut (revalidated below like any portal)
    if (this.stringIdx >= 2) {
      const next = this.findStringSpot(ctx);
      if (next) this.portal = next.pos;
    }
    let portal = this.portal!;
    const side = this.vanishFrom ?? this.pos;
    // revalidate EVERY portal before relocating: something may have moved into one, a gate closed, fire was lit
    if (!this.spotOk(ctx, portal, { ignore: ctx.player ?? undefined, sideRef: side })) {
      if (this.stringIdx >= 2) this.endStringEarly(ctx, 'blocked');
      else this.abortPortal(ctx, 'blocked');
      return;
    }
    if (this.attack === 'feint' && !this.fakePortals.every((f) => this.spotOk(ctx, f, { ignore: ctx.player ?? undefined, sideRef: side }))) {
      // a fake went bad: a plain step-strike from the real one (same tell length: the reservation holds)
      this.attack = 'step';
      this.fakePortals = [];
      this.feint = null;
    }
    // (deck stall, the boss reviewer) a PRESSED start's marks must be in the player's view AT THE OPEN TICK (he may have
    // moved during the vanish): the live eye ray to every mark. A feint with any hidden mark is a plain step-strike; a
    // hidden step-strike searches again from where he stands now (the pressed filter) and opens there; none in view →
    // NOTHING opens (no mark, no cut; the body back where it vanished; the pressed clock runs again from idle). A
    // string's later cut that would open hidden ends the string. Ordinary (seen) cuts: unchanged (breaking line = a dodge).
    if (this.lastStartPressed && ctx.player) {
      const view = this.lastPressView;
      if (this.feint && !this.feint.portals.every((q) => this.seenFor(ctx, q, view))) {
        // A FORCED DOWNGRADE (stated, the boss reviewer / the Lead): it plays as ONE plain cut from the real portal —
        // one mark, the feint's full tell (0.6 s, 36 ticks; the reservation holds), exactly one cut. Its string index
        // stays 0, so it shows NO numeral and no string follows (an ordinary second-half step starts a string at 1):
        // it IS a single cut and reads as one.
        this.attack = 'step';
        this.fakePortals = [];
        this.feint = null;
      }
      if (!this.seenFor(ctx, portal, view)) {
        if (this.stringIdx >= 2) {
          this.endStringEarly(ctx, 'blocked');
          return;
        }
        const again = this.findPortal(ctx, { ...ctx.player.pos }, true, [], view);
        if (!again || !this.spotOk(ctx, again, { ignore: ctx.player, sideRef: side })) {
          this.abortPortal(ctx, 'blocked');
          return;
        }
        this.portal = again;
        portal = again;
      }
    }
    const tell = this.tellLen;
    this.vel = { x: 0, y: 0, z: 0 };
    this.presence = 0;
    const tgt = ctx.player;
    if (this.feint) {
      // a FEINT: his body stays at the vanish point (unseen, no collision) until the fill begins; three identical
      // portals, ids by bearing
      this.feint.portals.forEach((to, k) => emitPortal(ctx, 'teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...to }, duration: tell }, k));
    } else {
      this.pos = { ...portal };
      if (tgt) this.yaw = this.wantYaw = yawToward(this.pos, tgt.pos);
      emitPortal(ctx, 'teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...portal }, duration: tell }, 0);
    }
    // MARKED (his second half): every portal he may cut from shows its wedge on the ground for the whole tell, its facing
    // locked now (the cut lands exactly where it is marked); a feint marks all three
    if (this.marked() && tgt) {
      const yawFrom = (q: Vec3) => yawToward(q, tgt.pos);
      if (this.feint) this.feint.portals.forEach((q, k) => this.emitMark(ctx, q, yawFrom(q), tell, k, 0, k === this.feint!.realId));
      else this.emitMark(ctx, portal, yawFrom(portal), tell, 0, this.stringIdx, true);
      this.markedYaw = yawFrom(this.feint ? this.feint.portals[this.feint.realId] : portal);
      if (!this.feint) this.yaw = this.wantYaw = this.markedYaw;
    }
    // a feint's telegraph names the PLAYER's position (the centre of the three): nothing gives the real one away
    const telePos = this.attack === 'feint' ? { ...(this.feintCentre ?? portal) } : { ...portal };
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: telePos, kind: 'leap', duration: tell });
    this.setState('stepTell');
  }
  /** A portal attack that cannot complete: its portals close, the body goes back where it can stand (where it vanished,
   *  else a fresh point), no strike; the lock and the reservation are released. */
  /** Announced marks whose cut will not come: `groundTellCancel`, once each, never after their light. */
  private cancelMarks(ctx: SimContext): void {
    for (const id of this.marksPending) ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: id });
    this.marksPending = [];
    this.realMark = 0;
  }
  /** his announced marks published and not yet settled; the one his cut lights (0: none) — publishing only */
  private marksPending: number[] = [];
  private realMark = 0;
  private abortPortal(ctx: SimContext, reason: string): void {
    void reason;
    this.enterLimbo(ctx); // cancelled at once; a safe point near the anchor, or a reset within unseenLimit
  }

  private cut(ctx: SimContext): void {
    this.presence = 1;
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    // a RISING cut from below a perched player reaches up to his chest (the same tell; the same roll answers it)
    const top = Math.max(this.pos.y + H, this.cutTargetY + 1.2);
    const w = { ...facingWedge(c, this.yaw, RONIN.stepStrike.range, RONIN.stepStrike.arcDeg, 0), yMin: this.pos.y, yMax: top };
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 20), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    // (announced marks) the real mark LIGHTS before the cut's damage; the decoys never will
    const lit = this.realMark;
    for (const id of this.marksPending) if (id !== lit) ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: id });
    this.marksPending = [];
    this.realMark = 0;
    if (lit) ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: lit });
    // how the player answered the cut decides what its opening is worth (RONIN_AI.cutOpening)
    let answer: 'waited' | 'connected' | 'through' = 'waited';
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) {
      if (!this.hitOnce.first(t.id)) continue;
      const dmg = this.stringIdx > 0 ? RONIN_AI.strings.damage[this.stringIdx - 1] : RONIN.stepStrike.damage;
      const res = this.deliverSpaced(ctx, t, makeHit(this, t, { kind: 'enemySlash', heavy: true, damage: dmg, knockback: 7 }));
      // THROUGH only for a DELIBERATE dodge: the refusal's reason, as the player reports it on the result
      if (ctx.player && t.id === ctx.player.id) answer = res?.evadedBy !== undefined && DELIBERATE_EVADES.includes(res.evadedBy) ? 'through' : 'connected';
    }
    if (lit) emitGroundTellEnd(ctx, this.id, lit); // (its one hurting tick is over)
    if (this.feint) this.feint.portals.forEach((f, k) => k !== this.feint!.realId && emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...f }, reason: 'feint' }, k));
    this.feint = null;
    this.fakePortals = [];
    this.markedYaw = null;
    this.lastCutEarned = answer === 'through' ? RONIN_AI.cutOpening.throughMul : answer === 'waited' ? RONIN_AI.cutOpening.waitedMul : null;
    // THE STRING GOES ON (not its last cut): he is bodyless at once (no window), the next portal opens after `gap` with
    // its mark; its landing is reserved with the squad now. No valid next spot / the squad refuses that moment → this
    // cut WAS the last: today's recovery (the opening) below.
    if (this.stringIdx > 0 && this.stringIdx < this.stringMax && ctx.player && ctx.player.alive()) {
      this.stringPrevSpot = { ...this.pos };
      const next = this.findStringSpot(ctx);
      const landAt = ctx.time + RONIN_AI.strings.gap + RONIN_AI.strings.mark;
      const sq = this.squad!;
      if (next && sq.canSlash(this.id, landAt)) {
        sq.cancelSlash(this.id);
        sq.reserveSlash(this.id, landAt);
        this.reserved = true;
        this.cutAt = landAt;
        this.stringIdx++;
        this.portal = next.pos;
        this.tellLen = RONIN_AI.strings.mark;
        this.cutTargetY = ctx.player.pos.y;
        this.vanishFrom = { ...this.pos };
        this.hitOnce = new HitOnce();
        this.exposedT = 0;
        this.setState('stepVanish');
        this.vanishLen = RONIN_AI.strings.gap;
        emitPortal(ctx, 'teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...next.pos }, duration: RONIN_AI.strings.gap }, 0);
        return;
      }
    }
    this.stringIdx = 0;
    this.reserved = false;
    this.exposedT = 0; // (rework) the opening is the recovery alone, worth what the answer earned
    this.recoverFor = RONIN.stepStrike.recover;
    this.setState('recover');
    this.cutMul = this.lastCutEarned; // (connected: null = the recovery's own × exposedDamageMul)
  }

  // ---------------------------------------------------------------- iai dash
  /** The dash path from here toward `tp`: supported, no solid before it has carried the blade to him. */
  private dashReaches(ctx: SimContext, tp: Vec3): boolean {
    const yaw = yawToward(this.pos, tp);
    const f = forwardFromYaw(yaw);
    const d = distXZ(this.pos, tp);
    if (d > RONIN.iaiDash.distance + RONIN.iaiDash.halfWidth) return false;
    if (tp.y - this.pos.y > 1.0) return false; // never under a perch: the blade must reach him
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z }, { x: tp.x, y: tp.y + CHEST, z: tp.z })) return false;
    let at = { ...this.pos };
    for (let s = 0.25; s <= Math.min(d, RONIN.iaiDash.distance) + 1e-9; s += 0.25) {
      const next = { x: this.pos.x + f.x * s, y: at.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, at, next)) return false;
      at = { x: next.x, y: ctx.physics.groundHeight(next.x, next.z, at.y + MOVE.stepHeight + 0.05).y, z: next.z };
    }
    return true;
  }

  /** One dash / walk step: the ground under the centre at most a step below, no hazard, no fire, in the arena. */
  private stepOk(ctx: SimContext, from: Vec3, next: Vec3): boolean {
    const g = ctx.physics.groundHeight(next.x, next.z, from.y + MOVE.stepHeight + 0.05);
    if (!Number.isFinite(g.y) || from.y - g.y > Math.max(MOVE.stepHeight, MOVE.snapDown) + 0.05) return false;
    if (hazardAt(ctx.physics, { x: next.x, y: g.y, z: next.z })) return false;
    return this.inArena(next) || !this.inArena(from);
  }

  /**
   * The dash's possible contact interval is [t0, t1] (the dash itself); refuse it while another member's landing falls
   * within slashSpacing of either end (the union covers [t0 − 0.25, t1 + 0.25]); reserve the PREDICTED contact (re-
   * predicted when his facing locks); and at contact the blade is withheld if another landing is too close (see
   * deliverSpaced). TODO: Squad.reserveInterval(key, ownerId, from, to) (on rn/enemies) reserves [t0, t1] outright.
   */
  private dashContactAt(ctx: SimContext, p: Actor, t0: number): number {
    const reach = Math.max(0, distXZ(this.pos, p.pos) - R - RONIN.iaiDash.halfWidth);
    return t0 + clamp(reach / (RONIN.iaiDash.distance / RONIN.iaiDash.time), 0, RONIN.iaiDash.time);
  }
  private startDash(ctx: SimContext, p: Actor): boolean {
    const sq = this.squad!;
    const t0 = ctx.time + RONIN.iaiDash.telegraph;
    const t1 = t0 + RONIN.iaiDash.time;
    if (!sq.canSlash(this.id, t0) || !sq.canSlash(this.id, t1)) return false;
    this.withdrawPriority(sq);
    this.pressT = 0; // (deck stall) an attack START
    this.lastStartPressed = this.pressed;
    this.lastPressView = this.pressView;
    this.pressView = 'mark';
    this.pressed = false;
    sq.reserveSlash(this.id, this.dashContactAt(ctx, p, t0));
    // the WHOLE possible contact window, so a later phantom landing is refused up front (phantom.intervalAllows; TODO:
    // Squad.reserveInterval once it is on main); the at-contact guard stays as the last resort
    reserveInterval(sq, this.id, t0, t1);
    this.reserved = true;
    this.attack = 'dash';
    this.hitOnce = new HitOnce();
    this.dashYaw = Infinity;
    this.dashCooldown = RONIN_AI.dashCooldown;
    this.wantYaw = yawToward(this.pos, p.pos);
    this.setState('dashWindup');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'rush', duration: RONIN.iaiDash.telegraph });
    return true;
  }

  private dashLineNow(): { a: Vec3; b: Vec3 } {
    const yaw = this.state === 'dash' || this.dashYaw !== Infinity ? (this.dashYaw === Infinity ? this.yaw : this.dashYaw) : this.yaw;
    const f = forwardFromYaw(yaw);
    const a = this.state === 'dash' && this.dashFrom ? this.dashFrom : this.pos;
    return { a: { ...a }, b: { x: a.x + f.x * RONIN.iaiDash.distance, y: a.y, z: a.z + f.z * RONIN.iaiDash.distance } };
  }

  /** The dash: distance / time m/s along the locked yaw, ≤ 0.25 m sub-steps, stops at solids and ledges; the blade
   *  sweeps the step (half-width) every step. */
  private dashStep(ctx: SimContext): void {
    const dt = ctx.dt;
    const h = Math.min(dt, this.dashLeft);
    this.dashLeft -= h;
    if (this.dashLeft <= 1e-9) this.dashLeft = 0;
    const f = forwardFromYaw(this.dashYaw);
    const speed = RONIN.iaiDash.distance / RONIN.iaiDash.time;
    const want = Math.max(0, Math.min(speed * h, RONIN.iaiDash.distance - this.dashTravelled));
    const start = { ...this.pos };
    const n = Math.max(1, Math.ceil(want / 0.25 - 1e-9));
    const s = want / n;
    for (let i = 0; i < n && s > 1e-9; i++) {
      const next = { x: this.pos.x + f.x * s, y: this.pos.y, z: this.pos.z + f.z * s };
      if (!this.stepOk(ctx, this.pos, next)) {
        this.dashStopped = true;
        break;
      }
      const before = { ...this.pos };
      const body: Body = { pos: this.pos, vel: { x: (f.x * s) / dt, y: 0, z: (f.z * s) / dt }, radius: R, height: H };
      const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      this.grounded = c.grounded;
      if ((c.grounded && isUnstandableTop(c.groundSolid)) || c.capStop) {
        this.dashStopped = true; // (a trunk / ward top under the line: the dash ends; the slide-off follows)
        break;
      }
      const moved = distXZ(before, this.pos);
      this.dashTravelled += moved;
      if (c.walls.length || moved < s * 0.5) {
        this.dashStopped = true;
        break;
      }
    }
    if (this.dashTravelled >= RONIN.iaiDash.distance - 1e-6) this.dashLeft = 0;
    const a = { x: start.x, y: start.y + CHEST, z: start.z };
    const b = { x: this.pos.x + f.x * 0.6, y: this.pos.y + CHEST, z: this.pos.z + f.z * 0.6 };
    for (const t of targetsInCapsule(ctx, a, b, RONIN.iaiDash.halfWidth, hostileTo(this.faction), { origin: { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z } })) {
      if (!this.hitOnce.first(t.id)) continue;
      this.deliverSpaced(ctx, t, makeHit(this, t, { kind: 'enemyRush', heavy: true, damage: RONIN.iaiDash.damage, knockback: 9 }));
    }
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- cancel / lock
  /** Stop whatever attack is in progress: every outstanding portal closes (`teleportCancelled` with its id), the
   *  reservation and the lock / priority are released, presence is normalised. */
  private cancelAttack(ctx: SimContext, reason: string): void {
    if (this.state === 'stepVanish' && this.portal)
      emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...(this.feint ? (this.feintCentre ?? this.portal) : this.portal) }, reason }, this.feint ? undefined : 0);
    if (this.state === 'stepTell' && this.feint) this.feint.portals.forEach((q, k) => emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...q }, reason }, k));
    else if (this.state === 'stepTell' && this.portal) emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...this.portal }, reason }, 0);
    if (this.state === 'evade' && this.evadeTo) emitPortal(ctx, 'teleportCancelled', { actorId: this.id, pos: { ...this.evadeTo }, reason });
    const sq = this.squad;
    if (sq && this.reserved) sq.cancelSlash(this.id);
    if (sq) cancelInterval(sq, this.id);
    this.reserved = false;
    this.releaseLock();
    this.attack = null;
    this.portal = null;
    this.fakePortals = [];
    this.feint = null;
    this.stringIdx = 0;
    this.markedYaw = null;
    this.dashLeft = 0;
    if (this.state !== 'evade') this.presence = 1;
  }
  /** Every Ronin strike: withheld if another squad member's landing is within slashSpacing of now (pre-mercy spacing). */
  private deliverSpaced(ctx: SimContext, t: Actor, hit: HitInfo): HitResultEx | null {
    const sq = this.squad;
    if (sq && !sq.canSlash(this.id, ctx.time)) return null;
    return deliverHit(ctx, t, hit);
  }
  private releaseLock(): void {
    const sq = this.squad;
    if (!sq) return;
    if (this.holdsLock) releaseTeleportLock(sq, this.id);
    this.withdrawPriority(sq);
    this.holdsLock = false;
  }

  // ---------------------------------------------------------------- body
  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number) {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { ...this.steer.wish };
    if (this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    const nonPhysical = this.bodyless(); // no collision integration, no separation of his own while he has no body
    if (this.state === 'dash' && this.dashLeft > 0 && !this.dashStopped) this.dashStep(ctx);
    // (sliding off a trunk / ward top: the shared helper's judged exit moves him; his own steering and guards stand aside)
    if (!nonPhysical && this.state !== 'dash' && this.state !== 'dead' && !this.topExit) {
      const rooted = this.state !== 'idle' && this.state !== 'return';
      const wx = rooted ? 0 : this.wish.x;
      const wz = rooted ? 0 : this.wish.z;
      const rate = NINJA.accel * dt;
      const dx = wx - this.vel.x;
      const dz = wz - this.vel.z;
      const l = Math.hypot(dx, dz);
      if (l <= rate) {
        this.vel.x = wx;
        this.vel.z = wz;
      } else {
        this.vel.x += (dx / l) * rate;
        this.vel.z += (dz / l) * rate;
      }
      applySeparation(ctx, this, { pos: this.pos, vel: this.vel, radius: R, height: H }, this.grounded);
      // never a voluntary step out of the arena, into a hazard or fire, or off a drop
      if (this.vel.x !== 0 || this.vel.z !== 0) {
        const next = { x: this.pos.x + this.vel.x * dt, y: this.pos.y, z: this.pos.z + this.vel.z * dt };
        if (!this.stepOk(ctx, this.pos, next) || fireField(ctx.physics).burns(ctx, next, 'enemy')) {
          this.vel.x = 0;
          this.vel.z = 0;
        }
      }
    }
    if (this.state === 'dead') {
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
    }
    if (this.state !== 'stagger' && this.state !== 'dash' && this.state !== 'dead' && !(this.state === 'dashWindup' && this.stateT >= 0.35)) {
      const rate = RONIN_AI.turnRate;
      const d = angleDiff(this.yaw, this.wantYaw);
      this.yaw = wrapAngle(this.yaw + clamp(d, -rate * dt, rate * dt));
    }
    if (nonPhysical) return;
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.state === 'dash' ? { x: 0, y: this.vel.y, z: 0 } : this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    // A TRUNK / WARD TOP IS NO SUPPORT (shared rule): never grounded there, he slides off by the helper's judged exit (clear,
    // safe footing; re-probed each step) and nothing of his starts until he stands on real ground again
    if ((c.capStop || (c.grounded && isUnstandableTop(c.groundSolid))) && offTrunkTop(c, body, ctx, { yaw: this.yaw, home: this.post })) {
      this.grounded = false;
      this.topExit = true;
    } else if (this.grounded) this.topExit = false;
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const t = this.stateT;
    switch (this.state) {
      case 'evade':
        return clamp(t / RONIN.evade.time, 0, 1);
      case 'stepVanish':
        return clamp(t / this.vanishLen, 0, 1);
      case 'stepTell':
        return clamp(t / this.tellLen, 0, 1);
      case 'dashWindup':
        return clamp(t / RONIN.iaiDash.telegraph, 0, 1);
      case 'dash':
        return clamp(1 - this.dashLeft / RONIN.iaiDash.time, 0, 1);
      case 'recover':
        return clamp(t / Math.max(this.recoverFor, 1e-6), 0, 1);
      case 'stagger':
        return clamp(t / RONIN.staggerTime, 0, 1);
      case 'dead':
        return clamp(this.deadTime / 1.2, 0, 1);
      default:
        return 0;
    }
  }
  private currentAnim(): AnimState {
    switch (this.state) {
      case 'dead':
        return 'dead';
      case 'evade':
      case 'stepVanish':
      case 'stepTell':
      case 'beat':
        return 'portal';
      case 'dashWindup':
        return 'windup';
      case 'dash':
        return 'thrust';
      case 'recover':
        return this.stateT < 0.12 && (this.attack === 'step' || this.attack === 'feint') ? 'attack' : 'recover';
      case 'stagger':
        return 'stagger';
      default:
        if (!this.grounded) return 'fall';
        return Math.hypot(this.vel.x, this.vel.z) > 0.3 ? 'walk' : 'idle';
    }
  }
  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    const windup = this.state === 'stepTell' || this.state === 'dashWindup';
    const v: CharacterView = {
      id: this.id,
      kind: 'shogun',
      boss: 'hollowRonin',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: this.bodyless() || this.state === 'evade' || this.presence < 0.5,
      hitFlash: this.health.flash01,
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: this.engaged && this.alive() ? (this.lost ? null : 1) : null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(windup ? { telegraph: this.state === 'stepTell' ? ('leap' as const) : ('rush' as const) } : {}),
      // a light hit during a wind-up makes him evade (the attack is cancelled): committed only once the strike is out
      telegraphCommitted: this.state === 'dash',
      exposed: this.exposed(),
      // the REAL remaining window: the post-teleport window and / or what is left of the recovery (step-strike 1.0 s,
      // iai 1.1 s), whichever is longer
      ...(this.exposed() && this.exposedLeft() > 0 ? { exposedLeft: this.exposedLeft() } : {}),
    };
    if (this.secondHalf) v.secondHalf = true; // his second-half look
    return v;
  }

  corpseExpired(): boolean {
    return false;
  }

  /** Tests / POC: start `kind` at the player now (squad rules apply; returns whether it started). */
  debugStartAttack(kind: Attack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.alive() || this.state === 'limbo') return false; // no body yet: refused before anything changes
    this.lastKnown = { ...p.pos };
    this.engage(ctx);
    this.cancelAttack(ctx, 'hit');
    this.setState('idle');
    this.exposedT = 0;
    if (kind === 'dash') return this.startDash(ctx, p);
    return this.tryPortalAttack(ctx, p.pos, kind, true);
  }
  /** Tests / POC: force a phase — his health at its threshold, his second-half look on, WITHOUT the beat (use a hit for
   *  the beat). */
  /** (test hook / POC) His half-health BEAT now, the real one (clamped at half, the 1 s untouchable change, the breath —
   *  and after it his wisps rise). Engaged and in phase 1 only. */
  debugBeat(ctx: SimContext): boolean {
    if (this.phase !== 1 || !this.engaged || this.state === 'dead') return false;
    this.health.hp = Math.min(this.health.hp, RONIN_AI.beat.at * this.health.max);
    this.phase = 2;
    this.startBeat(ctx);
    return true;
  }
  debugSetPhase(ctx: SimContext, phase: 1 | 2 | 3): void {
    if (phase >= 2 && this.phase === 1) {
      this.health.hp = Math.min(this.health.hp, (RONIN_REWORK2.beat ? RONIN_AI.beat.at : RONIN.feint.belowHpFrac) * this.health.max);
      this.phase = 2;
      this.secondHalf = RONIN_REWORK2.beat;
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 2, boss: 'hollowRonin' });
    }
    if (phase === 3 && this.phase === 2) {
      this.health.hp = Math.min(this.health.hp, RONIN_AI.strings.lastThird * this.health.max);
      this.phase = 3;
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 3, boss: 'hollowRonin' });
    }
  }
}

/** The player's fireball burst radius (shared FIRE once it carries it; plan §11.3: 3.5 m). */
const COMBAT_FIRE_BURST = ABILITY.fire.burstRadius;

interface PortalPlan {
  kind: Attack;
  portal: Vec3;
  fakes: Vec3[];
  tell: number;
  landAt: number;
  target: Vec3;
}

/**
 * `teleport` / `teleportCancelled` with an optional `portalId` (0 = the real portal, 1 / 2 = a feint's fakes): the field
 * is requested on the contract (one actor can show three portals at once); set here, the one place, until it lands.
 */
function emitPortal(ctx: SimContext, type: 'teleport', payload: Omit<GameEvents['teleport'], 'portalId'>, portalId?: number): void;
function emitPortal(ctx: SimContext, type: 'teleportCancelled', payload: Omit<GameEvents['teleportCancelled'], 'portalId'>, portalId?: number): void;
function emitPortal(ctx: SimContext, type: 'teleport' | 'teleportCancelled', payload: Record<string, unknown>, portalId?: number): void {
  const e = portalId === undefined ? payload : { ...payload, portalId };
  if (type === 'teleport') ctx.events.emit('teleport', e as GameEvents['teleport']);
  else ctx.events.emit('teleportCancelled', e as GameEvents['teleportCancelled']);
}

/** GameEvents.bossPhase is requested from the captain; until then it is emitted here (the one place), untyped. */
function emitBossPhase(ctx: SimContext, e: GameEvents['bossPhase']): void {
  ctx.events.emit('bossPhase', e);
}

export const createHollowRonin = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): HollowRonin => new HollowRonin(spawn, level, deps);
export const isHollowRonin = (a: Actor): a is HollowRonin => a instanceof HollowRonin;
void deg;
