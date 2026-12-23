// The live count on the pause screen: "12 ninjas ascending". How many pages have the game open and in view right now,
// this one included.
//
// The game names no server. A build may be told where a counter is with VITE_ASCENDING_URL: an address RELATIVE to the
// page (e.g. "./ascending") at which the host serving the page accepts a WebSocket and sends the count, as digits,
// whenever it changes. An open socket is a ninja; that is all the counter knows. A build without the option (the dev
// server, the tests, CI, a copy served anywhere else) never opens a socket and never shows the line.
//
// The count is a courtesy and must never cost the game anything: no address, a refusal, a slow or an odd answer all
// mean "no line". Nothing identifies the page: no id is made, sent or stored; the socket carries one keep-alive word.
// This file touches no DOM: main.ts gives it the socket, the timers and the page's visibility (the tests give fakes).

/** The line's two halves: ["12 ninjas", "ascending"]. A narrow phone sets them as two rows. */
export function ascendingRows(n: number): [string, string] {
  return [`${n.toLocaleString('en-US')} ${n === 1 ? 'ninja' : 'ninjas'}`, 'ascending'];
}

/** "1 ninja ascending", "2 ninjas ascending", "1,204 ninjas ascending". */
export function ascendingLabel(n: number): string {
  return ascendingRows(n).join(' ');
}

/** A distance in whole device pixels, so letters moved by it stay sharp; 0 when it is no number. */
function devicePixels(distance: number, perPixel: number): number {
  const dpr = perPixel > 0 ? perPixel : 1;
  return Number.isFinite(distance) ? Math.round(distance * dpr) / dpr || 0 : 0;
}

/**
 * How far down (negative: up) words must move to sit level with a round button beside them. Words are read by their
 * letters' bodies, from the top of the first row's tall letters to the last row's baseline; a tail below it (g, j) hangs
 * and carries no weight. A browser centres the rows' boxes instead, which leaves the bodies a pixel or two off, so the
 * bodies are measured (`top`, `baseline`, in page pixels) and moved to `centre`. In whole device pixels; 0 when a
 * browser gives no measure.
 */
export function bodyShift(top: number, baseline: number, centre: number, perPixel = 1): number {
  return devicePixels(centre - (top + baseline) / 2, perPixel);
}

/**
 * How far right (negative: left) a row must move for its ink to end at `edge`. Rows set flush right end where their
 * boxes end, and an italic g reaches further past its box than an s does: two rows flush by their boxes are not flush
 * to the eye. `inkEnd` is where the row's last letter's ink ends, in page pixels.
 */
export function inkShift(inkEnd: number, edge: number, perPixel = 1): number {
  return devicePixels(edge - inkEnd, perPixel);
}

/** The largest count the line will show; anything else a counter says is not a count. */
export const MAX_SHOWN = 99_999;

/** A message from the counter, as a count: a whole number from 1 to MAX_SHOWN written in digits, or null. */
export function readCount(data: unknown): number | null {
  if (typeof data !== 'string' || !/^[1-9]\d{0,4}$/.test(data)) return null;
  return Number(data);
}

/** The socket address for the build option, resolved against the page's own address; null when the option is unset,
 *  unreadable, or would leave the page's own origin (the option can never make the game call another host). */
