import type { Battle } from '../../core/contract';

type Tides = NonNullable<NonNullable<Battle['acts']>[number]['tides']>;

// Only tides with a breath discount strays. Keep four one-second distance samples, not a second path search.
const LOST_SEC = 12, CLOSING_METRES = 4, WINDOW_SEC = 4;
interface Pursuit { reached: number; nearest: number; sampleAt: number; distances: number[]; closing: boolean }

/** An opening of several fours is one wave. Every sign reserves the next four places,
 * even while the previous wave's survivor is still fighting. Time is the runner's fighting clock. */
export class TideChain {
  private next = 0;
  private readonly signed = new Map<number, string>();
  place(k: number): string { return this.signed.get(k) ?? this.spec.from[k]; }
  private readyAt = 0;
  private renewAt = 0;
  private halfAt?: number;
  private last?: number;
  private quietFrom = 0;
  private signAt?: number;
  private beforeFinal?: number[];
  private readonly pursuit = new Map<number, Pursuit>();
  private readonly lost = new Map<number, number>();
  // A second entrance never puts a pursuer back on the tide's books.
  private readonly returns = new Map<number, number>();
  due = false;

  constructor(readonly spec: Tides, private readonly mains: readonly number[]) {}

  // next counts arrivals. Only the unsigned tail moves; callers, signs, fan and
  // hand-back always see original tide indexes. Rotate once, never edit level data.
  private order?: { keys: number[]; first: number };
  private index(i: number): number { return this.order?.keys[i] ?? i; }
  observeHalf(now: number, fallen: ReadonlySet<number>): void {
    const { half } = this.spec;
    if (half && this.halfAt === undefined && half.allFallen.every(id => fallen.has(id))) this.halfAt = now + (half.after ?? 0);
  }

  /** Only a filmed opening may split. Seat the blades, then the company, then the fourths.
   * The opening remains one wave even if its last members enter much later. */
  entrance(room: number, company: number, called: ReadonlyMap<number, number>,
    admit: (k: number, ids: number[]) => void): boolean {
    const { of, opening = 1 } = this.spec;
    if (!this.spec.entrance || this.next >= opening) return false;
    const groups = of.slice(0, opening).map(() => [] as number[]);
    const take = (k: number, id: number) => {
      if (called.has(id) || room <= 0) return;
      groups[k].push(id);
      room--;
    };
    for (let k = 0; k < opening; k++) for (const id of of[k].slice(0, 3)) take(k, id);
    room -= company;
    for (let k = 0; k < opening; k++) take(k, of[k][3]);
    groups.forEach((ids, k) => { if (ids.length) admit(k, ids); });
    this.due = of.slice(0, opening).some(ids => ids.some(id => !called.has(id)));
    if (!this.due) this.next = opening;
    return true;
  }

  activity(id: number, now: number): void {
    if (id === this.last) this.quietFrom = now;
  }

  /** Before clear AND before seating anyone, including a split entrance. A wall four already admitted keep their way down. */
  stopIfWon(fallen: ReadonlySet<number>, called: ReadonlyMap<number, number>): void {
    const { endWithMains, lastAlways, of, opening = 1 } = this.spec;
    if (!endWithMains || !this.pending() || this.beforeFinal || !this.mains.length || !this.mains.every(id => fallen.has(id))) return;
    const last = of.length - 1;
    if (!lastAlways || (this.order?.keys.indexOf(last) ?? last) < this.next) {
      this.next = of.length;
      this.due = false;
      return;
    }
    // Skip the unsigned tail and any middle sign, not the current wave's wait or its breath.
    // In a split entrance only those actually admitted can keep the last four waiting.
    const wave = this.next <= opening ? of.slice(0, opening).flat() : of[this.index(this.next - 1)];
    this.beforeFinal = wave.filter(id => called.has(id));
    this.order = undefined;
    this.next = last;
    this.due = this.signed.has(last); // keep the final sign's own deadline if already showing
  }

