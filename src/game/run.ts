// The four-boss run (user: "You defeat the following bosses in a run without dying."). Owned by the captain.
// Pure state; the game wires it. The stored leaderboard is DESCOPED (user, 2026-12-18): instead the end screen offers
// "Share on X" with the score and a link to the game (to be published as a River artifact).
//   - time: simulation seconds while running (pauses and hit-stop slow-mo follow the sim clock)
//   - kills: enemies the player killed (hit events with killed && attacker = player)
//   - bosses: bossDefeated events for the NEXT boss in BOSS_ORDER only (legacy / out-of-order / duplicate events are
//     ignored); defeating the last one marks victory PENDING, finalised at the end of that simulation step, after the
//     lethal hit's own `hit` event (counted as a kill) and any same-step death (a death takes precedence)
//   - a death ends the run (no deaths allowed)
import type { EventBus } from '../core/events';
import type { GameEvents, RunResult, RunView } from '../core/contract';
import { BOSS_NAMES, BOSS_ORDER } from '../core/contract';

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

/** The post text for a finished run, WITHOUT the link (shareIntentUrl puts the link on its own last line). Kept well under
 *  280 characters with the link. */
export function shareText(r: RunResult): string {
  const kills = `${r.kills} ${r.kills === 1 ? 'kill' : 'kills'}`;
  const time = formatRunTime(r.time);
  if (r.completed)
    return [
      `I climbed the whole valley and cut down all four bosses. The Shogun fell at ${time}. 🗡️`,
      '',
      `${bossBar(BOSS_ORDER.length)} ${BOSS_ORDER.length}/${BOSS_ORDER.length} bosses · ${kills} · not one death`,
      'One life. Can you beat my time?',
    ].join('\n');
  if (r.bosses >= BOSS_ORDER.length)
    // the Shogun fell in the same step the player died (a death takes precedence: the run is not completed)
    return [
      `I cut down all four bosses, but fell as the Shogun fell. 🗡️`,
      '',
      `${bossBar(BOSS_ORDER.length)} ${BOSS_ORDER.length}/${BOSS_ORDER.length} bosses · ${kills} · ${time}`,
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
    `${bossBar(r.bosses)} ${r.bosses}/${BOSS_ORDER.length} bosses · ${kills} · ${time}`,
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
  private bosses = 0;
  private result: RunResult | undefined;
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
     *  0 = end at once. The clock, kills and bosses are frozen from the moment of death. */
    private readonly fallBeat = 0,
  ) {
    this.offs.push(
      events.on('hit', (e) => {
        if (this.state === 'running' && !this.dying && e.killed && e.attackerId === this.playerId()) this.kills++;
      }),
      events.on('bossDefeated', (e) => {
        if (this.state !== 'running' || this.dying || this.winPending || e.boss !== BOSS_ORDER[this.bosses]) return;
        this.bosses++;
        if (this.bosses >= BOSS_ORDER.length) this.winPending = true;
      }),
      events.on('playerDied', () => {
        if (this.state !== 'running' || this.dying) return;
        if (this.fallBeat > 0) this.dying = this.fallBeat;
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
    this.bosses = Math.max(0, Math.min(BOSS_ORDER.length - 1, Math.floor(bossesDone)));
    this.result = undefined;
    this.winPending = false;
    this.dying = 0;
    this.events.emit('runStart', { at: this.now() });
  }

  /** Advance the run clock by one simulation step (only while running). */
  step(dt: number): void {
    if (this.state !== 'running') return;
    if (this.dying > 0) {
      // the death beat: a death takes precedence over a pending win; the clock stays where the player fell
      this.dying -= dt;
      if (this.dying <= 1e-9) this.end(false);
      return;
    }
    this.time += dt;
    if (this.winPending) this.end(true);
  }

  get running(): boolean {
    return this.state === 'running';
  }

  /** True during the death beat (the player has fallen; the run ends when it runs out). */
  get falling(): boolean {
    return this.state === 'running' && this.dying > 0;
  }

  view(): RunView {
    const v: RunView = { state: this.state, time: this.time, kills: this.kills, bosses: this.bosses };
    if (this.result) {
      v.result = this.result;
      v.rank = null; // no stored leaderboard (descoped)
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
    const result: RunResult = { time: this.time, kills: this.kills, bosses: this.bosses, completed, at: this.now() };
    this.result = result;
    this.events.emit('runEnd', { result, rank: null });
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

/** The game link a scored run shares: `base` with only the parameters that choose the LEVEL a reader must play to
 *  "beat my time": `level=ascent` (+ its seed above 1) for an ascent run; for a valley run any stale `level` / `seed` in
 *  the base is removed. Set on the base's query (before any fragment); unrelated base parameters are kept. Practice /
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
  if (q.get('level') === 'ascent') {
    url.searchParams.set('level', 'ascent');
    const seed = Math.floor(Number(q.get('seed') ?? 1));
    if (Number.isFinite(seed) && seed > 1) url.searchParams.set('seed', String(seed));
  }
  return url.toString();
}
