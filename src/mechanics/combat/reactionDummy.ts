// A training dummy with the RECEIVERS' reactions to the player's base moves (shared KNOCKDOWN / LAUNCH; every enemy
// module implements its own row): a slide attack's leg cut ('legSweep') knocks it down; a launcher (`launch` on the hit)
// throws it up — further air hits juggle it a little less each time (juggleMax lifting hits), it lands into a get-up,
// and knockdown and launch share one immunity clock (no infinite lock). Test / POC stand-in only: nothing in the game
// imports it.
import type { AnimState, CharacterView, HitInfo, SimContext } from '../../core/contract';
import { launchOf, type HitResultEx } from '../shared/damage';
import { TrainingDummy } from '../shared/testing/stubs';
import { KNOCKDOWN, LAUNCH } from '../shared/tuning';

/** The 'launched' anim (contract, PR #54). */
export const LAUNCHED_ANIM: AnimState = 'launched';

export class ReactionDummy extends TrainingDummy {
  private downT = 0;
  private immuneT = 0;
  private launched = false;
  private airborneSeen = false;
  /** Air hits taken during the current launch (the first juggleMax lift it). */
  airHits = 0;
  /** Launches taken in total (tests). */
  launches = 0;

  /** The receiver's own answer (shared `launchable?()`): grounded, with a body, outside its knockdown / launch
   *  immunity, not down or in the air. */
  launchable(): boolean {
    const presence = this.view().presence ?? 1;
    const bodyless = (this as unknown as { noBodyContact?: boolean }).noBodyContact === true;
    return this.alive() && this.onGround && !bodyless && presence >= 0.5 && this.downT <= 0 && this.immuneT <= 0 && !this.launched;
  }

  private get onGround(): boolean {
    return (this as unknown as { grounded: boolean }).grounded;
  }

  override receiveHit(hit: HitInfo, ctx: SimContext): HitResultEx {
    const wasGround = this.onGround;
    const r = super.receiveHit(hit, ctx);
    if (!r.applied || r.killed) return r;
    const free = this.downT <= 0 && this.immuneT <= 0 && !this.launched;
    if (this.launched) {
      // a juggle: lifts a little less each time, only the first juggleMax air hits lift at all
      if (this.airHits < LAUNCH.juggleMax) this.vel.y = Math.max(this.vel.y, LAUNCH.juggleVy * Math.pow(LAUNCH.juggleFalloff, this.airHits));
      this.airHits++;
    } else if (launchOf(hit) > 0 && wasGround && free) {
      this.launched = true;
      this.airborneSeen = false;
      this.airHits = 0;
      this.launches++;
      this.vel.y = launchOf(hit);
      this.vel.x *= 0.3;
      this.vel.z *= 0.3;
    } else if ((hit.kind as string) === 'legSweep' && free) this.downT = KNOCKDOWN.down + KNOCKDOWN.getUp;
    return r;
  }

  override update(ctx: SimContext): void {
    super.update(ctx);
    if (this.launched) {
      if (!this.onGround) this.airborneSeen = true;
      else if (this.airborneSeen && this.vel.y <= 0) {
        this.launched = false;
        this.downT = LAUNCH.landGetUp; // lands into its get-up, then the shared immunity
      }
      return;
    }
    if (this.downT > 0) {
      this.downT -= ctx.dt;
      this.vel.x = 0;
      this.vel.z = 0;
      if (this.downT <= 0) this.immuneT = KNOCKDOWN.immunity;
    } else this.immuneT = Math.max(0, this.immuneT - ctx.dt);
  }

  override view(): CharacterView {
    const v = super.view();
    if (!this.alive()) return v;
    if (this.launched) return { ...v, anim: LAUNCHED_ANIM };
    if (this.downT <= 0) return v;
    const rising = this.downT <= KNOCKDOWN.getUp;
    return {
      ...v,
      anim: (rising ? 'getUp' : 'knockdown') as AnimState,
      animProgress: rising ? 1 - this.downT / KNOCKDOWN.getUp : 1 - (this.downT - KNOCKDOWN.getUp) / KNOCKDOWN.down,
    };
  }

  /** Down, rising or in the air right now — the POC labels it. */
  isDown(): boolean {
    return this.downT > 0 || this.launched;
  }
  isLaunched(): boolean {
    return this.launched;
  }
}
