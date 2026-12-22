// THE SORCERER's numbers and spells: a small FAN of fire bolts and a small closing RING, both lesser forms of the Dragon
// Empress's. Written from the contract's text (groundTell / fireZone) and the shared fire field; nothing of hers is used.
// Where his fire may lie is decided here (`patchAllowed`), so a level author cannot make it unfair by placement alone.
import type { Actor, Level, ProjectileLike, SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { nextTellId } from '../boss/groundTells';
import { solveShot } from '../archer';
import { hazardAt } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { fireReachFrom } from '../shared/firepath';
import { hostileTo } from '../shared/hitbox';
import { FIRE, MOVE } from '../shared/tuning';

/** His numbers (the Mechanics Lead's frame, 2026-12-22; details proposed by this module until measured). */
export const SORCERER = {
  hp: 32, // a red ninja has 40: one full three-swipe combo (34) or four shurikens (8 each)
  // --- on the ground ---
  keepMin: 8, // m he keeps from the player …
  keepMax: 14,
  castRange: 16, // … and the farthest he casts from
  walkSpeed: 2.2,
  moveSpeed: 5.5, // keeping his distance: slower than the player's run (8.5), so a runner catches him
  // --- the loop: rise → charge → cast and drop → cool → rest ---
  height: 2.5, // m his feet hover at (the Empress's)
  minHeight: 1.5, // a ceiling lower than this over him: he does not cast there
  rise: 0.4,
  charge: 1.2, // the tell, as long as hers
  cool: 2.0, // s on the ground, from the landing: THE OPENING
  stun: 1.0, // s more, before the cooling, when a hit knocked him out of the air
  rest: 1.5, // s after the cooling before he may rise again (× his own variance); he only walks through it
  // --- spells ---
  fan: { bolts: 3, spreadDeg: 40, speed: 14, gravity: 9, radius: 0.25, life: 2.2, damage: 1 },
  ring: { outer: 2.2, closeTime: 0.5, thickness: 0.8, damage: 1, knockback: 2 }, // 2.2 m: left within the 1.2 s charge at the slowest gait (sneaking in dense growth, 2.0 m/s)
  patch: { radius: 0.75, burn: 2.5, grace: 0.5, hurtHeight: 0.6 },
  // --- fairness ---
  shotSpacing: 0.8, // s between his fire's arrival and a squad-mate's shot (the squad's shot book)
  viewHalfDeg: 45, // the fan starts only inside this half-angle of the player's camera
  shrineClear: 3, // m from a shrine to the edge of his burning ground
  passWidth: 1.5, // m of open ground that must stay beside a patch
} as const;

export type Spell = 'fan' | 'ring';
const deg = (d: number) => (d * Math.PI) / 180;
/** A feet centre this far past the flame still counts as touched: published in the ring's half-width. */
const FEET_REACH = 0.3;
export const RING_HALF = SORCERER.ring.thickness / 2 + FEET_REACH;
const BOLT = { speed: SORCERER.fan.speed, gravity: SORCERER.fan.gravity, flatTime: 0, life: SORCERER.fan.life };
/** Where the bolts leave him: his raised palm, above the feet. */
export const PALM = 1.3;

// ---------------------------------------------------------------- where fire may lie
const wet = (ctx: SimContext, p: Vec3): boolean => {
  const w = ctx.physics.waterAt(p.x, p.z);
  if (w && w.depth > FIRE.waterDepth) return true;
  return ctx.physics.inZone({ min: { x: p.x - 0.1, y: p.y - 0.1, z: p.z - 0.1 }, max: { x: p.x + 0.1, y: p.y + 0.1, z: p.z + 0.1 } }, 'deepWater');
};
/** Is `p` inside a hunt's lantern glade (grown by `margin`)? */
export function inGlade(level: Level, p: Vec3, margin = 0): boolean {
  for (const h of level.hunts ?? []) for (const g of h.glades ?? []) if (distXZ(p, g.pos) <= g.radius + margin) return true;
  return false;
}
/** Is `p` within `r` m of a resume shrine (the archers' height band `dy`)? */
export function nearShrine(level: Level, p: Vec3, r: number, dy = Infinity): boolean {
  for (const c of level.checkpoints ?? []) if (c.shrine && distXZ(p, c.pos) <= r && Math.abs(p.y - c.pos.y) <= dy) return true;
  return false;
}
/** The bare terrain under `feet`, or null when he stands on a solid (a deck, a roof, a crate): low fire lies on terrain. */
export function terrainUnder(physics: PhysicsWorld, feet: Vec3): Vec3 | null {
  const g = physics.groundHeight(feet.x, feet.z, feet.y + 0.3);
  const t = physics.terrainHeight(feet.x, feet.z);
  return g.solid === null && Math.abs(g.y - t) < 0.05 ? { x: feet.x, y: t, z: feet.z } : null;
}

const RAYS = 24;
/**
 * Does a patch at `c` leave a way past? The ground just round it is sampled as a circle of bearings a body can stand on.
 * If the open bearings form ONE arc (or the whole circle), every two points beside the patch stay joined round it. Two or
 * more arcs mean it may stand across a way: then the shared fire-path flood must join them with a lane of
 * SORCERER.passWidth, or the patch is not lit.
 */
export function leavesWay(ctx: SimContext, c: Vec3, radius: number): boolean {
  const fire = fireField(ctx.physics);
  const body = BODY_SIZE.player.radius;
  const lane = SORCERER.passWidth / 2;
  const at = (i: number, d: number): Vec3 | null => {
    const f = forwardFromYaw((i / RAYS) * Math.PI * 2);
    const x = c.x + f.x * d;
    const z = c.z + f.z * d;
    const y = ctx.physics.groundHeight(x, z, c.y + MOVE.stepHeight + 0.6).y;
    const p = { x, y, z };
    if (Math.abs(y - c.y) > 1.2 || hazardAt(ctx.physics, p) || fire.burns(ctx, p, 'player')) return null;
    return ctx.physics.isFree({ min: { x: x - body, y: y + MOVE.stepHeight, z: z - body }, max: { x: x + body, y: y + 1.6, z: z + body } }) ? p : null;
  };
  // (a bearing is open when the whole lane beside the patch is: its inner edge, its middle and its outer edge)
  const open = Array.from({ length: RAYS }, (_, i) => [body, lane, 2 * lane - body].every((d) => at(i, radius + d) !== null));
  const starts: number[] = [];
  for (let i = 0; i < RAYS; i++) if (open[i] && !open[(i + RAYS - 1) % RAYS]) starts.push(i);
  if (starts.length <= 1) return open.some(Boolean);
  // the middle of each arc, clear of the candidate by the lane's half-width
  const sides = starts.map((s) => {
    let n = 0;
    while (open[(s + n) % RAYS]) n++;
    return at((s + Math.floor((n - 1) / 2)) % RAYS, radius + lane + 0.05);
  });
  if (sides.some((p) => p === null)) return false;
  const span = radius + 5;
  const flood = fireReachFrom(ctx, sides[0]!, { rect: { x0: c.x - span, z0: c.z - span, x1: c.x + span, z1: c.z + span }, candidate: { pos: c, radius }, halfWidth: lane });
  return sides.slice(1).every((p) => flood.reaches(p!));
}

/** May his burning ground be lit at `at`? Terrain only (never a deck), dry, no hazard, clear of shrines and glades, a way left. */
export function patchAllowed(ctx: SimContext, at: Vec3): Vec3 | null {
  const r = SORCERER.patch.radius;
  const g = terrainUnder(ctx.physics, at);
  if (!g || wet(ctx, g) || hazardAt(ctx.physics, g)) return null;
  if (nearShrine(ctx.level, g, SORCERER.shrineClear + r) || inGlade(ctx.level, g, r)) return null;
  return leavesWay(ctx, g, r) ? g : null;
}

export interface Ring {
  centre: Vec3;
  tellId: number;
  /** clear distance from the centre along RING_RAYS rays (groundTell.reach) */
  reach: number[];
  litAt: number | null;
  hit: Set<number>;
}
type Bolt = ProjectileLike & { cut?(): void; isStuck?(): boolean };
const RING_RAYS = 48;

/** One sorcerer's fire: what is warned, in the air, closing or burning. He owns it; it outlives a cast, never him. */
export class Fire {
  ring: Ring | null = null;
  private readonly bolts = new Map<number, Bolt>();
  private readonly patches = new Set<number>();

  constructor(private readonly ownerId: number) {}

  /** Bolts still flying, or a ring warned or closing. */
  inAir(): boolean {
    for (const b of this.bolts.values()) if (b.alive() && !b.isStuck?.()) return true;
    return this.ring !== null;
  }
  /** Anything of his that can still act on the world (he does not sleep while it can). */
  live(): boolean {
    return this.inAir() || this.patches.size > 0;
  }

  // ---- the fan
  castFan(ctx: SimContext, from: Vec3, chest: Vec3, deps: EnemyDeps): Bolt[] {
    const F = SORCERER.fan;
    const shot = solveShot(from, chest, BOLT);
    const flat = Math.hypot(shot.dir.x, shot.dir.z);
    const mid = yawOf({ x: shot.dir.x, y: 0, z: shot.dir.z });
    const out: Bolt[] = [];
    for (let i = 0; i < F.bolts; i++) {
      const f = forwardFromYaw(mid + deg(F.spreadDeg) * (i / (F.bolts - 1) - 0.5));
      const b = throwShuriken(ctx, deps.shuriken, {
        kind: 'fireBolt',
        ownerId: this.ownerId,
        faction: 'enemy',
        pos: { ...from },
        vel: { x: f.x * flat * F.speed, y: shot.dir.y * F.speed, z: f.z * flat * F.speed },
        damage: F.damage,
        hitKind: 'enemyFire',
        radius: F.radius,
        gravity: F.gravity,
        flatTime: 0,
        life: F.life,
      }) as Bolt;
      this.bolts.set(b.id, b);
      out.push(b);
    }
    return out;
  }
  /** A projectile came to rest: one of his bolts that met the floor leaves burning ground there (never one that met a body). */
  onImpact(ctx: SimContext, id: number, at: Vec3, onEntity: boolean): void {
    const b = this.bolts.get(id);
    if (!b) return;
    this.bolts.delete(id);
    b.cut?.(); // (a flame does not stay stuck in the ground like an arrow)
    if (onEntity) return;
    const y = ctx.physics.groundHeight(at.x, at.z, at.y + 0.5).y;
    if (Math.abs(at.y - y) <= 1) this.ignite(ctx, { x: at.x, y, z: at.z });
  }

  // ---- the ring
  /** Warn the ring on the ground at `centre`: its place is fixed from here, it lights `warn` s later (light()). */
  warnRing(ctx: SimContext, centre: Vec3, warn: number): void {
    const R = SORCERER.ring;
    const from = { x: centre.x, y: centre.y + 1, z: centre.z };
    const reach: number[] = [];
    for (let i = 0; i < RING_RAYS; i++) {
      const a = (2 * Math.PI * i) / RING_RAYS;
      const x = centre.x + Math.cos(a) * R.outer;
      const z = centre.z + Math.sin(a) * R.outer;
      const h = ctx.physics.raycast(from, { x, y: ctx.physics.terrainHeight(x, z) + 1, z });
      reach.push(h ? h.t * R.outer : R.outer);
    }
    const tellId = nextTellId(ctx, this.ownerId);
    this.ring = { centre: { ...centre }, tellId, reach, litAt: null, hit: new Set() };
    ctx.events.emit('groundTell', { ownerId: this.ownerId, kind: 'fireRing', a: { ...centre }, radius: R.outer, halfWidth: RING_HALF, reach, duration: warn + R.closeTime, dangerStart: warn, hurtHeight: SORCERER.patch.hurtHeight, startTime: ctx.time, tellId, litEvent: true });
  }
  light(ctx: SimContext): void {
    if (!this.ring || this.ring.litAt !== null) return;
    this.ring.litAt = ctx.time;
    ctx.events.emit('groundTellLit', { ownerId: this.ownerId, tellId: this.ring.tellId });
  }
  /** Drop the ring: a warning is cancelled, a lit one ended (each tell is settled exactly once). */
  dropRing(ctx: SimContext): void {
    const r = this.ring;
    if (!r) return;
    this.ring = null;
    ctx.events.emit(r.litAt === null ? 'groundTellCancel' : 'groundTellEnd', { ownerId: this.ownerId, tellId: r.tellId });
  }
  /** The flame's radius now (its full size while it is only a warning). */
  ringRadius(now: number): number {
    if (!this.ring) return 0;
    const t = this.ring.litAt === null ? 0 : now - this.ring.litAt;
    return Math.max(0, SORCERER.ring.outer * (1 - t / SORCERER.ring.closeTime));
  }
  private reachAt(r: Ring, p: Vec3): number {
    const n = r.reach.length;
    const f = (((Math.atan2(p.z - r.centre.z, p.x - r.centre.x) / (2 * Math.PI)) * n) + n) % n;
    const i = Math.floor(f) % n;
    return Math.min(r.reach[i], r.reach[(i + 1) % n]);
  }
  private stepRing(ctx: SimContext): void {
    const r = this.ring;
    if (!r || r.litAt === null) return;
    const now = this.ringRadius(ctx.time);
    for (const a of ctx.actors.filter(hostileTo('enemy'))) {
      if (r.hit.has(a.id) || !this.feetTouch(ctx, r, a, now)) continue;
      r.hit.add(a.id);
      deliverHit(ctx, a, makeHit({ id: this.ownerId, pos: r.centre }, a, { kind: 'enemyFire', damage: SORCERER.ring.damage, knockback: SORCERER.ring.knockback, from: r.centre }));
      if (this.ring !== r) return; // (his death stands everything down)
    }
    if (ctx.time + 1e-9 >= r.litAt + SORCERER.ring.closeTime) {
      this.dropRing(ctx);
      this.ignite(ctx, r.centre);
    }
  }
  /** The centre of his feet inside the published band, inside its reach, and low: a jump clears it. */
  private feetTouch(ctx: SimContext, r: Ring, a: Actor, now: number): boolean {
    const d = distXZ(a.pos, r.centre);
    if (Math.abs(d - now) > RING_HALF || d > this.reachAt(r, a.pos) + 1e-6 || wet(ctx, a.pos)) return false;
    const t = ctx.physics.terrainHeight(a.pos.x, a.pos.z);
    return a.pos.y - t <= SORCERER.patch.hurtHeight + 1e-6 && t >= r.centre.y - FIRE.below && t <= r.centre.y + FIRE.height;
  }

  // ---- burning ground
  /** (set by his owner) holds a burn tick back while a squad-mate's blow is about to land */
  admit: (ctx: SimContext, victim: Actor) => boolean = () => true;
  private ignite(ctx: SimContext, at: Vec3): void {
    const P = SORCERER.patch;
    const g = patchAllowed(ctx, at);
    if (!g) return;
    const id = fireField(ctx.physics).ignite(ctx, { ownerId: this.ownerId, faction: 'enemy', pos: g, radius: P.radius, duration: P.burn, hitKind: 'enemyFire', grace: P.grace, hurtHeight: P.hurtHeight, wallBlocks: true, admit: (c, v) => this.admit(c, v) });
    if (id !== null) this.patches.add(id);
  }
  onZoneEnd(id: number): void {
    this.patches.delete(id);
  }

  /** Every step, alive or dead: the ring closes, the ground burns. */
  update(ctx: SimContext): void {
    for (const [id, b] of this.bolts) if (!b.alive()) this.bolts.delete(id);
    this.stepRing(ctx);
    if (this.patches.size) fireField(ctx.physics).update(ctx);
  }
  cutBolts(): void {
    for (const b of this.bolts.values()) if (b.alive()) b.cut?.();
    this.bolts.clear();
  }
  /** Everything of his out at once (he is removed, or the player fell). */
  clear(ctx: SimContext): void {
    this.dropRing(ctx);
    this.cutBolts();
    for (const id of [...this.patches]) fireField(ctx.physics).quench(ctx, id);
    this.patches.clear();
  }
}
