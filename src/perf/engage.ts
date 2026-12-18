// The arena "engage" workload of the perf page (?run=1&hold=…&engage=1): which boss, and where the player stands.
// Pure over the physics queries (no three, no DOM), so it is unit-tested headless.
import type { Actor, Level, Solid } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';

/** The physics queries the stand point needs (PhysicsWorld satisfies it). */
export interface StandPhysics {
  groundHeight(x: number, z: number, fromY?: number, out?: { y: number; solid: Solid | null }): { y: number; solid: Solid | null };
  inZone(b: Box3, kind: 'killVolume' | 'deepWater'): boolean;
  isFree(b: Box3): boolean;
}

/** The arena's boss: the alive actor with a boss look (view().boss) nearest the player's start (a ?at=arenaN start is
 *  inside that arena), within `range` m. Read once at setup. */
export function pickArenaBoss(actors: readonly Actor[], player: Actor, range = 80): { actor: Actor; id: string } | null {
  let best: { actor: Actor; id: string } | null = null;
  let bestD = range;
  for (const a of actors) {
    if (a === player || a.faction === player.faction || !a.alive()) continue;
    const boss = (a as { view?(): { boss?: string } }).view?.().boss;
    if (!boss) continue;
    const d = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
    if (d < bestD) {
      bestD = d;
      best = { actor: a, id: boss };
    }
  }
  return best;
}

const ANGLES = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180].map((d) => (d * Math.PI) / 180);
const DISTS = [6, 8, 4.5];

/**
 * A hazard-safe place to stand by a boss: tried in front of him first (his facing, 6 m), then round him and nearer /
 * further. Safe = a body box (0.35 m radius, 1.7 m tall) on the ground there touches no kill volume or deep water,
 * overlaps no solid, stands on his floor (within 2.5 m of his feet) and above the level's floor cutoff. Allocation-free:
 * the result object and the box are reused.
 */
export class StandPoint {
  private readonly box: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  private readonly ground: { y: number; solid: Solid | null } = { y: 0, solid: null };
  private readonly out: Vec3 = { x: 0, y: 0, z: 0 };
  constructor(
    private readonly physics: StandPhysics,
    private readonly level: Pick<Level, 'bounds'>,
  ) {}

  /** The first safe pose round `boss` facing `yaw` (x, the VALIDATED ground y, z — place the player exactly there, no
   *  re-query), or null. The result object is reused. */
  near(boss: Vec3, yaw: number): Vec3 | null {
    for (const r of DISTS)
      for (const a of ANGLES) {
        const p = this.at(boss.x + Math.sin(yaw + a) * r, boss.z + Math.cos(yaw + a) * r, boss.y);
        if (p) return p;
      }
    return null;
  }

  /** The validated pose at (x, z) on the floor near `floorY` (the ground found from floorY + 2.5 m: at stacked floors,
   *  THAT surface), or null when it is not safe. The result object is reused. */
  at(x: number, z: number, floorY: number): Vec3 | null {
    if (!this.safe(x, z, floorY)) return null;
    this.out.x = x;
    this.out.z = z;
    this.out.y = this.ground.y;
    return this.out;
  }

  safe(x: number, z: number, floorY: number): boolean {
    const y = this.physics.groundHeight(x, z, floorY + 2.5, this.ground).y;
    if (!(y > this.level.bounds.min.y + 2) || Math.abs(y - floorY) > 2.5) return false;
    const b = this.box;
    b.min.x = x - 0.35;
    b.max.x = x + 0.35;
    b.min.z = z - 0.35;
    b.max.z = z + 0.35;
    b.min.y = y + 0.05;
    b.max.y = y + 1.7;
    return !this.physics.inZone(b, 'killVolume') && !this.physics.inZone(b, 'deepWater') && this.physics.isFree(b);
  }
}
