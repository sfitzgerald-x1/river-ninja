import { describe, expect, it } from 'vitest';
import { settings } from './state';
import { TIER_FALLBACK_KEY as KEY, TIER_FALLBACK_TTL_MS as TTL, createTierWatch, readSavedTier, saveMediumTier, type TierWatch } from './tierFallback';

const NOW = 1_000_000;
const SLOW = 40, FAST = 16; // ms a picture
const EXPLICIT = ['tier=high', 'tier=medium', 'tier=low', 'look=aaa', 'look=today'];
const query = (s = '') => new URLSearchParams(s);

function memory(saved?: string) {
  const map = new Map<string, string>(saved === undefined ? [] : [[KEY, saved]]);
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}
const entry = (until: number, tier = 'medium') => JSON.stringify({ tier, until });

function setup(over: Partial<Parameters<typeof createTierWatch>[0]> = {}) {
  const storage = memory();
  return { storage, watch: createTierWatch({ query: query(), activeTier: 'high', phone: false, nowMs: () => NOW, storage, ...over }) };
}
/** Plays `ms` at `dt` a picture; how often the watch triggered. */
function play(watch: TierWatch, ms: number, dt = SLOW, playing = true): number {
  let hits = 0;
  for (let i = 0; i < Math.round(ms / dt); i++) if (watch.sample(dt, playing)) hits++;
  return hits;
}
const warm = (watch: TierWatch) => play(watch, 10_000);

describe('the watch', () => {
  it('steps down to medium only, once', () => {
    const { storage, watch } = setup();
    expect(play(watch, 120_000)).toBe(1);
    expect([...storage.map]).toEqual([[KEY, entry(NOW + TTL)]]);
    storage.map.clear();
    expect(play(watch, 120_000)).toBe(0);
    expect(storage.map.size).toBe(0);
  });

  it.each(['medium', 'low', 'today', 'other'])('does nothing in %s: there is no further step', (activeTier) => {
    const { storage, watch } = setup({ activeTier });
    expect(play(watch, 120_000)).toBe(0);
    expect(storage.map.size).toBe(0);
  });

  it('lets the first 10 s of play count for nothing', () => {
    const { storage, watch } = setup();
    expect(play(watch, 10_000)).toBe(0);
    expect(play(watch, 14_960)).toBe(0); // (15 s of play and more, but not after the warm-up)
    expect(storage.map.size).toBe(0);
    expect(watch.sample(SLOW, true)).toBe(true);
  });

  it('counts only play towards the 10 s, and keeps what it has over a pause', () => {
    const { watch } = setup();
    play(watch, 60_000, SLOW, false);
    play(watch, 6_000);
    play(watch, 60_000, SLOW, false);
    play(watch, 4_000);
    expect(play(watch, 14_960)).toBe(0);
    expect(watch.sample(SLOW, true)).toBe(true);
  });

  it('asks for 15 s in a row: 14.5 s are too few', () => {
    const { storage, watch } = setup();
    warm(watch);
    expect(play(watch, 14_500)).toBe(0);
    expect(storage.map.size).toBe(0);
    expect(play(watch, 520)).toBe(1);
    expect(storage.map.size).toBe(1);
  });

  it('takes a median of exactly 28 ms as fast enough', () => {
    const at = setup().watch, over = setup().watch;
    warm(at);
    warm(over);
    expect(play(at, 60_000, 28)).toBe(0);
    expect(play(over, 16_000, 29)).toBe(1);
  });

  it('goes by the median: single long pictures do not make a machine slow', () => {
    const { watch } = setup();
    warm(watch);
    let hits = 0;
    for (let i = 0; i < 6_000; i++) if (watch.sample(i % 3 ? FAST : 100, true)) hits++;
    expect(hits).toBe(0);
  });

  it('starts over after one fast window', () => {
    const { watch } = setup();
    warm(watch);
    expect(play(watch, 12_000)).toBe(0);
    expect(play(watch, 3_008, FAST)).toBe(0);
    expect(play(watch, 14_960)).toBe(0);
    expect(watch.sample(SLOW, true)).toBe(true);
  });

  // pause, hidden tab, lost focus, entrance and loading all reach the watch as `playing: false`
  it('starts over after a single interrupted picture, without a second warm-up', () => {
    const { watch } = setup();
    warm(watch);
    expect(play(watch, 14_960)).toBe(0);
    expect(watch.sample(SLOW, false)).toBe(false);
    expect(play(watch, 14_960)).toBe(0);
    expect(watch.sample(SLOW, true)).toBe(true);
  });

  it('never triggers while he is not playing', () => {
    const { watch } = setup();
    warm(watch);
    expect(play(watch, 120_000, SLOW, false)).toBe(0);
  });

  it.each(EXPLICIT)('stores nothing with ?%s in the address', (q) => {
    const { storage, watch } = setup({ query: query(q) });
    expect(play(watch, 120_000)).toBe(0);
    expect(saveMediumTier(query(q), storage, NOW)).toBe(false);
    expect(storage.map.size).toBe(0);
  });

  it('stores nothing on a phone', () => {
    const { storage, watch } = setup({ phone: true });
    expect(play(watch, 120_000)).toBe(0);
    expect(storage.map.size).toBe(0);
  });

  it('survives a browser that keeps nothing', () => {
    const full = { setItem: () => { throw new Error('full'); } };
    for (const storage of [null, full]) {
      expect(play(setup({ storage }).watch, 120_000)).toBe(0);
      expect(saveMediumTier(query(), storage, NOW)).toBe(false);
    }
  });
});

describe('the saved step', () => {
  it('opens in medium for 24 h, then gives high another try and forgets the entry', () => {
    const storage = memory();
    expect(saveMediumTier(query(), storage, NOW)).toBe(true);
    for (const now of [NOW, NOW + 86_400_000 - 1])
      expect(settings(query(), false, storage, now)).toMatchObject({ medium: true, env: true, pbr: true, probes: false, ssr: false, taa: false, bloom: false });
    expect(storage.map.size).toBe(1);
    expect(settings(query(), false, storage, NOW + 86_400_000)).toEqual(settings(query('tier=high'), false, null, NOW));
    expect(storage.map.size).toBe(0);
  });

  it.each(EXPLICIT)('gives way to ?%s, and stays stored', (q) => {
    const storage = memory(entry(NOW + TTL));
    expect(readSavedTier(query(q), storage, NOW)).toBeNull();
    expect(settings(query(q), false, storage, NOW)).toEqual(settings(query(q), false, null, NOW));
    expect(storage.map.size).toBe(1);
  });

  it('changes nothing on a phone', () => {
    const storage = memory(entry(NOW + TTL));
    expect(settings(query(), true, storage, NOW)).toEqual(settings(query(), true, null, NOW));
  });

  it.each(['{', 'null', '7', '{}', '{"tier":"medium"}', '{"tier":"medium","until":"later"}', entry(NOW + TTL, 'today'), entry(NOW + TTL, 'low')])('drops the unusable entry %s', (saved) => {
    const storage = memory(saved);
    expect(readSavedTier(query(), storage, NOW)).toBeNull();
    expect(storage.map.size).toBe(0);
  });

  it('survives a storage that throws', () => {
    const fail = () => { throw new Error('blocked'); };
    expect(readSavedTier(query(), { getItem: fail, removeItem: fail }, NOW)).toBeNull();
    expect(readSavedTier(query(), null, NOW)).toBeNull();
  });
});
