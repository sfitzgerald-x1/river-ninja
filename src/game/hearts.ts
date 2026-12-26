// How many hearts the player has at most, and when he gains one. Owned by the captain. Pure state; the game wires it to the events.
//
// He starts with four. What gives him more is set by the two switches below (user, 2026-12-23: the hearts for kills go,
// but "only once the wells are in": all four of them, the captain and the lead; with fewer he would meet the bosses with fewer
// hearts than they were measured with):
//   - KILLS (2026-12-20: "When you kill 10 enemies you get another … up to 3 additional"): counted on the run's UNIQUE kills,
//     RunTracker's counted spawn ids, so a respawned escort killed again adds nothing. It is NOT RunTracker's `kills`, a score total.
//     The thresholds live in shared tuning (`PLAYER.hearts`, the Mechanics Lead's); this module only applies them.
//   - MINI-BOSSES: one heart for each he has beaten in this run.
// The WELLS of the heart battles (battles.ts) always give one each, on top of all that.
// A run in progress keeps the hearts kills had given it (`RunSave.hearts`), also with kills switched off. Those and the bosses' are
// not added up: the higher of the two counts.
import type { GameEvents } from '../core/contract';
import type { RunSave } from './runSave';

/** Do kills give hearts, and does the HUD count toward the next one (`maxHealthUp.nextAt`)? No longer: all four wells are on the map (user, 2026-12-25). */
export const KILLS_GIVE_HEARTS: boolean = false;
/** Does each beaten mini-boss give one? (Not chosen by the user.) */
export const BOSSES_GIVE_HEARTS = false;
/** Never more than this, whatever they come from. */
export const HEARTS_MAX = 8;

export interface HeartsConfig {
  /** Pips at the start of a run. */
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

/** What a run brings to its hearts. */
export interface HeartsOf {
  /** The hearts it had from kills: the least it ever has. Absent = a new run. */
  least?: number;
  /** How many mini-bosses he has beaten in this run, asked each time. */
  bosses?: () => number;
  /** How many wells he has drunk from, asked each time. */
  wells?: () => number;
  /** The switches; the game's own are set by `HeartTracker.of`. */
  killsGive?: boolean;
  bossesGive?: boolean;
}

/** Tracks the hearts the player has earned and says when a new one is gained. */
export class HeartTracker {
  /** From kills alone. */
  private fromKills: number;
  private pips: number;
  private readonly least: number;
  private readonly bosses: () => number;
  private readonly wells: () => number;
  private readonly killsGive: boolean;

  /** Without options: the table of kills alone. */
  constructor(private readonly cfg: HeartsConfig, o: HeartsOf = {}) {
    this.least = Math.min(HEARTS_MAX, Math.max(cfg.start, o.least ?? 0));
    this.bosses = o.bossesGive && o.bosses ? o.bosses : () => 0;
    this.wells = o.wells ?? (() => 0);
    this.killsGive = o.killsGive ?? true;
    this.fromKills = this.least;
    this.pips = this.total();
  }

  /** The game's. `save`: the run that goes on; null = a new run or a practice start. A save that does not say what kills gave it is from
   *  before the switch: it has what its counted kills give by the table. */
  static of(
    cfg: HeartsConfig,
    save: Pick<RunSave, 'hearts' | 'counted'> | null,
    bosses: () => number,
    { wells, killsGive = KILLS_GIVE_HEARTS, bossesGive = BOSSES_GIVE_HEARTS }: Pick<HeartsOf, 'wells' | 'killsGive' | 'bossesGive'> = {},
  ): HeartTracker {
    const least = save ? (save.hearts ?? pipsForKills(cfg, new Set(save.counted).size)) : undefined;
    return new HeartTracker(cfg, { least, bosses, wells, killsGive, bossesGive });
  }

  get maxHp(): number {
    return this.pips;
  }

  private total(): number {
    return Math.min(HEARTS_MAX, Math.max(this.fromKills, this.cfg.start + this.bosses()) + this.wells());
  }
  private earned(kills: number): number {
    return this.killsGive ? Math.max(this.least, pipsForKills(this.cfg, kills)) : this.least;
  }
  private says(kills: number, gained: boolean, source?: MaxHealthUp['source']): MaxHealthUp {
    const on = this.killsGive, nextAt = on && this.pips < HEARTS_MAX ? nextPipAt(this.cfg, kills, this.fromKills) : null;
    return { maxHp: this.pips, kills, nextAt, prevAt: on ? lastPipAt(this.cfg, kills) : 0, gained, ...(source && { source }) };
  }

  /** The current values for a (re)spawn, resume or restore: sets the max, heals nothing, shows no message. */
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
    return this.grown(kills);
  }

  /** THE WAY IN for a heart that does not come from kills (a mini-boss, a well): its count already has it. The event if he has
   *  more hearts now than last said, else null. May be asked every step. */
  grown(kills: number, source?: MaxHealthUp['source']): MaxHealthUp | null {
    const now = this.total();
    if (now <= this.pips) return null;
    this.pips = now;
    return this.says(kills, true, source);
  }

  /** The save's field: what kills have given, as it is now. Always said: a run that does not would be taken for one from before the switch. */
  saved(): Pick<RunSave, 'hearts'> {
    return { hearts: this.fromKills };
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
