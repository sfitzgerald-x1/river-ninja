// CORPSE HOLD (the Mechanics Lead's ruling, 2026-12-21; built by the enemies coder): a corpse that has SETTLED — the body
// step of its last dead update changed nothing (its position and velocity came out exactly as they went in) — and whose
// world has not changed since (no dynamic solid set since then, no solid added to or removed from the level) is HELD:
// its `Actor.canSleep` returns 'hold' and the Sim skips its update at any distance. In place of that update the class
// runs its own dead step WITHOUT the body step (which would change nothing): the same clocks advance with the step's
// own dt, once per step — so everything drawn of it (`view()`: its death time, its animation clock) and everything that
// reads it (body discovery's "fresh body", a hunt's living count) is exactly what the update would have made.
//
// SETTLED also requires the body's footprint square to be SUPPORTED exactly (support.ts: wholly covered by static solid
// tops at its feet, or on terrain alone; nothing dynamic under or touching it): a body over an edge, a gap or a step, or
// part on a slab and part on terrain, is never held. `observe` takes the class's body shape
// (default: a ninja's).
//
// A corpse is HELD (exact) or FULLY UPDATED: a class returns false from canSleep for any corpse it cannot hold (no
// distance tier for a dead body — a thinned or skipped corpse could hang in the air after its support went, or publish
// a stale clock inside draw range).
// STATED LIMITS: the "world unchanged" test reads PhysicsWorld.dynamicVersion and the level's solid COUNT; an in-place
// edit of a static solid's box or of the terrain heightfield after the sim starts would not wake a held body (it would
// keep its pose where its support was). No gameplay path does either: moving geometry goes through setDynamicSolids,
// added geometry through addSolid.
//
// A class adopts it in a few lines:
//   private readonly corpse = new CorpseHold();
//   // in its dead update, around the body step:   const was = CorpseHold.pose(this); integrate(ctx); this.corpse.observe(ctx, was, this);
//   // (a step whose body step is skipped, e.g. a finisher's held pose):        this.corpse.unsettle();
//   // in canSleep, while dead, after its own never-hold cases:
//   //   if (ctx && this.corpse.holdable(ctx)) { if (this.corpse.claim(ctx)) this.corpseStep(ctx); return 'hold'; }
//   // corpseStep(ctx): its dead update minus the body step (the same code, not a copy, wherever it can be shared).
import type { SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { BODY_SIZE } from '../../core/contract';
import { SupportCache } from './support';
import type { SupportKind } from './support';

const bodyScratch: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
function bodyBox(p: Vec3, shape: { radius: number; height: number }): Box3 {
  bodyScratch.min.x = p.x - shape.radius;
  bodyScratch.min.y = p.y;
  bodyScratch.min.z = p.z - shape.radius;
  bodyScratch.max.x = p.x + shape.radius;
  bodyScratch.max.y = p.y + shape.height;
  bodyScratch.max.z = p.z + shape.radius;
  return bodyScratch;
}

/** Tests and benches switch corpse holding off to compare; the game leaves it on. */
export const CORPSE_HOLD_SWITCH = { on: true };

interface Pose {
  pos: Vec3;
  vel: Vec3;
}

export class CorpseHold {
  /** RULE 1's verdict, cached on (position, world stamp): a refused, still corpse does not query again. */
  private readonly support = new SupportCache();
  /** The last support verdict of a still body (tests, meters: 'mixed' bodies are counted). */
  supportKind(): SupportKind {
    return this.support.last();
  }
  private settled = false;
  private settledVersion = NaN;
  private settledCount = -1;
  private stepAt = NaN;
  /** Steps it was held (tests, meters). */
  heldSteps = 0;

  /** A copy of the pose before the body step (for observe). */
  static pose(a: Pose): Pose {
    return { pos: { x: a.pos.x, y: a.pos.y, z: a.pos.z }, vel: { x: a.vel.x, y: a.vel.y, z: a.vel.z } };
  }

  /** After the dead update's body step: settled iff it is grounded and the step left its position and velocity exactly
   *  as they were (the same step from the same state in the same world changes nothing again). */
  observe(ctx: SimContext, before: Pose, after: Pose & { grounded: boolean }, shape: { radius: number; height: number } = BODY_SIZE.ninja): void {
    const same =
      after.grounded &&
      before.pos.x === after.pos.x &&
      before.pos.y === after.pos.y &&
      before.pos.z === after.pos.z &&
      before.vel.x === after.vel.x &&
      before.vel.y === after.vel.y &&
      before.vel.z === after.vel.z &&
      // RULE 1 (support.ts): wholly carried by STATIC ground — a body half over an edge is never held
      this.support.ok(ctx, after.pos, shape.radius, bodyBox(after.pos, shape));
    this.settled = same;
    this.settledVersion = ctx.physics.dynamicVersion();
    this.settledCount = ctx.level.solids.length;
  }

  /** A dead step that skipped its body step (a held pose): settledness is not known. */
  unsettle(): void {
    this.settled = false;
  }

  /** May it be held this step: settled, and the world it settled in unchanged (a gate, a lift, a removed solid wakes it
   *  for one update, which settles it again if nothing moved). */
  holdable(ctx: SimContext): boolean {
    return CORPSE_HOLD_SWITCH.on && this.settled && ctx.physics.dynamicVersion() === this.settledVersion && ctx.level.solids.length === this.settledCount;
  }

  /** True the first time it is asked in a step: its held step runs once per step, whoever asks. */
  claim(ctx: SimContext): boolean {
    if (this.stepAt === ctx.time) return false;
    this.stepAt = ctx.time;
    this.heldAt = ctx.time;
    this.heldSteps++;
    return true;
  }
  private heldAt = NaN;

  /** Its held step already ran this step (canSleep was asked before an update that runs anyway — a caller other than
   *  the Sim's activation, or activation off): the update must not advance its clocks a second time. */
  done(ctx: SimContext): boolean {
    return this.heldAt === ctx.time;
  }

  /** Called by the class's own update: an updated step is never also a held step. */
  updated(ctx: SimContext): void {
    this.stepAt = ctx.time;
  }
}
