// THE PLANNERS' ANSWERS ARE READY BEFORE A SEASON'S FIRST ENEMY MAY ACT. The first search in a garden asked the world up to 21,514 questions in one step. `workAhead`
// (bandit/groundPath.ts) works the same answers out beforehand, a few a step; this says when, for which act and for whom. Battles.step calls it once, before anything else.
// Nothing here changes what an enemy does: a search finds the same way in the same step, ready or not. No clock and no chance: where he stands and how the battles stand decide.
import type { Battle, Level, NinjaClass, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { AHEAD_SHAPES, workAhead, type AheadGround, type AheadShape } from '../bandit/groundPath';
import { possibleGround, type GardenBattleV2 } from '../shared/battle';

/** Units of `workAhead` a step: on his way to a battle that waits (within `farM` m of its ground), near it (`nearM`), and while an entrance is shown or between two acts.
 *  40: measured in the real game at the garden's shrine, the Mac at half speed (25 Dec): 1.7 ms a step more than none, and all of spring is done in under 6 s. If an entrance ever stutters on a phone, lower `shown` first. */
export const AHEAD = { far: 10, near: 40, shown: 40, nearM: 30, farM: 150 };

/** WHOSE SEARCHES ARE PREPARED, by class, and with which shapes, the most needed first. A class that is not here works everything out itself, as before. */
const SHAPES_OF: Partial<Record<NinjaClass, readonly AheadShape[]>> = {
  bandit: [AHEAD_SHAPES.banditTwo],
  berserker: [AHEAD_SHAPES.berserkerTwo],
  // (he is taller than his men and plans with a shape of his own; he comes late in his act, so last)
  lieutenant: [AHEAD_SHAPES.lieutenantTwo],
};

/** …AND IN THE DRILL YARD, where they come by a route of their own (bandit.ts, chaseGoal; berserker.ts): in the dearest pictures of that fight half of a search went on looking at the
 *  ground for the first time. Of its other classes nobody asked a planner there. */
const YARD_SHAPES_OF: Partial<Record<NinjaClass, readonly AheadShape[]>> = {
  bandit: [AHEAD_SHAPES.banditHome],
  lieutenant: [AHEAD_SHAPES.lieutenantHome],
  berserker: [AHEAD_SHAPES.berserkerRoute],
};

/** An act as this needs it (battle.ts, Garden.comesNext): its place in the list, its ground without the strip, and everybody of it. */
export interface AheadAct {
  readonly act: number;
  readonly ground: readonly Box3[];
  readonly ids: readonly number[];
}
/** What this reads of a battle's run. */
export interface AheadRun {
  readonly spec: Battle;
  readonly report: { readonly state: string };
  /** an entrance is being shown; null: none is */
  readonly held: object | null;
  readonly garden: { between(): boolean; comesNext(after: number): AheadAct | null } | null;
}
/** One act's ground, and the world it was last done in: `dynamicVersion()` and the number of solids (-1: it is not). A gate that moves makes it work again. */
interface Job {
  readonly ground: AheadGround;
  version: number;
  solids: number;
}

export class AheadOfBattle {
  private readonly classes = new Map<number, NinjaClass>();
  private readonly groups = new Map<number, number[]>();
  private readonly jobs = new Map<string, Job>();
  private readonly grounds = new Map<number, readonly Box3[]>();
  private world: PhysicsWorld | null = null;
  /** The level as loaded, like Battles itself: a save takes the dead out of it later. */
  constructor(level: Level) {
    for (const e of level.spawns.enemies) {
      if (e.kind !== 'ninja' || e.boss || !e.class) continue;
      this.classes.set(e.id, e.class);
      if (e.groupId === undefined) continue;
      const group = this.groups.get(e.groupId);
      if (group) group.push(e.id);
      else this.groups.set(e.groupId, [e.id]);
    }
  }
  /** At most one call of `workAhead`; none at all while any battle is being fought. */
  step(ctx: SimContext, runs: readonly AheadRun[]): void {
    const he = ctx.player;
    if (!he?.alive()) return;
    if (this.world !== ctx.physics) {
      this.world = ctx.physics;
      this.jobs.clear();
    }
    let shown: AheadRun | null = null;
    for (const run of runs) {
      if (run.report.state !== 'fighting') continue;
      if (!run.held && !run.garden?.between()) return;
      shown ??= run;
    }
    if (shown) return this.work(ctx, this.next(ctx.physics, shown), AHEAD.shown);
    // (of several that wait the nearest that has something left to do)
    let job: Job | null = null;
    let near = Infinity;
    for (const run of runs) {
      if (run.report.state !== 'waiting' || !(run.garden || run.spec.yard)) continue;
      const d = this.away(run.spec, he.pos);
      if (d > AHEAD.farM || d >= near) continue;
      const q = this.next(ctx.physics, run);
      if (!q) continue;
      job = q;
      near = d;
    }
    this.work(ctx, job, near <= AHEAD.nearM ? AHEAD.near : AHEAD.far);
  }
  private work(ctx: SimContext, job: Job | null, count: number): void {
    if (!job || !workAhead(ctx.physics, job.ground, ctx.time, count)) return;
    job.version = ctx.physics.dynamicVersion();
    job.solids = ctx.physics.level.solids.length;
  }
  /** The first act from the one that comes on that is not done; null: all are, or nobody in them has a shape here. */
  private next(world: PhysicsWorld, { spec, garden }: AheadRun): Job | null {
    const due = (job: Job) => (job.ground.shapes.length && (job.version !== world.dynamicVersion() || job.solids !== world.level.solids.length) ? job : null);
    // (a yard's battle has no acts: all of it is one)
    if (!garden) return spec.yard ? due(this.jobOf(spec, { act: 0, ground: spec.ground ?? [], ids: this.groups.get(spec.groupId) ?? [] }, YARD_SHAPES_OF)) : null;
    for (let after = 0; ; after++) {
      const act = garden.comesNext(after);
      if (!act) return null;
      const job = due(this.jobOf(spec, act));
      if (job) return job;
    }
  }
  private jobOf(spec: Battle, { act, ground, ids }: AheadAct, shapesOf = SHAPES_OF): Job {
    const name = `battle ${spec.groupId}, act ${act + 1}`;
    let job = this.jobs.get(name);
    if (!job) {
      const { strip = 0 } = spec as GardenBattleV2;
      // (whoever is called in only as his act opens is in no level's list: the battle says what he is)
      const called = (spec as { classes?: ReadonlyMap<number, NinjaClass> }).classes;
      const who = new Set(ids.map((id) => this.classes.get(id) ?? called?.get(id)));
      const shapes = new Set((Object.keys(shapesOf) as NinjaClass[]).flatMap((c) => (who.has(c) ? shapesOf[c]! : [])));
      const boxes = ground.map(({ min, max }) => ({ x0: min.x - strip, z0: min.z - strip, x1: max.x + strip, z1: max.z + strip }));
      this.jobs.set(name, (job = { ground: { name, boxes, shapes: [...shapes] }, version: -1, solids: -1 }));
    }
    return job;
  }
  /** m from him to the nearest ground this battle can have, seen from above; 0: he is on it. */
  private away(spec: Battle, { x, z }: Vec3): number {
    let ground = this.grounds.get(spec.groupId);
    if (!ground) this.grounds.set(spec.groupId, (ground = possibleGround(spec) ?? []));
    let d = Infinity;
    for (const { min, max } of ground) d = Math.min(d, Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z)));
    return d;
  }
}
