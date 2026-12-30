// Thrown projectile (3D), faction-agnostic: a shuriken (the player's, hitKind 'shuriken'; ninjas reuse it with
// 'enemyShuriken') or an archer's arrow (`spec.kind: 'arrow'`, hitKind 'enemyArrow', own speed / gravity / radius).
// Nothing here switches on the hit kind: it is passed through to deliverHit as given. Owned by combat.
//
// Each step: flat flight for `flatTime`, then gravity; the step's segment is swept and the EARLIEST impact wins —
// a hostile body (segmentBox entry t on its box inflated by the projectile's radius) or a solid / the terrain
// (physics.raycast t). Bodies take the hit through deliverHit (× COMBAT.shurikenSneakMul when a PLAYER shuriken hits an
// enemy that is 'unaware'), knocked back along the flight direction; a body that EVADES it (dodge i-frames) lets it
// fly on through (it never comes back for that body). Solids / terrain catch it: it sticks (view.stuck) for
// COMBAT.shurikenStuckTime.
//
// The end of its life in the air: it is gone — or, with the spec's `drops` flag (the PLAYER's throw), it is SPENT: it can
// hit nobody any more, loses its speed, drops and sticks where it lands, so the player sees where his throw ended.
//
// Stuck view: a stuck shuriken reports vel {0,0,0}; a stuck ARROW reports its flight direction scaled to
// STUCK_DIR_SPEED (1 mm/s) so the renderer can leave it standing in the wall at the angle it hit
// (normalise `vel` when `stuck`; nothing moves at 1 mm/s).
import type { Actor, ProjectileLike, ProjectileView, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { isOpenRail } from '../../core/physics';
import { isStairGuard } from '../shared/targeting';
import { boxCenter, closestPointOnBox, segmentBoxT } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import type { ShurikenFactory, ShurikenSpec } from '../shared/enemy';
import { COMBAT } from '../shared/tuning';
import { bodyless } from './drop';

/** Knockback (m/s) a shuriken gives the body it hits — a nudge, not a launch. */
const SHURIKEN_KNOCKBACK = 2.5;
/** Spin rate of the view (rad/s); arrows do not spin. */
const SPIN_RATE = 30;
/** |vel| of a stuck arrow's view: the flight direction, for the renderer's pose (see the header). */
/** Kinds that tumble in flight (spin) and kinds that stick point-first (the view keeps their flight direction). */
const SPINNING = new Set<ProjectileView['kind']>(['shuriken', 'cleaver']);
const POINTED = new Set<ProjectileView['kind']>(['arrow', 'kunai', 'fireBolt']);
export const STUCK_DIR_SPEED = 1e-3;
/** T1.4: a player projectile's launch clearance (m) — see Shuriken.origin. */
export const LAUNCH_CLEAR_M = 0.6;
/** A9: rays of a Fire burst's clipped reach (projectileImpact.reach). */
export const BURST_RAYS = 32;
/** A SPENT shuriken (`drops`): the drag on its horizontal speed (1/s), its fall (m/s²), and the longest it falls (s) before
 *  it is removed anyway (a safety net: over a bottomless drop). */
const SPENT_DRAG = 10;
const SPENT_GRAVITY = 40;
const SPENT_FALL_MAX = 1.6;
/** Life comparisons tolerate float accumulation (a 1.6 s arrow flies exactly 96 steps, never a 97th). */
const LIFE_EPS = 1e-9;

/** No body's box reaches farther than this (m, along x or z) from its `pos`: whoever is farther than this and the projectile's radius
 *  from a step's way cannot be hit in it, and is asked nothing else. Today's farthest is an archer who leans out over her cover, 1.95
 *  (ARCHER_AI.lean.reach + 0.35); standing, the old Shogun's 0.85. The box of a buried wraith, or of one who has left, is nowhere: no
 *  projectile gets there, wherever `pos` is. A body that reaches farther needs a bigger number here (starReach.test.ts measures them). */
export const BODY_REACH = 4;

/** A shuriken that the player's sword can cut out of the air (see playerCombat.ts `cutShurikens`). */
export interface Cuttable extends ProjectileLike {
  /** Destroy it now (cut by a sword). No event — the cutter emits `deflect`. */
  cut(): void;
  /** Collision radius (m): the sword's swept cut test uses it too. */
  readonly radius: number;
  /**
   * What it is about to fly on its next update, without moving it: from `from`, the delta `d` (this step's gravity and
   * remaining life included — the SAME `flightStep` the update uses), and `tMax` ≤ 1, the fraction of `d` it can
   * actually reach: its first impact (a solid / the terrain, or the earliest hostile body it would hit — cover,
   * faction, owner and passed bodies respected). A sword only intercepts it before that point. Null: it will not fly.
   */
  flightPreview(ctx: SimContext): { from: Vec3; d: Vec3; tMax: number } | null;
}

export const isCuttable = (p: ProjectileLike): p is Cuttable => {
  const c = p as Partial<Cuttable>;
  return typeof c.cut === 'function' && typeof c.flightPreview === 'function' && typeof c.radius === 'number' && Number.isFinite(c.radius) && c.radius > 0;
};

export class Shuriken implements Cuttable {
  readonly id: number;
  readonly pos: Vec3;
  readonly vel: Vec3;
  private age = 0;
  private live = true;
  private stuck = false;
  private stuckLeft = 0;
  private spin = 0;
  private readonly gravity: number;
  private readonly flatTime: number;
  private readonly life: number;
  readonly radius: number;
  /** Any ProjectileView kind (shuriken, kunai, arrow, cleaver, fireBolt, …): the thrower passes the kind, its radius and
   *  hit kind; the flight rules (dodgeable, cuttable, sticks in solids) are the same for all. */
  readonly kind: ProjectileView['kind'];
  /** Bodies that evaded it (i-frames): it passes through them for the rest of its flight. */
  private readonly passed = new Set<number>();
  /** The bodies this projectile has passed through (they evaded it). */
  passedIds(): ReadonlySet<number> {
    return this.passed;
  }
  /** T1.4: where it was launched and its launch direction — a PLAYER projectile does not contact a body whose centre is
   *  behind the launch plane during its first LAUNCH_CLEAR_M of travel (an enemy hugging the thrower's back). */
  private readonly origin: Vec3;
  private readonly dir0: Vec3;
  /** Flight direction at the moment it stuck (arrow view). */
  private stuckDir: Vec3 = { x: 0, y: 0, z: 1 };
  /** A9: a Fire bolt's level (1–3) and burst radius, from its spec (ProjectileView.level; the burst's impact fields). */
  private readonly level?: number;
  private readonly burstRadius?: number;
  /** At the end of its life it drops to the ground instead of vanishing (see the header). */
  private readonly drops: boolean;
  /** Seconds a SPENT projectile may still fall; null while it can hit. */
  private spentLeft: number | null = null;

  constructor(
    id: number,
    readonly spec: ShurikenSpec,
    /** V3 Ink Fire: a BURSTING projectile — on its first body, solid or the ground, or at the end of its life, it calls
     *  this instead of hitting / sticking (the burst does the damage); then it is gone. */
    private readonly burst?: (ctx: SimContext, at: Vec3, contact?: Actor) => 'ok' | 'evaded' | 'refused' | void,
  ) {
    this.id = id;
    this.pos = { ...spec.pos };
    this.vel = { ...spec.vel };
    this.origin = { ...spec.pos };
    const sp0 = Math.hypot(spec.vel.x, spec.vel.y, spec.vel.z) || 1;
    this.dir0 = { x: spec.vel.x / sp0, y: spec.vel.y / sp0, z: spec.vel.z / sp0 };
    this.gravity = spec.gravity ?? COMBAT.shurikenGravity;
    this.flatTime = spec.flatTime ?? COMBAT.shurikenFlatTime;
    this.life = spec.life ?? COMBAT.shurikenLife;
    this.radius = spec.radius ?? COMBAT.shurikenRadius;
    // (typed through ProjectileView: shared's ShurikenSpec.kind may widen to every contract kind without touching this)
    this.kind = ((spec as { kind?: ProjectileView['kind'] }).kind ?? 'shuriken') as ProjectileView['kind'];
    const x = spec as { level?: number; burstRadius?: number; drops?: boolean };
    this.level = x.level;
    this.burstRadius = x.burstRadius;
    this.drops = x.drops ?? false;
  }

  /**
   * A9: what a BURST's projectileImpact adds for VFX (proposed fields): the bolt's `level`, the burst `radius` and its
   * clipped `reach` — the clear distance from the burst point along BURST_RAYS rays (ray i toward
   * (cos 2πi/N, 0, sin 2πi/N), the groundTell.reach convention), ≤ radius; nothing for a plain projectile.
   */
  private burstFields(ctx: SimContext, at: Vec3): { level?: number; radius?: number; reach?: number[] } {
    if (!this.burst || this.burstRadius === undefined) return {};
    const r = this.burstRadius;
    const reach: number[] = [];
    for (let i = 0; i < BURST_RAYS; i++) {
      const a = (2 * Math.PI * i) / BURST_RAYS;
      const end = { x: at.x + Math.cos(a) * r, y: at.y, z: at.z + Math.sin(a) * r };
      const h = ctx.physics.raycast(at, end, this.railSkip());
      reach.push(h ? h.t * r : r);
    }
    return { level: this.level ?? 1, radius: r, reach };
  }

  /** Player shurikens and archer arrows pass open rails both ways (Rule A); enemy stars left for follow-up. */
  private railSkip() { return this.kind === 'arrow' || this.spec.faction === 'player' ? isOpenRail : isStairGuard; }

  alive(): boolean {
    return this.live;
  }
  isStuck(): boolean {
    return this.stuck;
  }
  cut(): void {
    this.live = false;
  }

  /**
   * The coming step's flight, without mutating anything: the step length (clipped to the remaining life), the velocity
   * after this step's gravity and the position delta. Null when its life is spent. Shared by update() and the sword's
   * cut preview so the two can never diverge. Note: playerCombat.ts `flightReaches` mirrors these steps, and
   * shurikenrange.test.ts's `hit === !lockOutOfReach` row holds both together if flight rules ever change.
   */
  flightStep(stepDt: number): { dt: number; vel: Vec3; d: Vec3 } | null {
    if (this.spentLeft !== null) {
      // (integrated exactly, so the drop is the same at any step length)
      const dt = Math.min(stepDt, this.spentLeft);
      const keep = Math.exp(-SPENT_DRAG * dt);
      const run = (1 - keep) / SPENT_DRAG;
      const vel = { x: this.vel.x * keep, y: this.vel.y - SPENT_GRAVITY * dt, z: this.vel.z * keep };
      return { dt, vel, d: { x: this.vel.x * run, y: this.vel.y * dt - 0.5 * SPENT_GRAVITY * dt * dt, z: this.vel.z * run } };
    }
    const dt = Math.min(stepDt, Math.max(0, this.life - this.age));
    if (dt <= LIFE_EPS) return null;
    // gravity only over the part of the step past flatTime (onset inside a step: hit-stop / fractional dt); semi-implicit
    // over that falling part. Sub-nanosecond splits snap to a whole step (a 60 Hz trajectory is bit-identical to before)
    let fallingDt = Math.min(dt, Math.max(0, this.age + dt - this.flatTime));
    if (fallingDt < LIFE_EPS) fallingDt = 0;
    else if (dt - fallingDt < LIFE_EPS) fallingDt = dt;
    const vy = this.vel.y - this.gravity * fallingDt;
    const vel = { x: this.vel.x, y: vy, z: this.vel.z };
    const dy = fallingDt === dt ? vy * dt : this.vel.y * (dt - fallingDt) + vy * fallingDt;
    return { dt, vel, d: { x: vel.x * dt, y: dy, z: vel.z * dt } };
  }

  flightPreview(ctx: SimContext): { from: Vec3; d: Vec3; tMax: number } | null {
    if (!this.live || this.stuck) return null;
    const f = this.flightStep(ctx.dt);
    if (!f) return null;
    const end = { x: this.pos.x + f.d.x, y: this.pos.y + f.d.y, z: this.pos.z + f.d.z };
    const wall = ctx.physics.raycast(this.pos, end, this.railSkip());
    let tMax = wall ? wall.t : 1;
    const body = this.earliestBody(ctx, f.d, tMax);
    if (body) tMax = Math.min(tMax, body.t);
    return { from: { ...this.pos }, d: f.d, tMax };
  }

  update(ctx: SimContext): void {
    if (!this.live || ctx.dt <= 0) return; // a zero-length step (full pause) changes nothing — it must not read as expiry
    if (this.stuck) {
      this.stuckLeft -= ctx.dt;
      if (this.stuckLeft <= 0) this.live = false;
      return;
    }
    const f = this.flightStep(ctx.dt);
    if (!f) {
      this.live = false; // its life is spent (no extra step from float accumulation)
      return;
    }
    const dt = f.dt;
    this.age += dt;
    this.vel.x = f.vel.x;
    this.vel.y = f.vel.y;
    this.vel.z = f.vel.z;
    const d = f.d;
    const next = { x: this.pos.x + d.x, y: this.pos.y + d.y, z: this.pos.z + d.z };
    const wall = ctx.physics.raycast(this.pos, next, this.railSkip());
    // the earliest body contact; a body that evades it (i-frames) is passed and the sweep resolves again without it
    for (;;) {
      const contact = this.earliestBody(ctx, d, wall ? wall.t : Infinity);
      if (!contact) break;
      const { target, t } = contact;
      const at = { x: this.pos.x + d.x * t, y: this.pos.y + d.y * t, z: this.pos.z + d.z * t };
      if (this.burst) {
        // the contacted body takes its hit first: dodged → fly on through it; refused → cut (the burst code emits the
        // deflect), no burst; else the burst hits the others
        const r = this.burst(ctx, at, target);
        if (r === 'evaded') {
          this.passed.add(target.id);
          continue;
        }
        this.pos.x = at.x;
        this.pos.y = at.y;
        this.pos.z = at.z;
        this.live = false;
        if (r !== 'refused') {
          const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
          ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: true, ...this.burstFields(ctx, at) } as never);
        }
        return;
      }
      if (this.spec.harms && !this.spec.harms(target)) {
        const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
        Object.assign(this.pos, at);
        this.live = false;
        ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: true, harmless: true });
        return;
      }
      const sneak = this.spec.faction === 'player' && target.awareness() === 'unaware' ? COMBAT.shurikenSneakMul : 1;
      const hit = makeHit({ id: this.spec.ownerId, pos: this.pos }, target, {
        kind: this.spec.hitKind,
        damage: this.spec.damage * sneak,
        knockback: SHURIKEN_KNOCKBACK,
        from: this.pos,
        pos: at,
        lift: 0.2,
        ...(this.spec.poiseDamage !== undefined ? { poiseDamage: this.spec.poiseDamage } : {}),
        ...((this.spec as { heavy?: boolean }).heavy ? { heavy: true } : {}),
      });
      hit.sourceId = this.id; // (every projectile — the player's and the enemies' — names itself: its `throw` event's id)
      hit.thrownFrom = { ...this.origin };
      // knocked back along the flight direction (horizontal), not away from where it was thrown
      const hl = Math.hypot(this.vel.x, this.vel.z);
      if (hl > 1e-6) hit.knockback = { x: (this.vel.x / hl) * SHURIKEN_KNOCKBACK, y: SHURIKEN_KNOCKBACK * 0.2, z: (this.vel.z / hl) * SHURIKEN_KNOCKBACK };
      const res = deliverHit(ctx, target, hit);
      if (res.evaded) {
        this.passed.add(target.id); // dodged: fly on through this body
        continue;
      }
      const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: true });
      this.pos.x = at.x;
      this.pos.y = at.y;
      this.pos.z = at.z;
      this.live = false;
      return;
    }
    if (wall && this.burst) {
      // (backed off the surface along its normal: the burst's sight lines start in the open)
      const at = { x: wall.point.x + wall.normal.x * 0.05, y: wall.point.y + wall.normal.y * 0.05, z: wall.point.z + wall.normal.z * 0.05 };
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { ...wall.normal }, onEntity: false, ...this.burstFields(ctx, at) } as never);
      this.pos.x = at.x;
      this.pos.y = at.y;
      this.pos.z = at.z;
      this.live = false;
      this.burst(ctx, at);
      return;
    }
    if (wall) {
      const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
      this.stuckDir = { x: this.vel.x / sp, y: this.vel.y / sp, z: this.vel.z / sp };
      this.pos.x = wall.point.x;
      this.pos.y = wall.point.y;
      this.pos.z = wall.point.z;
      this.stuck = true;
      this.stuckLeft = COMBAT.shurikenStuckTime;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: { ...this.pos }, normal: { ...wall.normal }, onEntity: false });
      return;
    }
    this.pos.x = next.x;
    this.pos.y = next.y;
    this.pos.z = next.z;
    if (SPINNING.has(this.kind)) this.spin += SPIN_RATE * dt;
    if (this.spentLeft !== null) {
      this.spentLeft -= dt;
      if (this.spentLeft <= LIFE_EPS) this.live = false;
      return;
    }
    if (this.age >= this.life - LIFE_EPS) {
      if (this.drops) {
        // (thrown high it still rises for a moment: that time is not falling, else a 45° throw would vanish in the air)
        this.spentLeft = SPENT_FALL_MAX + Math.max(0, this.vel.y) / SPENT_GRAVITY;
        return;
      }
      this.live = false;
      if (this.burst) {
        // at the end of its range: an AIR burst — the same presentation as every other burst (one projectileImpact,
        // no surface: onEntity false, normal = against the flight direction), then the damage query at that origin
        const at = { ...this.pos };
        const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z) || 1;
        ctx.events.emit('projectileImpact', { projectileId: this.id, pos: { ...at }, normal: { x: -this.vel.x / sp, y: -this.vel.y / sp, z: -this.vel.z / sp }, onEntity: false, ...this.burstFields(ctx, at) } as never);
        this.burst(ctx, at);
      }
    }
  }

  /** Earliest hostile body contact on this step's segment `d` before `limit` (the solid's t), or null. */
  private earliestBody(ctx: SimContext, d: Vec3, limit: number): { target: Actor; t: number } | null {
    if (this.spentLeft !== null) return null; // spent: it hits nobody
    let bestT = limit;
    let target: Actor | null = null;
    const room = BODY_REACH + this.radius;
    const x0 = Math.min(this.pos.x, this.pos.x + d.x) - room;
    const x1 = Math.max(this.pos.x, this.pos.x + d.x) + room;
    const z0 = Math.min(this.pos.z, this.pos.z + d.z) - room;
    const z1 = Math.max(this.pos.z, this.pos.z + d.z) + room;
    for (const a of ctx.actors) {
      // (the distance first: nearly everybody on the map is far away, and view() and bounds() build objects)
      const p = a.pos;
      if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
      if (!a.alive() || a.faction === this.spec.faction || a.id === this.spec.ownerId || this.passed.has(a.id) || ((this.burst || (this.kind === 'shuriken' && this.spec.faction === 'player')) && bodyless(a))) continue;
      const body = a.bounds();
      if (this.spec.faction === 'player' && Math.hypot(this.pos.x - this.origin.x, this.pos.y - this.origin.y, this.pos.z - this.origin.z) < LAUNCH_CLEAR_M) {
        const c = boxCenter(body);
        if ((c.x - this.origin.x) * this.dir0.x + (c.y - this.origin.y) * this.dir0.y + (c.z - this.origin.z) * this.dir0.z <= 0) continue;
      }
      const ht = segmentBoxT(this.pos, d, body, this.radius);
      if (ht < 0 || ht >= bestT) continue;
      // the inflated box reaches out by the projectile's radius; thin cover can sit inside that margin, so the contact
      // only counts when the entry point actually sees the body (no damage through a wall the body leans on). When it
      // does not, the same segment may still cross the exposed REAL body further on: fall back to the uninflated box
      // (the solid raycast t still competes, so cover in front of that direct hit wins)
      const entry = { x: this.pos.x + d.x * ht, y: this.pos.y + d.y * ht, z: this.pos.z + d.z * ht };
      let t = ht;
      if (!ctx.physics.lineOfSight(entry, closestPointOnBox(body, entry), this.railSkip())) {
        const direct = segmentBoxT(this.pos, d, body);
        if (direct < 0 || direct >= bestT) continue;
        t = direct;
      }
      bestT = t;
      target = a;
    }
    return target ? { target, t: bestT } : null;
  }

  view(): ProjectileView {
    const vel = !this.stuck
      ? { ...this.vel }
      : POINTED.has(this.kind)
        ? { x: this.stuckDir.x * STUCK_DIR_SPEED, y: this.stuckDir.y * STUCK_DIR_SPEED, z: this.stuckDir.z * STUCK_DIR_SPEED }
        : { x: 0, y: 0, z: 0 };
    const v = { id: this.id, kind: this.kind, owner: this.spec.faction, pos: { ...this.pos }, vel, spin: this.spin, stuck: this.stuck, ...(this.level !== undefined ? { level: this.level } : {}) } as ProjectileView;
    // ProjectileView.lifeLeft: the seconds until it expires if it hits nothing (its launch's own life minus the time it has
    // flown; 0 at expiry) — renderers limit landing tells to speed × lifeLeft. Absent once it is stuck.
    if (!this.stuck) v.lifeLeft = this.spentLeft !== null ? 0 : Math.max(0, this.life - this.age);
    return v;
  }
}

/** Registry-less factory (tests, or any caller that does not need cutting). Use CombatKit.shuriken in the game. */
export const createShuriken: ShurikenFactory = (ctx, spec) => new Shuriken(ctx.nextId(), spec);
