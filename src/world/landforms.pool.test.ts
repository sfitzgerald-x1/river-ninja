// THE LANDFORMS POOL (`landforms.ts` `pooled`): a scratch buffer reused across builds is ZEROED on reuse, exactly as a fresh
// one is (Sol's review of #475: reverting the zeroing alone left `buildPure.test` green — every buffer is written before it is
// read today, so the zeroing is defensive; this test holds it directly). A dirtied buffer handed back for the same key and
// length must be the same buffer, all zeros; a new length gets a new buffer.
import { describe, expect, it } from 'vitest';
import { pooled } from './landforms';

describe('the landforms scratch pool', () => {
  for (const [kind, make] of [
    ['Float32Array', (n: number) => new Float32Array(n)],
    ['Float64Array', (n: number) => new Float64Array(n)],
    ['Uint8Array', (n: number) => new Uint8Array(n)],
    ['Int32Array', (n: number) => new Int32Array(n)],
    ['Uint16Array', (n: number) => new Uint16Array(n)],
  ] as const)
    it(`a reused ${kind} comes back zeroed`, () => {
      const key = `pool-test-${kind}`;
      const a = pooled(key, make as (n: number) => Float32Array, 64);
      expect(Array.from(a).every((v) => v === 0)).toBe(true);
      a.fill(7);
      a[0] = 3;
      const b = pooled(key, make as (n: number) => Float32Array, 64);
      expect(b, 'the same buffer, reused').toBe(a);
      expect(Array.from(b).every((v) => v === 0), 'zeroed on reuse').toBe(true);
      b.fill(5);
      const c = pooled(key, make as (n: number) => Float32Array, 65);
      expect(c, 'a new length, a new buffer').not.toBe(b);
      expect(Array.from(c).every((v) => v === 0)).toBe(true);
    });
});
