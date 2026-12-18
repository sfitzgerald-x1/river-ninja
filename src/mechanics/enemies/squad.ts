// Squad coordination for enemy ninjas: one Squad per groupId per simulation.
// Squads are looked up through the simulation's PhysicsWorld (one per Sim), so two Sims — or two tests —
// never share token state even when they run the same Level.
import type { Vec2 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { NINJA } from '../shared/tuning';

/** What a squad needs to know about a member. */
export interface SquadMember {
  readonly id: number;
  readonly pos: Vec2;
  alive(): boolean;
}

/** Extra spacing between successive flankers on the same side (px). */
export const FLANK_SPACING = 60;

export class Squad {
  readonly members = new Map<number, SquadMember>();
  /** Ids holding a melee token (≤ NINJA.meleeTokens). */
  readonly melee = new Set<number>();
  /** Ids holding a throw token (≤ NINJA.throwTokens). */
  readonly throwers = new Set<number>();
  /** Ids currently waiting in a flank slot (rebuilt by the members every step). */
  readonly flankers = new Set<number>();
  /** Last flank slot x handed to each flanker (debug draw). */
  readonly slots = new Map<number, number>();

  constructor(readonly groupId: number) {}

  join(m: SquadMember): void {
    this.members.set(m.id, m);
  }

  private prune(set: Set<number>): void {
    for (const id of set) if (!this.members.get(id)?.alive()) set.delete(id);
  }

  /** Take (or keep) a melee token. */
  requestMelee(id: number): boolean {
    if (this.melee.has(id)) return true;
    this.prune(this.melee);
    if (this.melee.size >= NINJA.meleeTokens) return false;
    this.melee.add(id);
    this.leaveFlank(id);
    return true;
  }

  /** Take (or keep) a throw token. */
  requestThrow(id: number): boolean {
    if (this.throwers.has(id)) return true;
    this.prune(this.throwers);
    if (this.throwers.size >= NINJA.throwTokens) return false;
    this.throwers.add(id);
    this.leaveFlank(id);
    return true;
  }

  releaseMelee(id: number): void {
    this.melee.delete(id);
  }
  releaseThrow(id: number): void {
    this.throwers.delete(id);
  }
  leaveFlank(id: number): void {
    this.flankers.delete(id);
    this.slots.delete(id);
  }
  /** Drop every token / slot `id` holds. */
  release(id: number): void {
    this.releaseMelee(id);
    this.releaseThrow(id);
    this.leaveFlank(id);
  }

  /** The first living melee attacker other than `exclude`, or null. */
  attacker(exclude = -1): SquadMember | null {
    for (const id of [...this.melee].sort((a, b) => a - b)) {
      const m = this.members.get(id);
      if (id !== exclude && m?.alive()) return m;
    }
    return null;
  }

  /**
   * Flank slot x for member `id` around the player at `playerX`: the first flanker takes the side opposite the
   * current melee attacker at NINJA.flankOffset, the next ones alternate sides and step outward.
   */
  flankSlot(id: number, playerX: number, ownX: number): number {
    this.flankers.add(id);
    this.prune(this.flankers);
    const order = [...this.flankers].sort((a, b) => a - b);
    const i = Math.max(0, order.indexOf(id));
    const att = this.attacker(id);
    const attSide = att ? Math.sign(att.pos.x - playerX) : 0;
    const base = attSide !== 0 ? -attSide : Math.sign(ownX - playerX) || 1;
    const side = i % 2 === 0 ? base : -base;
    const x = playerX + side * (NINJA.flankOffset + Math.floor(i / 2) * FLANK_SPACING);
    this.slots.set(id, x);
    return x;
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
