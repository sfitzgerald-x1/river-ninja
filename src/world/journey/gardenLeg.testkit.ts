// LEG 4's RULES WITH THE GARDEN OF THE FOUR SEASONS BUILT (26 Dec). `journeyProblems` holds the leg to the design it was built from: a frozen lake with an island,
// a slot gorge, bamboo and nothing else. The garden stands where they were. So what it says of THOSE is let through here, kind by kind, and nothing else is.
// Each kind was looked at on the built level: none is a thing the player can meet (3012 and 3013 have no line to any place on the garden's ground or the pagoda).
import type { Level } from '../../core/contract';
import { courtStands } from './palace/courtData';

const REPLACED: readonly RegExp[] = [
  /^the lake: /, // its ice, its island, its crossings
  /^the gorge: /, // shut off by the garden's walls
  /^shrine Temple walk shrine: no checkpoint$/, // old saves go to the garden gate or the forecourt (mapEditionGarden.test.ts)
  /^species: a pine:garden-valley of ours at /, // the valley behind the garden's walls
  /^species: the declared exception 'snow-sakura' is 0 trees \(exactly one\)$/, // the lake's own cherry
  /^archer 308[5-9]: on a perch no roof line or route of ours reaches$/, // the garden's own five: autumn's three on the pagoda, spring's two on its raised walk
  /^pagoda(-floor|-wall)? \d+: a perch .* from archer (3012|3085|3086|3087), /, // the pagoda they stand on, shut outside autumn
];
/** the problems left once the old leg's own are taken out (all of them where the garden is not built) */
export const besidesTheOldLeg = (level: Level, problems: readonly string[]): string[] =>
  courtStands(level) ? problems.filter((q) => !REPLACED.some((r) => r.test(q.replace(/^leg 4: /, '')))) : [...problems];
