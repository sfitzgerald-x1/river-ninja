// Squad coordination for enemy ninjas: one Squad per groupId PER SIMULATION.
// Squads are looked up through the simulation's PhysicsWorld (one per Sim), so two Sims — or two tests — never share
// token state, even when they run the same Level object.
import type { Vec3 } from '../../core/math';
import { angleDiff, forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { BODY_SIZE } from '../../core/contract';
import { bodyBox } from '../../core/physics';
import { NINJA } from '../shared/tuning';
import { groundTop, hazardAt, STEER } from './steer';
import { ringRadius, TACTICS } from './tactics';

/** What a squad needs to know about a member. */
export interface SquadMember {
  readonly id: number;
  readonly pos: Vec3;
  alive(): boolean;
}

const TAU = Math.PI * 2;
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export class Squad {
  readonly members = new Map<number, SquadMember>();
  /** Ids holding a melee token (≤ NINJA.meleeTokens). */
  readonly melee = new Set<number>();
  /** Ids holding a throw token (≤ NINJA.throwTokens). */
  readonly throwers = new Set<number>();
  /** Id climbing toward the player (at most NINJA_AI-wide one per squad: the third token type). */
  readonly climbers = new Set<number>();
  /** Ids currently circling the player on the ring. */
  readonly ringers = new Set<number>();
  /** Last ring slot handed to each ringer (debug draw, tests). */
  readonly slots = new Map<number, Vec3>();

  constructor(readonly groupId: number) {}

  join(m: SquadMember): void {
    this.members.set(m.id, m);
  }

  private prune(set: Set<number>): void {
    for (const id of set) if (!this.members.get(id)?.alive()) set.delete(id);
  }

  /** Take (or keep) a melee token. Tokens are mutually exclusive: taking one gives up the caller's throw token. */
  requestMelee(id: number): boolean {
    if (this.melee.has(id)) return true;
    this.prune(this.melee);
    if (this.melee.size >= NINJA.meleeTokens) return false;
    this.throwers.delete(id);
    this.climbers.delete(id);
    this.melee.add(id);
    this.assignedAt = NaN; // the attackers changed: re-spread the ring at the next call
    this.leaveRing(id);
    return true;
  }

  /** Take (or keep) a throw token. Tokens are mutually exclusive: taking one gives up the caller's melee token. */
  requestThrow(id: number): boolean {
    if (this.throwers.has(id)) return true;
    this.prune(this.throwers);
    if (this.throwers.size >= NINJA.throwTokens) return false;
    this.melee.delete(id);
    this.climbers.delete(id);
    this.throwers.add(id);
    this.leaveRing(id);
    return true;
  }

  /** Take (or keep) the squad's single climb token. Exclusive with the attack tokens. */
  requestClimb(id: number): boolean {
    if (this.climbers.has(id)) return true;
    this.prune(this.climbers);
    if (this.climbers.size >= 1) return false;
    this.melee.delete(id);
    this.throwers.delete(id);
    this.climbers.add(id);
    this.leaveRing(id);
    return true;
  }
  releaseClimb(id: number): void {
    this.climbers.delete(id);
  }

  releaseMelee(id: number): void {
    this.melee.delete(id);
    this.assignedAt = NaN;
  }
  releaseThrow(id: number): void {
    this.throwers.delete(id);
  }
  leaveRing(id: number): void {
    this.ringers.delete(id);
    this.slots.delete(id);
    this.held.delete(id);
  }
  /** Drop every token / slot `id` holds. */
  release(id: number): void {
    this.releaseMelee(id);
    this.releaseThrow(id);
    this.releaseClimb(id);
    this.leaveRing(id);
  }

  /** Freshest player position any member perceived or shouted (the ring centre), its observation time and source rank. */
  center: Vec3 | null = null;
  centerTime = -Infinity;
  centerRank = -1;
  private assignedAt = NaN;

  /**
   * A member shares a player position OBSERVED at sim time `time` by a source of rank `rank` (enemies/ninja.ts KNOW:
   * sight > hearing > hit estimate > relayed). Older observations are rejected; at equal time a lower rank is too.
   */
  share(pos: Vec3, time: number, rank = 0): void {
    if (time < this.centerTime || (time === this.centerTime && rank < this.centerRank)) return;
    if (this.center && (this.center.x !== pos.x || this.center.y !== pos.y || this.center.z !== pos.z)) this.assignedAt = NaN; // re-spread on the next call
    this.center = { ...pos };
    this.centerTime = time;
    this.centerRank = rank;
  }

  /**
   * Ring slot for member `id` at sim time `time` (null while the squad shares no player position). All ringers are
   * spread evenly round ONE centre — the squad's freshest shared position — at NINJA.ringRadius, leaving a gap where the
   * first melee attacker stands, ordered by current bearing so nobody crosses the circle. Slots are assigned once per
   * step for everyone (and again when a ringer joins mid-step: a membership change).
   */
  ringSlot(id: number, time: number, phys: PhysicsWorld | null = null): Vec3 | null {
    if (!this.center) return null;
    const joined = !this.ringers.has(id);
    this.ringers.add(id);
    if (joined || this.assignedAt !== time) this.assign(time, phys);
    return this.slots.get(id) ?? null;
  }

  /** Per ringer: the bearing (around the centre) and ring it holds, kept while it stays feasible and separated (S34). */
  private readonly held = new Map<number, { yaw: number; outer: boolean }>();

  /**
   * Ring assignment (TACTICS.exposure). STABLE (S34): a ringer keeps its previous bearing while that bearing is still
   * ≥ ringMinSepDeg from both ACTUAL attackers and from the ringers already placed, and its slot still validates; only
   * invalid slots are repaired. A repair takes, from a bounded set of candidate bearings (every ringBearingStepDeg),
   * the clear, feasible one closest to the ringer's current bearing — inner ring first, else the outer ring
   * (ringRadius + outerRingStep). Every destination is validated (support, solids, hazards) and kept ≥ slotMinDist from
   * every other assigned slot (S32); with no valid candidate the ringer keeps its last valid slot (if it still
   * validates and is clear) or holds where it stands — never an unvalidated point.
   */
  private assign(time: number, phys: PhysicsWorld | null = null): void {
    this.assignedAt = time;
    this.prune(this.ringers);
    for (const id of [...this.slots.keys()]) if (!this.ringers.has(id)) this.slots.delete(id);
    for (const id of [...this.held.keys()]) if (!this.ringers.has(id)) this.held.delete(id);
    const center = this.center!;
    const bearing = (p: Vec3) => yawOf({ x: p.x - center.x, y: 0, z: p.z - center.z });
    const atts = [...this.melee].map((m) => this.members.get(m)).filter((m): m is SquadMember => !!m?.alive());
    const ids = [...this.ringers].sort((a, b) => a - b);
    if (ids.length === 0) return;
    const radius = ringRadius();
    const at = (yaw: number, r: number): Vec3 => {
      const f = forwardFromYaw(yaw);
      return { x: center.x + f.x * r, y: center.y, z: center.z + f.z * r };
    };
    if (!TACTICS.exposure) {
      // v2: evenly spread round the centre, leaving a gap where the first melee attacker stands
      const first = this.members.get(ids[0])!;
      const base = atts[0] ? bearing(atts[0].pos) : bearing(first.pos) - Math.PI / (ids.length + 1);
      const rel = (m: number) => ((((bearing(this.members.get(m)!.pos) - base) % TAU) + TAU) % TAU) || TAU;
      const order = ids.sort((a, b) => rel(a) - rel(b) || a - b);
      const placed: Vec3[] = [];
      order.forEach((m, i) => {
        const q = this.feasible(phys, at(base + ((i + 1) * TAU) / (order.length + 1), radius), placed);
        const slot = q ?? this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
      });
      return;
    }
    const sep = (TACTICS.ringMinSepDeg * Math.PI) / 180;
    const attB = atts.map((a) => bearing(a.pos));
    const innerB: number[] = [];
    const outerB: number[] = [];
    const placed: Vec3[] = atts.map((a) => ({ ...a.pos }));
    // inner ring: ≥ ringMinSepDeg from both attackers' bearings (one swipe wedge never catches two); the outer ring is
    // out of reach anyway — it only keeps slotMinDist from the attackers' bodies (in `valid`) and its own spacing
    const clearOf = (y: number, outer: boolean) =>
      (outer || attB.every((b) => Math.abs(angleDiff(y, b)) >= sep - 1e-6)) && (outer ? outerB : innerB).every((b) => Math.abs(angleDiff(y, b)) >= sep - 1e-6);
    const place = (m: number, yaw: number, outer: boolean, slot: Vec3) => {
      (outer ? outerB : innerB).push(yaw);
      placed.push(slot);
      this.slots.set(m, slot);
      this.held.set(m, { yaw, outer });
    };
    const todo: number[] = [];
    // 1. keep: previous bearings that are still clear and feasible
    for (const m of ids) {
      const h = this.held.get(m);
      if (h && clearOf(h.yaw, h.outer)) {
        const q = this.feasible(phys, at(h.yaw, h.outer ? radius + TACTICS.outerRingStep : radius), placed);
        if (q) {
          place(m, h.yaw, h.outer, q);
          continue;
        }
      }
      todo.push(m);
    }
    // 2. repair: the clear, feasible candidate bearing nearest the ringer's current bearing (inner ring first)
    const step = (TACTICS.ringBearingStepDeg * Math.PI) / 180;
    const n = Math.round(TAU / step);
    const base = attB.length ? attB[0] : 0;
    for (const m of todo) {
      // slot identity: repair from the bearing it held (a small move), else from where it stands
      const mine = this.held.get(m)?.yaw ?? bearing(this.members.get(m)!.pos);
      let done = false;
      const cands: number[] = [];
      for (let k = 0; k < n; k++) cands.push(base + k * step);
      cands.sort((a, b) => Math.abs(angleDiff(a, mine)) - Math.abs(angleDiff(b, mine)));
      const near = (y: number) => Math.abs(angleDiff(y, mine)) <= (TACTICS.ringRepairArcDeg * Math.PI) / 180;
      // nearby first (inner, then outer at about the same bearing), only then across the circle: a repair is a short
      // move, not a run round the player (S34)
      for (const [outer, nearOnly] of [[false, true], [true, true], [false, false], [true, false]] as const) {
        for (const y of cands) {
          if (nearOnly && !near(y)) break;
          if (!clearOf(y, outer)) continue;
          const q = this.feasible(phys, at(y, outer ? radius + TACTICS.outerRingStep : radius), placed);
          if (!q) continue;
          place(m, y, outer, q);
          done = true;
          break;
        }
        if (done) break;
      }
      if (!done) {
        // 3. no valid bearing: the last valid slot if it still validates and is clear; else hold where it stands
        const slot = this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
        this.held.delete(m);
      }
    }
  }

  /** Last valid slot (revalidated, clear of the others) or a hold on the member's current footing. */
  private fallback(phys: PhysicsWorld | null, m: number, placed: Vec3[]): Vec3 {
    const last = this.slots.get(m);
    if (last) {
      const q = this.valid(phys, last, placed);
      if (q) return q;
    }
    return { ...this.members.get(m)!.pos };
  }

  /** A standable destination at `q`: support within 1 m of the centre height, body clear of solids and hazards. */
  private valid(phys: PhysicsWorld | null, q: Vec3, placed: Vec3[]): Vec3 | null {
    if (placed.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < TACTICS.slotMinDist && Math.abs(o.y - q.y) < H)) return null;
    if (!phys || !this.center) return q;
    const c = this.center;
    const g = groundTop(phys, q.x, q.z, c.y + 1);
    if (Math.abs(g.y - c.y) > 1) return null;
    const feet = { x: q.x, y: g.y, z: q.z };
    if (!phys.isFree(bodyBox({ pos: { ...feet, y: feet.y + 0.02 }, radius: R, height: H - 0.05 }))) return null;
    if (hazardAt(phys, feet, STEER.hazardMargin)) return null;
    if (placed.some((o) => Math.hypot(o.x - feet.x, o.z - feet.z) < TACTICS.slotMinDist && Math.abs(o.y - feet.y) < H)) return null;
    return feet;
  }

  /**
   * The slot at `p` if valid, else the nearest valid point on the same bearing toward the centre (a bounded inward march
   * down to 1.2 m from it); null when none validates — never an unvalidated point (S32).
   */
  private feasible(phys: PhysicsWorld | null, p: Vec3, placed: Vec3[]): Vec3 | null {
    const c = this.center!;
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    const inner = Math.min(1, 1.2 / Math.max(d, 1e-6));
    for (let k = 0; k <= 16; k++) {
      const f = 1 - (k / 16) * (1 - inner);
      const q = this.valid(phys, { x: c.x + (p.x - c.x) * f, y: c.y, z: c.z + (p.z - c.z) * f }, placed);
      if (q) return q;
    }
    return null;
  }

  // ------------------------------------------------------------ fairness + turtling
  /** Scheduled landing time of each member's slash (wind-up start + NINJA.slashTelegraph). */
  private readonly slashAt = new Map<number, number>();

  /** May `id` start a slash that lands at `landAt`? Not within TACTICS.slashSpacing of another member's slash. */
  canSlash(id: number, landAt: number): boolean {
    for (const [m, t] of this.slashAt) {
      if (m === id || !this.members.get(m)?.alive()) continue;
      if (Math.abs(t - landAt) < TACTICS.slashSpacing) return false;
    }
    return true;
  }
  reserveSlash(id: number, landAt: number): void {
    this.slashAt.set(id, landAt);
  }
  cancelSlash(id: number): void {
    this.slashAt.delete(id);
  }

  /** The first (longest-held) living melee attacker: the pincer's partner. */
  leadAttacker(): SquadMember | null {
    for (const m of this.melee) {
      const a = this.members.get(m);
      if (a?.alive()) return a;
    }
    return null;
  }

  private anchor: Vec3 | null = null;
  private anchorSince = 0;
  private lastHurt = -Infinity;
  private trackedAt = -Infinity;
  /** A member saw the player at `pos` (once per step is enough). */
  trackPlayer(pos: Vec3, time: number): void {
    if (this.trackedAt === time) return;
    const gap = time - this.trackedAt > TACTICS.turtleGap; // a long loss of observation restarts the anchor (S29)
    this.trackedAt = time;
    if (gap || !this.anchor || Math.hypot(pos.x - this.anchor.x, pos.z - this.anchor.z) > TACTICS.turtleRadius) {
      this.anchor = { ...pos };
      this.anchorSince = time;
    }
  }
  /** A member was damaged by the player. */
  noteHurt(time: number): void {
    this.lastHurt = time;
  }
  /** The player has dealt no damage and stayed inside TACTICS.turtleRadius for TACTICS.turtleTime. */
  turtling(time: number): boolean {
    return TACTICS.turtle && !!this.anchor && time - this.trackedAt <= TACTICS.turtleGap && time - this.anchorSince >= TACTICS.turtleTime && time - this.lastHurt >= TACTICS.turtleTime;
  }
}

const registry = new WeakMap<PhysicsWorld, Map<number, Squad>>();

/** The squad for `groupId` in the simulation that owns `world` (created on first use). */
export function squadFor(world: PhysicsWorld, groupId: number): Squad {
  let groups = registry.get(world);
  if (!groups) registry.set(world, (groups = new Map()));
  let s = groups.get(groupId);
  if (!s) groups.set(groupId, (s = new Squad(groupId)));
  return s;
}

/** Every squad of a simulation (debug draw, tests). */
export function squadsOf(world: PhysicsWorld): Squad[] {
  return [...(registry.get(world)?.values() ?? [])];
}
