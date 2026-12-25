// Data-only exports shared by world drawing (gardenSeasons.ts) and the palace court builder (templeCourt.ts),
// so render/world never pulls the level builder into the startup bundle (guarded by src/game/levelImports.test.ts).
import type { Decor, Level } from '../../../core/contract';

/** THE DRAWN RECORDS THAT MOVE, as main has them (`LEG4.lake.sakura`, `LEG4.pagoda` and the garden's lanterns in leg4.ts, which cannot be imported here:
 *  it imports the palace), where they stand on main. Of the garden's six lanterns this is the one beside the pagoda. */
export const MAINS: Record<'cherry' | 'pagoda' | 'lantern', Omit<Decor, 'id' | 'leg'>> = {
  cherry: { kind: 'blossom', pos: { x: -7, y: 69, z: 877.3 }, yaw: 0.6, scale: 1.35, seed: 11, tag: 'snow-sakura' },
  pagoda: { kind: 'pagoda', pos: { x: -17, y: 68, z: 848.5 }, yaw: 0, scale: 1.6, seed: 55034, tag: 'landmark' },
  lantern: { kind: 'stoneLantern', pos: { x: -7, y: 68, z: 850 }, yaw: 0, scale: 1, seed: 91317, tag: 'garden' },
};

/** Is the court built in this level? By the gatehouse's own tag. */
export const courtStands = (level: Level): boolean => level.solids.some((s) => s.tag === 'temple-gatehouse');

/** Built height of the palace wall-walk deck (`LADDER.deck` in `kit.ts`). */
export const PALACE_WALK_DECK = 70.5;

/** How far the level stands over the heights the palace was built at: 0 without the new valley and during the build. Read from what is built (every
 *  wall-walk's deck is built at `PALACE_WALK_DECK`, the landing before gate 11's door lower: so the highest of them), not from the lift's own record: a
 *  copied level has lost that record, and every height would be the old one without anybody noticing. */
export function palaceLift(level: Level): number {
  let top = -Infinity;
  for (const s of level.solids) if (s.tag === 'walk-deck') top = Math.max(top, s.box.max.y);
  return top > -Infinity ? Math.round((top - PALACE_WALK_DECK) * 1000) / 1000 : 0;
}
