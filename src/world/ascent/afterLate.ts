// STONES THAT COME AFTER EVERYTHING (the locks on the level's ridges, a maze's walls): built when every other piece of the journey has
// its id, so they take FRESH ids above the highest one and move none. One place for all of them, `buildJourney`'s block just before the
// stretch: they stand in the unstretched level too and move north with the ground they stand on.
// Until now such stones took ids left unused by cleared trees and rocks; those run out (72 on seeds 3 and 11).
//  WHO MAY USE IT: a step whose pieces nothing built later numbers from. Not a leg's own structures: those are its `late` ones.
//  WHAT IT IS FOR IN THE TESTS: "a leg's late pieces come last" holds for everything but these; the tests that say so leave out exactly the
//  ids listed here (`afterLate`), never a tag.
import type { Level, Solid } from '../../core/contract';

const LISTED = new WeakMap<Level, Map<number, string>>();

/** adds `pieces` in their order with fresh ids; `by` names the step. Their ids. */
export function addAfterLate(level: Level, by: string, pieces: readonly Omit<Solid, 'id'>[]): number[] {
  let id = level.solids.reduce((m, s) => Math.max(m, s.id), 0);
  const list = LISTED.get(level) ?? new Map<number, string>();
  LISTED.set(level, list);
  return pieces.map((p) => {
    level.solids.push({ ...p, id: ++id });
    list.set(id, by);
    return id;
  });
}
/** id → the step that added it */
export const afterLate = (level: Level): ReadonlyMap<number, string> => LISTED.get(level) ?? new Map();
