// THE SHARED TURN (the Mechanics Lead's ruling, 2026-12-22): he reads ONE attack at a time, as against one boss with several
// bodies. In a battle that configures it, from the start of any member's warning until its hit is over (a spell's or a
// shuriken's flight included) no other member begins one; then `gap` seconds of pause. The longest waiter goes next.
//
// This file knows no class and no world. A Squad holds one (`squad.turn`; null = no shared turn: every class as ever).
//   ask       the LAST check before a warning, after the class's own cooldown, range and sight. False: ask again next step
//   begin     the warning starts. A combo is ONE turn: its first warning to its last swing
//   end       the hit is over, called off or interrupted: the pause runs from here
//   mayPress  every step while he is, or would come, within pressing range on foot: may he? False: hold off, or back away
// AN ANSWER to the player's blows is not dropped but OWED (ask with `owed`): the front of the queue, with its full warning.
import { FIXED_DT } from '../../core/contract';

export interface TurnSpec {
  /** s between the end of one attack and the next warning. */
  gap: number;
  /** At most `max` members on foot within `within` m of the player by their own steps. */
  pressing?: { max: number; within: number };
}

export const TURN = {
  /** s a waiter may stop asking (he lost sight for a moment, stepped out of range) without losing his place in the queue. */
  lapse: 0.5,
  /** s a member keeps his place near the player without having had a turn, while another wants it. */
  pressFor: 6,
  /** m beyond `within` at which one who backs away is out, and his place free (not on the line itself: a knock would bring him back in). */
  clear: 0.5,
  /** s without getting farther away after which one told to back away no longer fills his place: the player keeps after him. */
  backAway: 3,
} as const;

const EPS = 1e-9;
interface Waiter {
  /** ready, and refused a turn or a place near him, since */
  since: number;
  last: number;
  /** the step he last asked for a turn (−∞: only for a place) */
  asked: number;
  owed: boolean;
}
interface Place {
  since: number;
  last: number;
  served: boolean;
  /** told to back away: when he last got farther off (NaN: he has not been told) */
  leaving: number;
  far: number;
}

export class SharedTurn {
  private holder: { id: number; latest: number } | null = null;
  private freeAt = -Infinity;
  private readonly waiters = new Map<number, Waiter>();
  private readonly places = new Map<number, Place>();
  /** The current step, and who may begin in it: settled from the step before, so the order of updates decides nothing. */
  private stepAt = -Infinity;
  private next: number | null = null;
  /** `overran`: turns that no one ended by `latest`; `clashes`: a begin while another held the turn. Both must stay 0. */
  readonly stats = { turns: 0, overran: 0, clashes: 0 };

  constructor(readonly spec: TurnSpec) {}

  /** Who holds the turn (null: nobody). */
  current(): number | null {
    return this.holder?.id ?? null;
  }
  /** s `id` has been ready and refused (0: he is not waiting). */
  waited(id: number, now: number): number {
    const w = this.waiters.get(id);
    return w && now - w.last <= TURN.lapse + EPS ? now - w.since : 0;
  }

  ask(id: number, now: number, owed = false): boolean {
    this.step(now);
    const w = this.wait(id, now);
    // (owed only while he still says so: an answer his class has let expire gives up the front of the queue)
    w.owed = owed || (w.owed && w.asked === now);
    w.asked = now;
    return this.holder === null && now >= this.freeAt - EPS && this.next === id;
  }

  /** `latest`: when this attack must be over at the latest, its flight included. */
  begin(id: number, now: number, latest: number): void {
    this.step(now);
    if (this.holder && this.holder.id !== id) this.stats.clashes++;
    this.holder = { id, latest };
    this.next = null;
    this.waiters.delete(id);
    this.stats.turns++;
  }

  end(id: number, now: number): void {
    if (this.holder?.id !== id) return;
    this.holder = null;
    this.freeAt = now + this.spec.gap;
    const p = this.places.get(id);
    if (p) p.served = true;
  }

  /** He died, was removed or gave the fight up. */
  drop(id: number, now = this.stepAt): void {
    this.end(id, now);
    this.waiters.delete(id);
    this.places.delete(id);
    if (this.next === id) this.next = null;
  }

  /** `dist`: his distance from the player now. */
  mayPress(id: number, now: number, dist: number): boolean {
    const P = this.spec.pressing;
    if (!P) return true;
    this.step(now);
    const own = this.places.get(id);
    if (own) {
      own.last = now;
      if (Number.isNaN(own.leaving)) return true;
      if (this.holder?.id === id) {
        own.leaving = now; // (he finishes what he has begun, then goes)
        return true;
      }
      if (dist > own.far + 0.2) [own.far, own.leaving] = [dist, now];
      if (dist >= P.within + TURN.clear || now - own.leaving > TURN.backAway) this.places.delete(id);
      return false;
    }
    if (this.places.size < P.max && this.firstForPlace(id, now)) {
      this.places.set(id, { since: now, last: now, served: false, leaving: NaN, far: 0 });
      return true;
    }
    this.wait(id, now);
    // no place is free: who has had his turn makes room, the longest there first; else who has stood there long enough
    if (this.places.size >= P.max && ![...this.places.values()].some((p) => !Number.isNaN(p.leaving))) {
      let out: Place | null = null;
      for (const [k, p] of this.places) {
        if (k === this.holder?.id || (!p.served && now - p.since < TURN.pressFor)) continue;
        if (!out || p.since < out.since) out = p;
      }
      if (out) out.leaving = now;
    }
    return false;
  }

  private wait(id: number, now: number): Waiter {
    let w = this.waiters.get(id);
    if (!w || now - w.last > TURN.lapse + EPS) this.waiters.set(id, (w = { since: now, last: now, asked: -Infinity, owed: false }));
    w.last = now;
    return w;
  }
  /** Nobody who holds no place has waited longer for one. */
  private firstForPlace(id: number, now: number): boolean {
    const mine = this.waiters.get(id)?.since ?? now;
    for (const [k, w] of this.waiters) {
      if (k === id || this.places.has(k) || w.asked > -Infinity || now - w.last > 2 * FIXED_DT + EPS) continue;
      if (w.since < mine - EPS || (Math.abs(w.since - mine) <= EPS && k < id)) return false;
    }
    return true;
  }
  /** Once per step, at its first call. */
  private step(now: number): void {
    if (now <= this.stepAt + EPS) return;
    const before = this.stepAt;
    this.stepAt = now;
    if (this.holder && now > this.holder.latest + EPS) {
      this.stats.overran++;
      this.end(this.holder.id, now);
    }
    for (const [id, w] of this.waiters) if (now - w.last > TURN.lapse + EPS) this.waiters.delete(id);
    for (const [id, p] of this.places) if (now - p.last > 2 * FIXED_DT + EPS && id !== this.holder?.id) this.places.delete(id);
    // the next one: of those who asked in the step before, first the owed, then the longest waiter (the lower id on a tie)
    this.next = null;
    let best: Waiter | null = null;
    for (const [id, w] of this.waiters) {
      if (w.asked < before - EPS || now - w.asked > 2 * FIXED_DT + EPS) continue;
      const earlier = !best || (w.owed !== best.owed ? w.owed : Math.abs(w.since - best.since) > EPS ? w.since < best.since : id < this.next!);
      if (earlier) {
        best = w;
        this.next = id;
      }
    }
  }
}