  /** At most one four beyond maxAlive. Only current loss frees a place, never a quiet survivor. */
  freePlaces(living: readonly number[]): number {
    if (!this.lost.size) return 0;
    let free = 0;
    for (const id of living) if (this.lost.has(id) && ++free === 4) break;
    return free;
  }

  /** A led crossing is not pursuit. Start again at hand-back; keep the actual body and its place under maxAlive. */
  track(id: number, now: number, admitted: number, distance: number, near: boolean, led: boolean): void {
    let p = this.pursuit.get(id);
    if (!p) {
      const start = this.returns.has(id) ? now : admitted;
      p = { reached: start, nearest: distance, sampleAt: start + 1, distances: [distance], closing: false };
      this.pursuit.set(id, p);
    }
    if (led) {
      p.sampleAt = now + 1;
      p.distances.length = 1;
      p.distances[0] = distance;
      p.closing = false;
    }
    // Keep the last full metre gained, not the last frame. A detour spends that grace;
    // pacing over the same ground never earns it twice. Still check closing after a retreat.
    if (distance <= p.nearest - 1 + 1e-9 && Number.isFinite(distance)) {
      p.nearest = distance;
      p.reached = now;
    }
    if (led || near) p.reached = now;
    if (now >= p.sampleAt - 1e-9) {
      if (p.distances.length === WINDOW_SEC) p.closing = p.distances.shift()! - distance >= CLOSING_METRES - 1e-9;
      p.distances.push(distance);
      p.sampleAt += 1;
    }
    if (p.closing || now < p.reached + LOST_SEC - 1e-9) this.lost.delete(id);
    else if (!this.lost.has(id)) this.lost.set(id, now);
  }

  /** Reuse the bow's successful draw check; no extra sight or flight probe. */
  inReach(id: number, now: number): void {
    const p = this.pursuit.get(id);
    if (p) {
      p.reached = now;
      this.lost.delete(id);
    }
  }

  counts(id: number): boolean { return !this.lost.has(id) && !this.returns.has(id); }

  canReturn(id: number, now: number): boolean {
    const since = this.lost.get(id);
    return since !== undefined && now >= since + 8 - 1e-9 && (this.returns.get(id) ?? 0) < 2;
  }

  returned(id: number): void {
    this.returns.set(id, (this.returns.get(id) ?? 0) + 1);
    this.lost.delete(id);
    this.pursuit.delete(id); // start the next 12 s from this landing, not the old admission
  }

  pending(): boolean {
    return this.next < this.spec.of.length;
  }

  /** Run before ANY admission. A breath starts once, even if the next half isn't unlocked yet. */
  breathing(now: number, fallen: ReadonlySet<number>): boolean {
    const { breathSec, opening = 1, lastManSec = 3 } = this.spec;
    if (breathSec === undefined || !this.pending() || this.next < opening) return false;
    if (this.signAt === undefined) {
      if (!this.downToOne(now, fallen) || (this.last !== undefined && now < this.quietFrom + lastManSec - 1e-9)) return false;
      this.last = undefined;
      this.signAt = now + breathSec;
    }
    return now < this.signAt - 1e-9;
  }

  /** A wall four are admitted at the START of their sign. Keep the crowd waiting
   * until the descent starts, even for a final four with no pending successor. */
  reserved(now: number): boolean {
    return (this.signAt !== undefined && this.pending()) || (this.spec.breathSec !== undefined && now < this.readyAt - 1e-9);
  }

  private downToOne(now: number, fallen: ReadonlySet<number>): boolean {
    const first = !this.beforeFinal && this.next === (this.spec.opening ?? 1) ? 0 : this.next - 1;
    let survivor: number | undefined;
    for (let i = first; i < this.next; i++) for (const id of this.beforeFinal ?? this.spec.of[this.index(i)]) if (!fallen.has(id) && this.counts(id)) {
      if (survivor !== undefined) return false;
      survivor = id;
    }
    if (survivor !== this.last) {
      this.last = survivor;
      this.quietFrom = now;
    }
    return true;
  }

