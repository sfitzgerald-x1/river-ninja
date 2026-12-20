// THE NO-IDLE METER (the forest bench's): how long an awake PURSUING group goes without doing anything at a STANDING player
// in its sight. "Doing something" is PROGRESS, never time spent in a state: a member whose sequence phase changed or whose
// phase timer advanced this tick (a recovery frozen with its timer held at 0 is not progress), or the player's landed hit on
// a member of the measured group (an exchange going on — a hit on any other phantom is not). Pure: the bench feeds it one
// frame per sim step; its tests feed it synthetic frames.

/** One pursuing member as the meter sees it on a frame. */
export interface IdleMember {
  id: number;
  groupId: number;
  /** its sequence phase ('none' when it is in no sequence) */
  seq: string;
  /** its phase timer (s) */
  seqT: number;
  /** it can see the player this frame */
  sees: boolean;
}

export class IdleMeter {
  private prev = new Map<number, { seq: string; seqT: number }>();
  private lastActive = 0;
  private started = false;
  /** the longest idle measured (s), and when / where it happened */
  max = 0;
  maxAt = '';

  /**
   * One frame at time `t`: the awake PURSUING members (none → the meter rests), whether the player stands (on the ground),
   * and the target ids of the player's landed hits since the last frame.
   */
  frame(t: number, pursuing: readonly IdleMember[], playerGrounded: boolean, hitTargets: readonly number[], note = ''): void {
    let progress = false;
    for (const m of pursuing) {
      const p = this.prev.get(m.id);
      if (m.seq !== 'none' && (!p || p.seq !== m.seq || m.seqT > p.seqT + 1e-9)) progress = true;
    }
    for (const m of pursuing) this.prev.set(m.id, { seq: m.seq, seqT: m.seqT });
    const ids = new Set(pursuing.map((m) => m.id));
    const exchange = hitTargets.some((id) => ids.has(id));
    const seen = pursuing.some((m) => m.sees);
    if (!pursuing.length || !this.started || progress || exchange || !seen || !playerGrounded) {
      this.lastActive = t;
      this.started = pursuing.length > 0;
      return;
    }
    const idle = t - this.lastActive;
    if (idle > this.max) {
      this.max = idle;
      this.maxAt = note;
    }
  }
}
