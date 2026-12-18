// THE HOLLOW RONIN (boss 3 of the run; plan §11.4 item 3; numbers: shared RONIN). Spectral blue and grey, a katana and
// teleportation. Hard to hit except right after a teleport:
//
//   POISED (default): any hit that WOULD land (sword, spin, drop, rush, shuriken, a fireball burst — not burning-ground
//     ticks) makes him EVADE: no damage (the shared EVADED result), a 0.3 s teleport (vanish 0.15 s → appear 0.15 s) to
//     a valid point 4.5–8 m away (support, clearance, no hazard, never in fire, inside his arena, never across a closed
//     gate; out of a fireball's burst). Evades have no cooldown and never wait for the squad.
//   EXPOSED: for RONIN.exposed s after ANY teleport of his own (an evade, a step-strike arrival) and during every attack
//     recovery: he cannot evade and takes × RONIN.exposedDamageMul; view().exposed === true. Also no evade while
//     staggered, mid-strike (the cut, the dash), or when no valid point exists.
//
//   STEP-STRIKE  vanish 0.3 s → a portal behind / beside the player out of camera view when possible → tell 0.5 s
//                (telegraph 'leap', anim 'portal', presence 0 → 1; a hit from presence 0.5 → he evades, the strike is
//                cancelled) → the CUT (120° / 2.6 m, 2 pips) → recovery 1.0 s (exposed). Cooldown 3 s.
//   IAI DASH     from ≥ 5 m: a sheathed tell 0.6 s (telegraph 'rush', anim 'windup', facing locked from 0.35 s; a hit →
//                evade, cancelled) → a 10 m line in 0.18 s (half-width 0.9 m, 2 pips 'enemyRush'; stops at solids and
//                ledges) → recovery 1.1 s (exposed).
//   FEINT        phase 2 (≤ 60 % HP): three portals open at once; only the real one fills (presence > 0 from 0.3 s of
//                its 0.6 s tell) → the cut from it.
//
// His step-strikes and feints take the squad's teleport lock (shared with his phantoms, with priority); every strike
// reserves its landing through the squad's slash spacing. A PHASED player is lost, not gone: he stays engaged, finishes
// a committed strike, makes ONE step-strike at the last known position, then holds the arena centre, turning.
import type { Actor, AnimState, CharacterView, EnemySpawn, Fort, HitInfo, Level, SimContext } from '../../core/contract';
import { BOSS_NAMES } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, clamp, distXZ, forwardFromYaw, Rng, wrapAngle } from '../../core/math';
import { bodyBox, type Body } from '../../core/physics';
import { hazardAt, Squad, squadFor, Steering } from '../enemies';
import { animOf, hitIs, isAmbushHit } from '../heavy/ambush';
import { claimTeleportLock, releaseTeleportLock, teleportLockFree, wantTeleportLock } from '../phantom';
import { playerView } from '../phantom/appear';
import { deliverHit, EVADED, Health, makeHit, NO_HIT, poiseOf, type HitResultEx } from '../shared/damage';
import { fortOf, isEnemyActor, type AlertReason, type BossActor, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInCapsule, targetsInWedge } from '../shared/hitbox';
import { applyGravity, placeOnGround } from '../shared/kinematics';
import { canSee, inPlayerView, stealthOf } from '../shared/perception';
import { applySeparation } from '../shared/separation';
import { yawToward } from '../shared/targeting';
import { AMBUSH, COMBAT, MOVE, NINJA, RONIN } from '../shared/tuning';

export const R = RONIN.radius;
export const H = RONIN.height;
const CHEST = H * 0.62;
const WALK_NORMAL_Y = Math.cos((50 * Math.PI) / 180);

/** Ronin timings not in the shared table (propose to the lead after measuring). */
export const RONIN_AI = {
  vision: { range: 22, halfAngleDeg: 80, upDeg: 50, downDeg: 60, eyeHeight: H - 0.15 },
  hold: 3.6, // m he keeps from the player while poised and waiting for his next attack
  attackGap: 1.2, // s after a recovery (or an evade) before the next attack may start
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
  risingCutBelow: 2.6, // m: a portal may open this far below a perched player; the cut then rises to reach him
} as const;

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
  | 'dead';
