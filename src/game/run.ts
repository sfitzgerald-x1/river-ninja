// The four-boss run (user: "You defeat the following bosses in a run without dying."). Owned by the captain.
// Pure state; the game wires it. The stored leaderboard is DESCOPED (user, 2026-12-18): instead the end screen offers
// "Share on X" with the score and a link to the game (to be published as a River artifact).
//   - time: simulation seconds while running (pauses and hit-stop slow-mo follow the sim clock)
//   - kills: enemies the player killed (hit events with killed && attacker = player)
//   - bosses: bossDefeated events for the NEXT boss in BOSS_ORDER only (legacy / out-of-order / duplicate events are
//     ignored); defeating the last one marks victory PENDING, finalised at the end of that simulation step, after the
//     lethal hit's own `hit` event (counted as a kill) and any same-step death (a death takes precedence)
//   - a death ends the run (one-life mode), or, with `resumeOnDeath` (the game, user 2026-12-18: "Resume from reached village
//     shrines, timer keeps running"), counts a death and asks the game to resume after the death beat; the clock never
//     stops. Kills count each spawn id at most once (a respawned escort re-killed adds nothing).
import type { EventBus } from '../core/events';
import type { BossId, BossSplit, GameEvents, RunResult, RunView } from '../core/contract';
import { BOSS_NAMES, BOSS_ORDER } from '../core/contract';

declare const __BUILD__: string | undefined;

/** m:ss.s */
export function formatRunTime(sec: number): string {
  const tenths = Math.round(Math.max(0, sec) * 10); // round once, then split (59.99 → 1:00.0, never 0:60.0)
  const m = Math.floor(tenths / 600);
  const rest = tenths - m * 600;
  const s = Math.floor(rest / 10);
  return `${m}:${s < 10 ? '0' : ''}${s}.${rest % 10}`;
}

/** Lower-case a leading "The" for use mid-sentence ("the Bandit King"). */
const mid = (name: string): string => name.replace(/^The /, 'the ');

