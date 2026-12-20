// Prebuilt default level (user: "Loading time when jumping into the game is quite slow … investigate if there is anything
// we can optimize"). Owned by the captain. Design: the perf thread's brief "prebuilt / cached default level".
// Building the journey takes ≈ 3.2 s of the ≈ 6 s cold load, on the main thread, every visit. The default levels (the
// journey and the ascent, seed 1) are instead built ONCE at `vite build` time (vite.config.ts prebuiltLevels) into hashed
// JSON assets that download alongside the scripts; the game parses one (tens of ms) instead of building it.
// Anything else (another seed, ?test, the dev server, a missing / bad asset, ?nocache) builds the level in place exactly
// as before: the fallback is today's path, so the worst case is today's load time.
import type { Level } from '../core/contract';
import { levelOf } from './runSave';

/** Asset format version: bump when the wrapper changes. */
export const PREBUILT_FORMAT = 1;

/** The wrapper written by the build: a header of counts checked after parsing, and the level. */
export interface PrebuiltFile {
  format: number;
  counts: PrebuiltCounts;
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

/** The file the build writes for `level` (the wrapper, as JSON). */
export function prebuiltJson(level: Level): string {
  const file: PrebuiltFile = { format: PREBUILT_FORMAT, counts: countsOf(level), level };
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

/** Parse and check a prebuilt file; throws with a reason on anything unexpected. */
export function parsePrebuilt(text: string): Level {
  const f = JSON.parse(text) as Partial<PrebuiltFile>;
  if (f.format !== PREBUILT_FORMAT) throw new Error(`format ${String(f.format)} ≠ ${PREBUILT_FORMAT}`);
  if (!f.level || !f.counts) throw new Error('no level');
  const got = countsOf(f.level);
  for (const k of Object.keys(f.counts) as (keyof PrebuiltCounts)[]) {
    if (got[k] !== f.counts[k]) throw new Error(`${k}: ${got[k]} ≠ ${f.counts[k]}`);
  }
  const t = f.level.terrain;
  if (t.heights.length !== t.cols * t.rows) throw new Error('terrain size');
  return f.level;
}

/**
 * The level for this page: the prebuilt asset when one serves the query and loads cleanly, else `build()` (today's
 * path). Never throws for an asset problem: it logs one console line saying why, and builds.
 */
export async function loadLevel(
  q: URLSearchParams,
  build: () => Level,
  assets: Readonly<Record<string, string>>,
  fetcher: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }> = (u) => fetch(u),
): Promise<{ level: Level; source: 'prebuilt' | 'built' }> {
  const url = prebuiltAssetFor(q, assets);
  if (url) {
    try {
      const res = await fetcher(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { level: parsePrebuilt(await res.text()), source: 'prebuilt' };
    } catch (e) {
      console.info(`[level] prebuilt ${url} not used (${e instanceof Error ? e.message : String(e)}); building it instead`);
    }
  }
  return { level: build(), source: 'built' };
}
