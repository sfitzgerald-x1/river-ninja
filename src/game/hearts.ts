// Kill-earned heart pips (user, 2026-12-20: "you start with 4 heart pips. When you kill 10 enemies you get another, with a
// small message which will encourage you to keep fighting enemies … up to 3 additional (7 in total) … make sure we dont
// double count any kills of respawning enemies"). Owned by the captain. Pure state; the game wires it to the events.
//
// The count is the run's UNIQUE kills: RunTracker's counted spawn ids (one per spawn id, never a runtime actor), so a
// respawned fort escort killed again adds nothing. It is NOT RunTracker's `kills`, which is a score total (streak weights).
// The thresholds live in shared tuning (`PLAYER.hearts`, the Mechanics Lead's); this module only applies them.
//
// The WELLS of the heart battles (battles.ts) give one heart each on top. Once all four are in the game kills give none any more
// (`KILLS_GIVE_HEARTS`); a run in progress keeps what kills had given it (`RunSave.hearts`).
import type { GameEvents, Level } from '../core/contract';
import type { RunSave } from './runSave';

/** Do kills give hearts? Set it to false when the fourth heart battle goes into the game: nothing else has to change. */
export const KILLS_GIVE_HEARTS = true;
/** Never more than this, from kills and wells together. */
export const HEARTS_MAX = 8;

export interface HeartsConfig {
  /** Pips at the start of a run (0 kills). */
  readonly start: number;
  /** Pips at most from kills. */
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

/** The unique-kill count of the next pip, or null once at the maximum. `have`: the pips he has from kills, if more than these give. */
export function nextPipAt(cfg: HeartsConfig, kills: number, have = pipsForKills(cfg, kills)): number | null {
  if (have >= cfg.max) return null;
  for (const at of cfg.kills) if (kills < at && pipsForKills(cfg, at) > have) return at;
  return null;
}

/** The unique-kill count of the last pip earned, 0 before the first. */
export function lastPipAt(cfg: HeartsConfig, kills: number): number {
  let last = 0;
  for (const at of cfg.kills) if (kills >= at) last = at;
  return last;
}

/** What a run brings to its hearts. Each absent = a new run, today's rule. */
export interface HeartsOf {
  /** The hearts it had from kills: the least it ever has, before wells. */
  least?: number;
  /** How many wells he has drunk from, asked each time. */
  wells?: () => number;
  /** KILLS_GIVE_HEARTS; the tests ask for either. */
  killsGive?: boolean;
  /** Does the save say what kills have given? */
  keep?: boolean;
}

/** Tracks the pips the player has earned and says when a new one is gained. */
export class HeartTracker {
  /** From kills alone, wells not counted. */
  private fromKills: number;
  private pips: number;
  private readonly least: number;
  private readonly wells: () => number;
  private readonly killsGive: boolean;
  private readonly keep: boolean;

  constructor(private readonly cfg: HeartsConfig, o: HeartsOf = {}) {
    this.least = Math.min(HEARTS_MAX, Math.max(cfg.start, o.least ?? 0));
    this.wells = o.wells ?? (() => 0);
    this.killsGive = o.killsGive ?? KILLS_GIVE_HEARTS;
    this.keep = o.keep ?? false;
    this.fromKills = this.least;
    this.pips = this.total();
  }

  /** `save`: the run that goes on; null = a new run or a practice start. One that does not say what kills gave it has what its
   *  counted kills give by today's table, whatever KILLS_GIVE_HEARTS says. */
  static of(
    cfg: HeartsConfig,
    level: Pick<Level, 'battles'>,
    save: Pick<RunSave, 'hearts' | 'counted'> | null,
    wells: () => number,
    killsGive: boolean = KILLS_GIVE_HEARTS,
  ): HeartTracker {
    const least = save ? (save.hearts ?? pipsForKills(cfg, new Set(save.counted).size)) : undefined;
    // (said only where it can matter: once kills give none, a run that does not say would be taken for an old one at its next load)
    return new HeartTracker(cfg, { least, wells, killsGive, keep: !killsGive || !!level.battles?.length || save?.hearts !== undefined });
  }

  get maxHp(): number {
    return this.pips;
  }

  private total(): number {
    return Math.min(HEARTS_MAX, this.fromKills + this.wells());
  }
  private earned(kills: number): number {
    return this.killsGive ? Math.max(this.least, pipsForKills(this.cfg, kills)) : this.least;
  }
  private says(kills: number, gained: boolean): MaxHealthUp {
    const more = this.killsGive && this.pips < HEARTS_MAX;
    return { maxHp: this.pips, kills, nextAt: more ? nextPipAt(this.cfg, kills, this.fromKills) : null, prevAt: this.killsGive ? lastPipAt(this.cfg, kills) : 0, gained };
  }

  /** The current values for a (re)spawn, resume or restore: sets the max, heals nothing, shows no message. Also
   *  re-derives the pips from the kill count, so a restored run (its counted ids come back from the save) is exact. */
  sync(kills: number): MaxHealthUp {
    this.fromKills = this.earned(kills);
    this.pips = this.total();
    return this.says(kills, false);
  }

  /** After a counted kill: the event when the count passes a threshold (`gained: true`), else null. If one kill ever
   *  passes two thresholds at once (it can't with distinct thresholds, but a restore can jump), one event carries the new
   *  max. Never lowers the pips. */
  onKills(kills: number): MaxHealthUp | null {
    const from = this.earned(kills);
    if (from <= this.fromKills) return null;
    this.fromKills = from;
    return this.raise() ? this.says(kills, true) : null;
  }

  /** He has just drunk from a well (`wells` counts it already). `gained` is false only with HEARTS_MAX reached before it. */
  onWell(kills: number): MaxHealthUp {
    return this.says(kills, this.raise());
  }
  private raise(): boolean {
    const was = this.pips;
    this.pips = this.total();
    return this.pips > was;
  }

  /** The save's field: what kills have given, as it is now. */
  saved(): Pick<RunSave, 'hearts'> {
    return this.keep ? { hearts: this.fromKills } : {};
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
