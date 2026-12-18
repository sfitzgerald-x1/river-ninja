// A measurement window with guaranteed cleanup: poll until the run arrives (resolve) or a driver hook fails (reject),
// running `cleanup` in `finally` either way — so instrumentation installed for the window (the re-key counter) is
// always removed before the caller publishes completion.

export interface RunState {
  finished: boolean;
  /** set when a driver hook threw: the run can no longer finish */
  failed: unknown;
}

/** Resolves with cleanup()'s result once `state.finished`; rejects with `state.failed` (after cleanup ran). */
export async function measureWindow<T>(state: RunState, cleanup: () => T, next: (cb: () => void) => void): Promise<T> {
  let out!: T;
  try {
    await new Promise<void>((res, rej) => {
      const check = () => (state.failed ? rej(state.failed) : state.finished ? res() : next(check));
      check();
    });
  } finally {
    out = cleanup();
  }
  return out;
}
