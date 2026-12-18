// POC stand-in for the receivers' KNOCKDOWN reaction (shared KNOCKDOWN; the enemy modules implement their own row):
// a training dummy that a slide attack's leg cut ('legSweep') puts on the ground for KNOCKDOWN.down, rising over
// KNOCKDOWN.getUp, never extended by later hits, then KNOCKDOWN.immunity of only-flinch. POC only.
import type { AnimState, CharacterView, HitInfo, SimContext } from '../../core/contract';
import type { HitResultEx } from '../../mechanics/shared/damage';
import { TrainingDummy } from '../../mechanics/shared/testing/stubs';
import { KNOCKDOWN } from '../../mechanics/shared/tuning';

export class KnockdownDummy extends TrainingDummy {
  private downT = 0;
  private immuneT = 0;

  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const r = super.receiveHit(hit, ctx);
    if (r.applied && !r.killed && (hit.kind as string) === 'legSweep' && this.downT <= 0 && this.immuneT <= 0) this.downT = KNOCKDOWN.down + KNOCKDOWN.getUp;
    return r;
  }

  override update(ctx: SimContext): void {
    super.update(ctx);
    if (this.downT > 0) {
      this.downT -= ctx.dt;
      this.vel.x = 0;
      this.vel.z = 0;
      if (this.downT <= 0) this.immuneT = KNOCKDOWN.immunity;
    } else this.immuneT = Math.max(0, this.immuneT - ctx.dt);
  }

  override view(): CharacterView {
    const v = super.view();
    if (this.downT <= 0 || !this.alive()) return v;
    const rising = this.downT <= KNOCKDOWN.getUp;
    return {
      ...v,
      anim: (rising ? 'getUp' : 'knockdown') as AnimState,
      animProgress: rising ? 1 - this.downT / KNOCKDOWN.getUp : 1 - (this.downT - KNOCKDOWN.getUp) / KNOCKDOWN.down,
    };
  }

  /** Down (or rising) right now — the POC labels it. */
  isDown(): boolean {
    return this.downT > 0;
  }
}
