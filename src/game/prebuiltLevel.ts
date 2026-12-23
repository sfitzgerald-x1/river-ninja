// Prebuilt default level (user: "Loading time when jumping into the game is quite slow … investigate if there is anything
// we can optimize"). Owned by the captain. Design: the perf thread's brief "prebuilt / cached default level".
// Building the journey takes ≈ 3.2 s of the ≈ 6 s cold load, on the main thread, every visit. The default levels (the
// journey and the ascent, seed 1) are instead built ONCE at `vite build` time (vite.config.ts prebuiltLevels) into hashed
// JSON assets that download alongside the scripts; the game parses one (tens of ms) instead of building it.
// Anything else (another seed, ?test, the dev server, a missing / bad asset, ?nocache) builds the level in place exactly
// as before: the fallback is today's path, so the worst case is today's load time.
import { BarredGates } from '../core/barredGates';
import type { Level } from '../core/contract';
import { Sim } from '../core/sim';
import { WALKS_OF, type PackedWalks } from '../core/walkAreas';
import { STRETCH_OF, type StretchRecord } from '../world/stretch';
import { levelOf } from './runSave';

/** Asset format version: bump when the wrapper changes. */
export const PREBUILT_FORMAT = 3;

/** The wrapper written by the build: a header of counts checked after parsing, the level, and its stretch record (null on a
 *  level the stretch did not touch). The record lives beside the level in a WeakMap (`STRETCH_OF`), so JSON of the level
 *  alone would drop it, and what maps old coordinates at run time (the crest pines) would read the level as unstretched.
 *  `walks`: the ground its barred gates search at the load (`WALKS_OF`, beside the level too), null on a level without any. */
export interface PrebuiltFile {
  format: number;
  counts: PrebuiltCounts;
  stretch: StretchRecord | null;
  walks: PackedWalks | null;
  level: Level;
}
export interface PrebuiltCounts {
  solids: number;
  decor: number;
  zones: number;
  enemies: number;
  forts: number;
  heights: number;
}

export function countsOf(level: Level): PrebuiltCounts {
  return {
    solids: level.solids.length,
    decor: level.decor.length,
    zones: level.zones.length,
    enemies: level.spawns.enemies.length,
    forts: level.forts.length,
    heights: level.terrain.heights.length,
  };
}

/** The ground the level's barred gates search, found by the gates themselves as the game makes them, so that the boxes and the
 *  bars are theirs. The level is only read. */
function walksFor(level: Level): PackedWalks | null {
  if (!level.barredGates?.length) return null;
  const walks = new BarredGates(new Sim(level))['walks']; // (private: nobody in play needs it)
  if (!walks) throw new Error('the barred gates searched no ground');
  return walks.pack();
}

/** The file the build writes for `level` (the wrapper, as JSON). The ground is searched here (≈ 0.5 s on a level with barred
 *  gates), so no caller can forget it. `level` must come from the same module graph as this
 *  file (`prebuiltBuild.ts`): another copy of `world/stretch` has its own `STRETCH_OF`, and its record is not found here. */
export function prebuiltJson(level: Level): string {
  const file: PrebuiltFile = { format: PREBUILT_FORMAT, counts: countsOf(level), stretch: STRETCH_OF.get(level) ?? null, walks: walksFor(level), level };
  return JSON.stringify(file);
}

/** Which prebuilt asset (if any) serves this page's query: only the default seed of a shipped level, never ?test or
 *  ?nocache. `assets` maps 'journey' / 'ascent' to the asset's path (from the build; empty in the dev server). */
export function prebuiltAssetFor(q: URLSearchParams, assets: Readonly<Record<string, string>>): string | null {
  if (q.has('test') || q.has('nocache')) return null;
  const raw = q.get('seed');
  if (raw !== null && Math.floor(Number(raw)) !== 1) return null;
  return assets[levelOf(q)] ?? null;
}

const COUNT_KEYS: readonly (keyof PrebuiltCounts)[] = ['solids', 'decor', 'zones', 'enemies', 'forts', 'heights'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown): boolean => !!v && typeof v === 'object' && isNum((v as { x: unknown }).x) && isNum((v as { y: unknown }).y) && isNum((v as { z: unknown }).z);
const isBox = (v: unknown): boolean => !!v && typeof v === 'object' && isVec((v as { min: unknown }).min) && isVec((v as { max: unknown }).max);

