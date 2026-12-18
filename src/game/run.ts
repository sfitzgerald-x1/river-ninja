// The four-boss run (user: "You defeat the following bosses in a run without dying. We record the leaderboard of times
// for a run, and number of kills."). Owned by the captain. Pure state + a local leaderboard; the game wires it.
//   - time: simulation seconds while running (pauses and hit-stop slow-mo follow the sim clock)
//   - kills: enemies the player killed (hit events with killed && attacker = player)
//   - bosses: bossDefeated events; the Shogun (or the last of BOSS_ORDER) ends the run in victory
//   - a death ends the run (no deaths allowed); only completed runs are ranked (by time, then more kills)
import type { EventBus } from '../core/events';
import type { GameEvents, RunResult, RunView } from '../core/contract';
import { BOSS_ORDER } from '../core/contract';

export const LEADERBOARD_KEY = 'riverNinja.leaderboard.v1';
export const LEADERBOARD_SIZE = 10;

/** Minimal Storage surface (localStorage, or a stub in tests / when storage is blocked). */
export interface RunStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(): RunStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

/** The browser's localStorage when usable, else an in-memory fallback (private mode / blocked storage). */
export function defaultStorage(): RunStorage {
  try {
    const s = globalThis.localStorage;
    if (s) {
      const probe = '__rn_probe__';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    }
  } catch {
    /* blocked */
  }
  return memoryStorage();
}

/** Ranked order: faster first; equal times → more kills first; then earlier. */
export function compareRuns(a: RunResult, b: RunResult): number {
  return a.time - b.time || b.kills - a.kills || a.at - b.at;
}

export function loadLeaderboard(storage: RunStorage): RunResult[] {
  try {
    const raw = storage.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((r): r is RunResult => !!r && typeof r === 'object' && Number.isFinite((r as RunResult).time) && Number.isFinite((r as RunResult).kills) && (r as RunResult).completed === true)
      .sort(compareRuns)
      .slice(0, LEADERBOARD_SIZE);
  } catch {
    return [];
  }
}

export class RunTracker {
  private state: RunView['state'] = 'running';
  private time = 0;
  private kills = 0;
  private bosses = 0;
  private result: RunResult | undefined;
  private rank: number | null = null;
  private board: RunResult[];
  private offs: (() => void)[] = [];

  constructor(
    private readonly events: EventBus<GameEvents>,
    private readonly playerId: () => number | null,
    private readonly storage: RunStorage = defaultStorage(),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.board = loadLeaderboard(storage);
    this.offs.push(
      events.on('hit', (e) => {
        if (this.state === 'running' && e.killed && e.attackerId === this.playerId()) this.kills++;
      }),
      events.on('bossDefeated', (e) => {
        if (this.state !== 'running') return;
        this.bosses++;
        if (e.boss === 'shogun' || this.bosses >= BOSS_ORDER.length) this.end(true);
      }),
      events.on('playerDied', () => {
        if (this.state === 'running') this.end(false);
      }),
    );
  }

  /** Begin (or restart) the run. */
  start(): void {
    this.state = 'running';
    this.time = 0;
    this.kills = 0;
    this.bosses = 0;
    this.result = undefined;
    this.rank = null;
    this.events.emit('runStart', { at: this.now() });
  }

  /** Advance the run clock by one simulation step (only while running). */
  step(dt: number): void {
    if (this.state === 'running') this.time += dt;
  }

  get running(): boolean {
    return this.state === 'running';
  }

  view(): RunView {
    const v: RunView = { state: this.state, time: this.time, kills: this.kills, bosses: this.bosses };
    if (this.result) {
      v.result = this.result;
      v.rank = this.rank;
      v.leaderboard = this.board;
    }
    return v;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  private end(completed: boolean): void {
    this.state = completed ? 'won' : 'dead';
    const result: RunResult = { time: this.time, kills: this.kills, bosses: this.bosses, completed, at: this.now() };
    this.result = result;
    this.rank = null;
    if (completed) {
      const board = [...this.board, result].sort(compareRuns);
      const idx = board.indexOf(result);
      this.board = board.slice(0, LEADERBOARD_SIZE);
      this.rank = idx < LEADERBOARD_SIZE ? idx + 1 : null;
      try {
        this.storage.setItem(LEADERBOARD_KEY, JSON.stringify(this.board));
      } catch {
        /* storage full / blocked: the board still shows this session */
      }
    }
    this.events.emit('runEnd', { result, rank: this.rank });
  }
}
