import { describe, expect, it } from 'vitest';
import { runnerImport } from 'vite';
import { crestPines } from '../render/world/crest';
import { buildAscent, buildJourney } from '../world';
import { STRETCH_OF } from '../world/stretch';
import { unpackLevel } from './levelPack';
import { assetHash, loadLevel, parsePrebuilt, prebuiltAssetFor, prebuiltJson, shippedStretch } from './prebuiltLevel';

/** The asset map a build would write for `text` (its real content hash in the name). */
const sha12 = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
const served = async (text: string) => ({ journey: `./assets/level-journey-1-${await sha12(text)}.json` });

/** The file's wrapper with its level unpacked, to damage a record of it (the parser takes a list that is not packed as it is). */
const opened = (text: string) => {
  const file = JSON.parse(text);
  return { ...file, level: unpackLevel(file.level) };
};

const ASSETS = { journey: './assets/level-journey-1-aaaa.json' };

// Reuse each read-only seed-1 fixture; the determinism rebuilds and Vite's separate module runner still build afresh.
function seed1Fixture(build: (seed: number) => ReturnType<typeof buildJourney>) {
  let level: ReturnType<typeof buildJourney> | undefined;
  return () => level ??= build(1);
}
const journeyAtSeed1 = seed1Fixture(buildJourney);
const ascentAtSeed1 = seed1Fixture(buildAscent);

