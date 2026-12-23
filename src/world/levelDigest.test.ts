// CHECK ONLY, never merged: one line per seed and part of the level, to compare two commits.
import { expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';

/** (cyrb53) */
const digest = (v: unknown): string => {
  const s = JSON.stringify(v) ?? 'none';
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}-${s.length}`;
};
for (const seed of [1, 2, 3])
  it(`the level of seed ${seed}, part by part`, () => {
    const L = buildJourney(seed);
    const keys = (Object.keys(L) as (keyof Level)[]).sort();
    for (const k of keys) console.log(`DIGEST seed ${seed} ${k} ${digest(L[k])} ${Array.isArray(L[k]) ? (L[k] as unknown[]).length : ''}`);
    expect(keys.length).toBeGreaterThan(5);
  }, 1_800_000);
