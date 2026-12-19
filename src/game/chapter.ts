// Chapter end (partial journey launch, user 2026-12-19: "Launch the journey as far as it is ready … land what is ready,
// continue landing as we get the updates"). A journey can ship with its later arenas standing CLOSED: a "seal-only" fort
// with no boss (`bossSpawnId` naming no spawn, e.g. -1), whose shut entrance and exit are in `Fort.seal`. A run that has
// beaten every boss before the first closed arena and walks up to its shut entrance has finished everything this build
// offers: the run ends there as a completed CHAPTER (end screen, time, kills, the share link), not as a stuck run.
// Owned by the captain.
import type { Level } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';

/** Forts that are closed shells in this level: no boss spawn. Call on the level as BUILT (before a debug start removes
 *  the bosses of skipped forts, which would otherwise look like shells). Returns fort indices in route order. */
export function closedForts(level: Level): number[] {
  const ids = new Set(level.spawns.enemies.map((e) => e.id));
  const out: number[] = [];
  level.forts.forEach((f, i) => {
    if (!ids.has(f.bossSpawnId)) out.push(i);
  });
  return out;
}

/** Where a player arriving at a closed fort stands: its shut entrance (first seal), else its gate or first entrance. */
export function closedDoor(level: Level, fortIndex: number): Box3 | null {
  const f = level.forts[fortIndex];
  if (!f) return null;
  return f.seal?.[0] ?? f.gate ?? f.entrances[0] ?? null;
}

/** Horizontal reach (m) around the shut door, and the vertical band, inside which the chapter completes. */
export const CHAPTER_REACH = 5;
export const CHAPTER_BAND = 4;

/** True when `pos` stands at the shut door `door`: within CHAPTER_REACH of the box in x/z and within CHAPTER_BAND of its
 *  vertical extent. */
export function atDoor(pos: Vec3, door: Box3): boolean {
  const dx = Math.max(door.min.x - pos.x, 0, pos.x - door.max.x);
  const dz = Math.max(door.min.z - pos.z, 0, pos.z - door.max.z);
  if (Math.hypot(dx, dz) > CHAPTER_REACH) return false;
  return pos.y >= door.min.y - CHAPTER_BAND && pos.y <= door.max.y + CHAPTER_BAND;
}

/** The chapter's end, if this level has one: the first closed fort and its door. Null when every fort has a boss. */
export function chapterEnd(level: Level): { fortIndex: number; door: Box3 } | null {
  const first = closedForts(level)[0];
  if (first === undefined) return null;
  const door = closedDoor(level, first);
  return door ? { fortIndex: first, door } : null;
}
