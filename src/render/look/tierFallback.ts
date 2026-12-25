// A computer too weak for the high look gets `medium` from its next load on, for a day. Never `today`: that stays the player's own choice.
export const TIER_FALLBACK_KEY = 'rn-look-tier-fallback';
export const TIER_FALLBACK_TTL_MS = 24 * 60 * 60 * 1000;

/** ms of play at the start that count for nothing: late loads and first sights stutter on any machine. */
const WARMUP_MS = 10_000;
const WINDOW_MS = 3_000;
/** Slow windows in a row that decide it: 15 s. */
const SLOW_WINDOWS = 5;
const SLOW_FRAME_MS = 28;

/** An address that names a look or a tier decides alone: nothing is read or stored. */
const explicit = (q: URLSearchParams): boolean => q.has('tier') || q.has('look');

/** The browser's storage; null without one, or where even asking for it throws (site data blocked). */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readSavedTier(q: URLSearchParams, storage: Pick<Storage, 'getItem' | 'removeItem'> | null = browserStorage(), nowMs = Date.now()): 'medium' | null {
  if (!storage || explicit(q)) return null;
  try {
    const raw = storage.getItem(TIER_FALLBACK_KEY);
    if (raw === null) return null;
    try {
      const saved = JSON.parse(raw) as { tier?: unknown; until?: unknown } | null;
      if (saved?.tier === 'medium' && typeof saved.until === 'number' && nowMs < saved.until) return 'medium';
    } catch { /* not JSON: removed below */ }
    storage.removeItem(TIER_FALLBACK_KEY);
  } catch { /* storage is optional */ }
  return null;
}

/** True when it was stored. */
export function saveMediumTier(q: URLSearchParams, storage: Pick<Storage, 'setItem'> | null = browserStorage(), nowMs = Date.now()): boolean {
  if (!storage || explicit(q)) return false;
  try {
    storage.setItem(TIER_FALLBACK_KEY, JSON.stringify({ tier: 'medium', until: nowMs + TIER_FALLBACK_TTL_MS }));
    return true;
  } catch {
    return false;
  }
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface TierWatch {
  /** Once per picture. True on the one call that stores `medium`; after that nothing is watched any more. */
  sample(frameDtMs: number, playing: boolean): boolean;
}

export function createTierWatch(opts: {
  query: URLSearchParams;
  activeTier: string;
  phone: boolean;
  nowMs: () => number;
  storage?: Pick<Storage, 'setItem'> | null;
}): TierWatch {
  let done = opts.phone || opts.activeTier !== 'high' || explicit(opts.query);
  let warmup = 0;
  let frames: number[] = [];
  let windowMs = 0;
  let slowWindows = 0;
  return {
    sample(frameDtMs, playing) {
      if (done) return false;
      if (!playing) { // (the warm-up only waits; the slow streak starts over)
        frames = [];
        windowMs = slowWindows = 0;
        return false;
      }
      if (warmup < WARMUP_MS) {
        warmup += frameDtMs;
        return false;
      }
      frames.push(frameDtMs);
      windowMs += frameDtMs;
      if (windowMs < WINDOW_MS) return false;
      slowWindows = median(frames) > SLOW_FRAME_MS ? slowWindows + 1 : 0;
      frames = [];
      windowMs = 0;
      if (slowWindows < SLOW_WINDOWS) return false;
      done = true;
      return saveMediumTier(opts.query, opts.storage, opts.nowMs());
    },
  };
}