export function counterUrl(option: string | undefined, page: string): string | null {
  if (!option) return null;
  try {
    const here = new URL(page);
    const u = new URL(option, here);
    if (u.origin !== here.origin || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

/** The part of a WebSocket this file uses. */
export interface CounterSocket {
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface CounterDeps {
  open(url: string): CounterSocket;
  /** Is the page in view? */
  visible(): boolean;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** 0 ≤ x < 1 */
  random(): number;
}

export const ANSWER_MS = 10_000; // a socket that has not said a count by then is given up on…
// …at the last of this many looks, equally spaced, and not by one timer. A page whose thread was held up (a slow phone
// building the level) runs a timer that came due and the socket's waiting answer in no promised order, and one late
// timer threw the answer away. Each look is set only when the one before has run, so the verdict takes this many
// separate turns of the page: an answer that has arrived has its turn first. On a page that is not held up nothing
// differs: the verdict comes at ANSWER_MS.
export const ANSWER_LOOKS = 10;
export const PING_MS = 45_000; // the keep-alive word, so the counter can tell a live page from a lost one
export const HIDDEN_MS = 20_000; // a page out of view this long is no longer ascending
export const HOLD_MS = 60_000; // a lost socket's last count stays on the line this long while it reconnects
export const RETRY_MS = 30_000; // the wait after a failure; doubled for each failure in a row…
export const RETRY_MAX_MS = 600_000; // …up to this
// A counter that has never answered is asked this many times at those growing waits, then only at the longest: it may
// not be there at all (a copy of the build served elsewhere), and it may only have been out of reach for a while.
export const FIRST_TRIES = 3;
export const REJOIN_MS: readonly [number, number] = [5_000, 30_000]; // after a working socket drops: one wait drawn from this span

/** One page's place in the count. `count` is what the line should say, or null for no line. */
export class AscendingCount {
  count: number | null = null;
  private socket: CounterSocket | null = null;
  private started = false;
  private stopped = false;
  private everCounted = false; // the counter has answered at least once in this page's life
  private counted = false; // …and on the socket open now
  private failures = 0; // in a row
  private notBefore = 0; // no new socket before this time
  private retry: unknown = null;
  private answer: unknown = null;
  private ping: unknown = null;
  private hide: unknown = null;
  private hold: unknown = null;

  constructor(private readonly url: string, private readonly deps: CounterDeps) {}

  /** Call once the game is running (not during the load). */
  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    if (this.deps.visible()) this.connect();
  }

  /** Call when the page goes out of view or comes back. */
  visibilityChanged(): void {
    if (!this.started || this.stopped) return;
    if (!this.deps.visible()) {
      this.clear('retry');
      if (this.socket && this.hide === null) this.hide = this.deps.setTimeout(() => { this.hide = null; this.leave(); }, HIDDEN_MS);
      return;
    }
    this.clear('hide');
    if (!this.socket && this.retry === null) this.schedule();
  }

  /** The page is going away. */
  stop(): void {
    this.stopped = true;
    this.leave();
  }

  /** Close the socket on purpose (not a failure) and show no line. */
  private leave(): void {
    for (const t of ['retry', 'answer', 'ping', 'hide', 'hold'] as const) this.clear(t);
    const s = this.socket;
    this.socket = null;
    this.count = null;
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null;
      try { s.close(); } catch { /* already gone */ }
    }
  }

  private clear(t: 'retry' | 'answer' | 'ping' | 'hide' | 'hold'): void {
    if (this[t] !== null) this.deps.clearTimeout(this[t]);
    this[t] = null;
  }

  /** Open a socket now, or at the time the last failure allows. */
  private schedule(): void {
    if (this.stopped || this.socket || this.retry !== null || !this.deps.visible()) return;
    const wait = this.notBefore - this.deps.now();
    if (wait <= 0) this.connect();
    else this.retry = this.deps.setTimeout(() => { this.retry = null; this.schedule(); }, wait);
  }

  private connect(): void {
    let s: CounterSocket;
    try { s = this.deps.open(this.url); } catch { this.failed(null); return; }
    this.socket = s;
    this.counted = false;
    this.lookLater(s, ANSWER_LOOKS);
    s.onopen = () => { if (this.socket === s) this.pingLater(s); };
    s.onmessage = (e) => {
      if (this.socket !== s) return;
      const n = readCount(e.data);
      if (n === null) return; // the keep-alive's answer, or nothing this page understands
      this.clear('answer');
      this.clear('hold');
      this.counted = this.everCounted = true;
      this.failures = 0;
      this.count = n;
    };
    s.onclose = s.onerror = () => this.failed(s);
  }

  /** No count yet on `s`: look again, and at the last of `left` looks give it up. */
  private lookLater(s: CounterSocket, left: number): void {
    this.answer = this.deps.setTimeout(() => {
      this.answer = null;
      if (this.socket !== s) return;
      if (left > 1) this.lookLater(s, left - 1);
      else this.failed(s);
    }, ANSWER_MS / ANSWER_LOOKS);
  }

  private pingLater(s: CounterSocket): void {
    this.ping = this.deps.setTimeout(() => {
      this.ping = null;
      if (this.socket !== s) return;
      try { s.send('ping'); } catch { /* the close that follows is handled */ }
      this.pingLater(s);
    }, PING_MS);
  }

  /** The socket `s` (or the attempt to make one) is over without our asking. */
  private failed(s: CounterSocket | null): void {
    if (s && this.socket !== s) return;
    const worked = this.counted;
    this.clear('answer');
    this.clear('ping');
    this.clear('hide');
    this.socket = null;
    this.counted = false;
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null;
      try { s.close(); } catch { /* already gone */ }
    }
    this.failures += 1;
    const r = this.deps.random();
    // a socket that worked and dropped (the counter restarted): come back soon, each page after its own wait;
    // anything else: wait longer after each failure in a row, and the longest once a counter that has never answered
    // has had its first tries. The page never stops asking, and never asks faster than that.
    const unmet = !this.everCounted && this.failures >= FIRST_TRIES;
    const wait = worked
      ? REJOIN_MS[0] + r * (REJOIN_MS[1] - REJOIN_MS[0])
      : (unmet ? RETRY_MAX_MS : Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (this.failures - 1))) * (0.75 + 0.5 * r);
    this.notBefore = this.deps.now() + wait;
    // the last count stays a while (no flicker through a reconnect), then the line goes
    if (this.count !== null && this.hold === null) this.hold = this.deps.setTimeout(() => { this.hold = null; this.count = null; }, HOLD_MS);
    this.schedule();
  }
}
