// Kill-earned heart pips: the pure rule (PLAYER.hearts). The game counts a run's unique kills and asks these.
import { PLAYER } from './tuning';

/** The player's max pips at this many unique kills: `start`, plus one per threshold reached, never above `max`. */
export function maxPipsForKills(kills: number): number {
  const h = PLAYER.hearts;
  let n = h.start;
  for (const k of h.kills) if (kills >= k) n++;
  return Math.min(h.max, n);
}

/** The kill count of the next pip, or null when the maximum is reached (GameEvents.maxHealthUp.nextAt). */
export function nextHeartAt(kills: number): number | null {
  const h = PLAYER.hearts;
  if (maxPipsForKills(kills) >= h.max) return null;
  for (const k of h.kills) if (kills < k) return k;
  return null;
}
