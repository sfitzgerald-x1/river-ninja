import { describe, expect, it } from 'vitest';
import { buildAscent, buildJourney } from '../world';
import { loadLevel, parsePrebuilt, prebuiltAssetFor, prebuiltJson } from './prebuiltLevel';

const ASSETS = { journey: './assets/level-journey-1-aaaa.json', ascent: './assets/level-ascent-1-bbbb.json' };

describe('prebuilt default level', () => {
  it('serves only the default seed of a shipped level, never ?test or ?nocache', () => {
    expect(prebuiltAssetFor(new URLSearchParams(''), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('level=ascent'), ASSETS)).toBe(ASSETS.ascent);
    expect(prebuiltAssetFor(new URLSearchParams('seed=1'), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('seed=2'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams('test'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams('nocache=1'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams(''), {})).toBeNull(); // the dev server: no assets
  });

  // The asset IS the level: what the game parses must equal what it would have built, field for field (no Infinity /
  // NaN / -0 / undefined / class instances / typed arrays lost in JSON), and the build must be deterministic so the
  // asset made at `vite build` is the level this code builds.
  it.each([
    ['journey', buildJourney],
    ['ascent', buildAscent],
  ] as const)('%s seed 1 survives the JSON round trip exactly, and builds deterministically', (_id, build) => {
    const a = build(1);
    const text = prebuiltJson(a);
    const back = parsePrebuilt(text);
    expect(back).toStrictEqual(JSON.parse(JSON.stringify(a)));
    expect(back).toEqual(a);
    expect(prebuiltJson(build(1))).toBe(text);
  }, 180_000);

  it('a bad asset falls back to the build, a good one is used', async () => {
    const level = buildAscent(1);
    const built = { ...level, name: 'built here' };
    const ok = (text: string) => async () => ({ ok: true, status: 200, text: async () => text });
    const good = await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(prebuiltJson(level)));
    expect(good.source).toBe('prebuilt');
    expect(good.level.name).toBe(level.name);
    const missing = await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, async () => ({ ok: false, status: 404, text: async () => '' }));
    expect(missing).toEqual({ level: built, source: 'built' });
    const truncated = await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(prebuiltJson(level).slice(0, 1000)));
    expect(truncated.source).toBe('built');
    const tampered = JSON.parse(prebuiltJson(level));
    tampered.level.solids.pop();
    const mismatch = await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(JSON.stringify(tampered)));
    expect(mismatch.source).toBe('built');
    const other = await loadLevel(new URLSearchParams('level=ascent&seed=3'), () => built, ASSETS, ok(prebuiltJson(level)));
    expect(other.source).toBe('built');
    // a file missing its counts, or with a broken solid, is refused (not accepted and failing later)
    const noCounts = JSON.parse(prebuiltJson(level));
    noCounts.counts = {};
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(JSON.stringify(noCounts)))).source).toBe('built');
    for (const [k, i] of [['checkpoints', 0], ['decor', 0], ['forts', 0], ['rivers', 0]] as const) {
      const bad = JSON.parse(prebuiltJson(level));
      bad.level[k][i] = null;
      expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(JSON.stringify(bad)))).source, k).toBe('built');
    }
    const badSolid = JSON.parse(prebuiltJson(level));
    badSolid.level.solids[0] = null;
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, ok(JSON.stringify(badSolid)))).source).toBe('built');
    // a stalled download (no answer, or a body that never ends) falls back at the deadline
    const stall = async () => new Promise<never>(() => {});
    const t0 = Date.now();
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, stall, 50)).source).toBe('built');
    const slowBody = async () => ({ ok: true, status: 200, text: () => new Promise<string>(() => {}) });
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, slowBody, 50)).source).toBe('built');
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 60_000);
});
