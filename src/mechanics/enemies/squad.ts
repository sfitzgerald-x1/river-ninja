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

  private assign(time: number, phys: PhysicsWorld | null = null): void {
    this.assignedAt = time;
    this.prune(this.ringers);
    for (const id of this.slots.keys()) if (!this.ringers.has(id)) this.slots.delete(id);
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
      order.forEach((m, i) => this.slots.set(m, this.feasible(phys, at(base + ((i + 1) * TAU) / (order.length + 1), radius))));
      return;
    }
    // EXPOSURE (S28): candidate bearings every ringMinSepDeg from the first attacker; any within ringMinSepDeg of an
    // ACTUAL attacker's bearing is rejected; ringers take the rest in bearing order (so they are ≥ ringMinSepDeg from
    // each other and from both attackers); overflow waits on an outer ring at the bearings farthest from the attackers
    const sep = (TACTICS.ringMinSepDeg * Math.PI) / 180;
    const cap = Math.max(1, Math.floor(360 / TACTICS.ringMinSepDeg));
    const attB = atts.map((a) => bearing(a.pos));
    const base = attB.length ? attB[0] : bearing(this.members.get(ids[0])!.pos);
    const clear = (y: number) => attB.every((b) => Math.abs(angleDiff(y, b)) >= sep - 1e-6);
    const inner: number[] = [];
    for (let k = 0; k < cap; k++) {
      const y = base + (k * TAU) / cap;
      if (clear(y)) inner.push(y);
    }
    const rel = (y: number) => (((y - base) % TAU) + TAU) % TAU;
    inner.sort((a, b) => rel(a) - rel(b));
    const relM = (m: number) => rel(bearing(this.members.get(m)!.pos)) || TAU;
    const order = ids.sort((a, b) => relM(a) - relM(b) || a - b);
    const rest = Math.max(0, order.length - inner.length);
    // outer bearings: evenly spread, rotated to keep the most clearance from the attackers
    const outer: number[] = [];
    if (rest > 0) {
      let bestOff = 0;
      let bestClear = -1;
      for (let o = 0; o < 12; o++) {
        const off = (o * TAU) / (12 * rest);
        let c = Infinity;
        for (let k = 0; k < rest; k++) for (const b of attB) c = Math.min(c, Math.abs(angleDiff(base + off + (k * TAU) / rest, b)));
        if (c > bestClear) {
          bestClear = c;
          bestOff = off;
        }
      }
      for (let k = 0; k < rest; k++) outer.push(base + bestOff + (k * TAU) / rest);
    }
    order.forEach((m, i) => {
      const p = i < inner.length ? at(inner[i], radius) : at(outer[i - inner.length], radius + TACTICS.outerRingStep);
      this.slots.set(m, this.feasible(phys, p));
    });
  }

  /**
   * A slot a body can stand on (S28): floor support within 1 m of the player's perceived height, body clear of solids
   * and hazards; else the nearest valid point toward the centre (bounded march); else the centre-ward end of it.
   */
  private feasible(phys: PhysicsWorld | null, p: Vec3): Vec3 {
    if (!phys || !this.center) return p;
    const c = this.center;
    const ok = (q: Vec3): Vec3 | null => {
      const g = groundTop(phys, q.x, q.z, c.y + 1);
      if (Math.abs(g.y - c.y) > 1) return null;
      const feet = { x: q.x, y: g.y, z: q.z };
      if (!phys.isFree(bodyBox({ pos: { ...feet, y: feet.y + 0.02 }, radius: R, height: H - 0.05 }))) return null;
      if (hazardAt(phys, feet, STEER.hazardMargin)) return null;
      return feet;
    };
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    for (let k = 0; k <= 16; k++) {
      const f = 1 - (k / 16) * (1 - Math.min(1, 1.2 / Math.max(d, 1e-6)));
      const q = ok({ x: c.x + (p.x - c.x) * f, y: c.y, z: c.z + (p.z - c.z) * f });
      if (q) return q;
    }
    return { x: c.x + (p.x - c.x) * Math.min(1, 1.2 / Math.max(d, 1e-6)), y: c.y, z: c.z + (p.z - c.z) * Math.min(1, 1.2 / Math.max(d, 1e-6)) };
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