describe('prebuilt default level', () => {
  it('serves only the journey at its default seed, also to an old ?level= link, never ?test or ?nocache', () => {
    expect(prebuiltAssetFor(new URLSearchParams(''), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('level=ascent'), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('level=valley'), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('level=ascent&seed=2'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams('seed=1'), ASSETS)).toBe(ASSETS.journey);
    expect(prebuiltAssetFor(new URLSearchParams('seed=2'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams('test'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams('nocache=1'), ASSETS)).toBeNull();
    expect(prebuiltAssetFor(new URLSearchParams(''), {})).toBeNull(); // the dev server: no assets
  });

  // The asset IS the level: what the game parses must equal what it would have built, field for field, and the
  // build must be deterministic so the asset made at `vite build` is the level this code builds.
  it.each([
    ['journey', journeyAtSeed1, buildJourney],
    ['ascent', ascentAtSeed1, buildAscent],
  ] as const)('%s seed 1 survives the JSON round trip exactly, and builds deterministically', (id, fixture, build) => {
    const a = fixture();
    const text = prebuiltJson(a);
    const back = parsePrebuilt(text);
    expect(back).toStrictEqual(JSON.parse(JSON.stringify(a)));
    // (to the last digit and in the same key order; and the packing earns its place: over 40 % off the plain text)
    const plain = JSON.stringify(a);
    expect(JSON.stringify(back) === plain).toBe(true);
    expect(text.length).toBeLessThan(plain.length * 0.6);
    // (the King's fort, and no other, keeps its short bows in the shipped file)
    expect(back.forts.filter((f) => f.shortBows).map((f) => f.id)).toEqual([1]);
    expect(prebuiltJson(build(1))).toBe(text);
    // the stretch record travels with it, so the crest pines (which map old coordinates by its cuts) are the build's own
    // (all of it but `replaced`, the build's own log, which stays with the built level)
    const record = STRETCH_OF.get(a);
    expect(STRETCH_OF.get(back)).toEqual(record && shippedStretch(record));
    expect(text).not.toContain('"replaced":');
    if (id === 'journey') expect(record?.replaced?.length).toBeGreaterThan(0);
    expect(crestPines(back)).toEqual(crestPines(a));
    // JSON writes -0 as 0; both face +Z for decor yaw. Restore the sign only on the parsed test copy for the raw comparison.
    for (const [i, d] of back.decor.entries()) {
      if (Object.is(d.yaw, 0) && Object.is(a.decor[i]?.yaw, -0)) d.yaw = -0;
    }
    expect(back).toEqual(a);
  }, 180_000);

  // Made the way vite.config.ts makes it (its own module runner), not with this test's copy of the modules: loading the
  // world and the writer separately gives each its own STRETCH_OF, and the shipped file loses the record.
  it('the file `vite build` writes carries the stretch record', async () => {
    const { module: pre } = await runnerImport<typeof import('./prebuiltBuild')>('./src/game/prebuiltBuild.ts', { configFile: false, logLevel: 'error' });
    const here = journeyAtSeed1();
    expect(STRETCH_OF.get(here)).toBeDefined();
    const shipped = parsePrebuilt(pre.prebuiltJson(pre.buildJourney(1)));
    expect(STRETCH_OF.get(shipped)).toEqual(shippedStretch(STRETCH_OF.get(here)!));
    expect(crestPines(shipped)).toEqual(crestPines(here));
  }, 180_000);

  it('refuses a file without its stretch record, or with a broken one', () => {
    const text = prebuiltJson(ascentAtSeed1());
    for (const stretch of [undefined, {}, { total: 100, cuts: [] }, { total: 100, cuts: [{ z: 632 }] }]) {
      expect(() => parsePrebuilt(JSON.stringify({ ...JSON.parse(text), stretch }))).toThrow(/stretch record/);
    }
  }, 60_000);

  it('waits for a builder that is downloaded first; without file and builder the page gets the reason', async () => {
    const built = { name: 'built late' } as ReturnType<typeof buildJourney>;
    expect(await loadLevel(new URLSearchParams('seed=3'), async () => built, ASSETS)).toEqual({ level: built, source: 'built' });
    const gone = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(loadLevel(new URLSearchParams(''), async () => { throw new Error('no builder'); }, ASSETS, gone)).rejects.toThrow('no builder');
  });

  it('a bad asset falls back to the build, a good one is used', async () => {
    const level = ascentAtSeed1();
    const built = { ...level, name: 'built here' };
    const ok = (text: string) => async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer });
    const goodText = prebuiltJson(level);
    const good = await loadLevel(new URLSearchParams(''), () => built, await served(goodText), ok(goodText));
    expect(good.source).toBe('prebuilt');
    expect(good.level.name).toBe(level.name);
    const missing = await loadLevel(new URLSearchParams(''), () => built, ASSETS, async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }));
    expect(missing).toEqual({ level: built, source: 'built' });
    const shortText = goodText.slice(0, 1000);
    const truncated = await loadLevel(new URLSearchParams(''), () => built, await served(shortText), ok(shortText));
    expect(truncated.source).toBe('built');
    const tampered = opened(goodText);
    tampered.level.solids.pop();
    const mismatch = await loadLevel(new URLSearchParams(''), () => built, await served(JSON.stringify(tampered)), ok(JSON.stringify(tampered)));
    expect(mismatch.source).toBe('built');
    const other = await loadLevel(new URLSearchParams('seed=3'), () => built, await served(prebuiltJson(level)), ok(goodText));
    expect(other.source).toBe('built');
    // a file missing its counts, or with a broken solid, is refused (not accepted and failing later)
    const noCounts = opened(goodText);
    noCounts.counts = {};
    expect((await loadLevel(new URLSearchParams(''), () => built, await served(JSON.stringify(noCounts)), ok(JSON.stringify(noCounts)))).source).toBe('built');
    for (const [k, i] of [['checkpoints', 0], ['decor', 0], ['forts', 0], ['rivers', 0]] as const) {
      const bad = opened(goodText);
      bad.level[k][i] = null;
      expect((await loadLevel(new URLSearchParams(''), () => built, await served(JSON.stringify(bad)), ok(JSON.stringify(bad)))).source, k).toBe('built');
    }
    const noBackdrop = opened(goodText);
    noBackdrop.level.backdrop = null;
    const nb = JSON.stringify(noBackdrop);
    expect((await loadLevel(new URLSearchParams(''), () => built, await served(nb), ok(nb))).source).toBe('built');
    // integrity: the right file under a name whose hash doesn't match it is refused; so is a name without a hash
    expect((await loadLevel(new URLSearchParams(''), () => built, await served('other'), ok(goodText))).source).toBe('built');
    expect((await loadLevel(new URLSearchParams(''), () => built, { journey: './assets/level.json' }, ok(goodText))).source).toBe('built');
    expect(assetHash('./assets/level-journey-1-44b1d9d8c18d.json')).toBe('44b1d9d8c18d');
    // a BOM in front of the right text is not the build's file: refused (the hash is over bytes, not decoded text)
    const bom = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(goodText)]).buffer as ArrayBuffer });
    expect((await loadLevel(new URLSearchParams(''), () => built, await served(goodText), bom)).source).toBe('built');
    const badSolid = opened(goodText);
    badSolid.level.solids[0] = null;
    expect((await loadLevel(new URLSearchParams(''), () => built, await served(JSON.stringify(badSolid)), ok(JSON.stringify(badSolid)))).source).toBe('built');
    // a stalled download (no answer, or a body that never ends) falls back at the deadline
    const stall = async () => new Promise<never>(() => {});
    const t0 = Date.now();
    expect((await loadLevel(new URLSearchParams(''), () => built, ASSETS, stall, 50)).source).toBe('built');
    const slowBody = async () => ({ ok: true, status: 200, arrayBuffer: () => new Promise<ArrayBuffer>(() => {}) });
    expect((await loadLevel(new URLSearchParams(''), () => built, ASSETS, slowBody, 50)).source).toBe('built');
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 60_000);
});
