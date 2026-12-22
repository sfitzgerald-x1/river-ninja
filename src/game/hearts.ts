// Kill-earned heart pips (user, 2026-12-20: "you start with 4 heart pips. When you kill 10 enemies you get another, with a
// small message which will encourage you to keep fighting enemies … up to 3 additional (7 in total) … make sure we dont
// double count any kills of respawning enemies"). Owned by the captain. Pure state; the game wires it to the events.
//
// The count is the run's UNIQUE kills: RunTracker's counted spawn ids (one per spawn id, never a runtime actor), so a
// respawned fort escort killed again adds nothing. It is NOT RunTracker's `kills`, which is a score total (streak weights).
// The thresholds live in shared tuning (`PLAYER.hearts`, the Mechanics Lead's); this module only applies them.
import type { GameEvents } from '../core/contract';

export interface HeartsConfig {
  /** Pips at the start of a run (0 kills). */
  readonly start: number;
  /** Pips at most. */
  readonly max: number;
  /** Unique-kill counts at which one more pip is earned, ascending (one entry per pip above `start`). */
  readonly kills: readonly number[];
}

export type MaxHealthUp = GameEvents['maxHealthUp'];

/** Pips earned at `kills` unique kills. */
export function pipsForKills(cfg: HeartsConfig, kills: number): number {
  let pips = cfg.start;
  for (const at of cfg.kills) if (kills >= at) pips++;
  return Math.min(cfg.max, pips);
}

/** The unique-kill count of the next pip, or null once at the maximum. */
export function nextPipAt(cfg: HeartsConfig, kills: number): number | null {
  if (pipsForKills(cfg, kills) >= cfg.max) return null;
  for (const at of cfg.kills) if (kills < at) return at;
  return null;
}

/** The unique-kill count of the last pip earned, 0 before the first. */
export function lastPipAt(cfg: HeartsConfig, kills: number): number {
  let last = 0;
  for (const at of cfg.kills) if (kills >= at) last = at;
  return last;
}

/** Tracks the pips the player has earned and says when a new one is gained. */
export class HeartTracker {
  private pips: number;

  constructor(private readonly cfg: HeartsConfig) {
    this.pips = cfg.start;
  }

  get maxHp(): number {
    return this.pips;
  }

  /** The current values for a (re)spawn, resume or restore: sets the max, heals nothing, shows no message. Also
   *  re-derives the pips from the kill count, so a restored run (its counted ids come back from the save) is exact. */
  sync(kills: number): MaxHealthUp {
    this.pips = pipsForKills(this.cfg, kills);
    return { maxHp: this.pips, kills, nextAt: nextPipAt(this.cfg, kills), prevAt: lastPipAt(this.cfg, kills), gained: false };
  }

  /** After a counted kill: the event when the count passes a threshold (`gained: true`), else null. If one kill ever
   *  passes two thresholds at once (it can't with distinct thresholds, but a restore can jump), one event carries the new
   *  max. Never lowers the pips. */
  onKills(kills: number): MaxHealthUp | null {
    const pips = pipsForKills(this.cfg, kills);
    if (pips <= this.pips) return null;
    this.pips = pips;
    return { maxHp: pips, kills, nextAt: nextPipAt(this.cfg, kills), prevAt: lastPipAt(this.cfg, kills), gained: true };
  }
}

/**
 * He steps into the world: the maximum he has earned, then, at the START of a page (a new run or a saved one), full hearts. The
 * player is built with `start` pips and the event raises only the maximum, so without this a run saved with 5 loaded at 4 of 5.
 * No heal is announced. After a death `restore()` fills him right after his respawn. `kills`: the run's unique kills, the
 * restored run's included.
 */
export function enterWithHearts(
  hearts: HeartTracker,
  kills: number,
  reason: GameEvents['playerSpawn']['reason'],
  player: { heal?(pips: number): number },
  events: { emit(type: 'maxHealthUp', payload: MaxHealthUp): void },
): void {
  events.emit('maxHealthUp', hearts.sync(kills));
  if (reason === 'start') player.heal?.(hearts.maxHp);
}