/** A whole number from `lo` to `hi`. */
const isWhole = (v: unknown, lo: number, hi = Infinity): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
/** Pairs of numbers, each pair sound. */
const isPairs = (v: unknown, ok: (a: unknown, b: unknown) => boolean): boolean =>
  Array.isArray(v) && v.length % 2 === 0 && v.every((_, i) => i % 2 === 1 || ok(v[i], v[i + 1]));
/** The shape of a `PackedWalks`: every index points at something, and the runs fill their grid exactly. */
function isWalks(v: unknown): boolean {
  const w = v as PackedWalks | null | undefined;
  if (!w || typeof w !== 'object' || !isWhole(w.count, 0)) return false;
  for (const boxes of [w.boxes, w.bars]) if (!Array.isArray(boxes) || !boxes.every(isBox)) return false;
  if (!Array.isArray(w.tops) || !w.tops.every(isNum) || !Array.isArray(w.cells) || !Array.isArray(w.grids)) return false;
  if (!w.cells.every((c) => c === null || isPairs(c, (ref, area) => isWhole(ref, 0, w.tops.length) && isWhole(area, 1, w.count)))) return false;
  return w.grids.every((g) => {
    if (!g || !isNum(g.x0) || !isNum(g.z0) || !isWhole(g.nx, 1) || !isWhole(g.nz, 1)) return false;
    let filled = 0;
    return isPairs(g.runs, (cell, n) => isWhole(cell, 0, w.cells.length - 1) && isWhole(n, 1) && (filled += n) > 0) && filled === g.nx * g.nz;
  });
}

/** Parse and check a prebuilt file; throws with a reason on anything unexpected. The check is structural: every count
 *  the build recorded must match, and the parts the game reads first (terrain, solids, zones, spawns, forts) must have
 *  their shape, so a damaged file falls back to the build instead of failing later outside the fallback. */
export function parsePrebuilt(text: string): Level {
  const f = JSON.parse(text) as Partial<PrebuiltFile>;
  if (!f || typeof f !== 'object') throw new Error('not an object');
  if (f.format !== PREBUILT_FORMAT) throw new Error(`format ${String(f.format)} ≠ ${PREBUILT_FORMAT}`);
  const L = f.level as Level | undefined;
  if (!L || typeof L !== 'object' || !f.counts || typeof f.counts !== 'object') throw new Error('no level');
  const t = L.terrain;
  if (!t || !isNum(t.cols) || !isNum(t.rows) || !isNum(t.cellSize) || !isNum(t.originX) || !isNum(t.originZ) || !Array.isArray(t.heights)) throw new Error('terrain');
  if (t.heights.length !== t.cols * t.rows) throw new Error('terrain size');
  for (const k of ['solids', 'decor', 'zones', 'rivers', 'forts', 'checkpoints'] as const) if (!Array.isArray(L[k])) throw new Error(`${k} missing`);
  // every list the level carries holds objects, never null or a bare value (the game reads them all at startup)
  const lists: [string, unknown][] = [
    ...(['solids', 'decor', 'zones', 'rivers', 'forts', 'checkpoints', 'falls', 'routes', 'pickups', 'sections', 'paths', 'chunks'] as const).map((k) => [k, L[k]] as [string, unknown]),
    ['spawns.enemies', L.spawns?.enemies],
  ];
  for (const [k, v] of lists) {
    if (v === undefined) continue;
    if (!Array.isArray(v)) throw new Error(`${k} not a list`);
    for (const x of v) if (!x || typeof x !== 'object') throw new Error(`${k} entry`);
  }
  for (const c of L.checkpoints) if (!isNum(c.id) || !isVec(c.pos)) throw new Error('checkpoint shape');
  if (!L.spawns || !isVec(L.spawns.player) || !Array.isArray(L.spawns.enemies)) throw new Error('spawns');
  if (!isBox(L.bounds)) throw new Error('bounds');
  const bd = L.backdrop as unknown as Record<string, unknown> | null;
  if (!bd || typeof bd !== 'object' || typeof bd.paper !== 'string' || typeof bd.ink !== 'string' || !isVec(bd.sunDir)) throw new Error('backdrop');
  for (const sd of L.solids) if (!sd || !isNum(sd.id) || !isBox(sd.box)) throw new Error('solid shape');
  for (const z of L.zones) if (!z || !isBox(z.box)) throw new Error('zone shape');
  for (const e of L.spawns.enemies) if (!e || !isNum(e.id) || !isVec(e.pos)) throw new Error('spawn shape');
  for (const fo of L.forts) if (!fo || !isBox(fo.bounds) || !isBox(fo.courtyard)) throw new Error('fort shape');
  const sr = f.stretch;
  if (sr === undefined) throw new Error('no stretch record');
  if (sr !== null && (typeof sr !== 'object' || !isNum(sr.total) || !Array.isArray(sr.cuts) || !sr.cuts.length || !sr.cuts.every((c) => !!c && isNum(c.z) && isNum(c.dz)))) throw new Error('stretch record');
  const walks = f.walks;
  if (L.barredGates?.length ? !isWalks(walks) : walks !== null) throw new Error('walks record');
  const got = countsOf(L);
  for (const k of COUNT_KEYS) if (got[k] !== f.counts[k]) throw new Error(`${k}: ${got[k]} ≠ ${String(f.counts[k])}`);
  if (sr) STRETCH_OF.set(L, sr);
  if (walks) WALKS_OF.set(L, walks);
  return L;
}

