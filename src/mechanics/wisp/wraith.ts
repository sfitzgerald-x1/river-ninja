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
import type { Actor, AnimState, Awareness, CharacterView, EnemySpawn, HitInfo, HitResult, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, distXZ, forwardFromYaw } from '../../core/math';
import { emitGroundTellEnd, LIT_FLARE, padField, WEDGE_PAD } from '../boss/groundTells';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { AlertReason, EnemyActor, EnemyDeps } from '../shared/enemy';
import { boxInWedge, facingWedge, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { inPicture, stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { BLOCKED_GATE, chargeIsClear, ghostMove, ghostSpotOk, WISP, wedgesProvablyApart, type WispHost } from './wisp';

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
  /** Horizontal distance (m) at which the idle wraith turns to watch an approaching player. */
  watchRange: 24,
  /** Horizontal distance (m) at which the idle wraith alerts on sight. */
  aggroRange: 16,
  /** Seconds with player off ground or out of sight before drifting back to post. */
  disengageTime: 8.0,
};

type WraithSeq = 'idle' | 'rise' | 'hover' | 'windup' | 'dash' | 'cut' | 'recover' | 'dissolve' | 'return' | 'gone';

let wraithTellSeq = 500_000;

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
  private orbitDir: 1 | -1;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private animProgress = 0;
  private riseDuration: number = WRAITH.riseTime[0];
  private pendingRiseToPost = false;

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

  constructor(spawn: EnemySpawn, _level: Level, _deps?: EnemyDeps) {
    this.id = spawn.id;
    this.groupId = spawn.groupId;
    this.post = { ...spawn.pos };
    this.postYaw = spawn.yaw;
    this.pos = { ...spawn.pos };
    this.yaw = spawn.yaw;
    this.ground = spawn.ground ?? [];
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
    return !this.dead && this.seq !== 'dissolve' && this.seq !== 'gone' && this.presence >= WISP.rise.hittablePresence - 1e-9;
  }

  bounds(): Box3 {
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

  awareness(): Awareness {
    return this.seq === 'idle' || this.seq === 'return' ? 'unaware' : 'alert';
  }

  canBeAssassinatedBy(): boolean {
    return false;
  }

  notice(_ctx: SimContext, at: Vec3, _reason: AlertReason): void {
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
    const attacker = ctx.actors.find((a) => a.id === hit.attackerId);
    const from = (hit as { thrownFrom?: Vec3 }).thrownFrom ?? attacker?.pos ?? ctx.player?.pos ?? null;
    const onOwnGround = !!from && this.inGround(from);

    this.callOffTell(ctx);
    this.cancelMarks(ctx);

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

  private setSeq(s: WraithSeq): void {
    this.seq = s;
    this.t = 0;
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
    if (this.seq === 'gone') return;
    const dt = ctx.dt;
    this.now = ctx.time;
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.vel.x = 0;
    this.vel.z = 0;

    const p = ctx.player;
    switch (this.seq) {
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
        if (this.t >= WISP.charge.recover - 1e-9) this.setSeq('hover');
        break;
      case 'dissolve':
        this.presence = clamp(1 - this.t / WISP.dissolve, 0, 1);
        if (this.t >= WISP.dissolve - 1e-9) {
          if (this.dead) {
            this.presence = 0;
            this.seq = 'gone';
          } else {
            this.beginRise(ctx, p);
          }
        }
        break;
    }
    this.updateAnim(dt);
  }

  private seesPlayer(ctx: SimContext, p: Actor | null, range: number): boolean {
    if (!p || !p.alive()) return false;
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
      if (d <= WRAITH.aggroRange && this.inGround(p.pos)) {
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
    if (p && this.inGround(p.pos) && this.seesPlayer(ctx, p, WRAITH.aggroRange)) {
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
    const spot = this.pendingRiseToPost ? this.post : this.pickRiseSpot(ctx, p);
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
      if (this.inGround(g) && distXZ(g, p.pos) >= WRAITH.minRiseDist) return g;
    }
    return this.post;
  }

  private runHover(ctx: SimContext, p: Actor | null): void {
    const canSee = !!p && this.inGround(p.pos) && this.seesPlayer(ctx, p, 30);
    if (!canSee) {
      this.unseenT += ctx.dt;
      if (this.unseenT >= WRAITH.disengageTime) {
        // Lead 624fd9c7: disengage keeps remaining lives, drifts back between the lanterns unaware.
        this.setSeq('return');
        return;
      }
    } else {
      this.unseenT = 0;
    }
    if (!p || !p.alive()) return;
    if (inPicture(ctx, this.pos)) this.inPictureT += ctx.dt;

    const d = distXZ(this.pos, p.pos);
    this.yaw = yawToward(this.pos, p.pos);

    if (
      canSee &&
      this.cooldown <= 0 &&
      this.inPictureT >= WRAITH.inPictureBeforeWarn - 1e-9 &&
      ctx.time - this.lastMarkAt >= WISP.charge.markGap - 1e-9 &&
      this.tryWindup(ctx, p)
    ) {
      return;
    }

    const driftSpeed = WRAITH.drift[this.stage()];
    const ax = (this.pos.x - p.pos.x) / (d || 1);
    const az = (this.pos.z - p.pos.z) / (d || 1);
    let wx = 0;
    let wz = 0;
    if (d < WISP.hover.min) {
      wx = ax;
      wz = az;
    } else if (d > WISP.hover.max) {
      wx = -ax;
      wz = -az;
    } else {
      const radial = clamp((WISP.hover.ideal - d) / 1.5, -1, 1) * 0.6;
      wx = ax * radial + -az * this.orbitDir * (WISP.hover.orbit / driftSpeed);
      wz = az * radial + ax * this.orbitDir * (WISP.hover.orbit / driftSpeed);
    }
    const len = Math.hypot(wx, wz);
    if (len < 1e-6) return;
    const speed = d < WISP.hover.min || d > WISP.hover.max ? driftSpeed : Math.min(driftSpeed, driftSpeed * len);
    if (!this.drift(ctx, Math.atan2(wx, wz), speed)) this.orbitDir = this.orbitDir === 1 ? -1 : 1;
  }

  private drift(ctx: SimContext, yaw: number, speed: number): boolean {
    const step = speed * ctx.dt;
    for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.57, -1.57, 2.2, -2.2]) {
      const f = forwardFromYaw(yaw + off * this.orbitDir);
      const q = ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step);
      if (!q) continue;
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
    const { len, yaw, end } = plan;
    const dash = len / WISP.charge.speed;
    const dangerStart = Math.max(WISP.charge.windup + dash + WISP.charge.plantTicks * TICK, WISP.charge.minWarning);
    const contact = ctx.time + dangerStart;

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

  private planCharge(ctx: SimContext, aim: Vec3): { len: number; yaw: number; end: Vec3 } | null {
    const len = distXZ(this.pos, aim) - WISP.charge.short;
    if (len < WISP.charge.minLen || len > WISP.charge.maxLen) return null;
    const yaw = yawToward(this.pos, aim);
    const end = chargeIsClear(ctx, this.host, this.pos, yaw, len);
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
      awareness: this.awareness(),
      hidden: false,
      aim: null,
      targetId: null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(this.seq === 'windup' ? { telegraph: 'rush' as const, telegraphCommitted: true } : {}),
    };
  }
}

export const isWraith = (a: Actor): a is WraithActor => a instanceof WraithActor;
export const createWraith = (spawn: EnemySpawn, level: Level, deps?: EnemyDeps): EnemyActor => new WraithActor(spawn, level, deps);
