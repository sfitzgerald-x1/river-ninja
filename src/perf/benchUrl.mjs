// The benchmark page's URL, and the level it will really play (bench.mjs labels every artifact with it). Pure, so the
// tests can import it (types: benchUrl.d.mts).
//
// The page plays what its FINAL query says (the game's rule: ?level=ascent is the ascent, anything else the journey),
// so the label is read from the merged query, never from the flag alone: `--query level=ascent` runs and labels the
// ascent. `--level` and a `level=` inside `--query` that disagree are refused rather than guessed.

/**
 * @param {{ base: string, speed: string | number, level?: string | null, foliage?: number | string, extra?: string }} o
 *   level: the --level flag when given (journey | ascent), else null; extra: the raw --query string ("a=b&c=d")
 * @returns {{ url: string, level: 'journey' | 'ascent' }}
 */
export function benchUrl({ base, speed, level = null, foliage = 0, extra = '' }) {
  if (level !== null && level !== 'journey' && level !== 'ascent') throw new Error(`--level must be journey or ascent (got "${level}")`);
  const q = new URLSearchParams({ run: '1', speed: String(speed) });
  if (foliage) q.set('foliage', String(foliage));
  const more = new URLSearchParams(extra);
  const asked = more.get('level');
  if (level !== null && asked !== null && (asked === 'ascent' ? 'ascent' : 'journey') !== level)
    throw new Error(`--level ${level} and --query level=${asked} disagree`);
  for (const [k, v] of more) q.set(k, v); // (later --query keys win over the defaults above)
  if (level === 'ascent') q.set('level', 'ascent');
  const url = new URL(`pages/perf.html?${q}`, base).href;
  return { url, level: new URL(url).searchParams.get('level') === 'ascent' ? 'ascent' : 'journey' };
}