  step(now: number, fallen: ReadonlySet<number>, room: number, signSec: number,
    choose: (k: number, late?: string) => { id: string; wall: boolean; fallback: boolean } | undefined,
    sign: (hide: string, ids: number[], fallback?: boolean) => void, arrive: (hide: string, ids: number[], k: number) => void): void {
    const { of, opening = 1, lastManSec = 3, breathSec } = this.spec;
    const half = this.beforeFinal ? undefined : this.spec.half, halfFirst = this.beforeFinal ? undefined : this.spec.halfFirst;
    if (!this.pending()) return;
    const second = this.halfAt !== undefined && now >= this.halfAt - 1e-9;
    if (halfFirst && half && this.next >= opening && this.halfAt !== undefined && !this.order) {
      if (!second && !this.signed.has(this.next)) {
        this.due = false; // no new sand signs or reservations during `after`
        return;
      }
      if (second) {
        const first = this.next + (this.signed.has(this.next) ? 1 : 0);
        const keys = of.map((_, i) => i);
        this.order = { first, keys: [...keys.slice(0, first), ...keys.slice(half.from), ...keys.slice(first, half.from)] };
      }
    }
    const head = this.index(this.next), signed = this.signed.has(head);
    const late = this.order && half && head < half.from ? halfFirst?.late : undefined;
    // Finish the signed sand tide, then give the lake its first sign. Once all
    // mains fall, only space and the preceding sign can hold the chain up.
    const canRush = halfFirst ? this.halfAt !== undefined : this.spec.afterMains && this.mains.length > 0;
    const rush = breathSec === undefined && canRush && ((halfFirst && (!this.order || this.next <= this.order.first)) || this.mains.every(id => fallen.has(id)));
    if (this.next >= opening && !rush && (breathSec === undefined ? !this.downToOne(now, fallen) : this.signAt === undefined)) return;
    if (half && head >= half.from && !second) return;
    const end = Math.max(opening, this.next + 1);
    if (!signed) {
      this.due = true;
      // A wall four are admitted as their sign starts. They still own its full time.
      if (((halfFirst || rush) && now < this.readyAt - 1e-9) || (rush && room < 4)) return;
      for (let i = this.next; i < end; i++) {
        const k = this.index(i), choice = choose(k, late);
        if (!choice) return;
        const { id, wall, fallback } = choice;
        // The four on a wall ARE the sign: no room, no sign. Their way down runs on
        // the shell's clock, even if the preceding fighter opens another warning.
        if (wall && room < 4) return;
        this.readyAt = this.renewAt = now + signSec;
        this.signed.set(k, id);
        sign(id, [...of[k]], fallback);
        if (wall) {
          arrive(id, [...of[k]], k);
          this.next++;
          this.signAt = undefined;
          this.last = undefined;
          this.due = false;
          return;
        }
      }
    }
    if (now >= this.readyAt - 1e-9 && (rush || this.last === undefined || now >= this.quietFrom + lastManSec - 1e-9)) {
      while (this.next < end && room >= 4) {
        const k = this.index(this.next);
        arrive(this.place(k), [...of[k]], k);
        room -= 4;
        this.next++;
        this.signAt = undefined;
        this.last = undefined;
      }
      this.due = this.next < end;
      // No dead tick between signs. The new sign has its own full duration.
      if (rush && !this.due) return this.step(now, fallen, room, signSec, choose, sign, arrive);
    }
    // Refresh only the signs still waiting; a refresh is not another three-second delay.
    if (this.due && now >= this.renewAt - 1e-9) {
      for (let i = this.next; i < end; i++) {
        const k = this.index(i);
        sign(this.place(k), [...of[k]]);
      }
      this.renewAt = now + signSec;
    }
  }
}
