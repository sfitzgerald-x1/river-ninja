// IS THERE A WAY ON FOOT? One question of one enemy to a ground planner that may need several steps to answer it: the question
// is held until it is answered, and a route counts only if it really comes from the one height to the other, step by step.
// What an answer MEANS for a fight (above all 'unproven') is the asker's own business, in the asker's own file.
import type { Vec3 } from '../../core/math';

/** What this needs of a planner. Each planner's owner hands over a small adapter that puts its answers into these words.
 *  (A planner that keeps its searches from step to step may mix up two askers' searches: then each asker brings its own.) */
export interface WayPlanner {
  /** A walking route from `from` to `to` (feet points, `from` itself left out), or 'none': PROVEN that there is none, 'unknown':
   *  still searching, the same question on the next step goes on with it, 'unproven': given up without a proof either way.
   *  `now`: the sim time of the calling step. */
  path(from: Vec3, to: Vec3, now: number): WayAnswer;
}
export type WayAnswer = Vec3[] | 'none' | 'unknown' | 'unproven';

/** The asker's own state, one object per enemy, never shared: the question it is waiting on (null: none). */
export interface WayAsker {
  held: { from: Vec3; to: Vec3 } | null;
}
export const newWayAsker = (): WayAsker => ({ held: null });

/**
 * Is there a way on foot from `from` to `to`?
 *   'none'      proven that there is none, or the route given does not really come down (or up) from `from`'s height to `to`'s
 *   'unknown'   still searching: ask again on the next step
 *   'unproven'  the search ended without a proof either way
 *   a route     the way, as the planner gave it
 * `rise`: m, the most the height may change between two points of the route, any allowance for rounding included.
 * Which end the search starts from is the caller's choice: a "no" comes quickly from the end with little ground round it.
 * An answer is about the two ends as they were when the question was FIRST asked: while it is held, `from` and `to` are not read.
 * An asker who stops asking before the answer sets `held` to null; otherwise his next question, about another place, is answered
 * for the old one.
 */
export function wayOnFoot(asker: WayAsker, planner: WayPlanner, from: Readonly<Vec3>, to: Readonly<Vec3>, now: number, rise: number): WayAnswer {
  // (the question stands until it is answered, however the two move meanwhile: a new one would start the search over)
  const q = (asker.held ??= { from: { ...from }, to: { ...to } });
  const r = planner.path(q.from, q.to, now);
  if (r === 'unknown') return r;
  asker.held = null;
  if (r === 'none' || r === 'unproven') return r;
  // the way goes from the one HEIGHT to the other, step by step (one at the rim over one at its foot are neighbours in plan:
  // a planner may call that arrived)
  let y = q.from.y;
  for (const p of [...r, q.to]) {
    if (Math.abs(y - p.y) > rise) return 'none';
    y = p.y;
  }
  return r;
}
