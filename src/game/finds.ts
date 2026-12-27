// The hidden shurikens (Level.finds). Owned by the captain.
// Rule (contract, Find / GameEvents.findTaken): a living player takes a find by touching it, whatever his HP, but never through a
// wall or a floor. From then on he carries one more shuriken for the rest of the run. It is his at once: saved in the same step,
// and no part of the world a death takes back (worldReset.ts), so nothing here ever puts one back.
import type { Actor, Find, GameEvents, Level } from '../core/contract';
import type { Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { COMBAT } from '../mechanics/shared/tuning';
import { PICKUP_HEIGHT } from './pickups';
import type { RunSave } from './runSave';

/** What a run began with when its save does not say: such a save is from before the finds, when every run began with 5. It stays
 *  5 whatever COMBAT.shurikenMax becomes. */
export const OLD_RUN_SHURIKENS = 5;
/** What a new run begins with on a level that hides some: with all four finds he then has COMBAT.shurikenCeiling (the user: "now that finding
 *  shurikens is in, we should make the default count 3"). COMBAT.shurikenMax stays what every test player and bench is given. */
export const NEW_RUN_SHURIKENS = 3;
/** A find lies on a surface at most this far (m) above or below its `pos.y`. */
const SURFACE_BAND = 0.3;
/** He takes a find from at most this far (m) below it (from above, `PICKUP_HEIGHT` as for a pip): it is earned where it lies. At 2 m a hard jump
 *  from the road got the one on the thousand gates' last beam (the captain, 2026-12-23) */
export const FIND_BELOW = 1;
/** m, on the ground: how near he must be. More than for a pip (1.0), so that nobody runs past one he meant to take (the user). */
export const FIND_RADIUS = 1.6;
/** m over that surface: the point of a find that must be in the clear, so that what it lies on does not hide it. */
const FIND_LIFT = 0.25;
/** m under the top of his head: the higher of the two points he reaches from. */
const HEAD_DROP = 0.1;

/** What the finished journey hides (the captain's numbers). The pause menu says "x of y" with it for the wells; for the shurikens it counts those
 *  this map really hides, so that nobody looks for one that is not there yet. A test keeps the journey from ever hiding more shurikens. */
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
interface Ground {
  groundHeight(x: number, z: number, fromY?: number): { y: number };
}
interface Sight extends Ground {
  lineOfSight(a: Vec3, b: Vec3): boolean;
}
type Taker = Pick<Actor, 'pos' | 'alive' | 'bounds'>;

/** The height of what a find lies on: of the surfaces about its place, the nearest. (Not the highest: that may be a deck close over it.) */
function surfaceUnder(ground: Ground, { x, y, z }: Vec3): number {
  let best = ground.groundHeight(x, z, y + SURFACE_BAND).y;
  for (;;) {
    const next = ground.groundHeight(x, z, best - 0.01).y; // the next one down
    if (!(next < best) || Math.abs(next - y) >= Math.abs(best - y)) return best;
    best = next;
  }
}

/** The point he reaches for: over the surface, and under whatever is close above it, so that it never comes out on a deck's other side. */
function pointOver(sight: Sight, { pos }: Find): Vec3 {
  const floor = surfaceUnder(sight, pos);
  const at = (lift: number): Vec3 => ({ x: pos.x, y: floor + lift, z: pos.z });
  let lift = FIND_LIFT;
  while (lift > 0.05 && !sight.lineOfSight(at(0.02), at(lift))) lift /= 2;
  return at(lift);
}

/** Is nothing solid between him and the find? (The find's point is over the surface it lies on, not over its `pos`: that may be
 *  0.3 m lower, under a thin deck.) */
const reaches = (sight: Sight, player: Taker, find: Find): boolean => clearTo(sight, player, pointOver(sight, find));
/** A free line to `to` from the middle of his body, or from just under the top of his head? (By his body as it is now: crouched
 *  under a low deck, his head is under it too.) */
export function clearTo(sight: Pick<Sight, 'lineOfSight'>, player: Pick<Taker, 'pos' | 'bounds'>, to: Vec3): boolean {
  const { min, max } = player.bounds();
  const from = (y: number): Vec3 => ({ x: player.pos.x, y, z: player.pos.z });
  return sight.lineOfSight(from((min.y + max.y) / 2), to) || sight.lineOfSight(from(max.y - HEAD_DROP), to);
}

export class Finds {
  /** Also ids this map does not have (a save from another edition): they count, and stay in the save. */
  private readonly taken: Set<number>;
  private blocked = false;
  private counted: readonly SecretCount[] | null = null;
  /** The wells `counted` was made with. */
  private countedWells: number | null = null;

  /** `list`: the finds still to be had. `start`: the shurikens this run began with. `hidden`: how many finds the level hides as
   *  built, those he has included (a loaded level no longer holds them, so `list` cannot tell). */
  constructor(
    private readonly list: readonly Find[],
    readonly start: number,
    private readonly hidden: number,
    taken: Iterable<number> = [],
  ) {
    this.taken = new Set(taken);
  }

  /** `save`: the run that goes on; null = a new run or a practice start. `hidden`: the level's finds, counted BEFORE
   *  `applySaveToLevel` takes out those he has. */
  static of(level: Pick<Level, 'finds'>, save: Pick<RunSave, 'finds' | 'startShurikens'> | null, hidden: number): Finds {
    // (a save that does not say: from before the finds, or from a level that hides none, where every run begins with today's number)
    const start = save?.startShurikens ?? (hidden > 0 ? (save ? OLD_RUN_SHURIKENS : NEW_RUN_SHURIKENS) : COMBAT.shurikenMax);
    return new Finds(level.finds ?? [], start, hidden, save?.finds);
  }

  /** How many shurikens he can carry now. */
  get max(): number {
    return Math.min(COMBAT.shurikenCeiling, this.start + this.taken.size);
  }

  /** How many of this map's he has found in this run, and how many it hides. Empty where the level as built hides none: nobody should look
   *  for what is not there yet. (One he has from another map is not counted here, though he carries its shuriken.) Still there once he has
   *  them all. The same array until he finds another. `wells`: how many he has drunk from (battles.ts, `wellsFound`), null where the level
   *  has none; they come first. */
  secrets(wells: number | null = null): readonly SecretCount[] {
    if (this.counted && this.countedWells === wells) return this.counted;
    this.countedWells = wells;
    const row = (kind: SecretCount['kind'], found: number, total: number): SecretCount => ({ kind, found: Math.min(total, found), total });
    const left = this.list.filter((f) => !this.taken.has(f.id)).length;
    return (this.counted = [...(wells !== null ? [row('wellspring', wells, JOURNEY_SECRETS.wellspring)] : []), ...(this.hidden > 0 ? [row('shuriken', this.hidden - left, this.hidden)] : [])]);
  }

  /** Ascending, for the save. */
  takenIds(): number[] {
    return [...this.taken].sort((a, b) => a - b);
  }

  /** The save's two fields, as they are now. What he began with is written only where it means something: the level hides finds,
   *  or he has some already (from another map). */
  saved(): Pick<RunSave, 'finds' | 'startShurikens'> {
    const finds = this.takenIds();
    return {
      ...(finds.length ? { finds } : {}),
      ...(this.hidden > 0 || finds.length ? { startShurikens: this.start } : {}),
    };
  }

  /** Call once per fixed step, after the sim step. `sight`: the live collision (shut gates too), asked only about a find within
   *  his reach. Returns whether anything was taken: the save is due in this very step. */
  step(player: Taker, sight: Sight, events: Emitter, killed?: ReadonlySet<number>, hint?: (text: string) => void): boolean {
    if (!this.list.length || !player.alive()) { this.blocked = false; return false; }
    let any = false, blocked = false;
    const p = player.pos;
    for (const f of this.list) {
      if (this.taken.has(f.id)) continue;
      const dx = f.pos.x - p.x;
      const dz = f.pos.z - p.z;
      const dy = f.pos.y - p.y;
      if (dx * dx + dz * dz > FIND_RADIUS * FIND_RADIUS || dy < -PICKUP_HEIGHT || dy > FIND_BELOW) continue;
      if (!reaches(sight, player, f)) continue;
      // A guard not yet spawned is not a kill. The game's kill set rewinds with the guards at a shrine.
      if (f.guardId !== undefined && !killed?.has(f.guardId)) {
        blocked = true;
        continue;
      }
      const was = this.max;
      this.taken.add(f.id);
      this.counted = null;
      events.emit('findTaken', { id: f.id, kind: f.kind, pos: { ...f.pos } });
      events.emit('maxShurikenUp', { shurikenMax: this.max, gained: this.max > was }); // (at the ceiling: no more, but his hand is full)
      any = true;
    }
    if (blocked && !this.blocked) hint?.('Defeat the knight first');
    this.blocked = blocked;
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
    const y = surfaceUnder(physics, pos);
    if (!(Math.abs(y - pos.y) <= SURFACE_BAND)) out.push(`find ${id}: no surface at y ${pos.y.toFixed(2)} (found ${y.toFixed(2)})`);
  }
  return out;
}
