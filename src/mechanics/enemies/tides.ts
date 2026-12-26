import type { Battle } from '../../core/contract';

type Tides = NonNullable<NonNullable<Battle['acts']>[number]['tides']>;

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

  pending(): boolean {
    return this.next < this.spec.of.length;
  }

  step(now: number, fallen: ReadonlySet<number>, room: number, signSec: number,
    choose: (k: number, late?: string) => { id: string; wall: boolean; fallback: boolean } | undefined,
    sign: (hide: string, ids: number[], fallback?: boolean) => void, arrive: (hide: string, ids: number[], k: number) => void): void {
    const { of, half, halfFirst, opening = 1, lastManSec = 3 } = this.spec;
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
    const rush = canRush && ((halfFirst && (!this.order || this.next <= this.order.first)) || this.mains.every(id => fallen.has(id)));
    if (this.next >= opening && !rush) {
      const first = this.next === opening ? 0 : this.next - 1;
      let survivor: number | undefined;
      for (let i = first; i < this.next; i++) for (const id of of[this.index(i)]) if (!fallen.has(id)) {
        if (survivor !== undefined) return;
        survivor = id;
      }
      if (survivor !== this.last) {
        this.last = survivor;
        this.quietFrom = now;
      }
    }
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
