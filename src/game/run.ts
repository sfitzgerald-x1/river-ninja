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

/** The post text for a finished run. */
export function shareText(r: RunResult): string {
  const kills = `${r.kills} ${r.kills === 1 ? 'kill' : 'kills'}`;
  if (r.completed) return `I climbed the valley and defeated the Shogun in River Ninja: ${formatRunTime(r.time)} with ${kills}, without dying. Can you beat it?`;
  const next = BOSS_ORDER[Math.min(r.bosses, BOSS_ORDER.length - 1)];
  return `I fought my way up the valley in River Ninja: ${r.bosses} of ${BOSS_ORDER.length} bosses down, ${kills}, ${formatRunTime(r.time)}. I fell on the way to ${BOSS_NAMES[next].replace(/^The /, 'the ')}. Can you reach the Shogun?`;
}

/** X (Twitter) web intent for the post: text + a link to the game. */
export function shareIntentUrl(r: RunResult, gameUrl: string): string {
  const q = new URLSearchParams({ text: shareText(r), url: gameUrl });
  return `https://x.com/intent/post?${q.toString()}`;
}

export class RunTracker {
  private state: RunView['state'] = 'running';
  private time = 0;
  private kills = 0;
  private bosses = 0;
  private result: RunResult | undefined;
  private winPending = false;
  private offs: (() => void)[] = [];

  constructor(
    private readonly events: EventBus<GameEvents>,
    private readonly playerId: () => number | null,
    /** The public game link for shares (the published River artifact; defaults to this page). */
    private readonly gameUrl: () => string = () => (typeof location !== 'undefined' ? location.origin + location.pathname : ''),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.offs.push(
      events.on('hit', (e) => {
        if (this.state === 'running' && e.killed && e.attackerId === this.playerId()) this.kills++;
      }),
      events.on('bossDefeated', (e) => {
        if (this.state !== 'running' || this.winPending || e.boss !== BOSS_ORDER[this.bosses]) return;
        this.bosses++;
        if (this.bosses >= BOSS_ORDER.length) this.winPending = true;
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
    this.winPending = false;
    this.events.emit('runStart', { at: this.now() });
  }

  /** Advance the run clock by one simulation step (only while running). */
  step(dt: number): void {
    if (this.state !== 'running') return;
    this.time += dt;
    if (this.winPending) this.end(true);
  }

  get running(): boolean {
    return this.state === 'running';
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
