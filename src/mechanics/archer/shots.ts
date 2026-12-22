// Squad shot spacing (plan §9.2 "arrows of one squad arrive ≥ 0.8 s apart"): one small book per Squad — and a Squad
// is per groupId PER SIMULATION (enemies/squad.ts squadFor keys squads by the Sim's PhysicsWorld), so two Sims never
// share reservations. Each archer holds at most one reservation: the predicted ARRIVAL interval of its next / current arrow
// (early body contact … arrival at the target's centre).
// Entries of dead archers are kept (an arrow already loosed still arrives); stale ones are in the past and never clash.
import type { Squad } from '../enemies';

export class ShotBook {
  /** archer id → reserved arrival INTERVAL (sim seconds: early body contact … centre arrival) of its arrow. */
  readonly arrivals = new Map<number, { from: number; to: number }>();

  /** May `id` land an arrow over [from, to]: every other archer's arrow at least `spacing` s away (interval gap)? */
  canLand(id: number, from: number, to: number, spacing: number): boolean {
    for (const [m, o] of this.arrivals) if (m !== id && Math.max(0, o.from - to, from - o.to) < spacing) return false;
    return true;
  }
  reserve(id: number, from: number, to: number): void {
    this.arrivals.set(id, { from, to });
  }
  cancel(id: number): void {
    this.arrivals.delete(id);
  }
}

const books = new WeakMap<Squad, ShotBook>();
/** (tests) this module's shared state, for legalshot's full-state comparison against main */
export const SHOTS_SHARED = { books };

/** The shot book of a squad (created on first use). */
export function shotBookFor(squad: Squad): ShotBook {
  let b = books.get(squad);
  if (!b) books.set(squad, (b = new ShotBook()));
  return b;
}
