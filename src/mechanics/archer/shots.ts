// Squad shot spacing (plan §9.2 "arrows of one squad arrive ≥ 0.8 s apart"): one small book per Squad — and a Squad
// is per groupId PER SIMULATION (enemies/squad.ts squadFor keys squads by the Sim's PhysicsWorld), so two Sims never
// share reservations. Each archer holds at most one reservation: the predicted ARRIVAL time of its next / current arrow.
// Entries of dead archers are kept (an arrow already loosed still arrives); stale ones are in the past and never clash.
import type { Squad } from '../enemies';

export class ShotBook {
  /** archer id → predicted arrival time (sim seconds) of its reserved arrow. */
  readonly arrivals = new Map<number, number>();

  /** May `id` land an arrow at `at`: no other archer's arrow within `spacing` s of it? */
  canLand(id: number, at: number, spacing: number): boolean {
    for (const [m, t] of this.arrivals) if (m !== id && Math.abs(t - at) < spacing) return false;
    return true;
  }
  reserve(id: number, at: number): void {
    this.arrivals.set(id, at);
  }
  cancel(id: number): void {
    this.arrivals.delete(id);
  }
  /** The earliest time ≥ `from` at which `id` could land an arrow (for waiting, debug). */
  nextFree(id: number, from: number, spacing: number): number {
    let t = from;
    for (let guard = 0; guard < 16; guard++) {
      let moved = false;
      for (const [m, at] of this.arrivals) {
        if (m === id || Math.abs(at - t) >= spacing) continue;
        t = at + spacing;
        moved = true;
      }
      if (!moved) return t;
    }
    return t;
  }
}

const books = new WeakMap<Squad, ShotBook>();

/** The shot book of a squad (created on first use). */
export function shotBookFor(squad: Squad): ShotBook {
  let b = books.get(squad);
  if (!b) books.set(squad, (b = new ShotBook()));
  return b;
}
