// Prebuilt default level (user: "Loading time when jumping into the game is quite slow … investigate if there is anything
// we can optimize"). Owned by the captain. Design: the perf thread's brief "prebuilt / cached default level".
// Building the journey takes ≈ 3.2 s of the ≈ 6 s cold load, on the main thread, every visit. The default levels (the
// journey and the ascent, seed 1) are instead built ONCE at `vite build` time (vite.config.ts prebuiltLevels) into hashed
// JSON assets that download alongside the scripts; the game parses one (tens of ms) instead of building it.
// Anything else (another seed, ?test, the dev server, a missing / bad asset, ?nocache) builds the level in place exactly
// as before: the fallback is today's path, so the worst case is today's load time.
import type { Level } from '../core/contract';
import { STRETCH_OF, type StretchRecord } from '../world/stretchRecord';
import { packLevel, unpackLevel } from './levelPack';
import { levelOf } from './runSave';

/** Asset format version: bump when the wrapper or the level's packing (levelPack.ts) changes. */
export const PREBUILT_FORMAT = 3;

/** The wrapper written by the build: a header of counts checked after parsing, the level, and its stretch record (null on a
 *  level the stretch did not touch). The record lives beside the level in a WeakMap (`STRETCH_OF`), so JSON of the level
 *  alone would drop it, and what maps old coordinates at run time (the crest pines) would read the level as unstretched. */
export interface PrebuiltFile {
  format: number;
  counts: PrebuiltCounts;
  stretch: StretchRecord | null;
  /** The level in its compact form (levelPack.ts: lossless). */
  level: object;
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

/** The stretch record as shipped: without `replaced`, the build's own log of what its later jobs changed. Only the code that builds
 *  a level and its tests read that log; the game reads `cuts` and `lift`. A copy: the record of the built level keeps it. */
export function shippedStretch(record: StretchRecord): StretchRecord {
  const { replaced: _log, ...rest } = record;
  return rest;
}

/** The file the build writes for `level` (the wrapper, as JSON). `level` must come from the same module graph as this
 *  file (`prebuiltBuild.ts`): another copy of `world/stretchRecord` has its own `STRETCH_OF`, and its record is not found here. */
export function prebuiltJson(level: Level): string {
  const plain = JSON.parse(JSON.stringify(level)) as Level; // what JSON keeps of it: no undefined, -0 as 0
  const record = STRETCH_OF.get(level);
  const file: PrebuiltFile = { format: PREBUILT_FORMAT, counts: countsOf(level), stretch: record ? shippedStretch(record) : null, level: packLevel(plain) };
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

/** Parse and check a prebuilt file; throws with a reason on anything unexpected. The check is structural: every count
 *  the build recorded must match, and the parts the game reads first (terrain, solids, zones, spawns, forts) must have
 *  their shape, so a damaged file falls back to the build instead of failing later outside the fallback. */
export function parsePrebuilt(text: string): Level {
  const f = JSON.parse(text) as Partial<PrebuiltFile>;
  if (!f || typeof f !== 'object') throw new Error('not an object');
  if (f.format !== PREBUILT_FORMAT) throw new Error(`format ${String(f.format)} ≠ ${PREBUILT_FORMAT}`);
  if (!f.level || typeof f.level !== 'object' || !f.counts || typeof f.counts !== 'object') throw new Error('no level');
  const L = unpackLevel(f.level) as Level;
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
  const got = countsOf(L);
  for (const k of COUNT_KEYS) if (got[k] !== f.counts[k]) throw new Error(`${k}: ${got[k]} ≠ ${String(f.counts[k])}`);
  if (sr) STRETCH_OF.set(L, sr);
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
 * path). Never throws for an asset problem: it logs one console line saying why, and builds. `build` downloads the builder first
 * (registry.ts chooseLevel); when that fails too there is no level, and its error is the caller's.
 */
export async function loadLevel(
  q: URLSearchParams,
  build: () => Level | Promise<Level>,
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
  return { level: await build(), source: 'built' };
}
