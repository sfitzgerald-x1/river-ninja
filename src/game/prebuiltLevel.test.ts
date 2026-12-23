import { describe, expect, it, vi } from 'vitest';
import { runnerImport } from 'vite';
import { BarredGates } from '../core/barredGates';
import type { Level } from '../core/contract';
import { Sim } from '../core/sim';
import { WALKS_OF, WalkAreas, type PackedWalks } from '../core/walkAreas';
import { crestPines } from '../render/world/crest';
import { buildAscent, buildJourney } from '../world';
import { STRETCH_OF } from '../world/stretch';
import { assetHash, loadLevel, parsePrebuilt, prebuiltAssetFor, prebuiltJson, type PrebuiltFile } from './prebuiltLevel';

// (no Node types in this project)
const { gzipSync } = (await import(/* @vite-ignore */ 'node:zlib' as string)) as { gzipSync(s: string): Uint8Array };

/** The asset map a build would write for `text` (its real content hash in the name). */
const sha12 = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
const served = async (text: string) => ({ ascent: `./assets/level-ascent-1-${await sha12(text)}.json` });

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
    const bare = JSON.stringify(a);
    const text = prebuiltJson(a);
    expect(text.endsWith(`,"level":${bare}}`)).toBe(true); // (the gates' search leaves nothing behind in the level)
    const back = parsePrebuilt(text);
    expect(back).toStrictEqual(JSON.parse(JSON.stringify(a)));
    expect(back).toEqual(a);
    expect(prebuiltJson(build(1))).toBe(text);
    // the stretch record travels with it, so the crest pines (which map old coordinates by its cuts) are the build's own
    expect(STRETCH_OF.get(back)).toEqual(STRETCH_OF.get(a));
    expect(crestPines(back)).toEqual(crestPines(a));
  }, 180_000);

  // Made the way vite.config.ts makes it (its own module runner), not with this test's copy of the modules: loading the
  // world and the writer separately gives each its own STRETCH_OF, and the shipped file loses the record.
  it('the file `vite build` writes carries the stretch record', async () => {
    const { module: pre } = await runnerImport<typeof import('./prebuiltBuild')>('./src/game/prebuiltBuild.ts', { configFile: false, logLevel: 'error' });
    const here = buildJourney(1);
    expect(STRETCH_OF.get(here)).toBeDefined();
    const shipped = parsePrebuilt(pre.prebuiltJson(pre.buildJourney(1)));
    expect(STRETCH_OF.get(shipped)).toEqual(STRETCH_OF.get(here));
    expect(crestPines(shipped)).toEqual(crestPines(here));
    expect(WALKS_OF.get(shipped)).toBeDefined();
  }, 180_000);

  it('refuses a file without its stretch record, or with a broken one', () => {
    const text = prebuiltJson(buildAscent(1));
    for (const stretch of [undefined, {}, { total: 100, cuts: [] }, { total: 100, cuts: [{ z: 632 }] }]) {
      expect(() => parsePrebuilt(JSON.stringify({ ...JSON.parse(text), stretch }))).toThrow(/stretch record/);
    }
  }, 60_000);

  it('a bad asset falls back to the build, a good one is used', async () => {
    const level = buildAscent(1);
    const built = { ...level, name: 'built here' };
    const ok = (text: string) => async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer });
    const goodText = prebuiltJson(level);
    const good = await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(goodText), ok(goodText));
    expect(good.source).toBe('prebuilt');
    expect(good.level.name).toBe(level.name);
    const missing = await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }));
    expect(missing).toEqual({ level: built, source: 'built' });
    const truncated = await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(prebuiltJson(level).slice(0, 1000)), ok(prebuiltJson(level).slice(0, 1000)));
    expect(truncated.source).toBe('built');
    const tampered = JSON.parse(prebuiltJson(level));
    tampered.level.solids.pop();
    const mismatch = await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(JSON.stringify(tampered)), ok(JSON.stringify(tampered)));
    expect(mismatch.source).toBe('built');
    const other = await loadLevel(new URLSearchParams('level=ascent&seed=3'), () => built, await served(prebuiltJson(level)), ok(prebuiltJson(level)));
    expect(other.source).toBe('built');
    // a file missing its counts, or with a broken solid, is refused (not accepted and failing later)
    const noCounts = JSON.parse(prebuiltJson(level));
    noCounts.counts = {};
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(JSON.stringify(noCounts)), ok(JSON.stringify(noCounts)))).source).toBe('built');
    for (const [k, i] of [['checkpoints', 0], ['decor', 0], ['forts', 0], ['rivers', 0]] as const) {
      const bad = JSON.parse(prebuiltJson(level));
      bad.level[k][i] = null;
      expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(JSON.stringify(bad)), ok(JSON.stringify(bad)))).source, k).toBe('built');
    }
    const noBackdrop = JSON.parse(prebuiltJson(level));
    noBackdrop.level.backdrop = null;
    const nb = JSON.stringify(noBackdrop);
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(nb), ok(nb))).source).toBe('built');
    // integrity: the right file under a name whose hash doesn't match it is refused; so is a name without a hash
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served('other'), ok(goodText))).source).toBe('built');
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, { ascent: './assets/level.json' }, ok(goodText))).source).toBe('built');
    expect(assetHash('./assets/level-journey-1-44b1d9d8c18d.json')).toBe('44b1d9d8c18d');
    // a BOM in front of the right text is not the build's file: refused (the hash is over bytes, not decoded text)
    const bom = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(goodText)]).buffer as ArrayBuffer });
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(goodText), bom)).source).toBe('built');
    const badSolid = JSON.parse(prebuiltJson(level));
    badSolid.level.solids[0] = null;
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, await served(JSON.stringify(badSolid)), ok(JSON.stringify(badSolid)))).source).toBe('built');
    // a stalled download (no answer, or a body that never ends) falls back at the deadline
    const stall = async () => new Promise<never>(() => {});
    const t0 = Date.now();
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, stall, 50)).source).toBe('built');
    const slowBody = async () => ({ ok: true, status: 200, arrayBuffer: () => new Promise<ArrayBuffer>(() => {}) });
    expect((await loadLevel(new URLSearchParams('level=ascent'), () => built, ASSETS, slowBody, 50)).source).toBe('built');
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 60_000);
});

