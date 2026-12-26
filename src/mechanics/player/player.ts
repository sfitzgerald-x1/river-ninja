// The Player actor (3D): composes the parkour Motor + Health + an injected PlayerCombatModule and implements
// PlayerActor. Follows the per-step order, the receiveHit flow, the no-stale-state rules and the hazard rule of
// docs/mechanics/plan.md §1.1 (reference: shared/testing/stubs.ts StubPlayer).
import type { AbilityId, Awareness, CharacterView, Checkpoint, ControlCue, GameEvents, HitInfo, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { boxesOverlap, distXZ } from '../../core/math';
import { EVADED, Health, NO_HIT, WITHHELD, type EvadeReason, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { denseDepth } from '../shared/growth';
import { concealment, movementNoise, type PlayerCamera, type StealthProfile } from '../shared/perception';
import { arriveOnCap, isUnstandableTop } from '../shared/kinematics';
import { applySeparation, passesThroughBodies } from '../shared/separation';
import { stepArrival, watchArrivals } from '../shared/arrival';
import { canAttackIn, FREE, noCombat, type MotorDirective, type MotorView, type PlayerActor, type PlayerCombatModule, type PlayerHud, type PlayerOptions } from '../shared/player';
import { regenSuppressed } from '../shared/engagement';
import { MOVE, PLAYER, PLAYER_ID, REWARD, STEALTH, STEEP } from '../shared/tuning';
import { CrossingForecast } from './crossing';
import { Motor } from './motor';
import { openHeadings as openHeadingsAt, UNSTUCK_OPEN_MAX } from './enclosure';

/**
 * HEALTH (user: "Yes, no regen during fights" · "healing over time should be very slow, as to encourage killing
 * stealthily for health"): shared REWARD.regenOnlyUnengaged / regen.delay / regen.interval / checkpointHeals, and the
 * engagement rule is shared `regenSuppressed` (user: "Let slow regeneration run during boss fights": while a boss is in
 * its fight with him the trickle runs, escorts included; otherwise `anyEngaged` — a boss by its fight state at any
 * distance, any other hostile aware within REWARD.regen.engageRadius). Tests may override these (the regression against main's numbers).
 * All of this only while `regenByWaiting` is on; it is off in the game (the user, 2026-12-22).
 */
export const HEALTH_RULES = {
  regenByWaiting: REWARD.regenByWaiting,
  regenOnlyUnengaged: REWARD.regenOnlyUnengaged,
  regenDelay: REWARD.regen.delay,
  regenInterval: REWARD.regen.interval,
  checkpointHeals: REWARD.checkpointHeals,
};

/** On release from a spawn-in, an overlapping body moves the player up to this far (m) to the nearest free spot. */
/** createPlayer's options: the shared PlayerOptions plus `autoRespawn` (default true). */
/** `maxHp` (default `PLAYER.maxHp`): the starting maximum health in pips — the game passes `PLAYER.hearts.start` (kill-earned
 *  heart pips); later `GameEvents.maxHealthUp` sets it (see `onMaxHealthUp`). */
export type PlayerOptionsEx = PlayerOptions & { autoRespawn?: boolean; maxHp?: number };
const SPAWN_CLEAR_RADIUS = 1.5;

/** Combat overrides that replace only the UPPER body's pose (the motor still drives the legs): the view also
 *  publishes the motor's own animation for them (motorAnim). */
const UPPER_BODY: ReadonlySet<string> = new Set(['cast', 'throw', 'chargeWindup']);
/** v5.0: a failed boundary-water ('deepWater' zone) return search is retried every this many ticks while he is in it. */
const WATER_RETRY_TICKS = 10;
/** The unstuck net: a window this long (s) with under UNSTUCK_MOVE (m) of travel; boxed in = ≥ 3 heading quadrants pushed
 *  UNSTUCK_PUSH_S (s) each, each gaining under UNSTUCK_GAIN (m). */
const UNSTUCK_S = 2.0, UNSTUCK_MOVE = 0.3, UNSTUCK_PUSH_S = 0.15, UNSTUCK_GAIN = 0.1;
/** The net's SECOND, mode-independent test ("he is trying to leave and nothing moves him"): over UNSTUCK_TRY_S he pushed in
 *  ≥ 3 heading quadrants (UNSTUCK_PUSH_S each) and pressed jump / dodge / let-go (sneak) ≥ UNSTUCK_TRY_PRESSES times, and
 *  moved under UNSTUCK_MOVE — in ANY mode (a hang, mantle, climb, wall state, swim …). */
const UNSTUCK_TRY_S = 3.0, UNSTUCK_TRY_PRESSES = 2;
/** SLIDE-TOP (contract #470): on a flagged cap with EVERY exit blocked for this long (s), the validated safe return — an
 *  unstuck return (no damage, no hurt; it does not touch any enemy or hunt state). */
const SLIDE_TOP_BLOCK_S = 0.25;
/** The net's INSIDE test (the captain, 2026-12-23): his body has been over UNSTUCK_IN_D (m) deep in a solid for UNSTUCK_IN_S (s): a gate or
 *  a ward shut on him with every way out blocked. */
const UNSTUCK_IN_S = 0.5, UNSTUCK_IN_D = 0.02;
/** ... and where no valid pose was found, this much longer (s) until it is searched again: a failed search is a dear one. */
const UNSTUCK_IN_WAIT_S = 1.5;
/** THE LAST RESORT (the Lead and the captain, 2026-12-23): his body in a solid for this long in all, and the net has found no place for him: the
 *  game puts him back as a death does (`stuckInStone`, src/game/main.ts), unhurt. */
const STUCK_IN_STONE_S = 5;
/** ... and stepping out beside a solid never lifts him by more than this (m). */
const UNSTUCK_OUT_RISE = 1.0;
/** ... and a gate or ward guards the edge of its court that lies within this of it (m). */
const UNSTUCK_EDGE = 0.5;
/** The net's THIRD test, CONFINED (the Lead, d98b8f4a): over UNSTUCK_CONF_S he pushed in ALL FOUR stick quadrants
 *  (UNSTUCK_CONF_PUSH_S each in total) and pressed jump / dodge / let-go ≥ UNSTUCK_CONF_PRESSES times, and his PLAN position
 *  never left a disc of radius UNSTUCK_CONF_R (height ignored: a wall run up and a slide back down stay in it). */
const UNSTUCK_CONF_S = 8.0, UNSTUCK_CONF_PUSH_S = 0.3, UNSTUCK_CONF_PRESSES = 3, UNSTUCK_CONF_R = 1.0;
/** CONFINED OFF THE GROUND (the Lead, 139ce8da; the user's stair-foot loop): a stick direction (any) held for at least
 *  UNSTUCK_AIR_HELD of the window, ≥ UNSTUCK_AIR_PRESSES escape presses, on walkable ground under UNSTUCK_AIR_GROUND of it,
 *  never swimming, the same plan disc. */
const UNSTUCK_AIR_HELD = 0.5, UNSTUCK_AIR_PRESSES = 5, UNSTUCK_AIR_GROUND = 0.2;
/** …and ENCLOSED (the Lead, 21f67d0b): from a grounded pose inside the disc, a 1.2 m walk in each of 8 headings with the
 *  physics' own collision (step-up, slope limit, body clearance); a heading is OPEN when the walk ends ≥ 1.0 m away on
 *  walkable ground. The off-the-ground form returns only when fewer than UNSTUCK_OPEN_MAX are open (a plain wall leaves
 *  most open: a man jumping at a wall he hopes to climb is not returned). */
/** A return to the shore / an anchor's rings (not his trail: ground he walked) is never higher than the stuck height + this. */
const UNSTUCK_FALLBACK_RISE = 0.4;
/** The net's return TRAIL (the Lead, 8789395e): a safe pose every UNSTUCK_TRAIL_STEP (m) of grounded travel, the last
 *  UNSTUCK_TRAIL_N kept; a return goes at least UNSTUCK_RETURN_MIN (m, plan) from where he is stuck, or not at all. */
const UNSTUCK_TRAIL_STEP = 0.75, UNSTUCK_TRAIL_N = 12, UNSTUCK_RETURN_MIN = 1.0;

/** A refused hit: `EVADED` (no deflect spark) with its reason (shared HitResultEx.evadedBy). */
const refused = (by: EvadeReason): HitResultEx => ({ ...EVADED, evadedBy: by });

/** His feet inside a checkpoint's activate zone (bounds inclusive). */
const feetInBox = (p: Vec3, b: Box3): boolean =>
  p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
/**
 * Does he (feet at `feet`) REACH plain checkpoint `cp`? The one predicate for arming (`checkpoints`) and for keeping the
 * current id across an anchor reset (`resetHazardReturnAnchors`). Returns its rank — −1 for a zone hit (ahead of every
 * radius hit), else the plan distance within PLAYER.checkpointRadius (plan and height) — or null when he does not reach it.
 */
const reachRank = (cp: Checkpoint, feet: Vec3): number | null => {
  if (cp.activateZones?.some((b) => feetInBox(feet, b))) return -1;
  const d = distXZ(cp.pos, feet);
  return d <= PLAYER.checkpointRadius && Math.abs(cp.pos.y - feet.y) <= PLAYER.checkpointRadius ? d : null;
};

export class Player implements PlayerActor {
  readonly id: number;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  readonly health = new Health(PLAYER.maxHp, PLAYER.hitFlashTime);
  /** The concrete motor (debug HUD, tests); other modules use `motor` (MotorView). */
  readonly body: Motor;
  private combat: PlayerCombatModule;
  /** Ability states from combat's directive this step (they survive a dodge / parkour strip of the combat action). */
  private berserk = false;
  /** MotorDirective.vanish this step (the Phase step's 0.1 s blink): presence 0, untargetable. */
  private vanish = false;
  private phased = false;
  /** Directive in force for THIS step (view / receiveHit); FREE while hurt / dead, after respawn and from a dodge start. */
  private directive: MotorDirective = FREE;
  /** The `gateNudge` axis received since the last update (the gate controller steps after the Sim): handed to the
   *  motor for exactly one step, so the floor ends the step the events stop. */
  private nudgeNext: { x: number; z: number } | null = null;
  private perfectSerial = -1;
  private hidden = false;
  /** Seconds a thicket still gives the position away after an attack, a throw or a hit (STEALTH.thicketRevealTime). */
  private revealT = 0;
  /** Inside a 'thicket' zone after the last step (sprint / run rustle louder there). */
  private inThicket = false;
  /** CharacterView.crossingReady: the crossing whose trail flares after this step (player/crossing.ts). */
  readonly crossing = new CrossingForecast();
  private crossingReady: number | undefined = undefined;
  /** Motor.placements when it was set: put anywhere since (a respawn, a teleport), and it is over at once, before his next step. */
  private crossingReadyAt = 0;
  /** In DENSE growth after the last step (shared/growth.ts): concealed at every gait, to `hiddenRange` (his gait's). */
  private inDense = false;
  private hiddenRange: number | undefined = undefined;
  /** Really creeping on foot after the last step: not under Phase, Berserk or an attack still playing out. What `sneaking` says
   *  in dense growth, where it decides how close he gets (elsewhere it is the motor's sneak state, as before). */
  private creeping = false;
  /** The running roll began inside dense growth: it is heard as far as a run there. */
  private rollDense = false;
  private wasRolling = false;
  /** The third-person camera of the last step's input (perception.inPlayerView); null before the first step. */
  private cam: PlayerCamera | null = null;
  /** The motor's control cues of the last step (HudView.affordances). */
  private cues: ControlCue[] = [];
  /**
   * SPAWN-IN (GameEvents.playerSpawn, emitted by the game at start and on respawn): for `duration` s the body stands at
   * the spawn facing its yaw, presence ramps 0 → 1, all input is ignored (combat is not updated), hits evade, it is
   * hidden and silent and no hazard is processed. Without a playerSpawn event nothing changes.
   */
  private spawnT = 0;
  private spawnDur = 0;
  private pendingSpawn: GameEvents['playerSpawn'] | null = null;
  private deferredSpawn: GameEvents['playerSpawn'] | null = null;
  private spawnBus: SimContext['events'] | null = null;
  private noise = 0;
  private deadTime = 0;
  /** (v4.1) the last pose during a still Phase that overlapped no living body; steps left for separation to clear. */
  private lastClear: Vec3 | null = null;
  private unwedgeT = 0;
  /** REVEAL: how many times a reveal pushed him out of a body (tests). */
  revealPushes = 0;
  /** REVEAL: the length (m) of the last reveal push (tests). */
  revealLast = 0;
  /** REVEAL: a Phase was cleared outside his update (clearCombatState) — his next step counts as a Phase reveal. */
  private revealDue = false;
  private warnedUnsafeSpawn = false;
  /** v5.0: ticks until a failed boundary-water return search is retried (he swims meanwhile). */
  private waterRetryT = 0;
  /** Hazard returns made so far (boundary water and kill volumes alike; a probe for tests — a water return emits nothing). */
  hazardReturns = 0;
  /** UNSTUCK returns (the Lead's net): every one is a level bug to report — dev builds log the position. */
  unstuckReturns = 0;
  /** The stuck window: where it started, how long, airborne throughout, and per heading quadrant the time he pushed that
   *  way and the ground it gained. */
  private stuckWin = { x: 0, y: 0, z: 0, px: 0, pz: 0, t: 0, air: true, qt: new Float64Array(4), qd: new Float64Array(4), on: false };
  /** The second and third tests' samples, one per step (position, stick quadrant or −1, an escape key pressed, grounded,
   *  swimming): a preallocated ring — the mode-independent test reads its newest UNSTUCK_TRY_S, CONFINED its newest
   *  UNSTUCK_CONF_S. Nothing is allocated per step (review #408, finding 6). */
  private ring = new NetRing(1024);
  /** Scratch: per-quadrant push time, and a start pose for the enclosure probe (reused, never allocated per step). */
  private qtScratch = new Float64Array(4);
  private probeStart: Vec3 = { x: 0, y: 0, z: 0 };
  /** A gate nudge was received for THIS step (review #408, finding 3): the net does not run while the gate carries him. */
  private nudgedNow = false;
  /** The closed barriers' boxes (every closed gate / ward, static or dynamic, and every static solid touching one: the
   *  walls it closes against), rebuilt only when the level's solids or the dynamic list change (`dynamicVersion`). */
  private barrierList: Box3[] = [];
  /** Beside barrierList: the middle plane(s) that tell his side of each (sameSide). */
  private barrierPlanes: Plane[][] = [];
  private barrierLevel: unknown = null;
  private barrierCount = -1;
  private barrierVer = -1;
  /** The net's trail of safe grounded poses (newest last); the position last step (a jump of > 3 m is a reset: cleared). */
  private trail: Vec3[] = [];
  private trailPrev: Vec3 = { x: 0, y: 0, z: 0 };
  private trailPrevSet = false;
  /** M-RETURN 7: bodies the player passes through (a separation push from them was refused by a hazard) until clear. */
  private passThrough = new Set<number>();
  private regenT = 0;
  /** HEALTH: seconds since an enemy was last engaged with him (Infinity: never, or not counted). */
  private unengagedT = Infinity;
  /** Respawn point: the last checkpoint touched (initially the spawn). */
  respawnPoint: Vec3;
  /** Where a death would put him (PlayerActor.deathPoint; the net's limit). Reaching a shrine does not move `respawnPoint`, so without it the
   *  net knows only plain checkpoints and the start. Not set (no game shell): the search as it was. Null: before the first shrine, the start. */
  deathPoint: (() => Readonly<Vec3> | null) | null = null;
  checkpointId: number | null = null;

  /** Respawn by itself PLAYER.respawnDelay after death (default). False: the game owns the death beat — the dead body
   *  stays dead (stepped: knockback, gravity, collision, settling), until the game calls respawn(). */
  readonly autoRespawn: boolean;

  constructor(opts: PlayerOptionsEx) {
    this.id = opts.id ?? PLAYER_ID;
    this.autoRespawn = opts.autoRespawn ?? true;
    this.body = new Motor(this.id, opts.spawn, opts.yaw ?? 0);
    // bodies are solid to each other (shared/separation.ts): applied inside every free-moving collision move, with the
    // velocity the mode has just set, so running at a body stops at it; a dodge passes through
    this.body.beforeMove = (ctx, body, grounded) => {
      // (while spawning in the player is non-solid and immovable: no separation from bodies either way on its side)
      if (this.alive() && !this.spawning) this.separate(ctx, body, grounded);
    };
    this.respawnPoint = { ...opts.spawn };
    this.combat = opts.combat ?? noCombat();
    if (opts.maxHp !== undefined) this.health.max = this.health.hp = Math.max(1, Math.floor(opts.maxHp));
  }

  /**
   * M-RETURN 7: separation never pushes the PLAYER into a hazard. The push is applied, then judged against the pose
   * before it (the enemies' rule for themselves): a push that newly puts the body into a kill volume / deep water is
   * undone (the inward-velocity block stays), and the bodies it came from become pass-through for the player until he
   * is clear of each — so an occupied return anchor, or a shove toward a bank, never pushes him in, and a wedge between
   * bodies resolves when he walks out. Nothing is ever suppressed; the other bodies still separate from him themselves.
   */
  private separate(ctx: SimContext, body: { pos: Vec3; vel?: Vec3; radius: number; height: number }, grounded: boolean): void {
    // drop pass-through bodies he is clear of (or that are gone)
    for (const id of [...this.passThrough]) {
      const o = ctx.actors.find((a) => a.id === id);
      if (!o || !o.alive() || !this.overlaps(o)) this.passThrough.delete(id);
    }
    const ignore = (o: { id: number }) => this.passThrough.has(o.id);
    // M-RETURN 8: an exempt body is not a licence to walk THROUGH it — while they overlap, the part of the player's own
    // velocity toward its centre is removed (sideways and outward are free): he can leave the overlap, never cross it
    if (body.vel && !passesThroughBodies(this)) {
      // M-RETURN 9: against ALL exempt contacts together — the closest velocity in the cone of allowed directions
      // (v · n ≤ 0 for every exempt body's direction n): v itself, else its projection onto one boundary that
      // satisfies all the others, else zero; then verified. Never one projection per body in actor order (clipping
      // against one could steer him into another)
      const ns: { x: number; z: number }[] = [];
      for (const id of this.passThrough) {
        const o = ctx.actors.find((a) => a.id === id);
        if (!o) continue;
        const dx = o.pos.x - body.pos.x;
        const dz = o.pos.z - body.pos.z;
        const d = Math.hypot(dx, dz);
        if (d >= 1e-9) ns.push({ x: dx / d, z: dz / d });
      }
      if (ns.length) {
        const ok = (x: number, z: number) => ns.every((n) => x * n.x + z * n.z <= 1e-9);
        const vx = body.vel.x;
        const vz = body.vel.z;
        let best: { x: number; z: number } | null = ok(vx, vz) ? { x: vx, z: vz } : null;
        if (!best) {
          let keep = -Infinity;
          for (const n of ns) {
            const into = vx * n.x + vz * n.z;
            if (into <= 0) continue;
            const px = vx - n.x * into;
            const pz = vz - n.z * into;
            const k = px * vx + pz * vz; // (the closest projection keeps the most of v)
            if (ok(px, pz) && k > keep) {
              keep = k;
              best = { x: px, z: pz };
            }
          }
        }
        if (!best || !ok(best.x, best.z)) best = { x: 0, z: 0 };
        body.vel.x = best.x;
        body.vel.z = best.z;
      }
    }
    const before = { ...body.pos };
    const inHazard = () => ctx.physics.inZone(this.body.bounds(), 'killVolume') || ctx.physics.inZone(this.body.hazardBox(ctx.physics), 'deepWater');
    const was = inHazard();
    if (!applySeparation(ctx, this, body, grounded, { ignore })) return;
    if (was || !inHazard()) return;
    const sx = body.pos.x - before.x;
    const sz = body.pos.z - before.z;
    body.pos.x = before.x;
    body.pos.y = before.y;
    body.pos.z = before.z;
    // (exempt ONLY the bodies whose own push points toward the hazard — the player moved the rejected push's length
    //  along that body's own push direction would be in it; a bystander pushing along the bank is never exempted)
    const L = Math.hypot(sx, sz);
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || ignore(o) || !this.overlaps(o)) continue;
      const nx = before.x - o.pos.x;
      const nz = before.z - o.pos.z;
      const n = Math.hypot(nx, nz);
      if (n < 1e-9) continue;
      body.pos.x = before.x + (nx / n) * L;
      body.pos.z = before.z + (nz / n) * L;
      const toward = inHazard();
      body.pos.x = before.x;
      body.pos.z = before.z;
      if (toward) this.passThrough.add(o.id);
    }
  }

  /** This body overlaps `o` (vertical cylinders: radii from the body boxes, heights overlapping). */
  private overlaps(o: { pos: Vec3; bounds(): { min: Vec3; max: Vec3 } }): boolean {
    const me = this.body.bounds();
    const b = o.bounds();
    if (b.max.y <= me.min.y || b.min.y >= me.max.y) return false;
    const r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
    return Math.hypot(o.pos.x - this.body.pos.x, o.pos.z - this.body.pos.z) < BODY_SIZE.player.radius + r - 1e-6;
  }

  get motor(): MotorView {
    return this.body;
  }
  /** The motor's own vector (mutations move the player — tests and teleports rely on it). */
  get pos(): Vec3 {
    return this.body.pos;
  }
  get vel(): Vec3 {
    return this.body.vel;
  }
  get yaw(): number {
    return this.body.yaw;
  }
  bounds(): Box3 {
    return this.body.bounds();
  }
  alive(): boolean {
    return this.health.alive;
  }
  hp(): number {
    return this.health.hp;
  }
  maxHp(): number {
    return this.health.max;
  }
  /** The shrine bell (PlayerActor seam, src/game/shrines.ts): unlock a boss ability — forwarded to the combat module
   *  (idempotent there; a module without abilities ignores it). */
  grantAbility(id: AbilityId): void {
    this.combat.grantAbility?.(id);
  }
  /** A new run: lock every ability again and clear their cooldowns (forwarded to the combat module). */
  clearAbilities(): void {
    this.combat.clearAbilities?.();
  }
  /**
   * The bell's full restore (PlayerActor seam): HP to the maximum and combat's `refill` (shurikens, ability charges /
   * cooldowns); the regen timer restarts. Emits nothing (the game emits `abilityUnlocked`). A DEAD player is not
   * restored (only respawn brings him back; nothing changes); during the spawn-in he is alive and is restored. Hurt /
   * knockdown, the mercy window and an active ability are left as they are (a restore is not a reset).
   */
  restore(_ctx: SimContext): void {
    if (!this.alive()) return;
    this.health.hp = this.health.max;
    this.regenT = 0;
    this.combat.refill?.();
  }
  awareness(): Awareness {
    return 'unaware';
  }
  camera(): PlayerCamera | null {
    return this.cam;
  }

  stealth(): StealthProfile {
    if (this.spawning) return { sneaking: false, hidden: true, noiseRadius: 0, untargetable: true };
    // PHASE (still): invisible and undetectable — hidden, untargetable (so it also passes through bodies), silent
    const sneaking = this.inDense ? this.creeping : this.body.sneaking;
    if (this.phased) return { sneaking, hidden: true, untargetable: true, phased: true, noiseRadius: 0 };
    // VANISH (the Phase step's blink): untargetable — no body contact — without the still Phase's other rules
    const p: StealthProfile = { sneaking, hidden: this.hidden, noiseRadius: this.noise };
    if (this.vanish) p.untargetable = true;
    if (this.hidden && this.hiddenRange !== undefined) p.hiddenRange = this.hiddenRange;
    return p;
  }
  hud(): PlayerHud {
    const c = this.combat.hud();
    // control cues: the motor's (this step) + combat's, deduplicated in a stable order; none while dead or spawning in
    const live = this.alive() && !this.spawning;
    const affordances: ControlCue[] = [];
    if (live) for (const a of [...this.cues, ...(c.affordances ?? [])]) if (!affordances.includes(a)) affordances.push(a);
    return { ...c, hp: this.health.hp, maxHp: this.health.max, hidden: this.hidden && (!this.inDense || this.creeping || this.phased), dead: !this.alive(), affordances }; // (in dense growth only a sneak reads as hidden: a walk is seen from 6 m, a run from 12. The one exception is still Phase, which hides him whatever he does)
  }
  /** The directive in force this step (debug HUD). */
  currentDirective(): Readonly<MotorDirective> {
    return this.directive;
  }

  /**
   * Heal a LIVING player by up to `pips`, never above the maximum (ink caches, plan §11.11). Returns the pips actually
   * healed — 0 at full HP or when dead. Emits nothing (the game emits `pickup`).
   */
  heal(pips: number): number {
    if (!this.alive() || !(pips > 0)) return 0;
    const before = this.health.hp;
    this.health.hp = Math.min(this.health.max, before + Math.floor(pips));
    return this.health.hp - before;
  }

  /** Drop everything combat asked for and every stealth output (hurt / death / respawn / dodge start). */
  private clearCombatState(): void {
    // (REVEAL: a Phase cleared here — a hit during another actor's update, a hazard, a respawn — is still a Phase reveal:
    //  resolved at the start of his next step)
    if (this.phased || this.vanish) this.revealDue = true;
    this.directive = FREE;
    this.berserk = false;
    this.vanish = false;
    this.phased = false;
    this.hidden = false;
    this.noise = 0;
  }

  respawn(pos: Vec3, ctx: SimContext, checkpoint?: Vec3): void {
    this.passThrough.clear();
    this.insideT = this.stoneT = 0;
    this.waterRetryT = 0;
    this.body.reset(pos, ctx.physics);
    this.trail.length = 0;
    this.ring.clear();
    this.health.reset();
    // P-ANCHORS: a respawn at an explicit pose moves every hazard-return anchor there (a hazard soon after must return
    // him near where he respawned, never back to an older shoreline / checkpoint) — once he is alive again
    this.lastPhysics = ctx.physics;
    this.resetHazardReturnAnchors(checkpoint);
    this.deadTime = 0;
    this.regenT = 0;
    this.unengagedT = Infinity;
    this.perfectSerial = -1;
    this.clearCombatState();
    this.combat.interrupt('respawn');
    ctx.events.emit('playerRespawn', { pos: { ...this.body.pos } });
    // a spawn event that arrived while dead starts now, from where the respawn placed the body
    if (this.deferredSpawn) {
      const e = this.deferredSpawn;
      this.deferredSpawn = null;
      this.onSpawn({ ...e, pos: { ...this.body.pos } });
    }
  }

  /**
   * P-ANCHORS: put EVERY hazard-return anchor at the nearest VALID return pose to where the player is now (the current
   * pose when it validates; else the nearest within MOVE.safeReturnRadius — the RETURN_POSE rules, as the return search
   * applies them). The anchors the return search consults, all of them (add any new one here):
   *   - motor `shore`      — the last dry, hazard-free grounded pose (the search's first base)
   *   - motor `lastSafe`   — the last safe ground (its second base)
   *   - `respawnPoint`     — the checkpoint anchor (copied to the motor's `checkpoint` before every search; also where an
   *                          auto-respawn puts him) — and `checkpointId` is cleared (no plain checkpoint is current)
   *   (the level spawn is the search's last base: level data, not an anchor — unchanged)
   * Idempotent; no event, no heal, no change to velocity, abilities or health. When nothing near validates (in the air
   * over a pit, in deep water…) nothing changes: the previous anchors stay, so this call never makes a hazard lethal.
   * Uses the physics of the last simulated step; before any step it takes effect at the start of the next one.
   * - DEAD: ignored (the corpse is never an anchor; `respawn` calls it once he is alive again).
   * - Standing inside the CURRENT plain checkpoint's radius, `checkpointId` is kept (the anchors still move), so calling
   *   it every tick there is harmless — no re-emitted id.
   * - Called AIRBORNE, wall-running, climbing or mid-mantle: the anchors go to the valid ground BELOW the body (lower than
   *   the ledge he is on, if any) — the search starts from the feet's column, not from the ledge.
   * - ORDER: call it after the player is PLACED and alive. A zero-duration `playerSpawn` queued and then this hook
   *   called before the next step does not work — the pending reset runs at the start of that step, BEFORE the pending
   *   spawn places him — so call it after the step that placed him (or use `respawn`, which does it itself).
   */
  resetHazardReturnAnchors(checkpoint?: Vec3): void {
    if (!this.alive()) return;
    const ph = this.lastPhysics;
    if (!ph) {
      this.pendingAnchorReset = true;
      this.pendingCheckpoint = checkpoint;
      return;
    }
    this.pendingAnchorReset = false;
    this.respawnPoint = { ...this.body.resetReturnAnchors(ph, checkpoint) };
    // (review S2: a spawn-style baseline — no plain checkpoint is "current" any more, so the next one he reaches, the
    //  same id he held before included, takes over and emits its id once; this call itself emits nothing — but while he
    //  REACHES the current one — its radius or one of its activateZones, the arming predicate — it stays current, so a
    //  caller calling this every tick there is harmless: no second event, no anchor overwrite on the next tick)
    const cur = this.checkpointId === null ? null : ph.level.checkpoints.find((c) => c.id === this.checkpointId && !c.shrine && c.bossExit === undefined);
    if (!cur || reachRank(cur, this.body.pos) === null) this.checkpointId = null;
  }
  private lastPhysics: SimContext['physics'] | null = null;
  private pendingAnchorReset = false;
  private pendingCheckpoint: Vec3 | undefined = undefined;
  /** Returns made while his anchors are an unproven placement (Motor.anchorsUnproven): where and when. */
  private readonly unprovenReturns: { x: number; z: number; t: number }[] = [];

  /** Teleport without healing or events (POC T key). Ignored while dead (use respawn). */
  teleport(pos: Vec3, ctx: SimContext, yaw?: number): void {
    if (!this.alive()) return;
    this.body.reset(pos, ctx.physics, yaw);
    this.trail.length = 0;
    this.ring.clear();
    this.clearCombatState();
  }

  /** Seconds since death (0 while alive) — the game's death beat / HUD can time the 'Fallen' card on it. */
  get timeDead(): number {
    return this.alive() ? 0 : this.deadTime;
  }

  private die(ctx: SimContext, knockback?: Vec3): void {
    this.body.die(knockback);
    this.deadTime = 0;
    this.clearCombatState();
    this.combat.interrupt('dead');
    ctx.events.emit('playerDied', { pos: { ...this.body.pos } });
  }

  /**
   * Subscribe to the game events the Player reacts to (playerSpawn). Idempotent per bus. The game must call it right
   * after `sim.add(player)` — `player.bindEvents(sim.events);` — so a spawn emitted before the first fixed update is
   * not lost (review B3); update() binds too as a fallback.
   */
  bindEvents(events: SimContext['events']): void {
    if (this.spawnBus === events) return;
    this.spawnBus = events;
    watchArrivals(events); // (before the game announces its start: ranged enemies ask `justArrived`)
    events.on('playerSpawn', (e) => this.onSpawn(e));
    // the door-line rule (the captain's GateController): addressed to him, for the next step only
    events.on('gateNudge', (e) => {
      if (e.actorId === this.id) this.nudgeNext = { x: e.dir.x, z: e.dir.z };
    });
    events.on('maxHealthUp', (e) => this.onMaxHealthUp(e));
  }

  /**
   * KILL-EARNED HEART PIPS (GameEvents.maxHealthUp, emitted by the game): the event's `maxHp` is the truth (a reload may
   * lower it) — the maximum becomes it and HP is clamped to it. `gained: true` (a kill threshold) also heals the new pip
   * (HP + 1, never above the new max) — a DEAD player ignores that heal. `gained: false` (after a start / resume / restore)
   * sets the maximum only: a resume fills him as it always has, never twice. Emits nothing: the game's event is what the
   * HUD draws (`heal`'s source union has no 'heart' — see the report).
   */
  private onMaxHealthUp(e: GameEvents['maxHealthUp']): void {
    if (!(e.maxHp >= 1)) return;
    const h = this.health;
    h.max = Math.floor(e.maxHp);
    if (e.gained && this.alive()) h.hp += 1;
    h.hp = Math.min(h.hp, h.max);
  }

  private onSpawn(e: GameEvents['playerSpawn']): void {
    const ev = { ...e, pos: { ...e.pos } };
    // delivered while dead: deferred until the respawn (presence is not held at 0 through the death delay)
    if (!this.alive()) {
      this.deferredSpawn = ev;
      return;
    }
    this.pendingSpawn = ev;
    // duration ≤ 0: an immediate reset with no input lock at all
    this.spawnDur = Math.max(0, e.duration);
    this.spawnT = this.spawnDur;
  }

  /** Inside a spawn-in sequence (presence < 1). */
  get spawning(): boolean {
    return this.spawnT > 0 || (this.pendingSpawn !== null && this.pendingSpawn.duration > 0);
  }

  /** What the running `health.invuln` window came from: a hit's mercy, or a kill-volume return's grace. */
  private invulnBy: 'mercy' | 'grace' = 'mercy';

  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    if (this.spawning) return refused('spawn'); // stepping out of the ink swipe: not there yet
    if (this.body.dodgeInvulnerable) {
      if (this.perfectSerial !== this.body.dodgeSerial) {
        this.perfectSerial = this.body.dodgeSerial;
        ctx.events.emit('perfectDodge', { id: this.id, pos: { ...this.body.pos } });
      }
      return refused(this.body.mode === 'airDash' ? 'airDash' : 'roll');
    }
    // BERSERK: every hit is refused — enemy hits, burning-ground 'hazard' ticks, everything: no damage, no hitstun, no
    // knockback, no stagger; not applied (the attacker's hit deflects: no `evaded`)
    if (this.berserk) return { ...NO_HIT, evadedBy: 'berserk' };
    if (this.health.invuln > 0) return refused(this.invulnBy);
    if (this.directive.invulnerable) {
      // combat's protection: an assassination's, a finisher's (both carry their anim), else a Phase step's i-frames
      const a = this.directive.anim?.anim as string | undefined;
      return refused(a === 'finisher' ? 'finisher' : a === 'assassinate' ? 'assassinate' : 'phase');
    }
    if ((hit as MechanicsHitInfo).conditional) return WITHHELD; // asked, not hit: he would have taken it (nothing applied)
    this.invulnBy = 'mercy';
    const r = this.health.damage(hit.damage, PLAYER.hurtInvuln);
    this.regenT = 0;
    this.revealT = STEALTH.thicketRevealTime; // a hit gives a thicket position away
    ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
    if (r.killed) this.die(ctx, hit.knockback);
    else {
      // Captain + Lead ruling (24 Dec): an enemy arrow hitting a climbing, hanging, or mantling player costs its heart
      // and mercy time without breaking his hold or moving him; every other hit kind knocks him off as before.
      const keepHold = hit.kind === 'enemyArrow' && (this.body.mode === 'climb' || this.body.mode === 'ledgeHang' || this.body.mode === 'mantle');
      if (!keepHold) this.body.hurt(hit.knockback, hit.heavy);
      this.clearCombatState();
      this.combat.interrupt('hurt');
      // REVEAL (a hit ends the Phase — usually inside ANOTHER actor's update, after his own step): resolve the overlap
      // NOW, under the same rules (outward / the perpendiculars / his own side, never through the centre, a face, a drop
      // or onto a top; at most the two radii + the skin), before the step publishes his view — not one tick later. Safe
      // inside the attacker's update: this hit has just started PLAYER.hurtInvuln, so every later hit volume this tick
      // (this attacker's or anyone's) is refused wherever he now stands; and the reveal is consumed here, so his next
      // step does not push him again.
      if (this.revealDue) {
        this.revealDue = false;
        this.revealOut(ctx);
      }
    }
    return { applied: true, damage: r.damage, killed: r.killed };
  }

  update(ctx: SimContext): void {
    this.crossingReady = undefined; // (set again at the end of the step while the forecast says so)
    const dt = ctx.dt;
    const m = this.body;
    this.cam = { pos: { ...ctx.input.cameraPos }, yaw: ctx.input.cameraYaw };
    this.bindEvents(ctx.events); // (fallback: idempotent — the game binds right after sim.add)
    if (!this.pendingSpawn) stepArrival(ctx.events, this); // (he has just appeared: is he under way? shared/arrival.ts; not before he is placed)
    this.lastPhysics = ctx.physics;
    const nudge = this.nudgeNext;
    this.nudgeNext = null;
    this.nudgedNow = !!nudge && this.alive();
    m.gateNudge = null;
    if (this.pendingAnchorReset) this.resetHazardReturnAnchors(this.pendingCheckpoint);
    if (this.pendingSpawn && this.pendingSpawn.duration <= 0 && this.alive()) {
      // an instant spawn: place and carry on this very step, nothing locked
      const e = this.pendingSpawn;
      this.pendingSpawn = null;
      m.reset(e.pos, ctx.physics, e.yaw);
      this.clearCombatState();
      this.combat.interrupt('respawn');
      this.settleSpawn(ctx);
    }
    if (this.spawning && this.alive()) return this.spawnStep(ctx);
    // REVEAL: was he hidden by PHASE coming into this step (the still Phase, or the Phase step's blink)? — compared below,
    // once this step's flags are final. (Dodge / air-dash i-frames are NOT a reveal: a roll through a body keeps the
    // ordinary separation exactly.) A hit that ended the Phase during ANOTHER actor's update is caught here, on his next
    // step: this.phased still reads the last step's directive until then.
    const phaseBefore = this.alive() && (this.phased || this.vanish || this.revealDue);
    this.revealDue = false;
    // 1. timers: health, respawn, regen, checkpoints
    this.health.tick(dt);
    this.revealT = Math.max(0, this.revealT - dt);
    if (m.mode === 'dead') {
      this.directive = FREE;
      this.hidden = false;
      this.noise = 0;
      this.deadTime += dt;
      // (no hazard processing while dead: a body that dies in / falls into deep water or a kill volume just sinks / stays)
      if (this.autoRespawn && this.deadTime >= PLAYER.respawnDelay - 1e-9) this.respawn(this.respawnPoint, ctx);
      else m.step(ctx, ctx.input, FREE);
      this.hooks().tickClocks?.(ctx); // (v4.3: combat is not updated while dead — its ability clocks still run)
      return;
    }
    // one-time placement + ground support BEFORE combat reads the motor (first update; respawn resolves its own)
    m.prepare(ctx.physics, ctx.dt); // also hands the motor this step's dt (MotorView.jumpBuffered projects through it)
    this.regen(ctx);
    this.checkpoints(ctx);
    // 2. combat decides (not consulted while hurt: the directive is FREE, and only combat's clocks run — v4.3)
    const consulted = m.mode !== 'hurt';
    // (v4.4 H3: a snap answer is visible only in the afterMotor of the step that produced it — never to update)
    m.snapResult = undefined;
    const hp0 = this.health.hp;
    let d = (this.directive = consulted ? this.combat.update(ctx, this, m) : FREE);
    if (!consulted) this.hooks().tickClocks?.(ctx);
    // v4.4 H2: a hit taken INSIDE update (hurt or death) cancels the directive's move: the motor does not execute its
    // phaseStep / snapTo (snapResult 'blocked'), combat still gets its one afterMotor, and the blink is not published
    const moves = !!(d as { phaseStep?: unknown }).phaseStep || !!d.snapTo;
    const cancelled = consulted && moves && (this.health.hp < hp0 || !this.alive() || (m.mode as string) === 'hurt' || (m.mode as string) === 'dead');
    if (cancelled) d = this.directive = { ...d, phaseStep: undefined, snapTo: undefined, vanish: undefined } as MotorDirective;
    // v4.4 H1: the still Phase (and Berserk) of THIS step's directive is in force during the motor's step — its body
    // contact (separation inside the move) reads it; only the blink that depends on a successful snap waits for afterMotor
    const wasPhased = this.phased;
    this.berserk = !!d.berserk;
    this.phased = !!d.phased;
    this.vanish = !!(d as { vanish?: boolean }).vanish && !(d as { phaseStep?: unknown }).phaseStep && !d.snapTo;
    // 3. motor (a dead player is exempt from the door-line nudge: the dead branch above returned)
    m.gateNudge = nudge && this.alive() ? nudge : null;
    const before = { ...m.pos };
    if (ctx.level.crossings) this.crossing.before(m);
    m.enemiesAlerted = this.hasAlertedEnemy(ctx);
    const res = m.step(ctx, ctx.input, d);
    if (m.gateNudge && this.alive()) m.nudgeDisplace(ctx, before);
    m.gateNudge = null;
    if (cancelled) m.snapResult = 'blocked';
    // v4.3: combat commits a move's cost and effects once the motor has answered (snapResult for this step's phaseStep /
    // snapTo) — in this same step, BEFORE anything the Player derives from combat for it (the ability flags below,
    // the stealth profile, the view, i-frames read by later actors' hits) is read
    if (consulted) this.hooks().afterMotor?.(ctx, this, m);
    this.berserk = !!d.berserk;
    this.phased = !!d.phased;
    this.vanish = !!(d as { vanish?: boolean }).vanish;
    // REVEAL (abilities review): on the step he turns SOLID to bodies again — whatever ended it — his overlap with every
    // living body is resolved NOW, before his view is published and before any later actor tests a hit on him
    if (phaseBefore && this.alive() && !this.phased && !this.vanish && !passesThroughBodies(this)) this.revealOut(ctx);
    // (v4.1) a still Phase that ends wedged inside another body: separation gets 3 steps to clear it, else the player
    // returns to the last pose he stood in while phased that overlapped no living body (now only when the reveal found
    // no valid pose)
    if (wasPhased && !this.phased && this.lastClear && this.wedged(ctx)) this.unwedgeT = 3;
    if (res.dodgeStarted) {
      // the dodge cancels the combat action: its anim / invulnerability / noise must not linger (abilities do)
      this.directive = this.berserk || this.phased ? { ...FREE, ...(this.berserk ? { berserk: true, invulnerable: true } : {}), ...(this.phased ? { phased: true } : {}) } : FREE;
      this.combat.interrupt('dodge');
    } else if (res.modeChanged && !canAttackIn(m.mode) && !['hurt', 'dead'].includes(m.mode as string)) {
      this.combat.interrupt('parkour');
      // the cancelled action is gone for the rest of this step too; only the lock-on survives
      const keep: MotorDirective = { ...FREE };
      if (d.targetId !== undefined) keep.targetId = d.targetId;
      if (d.faceYaw !== undefined) keep.faceYaw = d.faceYaw;
      if (this.berserk) {
        keep.berserk = true;
        keep.invulnerable = true;
      }
      if (this.phased) keep.phased = true;
      this.directive = keep;
    }
        // hazards: −1 pip (not during the mercy window), back to safe ground (dead only at 0 HP)
    const b = m.bounds();
    const killing = ctx.physics.inZone(b, 'killVolume') || m.pos.y < ctx.level.bounds.min.y + 2;
    const water = !killing && ctx.physics.inZone(m.hazardBox(ctx.physics), 'deepWater');
    if (!water) this.waterRetryT = 0;
    // v5.0 (user ruling: WATER NEVER HURTS THE PLAYER): a 'deepWater' zone is boundary water — "the current" returns
    // him to the last safe ground (the same search and pose rules) with no pip, no playerDamaged, no hurt, no mercy
    // window; combat is interrupted as 'hazard' only (buffered attacks dropped, a still Phase ends), never as 'hurt'.
    // A failed search costs nothing: he stays and swims, and it is retried every WATER_RETRY_TICKS while he is in it.
    // (A kill volume / the kill plane wins over water: unchanged below.)
    if (water) {
      if (this.waterRetryT > 0) this.waterRetryT--;
      else {
        const safe = this.findReturn(ctx);
        if (!safe) this.waterRetryT = WATER_RETRY_TICKS - 1;
        else {
          m.reset(safe, ctx.physics, m.yaw, true); // (the validated pose as is — no second placement)
          this.hazardReturns++;
          ctx.events.emit('playerReturned', { pos: { ...safe }, reason: 'water' });
          this.combat.interrupt('hazard' as Parameters<PlayerCombatModule['interrupt']>[0]);
          this.phased = false;
          if (this.berserk) return; // (the ability and the action carry on, as for every hazard return)
          this.clearCombatState();
          return;
        }
      }
    }
    if (killing) {
      // M-RETURN 6: decide lethal-or-normal BEFORE emitting anything — the last pip dies without a search; otherwise the
      // return pose is found first, and no pose anywhere is ONE damage event (all remaining HP) + ONE death (Berserk or
      // not: it is not a hit). Berserk: the hazard still returns him to safe ground, without a pip (ABILITY.berserk.hazardReturn)
      const pip = this.health.invuln <= 0 && !this.berserk;
      if (pip && this.health.hp <= PLAYER.hazardDamage) return this.hazardDeath(ctx, false);
      const safe = this.findReturn(ctx);
      if (!safe) return this.hazardDeath(ctx, true);
      if (pip) {
        this.invulnBy = 'grace';
        const r = this.health.damage(PLAYER.hazardDamage, PLAYER.hurtInvuln);
        this.regenT = 0;
        ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
      }
      m.reset(safe, ctx.physics, m.yaw, true); // (M-RETURN 4: the validated pose as is — no second placement)
      this.hazardReturns++;
      ctx.events.emit('playerReturned', { pos: { ...safe }, reason: 'hazard' });
      // (a hazard return ends a still Phase — combat decides what else 'hazard' ends)
      this.combat.interrupt('hazard' as Parameters<PlayerCombatModule['interrupt']>[0]);
      this.phased = false;
      if (this.berserk) return; // (no hurt: the ability and the action carry on)
      this.clearCombatState();
      this.combat.interrupt('hurt');
      return;
    }
    // UNSTUCK (the Lead's net): a body wedged where it can make no progress is returned to safe ground — no damage, the
    // deep-water return's path. AFTER this step's hazards (review #408, finding 1): a kill volume or the kill plane is
    // resolved first (above: a return or a death), and in boundary water the current is his return — a return never saves
    // a death in progress
    if (!water && this.unstuck(ctx)) return;
    if (this.phased && !this.wedged(ctx)) this.lastClear = { ...m.pos };
    if (this.unwedgeT > 0) {
      if (!this.wedged(ctx)) this.unwedgeT = 0;
      else if (--this.unwedgeT === 0) {
        // (v4.2: the stored clear pose re-validated now — a new body or hazard there → the nearest valid clear pose within
        //  1.5 m, swept from here; none → stay and let separation work)
        const t = m.unwedgeTarget(this.lastClear);
        if (t) m.reset(t, ctx.physics, m.yaw, true);
      }
    }
    // 4. stealth outputs
    const dd = this.directive;
    // thicket (plan §9.1): hidden standing, walking, running or sprinting; grass only while sneaking. Revealed while
    // attacking / throwing, and in a thicket for thicketRevealTime after an attack, a throw or a hit.
    // judged on the ORIGINAL combat directive `d` (an attack + dodge on one step still emits the swipe even though the
    // directive in force became FREE); quiet poses (assassinations) never reveal
    const revealing = !!d.anim && !d.quiet;
    if (revealing) this.revealT = STEALTH.thicketRevealTime;
    const wasDense = this.inDense;
    const cover = concealment(ctx.physics, b, m.sneaking, denseDepth(ctx, m.pos));
    this.inThicket = cover === 'thicket';
    this.inDense = cover === 'dense';
    const rolling = m.mode === 'dodge';
    if (rolling && !this.wasRolling) this.rollDense = wasDense;
    this.wasRolling = rolling;
    // dense growth: how far off he is seen, by his gait (anything faster than a walk, or off the ground at speed, is a run)
    const D = STEALTH.dense;
    this.creeping = m.sneaking && !this.phased && !this.vanish && !this.berserk && !(dd.anim && !dd.quiet && !d.quiet);
    this.hiddenRange = !this.inDense ? undefined : this.creeping ? D.seenSneak : m.crouchSprinting ? D.seenWalk : rolling || m.speedXZ() > MOVE.walkSpeed + 0.25 ? D.seenRun : D.seenWalk;
    const revealed = revealing || ((this.inThicket || this.inDense) && this.revealT > 0);
    this.hidden = cover !== null && !revealed;
    // MotorDirective.quiet (assassinations): the motor's own noise is 0; only the directive's noise counts
    const quiet = dd.quiet || d.quiet; // (d: the directive the motor stepped with, before any interrupt strip)
    this.noise = this.phased ? 0 : Math.max(quiet ? 0 : this.moveNoise(res.landImpact), dd.noise ?? 0);
    if (this.phased) this.hidden = true;
    this.cues = m.affordances(ctx.input, ctx);
    this.crossingReadyAt = m.placements;
    if (ctx.level.crossings) this.crossingReady = this.crossing.update(ctx, m, this.directive, (n) => this.hooks().phasePressIn?.(n) ?? false);
  }

  /** One step of the spawn-in: stand at the spawn, no input, nothing combat; at its end no buffered action fires. */
  /** The optional combat hooks (shared PlayerCombatModule.afterMotor / tickClocks; typed here until the shared types land). */
  private hooks(): {
    afterMotor?: (ctx: SimContext, self: Player, motor: Motor) => void;
    tickClocks?: (ctx: SimContext) => void;
    /** Would a fresh directional Phase press commit at once `steps` fixed steps from now, nothing else pressed? */
    phasePressIn?: (steps: number) => boolean;
  } {
    return this.combat as never;
  }

  private spawnStep(ctx: SimContext): void {
    const m = this.body;
    if (this.pendingSpawn) {
      const e = this.pendingSpawn;
      this.pendingSpawn = null;
      m.reset(e.pos, ctx.physics, e.yaw); // (ground-snapped; clears every motor buffer)
      this.clearCombatState();
      // pick 2: the interval before this step runs on the OLD clocks first (an active Berserk ages, THEN the spawn's
      // interrupt ends it — its cooldown reads its full value on this frame, not one tick less); still once per step
      this.hooks().tickClocks?.(ctx);
      this.combat.interrupt('respawn');
    } else this.hooks().tickClocks?.(ctx); // (v4.3: combat is not updated during the spawn-in — its ability clocks still run)
    this.health.tick(ctx.dt);
    this.spawnT = Math.max(0, this.spawnT - ctx.dt);
    const none = { ...emptyInput(), cameraYaw: ctx.input.cameraYaw, cameraPitch: ctx.input.cameraPitch, cameraPos: ctx.input.cameraPos, aimDir: ctx.input.aimDir };
    m.prepare(ctx.physics, ctx.dt);
    m.step(ctx, none, FREE);
    this.directive = FREE;
    this.hidden = true;
    this.noise = 0;
    if (this.spawnT <= 0) this.settleSpawn(ctx); // (release: never left inside another body)
    // (the sequence ends with no press pending: the motor only ever saw empty input, combat was not updated)
  }

  /**
   * On release from the spawn-in: when another living body overlaps the player, move the PLAYER (never the other body)
   * to the nearest free standable spot within spawnClearRadius — rings of 0.25 m, 16 bearings, deterministic.
   */
  private settleSpawn(ctx: SimContext): void {
    const m = this.body;
    const R = BODY_SIZE.player.radius;
    const clear = (x: number, z: number): boolean =>
      ctx.actors.every((a) => a === this || !a.alive() || Math.hypot(a.pos.x - x, a.pos.z - z) >= R + this.radiusOf(a) - 1e-6);
    if (clear(m.pos.x, m.pos.z)) return;
    for (let ring = 1; ring * 0.25 <= SPAWN_CLEAR_RADIUS + 1e-9; ring++)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = m.pos.x + Math.sin(a) * ring * 0.25;
        const z = m.pos.z + Math.cos(a) * ring * 0.25;
        const g = ctx.physics.groundHeight(x, z, m.pos.y + MOVE.stepHeight);
        if (Math.abs(g.y - m.pos.y) > MOVE.stepHeight) continue;
        // (M-RETURN audit: the reset's footprint placement must not lift the body up a wall)
        const pos = m.placeBounded({ x, y: g.y, z }, ctx.physics);
        if (!pos || !ctx.physics.isFree(m.bounds(undefined, pos)) || !clear(x, z)) continue;
        m.reset(pos, ctx.physics, m.yaw);
        return;
      }
  }

  /**
   * REVEAL (a PHASE reveal only): push the PLAYER (never the other body) out of every living, solid body he overlaps —
   * Motor.revealPose: outward along the line from its centre by exactly the overlap + a skin, else the two
   * perpendiculars, else the nearest valid pose on HIS OWN SIDE of the body within his radius + the body's + the skin —
   * never through its centre; never into a solid, a hazard, across a wall / ward / seal face, off a deeper drop or onto a
   * trunk / ward top. His velocity and motor mode are untouched (no hurt, no fall state). No overlap: nothing changes. No
   * valid pose: the ordinary separation and the v4.1 unwedge timer, as before.
   */
  private revealOut(ctx: SimContext): void {
    const m = this.body;
    const me = m.bounds();
    const near: { x: number; z: number; r: number }[] = [];
    let over = false;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || passesThroughBodies(a)) continue;
      const b = a.bounds();
      if (b.max.y <= me.min.y || b.min.y >= me.max.y) continue;
      const r = this.radiusOf(a);
      const d = Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z);
      if (d < BODY_SIZE.player.radius + r + 2) near.push({ x: a.pos.x, z: a.pos.z, r });
      if (d < BODY_SIZE.player.radius + r) over = true;
    }
    if (!over) return;
    const t = m.revealPose(near);
    if (!t) return; // (no valid pose: the v4.1 unwedge timer and separation take it from here)
    if (arriveOnCap(ctx.physics, t.x, t.y, t.z, BODY_SIZE.player.radius, BODY_SIZE.player.height)) return; // (#470 gate B: never revealed onto a slideTop cap)
    this.revealLast = Math.hypot(t.x - m.pos.x, t.z - m.pos.z);
    m.pos.x = t.x;
    m.pos.y = t.y;
    m.pos.z = t.z;
    this.revealPushes++;
  }

  /** The body overlaps another living body (horizontal circles, vertical extents). */
  private wedged(ctx: SimContext): boolean {
    const R = BODY_SIZE.player.radius;
    const me = this.body.bounds();
    return ctx.actors.some((a) => {
      if (a === this || !a.alive()) return false;
      const b = a.bounds();
      if (b.max.y <= me.min.y || b.min.y >= me.max.y) return false;
      return Math.hypot(a.pos.x - this.body.pos.x, a.pos.z - this.body.pos.z) < R + this.radiusOf(a) - 0.02;
    });
  }

  private radiusOf(a: { bounds(): { min: Vec3; max: Vec3 } }): number {
    const b = a.bounds();
    return Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  }

  /**
   * Hazard return (review B1): Motor.safeReturn's validated search, ONCE. Returns false when the player died instead.
   * M-RETURN 5: when no pose validates anywhere (shore, last safe ground, checkpoint, spawn — a level whose anchors are
   * not valid standing poses) the hazard is LETHAL: the ordinary death path (`playerDied`), whatever Berserk says (it
   * is not a hit); no hazard is ever switched off and nothing is searched again while dead.
   */
  private findReturn(ctx: SimContext): Vec3 | null {
    const m = this.body;
    m.checkpoint = this.respawnPoint;
    // (M-RETURN 6: a living body standing on an AUTHORED anchor never makes the hazard lethal)
    const safe = m.safeReturn(ctx.physics, Infinity, true);
    // (put where no valid ground was near, and he has stood nowhere safe since: a return can never loop. After two to one
    //  spot within 3 s the next goes to the checkpoint)
    const log = this.unprovenReturns;
    if (!m.anchorsUnproven) log.length = 0;
    else if (safe) {
      if (log.filter((r) => ctx.time - r.t <= 3 && Math.hypot(r.x - safe.x, r.z - safe.z) < 0.5).length >= 2) return m.safeReturn(ctx.physics, Infinity, true, true) ?? safe;
      log.push({ x: safe.x, z: safe.z, t: ctx.time });
    }
    return safe;
  }


  /**
   * THE UNSTUCK NET (the Lead's ruling; "a fall must never end or strand a run"): STUCK = alive, in a free-moving mode (not
   * a mantle, hang, climb, wall run, swim, dodge / air dash, hurt), not spawning, not phased, not held by a combat action
   * (moveScale < 0.5 / gravity changed), and for UNSTUCK_S his position has changed by under UNSTUCK_MOVE while EITHER he
   * was airborne the whole time (sliding or falling in place: a V crease) OR he pushed in at least three of the four
   * heading quadrants (90° apart), each for UNSTUCK_PUSH_S and each gaining under UNSTUCK_GAIN (boxed in). Then he is
   * returned as the deep-water current returns him, with NO damage, no hurt, but to a place of the net's OWN search, `unstuckPose`
   * (not the current's `safeReturn`: no rings round the place he is stuck at): ground he walked, never past a shut gate or ward;
   * beside a gate or ward that has shut on him; his last dry place, in plain sight; round the checkpoint or the point a death would put him
   * at, in plain sight, and last those points themselves. In a sealed fort with him in its box the pose stays inside that box. Standing
   * still by choice, pushing a wall on flat ground (he can turn), a legitimate wall slide (it moves him) never trigger.
   * Every return is counted (`unstuckReturns`) and logged in dev builds: each is a level bug to fix.
   */
  private unstuck(ctx: SimContext): boolean {
    const m = this.body, W = this.stuckWin, dt = ctx.dt;
    const mode = m.mode as string;
    const d = this.directive;
    this.updateTrail(ctx);
    // (review #408, finding 3) the step the gate carries him — the first one included — runs no test and restarts every
    // window: a nudge is the gate moving him, never a wedge
    if (this.nudgedNow) { this.ring.clear(); W.on = false; this.insideT = 0; return false; }
    if (this.insideSolid(ctx, mode)) {
      const back = this.unstuckReturn(ctx, 'inside a solid', UNSTUCK_IN_S);
      if (!back) this.insideT = -UNSTUCK_IN_WAIT_S;
      return back;
    }
    if (m.slideTopBlocked >= SLIDE_TOP_BLOCK_S - 1e-9 && this.alive() && this.unstuckReturn(ctx, 'on a slide-off top, every exit blocked', m.slideTopBlocked)) return true;
    if (this.tryingAndHeld(ctx, mode)) return this.unstuckReturn(ctx, 'trying to leave, nothing moves him', UNSTUCK_TRY_S);
    if (this.confined(ctx)) return this.unstuckReturn(ctx, 'confined (bouncing in place / off the ground, enclosed)', UNSTUCK_CONF_S);
    const exempt = !this.alive() || this.spawning || this.phased || this.vanish ||
      mode === 'mantle' || mode === 'ledgeHang' || mode === 'climb' || mode === 'wallRun' || mode === 'swim' ||
      mode === 'dodge' || mode === 'airDash' || mode === 'hurt' || mode === 'dead' ||
      d.moveScale < 0.5 || d.gravityScale !== 1;
    if (exempt || !W.on || Math.hypot(m.pos.x - W.x, m.pos.y - W.y, m.pos.z - W.z) >= UNSTUCK_MOVE) { this.restartStuckWin(); if (exempt) W.on = false; return false; }
    W.t += dt;
    if (m.grounded) W.air = false;
    const step = Math.hypot(m.pos.x - W.px, m.pos.z - W.pz);
    W.px = m.pos.x; W.pz = m.pos.z;
    // the world heading of the stick (moveDirWorld, inline: no allocation)
    const mv = ctx.input.move, sy = Math.sin(ctx.input.cameraYaw), cy = Math.cos(ctx.input.cameraYaw);
    const wx = sy * mv.y - cy * mv.x, wz = cy * mv.y + sy * mv.x;
    if (Math.hypot(wx, wz) > 0.5) {
      // quadrant of the world heading (bins centred on +z, +x, −z, −x)
      const q = ((Math.round(Math.atan2(wx, wz) / (Math.PI / 2)) % 4) + 4) % 4;
      W.qt[q] += dt;
      W.qd[q] += step;
    }
    if (W.t < UNSTUCK_S - 1e-9) return false;
    // (the Lead, 8789395e: ALL FOUR quadrants — a man pushing three walls of a pocket with its fourth side open is not stuck)
    let pushed = 0;
    for (let i = 0; i < 4; i++) if (W.qt[i] >= UNSTUCK_PUSH_S - 1e-9 && W.qd[i] < UNSTUCK_GAIN) pushed++;
    const boxed = pushed >= 4;
    if (!W.air && !boxed) return false;
    // (review #408, finding 4) boxed in on the ground is a pocket only where he cannot walk away: the enclosure probe
    if (!W.air && this.openHeadings(ctx, this.startAt(m.pos.x, m.pos.y, m.pos.z)) >= UNSTUCK_OPEN_MAX) { this.restartStuckWin(); return false; }
    if (!this.unstuckReturn(ctx, W.air ? 'airborne' : 'boxed in', W.t)) { this.restartStuckWin(); return false; } // nowhere valid: he stays (searched again after another window)
    return true;
  }

  private insideT = 0;
  /** s in a solid in all since he was last free of any. What carries him through one on purpose (Phase, a mantle, a hang) pauses it: a press in
   *  the stone must not begin it anew. */
  private stoneT = 0;
  /** THE LAST RESORT: he is stuck in a solid and the net has no place for him. The game puts him back (its own way back after a death). */
  get stuckInStone(): boolean {
    return this.alive() && !this.spawning && this.stoneT >= STUCK_IN_STONE_S - 1e-9;
  }
  /** After that way back, which fills his hearts: no more than he had. */
  keepHearts(hp: number): void {
    if (this.alive()) this.health.hp = Math.min(this.health.hp, Math.max(1, hp));
  }
  private readonly insideBox: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

  /** THE NET's INSIDE TEST: has he been in a solid for UNSTUCK_IN_S, whatever he pressed? Not while something carries him on purpose
   *  (Phase, a mantle, a hang, a climb, a snap): those may pass through one. A wall run may not: it moves him as a walk does. Asked of SOLIDS
   *  only: at a crest the ground under the corners of the smaller box can be higher than its bottom, and he stands there quite freely. */
  private insideSolid(ctx: SimContext, mode: string): boolean {
    const exempt = !this.alive() || this.spawning || this.phased || this.vanish || mode === 'mantle' || mode === 'ledgeHang' ||
      mode === 'climb' || mode === 'dead' || !!this.directive.snapTo;
    const ph = ctx.physics;
    if (exempt) { this.insideT = 0; return false; }
    if (ph.isFree(this.innerBox()) || !ph.querySolids(this.insideBox).length) { this.insideT = this.stoneT = 0; return false; }
    this.insideT += ctx.dt;
    this.stoneT += ctx.dt;
    if (this.insideT < UNSTUCK_IN_S - 1e-9) return false;
    this.insideT = 0;
    return true;
  }

  /** His body UNSTUCK_IN_D smaller on every side (a reused box): touching a wall is not being in it. */
  private innerBox(): Box3 {
    const b = this.body.bounds(), o = this.insideBox;
    for (const k of ['x', 'y', 'z'] as const) { o.min[k] = b.min[k] + UNSTUCK_IN_D; o.max[k] = b.max[k] - UNSTUCK_IN_D; }
    return o;
  }

  private restartStuckWin(): void {
    const W = this.stuckWin, p = this.body.pos;
    W.x = p.x; W.y = p.y; W.z = p.z; W.px = p.x; W.pz = p.z; W.t = 0; W.air = !this.body.grounded; W.qt.fill(0); W.qd.fill(0); W.on = true;
  }

  /** The probe's start pose (a reused scratch vector). */
  private startAt(x: number, y: number, z: number): Vec3 {
    const v = this.probeStart;
    v.x = x; v.y = y; v.z = z;
    return v;
  }

  /** The newest window in the ring spanning `secs`: the index k (0 = newest) of its oldest sample (the smallest such
   *  window), or −1 while the ring holds less than that. */
  private windowBack(secs: number): number {
    const R = this.ring;
    let span = 0;
    for (let k = 0; k < R.n; k++) {
      span += R.dt[R.at(k)];
      if (span >= secs - 1e-9) return k;
    }
    return -1;
  }

  /**
   * THE NET's SECOND TEST (the Lead, 8e99d5fd): MODE-INDEPENDENT — over the last UNSTUCK_TRY_S he pushed in at least three
   * of the four heading quadrants (UNSTUCK_PUSH_S each) AND pressed at least UNSTUCK_TRY_PRESSES of jump / dodge / let-go
   * (sneak), and no position in the window is UNSTUCK_MOVE or more from its first: he is trying to leave and nothing moves
   * him, whatever the mode says (a hang that will not release, a climb with no way on, a wall state against a rail). A
   * player hanging or climbing by choice does not do that; in a real hang let-go drops him, on a climb up / down moves him.
   * Exempt (the window restarts): dead, spawning, phased / vanished (a still Phase), hurt (a stagger), any directive that
   * holds or roots him (a boss hold or a combat action: moveScale < 0.5, gravity changed, a snap or a set velocity). A gate
   * nudge needs no exemption: it moves him ≥ 0.05 m every nudged step.
   */
  private tryingAndHeld(ctx: SimContext, mode: string): boolean {
    const m = this.body, d = this.directive, R = this.ring;
    const exempt = !this.alive() || this.spawning || this.phased || this.vanish || mode === 'dead' || mode === 'hurt' ||
      d.moveScale < 0.5 || d.gravityScale !== 1 || !!d.snapTo || !!d.setVelXZ || d.setVelY !== undefined;
    if (exempt) { R.clear(); return false; }
    // the STICK's quadrant (camera-relative: W / D / S / A): pushes in three directions are three keys, not one key held
    // while the camera turns (a hang reads its stick that way too)
    const mv = ctx.input.move;
    const q = Math.hypot(mv.x, mv.y) > 0.5 ? ((Math.round(Math.atan2(mv.x, mv.y) / (Math.PI / 2)) % 4) + 4) % 4 : -1;
    const pr = ctx.input.pressed;
    R.push(m.pos.x, m.pos.y, m.pos.z, q, !!(pr.jump || pr.dodge || pr.sneak), ctx.dt, m.grounded && mode === 'ground', mode === 'swim');
    const k = this.windowBack(UNSTUCK_TRY_S);
    if (k < 0) return false;
    const o = R.at(k), ox = R.x[o], oy = R.y[o], oz = R.z[o];
    const qt = this.qtScratch;
    qt.fill(0);
    let presses = 0;
    for (let i = 0; i <= k; i++) {
      const j = R.at(i);
      if (Math.hypot(R.x[j] - ox, R.y[j] - oy, R.z[j] - oz) >= UNSTUCK_MOVE) return false;
      if (R.q[j] >= 0) qt[R.q[j]] += R.dt[j];
      if (R.esc[j]) presses++;
    }
    let pushed = 0;
    for (let i = 0; i < 4; i++) if (qt[i] >= UNSTUCK_PUSH_S - 1e-9) pushed++;
    if (presses < UNSTUCK_TRY_PRESSES || pushed < 3) return false;
    // (review #408, finding 4) standing on the ground it is a pocket question: only where he cannot walk away (a hang, a
    // climb or a wall state keeps the rule as ruled: "back" lets go, up / down moves him)
    if (m.grounded && mode === 'ground' && this.openHeadings(ctx, this.startAt(m.pos.x, m.pos.y, m.pos.z)) >= UNSTUCK_OPEN_MAX) { R.clear(); return false; }
    return true;
  }

  /**
   * THE NET's THIRD TEST, CONFINED (the Lead, d98b8f4a; the reviewer's bouncing body — a wall run up and a slide back
   * down for ever reset both other windows): over the last UNSTUCK_CONF_S he pushed in ALL FOUR stick quadrants
   * (UNSTUCK_CONF_PUSH_S each in total) and pressed jump / dodge / let-go at least UNSTUCK_CONF_PRESSES times, and his
   * PLAN position never left a disc of radius UNSTUCK_CONF_R round the window's plan centre (height ignored). A man
   * hopping on a pillar top or wiggling in a doorway is not confined: a push carries him out of the disc. Same exemptions
   * as the mode-independent test (its samples; an exempt step clears both windows).
   */
  private confined(ctx: SimContext): boolean {
    const R = this.ring;
    const k = this.windowBack(UNSTUCK_CONF_S);
    if (k < 0) return false;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, presses = 0, held = 0, ground = 0, span = 0, swim = false;
    const qt = this.qtScratch;
    qt.fill(0);
    for (let i = 0; i <= k; i++) {
      const j = R.at(i), x = R.x[j], z = R.z[j];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
      span += R.dt[j];
      if (R.q[j] >= 0) { qt[R.q[j]] += R.dt[j]; held += R.dt[j]; }
      if (R.esc[j]) presses++;
      if (R.g[j]) ground += R.dt[j];
      if (R.sw[j]) swim = true;
    }
    if (x1 - x0 > 2 * UNSTUCK_CONF_R || z1 - z0 > 2 * UNSTUCK_CONF_R) return false;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    for (let i = 0; i <= k; i++) { const j = R.at(i); if (Math.hypot(R.x[j] - cx, R.z[j] - cz) > UNSTUCK_CONF_R + 1e-9) return false; }
    // (1) GROUNDED form: all four stick quadrants pushed (a pocket); (2) OFF THE GROUND: one direction held half the window,
    // ≥ 5 escape presses, on walkable ground < 20 %, never swimming (the stair-foot loop: wallSlide → air → wallSlide)
    let all4 = true;
    for (let i = 0; i < 4; i++) if (qt[i] < UNSTUCK_CONF_PUSH_S - 1e-9) all4 = false;
    const fourWay = presses >= UNSTUCK_CONF_PRESSES && all4;
    const offGround = !swim && held >= UNSTUCK_AIR_HELD * span - 1e-9 && presses >= UNSTUCK_AIR_PRESSES && ground < UNSTUCK_AIR_GROUND * span;
    if (!fourWay && !offGround) return false;
    // BOTH forms only where he CANNOT WALK AWAY (review #408, finding 4: short WASD taps and stationary hops on open ground
    // met the four-way form) — probed only now, when everything else already holds, from the newest grounded sample
    let start: Vec3 | null = null;
    for (let i = 0; i <= k && !start; i++) { const j = R.at(i); if (R.g[j]) start = this.startAt(R.x[j], R.y[j], R.z[j]); }
    if (!start) { const p = this.body.pos; start = this.startAt(p.x, ctx.physics.groundHeight(p.x, p.z, p.y + 0.1).y, p.z); }
    if (this.openHeadings(ctx, start) < UNSTUCK_OPEN_MAX) return true;
    R.clear(); // (he can walk away: the windows restart — not probed again every step)
    return false;
  }

  /** ENCLOSURE PROBE: of 8 headings, how many short walks from `start` leave him ≥ 1.0 m away — the standalone
   *  `openHeadings` in enclosure.ts (one predicate for the net and the level's measures; the Lead, ad15ff7d). */
  openHeadings(ctx: SimContext, start: Vec3): number {
    return openHeadingsAt(ctx.physics, start);
  }

  /** The net's return (all three tests): the deep-water return's path, no damage; false when no valid pose exists. */
  private unstuckReturn(ctx: SimContext, why: string, secs: number): boolean {
    const m = this.body, W = this.stuckWin;
    if (!this.alive()) return false; // (never on a death in progress)
    const safe = this.unstuckPose(ctx);
    if (!safe) { this.ring.clear(); return false; }
    const from = { ...m.pos };
    m.reset(safe, ctx.physics, m.yaw, true); // (the validated pose as is — as the deep-water return does)
    this.unstuckReturns++;
    this.stoneT = 0; // (found a place: no last resort, in this very step either)
    ctx.events.emit('playerReturned', { pos: { ...safe }, reason: 'unstuck' }); // (VFX draws the ink-swipe entrance from it)
    if (!import.meta.env?.PROD && import.meta.env?.MODE !== 'test')
      console.warn(`[player] UNSTUCK return #${this.unstuckReturns}: wedged at (${from.x.toFixed(2)}, ${from.y.toFixed(2)}, ${from.z.toFixed(2)}) ${why} for ${secs.toFixed(1)} s → (${safe.x.toFixed(2)}, ${safe.y.toFixed(2)}, ${safe.z.toFixed(2)}) — a level crease to fix`);
    this.combat.interrupt('hazard' as Parameters<PlayerCombatModule['interrupt']>[0]);
    this.phased = false;
    this.clearCombatState();
    W.on = false;
    this.ring.clear();
    return true;
  }

  /** The unstuck return pose: the hazard search's; inside a sealed fort's box when he is in one (last safe ground if
   *  inside, else searched round the checkpoint if it is inside, else round the box's centre) — never out of the fight. */
  private unstuckPose(ctx: SimContext): Vec3 | null {
    const m = this.body, ph = ctx.physics;
    const at = { ...m.pos };
    const box = this.sealedBoxAt(ctx, at);
    // sealed in: only poses in his box; OUTSIDE every sealed box: never a pose inside one (review #408, finding 2 — a
    // stored shore inside a court sealed after he left it)
    const inBox = (v: Vec3) => box ? (v.x >= box.min.x && v.x <= box.max.x && v.z >= box.min.z && v.z <= box.max.z) : !this.sealedBoxAt(ctx, v);
    const far = (v: Vec3) => Math.hypot(v.x - at.x, v.z - at.z) >= UNSTUCK_RETURN_MIN - 1e-9;
    const floor = ctx.level.bounds.min.y + 2;
    // ... and never through a closed barrier — a gate or ward, static or made solid by the gate controller — between where
    // he is stuck and the pose (review #408, finding 2)
    const held = this.barrierBoxes(ctx).length ? this.innerBox() : null; // (which barriers he is in: barrierBetween)
    const ok = (v: Vec3 | null, maxY = Infinity, inside: Box3 | null = null): v is Vec3 => !!v && v.y > floor && v.y <= maxY + 1e-9 && far(v) && inBox(v) && !this.barrierBetween(ctx, at, v, inside);
    // a FALLBACK (shore, anchors' rings) is ground he may never have stood on: it must also be in plain sight of where he
    // is stuck — no wall or terrain between them at knee and chest height (the captain, 016d446a: a ring point behind the
    // pocket's 14 m back wall is a new route) — the trail is ground he walked, checked for closed barriers only
    const seen = (v: Vec3) => ph.lineOfSight(this.losA(at, 0.5), this.losB(v, 0.5)) && ph.lineOfSight(this.losA(at, 1.2), this.losB(v, 1.2));
    // (1) the trail, newest first: ground he stood on (rule (e): it may be higher than the wedge), validated as it stands now
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const t = this.trail[i];
      if (!far(t) || !inBox(t) || this.barrierBetween(ctx, at, t, held)) continue;
      const pose = m.placedSafe({ ...t }, ph);
      if (ok(pose, t.y + 0.6, held)) return pose;
    }
    // (1b) he is IN something and walked no ground on HIS side of it: just out of it on that side (from in there nothing below is in sight)
    const out = this.stepOut(ctx, at, floor, inBox);
    if (out) return out;
    // (2) the shore, as it stands (no rings round it: a ring pose near the wedge could be through its wall — or a seal)
    // (from here on THE LIMIT: no anchor farther from where he is stuck than the point a death would put him at. The net never costs more than
    // dying: hours into a run, with no trail, it used to send him back to the start of the journey. Three things are meant that way: the trail
    // above is exempt, it is ground he walked himself; the rings round an anchor may end up to 6 m beyond it; and SEALED IN there is no
    // limit: every place there is in the same court, the death point is mostly outside it, and the limit would take his only way out)
    const sp = ctx.level.spawns.player;
    const dp = this.deathPoint ? this.deathPoint() ?? sp : null;
    const most = dp && !box ? Math.hypot(dp.x - at.x, dp.y - at.y, dp.z - at.z) : Infinity;
    const within = (v: Readonly<Vec3>) => Math.hypot(v.x - at.x, v.y - at.y, v.z - at.z) <= most + 1e-9;
    {
      const sh = m.shore;
      if (far(sh) && within(sh) && inBox(sh)) { const pose = m.placedSafe({ ...sh }, ph); if (ok(pose, Math.min(sh.y + 0.6, at.y + UNSTUCK_FALLBACK_RISE)) && seen(pose)) return pose; }
    }
    // (3) the checkpoint anchor and the point a death would put him at (no game shell: the spawn) — and, sealed in, the box's centre —
    // AUTHORED points, searched in rings
    const anchors: Vec3[] = within(this.respawnPoint) ? [this.respawnPoint] : [];
    anchors.push(dp ? { x: dp.x, y: dp.y, z: dp.z } : sp);
    const bases = anchors.slice();
    if (box) bases.push({ x: (box.min.x + box.max.x) / 2, y: at.y, z: (box.min.z + box.max.z) / 2 });
    for (const b0 of bases) {
      if (!inBox(b0)) continue;
      const by = ph.groundHeight(b0.x, b0.z, b0.y + 1.5).y;
      for (let r = 0; r <= 6 + 1e-9; r += 0.5) {
        const n = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
        for (let i = 0; i < n; i++) {
          const a2 = (i / n) * Math.PI * 2, x = b0.x + Math.cos(a2) * r, z = b0.z + Math.sin(a2) * r;
          if (!inBox({ x, y: 0, z }) || Math.hypot(x - at.x, z - at.z) < UNSTUCK_RETURN_MIN) continue;
          const pose = m.placedSafe({ x, y: ph.groundHeight(x, z, by + 1.5).y, z }, ph);
          if (ok(pose, Math.min(by + 1.0, at.y + UNSTUCK_FALLBACK_RISE)) && seen(pose)) return pose; // (the Lead: a fallback never rises more than a step above where he is stuck)
        }
      }
    }
    // (4) THE LAST RESORT (the Lead, d22fb395): the last-reached checkpoint's own pose, then the death point's (no shell: the spawn's) — where a death or a
    // hazard return would put him anyway: ground he already earned, so NO height cap and NO sight rule (those exist so the
    // fallbacks above never GAIN him anything). Everything else holds (Sol, #408 round 2): the pose free and standable,
    // ≥ 1.0 m away, the seal rules (sealed in, only his box — in a boss fight never a checkpoint outside; outside every
    // sealed box, never inside one) and never through a closed gate or ward or a wall one closes against. Only if this
    // fails does he stay with no event: gate / ward solids stand only while a fort's close holds (him inside it), so that
    // is a body stuck in a boss fight, which the fight itself resolves.
    for (const b0 of anchors) {
      if (!inBox(b0)) continue;
      const pose = m.placedSafe({ x: b0.x, y: ph.groundHeight(b0.x, b0.z, b0.y + 1.5).y, z: b0.z }, ph);
      if (ok(pose)) return pose; // (Sol, #408 round 2: the seal AND closed-barrier rules hold — never through a shut gate or ward)
    }
    return null; // nothing at least UNSTUCK_RETURN_MIN away validates: do not fire (tried again after another window)
  }

  /** Line-of-sight end points `h` m above a pose (two reused scratch vectors: the return search runs only when firing). */
  private losPa: Vec3 = { x: 0, y: 0, z: 0 };
  private losPb: Vec3 = { x: 0, y: 0, z: 0 };
  private losA(v: Vec3, h: number): Vec3 { const o = this.losPa; o.x = v.x; o.y = v.y + h; o.z = v.z; return o; }
  private losB(v: Vec3, h: number): Vec3 { const o = this.losPb; o.x = v.x; o.y = v.y + h; o.z = v.z; return o; }

  /** The sealed fort's box he stands in (its gate or a ward solid), or null. */
  private sealedBoxAt(ctx: SimContext, v: Vec3): Box3 | null {
    const forts = ctx.level.forts;
    if (!forts) return null;
    const dyn = ctx.physics.dynamicSolids();
    for (let i = 0; i < forts.length; i++) {
      const f = forts[i], c = f.sealInside ?? f.courtyard;
      if (!c || v.x < c.min.x || v.x > c.max.x || v.z < c.min.z || v.z > c.max.z) continue;
      for (let j = 0; j < dyn.length; j++) { const s = dyn[j]; if (s.group === f.id && (s.tag === 'gate' || s.tag === 'ward')) return c; }
    }
    return null;
  }

  /** A CLOSED barrier between a and b (review #408, finding 2): the a→b plan segment, within the body's height span,
   *  crosses a closed gate or ward (the gate controller's dynamic solids, or a static solid so tagged) or a wall that gate
   *  or ward closes against (any static solid touching it) — so a pose round the gate through the wall beside it is
   *  refused too. */
  private barrierBetween(ctx: SimContext, a: Vec3, b: Vec3, inside: Box3 | null = null): boolean {
    const B = this.barrierBoxes(ctx);
    for (let i = 0; i < B.length; i++) if (segCrossesBox(a, b, B[i]) && !(inside && this.sameSide(inside, i, a, b))) return true;
    return false;
  }

  /** (`inside`: his innerBox) He is IN barrier i, it shut on him: then its box alone does not count between him and a place on the side of it
   *  his middle is on. The side is told by its middle plane, for a wall also by the plane of every barrier that closes against it. Exactly in
   *  the middle he is on neither side. (Sol: with the box alone not counting he came back THROUGH a ward he was nearly out of.) */
  private sameSide(inside: Box3, i: number, a: Vec3, b: Vec3): boolean {
    if (!boxesOverlap(inside, this.barrierList[i])) return false;
    for (const p of this.barrierPlanes[i]) {
      const d = a[p.ax] - p.at;
      if (Math.abs(d) > 1e-6 && d * (b[p.ax] - p.at) <= 0) return false;
    }
    return true;
  }

  /** Just outside a GATE or WARD that has shut on him, on the side of its middle plane he is on already, a few places along it: he stood on that
   *  side a moment ago. Only while nothing but gates and wards holds him: with no ground he walked on his side, nothing says what a wall he is in keeps
   *  him from (the Lead: from a coping's corner before the drill yard's wall he came out on the wall walk behind it, past the shut gate 1; Sol: in his
   *  own ward and in stone at once, he came through the stone into the court). On his side of everything he is
   *  in, through nothing he is not in, past no barrier, no higher than he could have walked. He gains nothing by it, so neither the least distance nor the sight rule of
   *  the fallbacks holds here. The sealed box does (never into or out of a fight), but for the one edge guarded by the very gate or ward he
   *  steps out of (itsOwnEdge): in its own doorway his side of it decides. */
  private stepOut(ctx: SimContext, at: Vec3, floor: number, inBox: (v: Vec3) => boolean): Vec3 | null {
    const ph = ctx.physics, inside = this.innerBox(), S = ph.querySolids(inside);
    if (!S.length || S.some((q) => q.tag !== 'gate' && q.tag !== 'ward')) return null;
    const r = (inside.max.x - inside.min.x) / 2 + UNSTUCK_IN_D + 0.05, planes = S.map((q) => planeOf(q.box));
    for (let i = 0; i < S.length; i++) {
      const b = S[i].box, { ax, at: mid } = planes[i], l = ax === 'x' ? 'z' : 'x', d = at[ax] - mid;
      if (Math.abs(d) <= 1e-6) continue; // (exactly in the middle he is on neither side: only ground he walked)
      // (straight out first, then a little along it; each way every 5 cm up to 1.5 m off)
      for (let k = 0; k < 7 * 31; k++) {
        const slide = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2][Math.floor(k / 31)], off = r + 0.05 * (k % 31);
        const v = { ...at };
        v[ax] = d > 0 ? b.max[ax] + off : b.min[ax] - off;
        v[l] += slide;
        const q = this.body.placedSafe(v, ph) ?? this.standsAt(ctx, v);
        // (never a way up, the Lead: a step, or 45 degrees over the way, at most 1 m, and every step of it one he takes on foot. Stairs begin
        // right outside the Ronin's gate)
        if (!q || (!inBox(q) && !this.itsOwnEdge(ctx, S[i], ax, at, q)) || q.y <= floor || q.y - at.y > Math.min(UNSTUCK_OUT_RISE, Math.max(UNSTUCK_FALLBACK_RISE, distXZ(q, at))) + 1e-9 || !this.onFoot(ctx, at, q, S)) continue;
        if (planes.some((p) => Math.abs(at[p.ax] - p.at) > 1e-6 && (at[p.ax] - p.at) * (q[p.ax] - p.at) <= 0)) continue;
        if (!this.barrierBetween(ctx, at, q, this.innerBox())) return q;
      }
    }
    return null;
  }

  /** Does the way from `a` to `b` cross a sealed court's edge only where `s`, the gate or ward he steps out of, stands on it: that fort's own
   *  edge, across `s`'s thin axis, and no other? (Sol: with any door overlapping him he was let across an edge it has nothing to do with.) */
  private itsOwnEdge(ctx: SimContext, s: Solid, ax: 'x' | 'z', a: Vec3, b: Vec3): boolean {
    if (s.tag !== 'gate' && s.tag !== 'ward') return false;
    const f = ctx.level.forts?.find((q) => q.id === s.group), c = f && (f.sealInside ?? f.courtyard), l = ax === 'x' ? 'z' : 'x';
    if (!c) return false;
    const A = this.sealedBoxAt(ctx, a), B = this.sealedBoxAt(ctx, b);
    if ((A && A !== c) || (B && B !== c) || Math.min(a[l], b[l]) < c.min[l] || Math.max(a[l], b[l]) > c.max[l]) return false;
    const low = a[ax] < c.min[ax] !== b[ax] < c.min[ax], high = a[ax] > c.max[ax] !== b[ax] > c.max[ax];
    if (low === high) return false;
    const edge = low ? c.min[ax] : c.max[ax];
    return edge >= s.box.min[ax] - UNSTUCK_EDGE && edge <= s.box.max[ax] + UNSTUCK_EDGE;
  }

  /** Where he can STAND at `v`, though it is no "safe" place to be returned to from afar (placedSafe asks for one flat top under his middle: on a
   *  stair of 18 cm steps, 36 cm deep, there is none, and he stands across three of them). On static ground a step up from `v` at most, free, dry,
   *  no top that sheds him, and the physics leaves him there. */
  private standsAt(ctx: SimContext, v: Vec3): Vec3 | null {
    const m = this.body, ph = ctx.physics, r = BODY_SIZE.player.radius * 0.9;
    // (the middle's ground, then the highest under his corners from there)
    let y = ph.groundHeight(v.x, v.z, v.y + UNSTUCK_OUT_RISE).y, on: Solid | null = null;
    const from = y + MOVE.stepHeight;
    for (const [dx, dz] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) {
      const g = ph.groundHeight(v.x + dx, v.z + dz, from);
      if (g.y >= y) { y = g.y; on = g.solid; }
    }
    if (!Number.isFinite(y) || (on && (isUnstandableTop(on) || ph.dynamicSolids().includes(on)))) return null;
    const q = { x: v.x, y: y + 0.001, z: v.z }, b = m.bounds(BODY_SIZE.player.height, q);
    if (!ph.isFree(b) || ph.inZone(b, 'deepWater') || ph.inZone(b, 'killVolume')) return null;
    return m.settles(q, ph) ? q : null;
  }

  /** Could he have walked from `a` to `b`, but for what he is stuck in (`held`)? The straight way, every 10 cm: never a step up higher than he
   *  takes (a stair is walked), nothing standing across it from there to his head, and his feet at `b` within one step of it. */
  private onFoot(ctx: SimContext, a: Vec3, b: Vec3, held: readonly Solid[]): boolean {
    const n = Math.max(1, Math.ceil(distXZ(a, b) / 0.1)), step = MOVE.stepHeight + 1e-3;
    let y = a.y;
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n, g = ctx.physics.groundHeight(x, z, y + step).y;
      if (g - y > step) return false;
      y = g;
      const across = { min: { x: x - 0.05, y: y + step, z: z - 0.05 }, max: { x: x + 0.05, y: y + 1.6, z: z + 0.05 } };
      if (ctx.physics.querySolids(across).some((t) => !held.includes(t))) return false;
    }
    return b.y - y <= step;
  }

  private barrierBoxes(ctx: SimContext): Box3[] {
    const ph = ctx.physics, lv = ctx.level, ver = ph.dynamicVersion();
    if (this.barrierLevel === lv && this.barrierVer === ver && this.barrierCount === lv.solids.length) return this.barrierList;
    this.barrierLevel = lv; this.barrierVer = ver; this.barrierCount = lv.solids.length;
    const isBar = (t?: string) => t === 'gate' || t === 'ward';
    const core: Box3[] = [];
    for (const s of ph.dynamicSolids()) if (isBar(s.tag)) core.push(s.box);
    for (const s of lv.solids) if (isBar(s.tag)) core.push(s.box);
    const out = core.slice(), planes = core.map((c) => [planeOf(c)]);
    const touch = (u: Box3, c: Box3) => u.min.x <= c.max.x + 0.1 && u.max.x >= c.min.x - 0.1 && u.min.z <= c.max.z + 0.1 && u.max.z >= c.min.z - 0.1 && u.min.y <= c.max.y && u.max.y >= c.min.y;
    if (core.length) for (const s of lv.solids) {
      if (isBar(s.tag)) continue;
      const on = core.filter((c) => touch(s.box, c));
      if (on.length) { out.push(s.box); planes.push([planeOf(s.box), ...on.map(planeOf)]); }
    }
    this.barrierList = out; this.barrierPlanes = planes;
    return out;
  }

  /**
   * The net's TRAIL (the Lead, 8789395e): while grounded on safe ground (the motor's `lastSafe` this step), a pose is added
   * each UNSTUCK_TRAIL_STEP of plan travel from the newest; the last UNSTUCK_TRAIL_N are kept. Cleared on a spawn, a
   * teleport / reset (a jump of more than 3 m in one step) and kept consistent with a seal: sealed in a box, poses outside
   * it are dropped; outside every sealed box, poses inside one are dropped.
   */
  private updateTrail(ctx: SimContext): void {
    const m = this.body, T = this.trail, p = m.pos, q = this.trailPrev;
    if (this.trailPrevSet && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > 3) { T.length = 0; this.ring.clear(); }
    q.x = p.x; q.y = p.y; q.z = p.z; this.trailPrevSet = true;
    if (T.length) {
      // kept consistent with the seals and the barriers, in place (nothing allocated): sealed in a box, only poses inside
      // it; outside every sealed box, none inside one; and never a pose a closed gate or ward now stands between
      const box = this.sealedBoxAt(ctx, p), held = this.barrierBoxes(ctx).length ? this.innerBox() : null; // (once for all of them)
      let w = 0;
      for (let i = 0; i < T.length; i++) {
        const v = T[i];
        const inside = box ? v.x >= box.min.x && v.x <= box.max.x && v.z >= box.min.z && v.z <= box.max.z : !this.sealedBoxAt(ctx, v);
        if (inside && !this.barrierBetween(ctx, p, v, held)) T[w++] = v;
      }
      T.length = w;
    }
    if (!this.alive() || !m.grounded) return;
    const ls = m.lastSafe;
    if (Math.hypot(ls.x - p.x, ls.z - p.z) > 0.05 || Math.abs(ls.y - p.y) > 0.05) return; // (not safe ground this step)
    const last = T[T.length - 1];
    if (last && Math.hypot(ls.x - last.x, ls.z - last.z) < UNSTUCK_TRAIL_STEP) return;
    T.push({ ...ls }); // (one pose per 0.75 m travelled, not per step)
    if (T.length > UNSTUCK_TRAIL_N) T.shift();
  }

  /** The hazard kills: ONE damage event (all remaining HP), ONE death; `noPose`: also the level-bug error, once. */
  private hazardDeath(ctx: SimContext, noPose: boolean): void {
    if (noPose && !this.warnedUnsafeSpawn) {
      this.warnedUnsafeSpawn = true;
      const sp = ctx.level.spawns.player;
      const cp = this.respawnPoint;
      console.error(
        `[player] no valid return pose: the level's spawn / checkpoints are invalid (spawn ${sp.x.toFixed(2)}, ${sp.y.toFixed(2)}, ${sp.z.toFixed(2)}; ` +
          `checkpoint ${cp.x.toFixed(2)}, ${cp.y.toFixed(2)}, ${cp.z.toFixed(2)})`,
      );
    }
    const r = this.health.damage(this.health.hp);
    this.regenT = 0;
    ctx.events.emit('playerDamaged', { hp: this.health.hp, maxHp: this.health.max, amount: r.damage });
    this.die(ctx);
  }

  /** True iff any living opposing actor is actively hunting/fighting the player ('alert' within 35 m, or an engaged boss).
   *  Suspicious / searching enemies and distant fights do NOT count as actively alerted. */
  private hasAlertedEnemy(ctx: SimContext): boolean {
    const R2 = 35 * 35;
    for (const a of ctx.actors) {
      if (a === this || a.faction === this.faction || !a.alive()) continue;
      const bi = (a as { bossInfo?: () => { engaged?: boolean } }).bossInfo;
      if (typeof bi === 'function') {
        if (bi.call(a)?.engaged) return true;
        continue;
      }
      const dx = a.pos.x - this.pos.x, dz = a.pos.z - this.pos.z;
      if (dx * dx + dz * dz > R2) continue;
      const aw = (a as { awareness?: () => string }).awareness;
      if (typeof aw === 'function' && aw.call(a) === 'alert') return true;
    }
    return false;
  }

  private moveNoise(landImpact: number): number {
    const m = this.body;
    let n = 0;
    const sp = m.speedXZ();
    if (m.skimming) n = STEALTH.noiseSprint;
    else if (m.mode === 'ground' && m.grounded && sp >= 0.5 && (!m.sneaking || m.wading || m.crouchSprinting)) {
      if (m.crouchSprinting) n = STEALTH.noiseWalk; // fast crouched run: louder than sneak (0 m), quieter than run (7 m)
      else if (m.crouched && sp > MOVE.sneakSpeed + 0.5) n = this.inDense ? STEALTH.dense.noiseRun : STEALTH.noiseRun; // crouch-braking out of a slide
      else if (m.crouched) n = STEALTH.noiseWalk; // (a wading sneak)
      else {
        // shared bands (plan §9.1): a held sprint counts as sprinting from just under run speed; thickets rustle louder
        const band = m.sprinting && sp > MOVE.runSpeed * 0.95 ? Math.max(sp, MOVE.runSpeed + 0.3) : sp;
        n = movementNoise(band, false, this.inThicket, MOVE.runSpeed, MOVE.walkSpeed, this.inDense);
      }
      if (m.wading) n *= MOVE.waterNoiseMul; // shallow water is loud, sneaking or not
    } else if (m.mode === 'dodge' && m.stealthRoll) {
      n = m.wading ? STEALTH.noiseWalk * MOVE.waterNoiseMul : STEALTH.noiseSneak; // stealth roll: as quiet as sneaking
    } else if (m.mode === 'slide' || m.mode === 'wallRun' || m.mode === 'dodge') n = (m.mode === 'dodge' && this.rollDense) || (m.mode === 'slide' && this.inDense) ? STEALTH.dense.noiseRun : STEALTH.noiseRun;
    else if (m.mode === 'swim' && sp >= 0.5) n = STEALTH.noiseWalk;
    else if (m.steepSliding && m.mode === 'air' && sp > STEEP.noiseSpeed) n = this.inDense ? STEALTH.dense.noiseRun : STEALTH.noiseRun; // sliding scree is audible
    if (landImpact > STEALTH.noiseLandSpeed) n = Math.max(n, STEALTH.noiseLand);
    return n;
  }

  /**
   * HEALTH: regeneration — only while NO enemy is engaged with him (HEALTH_RULES.regenOnlyUnengaged), and very slow: a
   * pip every `regenInterval` s once he has been BOTH unhurt and unengaged for `regenDelay` s. Any damage or any
   * engagement restarts the delay; an engagement also restarts the interval (nothing is banked through a fight).
   * restore() fills HP and restarts the interval; respawn() restarts both.
   */
  private regen(ctx: SimContext): void {
    const h = this.health;
    const R = HEALTH_RULES;
    if (h.hp >= h.max || !R.regenByWaiting) {
      this.regenT = 0;
      return;
    }
    // (the engagement scan runs only while a pip could come — not at full HP)
    if (R.regenOnlyUnengaged) {
      if (regenSuppressed(ctx, this)) {
        this.unengagedT = 0;
        this.regenT = 0;
        return;
      }
      this.unengagedT += ctx.dt;
    }
    const quiet = R.regenOnlyUnengaged ? Math.min(h.sinceHit, this.unengagedT) : h.sinceHit;
    if (quiet < R.regenDelay) {
      this.regenT = 0;
      return;
    }
    this.regenT += ctx.dt;
    if (this.regenT >= R.regenInterval - 1e-9) {
      this.regenT -= R.regenInterval;
      h.heal(1);
    }
  }

  /**
   * Legacy (PLAIN) checkpoints: in range (PLAYER.checkpointRadius in plan and height) the NEAREST one in range becomes the respawn point and the hazard-return anchor, with one `checkpoint` event when it
   * CHANGES (P-SHRINE: two plain checkpoints in range used to alternate and emit both every tick). Shrines
   * (`Checkpoint.shrine`) are resume points for the game shell, not checkpoints: never healed at, never an event, never
   * a respawn / hazard-return pose. A mini-boss's exit (`Checkpoint.bossExit`) likewise: reached only by that boss's fall.
   * ZONES: a plain checkpoint's `activateZones` also count as reaching it — his feet inside any box (bounds inclusive),
   * under the same condition as the radius (alive: this runs only while he is). A zone hit WINS over proximity (the
   * first zoned checkpoint in level order, ahead of any in radius); the checkpoint stays plain — the respawn point and
   * hazard-return anchor at its own `pos`, never saved, never a resume point. A checkpoint without zones is unchanged.
   */
  private checkpoints(ctx: SimContext): void {
    let near: Checkpoint | null = null;
    let best = Infinity;
    for (const cp of ctx.level.checkpoints) {
      if (cp.shrine || cp.bossExit !== undefined) continue;
      // (a zone hit ranks −1: ahead of every radius hit, and the first zoned one keeps it)
      const d = reachRank(cp, this.body.pos);
      if (d === null) continue;
      if (d < best) {
        best = d;
        near = cp;
      }
    }
    if (!near) return;
    // (HEALTH: plain checkpoints never heal — REWARD.checkpointHeals; full restores are a shrine bell and a resume)
    if (HEALTH_RULES.checkpointHeals && this.health.hp < this.health.max) this.health.heal(this.health.max);
    if (this.checkpointId !== near.id) {
      this.checkpointId = near.id;
      this.respawnPoint = { ...near.pos };
      this.body.checkpoint = { ...near.pos };
      ctx.events.emit('checkpoint', { id: near.id, pos: { ...near.pos } });
    }
  }

  view(): CharacterView {
    const m = this.body;
    const o = this.directive.anim;
    // the attack-rate multiplier in effect (2 while Berserk is active), from the combat module's attackRate() — 1 when
    // the module has none (a stub kit)
    const rate = (this.combat as { attackRate?: () => number }).attackRate?.() ?? 1;
    return {
      id: this.id,
      kind: 'player',
      pos: { ...m.pos },
      vel: { ...m.vel },
      yaw: m.yaw,
      anim: o?.anim ?? m.anim,
      animTime: o?.time ?? m.animTime,
      animProgress: o?.progress ?? m.animProgress(),
      comboIndex: o?.comboIndex ?? 0,
      charge: o?.charge ?? 0,
      swirlFire: o?.swirlFire,
      grounded: m.grounded,
      wallNormal: m.wallNormal ? { ...m.wallNormal } : null,
      climbDir: m.mode === 'climb' && m.climbDir ? { ...m.climbDir } : null,
      height: m.height,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: m.dodgeInvulnerable || !!this.directive.invulnerable,
      hitFlash: this.health.flash01,
      awareness: 'unaware',
      hidden: this.hidden,
      aim: o?.aim ?? null,
      targetId: this.directive.targetId ?? null,
      // foot planting: combat's plant point of the attack (CharacterView.plantAt — contract PR #21; typed cast until then)
      ...(o?.plantAt !== undefined ? ({ plantAt: o.plantAt } as object) : {}),
      // the attack's phase ('startup' | 'active' | 'recovery'), as combat sends it on its AnimOverride (absent = no attack)
      ...((o as { attackPhase?: CharacterView['attackPhase'] } | null | undefined)?.attackPhase !== undefined ? { attackPhase: (o as { attackPhase?: CharacterView['attackPhase'] }).attackPhase } : {}),
      ...(this.spawning ? { presence: this.pendingSpawn ? 0 : 1 - this.spawnT / this.spawnDur } : this.vanish ? { presence: 0 } : this.phased ? { presence: 0.25 } : {}),
      ...(this.berserk ? { berserk: true } : {}),
      // the motor's own animation under an UPPER-BODY override (Fire's cast, the shuriken throw, the charge wind-up —
      // the legs keep running / jumping / landing beneath them): CharacterView.motorAnim / Time / Progress (contract
      // #179); absent when no such override replaces `anim`
      ...(o && UPPER_BODY.has(o.anim) ? { motorAnim: m.anim, motorAnimTime: m.animTime, motorAnimProgress: m.animProgress() } : {}),
      // v5.1: the Phase step's rate limit for VFX / HUD (contract fields pending — typed cast): seconds until the next
      // step is allowed (0 = ready), and the air steps left while airborne (absent on the ground)
      ...({ phaseLock: m.phaseLockT, ...(!m.grounded ? { airPhaseLeft: m.airPhaseLeft } : {}) } as object),
      // CharacterView.attackRate (contract #250 pending — typed cast): Characters speed the swing poses by it; absent at 1
      ...(rate !== 1 ? ({ attackRate: rate } as object) : {}),
      ...(this.phased ? { phased: true } : {}),
      ...(this.crossingReady !== undefined && this.crossingReadyAt === this.body.placements && this.alive() && !this.spawning ? { crossingReady: this.crossingReady } : {}),
    };
  }
}

