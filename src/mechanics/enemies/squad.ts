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
    this.throwers.add(id);
    this.leaveRing(id);
    return true;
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
    this.leaveRing(id);
  }

  /**
   * Ring slot for member `id` around `center` (the player's feet): ringers are spread evenly around the full circle
   * at NINJA.ringRadius, leaving a gap where the first melee attacker stands, ordered by their current bearing so
   * nobody has to cross the circle. Returns the slot position (y = center.y).
   */
  ringSlot(id: number, center: Vec3): Vec3 {
    this.ringers.add(id);
    this.prune(this.ringers);
    const bearing = (p: Vec3) => yawOf({ x: p.x - center.x, y: 0, z: p.z - center.z });
    const att = [...this.melee].sort((a, b) => a - b).map((m) => this.members.get(m)).find((m) => m?.alive());
    const ids = [...this.ringers];
    const first = this.members.get(ids.sort((a, b) => a - b)[0]);
    const base = att ? bearing(att.pos) : first ? bearing(first.pos) - Math.PI / Math.max(1, ids.length + 1) : 0;
    const rel = (m: number) => {
      const p = this.members.get(m)!.pos;
      return ((((bearing(p) - base) % TAU) + TAU) % TAU) || TAU; // (0, 2π]
    };
    const order = ids.sort((a, b) => rel(a) - rel(b) || a - b);
    // (re)assign every ringer's slot so the stored set is always one consistent, evenly spread ring
    const n = order.length;
    order.forEach((m, i) => {
      const f = forwardFromYaw(base + ((i + 1) * TAU) / (n + 1));
      this.slots.set(m, { x: center.x + f.x * NINJA.ringRadius, y: center.y, z: center.z + f.z * NINJA.ringRadius });
    });
    return this.slots.get(id)!;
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
