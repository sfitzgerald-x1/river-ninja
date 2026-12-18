// A measurement window with guaranteed cleanup: poll until the run arrives (resolve) or a driver hook fails (reject),
// running `cleanup` in `finally` either way — so instrumentation installed for the window (the re-key counter) is
// always removed before the caller publishes completion.
import type { Captured } from './instrument';

export interface RunState {
  finished: boolean;
  /** a driver hook threw: the run can no longer finish (independent of the thrown value: `throw 0` counts) */
  failedFlag: boolean;
  /** what was thrown (may be any value, including 0 / undefined) */
  failed: unknown;
  /** a measurement window is open (failures settle it; outside one there is nothing to clean up) */
  active: boolean;
}

/** A printable description of any thrown value, never throwing (`String(Object.create(null))` throws a TypeError). */
export function describeError(e: unknown): string {
  try {
    const stack = (e as { stack?: unknown } | null | undefined)?.stack;
    return String(stack ?? e);
  } catch {
    try {
      return Object.prototype.toString.call(e);
    } catch {
      return '[unprintable thrown value]';
    }
  }
}

/**
 * Route the instrumentation's driver failures into a RunState: every driver hook (beforeStep, beforeFollow,
 * afterFrame) is guarded by `instrument`, which detaches the driver and calls `cap.onDriverError`. `onError(e, inRun)`
 * reports it; when no window is open (`inRun` false) the caller may publish completion at once.
 */
export function guardRun(cap: Pick<Captured, 'onDriverError'>, onError: (e: unknown, inRun: boolean) => void): RunState {
  const run: RunState = { finished: false, failedFlag: false, failed: undefined, active: false };
  cap.onDriverError = (e) => {
    run.failed = e;
    run.failedFlag = true; // recorded first: the window settles even if the reporter below throws
    onError(e, run.active);
  };
  return run;
}

/**
 * Resolves with cleanup()'s result once `state.finished`; rejects with `state.failed` when a driver hook failed, or
 * with a deadline error after `deadlineMs` (a run that can never finish, e.g. speed 0) — cleanup runs first either way.
 */
export async function measureWindow<T>(state: RunState, cleanup: () => T, next: (cb: () => void) => void, deadlineMs = 30 * 60_000, now: () => number = () => performance.now()): Promise<T> {
  // a NaN, infinite or non-positive deadline would never fire (or fire at once): refuse it before the window opens
  // (cleanup still runs: the caller installed what it removes when it built the argument)
  if (!Number.isFinite(deadlineMs) || !(deadlineMs > 0)) {
    cleanup();
    throw new RangeError(`measureWindow: deadline must be > 0 ms (got ${deadlineMs})`);
  }
  let out!: T;
  state.active = true;
  const until = now() + deadlineMs;
  try {
    await new Promise<void>((res, rej) => {
      const check = () => {
        if (state.failedFlag) rej(state.failed);
        else if (state.finished) res();
        else if (now() > until) rej(new Error(`measurement window passed its ${(deadlineMs / 1000).toFixed(0)} s deadline without finishing`));
        else next(check);
      };
      check();
    });
  } finally {
    state.active = false;
    out = cleanup();
  }
  return out;
}

/**
 * Run `fn` with `cap.invulnerable` on — the attack workload exists only inside the measurement window — and put the
 * previous value back on EVERY exit: success, a deadline, a driver failure, a throw.
 */
export async function invulnerableDuring<T>(cap: { invulnerable: boolean }, fn: () => Promise<T>): Promise<T> {
  const before = cap.invulnerable;
  cap.invulnerable = true;
  try {
    return await fn();
  } finally {
    cap.invulnerable = before;
  }
}
