// THE NO-IDLE METER (the forest bench's; the Mechanics Lead's ruling): the gap from the END of one bounded attack attempt of
// an awake PURSUING group to the START of its next, while a STANDING player is in its sight.
//   An attempt runs from its start (its portal's vanish beginning, or a tell) through its strike to the END OF ITS RECOVERY;
//   a member inside one is credited only on frames where its phase TIMER ADVANCES within the same phase — a phase churning
//   at timer 0, a 'limbo' that retries its rest spot, and a recovery frozen at 0 earn nothing. Progress events (an attempt
//   starting, an arrival, a tell, a strike, a hit landed on the player) by a member of the measured group count too.
//   The bound is BY GROUP SIZE: while two or more members live, a gap ≤ 3.0 s; for the LAST living member, ≤ its own
//   cooldown + 1.5 s (the 1.5 s: the player's interruptions at the moment it could start) — a lone phantom's ordinary rhythm
//   (strike → recovery → cooldown) is not idleness.
// Pure: the bench feeds it one frame per sim step; its tests feed it synthetic frames.

/** One LIVING member of the measured pursuing group, as the meter sees it on a frame. */
export interface IdleMember {
  id: number;
  /** it can see the player this frame */
  sees: boolean;
  /** its sequence phase ('none' when it is in no sequence) */
  seq: string;
  /** its phase timer (s) */
  seqT: number;
  /** the cooldown left before its next attempt may start (s) */
  cooldown: number;
}

/** A progress event of a frame: what a phantom (`actorId`) did. */
export interface IdleEvent {
  kind: 'start' | 'arrive' | 'tell' | 'strike' | 'hit';
  actorId: number;
}

/** The lone survivor's allowance beyond its own cooldown (s): the player's interruptions at the moment it could start. */
export const LONE_GRACE = 1.5;
/** A group of two or more: the longest gap between attempts (s). */
export const GROUP_BOUND = 3.0;

export class IdleMeter {
  private prev = new Map<number, { seq: string; seqT: number }>();
  private lastBusy = 0;
  private started = false;
  /** the cooldown the lone survivor began its current gap with (s), or null while two or more live */
  private loneCooldown: number | null = null;
  /** the longest gap while two or more members lived (s) */
  maxGroup = 0;
  maxGroupAt = '';
  /** the longest gap of a LAST living member (s), and the most it exceeded its own bound by (s; ≤ 0 = within) */
  maxLone = 0;
  loneExcess = -Infinity;
  maxLoneAt = '';

  frame(t: number, living: readonly IdleMember[], playerGrounded: boolean, events: readonly IdleEvent[], note = ''): void {
    const ids = new Set(living.map((m) => m.id));
    let busy = events.some((e) => ids.has(e.actorId));
    for (const m of living) {
      const p = this.prev.get(m.id);
      if (m.seq !== 'none' && m.seq !== 'limbo' && p && p.seq === m.seq && m.seqT > p.seqT + 1e-9) busy = true;
    }
    for (const m of living) this.prev.set(m.id, { seq: m.seq, seqT: m.seqT });
    const seen = living.some((m) => m.sees);
    if (!living.length || !this.started || busy || !seen || !playerGrounded) {
      this.lastBusy = t;
      this.started = living.length > 0;
      this.loneCooldown = null;
      return;
    }
    const gap = t - this.lastBusy;
    if (living.length >= 2) {
      this.loneCooldown = null;
      if (gap > this.maxGroup) {
        this.maxGroup = gap;
        this.maxGroupAt = note;
      }
    } else {
      // (its bound: the cooldown it entered this gap with + LONE_GRACE)
      if (this.loneCooldown === null) this.loneCooldown = living[0].cooldown + gap;
      const excess = gap - (this.loneCooldown + LONE_GRACE);
      if (gap > this.maxLone) this.maxLone = gap;
      if (excess > this.loneExcess) {
        this.loneExcess = excess;
        this.maxLoneAt = `${note} (its cooldown ${this.loneCooldown.toFixed(2)} s, bound ${(this.loneCooldown + LONE_GRACE).toFixed(2)} s)`;
      }
    }
  }
}