/** The net's per-step samples (review #408, finding 6): a fixed-capacity ring of typed arrays — nothing allocated per step. */
class NetRing {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly dt: Float64Array;
  readonly q: Int8Array;
  readonly esc: Uint8Array;
  readonly g: Uint8Array;
  readonly sw: Uint8Array;
  /** The next write index, and the number of samples held. */
  head = 0;
  n = 0;
  constructor(readonly cap: number) {
    this.x = new Float64Array(cap); this.y = new Float64Array(cap); this.z = new Float64Array(cap); this.dt = new Float64Array(cap);
    this.q = new Int8Array(cap); this.esc = new Uint8Array(cap); this.g = new Uint8Array(cap); this.sw = new Uint8Array(cap);
  }
  clear(): void { this.n = 0; }
  push(x: number, y: number, z: number, q: number, esc: boolean, dt: number, g: boolean, sw: boolean): void {
    const i = this.head;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.dt[i] = dt; this.q[i] = q; this.esc[i] = esc ? 1 : 0; this.g[i] = g ? 1 : 0; this.sw[i] = sw ? 1 : 0;
    this.head = (i + 1) % this.cap;
    if (this.n < this.cap) this.n++;
  }
  /** The buffer index of the k-th newest sample (k = 0: the newest). */
  at(k: number): number { return (this.head - 1 - k + 2 * this.cap) % this.cap; }
}

