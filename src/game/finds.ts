// The hidden shurikens (Level.finds). Owned by the captain.
// Rule (contract, Find / GameEvents.findTaken): a living player takes a find by touching it, whatever his HP. From then on he
// carries one more shuriken for the rest of the run. It is his at once: saved in the same step, and no part of the world a death
// takes back (worldReset.ts), so nothing here ever puts one back.
import type { Actor, Find, GameEvents, Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { COMBAT } from '../mechanics/shared/tuning';
import { PICKUP_HEIGHT, PICKUP_RADIUS } from './pickups';
import type { RunSave } from './runSave';

/** What a run began with when its save does not say: such a save is from before the finds, when every run began with 5. It stays
 *  5 whatever COMBAT.shurikenMax becomes. */
export const OLD_RUN_SHURIKENS = 5;
/** A find lies on a surface at most this far (m) above or below its `pos.y`. */
const SURFACE_BAND = 0.3;

/** What the finished journey hides (the captain's numbers), for the pause menu's "x of y". Fixed here: counted in the level, a build that
 *  does not hold them all yet would promise too few. A test keeps the journey from ever holding more. */
export const JOURNEY_SECRETS = { wellspring: 4, shuriken: 4 } as const;
/** One line of that count. */
export interface SecretCount {
  kind: keyof typeof JOURNEY_SECRETS;
  found: number;
  total: number;
}

interface Emitter {
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}

export class Finds {
  /** Also ids this map does not have (a save from another edition): they count, and stay in the save. */
  private readonly taken: Set<number>;
  private counted: readonly SecretCount[] | null = null;

  /** `start`: the shurikens this run began with. */
  constructor(
    private readonly list: readonly Find[],
    readonly start: number,
    taken: Iterable<number> = [],
  ) {
    this.taken = new Set(taken);
  }

  /** `save`: the run that goes on; null = a new run or a practice start. */
  static of(level: Pick<Level, 'finds'>, save: Pick<RunSave, 'finds' | 'startShurikens'> | null): Finds {
    return new Finds(level.finds ?? [], save ? (save.startShurikens ?? OLD_RUN_SHURIKENS) : COMBAT.shurikenMax, save?.finds);
  }

  /** How many shurikens he can carry now. */
  get max(): number {
    return Math.min(COMBAT.shurikenCeiling, this.start + this.taken.size);
  }

  /** How many he has found in this run, and of how many. Empty where the level hides none: nobody should look for what is not
   *  there yet. The same array until he finds another. */
  secrets(): readonly SecretCount[] {
    const total = JOURNEY_SECRETS.shuriken;
    return (this.counted ??= this.list.length ? [{ kind: 'shuriken', found: Math.min(total, this.taken.size), total }] : []);
  }

  /** Ascending, for the save. */
  takenIds(): number[] {
    return [...this.taken].sort((a, b) => a - b);
  }

  /** Call once per fixed step, after the sim step. Returns whether anything was taken: the save is due in this very step. */
  step(player: Pick<Actor, 'pos' | 'alive'>, events: Emitter): boolean {
    if (!this.list.length || !player.alive()) return false;
    let any = false;
    const p = player.pos;
    for (const f of this.list) {
      if (this.taken.has(f.id)) continue;
      const dx = f.pos.x - p.x;
      const dz = f.pos.z - p.z;
      const dy = f.pos.y - p.y;
      if (dx * dx + dz * dz > PICKUP_RADIUS * PICKUP_RADIUS || dy < -PICKUP_HEIGHT || dy > PICKUP_HEIGHT) continue;
      const was = this.max;
      this.taken.add(f.id);
      this.counted = null;
      events.emit('findTaken', { id: f.id, kind: f.kind, pos: { ...f.pos } });
      events.emit('maxShurikenUp', { shurikenMax: this.max, gained: this.max > was }); // (at the ceiling: no more, but his hand is full)
      any = true;
    }
    return any;
  }
}

/** The level check: every find has an id of its own and lies on something. Empty = all well. */
export function findProblems(level: Level): string[] {
  const out: string[] = [];
  if (!level.finds?.length) return out;
  const physics = new PhysicsWorld(level);
  const seen = new Set<number>();
  for (const { id, pos } of level.finds) {
    if (seen.has(id)) out.push(`find ${id}: another find has this id`);
    seen.add(id);
    // (from just above it: the highest surface of all may be a roof over it)
    const { y } = physics.groundHeight(pos.x, pos.z, pos.y + SURFACE_BAND);
    if (!(Math.abs(y - pos.y) <= SURFACE_BAND)) out.push(`find ${id}: no surface at y ${pos.y.toFixed(2)} (found ${y.toFixed(2)})`);
  }
  return out;
}
