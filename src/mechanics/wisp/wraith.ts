// THE MAUSOLEUM WRAITH GUARD (Captain 990a4107; Mechanics Lead 624fd9c7): a standalone ghost ninja hovering before the
// tomb behind the Hollow Ronin's cemetery so the player meets a wisp's marked charge before the Ronin's fight.
//
//  - Authored as EnemySpawn { kind: 'ninja', class: 'wisp', ground: Box3[], patrol?: Vec3[] }. Bare class 'wisp'
//    without ground stays rejected by wispGuard.ts.
//  - 3 lives (1 HP each). A hit from ON its ground costs 1 life: hits 1 & 2 dissolve (0.4 s) and rise from another
//    grave in front of the player (>= 5 m, on its ground) with 0 kill credit; hit 3 dissolves for good as 1 ordinary
//    kill (alive() === false, saved as dead in runSave.ts).
//  - A hit from OUTSIDE its ground dissolves it and rises it back at its post, costing 0 lives.
//  - Quicker each life (cooldown 5.5 -> 4.2 -> 3.2 s, rise 1.2 -> 1.0 -> 0.8 s, drift 3.0 -> 3.5 -> 4.0 m/s), while
//    the warning stays >= 1.0 s on all 3 lives and it must be in the player's picture for >= 0.5 s after every rise
//    before a charge warning opens.
//  - Disengage: drifts back between the lanterns unaware, keeping its remaining lives (never heals on disengage).
//  - Cannot be launched (no launchable()), stood on (not a solid), or bounced on: zero height gain off it.
//
// IN A HEART BATTLE (Level.battles names its group; `battle` is null for the guard above and none of this runs):
//  - It starts BURIED at its post: no body, unseen, untargetable. It wakes when a fellow member knows of the player (or
//    the battle tells it, or it has no fellow left and sees him), and rises once nothing of the battle holds it: he is on
//    the ground, it does not stand by, and an opening's `alone` is over (its `quiet`, if the first turn is its own).
//  - EVERY RISE, the first and those of lives 2 and 3, is from a grave (its post counts as one) in the player's picture,
//    >= 8 m from him if there is one, else >= 5 m, else from open ground in his picture. With none it waits.
//    (Only after a hit from outside its ground, which costs no life, does it rise at its post as the guard above does.)
//  - ONE WARNING AT A TIME: a charge asks the shared turn last and holds it to its contact; every other end frees it at once.
//  - THE EDGE: across it, or standing by, it sees nothing and begins nothing.
import type { Actor, AnimState, Awareness, Battle, CharacterView, EnemySpawn, HitInfo, HitResult, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, clamp, distXZ, forwardFromYaw } from '../../core/math';
import { emitGroundTellEnd, LIT_FLARE, padField, WEDGE_PAD } from '../boss/groundTells';
import { squadFor, type Squad } from '../enemies';
import { battleOf, edgeBetween, feetOfThrow, inArena, nearestInArena, onGround, ownGround, standsBy } from '../shared/battle';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import type { AlertReason, EnemyActor, EnemyDeps } from '../shared/enemy';
import { boxInWedge, facingWedge, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { inPicture, stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { TURN, type SharedTurn } from '../shared/turn';
import { cemeteryLock } from './cemeteryWisps';
import { BLOCKED_GATE, chargeIsClear, ghostMove, ghostSpotOk, WISP, wedgesProvablyApart, type WispHost } from './wisp';
import { StallClock } from '../shared/stallClock';
import { findLevelRiseSpot, GhostWallRouter } from './wallRoute';

const TICK = FIXED_DT;

/** The mausoleum wraith's numbers (Mechanics Lead 624fd9c7). */
export const WRAITH = {
  lives: 3,
  /** Per-life (lives 1 -> 2 -> 3) pause from start of last dash to next windup (s). */
  cooldown: [5.5, 4.2, 3.2] as readonly [number, number, number],
  /** Per-life rise duration (s). */
  riseTime: [1.2, 1.0, 0.8] as readonly [number, number, number],
  /** Per-life hover drift speed (m/s). */
  drift: [3.0, 3.5, 4.0] as readonly [number, number, number],
  /** Minimum s in the player's picture after a rise before a charge warning may open. */
  inPictureBeforeWarn: 0.5,
  /** Minimum horizontal distance (m) from the player when rising at a grave. */
  minRiseDist: 5.0,
  /** (a heart battle) ... and the distance it prefers, wherever a grave in the player's picture allows it. */
  farRiseDist: 8.0,
  /** Horizontal distance (m) at which the idle wraith turns to watch an approaching player. */
  watchRange: 24,
  /** Horizontal distance (m) at which the idle wraith alerts on sight. */
  aggroRange: 16,
  /** Seconds with player off ground or out of sight before drifting back to post. */
  disengageTime: 8.0,
};

/** Where its body is while it is buried: nowhere anything reaches. */
const NO_BODY: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: -1e6, z: 0 } };

type WraithSeq = 'buried' | 'idle' | 'rise' | 'hover' | 'windup' | 'dash' | 'cut' | 'recover' | 'dissolve' | 'return' | 'gone';

let wraithTellSeq = 500_000;

/** Dedicated enemy groupId of the standalone mausoleum wraith (`MAUSOLEUM.wraithGroup` in `world/journey/mausoleum.ts`). */
const MAUSOLEUM_WRAITH_GROUP = 4010;

