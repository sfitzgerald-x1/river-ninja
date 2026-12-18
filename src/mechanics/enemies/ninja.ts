// Red enemy ninja: body/motor, awareness FSM, squad combat (melee + throw), reactions.
// Senses the player ONLY through shared/perception; deals every hit through shared/damage deliverHit.
// Numbers come from shared/tuning NINJA / STEALTH / MOVE; the few local constants below are behaviour
// timings the tuning table does not cover (documented in docs/mechanics/plan.md §4 as fixed values).
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, Facing, HitInfo, Level, SimContext, SolidMaterial, ZoneKind } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { AABB, Vec2 } from '../../core/math';
import { approach, clamp, norm, Rng } from '../../core/math';
import { bodyBounds, type Body, type PhysicsWorld } from '../../core/physics';
import { deliverHit, Health, makeHit, NO_HIT, type HitResultEx } from '../shared/damage';
import { isEnemyActor, throwShuriken, type AlertReason, type EnemyActor, type EnemyDeps } from '../shared/enemy';
import { facingArc, HitOnce, hostileTo, targetsInArc, type Arc } from '../shared/hitbox';
import { assassinationOpening, canHear, canSee, detectionRate, isUnawareForAssassination, type Sighting } from '../shared/perception';
import { applyGravity } from '../shared/kinematics';
import { MOVE, NINJA } from '../shared/tuning';
import { squadFor, type Squad } from './squad';

const W = BODY_SIZE.ninja.w;
const H = BODY_SIZE.ninja.h;

/** Behaviour timings not in the tuning table (plan §4 states them). */
export const NINJA_AI = {
  suspiciousPause: 0.6, // s: face the stimulus before walking to it
  alertFlourish: 0.4, // s: 'alerted' reaction pose (rooted)
  unreachableTime: 2, // s without path progress → become a thrower
  unreachableRetry: 3, // s as an "unreachable" thrower before trying to path again
  trackGrace: 0.6, // s after losing sight an alert ninja still knows where the player is
  meleeRearm: 0.8, // s after releasing a melee token before taking one again (lets others rotate in)
  throwHoldMax: 2.5, // s a thrower may hold the token without getting a shot off
  throwRelease: 0.15, // s 'throw' pose after the shuriken leaves
  patrolTurnPause: 0.7, // s look at a patrol end before turning
  searchSweep: 1.1, // s between facing flips while searching
  lookAround: 1.2, // s between facing flips while investigating
  jumpCooldown: 0.35,
  slashArcFrom: -80, // facing-relative degrees (negative = up)
  slashArcTo: 55,
  footstepWalk: 0.28,
  footstepRun: 0.2,
} as const;

const HAZARDS: readonly ZoneKind[] = ['deepWater', 'killPlane'];

type Action = 'none' | 'windup' | 'strike' | 'recover' | 'throwWindup' | 'throwRelease' | 'hurt' | 'stagger';
export type NinjaRole = 'none' | 'patrol' | 'guard' | 'return' | 'investigate' | 'search' | 'chase' | 'melee' | 'flank' | 'throw';

export interface NinjaDebug {
  meter: number;
  awareness: Awareness;
  role: NinjaRole;
  action: Action;
  eye: Vec2;
  visionRange: number;
  halfAngle: number;
  seen: boolean;
  lastKnown: Vec2 | null;
  stimulus: Vec2 | null;
  post: Vec2;
  /** Seconds until this ninja shouts to its group, or null. */
  shoutIn: number | null;
  /** > 0 for a moment after the shout (debug ring). */
  shoutFlash: number;
  unreachable: boolean;
  holdsMelee: boolean;
  holdsThrow: boolean;
  slotX: number | null;
  groupId: number;
}

function hazardIn(phys: PhysicsWorld, r: AABB): boolean {
  for (const k of HAZARDS) if (phys.inZone(r, k)) return true;
  return false;
}

export class NinjaActor implements EnemyActor {
  readonly id: number;
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly health = new Health(NINJA.hp);
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  facing: Facing;

  private readonly rng: Rng;
  private readonly post: Vec2;
  private readonly postFacing: Facing;
  private readonly patrol: [number, number] | null;
  private patrolDir: Facing;
  private patrolPause = 0;

  // body
  private grounded = false;
  private groundSolidOneWay = false;
  private groundMaterial: SolidMaterial = 'earth';
  private wallSide: -1 | 0 | 1 = 0;
  private dropThrough = false;
  private dropTimer = 0;
  private desiredVx = 0;
  private forceVx: number | null = null;
  private jumpCooldown = 0;
  private footT = 0;

