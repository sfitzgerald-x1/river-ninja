// THE SLICE's RUN (the Lead's rule B, final form, for the Shogun's rush and the heavy's thrust): "the run is main's run
// with only the damage taken out". Every run tick the OLD point-first capsule test still runs, in main's order, with main's
// one-hit-per-body record. A body it touches that the receiver would REFUSE gets main's exact delivery (so perfectDodge,
// the riposte, the deflect and mercy happen as on main) and is SPARED by the finisher; a body it would have LANDED on is
// WITHHELD (nothing applied during the run) and cut at contact by the ordinary rule. A body the capsule's PLAN footprint
// covered but that it never touched in 3-D (a jump over the blade) is spared: main never hit it.
import type { Actor } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';

/** Counters the run pins read (a hit that LANDS during a run tick means the prediction below was wrong). */
export const RUN_LEDGER_STATS = { landedDuringRun: 0, refusedDuringRun: 0 };

/**
 * Would `t` REFUSE a damaging hit delivered now? The receiver's own checks, in main's order (the player's receiveHit:
 * not alive; stepping out of the spawn swipe; a roll's / air dash's i-frames; Berserk; mercy; a Phase step's / a
 * finisher's / an assassination's protection — the test stub's: i-frames, mercy, the directive). ONE function: when the
 * shared `conditional` hit lands it becomes the receiver's own answer.
 */
export function wouldRefuse(t: Actor): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = t as any;
  if (!t.alive()) return true;
  if (a.spawning) return true;
  if (a.body?.dodgeInvulnerable ?? a.dodgeInvulnerable) return true;
  if (a.berserk) return true;
  if ((a.health?.invuln ?? 0) > 0) return true;
  if (a.directive?.invulnerable) return true;
  return false;
}

/** Does the capsule a→b (radius r) cover the box's FOOTPRINT (horizontally, any height)? */
export function planCovers(a: Vec3, b: Vec3, r: number, box: Box3): boolean {
  // the distance from the segment to the rectangle, in x/z: sample the segment finely against the clamped rectangle
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(len / 0.05));
  for (let k = 0; k <= n; k++) {
    const x = a.x + (dx * k) / n;
    const z = a.z + (dz * k) / n;
    const qx = Math.min(Math.max(x, box.min.x), box.max.x);
    const qz = Math.min(Math.max(z, box.min.z), box.max.z);
    if ((qx - x) ** 2 + (qz - z) ** 2 <= r * r + 1e-12) return true;
  }
  return false;
}

/** One run's record, per body. */
export class RunLedger {
  /** refused on a run tick (main's delivery happened): spared by the finisher */
  readonly refused = new Set<number>();
  /** main would have landed on a run tick: withheld, cut at contact by the ordinary rule */
  readonly withheld = new Set<number>();
  /** touched by the 3-D capsule on some run tick */
  readonly touched = new Set<number>();
  /** covered by the capsule's plan footprint on some run tick */
  readonly planned = new Set<number>();
  clear(): void {
    this.refused.clear();
    this.withheld.clear();
    this.touched.clear();
    this.planned.clear();
  }
  /** Spared by the finisher: refused during the run, or passed over / under without a touch. */
  spared(id: number): boolean {
    return this.refused.has(id) || (this.planned.has(id) && !this.touched.has(id));
  }
}
