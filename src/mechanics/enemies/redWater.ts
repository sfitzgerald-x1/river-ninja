// A RED IN DEEP WATER GETS OUT BEFORE ANYTHING ELSE (the Lead: "An enemy who finds himself in water deeper than he wades goes to the nearest dry
// place before anything else"). What is too deep and where it is dry says shared/water.ts; this file keeps the ONE place he goes to and decides when
// it is asked for again; ninja.ts (leaveWater) walks him there and says in which states. Nothing in here is made for a red who never stood too deep.
import type { SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { distXZ } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { nearestDry, tooDeep, waterAtNear, WADES } from '../shared/water';
import { groundTop, type GroundTop } from './steer';

const BODY = BODY_SIZE.ninja;

/** The rule's switch (a test plays both ways), and its times and distances. */
export const RED_WATER = {
  on: true,
  arrive: 0.2, // m: he is there (and not too deep any more)
  headway: 0.1, // m he must have come nearer …
  stall: 1, // … within this many s, or the place is not to be reached
  aside: 1, // m he may be carried off the line it was found on (to its side, or back behind its beginning)
  again: 5, // s until he asks again after "none", or after a second place in a row that was not to be reached
};

const TOP: GroundTop = { y: 0, solid: false, trunk: false, yOther: 0, otherSolid: false };

/** Does a red who stands with his feet at `pos` stand too deep? tooDeep asks for the floor under his MIDDLE: one who stands on the edge of a deck or a stone,
 *  his middle past it, is as deep as his feet are. Where no river and no deepWater zone is, it looks for no floor and allocates nothing. */
export function standsTooDeep(phys: PhysicsWorld, pos: Vec3): boolean {
  if (!tooDeep(phys, pos.x, pos.y + 0.05, pos.z)) return false;
  if (!groundTop(phys, pos.x, pos.z, pos.y + 0.05, TOP).solid) return true;
  const w = waterAtNear(phys, pos.x, pos.z);
  return (w !== null && w.surfaceY - pos.y > WADES) || phys.inZone(bodyBox({ pos, radius: BODY.radius, height: BODY.height }), 'deepWater');
}

/** One search a step for all reds of a world: whoever comes second stands for that step (a squad thrown into a river together). */
const ASKED = new WeakMap<PhysicsWorld, number>();
function ticket(phys: PhysicsWorld, now: number): boolean {
  if (ASKED.get(phys) === now) return false;
  ASKED.set(phys, now);
  return true;
}

export type MayStand = NonNullable<Parameters<typeof nearestDry>[4]>;

/** One red's way out: made the first time he stands too deep, kept for good. */
export class WayOut {
  /** Where he goes: the same place until he is there or it has become unusable. */
  goal: Vec3 | null = null;
  /** Searches made (tests). */
  asks = 0;
  /** The last search found nothing. */
  none = false;
  private from: Vec3 = { x: 0, y: 0, z: 0 };
  private best = Infinity;
  private stalled = 0;
  private lost = 0;
  private askAt = -Infinity;

  /** Only for one who stands: a place to walk to; 'wait': another asked on this step; 'none': no place for now; 'out': he is there, or dry where he is and
   *  cannot get nearer. `held`: he cannot walk on this step (a push carries him). `barred`: the next bit of the way is one he may not take. */
  step(ctx: SimContext, pos: Vec3, deep: boolean, held: boolean, may: MayStand, barred: (goal: Vec3) => boolean): Vec3 | 'wait' | 'none' | 'out' {
    const g = this.goal;
    if (g) {
      const d = distXZ(pos, g);
      if (d < this.best - RED_WATER.headway) {
        this.best = d;
        this.stalled = 0;
      } else if (!held) this.stalled += ctx.dt;
      const there = d <= RED_WATER.arrive;
      if (!(there && !deep) && this.stalled < RED_WATER.stall && !this.offLine(pos, g) && (there || !barred(g))) return g;
      this.goal = null;
      if (!deep) {
        this.lost = 0;
        this.askAt = -Infinity;
        return 'out';
      }
      // (unusable: another at once, but after a second one in a row only once RED_WATER.again has gone by)
      if (++this.lost > 1) this.askAt = ctx.time + RED_WATER.again;
    }
    if (ctx.time < this.askAt) return 'none';
    if (!ticket(ctx.physics, ctx.time)) return 'wait';
    this.asks++;
    this.goal = nearestDry(ctx.physics, pos, BODY, WADES, may);
    this.none = this.goal === null;
    if (!this.goal) {
      this.askAt = ctx.time + RED_WATER.again;
      return 'none';
    }
    this.from = { ...pos };
    this.best = distXZ(pos, this.goal);
    this.stalled = 0;
    return this.goal;
  }

  /** Carried so far off the line it was found on that nothing is known of the way from here? */
  private offLine(pos: Vec3, g: Vec3): boolean {
    const f = this.from, dx = g.x - f.x, dz = g.z - f.z, l = Math.hypot(dx, dz) || 1;
    const along = ((pos.x - f.x) * dx + (pos.z - f.z) * dz) / l, side = ((pos.x - f.x) * dz - (pos.z - f.z) * dx) / l;
    return Math.abs(side) > RED_WATER.aside || along < -RED_WATER.aside || along > l + RED_WATER.aside;
  }
}
