// The local leaderboard (user, 2026-12-20: "when you finish the game, it should offer you the option to play again - can
// we possibly configure a self-leaderboard that gets stored locally on the users browser? … This way they can track
// clear times, with # of kills and # of deaths"). Owned by the captain.
//
// One board per level + seed in this browser's localStorage (nothing leaves the machine). Only FULL CLEARS are recorded
// (completed with all four bosses; a practice start never reaches here: the game passes no board for it). Best first:
// the clear time, then fewer deaths, then more kills. At most BOARD_SIZE entries are kept.
import type { BossId, BossSplit, RunResult } from '../core/contract';
import { BOSS_ORDER } from '../core/contract';
import type { SaveStorage } from './runSave';

export const BOARD_SIZE = 10;
/** A stored row outside these is corrupt or hand-edited and is dropped. */
const MAX_TIME_S = 100 * 3600;
const MAX_COUNT = 10_000;
const BOARD_PREFIX = 'rn.board.v1';

export const boardKey = (k: { level: string; seed: number }): string => `${BOARD_PREFIX}.${k.level}.${k.seed}`;

/** Best first: the clear time, then fewer deaths, then more kills, then the earlier run. */
export function compareRuns(a: RunResult, b: RunResult): number {
  return a.time - b.time || (a.deaths ?? 0) - (b.deaths ?? 0) || b.kills - a.kills || a.at - b.at;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A stored entry, validated (a hand-edited or corrupt entry is dropped, never shown). */
function parseEntry(v: unknown): RunResult | null {
  if (!v || typeof v !== 'object') return null;
  const e = v as Record<string, unknown>;
  // every field in a sane range, or the row is dropped (a hand-edited row must neither print garbage nor jump the ranking)
  if (!finite(e.time) || e.time <= 0 || e.time >= MAX_TIME_S) return null;
  if (!finite(e.kills) || e.kills < 0 || e.kills > MAX_COUNT) return null;
  if (!finite(e.at) || e.at <= 0 || !Number.isFinite(new Date(e.at).getTime())) return null;
  const deaths = e.deaths === undefined ? 0 : e.deaths;
  if (!finite(deaths) || deaths < 0 || deaths > MAX_COUNT || Math.floor(deaths) !== deaths) return null;
  const assassinations = finite(e.assassinations) && e.assassinations >= 0 && e.assassinations <= MAX_COUNT && Math.floor(e.assassinations) === e.assassinations ? e.assassinations : undefined;
  const splits = Array.isArray(e.splits)
    ? (e.splits as unknown[])
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && BOSS_ORDER.includes((s as BossSplit).boss) && finite((s as BossSplit).at) && (s as BossSplit).at >= 0 && (s as BossSplit).at < MAX_TIME_S)
        .map((s): BossSplit => ({
          boss: s.boss as BossId,
          at: s.at as number,
          ...(finite(s.fight) && s.fight >= 0 && s.fight < MAX_TIME_S ? { fight: s.fight } : {}),
        }))
    : undefined;
  const build = typeof e.build === 'string' && e.build.length > 0 && e.build.length <= 40 ? e.build : undefined;
  return {
    time: e.time, kills: e.kills, deaths, bosses: BOSS_ORDER.length, completed: true, at: e.at,
    ...(assassinations !== undefined ? { assassinations } : {}),
    ...(splits !== undefined ? { splits } : {}),
    ...(build !== undefined ? { build } : {}),
  };
}

export class LocalLeaderboard {
  constructor(
    private readonly storage: SaveStorage | null,
    private readonly key: string,
  ) {}

  /** The stored entries, best first. An unreadable store reads as empty. */
  entries(): RunResult[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const list = JSON.parse(raw) as unknown;
      if (!Array.isArray(list)) return [];
      return list.map(parseEntry).filter((e): e is RunResult => e !== null).sort(compareRuns).slice(0, BOARD_SIZE);
    } catch {
      return [];
    }
  }

  /** Record a finished run. A full clear is inserted and ranked (1-based), or null when it didn't make the top
   *  BOARD_SIZE; anything else (a chapter end, a death) is not recorded (rank null). Returns the board after it. A store
   *  that refuses the write (private mode, quota) still ranks the run for this screen. */
  record(r: RunResult): { rank: number | null; entries: RunResult[] } {
    const before = this.entries();
    if (!r.completed || r.bosses < BOSS_ORDER.length) return { rank: null, entries: before };
    const mine: RunResult = {
      time: r.time, kills: r.kills, deaths: r.deaths ?? 0, bosses: r.bosses, completed: true, at: r.at,
      ...(r.assassinations !== undefined ? { assassinations: r.assassinations } : {}),
      ...(r.splits !== undefined ? { splits: r.splits.map((s) => ({ ...s })) } : {}),
      ...(r.build !== undefined ? { build: r.build } : {}),
    };
    const all = [...before, mine].sort(compareRuns);
    const idx = all.indexOf(mine);
    const entries = all.slice(0, BOARD_SIZE);
    const rank = idx < BOARD_SIZE ? idx + 1 : null;
    if (rank !== null && this.storage) {
      try {
        this.storage.setItem(this.key, JSON.stringify(entries.map(({ time, kills, deaths, at, assassinations, splits, build }) => ({
          time, kills, deaths, at,
          ...(assassinations !== undefined ? { assassinations } : {}),
          ...(splits !== undefined ? { splits } : {}),
          ...(build !== undefined ? { build } : {}),
        }))));
      } catch {
        // storage refused: the screen still shows the rank; nothing persists
      }
    }
    return { rank, entries };
  }
}
