// Fatal boot-veil guard & garden-chunk waiter (Captain c1d1c903):
// - A stray error during loading sets `dataset.failed` on #boot-veil (game.html), which must NOT stop the game from starting.
// - Only `dataset.fatal` (set when a required chunk like the garden's drawing fails after retry) keeps hideBootVeil() from fading.
// - When `gardenChunk` is present (only when courtStands(level)), startup waits for it even past LOAD_CAP_MS while keeping progress moving.

export interface BootVeilHost {
  veil(): HTMLElement | null;
  bootFail(msg: string): void;
  fill(fraction: number, ms?: number): void;
}

export function canHideBootVeil(v: HTMLElement | null): v is HTMLElement {
  return !!v && !v.dataset.fatal;
}

export function fatalBootFail(host: BootVeilHost, msg: string): void {
  const v = host.veil();
  if (v) {
    v.dataset.fatal = '1';
    // game.html's fail() returns early if dataset.failed is already set by an earlier stray error; clear it so the fatal message comes through.
    delete v.dataset.failed;
    v.style.opacity = '1';
  }
  host.bootFail(msg);
}

/** Wait for `gardenChunk` beyond `LOAD_CAP_MS` (only when defined, i.e. courtStands(level)), nudging the progress bar while it arrives.
 *  Returns true to continue startup, false if the chunk failed (after showing the fatal Reload veil). */
export async function awaitGardenChunk(
  gardenChunk: Promise<void> | undefined,
  host: BootVeilHost,
  fromFill = 0.88,
  nudgeMs = 1500,
): Promise<boolean> {
  if (!gardenChunk) return true;
  let fill = fromFill;
  const tick = setInterval(() => {
    fill = Math.min(0.96, fill + (0.96 - fill) * 0.25);
    host.fill(fill, nudgeMs);
  }, nudgeMs);
  try {
    await gardenChunk;
    return true;
  } catch {
    fatalBootFail(host, 'Could not load the temple garden. Please reload to try again.');
    return false;
  } finally {
    clearInterval(tick);
  }
}
