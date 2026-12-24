// Pre-boot video yield and between-phase frame yields for the loading screen (src/game/main.ts).
// Keeps the main thread breathing so a pre-started #boot-scene <video> presents its first frame and keeps playing
// on the compositor while level/scene setup runs. Zero simulation changes; never stalls if hidden, reduced-motion, or missing.

export interface BootVideoLike {
  readonly classList: { contains(token: string): boolean };
  readonly paused?: boolean;
  readonly readyState?: number;
  readonly error?: unknown;
  addEventListener(type: string, fn: () => void, opts?: { once?: boolean }): void;
  removeEventListener(type: string, fn: () => void): void;
}

export interface BootYieldEnv {
  now(): number;
  hidden(): boolean;
  reducedMotion(): boolean;
  getStyleDisplay(el: BootVideoLike): string;
  raf(cb: () => void): number;
  cancelRaf(id: number): void;
  setTimer(cb: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimer(id: ReturnType<typeof setTimeout>): void;
}

/** At most 200 ms extra, and never later than 1000 ms after navigation start. */
export const BOOT_VIDEO_MAX_WAIT_MS = 200;
export const BOOT_VIDEO_NAV_CAP_MS = 1000;

function browserEnv(): BootYieldEnv {
  return {
    now: () => (typeof performance !== 'undefined' ? performance.now() : 0),
    hidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
    reducedMotion: () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    getStyleDisplay: (el) => (typeof getComputedStyle === 'function' ? getComputedStyle(el as unknown as Element).display : ''),
    raf: (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : (setTimeout(cb, 0) as unknown as number)),
    cancelRaf: (id) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
    },
    setTimer: (cb, ms) => setTimeout(cb, ms),
    clearTimer: (id) => clearTimeout(id),
  };
}

/** Yield one animation frame so the compositor can present pending frames between heavy synchronous boot phases.
 *  Falls back to a 50 ms timer when the tab is hidden (where rAF is throttled). */
export function yieldFrame(
  env: Pick<BootYieldEnv, 'hidden' | 'raf' | 'cancelRaf' | 'setTimer' | 'clearTimer'> = browserEnv(),
  maxMs = 50,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let rafId = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      env.clearTimer(timer);
      if (rafId) env.cancelRaf(rafId);
      resolve();
    };
    const timer = env.setTimer(finish, Math.min(maxMs, env.hidden() ? 16 : 50));
    if (!env.hidden()) rafId = env.raf(finish);
  });
}

/** Before heavy boot work starts, give an already-started, visible `#boot-scene video` a bounded window to reach
 *  `playing` and present one compositor frame. Resolves immediately when no visible autoplay video exists, on error,
 *  under reduced motion, or when the budget (`min(200 ms, max(0, 1000 ms - navTime))`) expires. */
export function waitBootVideo(
  doc: { getElementById(id: string): { querySelector(sel: string): BootVideoLike | null } | null } | null | undefined,
  env: BootYieldEnv = browserEnv(),
): Promise<void> {
  if (!doc || env.hidden() || env.reducedMotion()) return Promise.resolve();
  const veil = doc.getElementById('boot-veil');
  const scene = doc.getElementById('boot-scene');
  const video = scene?.querySelector('video') ?? veil?.querySelector('#boot-scene video') ?? null;
  if (!video || video.error) return Promise.resolve();
  if (env.getStyleDisplay(video) === 'none') return Promise.resolve();

  const budget = Math.min(BOOT_VIDEO_MAX_WAIT_MS, Math.max(0, BOOT_VIDEO_NAV_CAP_MS - env.now()));
  if (budget <= 0) return Promise.resolve();
  const alreadyPlaying = video.classList.contains('playing') || (video.paused === false && (video.readyState ?? 0) >= 2);
  if (alreadyPlaying) return yieldFrame(env, budget);

  return new Promise((resolve) => {
    let settled = false;
    let rafId = 0;
    const cleanup = () => {
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', finish);
      env.clearTimer(timer);
      if (rafId) env.cancelRaf(rafId);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onPlaying = () => {
      if (settled) return;
      video.removeEventListener('playing', onPlaying);
      // Give the compositor one frame to present the playing video (still bounded by `timer`).
      rafId = env.raf(finish);
    };
    const timer = env.setTimer(finish, budget);
    video.addEventListener('playing', onPlaying, { once: true });
    video.addEventListener('error', finish, { once: true });
  });
}