/** The content hash the build put in the asset's name: `level-<id>-1-<first 12 hex of SHA-1>.json`. */
export function assetHash(url: string): string | null {
  return /-([0-9a-f]{12})\.json(?:$|[?#])/.exec(url)?.[1] ?? null;
}

/** Throws unless the file's `bytes` hash (SHA-1) to the hash in `url`'s name (bytes, not decoded text: a BOM or any re-encoding fails). No Web Crypto (an insecure origin) = no proof = throw,
 *  so such a page builds the level as before. */
export async function verifyAsset(url: string, bytes: ArrayBuffer): Promise<void> {
  const want = assetHash(url);
  if (!want) throw new Error('no content hash in the asset name');
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) throw new Error('no Web Crypto to verify the asset');
  const digest = new Uint8Array(await subtle.digest('SHA-1', bytes));
  let hex = '';
  for (let i = 0; i < 6; i++) hex += digest[i].toString(16).padStart(2, '0');
  if (hex !== want) throw new Error(`content hash ${hex} ≠ ${want}`);
}

/** How long the prebuilt asset may take (request + body) before the game gives up on it and builds instead. */
export const PREBUILT_DEADLINE_MS = 8000;

/**
 * The level for this page: the prebuilt asset when one serves the query and loads cleanly, else `build()` (today's
 * path). Never throws for an asset problem: it logs one console line saying why, and builds.
 */
export async function loadLevel(
  q: URLSearchParams,
  build: () => Level,
  assets: Readonly<Record<string, string>>,
  fetcher: (url: string, signal: AbortSignal) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }> = (u, signal) => fetch(u, { signal }),
  deadlineMs = PREBUILT_DEADLINE_MS,
): Promise<{ level: Level; source: 'prebuilt' | 'built' }> {
  const url = prebuiltAssetFor(q, assets);
  if (url) {
    // one deadline over the request AND the body: a stalled download falls back instead of holding the boot screen
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new Error(`no answer in ${deadlineMs} ms`));
      }, deadlineMs);
    });
    try {
      const bytes = await Promise.race([
        (async () => {
          const res = await fetcher(url, abort.signal);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })(),
        late,
      ]);
      // integrity: the file must be byte for byte what the build wrote (its name carries the content hash), so the
      // level is exactly the one this code builds; then the structural check, belt and braces
      await verifyAsset(url, bytes); // the file's bytes as served (after HTTP decompression), before any text decoding
      return { level: parsePrebuilt(new TextDecoder().decode(bytes)), source: 'prebuilt' };
    } catch (e) {
      console.info(`[level] prebuilt ${url} not used (${e instanceof Error ? e.message : String(e)}); building it instead`);
    } finally {
      clearTimeout(timer);
    }
  }
  return { level: build(), source: 'built' };
}