export class WraithActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  /** Dissolving tomb wraith gives no air-swipe pogo (Lead 7b55e1ee); Ronin's summoned WispActor does not set this. */
  readonly noPogo = true;
  readonly groupId: number;
  readonly pos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly ground: readonly Box3[];
  private readonly graves: readonly Vec3[];
  private readonly host: WispHost;

  private livesLeft = WRAITH.lives;
  private dead = false;
  private seq: WraithSeq = 'idle';
  private t = 0;
  private presence = 1;
  private cooldown: number = WISP.charge.first;
  private inPictureT = 0;
  private unseenT = 0;
  private blockedSightT = 0;
  private sightTarget: Vec3 | null = null;
  private readonly wallRouter = new GhostWallRouter();
  get wallRouteUses(): number { return this.wallRouter.uses; }
  /** Candidate places/steps refused by `inArena`. */
  arenaRefused = 0;
  private readonly stallClock = new StallClock(2.0, 4.0);
  private stallRiseTarget: Vec3 | null = null;
  private stallRisePending = false;
  /** Counter: how many stall-rises onto the player's level this wraith has performed. */
  stallRises = 0;
  /** Physics probes spent by the last `findLevelRiseSpot` call (<= 400). */
  lastRiseProbes = 0;
  private orbitDir: 1 | -1;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private animProgress = 0;
  private riseDuration: number = WRAITH.riseTime[0];
  private pendingRiseToPost = false;

  // ---- in a heart battle (null / unused without one)
  private readonly battle: Battle | null;
  private readonly usesCemeteryLock: boolean;
  /** Winter's main wraiths (`acts[].mains`): steer back into camera picture while hovering and prefer central graves. */
  private readonly stayInPicture: boolean;
  private outOfPicT = 0;
  private squad: Squad | null = null;
  private retired = false;
  /** (buried) it knows of the player; it rises a step later at the soonest, when the battle's runner has said who waits */
  private roused = false;
  /** sim time at which the battle's opening was first seen under way (NaN: it is not) */
  private openAt = NaN;
  /** Funeral opening (opening.mourning) phase: 'before' (battle not yet in TURN.alone) -> 'alone' (knight's 5 s) -> 'open'. */
  private mourningStage: 'before' | 'alone' | 'open' = 'before';
  /** Funeral opening first rise: lifts +1.2 m above hover, holds 1.5 s facing player, then sinks 0.5 s to hover. */
  private openingLift = false;
  private openingHoldT = 0;
  private openingBaseY = 0;

  // active charge state (same protocol as WispActor)
  private tellId = 0;
  private tellAt = 0;
  private riseTell = 0;
  private a: Vec3 | null = null;
  private b: Vec3 | null = null;
  private laneYaw = 0;
  private dashLen = 0;
  private dashT = 0;
  private dangerStart = 0;
  private contactAt = 0;
  private cutStart = 0;
  private struck = false;
  private cutHarmless = false;
  private stoppedAt: Vec3 | null = null;
  private readonly marks = new Map<number, number>();
  private lastMarkAt = -Infinity;
  private now = 0;

  /** Counters for tests and benches. */
  readonly stats = { charges: 0, rises: 0, outsideHits: 0, landed: 0, evaded: 0, cuts: 0 };

  constructor(spawn: EnemySpawn, level: Level, _deps?: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.post = { ...spawn.pos };
    this.postYaw = spawn.yaw;
    this.pos = { ...spawn.pos };
    this.yaw = spawn.yaw;
    this.battle = battleOf(level, spawn.groupId) ?? null;
    this.usesCemeteryLock = spawn.groupId === MAUSOLEUM_WRAITH_GROUP;
    this.stayInPicture = !!this.battle?.acts?.some((a) => a.mains?.includes(spawn.id));
    this.ground = (this.battle && ownGround(level, this)) ?? spawn.ground ?? [];
    this.graves = spawn.patrol ?? [];
    this.orbitDir = spawn.id % 2 ? 1 : -1;
    this.host = {
      id: this.id,
      alive: () => !this.dead,
      wispQuiet: () => false,
      plannedCuts: () => [],
      wispInCourt: (p: Vec3) => this.inGround(p),
      wispSquad: () => null,
    };
    if (this.battle) {
      this.seq = 'buried';
      this.presence = 0;
    }
  }

  /** No body contact while dissolving, rising below hittable presence, or dead; never pushes or holds up the player. */
  get noBodyContact(): boolean {
    return !this.hittable();
  }

  private stage(): 0 | 1 | 2 {
    return clamp(WRAITH.lives - this.livesLeft, 0, 2) as 0 | 1 | 2;
  }

  private inGround(p: Vec3): boolean {
    return this.ground.length > 0 && onGround(this.ground, p.x, p.z);
  }

  private hittable(): boolean {
    if (this.openingLift && this.seq === 'hover' && this.openingHoldT > 0.5) return false;
    return !this.dead && this.seq !== 'dissolve' && this.seq !== 'gone' && this.presence >= WISP.rise.hittablePresence - 1e-9;
  }

  bounds(): Box3 {
    if (this.seq === 'buried') return NO_BODY;
    const R = WISP.radius;
    return {
      min: { x: this.pos.x - R, y: this.pos.y, z: this.pos.z - R },
      max: { x: this.pos.x + R, y: this.pos.y + WISP.height, z: this.pos.z + R },
    };
  }

  /** Alive until the 3rd life falls (hits 1 & 2 dissolve and rise again without dying). */
  alive(): boolean {
    return !this.dead;
  }

  hp(): number {
    return this.dead ? 0 : this.livesLeft;
  }

  maxHp(): number {
    return WRAITH.lives;
  }

  lives(): number {
    return this.livesLeft;
  }

  currentSeq(): WraithSeq {
    return this.seq;
  }

  /** (combat/lockOn.ts) Never aimed at, locked or faced while it is buried. */
  untargetableNow(): boolean {
    return this.seq === 'buried';
  }

  awareness(): Awareness {
    if (this.seq === 'buried') return this.roused ? 'alert' : 'unaware';
    return this.seq === 'idle' || this.seq === 'return' ? 'unaware' : 'alert';
  }

  canBeAssassinatedBy(): boolean {
    return false;
  }

  notice(ctx: SimContext, at: Vec3, _reason: AlertReason): void {
    if (this.battle) {
      if (this.retired || (!this.battle.opening?.mourning && this.across(ctx, ctx.player))) return;
      if (this.seq === 'buried') {
        this.roused = true;
        return;
      }
      if (standsBy(ctx.physics, this)) return;
    }
    if (this.dead || this.seq === 'dissolve' || this.seq === 'gone' || this.seq === 'rise') return;
    if (this.seq === 'idle' || this.seq === 'return') {
      this.yaw = yawToward(this.pos, at);
      this.unseenT = 0;
      this.inPictureT = WRAITH.inPictureBeforeWarn; // already present before the lanterns
      this.cooldown = Math.min(this.cooldown, WISP.charge.first);
      this.setSeq('hover');
    }
  }

  /** Active charge tell for tests / debug. */
  tell(): { tellId: number; a: Vec3; b: Vec3; yaw: number; dangerStart: number; at: number } | null {
    return this.a && this.b && (this.seq === 'windup' || this.seq === 'dash' || this.seq === 'cut')
      ? { tellId: this.tellId, a: { ...this.a }, b: { ...this.b }, yaw: this.laneYaw, dangerStart: this.dangerStart, at: this.tellAt }
      : null;
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResult {
    if (!this.hittable()) return { applied: false, damage: 0, killed: false };
    // (deliverHit turns such a blow itself; this holds for one that comes another way)
    if (this.battle && standsBy(ctx.physics, this)) return NO_HIT;
    const attacker = ctx.actors.find((a) => a.id === hit.attackerId);
    const thrown = (hit as { thrownFrom?: Vec3 }).thrownFrom;
    const from = thrown ? feetOfThrow(thrown) : (attacker?.pos ?? ctx.player?.pos ?? null);
    const across = !!this.battle && !!from && edgeBetween(ctx, this, { id: hit.attackerId, pos: from });
    const onOwnGround = !!from && this.inGround(from) && !across;

    this.callOffTell(ctx);
    this.cancelMarks(ctx);
    this.endTurn(ctx);

    if (!onOwnGround) {
      // Lead 624fd9c7: hit from outside its ground dissolves and rises at its post, costing 0 lives.
      this.stats.outsideHits++;
      this.pendingRiseToPost = true;
      this.setSeq('dissolve');
      return { applied: true, damage: 0, killed: false };
    }

    this.livesLeft = Math.max(0, this.livesLeft - 1);
    if (this.livesLeft <= 0) {
      this.dead = true;
      this.turn(ctx)?.drop(this.id, ctx.time);
      this.pendingRiseToPost = false;
      this.setSeq('dissolve');
      return { applied: true, damage: 1, killed: true };
    }

    this.pendingRiseToPost = false;
    this.setSeq('dissolve');
    return { applied: true, damage: 1, killed: false };
  }

  settleTells(ctx: SimContext): void {
    this.cancelMarks(ctx);
  }

  /** (a heart battle comes to rest, falls asleep or is won) An open warning is over in this step and the turn free. A cut
   *  whose contact tick has come still lands. */
  callOff(ctx: SimContext): void {
    this.stallClock.reset();
    this.stallRiseTarget = null;
    this.stallRisePending = false;
    if (this.battle?.opening?.mourning) {
      this.mourningStage = 'before';
      this.openingLift = false;
      this.openingHoldT = 0;
    }
    if (!this.a || this.struck || ctx.time >= this.contactAt - 1e-9) return;
    this.callOffTell(ctx);
    this.endTurn(ctx);
    this.setSeq('hover');
  }

  /** (Actor.retire) Taken out of a heart battle: no mark, no turn and no place in the squad stays behind. */
  retire(ctx: SimContext): void {
    this.stallClock.reset();
    this.stallRiseTarget = null;
    this.stallRisePending = false;
    this.wallRouter.clear();
    if (!this.battle || this.retired) return;
    this.callOffTell(ctx);
    this.cancelMarks(ctx);
    this.turn(ctx)?.drop(this.id, ctx.time);
    const squad = this.squad;
    if (squad && squad.members.get(this.id) === this) squad.leave(this.id);
    this.squad = null;
    this.retired = true;
  }

  // ---------------------------------------------------------------- the heart battle
  /** The battle's shared turn; null without a battle. */
  private turn(ctx: SimContext): SharedTurn | null {
    return this.battle && !this.retired ? squadFor(ctx.physics, this.groupId).turn : null;
  }

  private endTurn(ctx: SimContext): void {
    this.turn(ctx)?.end(this.id, ctx.time);
    if (this.usesCemeteryLock) cemeteryLock(ctx)?.release(this.id);
  }

  /** The battle's edge lies between it and the player (or the battle sleeps). */
  private across(ctx: SimContext, p: Actor | null): boolean {
    return !!this.battle && edgeBetween(ctx, this, p);
  }

  private waits(ctx: SimContext): boolean {
    return !!this.battle && standsBy(ctx.physics, this);
  }

  private knightAlive(ctx: SimContext): boolean {
    const first = this.battle?.opening?.first;
    return first !== undefined && ctx.actors.some((a) => a.id === first && a.alive());
  }

  /** Funeral opening (opening.mourning): sampled every tick in update() so buried, rise, hover, lifted hold, dissolve, and across all follow TURN.alone cleanly. */
  private openingAlone(ctx: SimContext, _p: Actor | null): boolean {
    if (!this.battle?.opening?.mourning) return false;
    if (this.livesLeft < WRAITH.lives) {
      this.mourningStage = 'open';
      return false;
    }
    const isAlone = this.turn(ctx)?.limit(ctx.time) === TURN.alone;
    if (this.mourningStage === 'before') {
      if (isAlone) this.mourningStage = 'alone';
      else if (!this.knightAlive(ctx)) this.mourningStage = 'open';
    }
    if (this.mourningStage === 'alone' && (!isAlone || !this.knightAlive(ctx))) this.mourningStage = 'open';
    return this.mourningStage !== 'open';
  }

  /** May it come out of a grave now? */
  private released(ctx: SimContext, p: Actor | null): boolean {
    const mourning = !!this.battle?.opening?.mourning;
    if (!p || !p.alive() || (!mourning && this.across(ctx, p)) || this.waits(ctx)) return false;
    const o = this.battle?.opening;
    if (!o) return true;
    if (mourning) {
      this.openingAlone(ctx, p);
      return this.mourningStage === 'open';
    }
    // (the turn's limit is TURN.alone exactly while an opening's `alone` runs)
    if (this.turn(ctx)?.limit(ctx.time) !== TURN.alone) {
      this.openAt = NaN;
      return true;
    }
    if (Number.isNaN(this.openAt)) this.openAt = ctx.time;
    return o.first === this.id && ctx.time - this.openAt >= o.quiet - 1e-9;
  }

  private runBuried(ctx: SimContext, p: Actor | null): void {
    const mourning = !!this.battle?.opening?.mourning;
    if (!p || !p.alive() || (!mourning && this.across(ctx, p))) {
      this.roused = false;
      if (mourning) this.mourningStage = 'before';
      return;
    }
    if (!this.roused) {
      this.roused = this.wakes(ctx, p);
      if (!this.roused || !mourning) return;
    }
    if (mourning) {
      const held = this.openingAlone(ctx, p);
      // Still 'before' or 'alone': rise at this.post as soon as it is in the player's picture (>= 5 m, ghostSpotOk, 1.2 s)
      if (this.livesLeft === WRAITH.lives && held) {
        if (this.waits(ctx) || distXZ(this.post, p.pos) < WRAITH.minRiseDist) return;
        const g = ctx.physics.groundHeight(this.post.x, this.post.z, Math.max(this.post.y, p.pos.y) + 2.0);
        if (!Number.isFinite(g.y)) return;
        const spot = { x: this.post.x, y: g.y, z: this.post.z };
        if (inPicture(ctx, { ...spot, y: g.y + WISP.chest }) && ghostSpotOk(ctx, this.host, spot)) {
          this.openingLift = true;
          this.openingHoldT = 2.0; // 1.5 s high hold (+1.2 m) + 0.5 s smooth sink to hover
          this.openingBaseY = g.y;
          this.riseAt(ctx, p, spot);
        }
        return;
      }
    }
    if (this.released(ctx, p)) this.beginRise(ctx, p);
  }

  /** Does a fellow member know of the player (or show '?' suspicious in a mourning opening)? With none left alive: does it see him itself? */
  private wakes(ctx: SimContext, p: Actor): boolean {
    const mourning = !!this.battle?.opening?.mourning;
    let fellows = false;
    for (const a of ctx.actors) {
      // (hp, not alive(): a white between two portals is there)
      if (a === this || (a as { groupId?: number }).groupId !== this.groupId || a.hp() <= 0) continue;
      const aw = a.awareness();
      if (aw === 'alert' || (mourning && aw === 'suspicious' && distXZ(this.post, p.pos) <= WRAITH.watchRange)) return true;
      fellows = true;
    }
    return !fellows && this.seesPlayer(ctx, p, WRAITH.watchRange);
  }

  private riseClear(ctx: SimContext, q: Vec3): boolean {
    if (this.battle?.acts?.length && (!ctx.player || distXZ(q, ctx.player.pos) > WISP.charge.maxLen + WISP.charge.short)) return false;
    for (const a of ctx.actors) {
      if (a === this || !(a instanceof WraithActor) || !a.alive() || a.seq === 'buried' || a.seq === 'dissolve' || a.seq === 'gone') continue;
      if (distXZ(q, a.pos) < 3.0) return false;
    }
    return true;
  }

  /** Where it rises in a heart battle: always in the player's picture and >= 5 m from him; null: nowhere now. */
  private pickGrave(ctx: SimContext, p: Actor): Vec3 | null {
    const prev = { ...this.pos };
    const valid = (q: Vec3, min: number): Vec3 | null => {
      if (!this.inGround(q) || distXZ(q, p.pos) < min) return null;
      if (!inArena(ctx.physics, this, q.x, q.z, q.y)) { this.arenaRefused++; return null; }
      if (!this.riseClear(ctx, q)) return null;
      const g = ctx.physics.groundHeight(q.x, q.z, Math.max(q.y, p.pos.y) + 2.0);
      if (!Number.isFinite(g.y)) return null;
      const spot = { x: q.x, y: g.y, z: q.z };
      return inPicture(ctx, { ...spot, y: g.y + WISP.chest }) && ghostSpotOk(ctx, this.host, spot) ? spot : null;
    };
    const first = this.livesLeft === WRAITH.lives;
    for (const min of [WRAITH.farRiseDist, WRAITH.minRiseDist]) {
      // another grave than the one it fell at, if there is one
      for (const other of first ? [false] : [true, false]) {
        let best: Vec3 | null = null;
        let bestScore = Infinity;
        for (const g of [this.post, ...this.graves]) {
          if (other && distXZ(g, prev) < 2.0) continue;
          const c = valid(g, min);
          if (!c) continue;
          const f = forwardFromYaw(ctx.input.cameraYaw);
          const dist = Math.max(0.1, distXZ(c, p.pos));
          const ideal = this.stayInPicture ? 12.0 : WISP.hover.ideal;
          const centerPen = this.stayInPicture ? (1 - ((c.x - p.pos.x) * f.x + (c.z - p.pos.z) * f.z) / dist) * 4 : 0;
          const score = Math.abs(dist - ideal) + centerPen;
          if (score < bestScore) {
            bestScore = score;
            best = c;
          }
        }
        if (best) return best;
      }
    }
    for (const d of this.stayInPicture ? [12.0, 10.0, 8.5, 7.0, 5.5] : [8.5, 10.0, 12.0, 7.0, 5.5]) {
      for (const off of [0, 0.25, -0.25, 0.5, -0.5, 0.7, -0.7]) {
        const f = forwardFromYaw(ctx.input.cameraYaw + off);
        const c = valid({ x: p.pos.x + f.x * d, y: p.pos.y, z: p.pos.z + f.z * d }, WRAITH.minRiseDist);
        if (c) return c;
      }
    }
    return null;
  }

  private setSeq(s: WraithSeq): void {
    if (s !== 'hover') this.inPictureT = 0;
    this.seq = s;
    this.t = 0;
    if (s === 'dissolve') {
      this.openingLift = false;
      this.openingHoldT = 0;
    }
    this.blockedSightT = 0;
    this.outOfPicT = 0;
    this.sightTarget = null;
  }

  private mark(ctx: SimContext, tellId: number, dangerAt: number): void {
    this.marks.set(tellId, dangerAt);
    this.lastMarkAt = ctx.time;
  }

  private resolveMark(tellId: number): void {
    this.marks.delete(tellId);
  }

  private cancelMarks(ctx: SimContext): void {
    for (const tellId of this.marks.keys()) ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId });
    this.marks.clear();
  }

  private callOffTell(ctx: SimContext): void {
    if (!this.a || this.struck) return;
    if (this.marks.has(this.tellId)) {
      ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: this.tellId });
      this.marks.delete(this.tellId);
    }
    this.a = this.b = null;
  }

  private publishRise(ctx: SimContext, duration: number): void {
    const tellId = wraithTellSeq++;
    this.riseTell = tellId;
    ctx.events.emit('groundTell', {
      ownerId: this.id,
      kind: 'wispRise',
      a: { ...this.pos },
      radius: WISP.rise.markRadius,
      duration,
      startTime: ctx.time,
      tellId,
      dangerStart: duration,
    });
    this.mark(ctx, tellId, ctx.time + duration);
  }

  // ---------------------------------------------------------------- per-step update
  update(ctx: SimContext): void {
    if (this.seq === 'gone' || this.retired) return;
    if (this.battle && !this.dead) {
      const squad = squadFor(ctx.physics, this.groupId);
      if (squad.members.get(this.id) !== this) squad.join(this);
      this.squad = squad;
    }
    const dt = ctx.dt;
    this.now = ctx.time;
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.vel.x = 0;
    this.vel.z = 0;

    const p = ctx.player;
    if (this.battle?.opening?.mourning) this.openingAlone(ctx, p);
    if (this.usesCemeteryLock && (this.seq === 'windup' || this.seq === 'dash' || (this.seq === 'cut' && !this.struck))) cemeteryLock(ctx)?.claim(this.id);
    switch (this.seq) {
      case 'buried':
        this.runBuried(ctx, p);
        break;
      case 'idle':
        this.presence = 1;
        this.runIdle(ctx, p);
        break;
      case 'return':
        this.presence = 1;
        this.runReturn(ctx, p);
        break;
      case 'rise':
        this.presence = clamp(this.t / this.riseDuration, 0, 1);
        if (this.openingLift && this.battle?.opening?.mourning) {
          this.pos.y = this.openingBaseY + 1.2 * this.presence;
        }
        if (p) this.yaw = yawToward(this.pos, p.pos);
        if (this.t >= this.riseDuration - 1e-9) {
          this.presence = 1;
          this.resolveMark(this.riseTell);
          this.inPictureT = 0;
          this.cooldown = Math.max(this.cooldown, WISP.charge.first);
          this.setSeq(this.pendingRiseToPost && (!p || !this.inGround(p.pos)) ? 'idle' : 'hover');
          this.pendingRiseToPost = false;
        }
        break;
      case 'hover':
        this.presence = 1;
        this.runHover(ctx, p);
        break;
      case 'windup':
        this.runWindup(ctx);
        break;
      case 'dash':
        this.runDash(ctx);
        break;
      case 'cut':
        this.runCut(ctx);
        break;
      case 'recover':
        if (p?.alive()) this.turn(ctx)?.mayPress(this.id, ctx.time, distXZ(this.pos, p.pos)); // (it stands near him: its place is counted)
        if (this.t >= WISP.charge.recover - 1e-9) this.setSeq('hover');
        break;
      case 'dissolve':
        this.presence = clamp(1 - this.t / WISP.dissolve, 0, 1);
        if (this.t >= WISP.dissolve - 1e-9) {
          // A reservation can go stale during dissolve. Fall through to the visible graves/ring and retry buried if full.
          const reserved = this.stallRiseTarget ?? (this.pendingRiseToPost ? this.post : null);
          if (reserved && this.battle?.acts?.length && !this.riseClear(ctx, reserved)) {
            this.stallRiseTarget = null;
            this.pendingRiseToPost = false;
          }
          if (this.dead) {
            this.presence = 0;
            this.seq = 'gone';
          } else if (this.stallRiseTarget) {
            this.beginRise(ctx, p);
          } else if (this.battle && !this.pendingRiseToPost) {
            // (a heart battle: under the ground again, until a grave in his picture is free for it)
            this.setSeq('buried');
            this.presence = 0;
            this.roused = true;
            this.runBuried(ctx, p);
          } else {
            this.beginRise(ctx, p);
          }
        }
        break;
    }
    this.updateAnim(dt);
  }

  private seesPlayer(ctx: SimContext, p: Actor | null, range: number): boolean {
    if (!p || !p.alive() || this.across(ctx, p)) return false;
    const st = stealthOf(p);
    if (st.hidden || st.phased) return false;
    if (distXZ(this.pos, p.pos) > range) return false;
    return ctx.physics.lineOfSight(
      { x: this.pos.x, y: this.pos.y + WISP.chest, z: this.pos.z },
      { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z },
    );
  }

  private runIdle(ctx: SimContext, p: Actor | null): void {
    if (!p || !p.alive()) {
      this.yaw = this.postYaw;
      return;
    }
    const d = distXZ(this.pos, p.pos);
    if (d <= WRAITH.watchRange && this.seesPlayer(ctx, p, WRAITH.watchRange)) {
      this.yaw = yawToward(this.pos, p.pos);
      if (d <= WRAITH.aggroRange && this.inGround(p.pos) && !this.waits(ctx)) {
        this.unseenT = 0;
        this.inPictureT = WRAITH.inPictureBeforeWarn;
        this.cooldown = WISP.charge.first;
        this.setSeq('hover');
      }
    } else {
      this.yaw = this.postYaw;
    }
  }

  private runReturn(ctx: SimContext, p: Actor | null): void {
    if (p && !this.waits(ctx) && this.inGround(p.pos) && this.seesPlayer(ctx, p, WRAITH.aggroRange)) {
      this.unseenT = 0;
      this.inPictureT = WRAITH.inPictureBeforeWarn;
      this.setSeq('hover');
      return;
    }
    const d = distXZ(this.pos, this.post);
    if (d <= 0.4) {
      this.pos.x = this.post.x;
      this.pos.y = this.post.y;
      this.pos.z = this.post.z;
      this.yaw = this.postYaw;
      this.setSeq('idle');
      return;
    }
    this.yaw = yawToward(this.pos, this.post);
    const speed = WRAITH.drift[this.stage()];
    if (!this.drift(ctx, this.yaw, Math.min(speed, d / ctx.dt))) {
      // blocked: settle at post
      this.pos.x = this.post.x;
      this.pos.y = this.post.y;
      this.pos.z = this.post.z;
      this.yaw = this.postYaw;
      this.setSeq('idle');
    }
  }

  private beginRise(ctx: SimContext, p: Actor | null): void {
    const stallSpot = this.stallRiseTarget;
    this.stallRiseTarget = null;
    const spot = stallSpot ?? (this.pendingRiseToPost ? this.post : this.battle ? p && this.pickGrave(ctx, p) : this.pickRiseSpot(ctx, p));
    if (!spot) return; // (a heart battle, and no place in his picture: it asks again next step)
    this.riseAt(ctx, p, spot);
  }

  private riseAt(ctx: SimContext, p: Actor | null, spot: Vec3): void {
    const g = ctx.physics.groundHeight(spot.x, spot.z, spot.y + 1.0);
    this.pos.x = spot.x;
    this.pos.y = Number.isFinite(g.y) ? g.y : spot.y;
    this.pos.z = spot.z;
    if (p) this.yaw = yawToward(this.pos, p.pos);
    this.presence = 0;
    this.inPictureT = 0;
    this.unseenT = 0;
    this.riseDuration = WRAITH.riseTime[this.stage()];
    this.stats.rises++;
    this.publishRise(ctx, this.riseDuration);
    this.setSeq('rise');
  }

  /** Pick a grave spot (from spawn.patrol, else a ring on spawn.ground) that is >= 5 m from the player,
   *  in front of his facing/view (never behind him), and on its ground. */
  private pickRiseSpot(ctx: SimContext, p: Actor | null): Vec3 {
    if (!p) return this.post;
    const prev = { ...this.pos };
    const viewYaw = ctx.input.cameraYaw;
    const ahead = (q: Vec3): boolean => {
      const f = forwardFromYaw(viewYaw);
      const dx = q.x - p.pos.x;
      const dz = q.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-3) return false;
      const dot = (dx * f.x + dz * f.z) / d;
      return inPicture(ctx, q) || dot > 0.2;
    };
    const valid = (q: Vec3, requireDifferent: boolean): Vec3 | null => {
      if (!this.inGround(q)) return null;
      if (!inArena(ctx.physics, this, q.x, q.z, q.y)) { this.arenaRefused++; return null; }
      if (distXZ(q, p.pos) < WRAITH.minRiseDist) return null;
      if (requireDifferent && distXZ(q, prev) < 2.0) return null;
      if (!ahead(q)) return null;
      const g = ctx.physics.groundHeight(q.x, q.z, Math.max(q.y, p.pos.y) + 2.0);
      if (!Number.isFinite(g.y)) return null;
      const at = { x: q.x, y: g.y, z: q.z };
      return ghostSpotOk(ctx, this.host, at) ? at : null;
    };

    // 1. Authored grave spots first (different grave, then any valid grave)
    for (const diff of [true, false]) {
      let best: Vec3 | null = null;
      let bestScore = Infinity;
      for (const g of this.graves) {
        const c = valid(g, diff);
        if (!c) continue;
        const score = Math.abs(distXZ(c, p.pos) - WISP.hover.ideal);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best) return best;
    }

    // 2. Fallback: ring in front of the player's view on spawn.ground (7..11 m, then 5..13 m)
    const offsets = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1.0, -1.0, 1.2, -1.2];
    for (const r of [8.5, 7.0, 10.0, 5.5, 12.0]) {
      for (const off of offsets) {
        const f = forwardFromYaw(viewYaw + off);
        const q = { x: p.pos.x + f.x * r, y: p.pos.y, z: p.pos.z + f.z * r };
        const c = valid(q, false);
        if (c) return c;
      }
    }

    // 3. Last resort: any spot on spawn.ground >= 5 m from player
    for (const g of this.graves) {
      if (this.inGround(g) && inArena(ctx.physics, this, g.x, g.z, g.y) && distXZ(g, p.pos) >= WRAITH.minRiseDist) return g;
    }
    return this.post;
  }

  private runHover(ctx: SimContext, p: Actor | null): void {
    if (this.battle?.opening?.mourning && this.openingLift) {
      if (this.mourningStage === 'open' && !this.knightAlive(ctx)) {
        // Smooth 0.5 s sink instead of a 1-frame 1.2 m pop when the knight falls during the high hold
        this.openingHoldT = Math.min(this.openingHoldT, 0.5);
      }
      if (p) this.yaw = yawToward(this.pos, p.pos);
      this.openingHoldT = Math.max(0, this.openingHoldT - ctx.dt);
      if (this.openingHoldT > 0.5) {
        this.pos.y = this.openingBaseY + 1.2;
        return;
      }
      if (this.openingHoldT > 0) {
        this.pos.y = this.openingBaseY + 1.2 * (this.openingHoldT / 0.5);
        return;
      }
      this.pos.y = this.openingBaseY;
      this.openingLift = false;
    }
    if (this.waits(ctx)) {
      this.setSeq('return'); // (its company or its act waits: back to its post, and nothing begins)
      return;
    }
    const onOwnGround =
      !!p &&
      p.alive() &&
      this.inGround(p.pos) &&
      !this.across(ctx, p) &&
      !stealthOf(p).hidden &&
      !stealthOf(p).phased;
    const canSee = onOwnGround && this.seesPlayer(ctx, p, 30);
    if (!onOwnGround) {
      this.unseenT += ctx.dt;
      this.blockedSightT = 0;
      this.sightTarget = null;
      if (this.unseenT >= WRAITH.disengageTime) {
        // Lead 624fd9c7: disengage keeps remaining lives, drifts back between the lanterns unaware.
        this.setSeq('return');
        return;
      }
    } else {
      this.unseenT = 0;
    }
    if (!inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
      const back = nearestInArena(ctx.physics, this, this.pos);
      if (back) {
        this.inPictureT = 0;
        this.wallRouter.clear();
        this.yaw = yawToward(this.pos, back);
        this.drift(ctx, this.yaw, WRAITH.drift[this.stage()], back);
        return;
      }
    }
    if (!p || !p.alive() || this.across(ctx, p)) {
      this.inPictureT = 0;
      return;
    }
    // Captain fallback (fc1d5bc1): while mourning opening has not begun ('before'), stay at post watching without drifting or charging
    if (this.battle?.opening?.mourning && this.mourningStage === 'before') {
      this.yaw = yawToward(this.pos, p.pos);
      return;
    }
    // Only steering widens beyond Winter's mains. The lift has finished; wait for the knight's solo too.
    const steer = this.stayInPicture || this.usesCemeteryLock || (this.battle?.opening?.mourning && this.mourningStage === 'open');
    const picPt = { x: this.pos.x, y: this.pos.y + WISP.chest, z: this.pos.z };
    const inPic = inPicture(ctx, picPt);
    if (!inPic) this.inPictureT = 0;
    if (inPic) {
      this.inPictureT += ctx.dt;
      if (!steer || Math.abs(angleDiff(ctx.input.cameraYaw, Math.atan2(this.pos.x - p.pos.x, this.pos.z - p.pos.z))) <= 0.35) this.outOfPicT = 0;
    } else if (steer) {
      this.outOfPicT += ctx.dt;
    }

    const d = distXZ(this.pos, p.pos);
    this.yaw = yawToward(this.pos, p.pos);

    const ready =
      canSee &&
      this.cooldown <= 0 &&
      this.inPictureT >= WRAITH.inPictureBeforeWarn - 1e-9 &&
      ctx.time - this.lastMarkAt >= WISP.charge.markGap - 1e-9;
    // (a heart battle) a place near him is asked for only when it is that near, or would charge; without one it holds off
    const turn = this.turn(ctx);
    let ring = turn?.ring(this.id) ?? null;
    let mayCharge = !this.openingAlone(ctx, p);
    if (turn && mayCharge) {
      const near = turn.limit(ctx.time)?.within;
      // Winter's mains charge from their hover band on the far turn, not from a blade's pressing place.
      if (!this.stayInPicture && (ready || (near !== undefined && d < near + TURN.clear))) {
        mayCharge = turn.mayPress(this.id, ctx.time, d);
        ring = mayCharge ? null : TURN.ring;
      }
    }
    if (ready && mayCharge && this.tryWindup(ctx, p)) {
      this.stallClock.reset();
      this.stallRisePending = false;
      return;
    }
    if (this.battle?.acts?.length && onOwnGround) {
      const due = this.cooldown <= 0 && mayCharge;
      const offLevel = Math.abs(this.pos.y - p.pos.y) > 1.2;
      const standing = offLevel || (!canSee && this.wallRouter.failed(ctx.time));
      if (!standing) this.stallRisePending = false;
      if (this.stallRisePending || this.stallClock.step(ctx.dt, due, standing, false)) {
        const res = findLevelRiseSpot(ctx, this.host, this, p, Math.max(1, this.stallClock.attempt));
        if (res.deferred) {
          this.stallRisePending = true;
        } else {
          this.stallRisePending = false;
          this.lastRiseProbes = res.probes;
          if (res.spot) {
            this.stallRiseTarget = res.spot;
            this.stallRises++;
            this.wallRouter.clear();
            this.setSeq('dissolve');
            return;
          }
        }
      }
    }
    const band = ring ? { min: ring.min, max: ring.max, ideal: (ring.min + ring.max) / 2 } : WISP.hover;

    const driftSpeed = WRAITH.drift[this.stage()];
    // Lead 09cb2dac: on its own ground with no sight or clear charge lane for 0.8 s, seek the nearest hover spot that can charge him.
    const wantsLine = onOwnGround && (!canSee || (ready && mayCharge));
    if (wantsLine) this.blockedSightT += ctx.dt;
    else if (this.blockedSightT < 0.8 - 1e-9) this.blockedSightT = 0;
    // Wall-bypass via shared ground planner (Lead e4be6b09 / 87cedf9d):
    // ZERO extra ray or probe on open ground or outside a battle with acts!
    if (this.battle?.acts?.length && onOwnGround) {
      if (canSee && !this.wallRouter.active()) {
        // open ground with sight: zero extra probes
      } else if (canSee && this.wallRouter.active()) {
        const routeTarget = this.sightTarget ?? p.pos;
        const rYaw = yawToward(this.pos, routeTarget);
        const rF = forwardFromYaw(rYaw);
        const rProbe = Math.min(3.0, distXZ(this.pos, routeTarget));
        if (ghostMove(ctx, this.host, this.pos, this.pos.x + rF.x * rProbe, this.pos.z + rF.z * rProbe)) {
          this.wallRouter.clear();
        } else {
          const wp = this.wallRouter.step(ctx, this.pos, p.pos);
          if (wp) { this.drift(ctx, yawToward(this.pos, wp), driftSpeed); return; }
        }
      } else if (this.blockedSightT >= 0.5 - 1e-9) {
        const routeTarget = this.sightTarget ?? p.pos;
        const rYaw = yawToward(this.pos, routeTarget);
        const rF = forwardFromYaw(rYaw);
        const rProbe = Math.min(3.0, distXZ(this.pos, routeTarget));
        const straightFree = !!ghostMove(ctx, this.host, this.pos, this.pos.x + rF.x * rProbe, this.pos.z + rF.z * rProbe);
        if (!straightFree || this.wallRouter.active()) {
          const wp = this.wallRouter.blindStep(ctx, this.pos, p.pos);
          if (wp === 'stalled') {
            this.stallRisePending = true; // the three seconds on this leg already paid the wait
            return;
          }
          if (wp) {
            this.drift(ctx, yawToward(this.pos, wp), driftSpeed);
            return;
          }
        }
      }
    }
    if (onOwnGround && this.blockedSightT >= 0.8 - 1e-9) {
      if (
        !this.sightTarget ||
        distXZ(this.pos, this.sightTarget) < 0.6 ||
        !this.seesFrom(ctx, this.sightTarget, p) ||
        !this.planCharge(ctx, p.pos, this.sightTarget)
      ) {
        this.sightTarget = this.findSightSpot(ctx, p, band);
      }
      if (this.sightTarget) {
        this.drift(ctx, yawToward(this.pos, this.sightTarget), driftSpeed);
        return;
      }
    }
    const ax = (this.pos.x - p.pos.x) / (d || 1);
    const az = (this.pos.z - p.pos.z) / (d || 1);
    let wx = 0;
    let wz = 0;
    if (d < band.min) {
      wx = ax;
      wz = az;
    } else if (d > band.max) {
      wx = -ax;
      wz = -az;
    } else {
      let orbitSpeed = WISP.hover.orbit;
      if (steer && this.outOfPicT >= 1.0) {
        const off = angleDiff(ctx.input.cameraYaw, Math.atan2(this.pos.x - p.pos.x, this.pos.z - p.pos.z));
        if (Math.abs(off) > 0.35) {
          this.orbitDir = off >= 0 ? 1 : -1;
          orbitSpeed = driftSpeed;
        }
      }
      const radial = clamp((band.ideal - d) / 1.5, -1, 1) * 0.6;
      wx = ax * radial + -az * this.orbitDir * (orbitSpeed / driftSpeed);
      wz = az * radial + ax * this.orbitDir * (orbitSpeed / driftSpeed);
    }
    const len = Math.hypot(wx, wz);
    if (len < 1e-6) return;
    const speed = d < band.min || d > band.max ? driftSpeed : Math.min(driftSpeed, driftSpeed * len);
    if (!this.drift(ctx, Math.atan2(wx, wz), speed)) this.orbitDir = this.orbitDir === 1 ? -1 : 1;
  }

  private seesFrom(ctx: SimContext, spot: Vec3, p: Actor): boolean {
    return ctx.physics.lineOfSight(
      { x: spot.x, y: spot.y + WISP.chest, z: spot.z },
      { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z },
    );
  }

  /** Nearest valid spot on its ground at hover distance around the player with clear line of sight to him. */
  private findSightSpot(ctx: SimContext, p: Actor, band: { min: number; max: number; ideal: number }): Vec3 | null {
    const baseYaw = yawToward(p.pos, this.pos);
    let best: Vec3 | null = null;
    let bestDist = Infinity;
    for (const r of [band.ideal, Math.max(band.min, band.ideal - 1.5), Math.min(band.max, band.ideal + 1.5)]) {
      for (let k = 0; k < 24; k++) {
        const a = baseYaw + ((k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 12;
        const f = forwardFromYaw(a);
        const rx = p.pos.x + f.x * r;
        const rz = p.pos.z + f.z * r;
        if (!this.inGround({ x: rx, y: p.pos.y, z: rz })) continue;
        if (!inArena(ctx.physics, this, rx, rz, p.pos.y)) { this.arenaRefused++; continue; }
        // (how far off it is is known without asking the world: one that is no nearer than the best so far cannot be the one, and is not looked at)
        const d = Math.hypot(this.pos.x - rx, this.pos.z - rz);
        if (d >= bestDist) continue;
        const g = ctx.physics.groundHeight(rx, rz, Math.max(this.pos.y, p.pos.y) + 2.0);
        if (!Number.isFinite(g.y)) continue;
        const spot = { x: rx, y: g.y, z: rz };
        if (!ghostSpotOk(ctx, this.host, spot) || !this.seesFrom(ctx, spot, p) || !this.planCharge(ctx, p.pos, spot)) continue;
        bestDist = d;
        best = spot;
      }
      if (best) return best;
    }
    return null;
  }

  private drift(ctx: SimContext, yaw: number, speed: number, returnTo: Vec3 | null = null): boolean {
    const step = speed * ctx.dt;
    const curBack = returnTo ? distXZ(this.pos, returnTo) : Infinity;
    for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.57, -1.57, 2.2, -2.2]) {
      const f = forwardFromYaw(yaw + off * this.orbitDir);
      const q = ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step);
      if (!q) continue;
      if (!inArena(ctx.physics, this, q.x, q.z, q.y) && !(returnTo && distXZ(q, returnTo) < curBack - 1e-4)) {
        this.arenaRefused++;
        continue;
      }
      this.vel.x = (q.x - this.pos.x) / ctx.dt;
      this.vel.z = (q.z - this.pos.z) / ctx.dt;
      this.pos.x = q.x;
      this.pos.y = q.y;
      this.pos.z = q.z;
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- charge (same dodge as Ronin's wisps)
  private tryWindup(ctx: SimContext, p: Actor): boolean {
    const st = stealthOf(p);
    if (st.untargetable || st.phased) return false;
    const leadAt = this.aimPoint(ctx, p);
    let plan: { len: number; yaw: number; end: Vec3 } | null = null;
    for (const f of [1, 0.75, 0.5, 0.25, 0]) {
      plan = this.planCharge(ctx, { x: p.pos.x + (leadAt.x - p.pos.x) * f, y: leadAt.y, z: p.pos.z + (leadAt.z - p.pos.z) * f });
      if (plan || !WISP.charge.leadAim) break;
    }
    if (!plan) return false;
    if (!inArena(ctx.physics, this, plan.end.x, plan.end.z, plan.end.y)) { this.arenaRefused++; return false; }
    const { len, yaw, end } = plan;
    const dash = len / WISP.charge.speed;
    const dangerStart = Math.max(WISP.charge.windup + dash + WISP.charge.plantTicks * TICK, WISP.charge.minWarning);
    const contact = ctx.time + dangerStart;
    // (a heart battle) THE LAST CHECK: one warning at a time. The turn is its own to the contact tick (`dangerStart` covers
    // the windup, the dash and the plant), two ticks of room for the clock's rounding.
    const turn = this.turn(ctx);
    if (turn) {
      const last = dangerStart + 2 * TICK;
      if (!turn.ask(this.id, ctx.time, false, dangerStart, last)) return false;
      turn.begin(this.id, ctx.time, ctx.time + last);
    } else if (this.usesCemeteryLock) {
      const lock = cemeteryLock(ctx);
      if (lock) {
        if (!lock.free() || lock.claim(this.id) === false) return false;
      }
    }

    this.stats.charges++;
    this.tellId = wraithTellSeq++;
    this.tellAt = ctx.time;
    this.a = { ...this.pos };
    this.b = end;
    this.laneYaw = yaw;
    this.yaw = yaw;
    this.dashLen = len;
    this.dashT = dash;
    this.dangerStart = dangerStart;
    this.contactAt = contact;
    this.struck = false;
    this.stoppedAt = null;

    ctx.events.emit('groundTell', {
      ownerId: this.id,
      kind: 'wispStrike',
      a: { ...this.a },
      b: { ...this.b },
      halfWidth: WISP.radius,
      radius: WISP.charge.radius,
      halfAngleDeg: WISP.charge.halfAngleDeg,
      yaw,
      duration: dangerStart + LIT_FLARE,
      startTime: ctx.time,
      tellId: this.tellId,
      dangerStart,
      litEvent: true,
      ...padField(WEDGE_PAD),
    });
    this.mark(ctx, this.tellId, ctx.time + dangerStart);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.b }, kind: 'rush', duration: dangerStart });
    this.setSeq('windup');
    return true;
  }

  private planCharge(ctx: SimContext, aim: Vec3, from: Vec3 = this.pos): { len: number; yaw: number; end: Vec3 } | null {
    const len = distXZ(from, aim) - WISP.charge.short;
    if (len < WISP.charge.minLen || len > WISP.charge.maxLen) return null;
    const yaw = yawToward(from, aim);
    const end = chargeIsClear(ctx, this.host, from, yaw, len);
    return end ? { len, yaw, end } : null;
  }

  private aimPoint(ctx: SimContext, p: Actor): Vec3 {
    if (!WISP.charge.leadAim) return { ...p.pos };
    const vx = p.vel.x;
    const vz = p.vel.z;
    if (Math.hypot(vx, vz) < 0.2) return { ...p.pos };
    let q = { ...p.pos };
    for (let k = 0; k < 2; k++) {
      const len = Math.max(0, distXZ(this.pos, q) - WISP.charge.short);
      const T = WISP.charge.windup + len / WISP.charge.speed + WISP.charge.plantTicks * TICK;
      let lx = vx * T;
      let lz = vz * T;
      const l = Math.hypot(lx, lz);
      if (l > WISP.charge.leadMax) {
        lx *= WISP.charge.leadMax / l;
        lz *= WISP.charge.leadMax / l;
      }
      q = { x: p.pos.x + lx, y: p.pos.y, z: p.pos.z + lz };
    }
    for (let f = 1; f > 0.01; f -= 0.25) {
      const x = p.pos.x + (q.x - p.pos.x) * f;
      const z = p.pos.z + (q.z - p.pos.z) * f;
      const g = ctx.physics.groundHeight(x, z, p.pos.y + 1);
      if (Number.isFinite(g.y) && ghostSpotOk(ctx, this.host, { x, y: g.y, z })) return { x, y: g.y, z };
    }
    return { ...p.pos };
  }

  private runWindup(_ctx: SimContext): void {
    this.yaw = this.laneYaw;
    if (this.t >= WISP.charge.windup - 1e-9) {
      this.cooldown = WRAITH.cooldown[this.stage()];
      this.setSeq('dash');
    }
  }

  private runDash(ctx: SimContext): void {
    const a = this.a!;
    const b = this.b!;
    const f = forwardFromYaw(this.laneYaw);
    const travelled = distXZ(this.pos, a);
    const left = this.dashLen - travelled;
    const step = Math.min(left, WISP.charge.speed * ctx.dt);
    let planted = left <= 1e-6;
    if (!planted) {
      const q = ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step);
      const blocked = !q || this.bodyAt(ctx, q);
      if (blocked) {
        this.stoppedAt = { ...this.pos };
        planted = true;
      } else {
        this.vel.x = (q.x - this.pos.x) / ctx.dt;
        this.vel.z = (q.z - this.pos.z) / ctx.dt;
        this.pos.x = q.x;
        this.pos.y = q.y;
        this.pos.z = q.z;
        if (step >= left - 1e-6) {
          this.pos.x = b.x;
          this.pos.z = b.z;
          planted = true;
        }
      }
    }
    if (planted) this.plant(ctx);
  }

  private bodyAt(ctx: SimContext, q: Vec3): boolean {
    const R = WISP.radius;
    for (const o of ctx.actors) {
      if (o === this || !o.alive()) continue;
      if ((o as { noBodyContact?: boolean }).noBodyContact) continue;
      const ob = o.bounds();
      if (ob.max.y <= q.y || ob.min.y >= q.y + WISP.height) continue;
      if (Math.abs(o.pos.x - q.x) < R + (ob.max.x - ob.min.x) / 2 && Math.abs(o.pos.z - q.z) < R + (ob.max.z - ob.min.z) / 2) return true;
    }
    return false;
  }

  private plant(ctx: SimContext): void {
    this.cutStart = this.tellAt + this.dangerStart - WISP.charge.plantTicks * TICK;
    const w = this.cutWedges();
    this.cutHarmless = BLOCKED_GATE.on && !!this.stoppedAt && wedgesProvablyApart(w.drawn, w.actual, BODY_SIZE.player.radius, BODY_SIZE.player.height);
    if (this.cutHarmless && this.marks.has(this.tellId)) {
      ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: this.tellId });
      this.marks.delete(this.tellId);
    }
    this.setSeq('cut');
  }

  private cutWedges(): { drawn: Wedge; actual: Wedge } {
    const b = this.b!;
    const top = b.y + WISP.height + 0.3;
    const drawn: Wedge = { ...facingWedge({ x: b.x, y: b.y + WISP.chest, z: b.z }, this.laneYaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: b.y - 0.3, yMax: top };
    const from = this.stoppedAt ?? b;
    const actual: Wedge = { ...facingWedge({ x: from.x, y: from.y + WISP.chest, z: from.z }, this.laneYaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: from.y - 0.3, yMax: top };
    return { drawn, actual };
  }

  private runCut(ctx: SimContext): void {
    this.yaw = this.laneYaw;
    if (!this.struck && ctx.time >= this.contactAt - 1e-9) {
      this.struck = true;
      const pending = this.marks.has(this.tellId);
      this.resolveMark(this.tellId);
      if (pending) ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: this.tellId });
      if (!this.cutHarmless) this.contact(ctx);
      if (pending) emitGroundTellEnd(ctx, this.id, this.tellId);
      this.endTurn(ctx);
    }
    const cutEnd = this.contactAt + (WISP.charge.cutTicks - WISP.charge.plantTicks) * TICK;
    if (this.struck && ctx.time >= cutEnd - 1e-9) {
      this.a = this.b = null;
      this.setSeq('recover');
    }
  }

  private contact(ctx: SimContext): void {
    const { drawn, actual } = this.cutWedges();
    ctx.events.emit('swipe', {
      ownerId: this.id,
      pos: { ...actual.center },
      dir: { ...actual.dir },
      planeNormal: swipePlaneNormal(actual.dir, 15),
      radius: actual.radius,
      arc: actual.arc,
      comboIndex: 0,
      air: false,
    });
    this.stats.cuts++;
    for (const t of targetsInWedge(ctx, drawn, hostileTo(this.faction))) {
      if (this.stoppedAt && !boxInWedge(t.bounds(), actual)) continue;
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: WISP.charge.damage, knockback: WISP.charge.knockback, heavy: false }));
      if (res.applied) this.stats.landed++;
      else this.stats.evaded++;
    }
  }

  // ---------------------------------------------------------------- look
  private updateAnim(dt: number): void {
    let a: AnimState;
    let prog = 0;
    switch (this.seq) {
      case 'rise':
        a = 'rise';
        prog = clamp(this.t / this.riseDuration, 0, 1);
        break;
      case 'windup':
        a = 'windup';
        prog = clamp(this.t / WISP.charge.windup, 0, 1);
        break;
      case 'dash':
        a = 'rush';
        prog = clamp(this.t / Math.max(this.dashT, TICK), 0, 1);
        break;
      case 'cut': {
        const sinceCut = Math.round((this.now - this.cutStart) / TICK);
        if (sinceCut < 0) {
          a = 'rush';
          prog = 1;
        } else {
          a = 'attack';
          prog = this.struck
            ? clamp((WISP.charge.plantTicks + Math.round((this.now - this.contactAt) / TICK)) / WISP.charge.cutTicks, 0, 1)
            : Math.min(sinceCut, WISP.charge.plantTicks - 1) / WISP.charge.cutTicks;
        }
        break;
      }
      case 'recover':
        a = 'recover';
        prog = clamp(this.t / WISP.charge.recover, 0, 1);
        break;
      case 'dissolve':
      case 'gone':
        a = 'dissolve';
        prog = clamp(this.t / WISP.dissolve, 0, 1);
        break;
      default:
        a = Math.hypot(this.vel.x, this.vel.z) > 0.2 ? 'walk' : 'idle';
        prog = 0;
    }
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
    this.animProgress = prog;
  }

  view(): CharacterView {
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'wisp',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.animProgress,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: WISP.height,
      hp: this.hp(),
      maxHp: WRAITH.lives,
      invulnerable: !this.hittable(),
      hitFlash: 0,
      awareness: this.seq === 'buried' ? 'unaware' : this.awareness(),
      hidden: this.seq === 'buried',
      aim: null,
      targetId: null,
      ...(this.seq === 'buried' ? { untargetable: true } : {}),
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(this.seq === 'windup' ? { telegraph: 'rush' as const, telegraphCommitted: true } : {}),
    };
  }
}

export const isWraith = (a: Actor): a is WraithActor => a instanceof WraithActor;
export const createWraith = (spawn: EnemySpawn, level: Level, deps?: EnemyDeps): EnemyActor => new WraithActor(spawn, level, deps);
