// NO FREE FACE-CRAWLING ON PLAIN WALLS OR ROCKS (the user, 2026-12-24):
// `climbable: true` is only allowed on a ladder, vine, rope, or net.
import { describe, expect, it } from 'vitest';
import { buildJourney } from './journey';
import { climbableFaceProblems } from './validate';

const T = { timeout: 120_000 };

describe('climbable:true only on ladder, vine, rope, or net', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: no plain wall or rock has climbable:true (only vine #255 at the Bandit King's fort)`, T, () => {
      const l = buildJourney(seed);
      expect(climbableFaceProblems(l)).toEqual([]);
      expect(l.solids.filter((s) => s.climbable === true).map((s) => s.tag)).toEqual(['vine']);
      if (seed === 1) {
        const sample = l.solids.find((s) => s.tag === 'rock')!;
        const bad = { ...l, solids: [...l.solids, { ...sample, id: -9999, climbable: true }] };
        expect(climbableFaceProblems(bad).length).toBe(1);
      }
    });
});
