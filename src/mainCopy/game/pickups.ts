// Ink-cache pickups (Level.pickups). Owned by the captain.
// Rule (contract, Level.pickups / GameEvents.pickup): when a living player touches an unspent pickup, the game heals him
// by up to one pip. Only if HP actually increased is the pickup spent and `pickup` emitted, once. At full HP nothing
// happens and the pickup stays available.
import type { Actor, GameEvents, Level, Pickup } from '../core/contract';

/** Horizontal touch radius (m) from the player's centre, and the vertical band around his feet. */
export const PICKUP_RADIUS = 1.0;
export const PICKUP_HEIGHT = 2.0;

type Healable = Actor & { heal?: (pips: number) => number };
interface Emitter {
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}

export class Pickups {
  private readonly spent = new Set<number>();
  constructor(private readonly list: readonly Pickup[]) {}

  static of(level: Level): Pickups {
    return new Pickups(level.pickups ?? []);
  }

  isSpent(id: number): boolean {
    return this.spent.has(id);
  }

  /** The world goes back to the last save point (worldReset.ts): of the pickups spent since, each is back. Returns their ids. */
  reset(spent: Iterable<number>): number[] {
    const keep = new Set(spent);
    const back = [...this.spent].filter((id) => !keep.has(id)).sort((a, b) => a - b);
    for (const id of back) this.spent.delete(id);
    return back;
  }

  /** Call once per fixed step, after the sim step. Returns the number of pickups spent this step. */
  step(player: Healable, events: Emitter): number {
    if (!this.list.length || !player.alive() || !player.heal) return 0;
    let n = 0;
    const p = player.pos;
    for (const k of this.list) {
      if (this.spent.has(k.id)) continue;
      const dx = k.pos.x - p.x;
      const dz = k.pos.z - p.z;
      const dy = k.pos.y - p.y;
      if (dx * dx + dz * dz > PICKUP_RADIUS * PICKUP_RADIUS || dy < -PICKUP_HEIGHT || dy > PICKUP_HEIGHT) continue;
      if (player.heal(1) <= 0) return n; // full HP: nothing happens, the cache stays available
      this.spent.add(k.id);
      events.emit('pickup', { id: k.id, pos: { ...k.pos }, kind: 'pip' });
      n++;
    }
    return n;
  }
}