describe("the ground of the journey's barred gates, from its file", () => {
  let made: { built: Level; text: string } | undefined;
  /** The journey as built (it has no record: its gates search), and its file. */
  const journey = () => {
    if (!made) {
      const built = buildJourney(1);
      made = { built, text: prebuiltJson(built) };
    }
    return made;
  };
  /** The gates of a level, and whether they took the ground from its file. */
  const gatesOn = (level: Level) => {
    const unpack = vi.spyOn(WalkAreas, 'unpack');
    try {
      const sim = new Sim(level);
      const gates = new BarredGates(sim, { warn: () => undefined, error: () => undefined });
      return { sim, gates: gates['gates'], walks: gates['walks']!, fromFile: unpack.mock.calls.length > 0 };
    } finally {
      unpack.mockRestore();
    }
  };
  const sidesOf = (g: ReturnType<typeof gatesOn>) => g.gates.map((q) => ({ id: q.def.id, home: q.home, sides: q.sides }));

  it('is the ground a fresh search finds', () => {
    const { built, text } = journey();
    const level = parsePrebuilt(text);
    const [file, fresh] = [gatesOn(level), gatesOn(built)];
    expect([file.fromFile, fresh.fromFile]).toEqual([true, false]);
    expect(sidesOf(file)).toEqual(sidesOf(fresh));
    expect(file.walks.count).toBe(fresh.walks.count);
    const wrong: string[] = [];
    let found = 0;
    for (const { min, max } of WALKS_OF.get(level)!.boxes)
      for (let x = min.x; x <= max.x; x += 3)
        for (let z = min.z; z <= max.z; z += 3) {
          const ys = [fresh.sim.physics.terrainHeight(x, z), fresh.sim.physics.groundHeight(x, z).y];
          for (let y = min.y; y <= max.y; y += 3) ys.push(y);
          for (const y of ys) {
            const [a, b] = [file.walks.at({ x, y, z }), fresh.walks.at({ x, y, z })];
            if (b.length) found++;
            if (a.join() !== b.join()) wrong.push(`(${x}, ${y}, ${z}): ${a.join()}, searched ${b.join()}`);
          }
        }
    expect(wrong).toEqual([]);
    expect(found).toBeGreaterThan(0);
  }, 180_000);

  it('a damaged record is refused, and the level is built instead', async () => {
    const { built, text } = journey();
    const file = JSON.parse(text) as PrebuiltFile;
    const broken = (harm: (w: PackedWalks) => unknown): string => {
      const walks = structuredClone(file.walks!);
      return JSON.stringify({ ...file, walks: harm(walks) });
    };
    const harms: [string, (w: PackedWalks) => unknown][] = [
      ['missing', () => undefined],
      ['null, on a level with gates', () => null],
      ['a wrong type', () => 'walks'],
      ['no grids', (w) => ({ ...w, grids: undefined })],
      ['a run too long', (w) => (w.grids[0].runs[1]++, w)],
      ['half a run', (w) => (w.grids[0].runs.pop(), w)],
      ['a content that is not there', (w) => ((w.grids[0].runs[0] = w.cells.length), w)],
      ['a height that is not there', (w) => (w.cells.push([w.tops.length + 1, 1]), w)],
      ['an area that is not there', (w) => (w.cells.push([0, w.count + 1]), w)],
      ['a box without its corner', (w) => ({ ...w, boxes: [{ min: w.boxes[0].min }] })],
    ];
    for (const [name, harm] of harms) expect(() => parsePrebuilt(broken(harm)), name).toThrow(/walks record/);
    const bad = broken((w) => (w.grids[0].runs[1]++, w));
    const answer = async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(bad).buffer as ArrayBuffer });
    const got = await loadLevel(new URLSearchParams(''), () => built, { journey: `./assets/level-journey-1-${await sha12(bad)}.json` }, answer);
    expect(got.source).toBe('built');
  }, 180_000);

  it('is not used once a bar or a court has moved', () => {
    const { text } = journey();
    const bar = parsePrebuilt(text);
    bar.barredGates![0].bar[0].max.x += 0.3;
    expect(gatesOn(bar).fromFile).toBe(false);
    const court = parsePrebuilt(text);
    court.barredGates!.find((g) => !g.keepers)!.court.max.x += 0.3;
    expect(gatesOn(court).fromFile).toBe(false);
  }, 180_000);

  it('what it weighs and what it saves', () => {
    const { text } = journey();
    const level = parsePrebuilt(text);
    const { walks: _, ...rest } = JSON.parse(text) as PrebuiltFile;
    const before = JSON.stringify(rest);
    const record = WALKS_OF.get(level)!;
    const walks = JSON.stringify(record);
    const size = (s: string) => `${new TextEncoder().encode(s).length} B (gzip ${gzipSync(s).length})`;
    const best = (f: () => unknown) => {
      const ms = [0, 1, 2].map(() => {
        const t0 = performance.now();
        f();
        return performance.now() - t0;
      });
      return `${Math.min(...ms).toFixed(1)} ms`;
    };
    const { sim, gates } = gatesOn(level);
    sim.physics.setDynamicSolids(gates.flatMap((g) => g.solids)); // (every bar down, as the gates search)
    const search = best(() => new WalkAreas(sim.physics, record.boxes));
    const unpack = best(() => WalkAreas.unpack(record, sim.physics.terrain));
    const parse = best(() => JSON.parse(walks));
    console.log(`[ground] walks ${size(walks)}; file before ${size(before)}, after ${size(text)}; search ${search}, unpack ${unpack}, parsing the record ${parse}`);
    expect(record.boxes.length).toBeGreaterThan(0);
  }, 180_000);
});
