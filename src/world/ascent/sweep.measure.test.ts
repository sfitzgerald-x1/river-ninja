// MEASURE=1 only: the validator over seeds 1–20 (problems per seed) — the always-on set is seeds 1–3, 7, 42.
import { expect, it } from 'vitest';
import { buildAscent } from './build';
import { validateAscent } from './validate';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

it.skipIf(!env.MEASURE)('MEASURE=1: validateAscent on seeds 1–20', { timeout: 3_600_000 }, () => {
  const counts: string[] = [];
  let total = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const p = validateAscent(buildAscent(seed));
    total += p.length;
    counts.push(`${seed}:${p.length}`);
    if (p.length) console.log(`MEASURE seed ${seed}: ${p.slice(0, 6).join(' | ')}`);
  }
  console.log(`MEASURE validator sweep (seeds 1–20): ${counts.join(' ')} — ${total} problems`);
  expect(total).toBe(0);
});
