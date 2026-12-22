import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { addAfterLate, afterLate } from './afterLate';

describe('stones that come after everything', () => {
  const stone = (x: number) => ({ box: box3(x, 0, 0, x + 1, 1, 1), material: 'stone' as const, tag: 'crest-stone', slideTop: true });
  it('take fresh ids above every other, in order, move none, and are listed by their step', () => {
    const L = makeTestLevel(), before = structuredClone(L.solids), top = Math.max(...before.map((s) => s.id));
    expect(afterLate(L).size).toBe(0);
    expect(addAfterLate(L, 'the west crest', [stone(0), stone(2)])).toEqual([top + 1, top + 2]);
    expect(addAfterLate(L, 'the east crest', [stone(4)])).toEqual([top + 3]);
    expect(L.solids.slice(0, before.length)).toEqual(before);
    expect([...afterLate(L)]).toEqual([[top + 1, 'the west crest'], [top + 2, 'the west crest'], [top + 3, 'the east crest']]);
  });
  it('a level that has none lists none', () => expect([...afterLate(makeTestLevel())]).toEqual([]));
});
