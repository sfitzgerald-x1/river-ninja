// THE SHARED TURN (the Mechanics Lead's ruling, 2026-12-22): he reads ONE attack at a time, as against one boss with several
// bodies. In a battle that configures it, from the start of any member's warning until its hit is over (a spell's or a
// shuriken's flight included) no other member begins one; then `gap` seconds of pause. The longest waiter goes next.
//
// This file knows no class and no world. A Squad holds one (`squad.turn`; null = no shared turn: every class as ever).
//   ask       the LAST check before a warning, after the class's own cooldown, range and sight. False: ask again next step
//   begin     the warning starts. A combo is ONE turn: its first warning to its last swing
//   end       the hit is over, called off or interrupted: the pause runs from here
//   mayPress  every step while he is, or would come, within pressing range on foot: may he? False: hold off, or back away
// HOW A BATTLE OPENS (`open`) and WHO STANDS BY (`hold`) are told to it by the battle's runner; without them nothing here differs.
// AN ANSWER to the player's blows is not dropped but OWED (ask with `owed`): the front of the queue, with its full warning.
import { FIXED_DT } from '../../core/contract';

export interface TurnSpec {
  /** s between the end of one attack and the next warning. */
  gap: number;
  /** At most `max` members on foot within `within` m of the player by their own steps. */
  pressing?: { max: number; within: number };
}
/** Battle.opening, as far as the turn goes. */
export interface TurnOpening {
  quiet: number;
  first?: number;
  alone: number;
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
  /** the pressing limit until an opening's `alone`, whatever the battle's own says. */
  alone: { max: 1, within: 6 },
} as const;

const EPS = 1e-9;
interface Waiter {
  /** ready, and refused a turn or a place near him, since */
  since: number;
  last: number;
  /** the step he last asked for a turn (−∞: only for a place) */
  asked: number;
  owed: boolean;
  /** s of warning before the attack he asks for */
  warning: number;
}
interface Opening {
  quietTo: number;
  aloneTo: number;
  /** whose the first turn is (null: nobody's in particular, or it has been had) */
  first: number | null;
  /** he is gone, and nobody has had it: it is the longest warning's */
  longest: boolean;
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

  private opening: Opening | null = null;
  /** Who is in the player's view (read only during an opening). */
  private inView: ReadonlySet<number> = new Set();
  /** Who may neither begin nor press, and until when. */
  private readonly held = new Map<number, number>();

  constructor(readonly spec: TurnSpec) {}

  /** The battle begins now: the quiet, the first turn, and one at a time near him. */
  open(now: number, o: TurnOpening): void {
    this.opening = { quietTo: now + o.quiet, aloneTo: now + o.alone, first: o.first ?? null, longest: false };
    this.inView = new Set();
    this.places.clear();
    this.next = null;
  }
  /** Whoever was to have the first turn is down, or was hurt as it began: while nobody has had it, it is the longest warning's in the
   *  player's view. (Hurt, he may still be the one with the longest warning, and go first after all.) */
  passFirst(): void {
    if (this.opening && this.opening.first !== null) Object.assign(this.opening, { first: null, longest: true });
  }
  /** Who is in the player's view now: handed over every step of an opening. */
  look(inView: ReadonlySet<number>): void {
    this.inView = inView;
  }
  /** `id` neither begins nor presses before `until` (Infinity: until told otherwise), and stands in no queue. */
  hold(id: number, until: number): void {
    this.held.set(id, until);
    this.waiters.delete(id);
    this.places.delete(id);
    if (this.next === id) this.next = null;
  }
  /** The pressing limit in force. */
  limit(now: number): { max: number; within: number } | undefined {
    return this.early(now) ? TURN.alone : this.spec.pressing;
  }
  /** The opening, until its `alone` is over. */
  private early(now: number): Opening | null {
    return this.opening && now < this.opening.aloneTo - EPS ? this.opening : null;
  }
  private isHeld(id: number, now: number): boolean {
    const until = this.held.get(id);
    return until !== undefined && now < until - EPS;
  }
  /** As far as the opening goes: may this one begin now? */
  private opens(id: number, now: number): boolean {
    if (this.opening && now < this.opening.quietTo - EPS) return false;
    const o = this.early(now);
    return !o || (this.inView.has(id) && (o.first === null || o.first === id));
  }

  /** Who holds the turn (null: nobody). */
  current(): number | null {
    return this.holder?.id ?? null;
  }
  /** s `id` has been ready and refused (0: he is not waiting). */
  waited(id: number, now: number): number {
    const w = this.waiters.get(id);
    return w && now - w.last <= TURN.lapse + EPS ? now - w.since : 0;
  }

  /** `warning`: s of warning before this attack (read only when an opening's first turn goes to the longest). */
  ask(id: number, now: number, owed = false, warning = 0): boolean {
    this.step(now);
    if (this.isHeld(id, now)) return false;
    const w = this.wait(id, now);
    // (owed only while he still says so: an answer his class has let expire gives up the front of the queue)
    w.owed = owed || (w.owed && w.asked === now);
    w.asked = now;
    w.warning = warning;
    return this.holder === null && now >= this.freeAt - EPS && this.next === id;
  }

  /** He cannot ask just now, and keeps his place in the queue all the same. It asks for nothing and stops nobody (the next turn goes to one who asked in
   *  the step before). Called only while a star's flinch or the evasion after it runs, or while he holds back for a volley
   *  (docs/mechanics/star-guard.md, 6), nowhere else. */
  keep(id: number, now: number): void {
    const w = this.waiters.get(id);
    if (w && now - w.last <= TURN.lapse + EPS) w.last = now;
  }
  /** `latest`: when this attack must be over at the latest, its flight included. */
  begin(id: number, now: number, latest: number): void {
    this.step(now);
    if (this.holder && this.holder.id !== id) this.stats.clashes++;
    this.holder = { id, latest };
    this.next = null;
    this.waiters.delete(id);
    this.stats.turns++;
    if (this.opening) Object.assign(this.opening, { first: null, longest: false });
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
    if (this.isHeld(id, now)) return false;
    const P = this.limit(now);
    if (!P) return true;
    this.step(now);
    const first = this.early(now)?.first ?? null;
    if (first !== null && id !== first) {
      this.wait(id, now); // (the one place is his who has the first turn, there or not)
      return false;
    }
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
    if (this.places.size < P.max && (id === first || this.firstForPlace(id, now))) {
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
    if (!w || now - w.last > TURN.lapse + EPS) this.waiters.set(id, (w = { since: now, last: now, asked: -Infinity, owed: false, warning: 0 }));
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
    const longest = this.early(now)?.longest ?? false;
    for (const [id, w] of this.waiters) {
      if (w.asked < before - EPS || now - w.asked > 2 * FIXED_DT + EPS) continue;
      if (!this.opens(id, now)) continue;
      const longer: number = longest && best ? w.warning - best.warning : 0;
      const earlier: boolean = !best || (Math.abs(longer) > EPS ? longer > 0
        : w.owed !== best.owed ? w.owed : Math.abs(w.since - best.since) > EPS ? w.since < best.since : id < this.next!);
      if (earlier) {
        best = w;
        this.next = id;
      }
    }
  }
}
