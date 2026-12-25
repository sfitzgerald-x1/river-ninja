import { describe, expect, it, vi } from 'vitest';
import { awaitGardenChunk, canHideBootVeil, type BootVeilHost } from './bootVeil';

function fakeVeil(initialFailed = false) {
  const dataset: Record<string, string> = initialFailed ? { failed: '1' } : {};
  const style = { opacity: '1' };
  const el = { dataset, style } as unknown as HTMLElement;
  let shown: string | null = null;
  const fills: number[] = [];
  const host: BootVeilHost = {
    veil: () => el,
    bootFail: (msg) => {
      // Mirrors game.html's fail(): returns early if dataset.failed is still set
      if (dataset.failed) return;
      dataset.failed = '1';
      shown = msg;
    },
    fill: (f) => fills.push(f),
  };
  return { el, dataset, style, host, shown: () => shown, fills };
}

describe('boot veil & lazy garden chunk wait (Captain c1d1c903)', () => {
  it('1. a stray error during loading (dataset.failed) still lets hideBootVeil start the game', () => {
    const { el } = fakeVeil(true);
    expect(canHideBootVeil(el)).toBe(true);
  });

  it('2. a failed garden chunk sets dataset.fatal, shows Reload message even if failed was already set, and keeps the veil', async () => {
    const { el, dataset, host, shown } = fakeVeil(true);
    const ok = await awaitGardenChunk(Promise.reject(new Error('network error')), host, 0.88, 50);
    expect(ok).toBe(false);
    expect(dataset.fatal).toBe('1');
    expect(shown()).toContain('Could not load the temple garden');
    expect(canHideBootVeil(el)).toBe(false);
  });

  it('3. a slow garden chunk is waited for past LOAD_CAP_MS with progress moving (and absent chunk returns immediately)', async () => {
    const { el, host, fills } = fakeVeil(false);
    expect(await awaitGardenChunk(undefined, host, 0.88, 20)).toBe(true);
    expect(fills).toHaveLength(0);

    vi.useFakeTimers();
    try {
      let resolve!: () => void;
      const slow = new Promise<void>((r) => { resolve = r; });
      const pending = awaitGardenChunk(slow, host, 0.88, 1000);
      await vi.advanceTimersByTimeAsync(20_000); // well past 15 s LOAD_CAP_MS
      expect(fills.length).toBeGreaterThan(3);
      resolve();
      expect(await pending).toBe(true);
      expect(canHideBootVeil(el)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
