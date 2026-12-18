// THE DRAGON EMPRESS (boss 2 of the run; plan §11.4 item 2; numbers in shared EMPRESS / FIRE). Mobility and area denial:
// she runs and DASHES to keep 8–14 m from the player, HOPS onto the court's crimson pillars, and LEVITATES to charge a fire
// cast — a FAN of five bolts, a LINE wall of fire (ground tell first), or a RING that closes on the player — every cast
// leaving burning ground (shared fireField). Two HEAVY samurai of her groupId fight beside her (createHeavy, unchanged);
// every hit on the player goes through the squad's slash spacing.
//
//   dormant ─the player seen in her court / hit / notice→ engaged (bossEngaged, every engagement)
//   engaged loop: move (keep the band; dash 9 m / 0.3 s; hop onto a pillar) → RISE (levitate.height over rise s,
//     telegraph 'fire' of rise + charge) → CHARGE → CAST (one pattern; two back to back in phase 2) → DESCEND → RECOVER
//     (landRecover s on the ground: the punish window) → cooldown castCooldown
//   close in while she stands: TWO-CUT ('slash' tell 0.5 s, two cuts 0.3 s apart) → recover → dash away
//   breaks: 3 shuriken hits in one levitation, a drop-attack hit, or the player's fire burst → she drops, breakStun s,
//     × 1.5 damage. Poise 0 → staggerTime s (× 1.5). Light hits flinch her only on the ground outside casts / strikes.
//   leash: the player > EMPRESS.leash from her post (or dead / respawned) → full reset (fire cleared, healed,
//     bossDisengaged) → walks home → dormant. hp 0 → dead (bossDefeated, fire cleared), corpse.
//   a PHASED player is lost, not gone: still engaged, ONE ring on his last known position, then she hovers low at the
//     court centre until she perceives him again.
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, FireZoneView, HitInfo, Level, ProjectileView, SimContext } from '../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { boxContains, clamp, dampAngle, dist3, distXZ, forwardFromYaw, Rng, wrapAngle, yawOf } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { flightPath, solveShot, type ArrowParams } from './ballistics';
import { hazardAt, Squad, squadFor, Steering, type SquadMember } from '../enemies';
import { deliverHit, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, isEnemyActor, throwShuriken, type AlertReason, type BossActor, type EnemyDeps } from '../shared/enemy';
import { fireField, type FireField } from '../shared/fire';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { canSee, stealthOf } from '../shared/perception';
import { chestOf, yawToward } from '../shared/targeting';
import { AMBUSH, EMPRESS, FIRE, MOVE, NINJA } from '../shared/tuning';

export const R = EMPRESS.radius;
export const H = EMPRESS.height;

/** Empress timings / geometry not in the shared table. */
export const EMPRESS_AI = {
  keepMin: 8, // m: the band she keeps from the player
  keepMax: 14,
  dashSub: 0.2, // m sub-steps of a dash (each checked)
  hopRange: 9, // m: a pillar top within this horizontal distance can be hopped onto
  hopTime: 0.55,
  hopArc: 1.6, // m above the straight line at mid-hop
  pillarStay: 6, // s at most on one pillar before she moves on
  flinch: 0.2,
  flinchImmunity: 0.5, // s after a flinch ends during which light hits do not flinch again
  castPose: 0.35, // 'cast' anim after the release
  descend: 0.3, // s from the hover height back down
  lineSpacing: 1.3, // m between the discs of a fire line
  ringCentrePatch: 1.8, // m: the burning patch a ring leaves where it closed
  bolt: { gravity: 9, flatTime: 0, life: 2.5, radius: 0.25 },
  pathCell: 1, // m cells of the always-a-path check
  lostHover: 0.8, // m she hovers at the court centre while the player is phased
  closeDash: 5, // m: the player this close (and she is not in her landing recovery) → she dashes to her band
  hopMaxRise: 4.5, // m: the highest pillar top she hops onto
  hopEvery: 10, // s: a pillar hop about this often (and whenever she is cornered)
  guardBlock: 1.4, // m round each guard that the always-a-path grid treats as blocked
  guardBetween: 2.5, // m: a living guard this close to the player → her dash point line counts as "a guard between them"
  fireLead: 0.6, // s before her release she takes the second token / a heavy strike this close to landing holds the release
  fireTail: 1.0, // s after her last fire has landed / lit she keeps the second token (E4: 0.5 → 1.0 s, adopted)
  releaseHoldMax: 0.8, // s she may keep charging past her charge time while a guard's strike is about to land
  sprintPushMul: 0.15, // a sprint-attack push barely moves her
  cutCooldown: 2.0,
  meleeDashDelay: 0.1,
  vision: { range: 40, halfAngleDeg: 180, upDeg: 80, downDeg: 80, eyeHeight: 1.6 }, // engaged: she tracks the whole court
  wake: { range: 22, halfAngleDeg: 60, upDeg: 40, downDeg: 60, eyeHeight: 1.6 }, // dormant: a sentry's cone
  poiseRegenDelay: 3,
  poiseRegen: 12,
  slashSpacing: 0.25,
  cutHalfHeight: 1.0,
  cutKnockback: 6,
  lineHitHeight: FIRE.height, // feet this far above the ground clear a lighting line / the ring (a jump)
  respawnJump: 6,
} as const;

/**
 * The tunable numbers she reads (defaults = shared EMPRESS). Tests / the fairness bench may override them to measure a
 * tuning proposal (`Object.assign(TUNE, …)` then `resetTune()`); game code never writes it.
 */
export const TUNE = {
  hp: EMPRESS.hp as number,
  damageTakenMul: EMPRESS.damageTakenMul as number,
  breakShurikens: EMPRESS.levitate.breakShurikens as number,
  breakStun: EMPRESS.levitate.breakStun as number,
  landRecover: EMPRESS.levitate.landRecover as number,
  castCooldown: EMPRESS.castCooldown as number,
  openMul: 1.5, // damage × while staggered / a broken cast
  fanPatch: EMPRESS.fan.patchRadius as number,
};
const TUNE0 = { ...TUNE };
export const resetTune = (): void => void Object.assign(TUNE, TUNE0);

export type Pattern = 'fan' | 'line' | 'ring';
type Act = 'dormant' | 'move' | 'dash' | 'hop' | 'rise' | 'charge' | 'cast' | 'descend' | 'recover' | 'cutTell' | 'cutRecover' | 'stagger' | 'flinch' | 'drop' | 'home' | 'hover' | 'dead';

/** A fire LINE: tell (ground) until `lightAt`, then it lights (1 pip to anyone on it at that instant) and leaves discs. */
export interface LineEffect {
  kind: 'line';
  a: Vec3;
  b: Vec3;
  start: number;
  lightAt: number;
  lit: boolean;
}
/** A fire RING closing from EMPRESS.ring.outer to its centre over closeTime. */
export interface RingEffect {
  kind: 'ring';
  centre: Vec3;
  start: number;
  hitIds: Set<number>;
  done: boolean;
}
export type Effect = LineEffect | RingEffect;

export interface EmpressDebug {
  act: Act;
  actT: number;
  engaged: boolean;
  phase: 1 | 2;
  poise: number;
  cast: Pattern[];
  lastChoice: { wanted: Pattern; chosen: Pattern | null; reason: string } | null;
  shurikenHits: number;
  effects: { kind: 'line'; a: Vec3; b: Vec3; tell: boolean; lit: boolean } | { kind: 'ring'; centre: Vec3; radius: number }[] | unknown;
  coverage: number;
  /** The last always-a-path grid: cells (x0, z0, size, cols, rows) and per cell 0 free / 1 burning / 2 solid / 3 reached. */
  grid: { x0: number; z0: number; size: number; cols: number; rows: number; cells: Uint8Array } | null;
  perceived: Vec3 | null;
  onPillar: boolean;
  levitation: number;
  reservations: number[];
}

const deg = (d: number) => (d * Math.PI) / 180;
const BOLT: ArrowParams = { speed: EMPRESS.fan.speed, gravity: EMPRESS_AI.bolt.gravity, flatTime: EMPRESS_AI.bolt.flatTime, life: EMPRESS_AI.bolt.life };