type Attack = 'step' | 'feint' | 'dash';

export interface RoninDebug {
  state: State;
  stateT: number;
  exposed: boolean;
  exposedT: number;
  poised: boolean;
  poise: number;
  phase: 1 | 2;
  attack: Attack | null;
  portal: Vec3 | null;
  fakePortals: Vec3[];
  evadeTo: Vec3 | null;
  evadeCandidates: { pos: Vec3; ok: boolean }[];
  dashLine: { a: Vec3; b: Vec3 } | null;
  holdsLock: boolean;
  lostPlayer: boolean;
  evades: number;
}

const deg = (d: number) => (d * Math.PI) / 180;

export class HollowRonin implements BossActor {
  readonly id: number;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId: number;
  readonly major = true;
  readonly bodyWeight = 3;
  readonly health = new Health(RONIN.hp);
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

  private placed = false;
  private grounded = false;
  private wantYaw: number;
  private wish = { x: 0, z: 0 };
  private squad: Squad | null = null;

  private state: State = 'dormant';
  private stateT = 0;
  private engaged = false;
  private phase: 1 | 2 = 1;
  private presence = 1;
  private exposedT = 0;
  private poiseIdle = Infinity;
  private ambushUsed = false;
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
  private lostSince = 0;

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
  private cutTargetY = -Infinity;

  // evade
  private evadeTo: Vec3 | null = null;
  private evadeCandidates: { pos: Vec3; ok: boolean }[] = [];
  private evades = 0;
  /** The last portal search's rejections by reason (debug). */
  portalRejects = { ground: 0, spot: 0, line: 0 };
  private counterUntil = -Infinity;

  constructor(spawn: EnemySpawn, level: Level, private readonly deps: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.pos = { ...spawn.pos };
    this.post = { ...spawn.pos };
    this.yaw = this.wantYaw = this.postYaw = spawn.yaw;
    this.fort = fortOf(level, spawn);
    this.rng = new Rng((Math.imul(spawn.id, 2654435761) ^ 0x6a09) >>> 0);
    this.steer = new Steering(this.rng.chance(0.5) ? 1 : -1);
    void this.deps;
  }

