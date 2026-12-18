// Squad coordination for enemy ninjas: one Squad per groupId PER SIMULATION.
// Squads are looked up through the simulation's PhysicsWorld (one per Sim), so two Sims — or two tests — never share
// token state, even when they run the same Level object.
import type { Vec3 } from '../../core/math';
import { forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { NINJA } from '../shared/tuning';

/** What a squad needs to know about a member. */
export interface SquadMember {
  readonly id: number;
  readonly pos: Vec3;
  alive(): boolean;
}

const TAU = Math.PI * 2;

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
  ringSlot(id: number, time: number): Vec3 | null {
    if (!this.center) return null;
    const joined = !this.ringers.has(id);
    this.ringers.add(id);
    if (joined || this.assignedAt !== time) this.assign(time);
    return this.slots.get(id) ?? null;
  }

  private assign(time: number): void {
    this.assignedAt = time;
    this.prune(this.ringers);
    for (const id of this.slots.keys()) if (!this.ringers.has(id)) this.slots.delete(id);
    const center = this.center!;
    const bearing = (p: Vec3) => yawOf({ x: p.x - center.x, y: 0, z: p.z - center.z });
    const att = [...this.melee].sort((a, b) => a - b).map((m) => this.members.get(m)).find((m) => m?.alive());
    const ids = [...this.ringers].sort((a, b) => a - b);
    if (ids.length === 0) return;
    const first = this.members.get(ids[0])!;
    const base = att ? bearing(att.pos) : bearing(first.pos) - Math.PI / (ids.length + 1);
    const rel = (m: number) => ((((bearing(this.members.get(m)!.pos) - base) % TAU) + TAU) % TAU) || TAU; // (0, 2π]
    const order = ids.sort((a, b) => rel(a) - rel(b) || a - b);
    const n = order.length;
    order.forEach((m, i) => {
      const f = forwardFromYaw(base + ((i + 1) * TAU) / (n + 1));
      this.slots.set(m, { x: center.x + f.x * NINJA.ringRadius, y: center.y, z: center.z + f.z * NINJA.ringRadius });
    });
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
