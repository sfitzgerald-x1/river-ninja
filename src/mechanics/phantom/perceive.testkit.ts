// WHAT HE NOTICES, AND WHEN HE ROLLS (test-only): the forest runner's perception models (huntforest.bench.test.ts, P_SEE) as
// the `notice` part of the combat coder's shared fighter (combat/fighter.ts: `Notice`, `StrikeNow`; matched by shape, so
// nothing here imports it). For white assassins with their drawn marks OFF: a strike's ink puff and its body are all there is.
// Asked on EVERY step while a strike is open: when he rolls (s) and which way, or null (nothing noticed so far).
import type { Vec3 } from '../../core/math';
import { sees, seesPuff, type SightNow } from './seen.testkit';

export interface StrikeSeen extends SightNow {
  id: number;
  t: number;
  shownAt: number;
  launchesAt: number | null;
  landsAt: number;
  arrival: Vec3 | null;
  /** one number in [0, 1) for this strike, the same whatever model runs */
  u: number;
}
export type Rolls = (s: StrikeSeen) => { at: number; way: 'in' | 'moving' } | null;

/** the press he aims for: this long before the cut (± `JITTER`), the middle of the time a roll covers it (0.03–0.30 s) */
export const PRESS_BEFORE = 0.17;
export const JITTER = 0.05;
const due = (s: StrikeSeen) => s.landsAt - PRESS_BEFORE + (s.u * 2 - 1) * JITTER;

/** THE CONTROL: told of every strike, timed as below. */
export const told: Rolls = (s) => ({ at: due(s), way: 'in' });
/** B-HUMAN, TIMED: only a strike he SEES (its body, or its puff until it leaps), never sooner than `react` s after he first
 *  does. `react` 0 = the ceiling (B). One of these for each fight: it remembers what he has seen. */
export function seen(react = 0.25): Rolls {
  const first = new Map<string, number>();
  return (s) => {
    const k = `${s.id}/${s.shownAt}`;
    if (!first.has(k)) {
      const puff = s.arrival !== null && (s.launchesAt === null || s.t < s.launchesAt) && seesPuff(s, s.arrival);
      if (!puff && !sees(s)) return null;
      first.set(k, s.t);
    }
    return { at: Math.max(due(s), first.get(k)! + react), way: 'in' };
  };
}
