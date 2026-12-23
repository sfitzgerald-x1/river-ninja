// Test helper: one `buildAscent(seed)` per seed per test worker (a build takes seconds — tests share it, read-only).
import type { Level } from '../../core/contract';
import { buildAscent } from './build';

const MEMO = new Map<number, Level>();
/** The ascent built for `seed` (default landforms), built once per worker. Callers must not mutate it (clone first). */
export function ascentOf(seed: number): Level {
  let l = MEMO.get(seed);
  if (!l) MEMO.set(seed, (l = buildAscent(seed)));
  return l;
}