export class EmpressActor implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  /** A major enemy: never assassinated (perception.isMajorEnemy); the first unaware hit is an AMBUSH. */
  readonly major = true;
  readonly health = new Health(TUNE.hp);
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;

  private readonly rng: Rng;
  private readonly steer = new Steering(1);
  private readonly post: Vec3;
  private readonly postYaw: number;
  private readonly fortId: number;
  /** Her court (fort courtyard, else ±17 × ±15 m round her post). */
  readonly court: Box3;
  readonly courtRect: { x0: number; z0: number; x1: number; z1: number };

  private act: Act = 'dormant';
  private actT = 0;
  private engaged = false;
  private grounded = false;
  private supportY = 0;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private poise: number = EMPRESS.poise;
  private poiseIdle = Infinity;
  private flinchImmune = 0;
  private dashCd = 0;
  private castCd = 1.2;
  private cutCd = 0;
  private dashFrom: Vec3 | null = null;
  private dashTo: Vec3 | null = null;
  private hopFrom: Vec3 | null = null;
  private hopTo: Vec3 | null = null;
  private pillarSince = 0;
  private onPillar = false;
  private baseY = 0;
  private levH = 0;
  private castQueue: Pattern[] = [];
  private nextPattern = 0;
  private castsDone = 0;
  private shurikenHits = 0;
  private cutsLeft = 0;
  private cutOnce = new HitOnce();
  private ambushUsed = false;
  private lastChoice: EmpressDebug['lastChoice'] = null;
  private lastGrid: EmpressDebug['grid'] = null;
  private dashAfterCut = false;
  /** R1: her own melee token while engaged (the heavies' wind-ups are gated on the squad's 2 melee tokens → they take turns). */
  private holdsToken = false;
  /** R2: the second token, held through her fire (release − 0.6 s … last fire landed / lit + 0.5 s): no heavy starts a wind-up. */
  private secondHeld = false;
  private secondMember: SquadMember | null = null;
  private fireBusyUntil = -Infinity;
  /** R4: time since the last pillar hop (a hop about every hopEvery s). */
  private sinceHop = 0;
  /** Bolts in flight (liveness: a bolt that expires without an impact ends too). */
  private readonly boltProj = new Map<number, { alive(): boolean }>();

  // perception
  private seen = false;
  private perceived: Vec3 | null = null;
  private lastKnown: Vec3 | null = null;
  private lostRingDone = false;
  private prevPlayerPos: Vec3 | null = null;
  private respawned = false;
  private unlisten: (() => void)[] = [];
  private playerId: number | null = null;

  // effects + fire
  readonly effects: Effect[] = [];
  private fire: FireField | null = null;
  private readonly bolts = new Set<number>();
  private squad: Squad | null = null;
  private readonly proxies = new Map<number, SquadMember>();
  private proxySeq = 0;
  private readonly lands = new Map<string, { from: number; to: number; ids: [number, number] }>();

  // death
  private dead = false;
  private deadTime = 0;
  private anim: AnimState = 'idle';
  private animTime = 0;
  /** Counters for tests / bots. */
  readonly stats = { casts: { fan: 0, line: 0, ring: 0 } as Record<Pattern, number>, breaks: 0, staggers: 0, dashes: 0, hops: 0, held: 0, engagements: 0, resets: 0, releaseHeld: 0 };

  constructor(
    spawn: EnemySpawn,
    level: Level,
    private readonly deps: EnemyDeps,
  ) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    const fort = fortOf(level, spawn);
    this.fortId = fort?.id ?? spawn.fortId ?? -1;
    const p = spawn.pos;
    this.court = fort ? fort.courtyard : { min: { x: p.x - 17, y: p.y - 2, z: p.z - 15 }, max: { x: p.x + 17, y: p.y + 14, z: p.z + 15 } };
    this.courtRect = { x0: this.court.min.x, z0: this.court.min.z, x1: this.court.max.x, z1: this.court.max.z };
    this.rng = new Rng((Math.imul(spawn.id, 2246822519) ^ 0x6e3) >>> 0);
  }

  // ---------------------------------------------------------------- Actor / BossActor
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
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
    return this.engaged ? 'alert' : 'unaware';
  }
  /** A boss: never assassinated (an unaware first hit is an AMBUSH instead). */
  canBeAssassinatedBy(_attacker: Actor): boolean {
    return false;
  }
  bossInfo(): { name: string; fortId: number; engaged: boolean; phase: 1 | 2 | 3; boss: 'dragonEmpress' } {
    return { name: BOSS_NAMES.dragonEmpress, fortId: this.fortId, engaged: this.engaged && !this.dead, phase: this.phase(), boss: 'dragonEmpress' };
  }
  private phase(): 1 | 2 {
    return this.health.hp <= this.health.max * 0.5 ? 2 : 1;
  }
  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (this.dead) return;
    if (reason === 'noise' || reason === 'body') {
      if (!this.engaged) this.wantYaw = yawToward(this.pos, at);
      return;
    }
    this.lastKnown = { ...at };
    if (!this.engaged) this.engage(ctx);
  }

  debug(): EmpressDebug {
    return {
      act: this.act,
      actT: this.actT,
      engaged: this.engaged,
      phase: this.phase(),
      poise: this.poise,
      cast: [...this.castQueue],
      lastChoice: this.lastChoice,
      shurikenHits: this.shurikenHits,
      effects: this.effects.map((e) => (e.kind === 'line' ? { kind: 'line', a: { ...e.a }, b: { ...e.b }, tell: !e.lit, lit: e.lit } : { kind: 'ring', centre: { ...e.centre }, radius: this.ringRadius(e, this.lastTime) })),
      coverage: this.fire ? this.fire.coverage(this.courtRect, 'enemy') : 0,
      grid: this.lastGrid,
      perceived: this.perceived ? { ...this.perceived } : null,
      onPillar: this.onPillar,
      levitation: this.levH,
      reservations: [...this.lands.values()].map((l) => l.to),
    };
  }
  private lastTime = 0;

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || this.dead) return;
    this.engaged = true;
    this.stats.engagements++;
    this.takeToken();
    this.lostRingDone = false;
    this.castCd = 1.2;
    this.setAct('move');
    ctx.events.emit('bossEngaged', { enemyId: this.id, fortId: this.fortId, name: BOSS_NAMES.dragonEmpress, boss: 'dragonEmpress' });
    // her guards join the fight
    for (const a of ctx.actors) if (a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId) a.notice(ctx, this.lastKnown ?? this.pos, 'boss');
  }

  /** Full reset (leash / player death): effects and fire cleared, healed, poise refilled, walks home. */
  private resetFight(ctx: SimContext): void {
    if (!this.engaged) return;
    this.engaged = false;
    this.stats.resets++;
    this.dropTokens();
    this.clearAll(ctx);
    this.health.reset();
    this.poise = EMPRESS.poise;
    this.castQueue = [];
    this.shurikenHits = 0;
    this.lastKnown = null;
    this.perceived = null;
    this.setAct('home');
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId });
  }

  private clearAll(ctx: SimContext): void {
    this.effects.length = 0;
    for (const k of [...this.lands.keys()]) this.unland(k);
    this.fire?.clear(ctx);
    this.bolts.clear();
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (this.dead) return NO_HIT;
    const p = ctx.player;
    // AMBUSH: the first player hit (not a shuriken) on her while unaware, from behind or from above (a drop attack)
    let mul = 1;
    let poiseMul = 1;
    if (!this.engaged && !this.ambushUsed && hit.kind !== 'shuriken' && p && hit.attackerId === p.id) {
      const f = forwardFromYaw(this.yaw);
      const dx = p.pos.x - this.pos.x;
      const dz = p.pos.z - this.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const behind = -(dx * f.x + dz * f.z) / l >= Math.cos(deg(AMBUSH.behindDeg));
      if (behind || hit.kind === 'drop') {
        this.ambushUsed = true;
        mul = AMBUSH.damageMul;
        poiseMul = AMBUSH.bossPoiseMul;
      }
    }
    const open = this.act === 'stagger' || this.act === 'drop' ? TUNE.openMul : 1; // a poise break or a broken cast opens her up
    const legSweep = (hit.kind as string) === 'legSweep';
    const r = this.health.damage(hit.damage * TUNE.damageTakenMul * mul * open);
    if (p && hit.attackerId === p.id) this.lastKnown = { ...p.pos };
    if (!this.engaged) this.engage(ctx);
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poiseIdle = 0;
    // a levitation is BROKEN by 3 shuriken hits, a drop attack's hit, or the player's fire burst
    if (this.levitating()) {
      if (hit.kind === 'shuriken') this.shurikenHits++;
      const fireBurst = hit.kind === 'fire' && hit.damage >= 10;
      if (this.shurikenHits >= TUNE.breakShurikens || (hit.kind === 'drop' && hit.heavy) || fireBurst) {
        this.breakCast(ctx);
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // poise (knockdown rules: a boss takes poise only)
    if (this.act !== 'stagger' && this.act !== 'drop') {
      this.poise -= poiseOf(hit) * poiseMul * (legSweep ? 1 : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.abortStrike();
        this.stats.staggers++;
        this.setAct('stagger');
        this.vel.x = this.vel.z = 0;
        return { applied: true, damage: r.damage, killed: false, staggered: true };
      }
    }
    // knockback: a sprint-attack push barely moves her; others a little, on the ground only
    if (this.grounded && !this.levitating()) {
      const k = (hit.kind as string) === 'sprintSlash' ? EMPRESS_AI.sprintPushMul : 0.3;
      this.vel.x += hit.knockback.x * k;
      this.vel.z += hit.knockback.z * k;
    }
    // light hits flinch her only on the ground and outside casts / strikes
    const light = !hit.heavy && hit.kind !== 'fire' && hit.kind !== 'shuriken';
    if (light && this.flinchImmune <= 0 && this.grounded && (this.act === 'move' || this.act === 'recover' || this.act === 'cutRecover')) {
      this.setAct('flinch');
    }
    return { applied: true, damage: r.damage, killed: false };
  }

  private die(ctx: SimContext): void {
    this.dead = true;
    this.engaged = false;
    this.dropTokens();
    this.clearAll(ctx);
    this.setAct('dead');
    this.vel = { x: 0, y: 0, z: 0 };
    ctx.events.emit('bossDefeated', { enemyId: this.id, fortId: this.fortId, boss: 'dragonEmpress' });
    for (const u of this.unlisten) u();
    this.unlisten = [];
  }

  private levitating(): boolean {
    return this.act === 'rise' || this.act === 'charge' || this.act === 'cast';
  }

  private breakCast(ctx: SimContext): void {
    this.stats.breaks++;
    this.castQueue = [];
    this.unland('cast');
    this.shurikenHits = 0;
    this.castCd = TUNE.castCooldown;
    this.setAct('drop');
    this.vel = { x: 0, y: 0, z: 0 };
    this.grounded = this.levH <= 0.05; // in the air (her hover height): she falls under gravity
    void ctx;
  }

  private abortStrike(): void {
    if (this.act === 'cutTell') this.unland('cut1'), this.unland('cut2');
    if (this.levitating()) {
      this.castQueue = [];
      this.unland('cast');
    }
  }

  // ---------------------------------------------------------------- update
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    this.lastTime = ctx.time;
    if (!this.fire) {
      this.fire = fireField(ctx.physics);
      placeOnGround(ctx.physics, this.pos, R);
      this.supportY = this.pos.y;
      this.squad = squadFor(ctx.physics, this.groupId);
      this.unlisten.push(
        ctx.events.on('playerRespawn', () => (this.respawned = true)),
        ctx.events.on('projectileImpact', (e) => {
          this.boltProj.delete(e.projectileId);
          if (!this.bolts.delete(e.projectileId)) return;
          this.boltLanded(ctx, e.pos);
        }),
      );
    }
    this.squad!.join(this);
    this.fire.update(ctx);
    if (this.engaged && !this.dead) this.takeToken();
    this.updateSecondToken(ctx);
    this.health.tick(dt);
    this.actT += dt;
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.cutCd = Math.max(0, this.cutCd - dt);
    this.flinchImmune = Math.max(0, this.flinchImmune - dt);
    for (const [k, l] of this.lands) if (l.to < ctx.time) this.unland(k);
    this.updateEffects(ctx);
    if (this.dead) {
      this.deadTime += dt;
      this.integrate(ctx, false);
      this.updateAnim(dt);
      return;
    }
    if (!['rise', 'charge', 'cast', 'descend', 'drop', 'stagger', 'cutTell'].includes(this.act)) this.castCd = Math.max(0, this.castCd - dt);
    this.poiseIdle += dt;
    if (this.poiseIdle >= EMPRESS_AI.poiseRegenDelay && this.act !== 'stagger') this.poise = Math.min(EMPRESS.poise, this.poise + EMPRESS_AI.poiseRegen * dt);
    this.perceive(ctx);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    let kinematic = false;
    switch (this.act) {
      case 'dormant':
        this.wantYaw = this.postYaw;
        break;
      case 'home': {
        const r = this.moveTo(ctx, this.post, EMPRESS.runSpeed * 0.5, 0.4);
        if (r !== 'moving') {
          this.setAct('dormant');
          this.wantYaw = this.postYaw;
        }
        break;
      }
      case 'move':
        this.behave(ctx);
        break;
      case 'hover':
        kinematic = this.hover(ctx);
        break;
      case 'dash':
        kinematic = true;
        this.dashStep(ctx);
        break;
      case 'hop':
        kinematic = true;
        this.hopStep(ctx);
        break;
      case 'rise':
      case 'charge':
      case 'cast':
        kinematic = true;
        this.castStep(ctx);
        break;
      case 'descend':
        kinematic = true;
        // ease-in (accelerating, like a fall) from the height she held: levH = from × (1 − t²) over EMPRESS_AI.descend
        {
          const t = clamp(this.actT / EMPRESS_AI.descend, 0, 1);
          this.levH = this.descendFrom * (1 - t * t);
        }
        this.pos.y = this.baseY + this.levH;
        if (this.actT >= EMPRESS_AI.descend - 1e-9) {
          this.levH = 0;
          this.pos.y = this.baseY;
          this.setAct('recover');
        }
        break;
      case 'recover':
        if (this.perceived) this.wantYaw = yawToward(this.pos, this.perceived);
        if (this.actT >= TUNE.landRecover - 1e-9) this.setAct('move');
        break;
      case 'cutTell':
        this.cutStep(ctx);
        break;
      case 'cutRecover':
        if (this.actT >= EMPRESS.twoCut.recover - 1e-9) {
          this.setAct('move');
          this.dashAfterCut = true;
        }
        break;
      case 'stagger':
        if (this.actT >= EMPRESS.staggerTime - 1e-9) {
          this.poise = EMPRESS.poise;
          this.setAct('move');
        }
        break;
      case 'drop':
        // a broken cast: she falls (gravity) and lies stunned for breakStun
        this.levH = 0;
        if (this.actT >= TUNE.breakStun - 1e-9) {
          this.poise = EMPRESS.poise;
          this.setAct('move');
        }
        break;
      case 'flinch':
        if (this.actT >= EMPRESS_AI.flinch - 1e-9) {
          this.flinchImmune = EMPRESS_AI.flinchImmunity;
          this.setAct('move');
        }
        break;
      case 'dead':
        break;
    }
    this.integrate(ctx, kinematic);
    this.updateAnim(dt);
  }

  private setAct(a: Act): void {
    this.act = a;
    this.actT = 0;
  }

  // ---------------------------------------------------------------- perception / leash
  private perceive(ctx: SimContext): void {
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    this.playerId = p ? p.id : null;
    this.seen = false;
    if (!p) {
      this.perceived = null;
      if (this.engaged) this.resetFight(ctx); // the player died: a full reset
      return;
    }
    const jumped = !!this.prevPlayerPos && dist3(this.prevPlayerPos, p.pos) > EMPRESS_AI.respawnJump;
    this.prevPlayerPos = { ...p.pos };
    if (this.respawned || jumped) {
      this.respawned = false;
      if (this.engaged) {
        this.resetFight(ctx);
        return;
      }
    }
    const s = canSee(ctx, this, p, this.engaged ? EMPRESS_AI.vision : EMPRESS_AI.wake);
    this.seen = s.seen;
    if (s.seen) {
      this.perceived = { ...p.pos };
      this.lastKnown = { ...p.pos };
      this.lostRingDone = false;
    } else this.perceived = null;
    if (!this.engaged) {
      if (s.seen && boxContains(this.court, p.pos) && this.act === 'dormant') {
        this.lastKnown = { ...p.pos };
        this.engage(ctx);
      }
      return;
    }
    // leash: the player too far from her post (he left the fight)
    if (distXZ(p.pos, this.post) > EMPRESS.leash) this.resetFight(ctx);
  }

  /** The player is phased (published stealth: untargetable / phased): lost, not gone. */
  private playerPhased(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p) return false;
    const st = stealthOf(p) as { phased?: boolean; untargetable?: boolean };
    return st.phased === true || st.untargetable === true;
  }

  // ---------------------------------------------------------------- the engaged loop
  private behave(ctx: SimContext): void {
    if (!this.perceived) {
      // lost (phased / out of sight): ONE ring on his last known position, then hold the court centre, hovering low
      if (this.lastKnown && !this.lostRingDone) {
        if (this.castCd <= 0 && this.grounded && this.startCast(ctx, ['ring'], this.lastKnown)) {
          this.lostRingDone = true;
          return;
        }
        if (this.playerPhased(ctx)) {
          this.wantYaw = yawToward(this.pos, this.lastKnown); // waits for her cast to come round, facing the spot
          return;
        }
      }
      if (this.playerPhased(ctx)) {
        this.setAct('hover');
        return;
      }
      // merely out of sight (behind a pillar, over the wall): she goes to look, staying in her court
      if (this.lastKnown) {
        const g = { x: clamp(this.lastKnown.x, this.court.min.x + 1, this.court.max.x - 1), y: this.pos.y, z: clamp(this.lastKnown.z, this.court.min.z + 1, this.court.max.z - 1) };
        this.moveTo(ctx, g, EMPRESS.runSpeed * 0.6, 1.5);
      }
      return;
    }
    const P = this.perceived;
    const d = distXZ(this.pos, P);
    this.wantYaw = yawToward(this.pos, P);
    // R4: he closes within closeDash and her dash is ready → she dashes to her band first (her landing recovery is not
    // 'move': no dash out of it); only when he is on her before the dash is back does she cut
    if (this.grounded && d < EMPRESS_AI.closeDash && this.dashCd <= 0 && this.tryDash(ctx, P, true)) return;
    // close in on her while she stands: the two-cut, then a dash away
    if (this.grounded && d <= EMPRESS.twoCut.range && this.cutCd <= 0 && Math.abs(P.y - this.pos.y) < 1.2) {
      if (this.startCut(ctx)) return;
    }
    if (this.dashAfterCut && this.dashCd <= 0) {
      this.dashAfterCut = false;
      if (this.tryDash(ctx, P, true)) return;
    }
    // on a pillar: leave when he stands on it with her (or she has stayed long enough and is not casting)
    if (this.onPillar) {
      this.pillarSince += ctx.dt;
      if ((Math.abs(P.y - this.pos.y) < 1 && d < 3.5) || this.pillarSince > EMPRESS_AI.pillarStay) {
        if (this.hopDown(ctx, P)) return;
      }
    }
    // cast when ready, in the band
    if (this.castCd <= 0 && this.grounded && d >= EMPRESS_AI.keepMin - 1 && d <= EMPRESS_AI.keepMax + 6) {
      const n = this.phase() === 2 ? 2 : 1;
      const patterns: Pattern[] = [];
      for (let i = 0; i < n; i++) patterns.push(this.pickPattern());
      if (this.startCast(ctx, patterns, P)) return;
    }
    // keep the band (R4): he closes within closeDash → a dash to the best band point (a guard between them if one lives);
    // cornered (no dash) or every hopEvery s → a pillar hop
    this.sinceHop += ctx.dt;
    if (this.grounded && d < EMPRESS_AI.closeDash && this.dashCd <= 0) {
      if (this.tryDash(ctx, P, true)) return;
      if (!this.onPillar && this.tryHop(ctx, P)) return;
    }
    if (this.grounded && !this.onPillar && this.dashCd <= 0 && this.sinceHop >= EMPRESS_AI.hopEvery && this.tryHop(ctx, P)) return;
    if (this.onPillar) return;
    if (d < EMPRESS_AI.keepMin || d > EMPRESS_AI.keepMax) {
      const goal = this.bandPoint(ctx, P);
      if (goal) this.moveTo(ctx, goal, EMPRESS.runSpeed, 0.5, false);
    }
    this.wantYaw = yawToward(this.pos, P);
  }

  /** A walkable point in her band from the player (toward where she stands), inside the court. */
  private bandPoint(ctx: SimContext, P: Vec3): Vec3 | null {
    const mid = (EMPRESS_AI.keepMin + EMPRESS_AI.keepMax) / 2;
    const base = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    for (const off of [0, 30, -30, 60, -60, 90, -90, 120, -120, 180]) {
      const f = forwardFromYaw(base + deg(off));
      const g = { x: P.x + f.x * mid, y: 0, z: P.z + f.z * mid };
      if (!this.insideCourt(g, 1)) continue;
      g.y = ctx.physics.groundHeight(g.x, g.z, this.pos.y + 1).y;
      if (Math.abs(g.y - this.pos.y) > 1) continue;
      return g;
    }
    return null;
  }

  private insideCourt(p: { x: number; z: number }, margin: number): boolean {
    return p.x >= this.court.min.x + margin && p.x <= this.court.max.x - margin && p.z >= this.court.min.z + margin && p.z <= this.court.max.z - margin;
  }

  private moveTo(ctx: SimContext, goal: Vec3, speed: number, arrive: number, face = true) {
    const r = this.steer.seek(ctx.physics, { pos: this.pos, vel: this.vel, grounded: this.grounded }, goal, speed, arrive, ctx.dt);
    this.wish = { x: this.steer.wish.x, z: this.steer.wish.z };
    // never into her own fire or a hazard (step-by-step check)
    const nx = this.pos.x + this.wish.x * ctx.dt * 3;
    const nz = this.pos.z + this.wish.z * ctx.dt * 3;
    if (this.fire!.burns(ctx, { x: nx, y: this.pos.y, z: nz }, 'player') && !this.fire!.burns(ctx, this.pos, 'player')) this.wish = { x: 0, z: 0 };
    if (face && this.steer.moveYaw !== null) this.wantYaw = this.steer.moveYaw;
    return r;
  }

  // ---------------------------------------------------------------- dash (kinematic, sub-stepped, validated)
  /** Is a body free / supported / safe with its feet at `p` (`from` = where it stands now)? */
  private footSafe(ctx: SimContext, p: Vec3, fromY: number): boolean {
    const phys = ctx.physics;
    const g = phys.groundHeight(p.x, p.z, fromY + MOVE.stepHeight + 0.05);
    if (fromY - g.y > 0.6 || g.y - fromY > MOVE.stepHeight) return false; // ledge-safe: no drop, no climb
    const feet = { x: p.x, y: g.y, z: p.z };
    if (!phys.isFree(bodyBox({ pos: { x: p.x, y: g.y + 0.05, z: p.z }, radius: R, height: H - 0.1 }))) return false;
    if (hazardAt(phys, feet)) return false;
    // never INTO her own fire (standing in it already — after a cast at a player beside her — she may dash out through it)
    if (this.fire!.burns(ctx, feet, 'player') && !this.fire!.burns(ctx, this.pos, 'player')) return false;
    if (!this.insideCourt(p, R + 0.2)) return false;
    // no bodies
    for (const a of ctx.actors) {
      if (a === this || !a.alive()) continue;
      const b = a.bounds();
      if (p.x + R > b.min.x && p.x - R < b.max.x && p.z + R > b.min.z && p.z - R < b.max.z && g.y + H > b.min.y && g.y < b.max.y) return false;
    }
    return true;
  }

  /** The farthest safe point ≤ distance along `dir` (sub-steps), or null if < 3 m. */
  private dashReach(ctx: SimContext, dir: Vec3, distance: number): Vec3 | null {
    let ok: Vec3 | null = null;
    let y = this.pos.y;
    for (let s = EMPRESS_AI.dashSub; s <= distance + 1e-6; s += EMPRESS_AI.dashSub) {
      const p = { x: this.pos.x + dir.x * s, y, z: this.pos.z + dir.z * s };
      if (!this.footSafe(ctx, p, y)) break;
      y = ctx.physics.groundHeight(p.x, p.z, y + MOVE.stepHeight + 0.05).y;
      ok = { x: p.x, y, z: p.z };
    }
    return ok && distXZ(ok, this.pos) >= 3 ? ok : null;
  }

  private tryDash(ctx: SimContext, P: Vec3, away: boolean): boolean {
    const base = away ? yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z }) : yawToward(this.pos, P);
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    const guards = ctx.actors.filter((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId);
    for (let k = 0; k < 16; k++) {
      const off = k * 22.5 > 180 ? k * 22.5 - 360 : k * 22.5;
      const dir = forwardFromYaw(base + deg(off));
      const to = this.dashReach(ctx, dir, EMPRESS.dash.distance);
      if (!to) continue;
      const d = distXZ(to, P);
      // a guard roughly between the player and her new spot
      const between = guards.some((g) => {
        const dx = to.x - P.x;
        const dz = to.z - P.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = ((g.pos.x - P.x) * dx + (g.pos.z - P.z) * dz) / l2;
        return t > 0.15 && t < 0.9 && segDistXZ(P, to, g.pos) < EMPRESS_AI.guardBetween;
      });
      const inBand = d >= EMPRESS_AI.keepMin && d <= EMPRESS_AI.keepMax;
      const score = -Math.abs(d - (EMPRESS_AI.keepMin + EMPRESS_AI.keepMax) / 2) + (inBand ? 2 : 0) + (between ? 3 : 0) - Math.abs(off) * 0.004;
      if (score > bestScore) {
        bestScore = score;
        best = to;
      }
    }
    if (!best) return false;
    this.dashFrom = { ...this.pos };
    this.dashTo = best;
    this.dashCd = EMPRESS.dash.cooldown;
    this.stats.dashes++;
    this.setAct('dash');
    return true;
  }

  private dashStep(ctx: SimContext): void {
    const t = clamp(this.actT / EMPRESS.dash.time, 0, 1);
    const from = this.dashFrom!;
    const to = this.dashTo!;
    const next = { x: from.x + (to.x - from.x) * t, y: 0, z: from.z + (to.z - from.z) * t };
    next.y = ctx.physics.groundHeight(next.x, next.z, this.pos.y + MOVE.stepHeight + 0.05).y;
    // re-validated every step: a body stepping into the path stops the dash there
    if (!this.footSafe(ctx, next, this.pos.y)) {
      this.setAct('move');
      return;
    }
    this.vel = { x: (next.x - this.pos.x) / ctx.dt, y: 0, z: (next.z - this.pos.z) / ctx.dt };
    this.pos = next;
    this.supportY = next.y;
    this.wantYaw = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
    if (t >= 1 - 1e-9) {
      this.vel = { x: 0, y: 0, z: 0 };
      this.setAct('move');
    }
  }

  // ---------------------------------------------------------------- pillar hops
  private pillars(ctx: SimContext): Box3[] {
    return ctx.level.solids.filter((s) => s.tag === 'crimson-pillar').map((s) => s.box);
  }

  private tryHop(ctx: SimContext, P: Vec3): boolean {
    let best: Vec3 | null = null;
    let bestScore = -Infinity;
    for (const b of this.pillars(ctx)) {
      const top = { x: (b.min.x + b.max.x) / 2, y: b.max.y, z: (b.min.z + b.max.z) / 2 };
      // optional: only tops ≤ hopMaxRise above her with room to stand (the arena's 8 m kick-pair pillars never qualify)
      if (top.y - this.pos.y > EMPRESS_AI.hopMaxRise || b.max.x - b.min.x < 1.0 || b.max.z - b.min.z < 1.0) continue;
      const d = distXZ(top, this.pos);
      if (d > EMPRESS_AI.hopRange || d < 1.5) continue;
      const dp = distXZ(top, P);
      if (dp < 4 || dp > EMPRESS_AI.keepMax + 4) continue; // away from him (a pillar top is out of his sword reach anyway)
      if (!ctx.physics.isFree(bodyBox({ pos: { ...top, y: top.y + 0.05 }, radius: R, height: H - 0.1 }))) continue;
      const score = -d * 0.3 - Math.abs(dp - (EMPRESS_AI.keepMin + EMPRESS_AI.keepMax) / 2) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = top;
      }
    }
    if (!best) return false;
    return this.startHop(best);
  }

  private hopDown(ctx: SimContext, P: Vec3): boolean {
    const base = yawOf({ x: this.pos.x - P.x, y: 0, z: this.pos.z - P.z });
    for (const off of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const f = forwardFromYaw(base + deg(off));
      for (const r of [4, 3, 2]) {
        const g = { x: this.pos.x + f.x * r, y: 0, z: this.pos.z + f.z * r };
        if (!this.insideCourt(g, 1)) continue;
        g.y = ctx.physics.groundHeight(g.x, g.z, this.pos.y - 0.5).y;
        if (this.pos.y - g.y < 1) continue;
        if (hazardAt(ctx.physics, g) || this.fire!.burns(ctx, g, 'player')) continue;
        if (!ctx.physics.isFree(bodyBox({ pos: { ...g, y: g.y + 0.05 }, radius: R, height: H - 0.1 }))) continue;
        return this.startHop(g);
      }
    }
    return false;
  }

  private startHop(to: Vec3): boolean {
    this.hopFrom = { ...this.pos };
    this.hopTo = { ...to };
    this.dashCd = EMPRESS.dash.cooldown;
    this.stats.hops++;
    this.sinceHop = 0;
    this.setAct('hop');
    this.emitJump = true;
    return true;
  }
  private emitJump = false;

  private hopStep(ctx: SimContext): void {
    if (this.emitJump) {
      this.emitJump = false;
      ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    }
    const t = clamp(this.actT / EMPRESS_AI.hopTime, 0, 1);
    const a = this.hopFrom!;
    const b = this.hopTo!;
    const next = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + EMPRESS_AI.hopArc * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t };
    if (!ctx.physics.isFree(bodyBox({ pos: { ...next, y: next.y + 0.05 }, radius: R * 0.9, height: H - 0.1 })) && t < 0.95) {
      // blocked mid-hop: fall from here
      this.setAct('move');
      this.grounded = false;
      return;
    }
    this.vel = { x: (next.x - this.pos.x) / ctx.dt, y: (next.y - this.pos.y) / ctx.dt, z: (next.z - this.pos.z) / ctx.dt };
    this.pos = next;
    if (t >= 1 - 1e-9) {
      this.pos = { ...b };
      this.vel = { x: 0, y: 0, z: 0 };
      this.supportY = b.y;
      this.grounded = true;
      this.onPillar = b.y > ctx.physics.terrainHeight(b.x, b.z) + 1;
      this.pillarSince = 0;
      ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: 4 });
      this.setAct('move');
    }
  }

  // ---------------------------------------------------------------- casts
  /** Tests / POC: always want this pattern (it still falls back to the fan when refused). */
  force: Pattern | null = null;

  private pickPattern(): Pattern {
    if (this.force) return this.force;
    const order: Pattern[] = ['fan', 'line', 'ring'];
    const p = order[(this.nextPattern + (this.rng.chance(0.35) ? 1 : 0)) % 3];
    this.nextPattern = (order.indexOf(p) + 1) % 3;
    return p;
  }

  /** The burning discs a pattern would add (for the cap and the path rule), around the player's position. */
  private patternDiscs(pattern: Pattern, P: Vec3): { pos: Vec3; r: number }[] {
    if (pattern === 'fan') {
      const out: { pos: Vec3; r: number }[] = [];
      const base = yawToward(this.pos, P);
      const d = distXZ(this.pos, P);
      for (let i = 0; i < EMPRESS.fan.bolts; i++) {
        const y = base + deg(-EMPRESS.fan.spreadDeg / 2 + (EMPRESS.fan.spreadDeg * i) / (EMPRESS.fan.bolts - 1));
        const f = forwardFromYaw(y);
        out.push({ pos: { x: this.pos.x + f.x * (d + 1.5), y: P.y, z: this.pos.z + f.z * (d + 1.5) }, r: TUNE.fanPatch });
      }
      return out;
    }
    if (pattern === 'line') {
      const { a, b } = this.lineThrough(P);
      const out: { pos: Vec3; r: number }[] = [];
      const len = distXZ(a, b);
      const n = Math.max(1, Math.ceil(len / EMPRESS_AI.lineSpacing));
      for (let i = 0; i <= n; i++) out.push({ pos: { x: a.x + ((b.x - a.x) * i) / n, y: P.y, z: a.z + ((b.z - a.z) * i) / n }, r: EMPRESS.line.halfWidth });
      return out;
    }
    return [{ pos: { ...P }, r: EMPRESS_AI.ringCentrePatch }];
  }

  /** The line wall through P, across the court, perpendicular to her → P, clipped to the court. */
  private lineThrough(P: Vec3): { a: Vec3; b: Vec3 } {
    const toP = yawOf({ x: P.x - this.pos.x, y: 0, z: P.z - this.pos.z });
    const side = forwardFromYaw(toP + Math.PI / 2);
    const half = EMPRESS.line.length / 2;
    const clip = (s: number) => {
      // shorten toward P until inside the court
      for (let k = s; Math.abs(k) > 0.5; k -= Math.sign(s) * 0.5) {
        const q = { x: P.x + side.x * k, z: P.z + side.z * k };
        if (this.insideCourt(q, 0.2)) return { x: q.x, y: P.y, z: q.z };
      }
      return { x: P.x, y: P.y, z: P.z };
    };
    return { a: clip(-half), b: clip(half) };
  }

  /** Coverage (fraction of the court floor) if `extra` discs were added to the burning patches. */
  private coverageWith(ctx: SimContext, extra: { pos: Vec3; r: number }[]): number {
    const zones = this.fire!.views().filter((z) => z.faction === 'enemy');
    const R0 = this.courtRect;
    let n = 0;
    let hit = 0;
    for (let x = R0.x0 + 0.5; x < R0.x1; x += 1)
      for (let z = R0.z0 + 0.5; z < R0.z1; z += 1) {
        n++;
        const w = ctx.physics.waterAt(x, z);
        if (w && w.depth > FIRE.waterDepth) continue;
        if (zones.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius) || extra.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.r)) hit++;
      }
    return n ? hit / n : 0;
  }

  /**
   * ALWAYS A PATH: on a 1 m grid over the court, is there a non-burning walkable route from (a cell within 2 m of) the
   * player to (a cell next to) her, with `extra` discs burning too? Water never burns; solids (pillars, walls) block.
   */
  pathExists(ctx: SimContext, extra: { pos: Vec3; r: number }[], P: Vec3): boolean {
    const size = EMPRESS_AI.pathCell;
    const R0 = this.courtRect;
    const cols = Math.ceil((R0.x1 - R0.x0) / size);
    const rows = Math.ceil((R0.z1 - R0.z0) / size);
    const cells = new Uint8Array(cols * rows);
    const zones = this.fire!.views().filter((z) => z.faction === 'enemy');
    const floorY = this.post.y;
    // her guards' bodies block the way out like walls do (they must not box him into her fire)
    const guards = ctx.actors.filter((a) => a !== this && a.alive() && isEnemyActor(a) && a.groupId === this.groupId).map((a) => a.pos);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = R0.x0 + (c + 0.5) * size;
        const z = R0.z0 + (r + 0.5) * size;
        const g = ctx.physics.groundHeight(x, z, floorY + 1.2);
        const solid = !ctx.physics.isFree(bodyBox({ pos: { x, y: g.y + 0.1, z }, radius: 0.3, height: 1.5 }));
        if (solid || guards.some((g) => Math.hypot(g.x - x, g.z - z) < EMPRESS_AI.guardBlock)) {
          cells[r * cols + c] = 2;
          continue;
        }
        const w = ctx.physics.waterAt(x, z);
        const wet = !!w && w.depth > FIRE.waterDepth;
        const burning = !wet && (zones.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius) || extra.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) <= p.r));
        cells[r * cols + c] = burning ? 1 : 0;
      }
    const idx = (p: { x: number; z: number }) => {
      const c = clamp(Math.floor((p.x - R0.x0) / size), 0, cols - 1);
      const r = clamp(Math.floor((p.z - R0.z0) / size), 0, rows - 1);
      return r * cols + c;
    };
    const goal = new Set<number>();
    const me = this.onPillar ? null : idx(this.pos);
    if (me !== null) for (const [dc, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) goal.add(me + dr * cols + dc);
    else {
      // on a pillar: the cells round its foot count (the player reaches her by a wall kick from there)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const x = R0.x0 + (c + 0.5) * size;
          const z = R0.z0 + (r + 0.5) * size;
          if (Math.hypot(x - this.pos.x, z - this.pos.z) <= 2) goal.add(r * cols + c);
        }
    }
    const queue: number[] = [];
    const pc = idx(P);
    for (let r = -2; r <= 2; r++)
      for (let c = -2; c <= 2; c++) {
        const i = pc + r * cols + c;
        if (i >= 0 && i < cells.length && cells[i] === 0) {
          cells[i] = 3;
          queue.push(i);
        }
      }
    let found = false;
    while (queue.length) {
      const i = queue.shift()!;
      if (goal.has(i)) {
        found = true;
        break;
      }
      const c = i % cols;
      const r = (i / cols) | 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc;
        if (cells[j] !== 0) continue;
        cells[j] = 3;
        queue.push(j);
      }
    }
    this.lastGrid = { x0: R0.x0, z0: R0.z0, size, cols, rows, cells };
    return found;
  }

  /** Can this pattern be cast now: under the burn cap, and the path rule holds? Returns the pattern to cast or null. */
  private choose(ctx: SimContext, wanted: Pattern, P: Vec3): Pattern | null {
    const order: Pattern[] = wanted === 'fan' ? ['fan'] : [wanted, 'fan'];
    for (const p of order) {
      const discs = this.patternDiscs(p, P);
      if (this.coverageWith(ctx, discs) > EMPRESS.maxBurnFrac) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: burn cap` };
        continue;
      }
      if (!this.pathExists(ctx, discs, P)) {
        this.lastChoice = { wanted, chosen: null, reason: `${p}: would cut the path` };
        continue;
      }
      this.lastChoice = { wanted, chosen: p, reason: p === wanted ? 'ok' : `fallback (${wanted} refused)` };
      return p;
    }
    return null;
  }

  private castTarget: Vec3 | null = null;

  /** Start a levitation that casts `patterns` (back to back) at `P`. False (and a short hold) if nothing may be cast. */
  private startCast(ctx: SimContext, patterns: Pattern[], P: Vec3): boolean {
    const first = this.choose(ctx, patterns[0], P);
    if (!first) {
      this.stats.held++;
      this.castCd = 0.5;
      return false;
    }
    // the squad's slash spacing: reserve where the first pattern lands
    const charge = this.phase() === 2 ? 1.6 : EMPRESS.levitate.charge;
    const landAt = ctx.time + EMPRESS.levitate.rise + charge + this.landDelay(first, P);
    if (!this.mayLand('cast', landAt - 0.05, landAt + 0.05)) {
      this.castCd = 0.3;
      return false;
    }
    this.land('cast', landAt - 0.05, landAt + 0.05);
    this.castQueue = [first, ...patterns.slice(1)];
    this.castTarget = { ...P };
    this.shurikenHits = 0;
    this.baseY = this.pos.y;
    // ceiling: never levitate into a solid
    let h: number = EMPRESS.levitate.height;
    while (h > 0.2 && !ctx.physics.isFree(bodyBox({ pos: { x: this.pos.x, y: this.baseY + h + 0.05, z: this.pos.z }, radius: R, height: H }))) h -= 0.1;
    this.levTarget = Math.max(0, h);
    this.charge = charge;
    this.setAct('rise');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'fire', duration: EMPRESS.levitate.rise + charge });
    return true;
  }
  private levTarget = 0;
  /** The hover height she descends from (the descent's ease starts there). */
  private descendFrom = 0;
  private charge = 0;

  private landDelay(p: Pattern, P: Vec3): number {
    if (p === 'fan') return distXZ(this.pos, P) / EMPRESS.fan.speed;
    if (p === 'line') return EMPRESS.line.telegraph;
    return EMPRESS.ring.closeTime * (1 - 0.8 / EMPRESS.ring.outer);
  }

  private castStep(ctx: SimContext): void {
    const lev = EMPRESS.levitate;
    if (this.act === 'rise') {
      const t = clamp(this.actT / lev.rise, 0, 1);
      this.levH = this.levTarget * (1 - (1 - t) * (1 - t));
      if (t >= 1 - 1e-9) this.setAct('charge');
    } else if (this.act === 'charge') {
      if (this.castTarget && this.perceived) this.castTarget = { ...this.perceived };
      if (this.castTarget) this.wantYaw = yawToward(this.pos, this.castTarget);
      if (this.actT >= this.charge - 1e-9) {
        // R2: never release while a guard's strike is about to land, or without the second token — keep charging, ≤ +0.8 s
        const late = this.actT - this.charge;
        const hold = (!this.secondHeld || this.guardStriking(ctx)) && late < EMPRESS_AI.releaseHoldMax - 1e-9;
        if (!hold) {
          const pat = this.castQueue.shift()!;
          const P = this.castTarget ?? this.pos;
          const at = ctx.time + this.landDelay(pat, P);
          if (this.mayLand('cast', at - 0.05, at + 0.05)) this.land('cast', at - 0.05, at + 0.05);
          if (late > 1e-9) this.stats.releaseHeld++;
          this.release(ctx, pat, P);
          this.setAct('cast');
        }
      }
    } else if (this.act === 'cast') {
      if (this.actT >= EMPRESS_AI.castPose - 1e-9) {
        if (this.castQueue.length) {
          // phase 2: the second pattern back to back (choose again against the new fire)
          const P = this.perceived ?? this.castTarget ?? this.pos;
          const next = this.choose(ctx, this.castQueue[0], P);
          if (next) {
            this.castQueue[0] = next;
            const at = ctx.time + 0.4 + this.landDelay(next, P);
            if (this.mayLand('cast', at - 0.05, at + 0.05)) {
              this.land('cast', at - 0.05, at + 0.05);
              this.charge = 0.4;
              this.setAct('charge');
              return;
            }
          }
          this.castQueue = [];
        }
        this.castCd = TUNE.castCooldown;
        this.castsDone++;
        this.descendFrom = this.levH;
        this.setAct('descend');
      }
    }
    this.pos.y = this.baseY + this.levH;
    this.vel = { x: 0, y: 0, z: 0 };
  }

  private release(ctx: SimContext, pat: Pattern, P: Vec3): void {
    this.stats.casts[pat]++;
    if (pat === 'fan') this.castFan(ctx, P);
    else if (pat === 'line') {
      const { a, b } = this.lineThrough(P);
      this.effects.push({ kind: 'line', a, b, start: ctx.time, lightAt: ctx.time + EMPRESS.line.telegraph, lit: false });
      this.groundTell(ctx, { kind: 'fireLine', a: { ...a }, b: { ...b }, halfWidth: EMPRESS.line.halfWidth, duration: EMPRESS.line.telegraph });
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { x: (a.x + b.x) / 2, y: P.y, z: (a.z + b.z) / 2 }, kind: 'fire', duration: EMPRESS.line.telegraph });
    } else {
      this.effects.push({ kind: 'ring', centre: { ...P }, start: ctx.time, hitIds: new Set(), done: false });
      this.groundTell(ctx, { kind: 'fireRing', a: { ...P }, radius: EMPRESS.ring.outer, halfWidth: EMPRESS.ring.thickness / 2, duration: EMPRESS.ring.closeTime });
      ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...P }, kind: 'fire', duration: EMPRESS.ring.closeTime });
    }
  }

  private castFan(ctx: SimContext, P: Vec3): void {
    const p = ctx.player;
    const chest = p && p.alive() && this.seen ? chestOf(p) : { x: P.x, y: P.y + 1.0, z: P.z };
    const origin = { x: this.pos.x, y: this.pos.y + 1.3, z: this.pos.z };
    const shot = solveShot(origin, chest, BOLT);
    const base = yawOf({ x: shot.dir.x, y: 0, z: shot.dir.z });
    const ch = Math.hypot(shot.dir.x, shot.dir.z);
    for (let i = 0; i < EMPRESS.fan.bolts; i++) {
      const y = base + deg(-EMPRESS.fan.spreadDeg / 2 + (EMPRESS.fan.spreadDeg * i) / (EMPRESS.fan.bolts - 1));
      const f = forwardFromYaw(y);
      const vel = { x: f.x * ch * BOLT.speed, y: shot.dir.y * BOLT.speed, z: f.z * ch * BOLT.speed };
      const proj = throwShuriken(ctx, this.deps.shuriken, {
        kind: 'fireBolt',
        radius: EMPRESS_AI.bolt.radius,
        ownerId: this.id,
        faction: 'enemy',
        pos: { ...origin },
        vel,
        damage: EMPRESS.fan.damage,
        hitKind: 'enemyFire',
        gravity: BOLT.gravity,
        flatTime: BOLT.flatTime,
        life: BOLT.life,
      });
      this.bolts.add(proj.id);
      this.boltProj.set(proj.id, proj);
    }
  }

  private boltLanded(ctx: SimContext, at: Vec3): void {
    const g = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5);
    this.fire?.ignite(ctx, { ownerId: this.id, faction: 'enemy', pos: { x: at.x, y: g.y, z: at.z }, radius: TUNE.fanPatch, duration: EMPRESS.burn, hitKind: 'enemyFire', admit: this.admitBurn });
  }

  ringRadius(e: RingEffect, now: number): number {
    return Math.max(0, EMPRESS.ring.outer * (1 - (now - e.start) / EMPRESS.ring.closeTime));
  }

  /** Lines light at their time; rings close and burn whoever they touch (once). Independent of what she does. */
  private updateEffects(ctx: SimContext): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      if (e.kind === 'line') {
        if (!e.lit && ctx.time + 1e-9 >= e.lightAt) {
          e.lit = true;
          this.lightLine(ctx, e);
          this.effects.splice(i, 1);
        }
        continue;
      }
      const r = this.ringRadius(e, ctx.time);
      for (const a of ctx.actors) {
        if (a.faction === 'enemy' || !a.alive() || e.hitIds.has(a.id)) continue;
        const b = a.bounds();
        const feet = { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 };
        if (this.wet(ctx, feet) || feet.y > e.centre.y + EMPRESS_AI.lineHitHeight) continue;
        const d = Math.hypot(feet.x - e.centre.x, feet.z - e.centre.z);
        if (Math.abs(d - r) <= EMPRESS.ring.thickness / 2 + 0.3) {
          e.hitIds.add(a.id);
          deliverHit(ctx, a, makeHit({ id: this.id, pos: e.centre }, a, { kind: 'enemyFire', damage: EMPRESS.ring.damage, knockback: 2, from: e.centre }));
        }
      }
      if (r <= 0) {
        this.fire?.ignite(ctx, { ownerId: this.id, faction: 'enemy', pos: { ...e.centre }, radius: EMPRESS_AI.ringCentrePatch, duration: EMPRESS.burn, hitKind: 'enemyFire', admit: this.admitBurn });
        this.effects.splice(i, 1);
      }
    }
  }

  private wet(ctx: SimContext, p: Vec3): boolean {
    const w = ctx.physics.waterAt(p.x, p.z);
    return !!w && w.depth > FIRE.waterDepth;
  }

  private lightLine(ctx: SimContext, e: LineEffect): void {
    // 1 pip to anyone on it at this instant (not in water, not jumping over it)
    for (const a of ctx.actors) {
      if (a.faction === 'enemy' || !a.alive()) continue;
      const b = a.bounds();
      const feet = { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 };
      if (this.wet(ctx, feet) || feet.y > e.a.y + EMPRESS_AI.lineHitHeight) continue;
      if (segDistXZ(e.a, e.b, feet) <= EMPRESS.line.halfWidth + 0.3)
        deliverHit(ctx, a, makeHit({ id: this.id, pos: feet }, a, { kind: 'enemyFire', damage: EMPRESS.line.damage, knockback: 2, from: { x: feet.x + 0.01, y: feet.y, z: feet.z } }));
    }
    const len = distXZ(e.a, e.b);
    const n = Math.max(1, Math.ceil(len / EMPRESS_AI.lineSpacing));
    for (let i = 0; i <= n; i++) {
      const x = e.a.x + ((e.b.x - e.a.x) * i) / n;
      const z = e.a.z + ((e.b.z - e.a.z) * i) / n;
      const y = ctx.physics.groundHeight(x, z, e.a.y + 1).y;
      this.fire?.ignite(ctx, { ownerId: this.id, faction: 'enemy', pos: { x, y, z }, radius: EMPRESS.line.halfWidth, duration: EMPRESS.burn, hitKind: 'enemyFire', admit: this.admitBurn });
    }
  }

  // ---------------------------------------------------------------- melee: the two-cut
  private startCut(ctx: SimContext): boolean {
    const t1 = ctx.time + EMPRESS.twoCut.telegraph;
    const t2 = t1 + EMPRESS.twoCut.gap;
    if (!this.mayLand('cut1', t1 - FIXED_DT, t1) || !this.mayLand('cut2', t2 - FIXED_DT, t2)) return false;
    this.land('cut1', t1 - FIXED_DT, t1);
    this.land('cut2', t2 - FIXED_DT, t2);
    this.cutsLeft = 2;
    this.cutCd = EMPRESS_AI.cutCooldown;
    this.setAct('cutTell');
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: EMPRESS.twoCut.telegraph });
    return true;
  }

  private cutStep(ctx: SimContext): void {
    const due = this.cutsLeft === 2 ? EMPRESS.twoCut.telegraph : EMPRESS.twoCut.telegraph + EMPRESS.twoCut.gap;
    if (this.actT < due - 1e-9) {
      if (this.perceived && this.actT < EMPRESS.twoCut.telegraph * 0.6) this.wantYaw = yawToward(this.pos, this.perceived);
      return;
    }
    this.cutOnce = new HitOnce();
    const w = this.cutWedge();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, this.cutsLeft === 2 ? 20 : -20), radius: w.radius, arc: w.arc, comboIndex: 2 - this.cutsLeft, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo('enemy'))) {
      if (!this.cutOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: EMPRESS.twoCut.damage, knockback: EMPRESS_AI.cutKnockback }));
    }
    this.unland(this.cutsLeft === 2 ? 'cut1' : 'cut2');
    this.cutsLeft--;
    if (this.cutsLeft <= 0) this.setAct('cutRecover');
  }

  private cutWedge(): Wedge {
    const c = { x: this.pos.x, y: this.pos.y + H * 0.6, z: this.pos.z };
    return { ...facingWedge(c, this.yaw, EMPRESS.twoCut.range + 0.4, EMPRESS.twoCut.arcDeg, 0), yMin: c.y - EMPRESS_AI.cutHalfHeight, yMax: c.y + EMPRESS_AI.cutHalfHeight };
  }

  // ---------------------------------------------------------------- lost: hover at the court centre
  private hover(ctx: SimContext): boolean {
    if (this.perceived || !this.playerPhased(ctx)) {
      this.levH = 0;
      this.pos.y = this.baseY;
      this.setAct('move');
      return false;
    }
    const c = { x: (this.court.min.x + this.court.max.x) / 2, y: this.post.y, z: (this.court.min.z + this.court.max.z) / 2 };
    if (distXZ(this.pos, c) > 0.6 && this.levH <= 0) {
      this.moveTo(ctx, c, EMPRESS.runSpeed * 0.6, 0.5);
      return false;
    }
    if (this.levH <= 0) this.baseY = this.pos.y;
    this.levH = Math.min(EMPRESS_AI.lostHover, this.levH + ctx.dt * 2);
    this.pos.y = this.baseY + this.levH;
    this.vel = { x: 0, y: 0, z: 0 };
    this.wantYaw += ctx.dt * 0.8;
    return true;
  }

  // ---------------------------------------------------------------- R1 / R2: the guards take turns, fire and steel never together
  /** Her own melee token while engaged: the heavies gate every wind-up on the squad's NINJA.meleeTokens (2) → one at a time. */
  private takeToken(): void {
    if (!this.squad) return;
    this.holdsToken = this.squad.requestMelee(this.id);
  }
  private dropTokens(): void {
    this.squad?.releaseMelee(this.id);
    this.holdsToken = false;
    if (this.secondMember) this.squad?.releaseMelee(this.secondMember.id);
    this.secondHeld = false;
  }
  /** Is her fire still in the air / about to land (bolts in flight, a line tell, a closing ring, a queued pattern)? */
  private fireActive(): boolean {
    for (const [id, pr] of this.boltProj) if (!pr.alive()) (this.boltProj.delete(id), this.bolts.delete(id));
    return this.bolts.size > 0 || this.effects.length > 0 || (this.levitating() && this.castQueue.length > 0 && this.act !== 'rise');
  }
  /** Time left before she releases (charging), else Infinity. */
  private toRelease(): number {
    return this.act === 'charge' ? Math.max(0, this.charge - this.actT) : this.act === 'rise' ? EMPRESS.levitate.rise - this.actT + this.charge : Infinity;
  }
  private updateSecondToken(ctx: SimContext): void {
    if (!this.squad) return;
    if (!this.secondMember) {
      const self = this;
      this.secondMember = { id: 3_000_000 + this.id, get pos() { return self.pos; }, alive: () => self.secondHeld && !self.dead };
      this.squad.join(this.secondMember);
    }
    if (this.fireActive()) this.fireBusyUntil = ctx.time + EMPRESS_AI.fireTail;
    const want = this.engaged && !this.dead && (ctx.time < this.fireBusyUntil || this.toRelease() <= EMPRESS_AI.fireLead);
    if (want && !this.secondHeld) {
      this.secondHeld = true; // alive() must be true while it asks (the squad prunes dead members' tokens)
      this.secondHeld = this.squad.requestMelee(this.secondMember.id);
      if (!this.secondHeld) {
        // a guard holding the token WITHOUT a wind-up under way (an escort walking in) gives it up for her fire; a wind-up
        // already begun keeps it (her release then waits, R2)
        for (const a of ctx.actors) {
          if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId || !this.squad.melee.has(a.id)) continue;
          const v = a.view();
          if (v.anim === 'windup' || v.anim === 'attack' || !!v.telegraph) continue;
          this.squad.releaseMelee(a.id);
        }
        this.secondHeld = true;
        this.secondHeld = this.squad.requestMelee(this.secondMember.id);
      }
    } else if (!want && this.secondHeld) {
      this.squad.releaseMelee(this.secondMember.id);
      this.secondHeld = false;
    }
  }
  /** A guard of hers is winding up / striking now (its strike may land within fireLead). */
  private guardStriking(ctx: SimContext): boolean {
    for (const a of ctx.actors) {
      if (a === this || !a.alive() || !isEnemyActor(a) || a.groupId !== this.groupId) continue;
      const v = a.view();
      if (v.anim === 'windup' || v.anim === 'attack' || !!v.telegraph) return true;
    }
    return false;
  }
  /**
   * Her burning ground's admission gate (FireSpec.admit): a burn tick on the player is held (retried next step) while a
   * squad landing — a guard's strike, her own cast or cut — is reserved within the squad's slash spacing of now, so no two
   * hits on him land within 0.25 s across steel, bolt and burn.
   */
  private readonly admitBurn = (ctx: SimContext, _victim: Actor): boolean => !this.squad || this.squad.canSlash(4_000_000 + this.id, ctx.time);

  /** Tokens (tests / debug). */
  tokens(): { own: boolean; second: boolean } {
    return { own: this.holdsToken, second: this.secondHeld };
  }

  /** R6: the line / ring ground tell for VFX (GameEvents.groundTell lands with the captain's contract PR; one typed helper). */
  private groundTell(ctx: SimContext, e: { kind: 'fireLine' | 'fireRing'; a: Vec3; b?: Vec3; radius?: number; halfWidth?: number; duration: number }): void {
    // startTime: when it was cast (sim clock), so VFX draws a contracting ring at its true radius between renders
    (ctx.events.emit as unknown as (t: string, p: unknown) => void)('groundTell', { ownerId: this.id, ...e, startTime: ctx.time });
  }

  // ---------------------------------------------------------------- squad slash spacing (every landing reserved)
  private proxy(): SquadMember {
    const id = 2_000_000 + this.id * 64 + (this.proxySeq++ % 64);
    let m = this.proxies.get(id);
    if (!m) {
      const self = this;
      m = { id, get pos() { return self.pos; }, alive: () => false };
      this.proxies.set(id, m);
    }
    this.squad!.join(m);
    return m;
  }
  private mayLand(key: string, from: number, to: number): boolean {
    const sq = this.squad!;
    const old = this.lands.get(key);
    if (old) for (const id of old.ids) sq.cancelSlash(id);
    let ok = sq.canSlash(this.id, from) && sq.canSlash(this.id, to);
    for (const [k, l] of this.lands) if (k !== key && Math.max(0, l.from - to, from - l.to) < EMPRESS_AI.slashSpacing && !k.startsWith('cut')) ok = false;
    if (old) {
      sq.reserveSlash(old.ids[0], old.from);
      sq.reserveSlash(old.ids[1], old.to);
    }
    return ok;
  }
  private land(key: string, from: number, to: number): void {
    this.unland(key);
    const ids: [number, number] = [this.proxy().id, this.proxy().id];
    this.squad!.reserveSlash(ids[0], from);
    this.squad!.reserveSlash(ids[1], to);
    this.lands.set(key, { from, to, ids });
  }
  private unland(key: string): void {
    const l = this.lands.get(key);
    if (!l) return;
    for (const id of l.ids) this.squad?.cancelSlash(id);
    this.lands.delete(key);
  }

  // ---------------------------------------------------------------- body
  private integrate(ctx: SimContext, kinematic: boolean): void {
    const dt = ctx.dt;
    if (!this.dead && this.act !== 'flinch' && this.act !== 'stagger' && this.act !== 'drop') this.yaw = wrapAngle(dampAngle(this.yaw, this.wantYaw, 8, dt));
    if (kinematic) return;
    const rooted = this.act !== 'move' && this.act !== 'home' && this.act !== 'hover';
    const want = rooted ? { x: 0, z: 0 } : this.wish;
    const rate = (this.grounded ? 40 : 20) * dt;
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
    // ledge-safe and fire-safe on foot too: a step that would drop > 0.6 m (off a pillar) or into a hazard is refused
    if (!this.dead && (this.vel.x || this.vel.z)) {
      const nx = this.pos.x + this.vel.x * dt;
      const nz = this.pos.z + this.vel.z * dt;
      const g = ctx.physics.groundHeight(nx, nz, this.supportY + MOVE.stepHeight + 0.05).y;
      if (this.supportY - g > 0.6 || hazardAt(ctx.physics, { x: nx, y: g, z: nz })) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }
    this.vel.y = applyGravity(this.vel.y, dt);
    const body: Body = { pos: this.pos, vel: this.vel, radius: R, height: H };
    const c = ctx.physics.moveAndCollide(body, dt, { wasGrounded: this.grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    this.grounded = c.grounded;
    if (this.grounded) {
      this.supportY = this.pos.y;
      this.onPillar = this.pos.y > ctx.physics.terrainHeight(this.pos.x, this.pos.z) + 1;
      if (this.levH > 0 && this.act !== 'hover') this.levH = 0;
    }
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    switch (this.act) {
      case 'rise':
        return clamp(this.actT / EMPRESS.levitate.rise, 0, 1);
      case 'charge':
        return clamp(this.actT / Math.max(0.01, this.charge), 0, 1);
      case 'cast':
        return clamp(this.actT / EMPRESS_AI.castPose, 0, 1);
      case 'dash':
        return clamp(this.actT / EMPRESS.dash.time, 0, 1);
      case 'hop':
        return clamp(this.actT / EMPRESS_AI.hopTime, 0, 1);
      case 'recover':
        return clamp(this.actT / TUNE.landRecover, 0, 1);
      case 'cutTell':
        return clamp(this.actT / EMPRESS.twoCut.telegraph, 0, 1);
      case 'cutRecover':
        return clamp(this.actT / EMPRESS.twoCut.recover, 0, 1);
      case 'stagger':
        return clamp(this.actT / EMPRESS.staggerTime, 0, 1);
      case 'drop':
        return clamp(this.actT / TUNE.breakStun, 0, 1);
      case 'dead':
        return clamp(this.deadTime / NINJA.corpseTime, 0, 1);
      default:
        return 0;
    }
  }

  private currentAnim(): AnimState {
    switch (this.act) {
      case 'dead':
        return 'dead';
      case 'rise':
      case 'charge':
      case 'hover':
        return 'levitate';
      case 'cast':
        return 'cast';
      case 'descend':
        return 'fall';
      case 'recover':
      case 'cutRecover':
        return 'recover';
      case 'cutTell':
        return this.actT < EMPRESS.twoCut.telegraph ? 'windup' : 'attack';
      case 'dash':
        return 'dodge';
      case 'hop':
        return 'jump';
      case 'stagger':
        return 'stagger';
      case 'drop':
        return this.grounded ? 'stagger' : 'fall'; // a broken cast: falling under gravity, then the stun on the ground
      case 'flinch':
        return 'hurt';
      default: {
        if (!this.grounded) return this.vel.y > 0 ? 'jump' : 'fall';
        const sp = Math.hypot(this.vel.x, this.vel.z);
        return sp > 5 ? 'run' : sp > 0.4 ? 'walk' : 'idle';
      }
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
    const telegraph = this.act === 'rise' || this.act === 'charge' ? ('fire' as const) : this.act === 'cutTell' && this.actT < EMPRESS.twoCut.telegraph ? ('slash' as const) : undefined;
    return {
      id: this.id,
      kind: 'shogun',
      boss: 'dragonEmpress',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.progress(),
      comboIndex: this.act === 'cutTell' ? 2 - this.cutsLeft : 0,
      charge: this.act === 'charge' ? clamp(this.actT / Math.max(0.01, this.charge), 0, 1) : 0,
      grounded: this.grounded && !this.levitating(),
      wallNormal: null,
      climbDir: null,
      height: H,
      hp: this.health.hp,
      maxHp: this.health.max,
      invulnerable: false,
      hitFlash: this.health.flash01,
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: this.engaged ? this.playerId : null,
      ...(telegraph ? { telegraph } : {}),
    };
  }

  /** Burning patches + live effects for a renderer (POC); the game reads fireField(physics).views() directly. */
  fireViews(): FireZoneView[] {
    return this.fire ? this.fire.views() : [];
  }
  /** Bolts in flight (tests). */
  boltIds(): number[] {
    return [...this.bolts];
  }
}

function segDistXZ(a: Vec3, b: Vec3, p: Vec3): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z);
}

/** EnemyFactory for the Dragon Empress (spawn kind 'shogun', boss 'dragonEmpress'). */
export const createDragonEmpress = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): EmpressActor => new EmpressActor(spawn, level, deps);
export const isEmpress = (a: Actor): a is EmpressActor => a instanceof EmpressActor;

void flightPath;
void ({} as ProjectileView);