  // ---------------------------------------------------------------- Actor / boss basics
  bounds(): Box3 {
    return bodyBox({ pos: this.pos, radius: R, height: H });
  }
  alive(): boolean {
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
    return false; // a major: an AMBUSH instead (receiveHit)
  }
  bossInfo() {
    return { name: this.name, fortId: this.fortId(), engaged: this.engaged && this.alive(), phase: this.phase as 1 | 2 | 3, boss: 'hollowRonin' as const };
  }
  currentState(): State {
    return this.state;
  }
  /** TeleportSequencer (the squad's teleport-attack lock, shared with phantoms). */
  sequencing(): boolean {
    return this.holdsLock && (this.state === 'stepVanish' || this.state === 'stepTell' || (this.state === 'recover' && (this.attack === 'step' || this.attack === 'feint')));
  }
  exposed(): boolean {
    return this.alive() && (this.exposedT > 0 || this.state === 'recover');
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
      attack: this.attack,
      portal: this.portal ? { ...this.portal } : null,
      fakePortals: this.fakePortals.map((p) => ({ ...p })),
      evadeTo: this.evadeTo ? { ...this.evadeTo } : null,
      evadeCandidates: this.evadeCandidates,
      dashLine: this.state === 'dashWindup' || this.state === 'dash' ? this.dashLineNow() : null,
      holdsLock: this.holdsLock,
      lostPlayer: this.lost,
      evades: this.evades,
    };
  }

  notice(ctx: SimContext, at: Vec3, reason: AlertReason): void {
    if (!this.alive()) return;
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
  private arenaCentre(): Vec3 {
    if (this.fort) {
      const c = this.fort.courtyard;
      return { x: (c.min.x + c.max.x) / 2, y: this.post.y, z: (c.min.z + c.max.z) / 2 };
    }
    return { ...this.post };
  }
  private gateSide(p: Vec3): boolean | null {
    const f = this.fort;
    if (!f || !this.gateClosed || !f.gate) return null;
    const g = f.gate;
    const c = f.courtyard;
    const axis: 'x' | 'z' = g.max.z - g.min.z < g.max.x - g.min.x ? 'z' : 'x';
    const mid = (g.min[axis] + g.max[axis]) / 2;
    const inner = (c.min[axis] + c.max[axis]) / 2;
    return (p[axis] - mid) * (inner - mid) >= 0;
  }

  /**
   * Can his body stand at `p`? In bounds and in his arena; the ground under the centre at the feet (corners within
   * 0.3 m, walkable slope); body clear of solids and of other living bodies; no hazard; never in enemy-burning fire;
   * never across a closed gate from where he is now.
   */
  spotOk(ctx: SimContext, p: Vec3, opts: { ignore?: Actor } = {}): boolean {
    const lb = ctx.level.bounds;
    if (p.x - R < lb.min.x || p.x + R > lb.max.x || p.z - R < lb.min.z || p.z + R > lb.max.z) return false;
    if (!this.inArena(p)) return false;
    const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2);
    if (!Number.isFinite(g.y) || p.y - g.y > 0.15 || p.y < g.y - 0.05) return false;
    for (const [sx, sz] of [
      [-R, -R],
      [R, -R],
      [-R, R],
      [R, R],
    ]) {
      if (Math.abs(ctx.physics.groundHeight(p.x + sx, p.z + sz, p.y + 0.2).y - g.y) > 0.3) return false;
    }
    if (!g.solid && ctx.physics.terrain.normal(p.x, p.z).y < WALK_NORMAL_Y) return false;
    const box = bodyBox({ pos: { x: p.x, y: p.y + 0.03, z: p.z }, radius: R, height: H - 0.05 });
    if (!ctx.physics.isFree(box)) return false;
    if (hazardAt(ctx.physics, p) || ctx.physics.inZone(box, 'killVolume') || ctx.physics.inZone(box, 'deepWater')) return false;
    if (fireField(ctx.physics).burns(ctx, p, 'enemy')) return false;
    const side = this.gateSide(this.pos);
    if (side !== null && this.gateSide(p) !== side) return false;
    for (const a of ctx.actors) {
      if (a === this || a === opts.ignore || !a.alive()) continue;
      const b = a.bounds();
      if (b.max.y <= p.y || b.min.y >= p.y + H) continue;
      if (distXZ(a.pos, p) < R + (b.max.x - b.min.x) / 2 + 0.15) return false;
    }
    return true;
  }

  private groundAt(ctx: SimContext, x: number, z: number, fromY: number): Vec3 | null {
    const g = ctx.physics.groundHeight(x, z, fromY);
    return Number.isFinite(g.y) ? { x, y: g.y + 0.001, z } : null;
  }

  /**
   * The evade point: 4 radii (distanceMin…Max) × 16 bearings, starting AWAY from the hit's source and alternating
   * sides; the first valid one wins (deterministic). Out of a fireball's burst (`avoid`, radius) when given.
   */
  private findEvadePoint(ctx: SimContext, from: Vec3, avoid?: { at: Vec3; radius: number }): Vec3 | null {
    const e = RONIN.evade;
    let ax = this.pos.x - from.x;
    let az = this.pos.z - from.z;
    if (Math.hypot(ax, az) < 1e-3) {
      const f = forwardFromYaw(this.yaw + Math.PI);
      ax = f.x;
      az = f.z;
    }
    const base = Math.atan2(ax, az);
    const radii = [e.distanceMin, (e.distanceMin * 2 + e.distanceMax) / 3, (e.distanceMin + e.distanceMax * 2) / 3, e.distanceMax];
    this.evadeCandidates = [];
    for (let i = 0; i < 16; i++) {
      const a = base + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8;
      for (const r of radii) {
        const g = this.groundAt(ctx, this.pos.x + Math.sin(a) * r, this.pos.z + Math.cos(a) * r, this.pos.y + 3);
        if (!g) continue;
        // never through a wall: a clear line at waist height from where he stands (a grave stone does not block it)
        const ok =
          this.spotOk(ctx, g) &&
          (!avoid || distXZ(g, avoid.at) >= avoid.radius + R + 0.3) &&
          ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + 1.0, z: this.pos.z }, { x: g.x, y: g.y + 1.0, z: g.z });
        this.evadeCandidates.push({ pos: g, ok });
        if (ok) return g;
      }
    }
    return null;
  }

  /**
   * A step-strike portal around `target`: 3 radii (the cut reaches) × 16 bearings starting straight behind the player's
   * view; out of the camera's view first, then beside / in view. Valid spot + a clear line chest to chest.
   */
  private findPortal(ctx: SimContext, target: Vec3, preferHidden: boolean, exclude: Vec3[] = []): Vec3 | null {
    // first at the player's level; a player on a perch (a broken wall, a grave) gets a portal at its foot (below) and a
    // RISING cut (see cut)
    return this.findPortalBand(ctx, target, preferHidden, exclude, -1.0) ?? this.findPortalBand(ctx, target, preferHidden, exclude, -RONIN_AI.risingCutBelow);
  }
  private findPortalBand(ctx: SimContext, target: Vec3, preferHidden: boolean, exclude: Vec3[], below: number): Vec3 | null {
    const p = ctx.player;
    const view = p ? playerView(p) : { yaw: 0 };
    let fallback: Vec3 | null = null;
    this.portalRejects = { ground: 0, spot: 0, line: 0 };
    for (let i = 0; i < 16; i++) {
      const a = view.yaw + Math.PI + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8;
      for (const r of RONIN_AI.stepRadii) {
        const g = this.groundAt(ctx, target.x + Math.sin(a) * r, target.z + Math.cos(a) * r, target.y + 1.5);
        if (!g || g.y - target.y > 1.0 || g.y - target.y < below) {
          this.portalRejects.ground++;
          continue;
        }
        if (exclude.some((q) => distXZ(q, g) < RONIN_AI.feintSpacing)) continue;
        if (!this.spotOk(ctx, g, { ignore: p ?? undefined })) {
          this.portalRejects.spot++;
          continue;
        }
        if (!ctx.physics.lineOfSight({ x: g.x, y: g.y + CHEST, z: g.z }, { x: target.x, y: target.y + CHEST, z: target.z })) {
          this.portalRejects.line++;
          continue;
        }
        const hidden = !p || !inPlayerView(ctx, p, { x: g.x, y: g.y + CHEST, z: g.z }, 60);
        if (hidden || !preferHidden) return g;
        fallback ??= g;
      }
    }
    return fallback;
  }

  // ---------------------------------------------------------------- engagement
  private engage(ctx: SimContext): void {
    if (this.engaged || !this.alive()) return;
    this.engaged = true;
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

  private disengage(ctx: SimContext): void {
    this.cancelAttack();
    this.engaged = false;
    this.poise = RONIN.poise;
    this.setState('return');
    ctx.events.emit('bossDisengaged', { enemyId: this.id, fortId: this.fortId() });
  }

  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
  }

  // ---------------------------------------------------------------- hits
  receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    if (!this.alive()) return NO_HIT;
    // not physically there (vanishing / gone / early portal): the hit finds nothing
    if (this.presence < 0.5) return EVADED;
    const fireTick = hit.kind === 'fire' && poiseOf(hit) === 0;
    // AMBUSH: the first player hit (not a shuriken) on him while dormant, from behind or from above
    const ambush = this.state === 'dormant' && !this.ambushUsed && isAmbushHit(ctx, this, hit);
    if (ambush) this.ambushUsed = true;
    // POISED: any hit that would land (not a burning-ground tick) → he evades it, untouched
    if (!ambush && !fireTick && this.poised()) {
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
    const mul = (this.exposed() ? RONIN.exposedDamageMul : 1) * (ambush ? AMBUSH.damageMul : 1);
    const r = this.health.damage(raw * mul);
    if (!this.engaged) {
      this.lastKnown = ctx.actors.find((a) => a.id === hit.attackerId)?.pos ?? hit.pos;
      this.engage(ctx);
    }
    if (r.killed) {
      this.die(ctx);
      return { applied: true, damage: r.damage, killed: true };
    }
    this.poiseIdle = 0;
    this.updatePhase(ctx);
    // leg sweeps and sprint slashes: poise only (no knockdown, no push); every other hit: poise too
    void hitIs;
    let staggered = false;
    if (this.state !== 'stagger') {
      this.poise -= poiseHit * (ambush ? AMBUSH.bossPoiseMul : 1);
      if (this.poise <= 0) {
        this.poise = 0;
        this.cancelAttack();
        this.setState('stagger');
        staggered = true;
      }
    }
    return { applied: true, damage: r.damage, killed: false, staggered };
  }

  private die(ctx: SimContext): void {
    this.cancelAttack();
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

  private updatePhase(ctx: SimContext): void {
    if (this.phase === 1 && this.health.hp <= RONIN.feint.belowHpFrac * this.health.max) {
      this.phase = 2;
      emitBossPhase(ctx, { enemyId: this.id, fortId: this.fortId(), phase: 2, boss: 'hollowRonin' });
    }
  }

  // ---------------------------------------------------------------- evade
  private startEvade(ctx: SimContext, to: Vec3): void {
    this.cancelAttack();
    this.evades++;
    this.evadeTo = { ...to };
    this.vanishFrom = { ...this.pos };
    this.setState('evade');
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...to }, duration: RONIN_AI.evadeHalf });
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    const dt = ctx.dt;
    if (!this.placed) {
      this.placed = true;
      placeOnGround(ctx.physics, this.pos, R);
      if (this.fort) {
        const fortId = this.fort.id;
        this.unlisten.push(ctx.events.on('gate', (e) => e.fortId === fortId && (this.gateClosed = e.closed)));
      }
    }
    if (!this.squad) this.squad = squadFor(ctx.physics, this.groupId);
    this.squad.join(this);
    this.health.tick(dt);
    this.steer.clearOutputs();
    this.steer.tick(dt);
    this.wish = { x: 0, z: 0 };
    this.stateT += dt;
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
    if (this.state !== 'stagger') {
      this.poiseIdle += dt;
      if (this.poiseIdle >= RONIN_AI.poiseRegenDelay) this.poise = Math.min(RONIN.poise, this.poise + RONIN_AI.poiseRegen * dt);
    }
    this.perceive(ctx);
    this.run(ctx);
    this.integrate(ctx);
    this.updateAnim(dt);
  }

  private perceive(ctx: SimContext): void {
    const p = ctx.player;
    this.seen = false;
    if (!p || !p.alive()) return;
    const st = stealthOf(p);
    this.lost = this.engaged && !!st.phased;
    if (st.untargetable || st.phased) return;
    const s = canSee(ctx, this, p, { range: RONIN_AI.vision.range, halfAngleDeg: RONIN_AI.vision.halfAngleDeg, upDeg: RONIN_AI.vision.upDeg, downDeg: RONIN_AI.vision.downDeg, eyeHeight: RONIN_AI.vision.eyeHeight });
    const close = distXZ(p.pos, this.pos) < 3.5; // he feels a player right next to him
    if (s.seen || (this.engaged && close)) {
      this.seen = true;
      this.lastKnown = { ...p.pos };
      if (!this.engaged && this.inArena(p.pos)) this.engage(ctx);
    }
    if (!this.lost) this.lostStrikeDone = false;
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
      case 'evade': {
        const half = RONIN_AI.evadeHalf;
        if (this.stateT < half) this.presence = clamp(1 - this.stateT / half, 0, 1);
        else {
          if (this.evadeTo && distXZ(this.pos, this.evadeTo) > 1e-6) {
            ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...this.evadeTo }, duration: half });
            this.pos = { ...this.evadeTo };
            this.vel = { x: 0, y: 0, z: 0 };
            if (p) this.yaw = this.wantYaw = yawToward(this.pos, p.pos);
          }
          this.presence = clamp((this.stateT - half) / half, 0, 1);
          if (this.stateT >= RONIN.evade.time - 1e-9) {
            this.presence = 1;
            this.evadeTo = null;
            this.exposedT = RONIN.exposed; // any teleport of his own opens the window
            // an evade is a COUNTER: he answers at once (a chasing masher runs into the iai dash)
            this.cooldown = 0;
            this.counterUntil = ctx.time + RONIN_AI.counterWindow;
            this.setState('idle');
          }
        }
        return;
      }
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
          this.releaseLock();
          this.attack = null;
          this.cooldown = RONIN_AI.attackGap;
          this.setState('idle');
        }
        return;
      case 'stepVanish': {
        this.presence = clamp(1 - this.stateT / RONIN.evade.time, 0, 1);
        if (this.stateT >= RONIN.evade.time - 1e-9) this.openPortal(ctx);
        return;
      }
      case 'stepTell': {
        const tell = this.attack === 'feint' ? RONIN.feint.tell : RONIN.stepStrike.tell;
        // the real portal fills: step-strike 0 → 1 over its tell; feint: nothing for the first half, then 0 → 1
        const startFill = this.attack === 'feint' ? tell / 2 : 0;
        this.presence = clamp((this.stateT - startFill) / (tell - startFill), 0, 1);
        const tgt = this.target(ctx);
        if (tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        else if (this.lastKnown) this.wantYaw = yawToward(this.pos, this.lastKnown);
        if (this.stateT >= tell - 1e-9) this.cut(ctx);
        return;
      }
      case 'dashWindup': {
        const tgt = this.target(ctx);
        if (this.stateT < 0.35 && tgt) this.wantYaw = yawToward(this.pos, tgt.pos);
        else if (this.stateT >= 0.35 && this.dashYaw === Infinity) this.dashYaw = this.yaw;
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
    // the player dead / gone (not merely phased): disengage
    if (!p || !p.alive()) {
      this.disengage(ctx);
      return;
    }
    // LEASH: outside his arena for leashTime → disengage (paused while the player is phased: lost, not gone)
    if (!this.lost) {
      this.leashOut = this.inArena(p.pos) ? 0 : this.leashOut + dt;
      if (this.leashOut >= RONIN_AI.leashTime) {
        this.disengage(ctx);
        return;
      }
    }
    // LOST (phased): one step-strike at the last known position within lostStrikeWithin, then hold the centre, turning
    if (this.lost) {
      wantTeleportLock(sq, this.id, false);
      if (!this.lostStrikeDone && this.lastKnown) {
        this.lostSince += dt;
        if (this.lostSince <= RONIN_AI.lostStrikeWithin && this.tryPortalAttack(ctx, this.lastKnown, 'step', false)) {
          this.lostStrikeDone = true;
          return;
        }
        if (this.lostSince > RONIN_AI.lostStrikeWithin) this.lostStrikeDone = true;
      }
      const c = this.arenaCentre();
      if (distXZ(this.pos, c) > 0.8) this.moveTo(ctx, c, RONIN.walkSpeed, 0.6);
      else this.wantYaw = this.yaw + RONIN_AI.holdTurnRate * dt;
      return;
    }
    this.lostSince = 0;
    const tp = p.pos;
    const d = distXZ(this.pos, tp);
    this.wantYaw = yawToward(this.pos, tp);
    // keep his distance while poised
    if (d > RONIN_AI.hold + 0.8) this.moveTo(ctx, tp, RONIN.walkSpeed, RONIN_AI.hold);
    else if (d < RONIN_AI.hold - 1.0) {
      const away = { x: this.pos.x + ((this.pos.x - tp.x) / (d || 1)) * 2, y: this.pos.y, z: this.pos.z + ((this.pos.z - tp.z) / (d || 1)) * 2 };
      if (this.inArena(away)) this.moveTo(ctx, away, RONIN.walkSpeed * 0.7, 0.3);
    }
    this.wantYaw = yawToward(this.pos, tp);
    if (this.cooldown > 0 || !this.grounded || !this.seen) {
      wantTeleportLock(sq, this.id, false);
      return;
    }
    // choose: the dash from range (clear line, not more often than its cooldown), else a portal attack; right after an
    // evade (the counter window) neither cooldown holds him back
    const counter = ctx.time < this.counterUntil;
    if (d >= RONIN.iaiDash.minRange && (this.dashCooldown <= 0 || counter) && this.dashReaches(ctx, tp)) {
      if (this.startDash(ctx, p)) {
        this.counterUntil = -Infinity;
        return;
      }
    }
    // never vanish during the post-teleport window: it is the player's (only the dash counters inside it)
    if (this.exposedT > 0) return;
    if (this.stepCooldown > 0 && !counter) return;
    const kind: Attack = this.phase === 2 && this.rng.chance(RONIN_AI.feintChance) ? 'feint' : 'step';
    wantTeleportLock(sq, this.id, true); // priority: phantoms do not start a sequence while he waits for the lock
    if (this.tryPortalAttack(ctx, tp, kind, true)) this.counterUntil = -Infinity;
  }

  // ---------------------------------------------------------------- portal attacks (step-strike / feint)
  private tryPortalAttack(ctx: SimContext, target: Vec3, kind: Attack, preferHidden: boolean): boolean {
    const sq = this.squad!;
    if (!teleportLockFree(sq, this.id, false)) return false;
    const landAt = ctx.time + RONIN.evade.time + (kind === 'feint' ? RONIN.feint.tell : RONIN.stepStrike.tell);
    if (!sq.canSlash(this.id, landAt)) return false;
    const portal = this.findPortal(ctx, target, preferHidden);
    if (!portal) return false;
    const fakes: Vec3[] = [];
    if (kind === 'feint') {
      for (let k = 1; k < RONIN.feint.portals; k++) {
        const f = this.findPortal(ctx, target, false, [portal, ...fakes]);
        if (f) fakes.push(f);
      }
    }
    claimTeleportLock(sq, this.id);
    this.holdsLock = true;
    sq.reserveSlash(this.id, landAt);
    this.reserved = true;
    this.attack = kind;
    this.portal = portal;
    this.cutTargetY = target.y;
    this.fakePortals = fakes;
    this.vanishFrom = { ...this.pos };
    this.hitOnce = new HitOnce();
    this.stepCooldown = RONIN.stepStrike.cooldown;
    this.setState('stepVanish');
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...portal }, duration: RONIN.evade.time });
    return true;
  }

  private openPortal(ctx: SimContext): void {
    const portal = this.portal!;
    // revalidate: something may have moved into it, a gate closed, fire was lit
    if (!this.spotOk(ctx, portal, { ignore: ctx.player ?? undefined })) {
      // back where he vanished (it was valid a moment ago; else it stays where it is), no strike
      ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...portal }, reason: 'blocked' });
      this.cancelAttack();
      this.presence = 1;
      this.exposedT = RONIN.exposed;
      this.setState('idle');
      return;
    }
    const tell = this.attack === 'feint' ? RONIN.feint.tell : RONIN.stepStrike.tell;
    this.pos = { ...portal };
    this.vel = { x: 0, y: 0, z: 0 };
    this.presence = 0;
    const tgt = ctx.player;
    if (tgt) this.yaw = this.wantYaw = yawToward(this.pos, tgt.pos);
    for (const to of [portal, ...this.fakePortals]) ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.vanishFrom! }, to: { ...to }, duration: tell });
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...portal }, kind: 'leap', duration: tell });
    this.setState('stepTell');
  }

  private cut(ctx: SimContext): void {
    this.presence = 1;
    const c = { x: this.pos.x, y: this.pos.y + CHEST, z: this.pos.z };
    // a RISING cut from below a perched player reaches up to his chest (the same tell; the same roll answers it)
    const top = Math.max(this.pos.y + H, this.cutTargetY + 1.2);
    const w = { ...facingWedge(c, this.yaw, RONIN.stepStrike.range, RONIN.stepStrike.arcDeg, 0), yMin: this.pos.y, yMax: top };
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...w.center }, dir: { ...w.dir }, planeNormal: swipePlaneNormal(w.dir, 20), radius: w.radius, arc: w.arc, comboIndex: 0, air: false });
    for (const t of targetsInWedge(ctx, w, hostileTo(this.faction))) {
      if (!this.hitOnce.first(t.id)) continue;
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', heavy: true, damage: RONIN.stepStrike.damage, knockback: 7 }));
    }
    for (const f of this.fakePortals) ctx.events.emit('teleportCancelled', { actorId: this.id, pos: { ...f }, reason: 'feint' });
    this.fakePortals = [];
    this.reserved = false;
    this.exposedT = RONIN.exposed; // the arrival is a teleport of his own
    this.recoverFor = RONIN.stepStrike.recover;
    this.setState('recover');
  }

  // ---------------------------------------------------------------- iai dash
  /** The dash path from here toward `tp`: supported, no solid before it has carried the blade to him. */
  private dashReaches(ctx: SimContext, tp: Vec3): boolean {
    const yaw = yawToward(this.pos, tp);
    const f = forwardFromYaw(yaw);
    const d = distXZ(this.pos, tp);
    if (d > RONIN.iaiDash.distance + RONIN.iaiDash.halfWidth) return false;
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

  private startDash(ctx: SimContext, p: Actor): boolean {
    const sq = this.squad!;
    const landAt = ctx.time + RONIN.iaiDash.telegraph + RONIN.iaiDash.time / 2;
    if (!sq.canSlash(this.id, landAt)) return false;
    sq.reserveSlash(this.id, landAt);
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
      deliverHit(ctx, t, makeHit(this, t, { kind: 'enemyRush', heavy: true, damage: RONIN.iaiDash.damage, knockback: 9 }));
    }
    this.vel.x = 0;
    this.vel.z = 0;
  }

  // ---------------------------------------------------------------- cancel / lock
  private cancelAttack(): void {
    const sq = this.squad;
    if (sq && this.reserved) sq.cancelSlash(this.id);
    this.reserved = false;
    this.releaseLock();
    this.attack = null;
    this.portal = null;
    this.fakePortals = [];
    this.dashLeft = 0;
  }
  private releaseLock(): void {
    const sq = this.squad;
    if (!sq) return;
    if (this.holdsLock) releaseTeleportLock(sq, this.id);
    wantTeleportLock(sq, this.id, false);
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
    const nonPhysical = this.state === 'evade' || this.state === 'stepVanish' || (this.state === 'stepTell' && this.presence < 0.5);
    if (this.state === 'dash' && this.dashLeft > 0 && !this.dashStopped) this.dashStep(ctx);
    if (!nonPhysical && this.state !== 'dash' && this.state !== 'dead') {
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
    this.steer.observeWalls(c.walls);
  }

  // ---------------------------------------------------------------- view
  private progress(): number {
    const t = this.stateT;
    switch (this.state) {
      case 'evade':
        return clamp(t / RONIN.evade.time, 0, 1);
      case 'stepVanish':
        return clamp(t / RONIN.evade.time, 0, 1);
      case 'stepTell':
        return clamp(t / (this.attack === 'feint' ? RONIN.feint.tell : RONIN.stepStrike.tell), 0, 1);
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
    return {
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
      invulnerable: this.presence < 0.5,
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
    };
  }

  corpseExpired(): boolean {
    return false;
  }

  /** Tests / POC: start `kind` at the player now (squad rules apply; returns whether it started). */
  debugStartAttack(kind: Attack, ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !this.alive()) return false;
    this.lastKnown = { ...p.pos };
    this.engage(ctx);
    this.cancelAttack();
    this.setState('idle');
    this.exposedT = 0;
    if (kind === 'dash') return this.startDash(ctx, p);
    return this.tryPortalAttack(ctx, p.pos, kind, true);
  }
  /** Tests / POC: force a phase. */
  debugSetPhase(ctx: SimContext, phase: 1 | 2): void {
    if (phase === 2 && this.phase === 1) {
      this.health.hp = Math.min(this.health.hp, RONIN.feint.belowHpFrac * this.health.max);
      this.updatePhase(ctx);
    }
  }
}

/** The player's fireball burst radius (shared FIRE once it carries it; plan §11.3: 3.5 m). */
const COMBAT_FIRE_BURST = 3.5;

/** GameEvents.bossPhase is requested from the captain; until then it is emitted here (the one place), untyped. */
function emitBossPhase(ctx: SimContext, e: { enemyId: number; fortId: number; phase: 1 | 2 | 3; boss: 'hollowRonin' }): void {
  (ctx.events as unknown as { emit(type: string, payload: unknown): void }).emit('bossPhase', e);
}

export const createHollowRonin = (spawn: EnemySpawn, level: Level, deps: EnemyDeps): HollowRonin => new HollowRonin(spawn, level, deps);
export const isHollowRonin = (a: Actor): a is HollowRonin => a instanceof HollowRonin;
void animOf;
void deg;