/** "a", "a and b", "a, b and c" */
function list(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** ▰▰▱▱ — bosses down out of the run's four. */
const bossBar = (n: number): string => '▰'.repeat(n) + '▱'.repeat(Math.max(0, BOSS_ORDER.length - n));

const deathsText = (n: number): string => `${n} ${n === 1 ? 'death' : 'deaths'}`;

/** Runtime actor ids (ctx.nextId) start here; below it an id is an EnemySpawn.id. */
export const RUNTIME_ID_BASE = 10_000;

/** What a save keeps of the tracker. */
export interface RunSnapshot {
  time: number;
  kills: number;
  deaths: number;
  bosses: number;
  /** Spawn ids already counted as kills. */
  counted: number[];
  /** Unique player kills by `hit.kind === 'assassination'`. Absent on old saves (never invented as 0). */
  assassinations?: number;
  /** Per-boss splits in `BOSS_ORDER`. Absent on old saves. */
  splits?: BossSplit[];
}

/** The post text for a finished run, WITHOUT the link (shareIntentUrl puts the link on its own last line). Kept well under
 *  280 characters with the link. */
export function shareText(r: RunResult): string {
  const kills = `${r.kills} ${r.kills === 1 ? 'kill' : 'kills'}`;
  const time = formatRunTime(r.time);
  const deaths = Math.max(0, r.deaths ?? 0);
  const fell = deaths ? ` · ${deathsText(deaths)}` : '';
  if (r.completed && r.bosses < BOSS_ORDER.length) {
    // a chapter: the end of the route this build offers (the next arena stands closed)
    const down = BOSS_ORDER.slice(0, r.bosses).map((b) => mid(BOSS_NAMES[b]));
    const next = mid(BOSS_NAMES[BOSS_ORDER[r.bosses]]);
    return [
      down.length ? `I cut down ${list(down)} and reached the gates of ${next}. 🗡️` : `I reached the gates of ${next}. 🗡️`,
      '',
      `${bossBar(r.bosses)} ${r.bosses}/${BOSS_ORDER.length} bosses · ${kills} · ${time}${fell}`,
      'The rest of the mountain is coming. Can you beat my time?',
    ].join('\n');
  }
  if (r.completed)
    return [
      `I climbed the whole valley and cut down all four bosses. The Shogun fell at ${time}. 🗡️`,
      '',
      `${bossBar(BOSS_ORDER.length)} ${BOSS_ORDER.length}/${BOSS_ORDER.length} bosses · ${kills} · ${deaths ? deathsText(deaths) : 'not one death'}`,
      deaths ? 'Can you beat my time?' : 'One life. Can you beat my time?',
    ].join('\n');
  if (r.bosses >= BOSS_ORDER.length)
    // the Shogun fell in the same step the player died (a death takes precedence: the run is not completed)
    return [
      `I cut down all four bosses, but fell as the Shogun fell. 🗡️`,
      '',
      `${bossBar(BOSS_ORDER.length)} ${BOSS_ORDER.length}/${BOSS_ORDER.length} bosses · ${kills} · ${time}${fell}`,
      'One life. So close. Can you finish it?',
    ].join('\n');
  const down = BOSS_ORDER.slice(0, r.bosses).map((b) => mid(BOSS_NAMES[b]));
  const next = mid(BOSS_NAMES[BOSS_ORDER[Math.min(r.bosses, BOSS_ORDER.length - 1)]]);
  const story = down.length
    ? `I cut down ${list(down)}, then the road to ${next} claimed me. 🗡️`
    : `The valley claimed me before I ever reached ${next}. 🗡️`;
  return [
    story,
    '',
    `${bossBar(r.bosses)} ${r.bosses}/${BOSS_ORDER.length} bosses · ${kills} · ${time}${fell}`,
    'One life up the valley. Can you reach the Shogun?',
  ].join('\n');
}

/** X (Twitter) web intent for the post: text + a link to the game. */
export function shareIntentUrl(r: RunResult, gameUrl: string): string {
  // The link goes in the text as its own last line (the intent's `url` parameter would put it at X's chosen spot).
  const q = new URLSearchParams({ text: gameUrl ? `${shareText(r)}\n\n${gameUrl}` : shareText(r) });
  return `https://x.com/intent/post?${q.toString()}`;
}

export class RunTracker {
  private state: RunView['state'] = 'running';
  private time = 0;
  private kills = 0;
  private deaths = 0;
  private bosses = 0;
  private assassinations: number | undefined = 0;
  private splits: BossSplit[] | undefined = [];
  private engagedBoss: BossId | null = null;
  private engagedAt: number | null = null;
  private readonly build: string | undefined;
  private readonly counted = new Set<number>();
  private result: RunResult | undefined;
  private rank: number | null = null;
  private board: RunResult[] | undefined;
  private resumeDue = false;
  private winPending = false;
  /** Seconds of the death beat left (the body falls, the world keeps moving); the clock and score are frozen. */
  private dying = 0;
  private offs: (() => void)[] = [];

  constructor(
    private readonly events: EventBus<GameEvents>,
    private readonly playerId: () => number | null,
    /** The public game link for shares (the published River artifact; defaults to this page). */
    private readonly gameUrl: () => string = () => (typeof location !== 'undefined' ? location.origin + location.pathname : ''),
    private readonly now: () => number = () => Date.now(),
    /** Seconds (sim time) between the player's death and the run's end, so the fall plays out before the end screen.
     *  0 = end at once. One-life mode: the clock, kills and bosses are frozen from the moment of death. */
    private readonly fallBeat = 0,
    /** resumeOnDeath: a death never ends the run; it counts, the clock keeps running, and when the beat is over
     *  `takeResume()` turns true once (the game resumes the player at the last shrine). */
    private readonly opts: {
      resumeOnDeath?: boolean;
      /** The local leaderboard (src/game/leaderboard.ts); absent for a practice start, so it is never recorded. */
      board?: { record(r: RunResult): { rank: number | null; entries: RunResult[] } };
      /** Game build version (short git commit SHA); defaults to Vite's `__BUILD__` define when present. */
      build?: string;
    } = {},
  ) {
    const resume = !!opts.resumeOnDeath;
    this.build = opts.build ?? (typeof __BUILD__ === 'string' && __BUILD__ ? __BUILD__ : undefined);
    this.offs.push(
      events.on('hit', (e) => {
        if (this.state !== 'running' || (this.dying && !resume) || !e.killed || e.attackerId !== this.playerId()) return;
        // each spawn id counts once (a respawned boss escort re-killed adds nothing). Runtime actors (the Bandit King's
        // reinforcements, ids from ctx.nextId) carry no stable key — a resume calls in a fresh wave with new ids — so
        // they never score (Sol review: farmable otherwise). A stable key (groupId + wave / slot) can admit them later.
        if (e.targetId >= RUNTIME_ID_BASE || this.counted.has(e.targetId)) return;
        this.counted.add(e.targetId);
        this.kills++;
        if (e.kind === 'assassination' && this.assassinations !== undefined) this.assassinations++;
      }),
      events.on('bossEngaged', (e) => {
        if (this.state !== 'running' || (this.dying && !resume) || this.winPending || e.boss !== BOSS_ORDER[this.bosses]) return;
        this.engagedBoss = e.boss;
        this.engagedAt = this.time;
      }),
      events.on('bossDisengaged', () => {
        this.engagedBoss = null;
        this.engagedAt = null;
      }),
      events.on('bossDefeated', (e) => {
        if (this.state !== 'running' || (this.dying && !resume) || this.winPending || e.boss !== BOSS_ORDER[this.bosses]) return;
        if (this.splits !== undefined) {
          const fight = this.engagedBoss === e.boss && this.engagedAt !== null ? Math.max(0, this.time - this.engagedAt) : undefined;
          this.splits.push(fight !== undefined ? { boss: e.boss, at: this.time, fight } : { boss: e.boss, at: this.time });
        }
        this.engagedBoss = null;
        this.engagedAt = null;
        this.bosses++;
        if (this.bosses >= BOSS_ORDER.length) this.winPending = true;
      }),
      events.on('playerDied', () => {
        if (this.state !== 'running' || this.dying) return;
        this.engagedBoss = null;
        this.engagedAt = null;
        if (resume) {
          this.deaths++;
          if (this.fallBeat > 0) this.dying = this.fallBeat;
          else this.resumeDue = true;
        } else if (this.fallBeat > 0) this.dying = this.fallBeat;
        else this.end(false);
      }),
    );
  }

  /** Begin (or restart) the run. `bossesDone`: bosses already behind the start (a practice start that skips forts),
   *  so the next boss in BOSS_ORDER is the one that counts. Real runs start at 0. */
  start(bossesDone = 0): void {
    this.state = 'running';
    this.time = 0;
    this.kills = 0;
    this.deaths = 0;
    this.assassinations = 0;
    this.splits = [];
    this.engagedBoss = null;
    this.engagedAt = null;
    this.counted.clear();
    this.resumeDue = false;
    this.bosses = Math.max(0, Math.min(BOSS_ORDER.length - 1, Math.floor(bossesDone)));
    this.result = undefined;
    this.rank = null;
    this.board = undefined;
    this.winPending = false;
    this.dying = 0;
    this.events.emit('runStart', { at: this.now() });
  }

  /** Continue a saved run (after start()): its clock, score, deaths, bosses, counted kill ids, and optional assassinations / splits. */
  restore(s: RunSnapshot): void {
    this.time = Math.max(0, s.time);
    this.kills = Math.max(0, s.kills); // a score total: per-kill weights may drop in (playerKill.weight)
    this.deaths = Math.max(0, Math.floor(s.deaths));
    this.bosses = Math.max(0, Math.min(BOSS_ORDER.length - 1, Math.floor(s.bosses)));
    // Old saves without assassinations / splits leave them absent (undefined), never inventing 0.
    this.assassinations = s.assassinations !== undefined ? Math.max(0, Math.floor(s.assassinations)) : undefined;
    this.splits = s.splits !== undefined ? s.splits.map((sp) => ({ ...sp })) : undefined;
    this.engagedBoss = null;
    this.engagedAt = null;
    this.counted.clear();
    for (const id of s.counted) this.counted.add(id);
  }

  /** Unique kills: spawn ids counted once each (never a runtime actor). Kill-earned heart pips read this, not `kills`,
   *  which is a score total. */
  get uniqueKills(): number {
    return this.counted.size;
  }

  snapshot(): RunSnapshot {
    return {
      time: this.time,
      kills: this.kills,
      deaths: this.deaths,
      bosses: this.bosses,
      counted: [...this.counted].sort((a, b) => a - b),
      ...(this.assassinations !== undefined ? { assassinations: this.assassinations } : {}),
      ...(this.splits !== undefined ? { splits: this.splits.map((s) => ({ ...s })) } : {}),
    };
  }

  /** resumeOnDeath: true once when the death beat is over (the game resumes the player now). */
  takeResume(): boolean {
    const r = this.resumeDue;
    this.resumeDue = false;
    return r;
  }

  /** Advance the run clock by one simulation step (only while running). */
  step(dt: number): void {
    if (this.state !== 'running') return;
    if (this.opts.resumeOnDeath) {
      // the clock never stops, not even through the death beat; a victory is a victory (deaths are counted, not fatal)
      this.time += dt;
      if (this.dying > 0) {
        this.dying -= dt;
        if (this.dying <= 1e-9) {
          this.dying = 0;
          this.resumeDue = true;
        }
      }
      if (this.winPending) this.end(true);
      return;
    }
    if (this.dying > 0) {
      // the death beat: a death takes precedence over a pending win; the clock stays where the player fell
      this.dying -= dt;
      if (this.dying <= 1e-9) this.end(false);
      return;
    }
    this.time += dt;
    if (this.winPending) this.end(true);
  }

  /** The player reached the end of this build's route (the shut door of the first closed arena) having beaten every
   *  boss before it: the run ends as completed with the bosses it has (a CHAPTER, `bosses` < 4). Ignored during the
   *  death beat and once the run is over. */
  completeChapter(): void {
    if (this.state !== 'running' || this.dying > 0 || this.winPending) return;
    this.end(true);
  }

  get running(): boolean {
    return this.state === 'running';
  }

  /** True during the death beat (the player has fallen; the run ends when it runs out). */
  get falling(): boolean {
    return this.state === 'running' && this.dying > 0;
  }

  view(): RunView {
    const v: RunView = { state: this.state, time: this.time, kills: this.kills, uniqueKills: this.counted.size, bosses: this.bosses, deaths: this.deaths };
    if (this.result) {
      v.result = this.result;
      v.rank = this.rank;
      if (this.board) v.leaderboard = this.board;
      v.shareUrl = shareIntentUrl(this.result, this.gameUrl());
    }
    return v;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  private end(completed: boolean): void {
    this.state = completed ? 'won' : 'dead';
    const result: RunResult = {
      time: this.time,
      kills: this.kills,
      bosses: this.bosses,
      completed,
      at: this.now(),
      deaths: this.deaths,
      ...(this.assassinations !== undefined ? { assassinations: this.assassinations } : {}),
      ...(this.splits !== undefined ? { splits: this.splits.map((s) => ({ ...s })) } : {}),
      ...(this.build ? { build: this.build } : {}),
    };
    this.result = result;
    // only a FULL clear touches the board (a chapter end shows no clear leaderboard, and is never recorded)
    const placed = completed && this.bosses >= BOSS_ORDER.length ? this.opts.board?.record(result) : undefined;
    this.rank = placed?.rank ?? null;
    this.board = placed?.entries;
    this.events.emit('runEnd', { result, rank: this.rank });
  }
}

/** Seconds after `runEnd` before the DOM share link appears: with the end screen's score (HUD fade ≈ 0.55–1 s). */
export const SHARE_REVEAL_S = 0.6;

/** The end screen's clock: advanced by the SAME frame deltas the HUD's fade uses (the loop caps a frame at 100 ms), so a
 *  stalled frame can't reveal the share link before the HUD has drawn the score. */
export class EndClock {
  elapsed = 0;
  tick(frameDt: number): void {
    this.elapsed += frameDt;
  }
  get shareVisible(): boolean {
    return this.elapsed >= SHARE_REVEAL_S - 1e-9;
  }
}

/** The game link a scored run shares: `base` with only the parameter that chooses the level a reader must play to
 *  "beat my time": the journey's `seed` when above 1. Any stale `level` / `seed` in the base is removed (the game has one
 *  level, the journey). Set on the base's query (before any fragment); unrelated base parameters are kept. Practice /
 *  debug parameters (`at`, `yaw`, `test`, …) are never copied from the page. */
export function levelLink(base: string, q: URLSearchParams): string {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return base;
  }
  url.searchParams.delete('level');
  url.searchParams.delete('seed');
  const seed = Math.floor(Number(q.get('seed') ?? 1));
  if (Number.isFinite(seed) && seed > 1) url.searchParams.set('seed', String(seed));
  return url.toString();
}
