// Pre-module save -> season reader for the loading screen (zero runtime imports from game/world/mechanics).
// Safe to run before the bundle loads or mirror inline in game.html: never throws, never writes to storage.
// Borders and edition are guarded against the real journey level and MAP_EDITIONS by saveSeason.test.ts.

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** Mirrors SAVE_VERSION / SAVE_PREFIX in runSave.ts and the latest edition in mapEdition.ts (guarded by saveSeason.test.ts). */
export const SAVE_SEASON_VERSION = 1;
export const SAVE_SEASON_PREFIX = 'river-ninja.run';
export const SAVE_SEASON_EDITION = 7;

/** Journey z borders derived from the three mini-boss forts' north exits (guarded against buildJourney(1)):
 *  < -118: spring (start, sakura maze, Bandit King)
 *  -118 .. < 247: summer (summer maze, village, Dragon Empress)
 *   247 .. < 521: autumn (fork, maple den, gorge, Hollow Ronin)
 *  >= 521: winter (snowy bamboo valley, fortress, garden, temple, Shogun) */
export const JOURNEY_SEASON_Z = { summer: -118, autumn: 247, winter: 521 } as const;

/** Season of each journey shrine (used when `pose` is null, e.g. right after a death; guarded against buildJourney(1)). */
export const SHRINE_SEASONS: Readonly<Record<number, Season>> = {
  1: 'spring',
  31: 'spring',
  8: 'summer',
  10: 'summer',
  15: 'autumn',
  18: 'winter',
  21: 'winter',
  22: 'winter',
  23: 'winter',
  24: 'winter',
  25: 'winter',
};

export interface ReadOnlyStorage {
  getItem(key: string): string | null;
}

export function seasonFromZ(z: number): Season {
  if (!Number.isFinite(z)) return 'spring';
  if (z >= JOURNEY_SEASON_Z.winter) return 'winter';
  if (z >= JOURNEY_SEASON_Z.autumn) return 'autumn';
  if (z >= JOURNEY_SEASON_Z.summer) return 'summer';
  return 'spring';
}

/** Read the season of the current browser save before the game loads.
 *  - `?newrun`, practice starts (`?at=`, `?skip=`, `?bosshp=`, `?test`), or non-journey levels -> `'spring'`.
 *  - Missing, unreadable, corrupt, wrong version/level/seed, or older map edition -> `'spring'`.
 *  - After continuing (live `pose`) -> `seasonFromZ(pose.pos.z)`; after dying (`pose === null`, `shrine` set) -> `SHRINE_SEASONS[shrine]`.
 *  - Never throws and never mutates storage. */
export function readSaveSeason(storage: ReadOnlyStorage | null | undefined, search = ''): Season {
  try {
    const q = new URLSearchParams(search);
    if (q.has('newrun') || q.has('at') || q.has('skip') || q.has('bosshp') || q.has('test')) return 'spring';
    if (q.get('level') === 'ascent') return 'spring';
    if (!storage) return 'spring';
    const rawSeed = Math.floor(Number(q.get('seed') ?? 1));
    const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? rawSeed : 1;
    const raw = storage.getItem(`${SAVE_SEASON_PREFIX}.journey.${seed}`);
    if (!raw) return 'spring';
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return 'spring';
    if (o.v !== SAVE_SEASON_VERSION || o.level !== 'journey' || o.seed !== seed) return 'spring';
    if (o.edition !== SAVE_SEASON_EDITION) return 'spring';
    const pose = o.pose as { pos?: { z?: unknown } } | null | undefined;
    if (pose && typeof pose === 'object' && pose.pos && typeof pose.pos === 'object' && typeof pose.pos.z === 'number' && Number.isFinite(pose.pos.z)) {
      return seasonFromZ(pose.pos.z);
    }
    if (typeof o.shrine === 'number' && Number.isFinite(o.shrine)) {
      return SHRINE_SEASONS[o.shrine] ?? 'spring';
    }
    return 'spring';
  } catch {
    return 'spring';
  }
}
