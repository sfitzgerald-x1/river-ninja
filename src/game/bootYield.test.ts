import { describe, expect, it } from 'vitest';
import { BOOT_VIDEO_MAX_WAIT_MS, BOOT_VIDEO_NAV_CAP_MS, waitBootVideo, yieldFrame, type BootVideoLike, type BootYieldEnv } from './bootYield';

function makeVideo(opts: { playing?: boolean; paused?: boolean; readyState?: number; error?: unknown } = {}) {
  const listeners = new Map<string, Set<() => void>>();
  const video: BootVideoLike & { emit(type: string): void } = {
    classList: { contains: (t) => t === 'playing' && !!opts.playing },
    paused: opts.paused ?? !opts.playing,
    readyState: opts.readyState ?? (opts.playing ? 3 : 0),
    error: opts.error ?? null,
    addEventListener(type, fn) {
      let s = listeners.get(type);
      if (!s) listeners.set(type, (s = new Set()));
      s.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
  };
  return video;
}

function makeEnv(over: Partial<{ now: number; hidden: boolean; reducedMotion: boolean; display: string }> = {}) {
  let t = over.now ?? 300;
  let nextId = 1;
  const rafs = new Map<number, () => void>();
  const timers = new Map<number, { ms: number; cb: () => void }>();
  const env: BootYieldEnv = {
    now: () => t,
    hidden: () => !!over.hidden,
    reducedMotion: () => !!over.reducedMotion,
    getStyleDisplay: () => over.display ?? 'block',
    raf: (cb) => { const id = nextId++; rafs.set(id, cb); return id; },
    cancelRaf: (id) => { rafs.delete(id); },
    setTimer: (cb, ms) => { const id = nextId++; timers.set(id, { ms, cb }); return id as unknown as ReturnType<typeof setTimeout>; },
    clearTimer: (id) => { timers.delete(id as unknown as number); },
  };
  return {
    env,
    rafs,
    timers,
    flushRaf: () => { for (const [id, cb] of [...rafs]) { rafs.delete(id); cb(); } },
    flushTimers: () => { for (const [id, entry] of [...timers]) { timers.delete(id); t += entry.ms; entry.cb(); } },
  };
}

const makeDoc = (video: BootVideoLike | null) => ({
  getElementById: (id: string) => (id === 'boot-scene' || id === 'boot-veil' ? { querySelector: () => video } : null),
});

describe('bootYield', () => {
  it('skips immediately when no video, hidden, reduced motion, display:none, or already errored', async () => {
    const e = makeEnv();
    await waitBootVideo(makeDoc(null), e.env);
    await waitBootVideo(makeDoc(makeVideo({ error: { code: 4 } })), e.env);
    await waitBootVideo(makeDoc(makeVideo()), makeEnv({ hidden: true }).env);
    await waitBootVideo(makeDoc(makeVideo()), makeEnv({ reducedMotion: true }).env);
    await waitBootVideo(makeDoc(makeVideo()), makeEnv({ display: 'none' }).env);
    expect(e.timers.size).toBe(0);
    expect(e.rafs.size).toBe(0);
  });

  it('when video is already playing (CSS class), yields one compositor frame and resolves', async () => {
    const e = makeEnv();
    let done = false;
    const p = waitBootVideo(makeDoc(makeVideo({ playing: true })), e.env).then(() => { done = true; });
    expect(done).toBe(false);
    expect(e.rafs.size).toBe(1);
    e.flushRaf();
    await p;
    expect(done).toBe(true);
  });

  it('waits for playing event + one compositor frame, and resolves early on error', async () => {
    const e = makeEnv({ now: 350 });
    const v = makeVideo();
    let done = false;
    const p = waitBootVideo(makeDoc(v), e.env).then(() => { done = true; });
    expect([...e.timers.values()][0].ms).toBe(BOOT_VIDEO_MAX_WAIT_MS);
    v.emit('playing');
    expect(done).toBe(false);
    expect(e.rafs.size).toBe(1);
    e.flushRaf();
    await p;
    expect(done).toBe(true);

    // Early resolve on error
    const e2 = makeEnv({ now: 350 });
    const v2 = makeVideo();
    let done2 = false;
    const p2 = waitBootVideo(makeDoc(v2), e2.env).then(() => { done2 = true; });
    v2.emit('error');
    await p2;
    expect(done2).toBe(true);
    expect(e2.timers.size).toBe(0);
  });

  it('caps timeout at min(200 ms, max(0, 1000 ms - navTime))', async () => {
    const eLate = makeEnv({ now: 920 });
    const pLate = waitBootVideo(makeDoc(makeVideo()), eLate.env);
    expect([...eLate.timers.values()][0].ms).toBe(BOOT_VIDEO_NAV_CAP_MS - 920);
    eLate.flushTimers();
    await pLate;

    // Past 1 s after navigation -> resolves immediately without waiting (even if already playing)
    const ePast = makeEnv({ now: 1200 });
    await waitBootVideo(makeDoc(makeVideo()), ePast.env);
    await waitBootVideo(makeDoc(makeVideo({ playing: true })), ePast.env);
    expect(ePast.timers.size).toBe(0);
    expect(ePast.rafs.size).toBe(0);

    // Already playing at 999 ms -> frame fallback is bounded by remaining 1 ms budget
    const eTight = makeEnv({ now: 999 });
    const pTight = waitBootVideo(makeDoc(makeVideo({ playing: true })), eTight.env);
    expect([...eTight.timers.values()][0].ms).toBe(1);
    eTight.flushTimers();
    await pTight;
  });

  it('yieldFrame resolves via rAF when visible and timer fallback when hidden', async () => {
    const e = makeEnv();
    const p = yieldFrame(e.env);
    expect(e.rafs.size).toBe(1);
    e.flushRaf();
    await p;

    const eH = makeEnv({ hidden: true });
    const pH = yieldFrame(eH.env);
    expect(eH.rafs.size).toBe(0);
    expect(eH.timers.size).toBe(1);
    eH.flushTimers();
    await pH;
  });
});
