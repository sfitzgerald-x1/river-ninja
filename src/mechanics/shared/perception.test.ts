// isMajorEnemy after the allocation change: a ninja's class is read from its view ONCE per actor INSTANCE (a WeakMap),
// the shogun kind and a `major: true` flag checked before the memo.
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { isMajorEnemy } from './perception';

const ninja = (id: number, ninjaClass: string | undefined) => {
  let views = 0;
  const a = {
    id,
    kind: 'ninja',
    faction: 'enemy',
    view: () => {
      views++;
      return { ninjaClass };
    },
  } as unknown as Actor & { major?: boolean };
  return { a, views: () => views };
};

describe('isMajorEnemy: the class memo is per actor instance', () => {
  it('a heavy and a plain ninja with the SAME id (two worlds) each get their own answer, read once', () => {
    const h = ninja(7, 'heavy');
    const p = ninja(7, undefined);
    for (let k = 0; k < 5; k++) {
      expect(isMajorEnemy(h.a)).toBe(true);
      expect(isMajorEnemy(p.a)).toBe(false);
    }
    expect(h.views()).toBe(1);
    expect(p.views()).toBe(1);
  });

  it('a REPLACED actor (retired, then resumed as a different class under the same id) gets its own answer', () => {
    const before = ninja(12, 'archer');
    expect(isMajorEnemy(before.a)).toBe(false);
    const after = ninja(12, 'heavy'); // a new instance: the resume builds a new actor
    expect(isMajorEnemy(after.a)).toBe(true);
    expect(isMajorEnemy(before.a)).toBe(false);
  });

  it('a `major: true` flag set LATER is honoured (it is checked before the memo); the shogun kind needs no view', () => {
    const p = ninja(20, 'bandit');
    expect(isMajorEnemy(p.a)).toBe(false);
    p.a.major = true;
    expect(isMajorEnemy(p.a)).toBe(true);
    let views = 0;
    const boss = { id: 30, kind: 'shogun', faction: 'enemy', view: () => (views++, {}) } as unknown as Actor;
    expect(isMajorEnemy(boss)).toBe(true);
    expect(views).toBe(0);
  });
});
