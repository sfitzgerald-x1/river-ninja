// THE SAVE BETWEEN TWO SEASONS of the temple garden's battle. Pure: no three, no DOM. `RunSave.gardenSeasons` says how many seasons are won, always in their
// order (1 spring, 2 summer, 3 autumn, 4 winter); everything a load needs follows from that number alone:
//   - he stands in the middle of the seal, looking at the next season's door (all four won: at the temple's gate);
//   - the doors of the seasons he has won stand open, and nobody of those seasons is there;
//   - the Shogun's opening scene counts as seen.
// It is written only between two seasons, once he is healed: never in a fight.
import { yawOf, type Vec3 } from '../core/math';
import { GARDEN_OPENING_ID } from './gardenOpening';
import type { RunSave } from './runSave';

export type GardenSeason = 1 | 2 | 3 | 4;
const SEASONS: readonly GardenSeason[] = [1, 2, 3, 4];

/** The middle of the seal. Its height is the ground's there (`physics.groundHeight`), so the palace's lift is in it. */
export const GARDEN_SEAL_XZ = { x: 31, z: 866 } as const;

/** By seasons won: the point he looks at from the seal. */
export const GARDEN_SEASON_LOOK: Readonly<Record<GardenSeason, { x: number; z: number }>> = {
  1: { x: 54, z: 833 }, // summer's door
  2: { x: 15.5, z: 823.5 }, // autumn's
  3: { x: -57, z: 873 }, // winter's
  4: { x: 0, z: 895 }, // the temple's gate
};

/** Where he resumes with so many seasons won. `groundY`: the ground's height in the middle of the seal. */
export function gardenResumePose(wonSeasons: GardenSeason, groundY: number): { pos: Vec3; yaw: number } {
  const { x, z } = GARDEN_SEAL_XZ, look = GARDEN_SEASON_LOOK[wonSeasons];
  return { pos: { x, y: groundY, z }, yaw: yawOf({ x: look.x - x, y: 0, z: look.z - z }) };
}

/** The seasons whose doors stand open: those he has won. */
export const openGardenDoorsFor = (wonSeasons: number): GardenSeason[] => SEASONS.filter((s) => s <= wonSeasons);

/** The season he fights next, or null once all four are won. */
export const nextGardenSeason = (wonSeasons: number): GardenSeason | null => SEASONS.find((s) => s > wonSeasons) ?? null;

/** Does this save count the Shogun's opening scene as seen: watched, skipped, or a season won since? */
export const gardenOpeningSeenBySave = (save: Pick<RunSave, 'seenEntrances' | 'gardenSeasons'> | null): boolean =>
  (save?.gardenSeasons ?? 0) >= 1 || !!save?.seenEntrances?.includes(GARDEN_OPENING_ID);

/** Everybody of the seasons he has won: none of them is there after a load or a death. */
export const clearedSeasonEnemyIds = (wonSeasons: number, seasonMembers: Readonly<Record<GardenSeason, readonly number[]>>): Set<number> =>
  new Set(openGardenDoorsFor(wonSeasons).flatMap((s) => seasonMembers[s]));

/** May the garden's progress be saved now? Only between two seasons: one has just been cleared, he is healed, and nobody fights. */
export const canSaveGardenSeason = (inFight: boolean, seasonJustCleared: number | null, healed: boolean): boolean => !inFight && seasonJustCleared !== null && healed;