/** A box's middle plane across its thin axis: which side of it is he on? */
interface Plane { ax: 'x' | 'z'; at: number }
const planeOf = (b: Box3): Plane => { const ax = b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z'; return { ax, at: (b.min[ax] + b.max[ax]) / 2 }; };

/** Does the plan segment a→b cross the box's plan rectangle, with the box overlapping the body's height span between
 *  them (the lower foot + 0.1 m … the higher foot + 1.7 m)? Liang–Barsky on x / z; no closure, nothing allocated. */
function segCrossesBox(a: Vec3, b: Vec3, box: Box3): boolean {
  if (box.max.y <= Math.min(a.y, b.y) + 0.1 || box.min.y >= Math.max(a.y, b.y) + 1.7) return false;
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dz = b.z - a.z;
  const P0 = -dx, Q0 = a.x - box.min.x, P1 = dx, Q1 = box.max.x - a.x, P2 = -dz, Q2 = a.z - box.min.z, P3 = dz, Q3 = box.max.z - a.z;
  for (let e = 0; e < 4; e++) {
    const pp = e === 0 ? P0 : e === 1 ? P1 : e === 2 ? P2 : P3, qq = e === 0 ? Q0 : e === 1 ? Q1 : e === 2 ? Q2 : Q3;
    if (Math.abs(pp) < 1e-12) { if (qq < 0) return false; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 <= t1;
}
