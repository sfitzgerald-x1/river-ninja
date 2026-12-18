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

/**
 * Route the instrumentation's driver failures into a RunState: every driver hook (beforeStep, beforeFollow,
 * afterFrame) is guarded by `instrument`, which detaches the driver and calls `cap.onDriverError`. `onError(e, inRun)`
 * reports it; when no window is open (`inRun` false) the caller may publish completion at once.
 */
export function guardRun(cap: Pick<Captured, 'onDriverError'>, onError: (e: unknown, inRun: boolean) => void): RunState {
  const run: RunState = { finished: false, failedFlag: false, failed: undefined, active: false };
  cap.onDriverError = (e) => {
    run.failed = e;
    run.failedFlag = true;
    onError(e, run.active);
  };
  return run;
}

/** Resolves with cleanup()'s result once `state.finished`; rejects with `state.failed` (after cleanup ran). */
export async function measureWindow<T>(state: RunState, cleanup: () => T, next: (cb: () => void) => void): Promise<T> {
  let out!: T;
  state.active = true;
  try {
    await new Promise<void>((res, rej) => {
      const check = () => (state.failedFlag ? rej(state.failed) : state.finished ? res() : next(check));
      check();
    });
  } finally {
    state.active = false;
    out = cleanup();
  }
  return out;
}