  // perception / awareness
  private aware: Awareness = 'unaware';
  private meter = 0;
  private seen = false;
  private sighting: Sighting | null = null;
  private sinceSeen = Infinity;
  private lastKnown: Vec2 | null = null;
  private stim: Vec2 | null = null;
  private suspPause = 0;
  private suspTime = 0;
  private suspArrived = false;
  private lookT = 0;
  private searchT = 0;
  private searchArrived = false;
  private returning = false;
  private flourish = 0;
  private shoutIn: number | null = null;
  private shoutFlash = 0;

  // combat
  private squad: Squad | null = null;
  private role: NinjaRole = 'none';
  private action: Action = 'none';
  private actionT = 0;
  private hitOnce = new HitOnce();
  private meleeRearm = 0;
  private throwCooldown: number;
  private throwHold = 0;
  private aim: Vec2 | null = null;
  private noProgress = 0;
  private unreachable = false;
  private unreachableT = 0;
  private lastX: number;

  // death / anim
  private dead = false;
  private assassinated = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    spawn: EnemySpawn,
    private readonly deps: EnemyDeps,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.facing = spawn.facing;
    this.postFacing = spawn.facing;
    this.patrol = spawn.patrol ? [Math.min(...spawn.patrol), Math.max(...spawn.patrol)] : null;
    this.patrolDir = spawn.facing;
    this.rng = new Rng((spawn.id * 2654435761) >>> 0);
    this.throwCooldown = this.rng.range(0, NINJA.throwCooldownMin * 0.5);
    this.lastX = this.pos.x;
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): AABB {
    return bodyBounds({ pos: this.pos, w: W, h: H });
  }
  center(): Vec2 {
    return { x: this.pos.x, y: this.pos.y - H * 0.55 };
  }
  eye(): Vec2 {
    return { x: this.pos.x, y: this.pos.y - NINJA.eyeHeight };
  }
  alive(): boolean {
    return !this.dead;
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
  canBeAssassinatedBy(attacker: Actor): boolean {
    return this.alive() && isUnawareForAssassination(this.awareness()) && assassinationOpening(attacker, this) !== null;
  }

  debug(): NinjaDebug {
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    return {
      meter: this.meter,
      awareness: this.aware,
      role: this.role,
      action: this.action,
      eye: this.eye(),
      visionRange: this.sighting?.range ?? (alertish ? NINJA.visionRangeAlert : NINJA.visionRange),
      halfAngle: NINJA.visionHalfAngle,
      seen: this.seen,
      lastKnown: this.lastKnown && this.aware !== 'unaware' ? { ...this.lastKnown } : null,
      stimulus: this.aware === 'suspicious' && this.stim ? { ...this.stim } : null,
      post: { ...this.post },
      shoutIn: this.shoutIn,
      shoutFlash: this.shoutFlash,
      unreachable: this.unreachable,
      holdsMelee: !!this.squad?.melee.has(this.id),
      holdsThrow: !!this.squad?.throwers.has(this.id),
      slotX: this.squad?.slots.get(this.id) ?? null,
      groupId: this.groupId,
    };
  }

  // ---------------------------------------------------------------- awareness transitions
  private setAwareness(ctx: SimContext, level: Awareness): void {
    if (this.aware === level) return;
    this.aware = level;
    ctx.events.emit('awareness', { enemyId: this.id, pos: { ...this.pos }, level });
  }

  private becomeSuspicious(ctx: SimContext, at: Vec2): void {
    this.stim = { ...at };
    this.suspTime = 0;
    this.suspArrived = false;
    if (this.aware === 'suspicious') return;
    this.suspPause = NINJA_AI.suspiciousPause;
    this.faceToward(at.x);
    this.returning = false;
    this.setAwareness(ctx, 'suspicious');
  }

  private becomeAlert(ctx: SimContext, reason: AlertReason, at: Vec2 | null): void {
    if (at) this.lastKnown = { ...at };
    this.meter = 1;
    this.sinceSeen = Math.min(this.sinceSeen, 0);
    if (this.aware !== 'alert') {
      this.flourish = this.action === 'hurt' || this.action === 'stagger' ? 0 : NINJA_AI.alertFlourish;
      if (at) this.faceToward(at.x);
      this.noProgress = 0;
      this.unreachable = false;
      this.returning = false;
      this.setAwareness(ctx, 'alert');
      if (reason !== 'group' && this.shoutIn === null) this.shoutIn = NINJA.shoutDelay;
    }
  }

  private becomeSearching(ctx: SimContext): void {
    this.releaseTokens();
    this.meter = 0.5;
    this.searchT = 0;
    this.searchArrived = false;
    this.setAwareness(ctx, 'searching');
  }

  private becomeUnaware(ctx: SimContext): void {
    this.releaseTokens();
    this.meter = 0;
    this.stim = null;
    this.returning = true;
    this.setAwareness(ctx, 'unaware');
  }

  notice(ctx: SimContext, at: Vec2, reason: AlertReason): void {
    if (this.dead) return;
    if (reason === 'group' || reason === 'hit' || reason === 'boss') {
      this.becomeAlert(ctx, reason, at);
      return;
    }
    // 'noise' | 'body'
    if (this.aware === 'alert') return;
    if (this.aware === 'searching') {
      this.lastKnown = { ...at };
      this.searchT = 0;
      this.searchArrived = false;
      return;
    }
    this.becomeSuspicious(ctx, at);
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead) return NO_HIT;
    const silent = hit.kind === 'assassination';
    const r = this.health.damage(silent ? Math.max(hit.damage, this.health.hp) : hit.damage);
    if (r.killed) {
      this.die(hit, silent);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.interruptAction();
    this.action = hit.heavy ? 'stagger' : 'hurt';
    this.actionT = 0;
    this.vel = { ...hit.knockback };
    this.flourish = 0;
    const attacker = ctx.actors.find((a) => a.id === hit.attackerId);
    this.becomeAlert(ctx, 'hit', attacker ? attacker.pos : hit.pos);
    return { applied: true, damage: r.damage, killed: false, staggered: hit.heavy };
  }

  private die(hit: HitInfo, silent: boolean): void {
    this.interruptAction();
    this.dead = true;
    this.assassinated = silent;
    this.shoutIn = null;
    this.deadTime = 0;
    this.vel = silent ? { x: 0, y: 0 } : { ...hit.knockback };
  }

  private interruptAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
    this.forceVx = null;
    this.releaseTokens();
  }

  private releaseTokens(): void {
    if (!this.squad) return;
    if (this.squad.melee.has(this.id)) this.meleeRearm = NINJA_AI.meleeRearm;
    this.squad.release(this.id);
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.squad.join(this);
    this.health.tick(dt);
    this.desiredVx = 0;
    this.forceVx = null;
    this.shoutFlash = Math.max(0, this.shoutFlash - dt);

    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx);
      this.updateAnim(dt);
      return;
    }

    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.meleeRearm = Math.max(0, this.meleeRearm - dt);
    this.throwCooldown = Math.max(0, this.throwCooldown - dt);
    this.flourish = Math.max(0, this.flourish - dt);
    this.dropTimer = Math.max(0, this.dropTimer - dt);
    if (this.dropTimer <= 0) this.dropThrough = false;

    this.perceive(ctx);
    if (this.shoutIn !== null) {
      this.shoutIn -= dt;
      if (this.shoutIn <= 0) this.shout(ctx);
    }

    if (this.action !== 'none') this.runAction(ctx);
    else if (this.flourish > 0) {
      this.role = 'none';
      if (this.lastKnown) this.faceToward(this.lastKnown.x);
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

  private perceive(ctx: SimContext): void {
    const dt = ctx.dt;
    const p = ctx.player;
    this.seen = false;
    if (!p || !p.alive()) {
      this.sighting = null;
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      if (this.aware === 'alert' && this.sinceSeen >= NINJA.loseSightTime) this.becomeSearching(ctx);
      return;
    }
    const alertish = this.aware === 'alert' || this.aware === 'searching';
    const s = canSee(ctx, this, p, { range: alertish ? NINJA.visionRangeAlert : NINJA.visionRange, halfAngle: NINJA.visionHalfAngle, eyeHeight: NINJA.eyeHeight });
    this.sighting = s;
    if (s.seen) {
      this.seen = true;
      this.meter = Math.min(1, this.meter + detectionRate(s, p, NINJA) * dt);
      this.sinceSeen = 0;
      this.lastKnown = { ...p.pos };
    } else {
      this.sinceSeen += dt;
      if (this.aware !== 'alert') this.meter = Math.max(0, this.meter - NINJA.detectDrain * dt);
      else if (this.sinceSeen < NINJA_AI.trackGrace) this.lastKnown = { ...p.pos };
    }
    const heard = canHear(this.center(), p);
    switch (this.aware) {
      case 'unaware':
      case 'suspicious':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if ((s.seen && this.meter >= NINJA.suspiciousAt) || heard) this.becomeSuspicious(ctx, p.pos);
        break;
      case 'alert':
        if (!s.seen && heard) this.lastKnown = { ...p.pos };
        if (this.sinceSeen >= NINJA.loseSightTime) this.becomeSearching(ctx);
        break;
      case 'searching':
        if (this.meter >= 1) this.becomeAlert(ctx, 'sight', p.pos);
        else if (heard) {
          this.lastKnown = { ...p.pos };
          this.searchT = 0;
          this.searchArrived = false;
        }
        break;
    }
  }

  private shout(ctx: SimContext): void {
    this.shoutIn = null;
    this.shoutFlash = 0.5;
    const at = this.lastKnown ?? ctx.player?.pos ?? this.pos;
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      if (Math.hypot(a.pos.x - this.pos.x, a.pos.y - this.pos.y) > NINJA.groupAlertRange) continue;
      a.notice(ctx, at, 'group');
    }
  }

  // ---------------------------------------------------------------- behaviours
  private behaveUnaware(ctx: SimContext): void {
    if (this.returning) {
      this.role = 'return';
      const r = this.moveToward(ctx, this.post.x, NINJA.patrolSpeed, 6, this.post.y);
      if (r !== 'moving') {
        this.returning = false;
        this.facing = this.postFacing;
        this.patrolDir = this.postFacing;
      }
      return;
    }
    if (!this.patrol) {
      this.role = 'guard';
      this.facing = this.postFacing;
      return;
    }
    this.role = 'patrol';
    if (this.patrolPause > 0) {
      this.patrolPause -= ctx.dt;
      if (this.patrolPause <= 0) {
        this.patrolDir = this.patrolDir === 1 ? -1 : 1;
        this.facing = this.patrolDir;
      }
      return;
    }
    const target = this.patrolDir === 1 ? this.patrol[1] : this.patrol[0];
    const r = this.moveToward(ctx, target, NINJA.patrolSpeed, 3, this.pos.y);
    if (r !== 'moving') this.patrolPause = NINJA_AI.patrolTurnPause;
  }

  private investigate(ctx: SimContext): void {
    this.role = 'investigate';
    const stim = this.stim ?? this.pos;
    if (this.suspPause > 0) {
      this.suspPause -= ctx.dt;
      this.faceToward(stim.x);
    } else if (!this.suspArrived) {
      const r = this.moveToward(ctx, stim.x, NINJA.investigateSpeed, 10, stim.y);
      if (r !== 'moving') {
        this.suspArrived = true;
        this.lookT = 0;
      }
    } else {
      this.suspTime += ctx.dt;
      this.lookT += ctx.dt;
      if (this.lookT >= NINJA_AI.lookAround) {
        this.lookT = 0;
        this.facing = this.facing === 1 ? -1 : 1;
      }
      if (this.suspTime >= NINJA.suspiciousTime) this.becomeUnaware(ctx);
    }
  }

  private search(ctx: SimContext): void {
    this.role = 'search';
    this.searchT += ctx.dt;
    const lk = this.lastKnown ?? this.post;
    if (!this.searchArrived) {
      const r = this.moveToward(ctx, lk.x, NINJA.investigateSpeed, 12, lk.y);
      if (r !== 'moving') {
        this.searchArrived = true;
        this.lookT = 0;
      }
    } else {
      this.lookT += ctx.dt;
      if (this.lookT >= NINJA_AI.searchSweep) {
        this.lookT = 0;
        this.facing = this.facing === 1 ? -1 : 1;
      }
    }
    if (this.searchT >= NINJA.searchTime) this.becomeUnaware(ctx);
  }

  private combat(ctx: SimContext): void {
    const squad = this.squad!;
    const p = ctx.player;
    const tracking = !!p && p.alive() && this.sinceSeen < NINJA_AI.trackGrace;
    if (!tracking || !p) {
      // lost the player: run to where they were last known
      squad.release(this.id);
      this.role = 'chase';
      const lk = this.lastKnown ?? this.pos;
      this.moveToward(ctx, lk.x, NINJA.chaseSpeed, 10, lk.y);
      return;
    }
    const pc = this.actorCenter(p);
    const dx = p.pos.x - this.pos.x;
    const dy = p.pos.y - this.pos.y;
    const adx = Math.abs(dx);
    const side: Facing = this.pos.x >= p.pos.x ? 1 : -1; // which side of the player we are on
    const los = ctx.physics.lineOfSight(this.center(), pc);

    // reachability: no horizontal progress while trying to move → thrower
    const inMelee = adx <= NINJA.meleeRange && Math.abs(dy) < 40;
    if (this.unreachable) {
      this.unreachableT += ctx.dt;
      if (this.unreachableT >= NINJA_AI.unreachableRetry) {
        this.unreachable = false;
        this.noProgress = 0;
      }
    }

    // role selection
    let role: NinjaRole;
    if (!this.unreachable && (squad.melee.has(this.id) || (this.meleeRearm <= 0 && squad.requestMelee(this.id)))) role = 'melee';
    else if (
      squad.throwers.has(this.id) ||
      (this.throwCooldown <= 0 && los && (this.unreachable || adx <= NINJA.throwRangeMax) && squad.requestThrow(this.id))
    )
      role = 'throw';
    else role = 'flank';
    if (role !== 'flank') squad.leaveFlank(this.id);
    if (role !== 'melee') squad.releaseMelee(this.id);
    this.role = role;

    let wantsMove = false;
    if (role === 'melee') {
      squad.leaveFlank(this.id);
      if (inMelee && this.grounded) {
        this.faceToward(p.pos.x);
        this.startWindup(ctx);
      } else {
        wantsMove = this.moveToward(ctx, p.pos.x + side * NINJA.meleeRange * 0.6, NINJA.chaseSpeed, 4, p.pos.y) === 'moving' || !inMelee;
      }
    } else if (role === 'throw') {
      this.throwHold += ctx.dt;
      let tx = this.pos.x;
      if (!this.unreachable) {
        if (adx < NINJA.throwRangeMin) tx = p.pos.x + side * (NINJA.throwRangeMin + 30);
        else if (adx > NINJA.throwRangeMax) tx = p.pos.x + side * (NINJA.throwRangeMax - 30);
      }
      const r = tx === this.pos.x ? 'arrived' : this.moveToward(ctx, tx, NINJA.chaseSpeed, 8, this.pos.y);
      const inBand = this.unreachable ? adx <= NINJA.throwRangeMax : adx >= NINJA.throwRangeMin - 10 && adx <= NINJA.throwRangeMax + 10;
      if (r !== 'moving') this.faceToward(p.pos.x);
      if (inBand && los && this.grounded && r !== 'moving') this.startThrow(ctx, p);
      else if (this.throwHold >= NINJA_AI.throwHoldMax) {
        squad.releaseThrow(this.id);
        this.throwHold = 0;
        this.throwCooldown = NINJA.throwCooldownMin * 0.5;
      }
    } else {
      const sx = squad.flankSlot(this.id, p.pos.x, this.pos.x);
      const r = this.moveToward(ctx, sx, NINJA.chaseSpeed, 10, p.pos.y);
      if (r !== 'moving') this.faceToward(p.pos.x);
      wantsMove = r === 'moving';
    }

    // progress bookkeeping (only while trying to close in as a melee attacker)
    const moved = Math.abs(this.pos.x - this.lastX);
    if (role === 'melee' && wantsMove && !inMelee && moved < NINJA.chaseSpeed * 0.25 * ctx.dt && this.action === 'none') {
      this.noProgress += ctx.dt;
      if (this.noProgress >= NINJA_AI.unreachableTime) {
        this.unreachable = true;
        this.unreachableT = 0;
        squad.releaseMelee(this.id);
      }
    } else if (role === 'melee') this.noProgress = Math.max(0, this.noProgress - ctx.dt);
  }

  // ---------------------------------------------------------------- actions
  private startWindup(ctx: SimContext): void {
    this.action = 'windup';
    this.actionT = 0;
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: NINJA.slashTelegraph });
  }

  private startThrow(ctx: SimContext, p: Actor): void {
    this.action = 'throwWindup';
    this.actionT = 0;
    this.throwHold = 0;
    this.aim = norm({ x: this.actorCenter(p).x - this.hand().x, y: this.actorCenter(p).y - this.hand().y });
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'throw', duration: NINJA.throwTelegraph });
  }

  private slashArc(): Arc {
    return facingArc(this.center(), this.facing, NINJA.slashRadius, NINJA_AI.slashArcFrom, NINJA_AI.slashArcTo);
  }

  private hand(): Vec2 {
    return { x: this.pos.x + this.facing * 12, y: this.pos.y - H * 0.62 };
  }

  private actorCenter(a: Actor): Vec2 {
    const b = a.bounds();
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }

  private runAction(ctx: SimContext): void {
    this.role = this.action === 'throwWindup' || this.action === 'throwRelease' ? 'throw' : this.action === 'hurt' || this.action === 'stagger' ? 'none' : 'melee';
    this.actionT += ctx.dt;
    const t = this.actionT;
    switch (this.action) {
      case 'hurt':
      case 'stagger':
        if (t >= (this.action === 'hurt' ? NINJA.hurtTime : NINJA.staggerTime)) this.endAction();
        return;
      case 'windup':
        if (t >= NINJA.slashTelegraph) {
          this.action = 'strike';
          this.actionT = 0;
          this.hitOnce.reset();
          const arc = this.slashArc();
          ctx.events.emit('swipe', {
            ownerId: this.id,
            pos: { ...arc.center },
            facing: this.facing,
            radius: arc.radius,
            arcStart: arc.arcStart,
            arcEnd: arc.arcEnd,
            comboIndex: 0,
            air: !this.grounded,
          });
          this.forceVx = this.facing * NINJA.slashLunge;
          this.strikeHits(ctx);
        }
        return;
      case 'strike':
        if (t < NINJA.slashLungeTime) this.forceVx = this.facing * NINJA.slashLunge;
        if (t < NINJA.slashActive) this.strikeHits(ctx);
        if (t >= Math.max(NINJA.slashLungeTime, NINJA.slashActive)) {
          this.action = 'recover';
          this.actionT = 0;
        }
        return;
      case 'recover':
        if (t >= NINJA.slashRecover) {
          this.endAction();
          this.squad?.releaseMelee(this.id);
          this.meleeRearm = NINJA_AI.meleeRearm;
        }
        return;
      case 'throwWindup': {
        const p = ctx.player;
        if (p && p.alive()) {
          const pc = this.actorCenter(p);
          const h = this.hand();
          this.aim = norm({ x: pc.x - h.x, y: pc.y - h.y });
          this.faceToward(p.pos.x);
        }
        if (t >= NINJA.throwTelegraph) {
          const h = this.hand();
          if (p && p.alive() && ctx.physics.lineOfSight(h, this.actorCenter(p))) {
            const pc = this.actorCenter(p);
            const d = norm({ x: pc.x - h.x, y: pc.y - h.y });
            this.aim = d;
            throwShuriken(ctx, this.deps.shuriken, {
              ownerId: this.id,
              faction: 'enemy',
              pos: h,
              vel: { x: d.x * NINJA.shurikenSpeed, y: d.y * NINJA.shurikenSpeed },
              damage: NINJA.shurikenDamage,
              hitKind: 'enemyShuriken',
              gravity: 0,
            });
          }
          this.action = 'throwRelease';
          this.actionT = 0;
          this.throwCooldown = this.rng.range(NINJA.throwCooldownMin, NINJA.throwCooldownMax);
          this.squad?.releaseThrow(this.id);
        }
        return;
      }
      case 'throwRelease':
        if (t >= NINJA_AI.throwRelease) this.endAction();
        return;
      case 'none':
        return;
    }
  }

  private strikeHits(ctx: SimContext): void {
    const arc = this.slashArc();
    for (const target of targetsInArc(ctx, arc, hostileTo('enemy'))) {
      if (!this.hitOnce.first(target.id)) continue;
      deliverHit(ctx, target, makeHit(this, target, { kind: 'enemySlash', damage: NINJA.slashDamage, knockback: NINJA.slashKnockback }));
    }
  }

  private endAction(): void {
    this.action = 'none';
    this.actionT = 0;
    this.aim = null;
  }

  // ---------------------------------------------------------------- locomotion
  private faceToward(x: number): void {
    if (Math.abs(x - this.pos.x) > 1) this.facing = x > this.pos.x ? 1 : -1;
  }

  /** Steer toward x (with jump / drop / hazard checks on the ground). */
  private moveToward(ctx: SimContext, tx: number, speed: number, arrive: number, ty: number): 'arrived' | 'moving' | 'blocked' {
    const dx = tx - this.pos.x;
    if (Math.abs(dx) <= arrive) return 'arrived';
    const d: Facing = dx > 0 ? 1 : -1;
    this.facing = d;
    const brake = Math.sqrt(2 * NINJA.accel * Math.max(0, Math.abs(dx) - arrive * 0.5));
    const v = Math.min(speed, brake);
    if (this.grounded && this.navigate(ctx, d, Math.max(v, Math.abs(this.vel.x)), tx, ty) === 'stop') return 'blocked';
    this.desiredVx = d * v;
    return 'moving';
  }

  private navigate(ctx: SimContext, d: Facing, speed: number, tx: number, ty: number): 'go' | 'stop' {
    const phys = ctx.physics;
    const x = this.pos.x;
    const y = this.pos.y;
    // never step into deep water / kill planes
    const ahead: AABB = { x: d > 0 ? x + W / 2 : x - W / 2 - 10, y: y - H, w: 10, h: H + 2 };
    if (hazardIn(phys, ahead)) return 'stop';
    if (this.jumpCooldown > 0) return 'go';
    const jumpVx = d * Math.max(speed, NINJA.patrolSpeed);
    // drop through a one-way platform toward a target below
    if (this.groundSolidOneWay && ty > y + 60 && Math.abs(tx - x) < 160) {
      this.dropThrough = true;
      this.dropTimer = 0.25;
      return 'go';
    }
    // wall in the way: jump it if a jump gets us past
    if (this.wallSide === d) {
      const j = this.simulate(phys, jumpVx, -NINJA.jumpSpeed);
      if (j.ok && (j.pos.x - x) * d > 6) {
        this.jump(ctx, jumpVx);
        return 'go';
      }
      return 'stop';
    }
    // target above and close: hop up onto a platform
    if (ty < y - 60 && Math.abs(tx - x) < 140) {
      const j = this.simulate(phys, d * Math.min(speed, 160), -NINJA.jumpSpeed);
      if (j.ok && j.pos.y < y - 20) {
        this.jump(ctx, d * Math.min(speed, 160));
        return 'go';
      }
    }
    // ledge ahead: drop or jump, whichever lands nearer the target; stop if both are deadly
    const probe: AABB = { x: d > 0 ? x + W / 2 + 1 : x - W / 2 - 7, y: y + 1, w: 6, h: 6 };
    if (phys.querySolids(probe).length === 0) {
      const drop = this.simulate(phys, jumpVx, 0);
      const jump = this.simulate(phys, jumpVx, -NINJA.jumpSpeed);
      const score = (r: { ok: boolean; pos: Vec2 }) => (r.ok ? Math.abs(r.pos.x - tx) + Math.abs(r.pos.y - ty) * 1.5 : Infinity);
      const sd = score(drop);
      const sj = score(jump);
      if (sd === Infinity && sj === Infinity) return 'stop';
      if (sj + 20 < sd) this.jump(ctx, jumpVx);
    }
    return 'go';
  }

  /** Forward-simulate a ballistic body from here (constant vx). ok = landed on ground without touching a hazard. */
  private simulate(phys: PhysicsWorld, vx: number, vy: number): { ok: boolean; pos: Vec2 } {
    const body: Body = { pos: { ...this.pos }, vel: { x: vx, y: vy }, w: W, h: H };
    let left = vy < 0;
    for (let t = 0; t < 1.6; t += FIXED_DT) {
      body.vel.x = vx;
      body.vel.y = applyGravity(body.vel.y, FIXED_DT, false);
      const c = phys.moveAndCollide(body, FIXED_DT);
      if (hazardIn(phys, bodyBounds(body))) return { ok: false, pos: body.pos };
      if (!c.ground) left = true;
      else if (left && body.vel.y >= 0) return { ok: true, pos: body.pos };
      else if (!left && t > 0.3) return { ok: true, pos: body.pos };
    }
    return { ok: false, pos: body.pos };
  }

  private jump(ctx: SimContext, vx: number): void {
    this.vel.y = -NINJA.jumpSpeed;
    this.vel.x = vx;
    this.grounded = false;
    this.jumpCooldown = NINJA_AI.jumpCooldown;
    ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
  }

  private integrate(ctx: SimContext): void {
    const dt = ctx.dt;
    this.lastX = this.pos.x;
    if (this.forceVx !== null) this.vel.x = this.forceVx;
    else if (this.grounded) this.vel.x = approach(this.vel.x, this.desiredVx, NINJA.accel * dt);
    else if (this.desiredVx !== 0) this.vel.x = approach(this.vel.x, this.desiredVx, NINJA.accel * 0.5 * dt);
    else this.vel.x = approach(this.vel.x, 0, MOVE.airDecel * dt);
    this.vel.y = applyGravity(this.vel.y, dt, false); // semi-implicit Euler: velocity first, then move
    const body: Body = { pos: this.pos, vel: this.vel, w: W, h: H, dropThrough: this.dropThrough };
    const c = ctx.physics.moveAndCollide(body, dt);
    const was = this.grounded;
    this.grounded = !!c.ground && this.vel.y >= 0;
    this.groundSolidOneWay = !!c.ground?.oneWay;
    if (c.ground) this.groundMaterial = c.ground.material;
    this.wallSide = c.wallLeft ? -1 : c.wallRight ? 1 : 0;
    if (this.dead) return;
    if (this.grounded && !was) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: Math.abs(c.impactY) });
    // footsteps
    const speed = Math.abs(this.vel.x);
    if (this.grounded && speed > 20) {
      this.footT += dt;
      const every = speed > 200 ? NINJA_AI.footstepRun : NINJA_AI.footstepWalk;
      if (this.footT >= every) {
        this.footT = 0;
        ctx.events.emit('footstep', { id: this.id, pos: { ...this.pos }, run: speed > 200, surface: this.groundMaterial });
      }
    } else this.footT = 0;
    // hazards kill
    if (hazardIn(ctx.physics, this.bounds())) {
      this.health.damage(this.health.hp);
      this.dead = true;
      this.shoutIn = null;
      this.interruptAction();
    }
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    switch (this.action) {
      case 'windup':
        return clamp(this.actionT / NINJA.slashTelegraph, 0, 1);
      case 'strike':
        return clamp(this.actionT / Math.max(NINJA.slashLungeTime, NINJA.slashActive), 0, 1);
      case 'recover':
        return clamp(this.actionT / NINJA.slashRecover, 0, 1);
      case 'throwWindup':
        return clamp(this.actionT / NINJA.throwTelegraph, 0, 1);
      case 'throwRelease':
        return 1;
      case 'hurt':
        return clamp(this.actionT / NINJA.hurtTime, 0, 1);
      case 'stagger':
        return clamp(this.actionT / NINJA.staggerTime, 0, 1);
      default:
        return this.flourish > 0 ? 1 - this.flourish / NINJA_AI.alertFlourish : 0;
    }
  }

  private currentAnim(): AnimState {
    if (this.dead) return this.assassinated ? 'assassinated' : 'dead';
    switch (this.action) {
      case 'hurt':
        return 'hurt';
      case 'stagger':
        return 'stagger';
      case 'windup':
        return 'windup';
      case 'strike':
        return 'attack';
      case 'recover':
        return 'recover';
      case 'throwWindup':
      case 'throwRelease':
        return 'throw';
      case 'none':
        break;
    }
    if (this.flourish > 0) return 'alerted';
    if (!this.grounded) return this.vel.y < 0 ? 'jump' : 'fall';
    const speed = Math.abs(this.vel.x);
    if (speed > 200) return 'run';
    if (speed > 10) return 'walk';
    if (this.aware === 'suspicious') return 'suspicious';
    return 'idle';
  }

  private updateAnim(dt: number): void {
    const a = this.currentAnim();
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    return {
      id: this.id,
      kind: 'ninja',
      pos: { ...this.pos },
      vel: { ...this.vel },
      facing: this.facing,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.dead ? clamp(this.deadTime / NINJA.corpseTime, 0, 1) : this.progress(),
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallSide: this.wallSide,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.aware,
      hidden: false,
      aim: this.anim === 'throw' && this.aim ? { ...this.aim } : null,
    };
  }

  /** Corpse has been on the ground for NINJA.corpseTime (the game may stop drawing it). */
  corpseExpired(): boolean {
    return this.dead && this.deadTime >= NINJA.corpseTime;
  }
}

/** EnemyFactory for red ninjas. Actor id = spawn.id. */
export const createNinja = (spawn: EnemySpawn, _level: Level, deps: EnemyDeps): NinjaActor => new NinjaActor(spawn, deps);

export const isNinja = (a: Actor): a is NinjaActor => a instanceof NinjaActor;
