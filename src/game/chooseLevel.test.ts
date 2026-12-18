import { describe, expect, it } from 'vitest';
import { chooseLevel } from './registry';

describe('chooseLevel: the run is the ascent', () => {
  it('defaults to the ascent (it has the designed debug sections and four forts)', () => {
    const lvl = chooseLevel(new URLSearchParams(''));
    expect(lvl.sections?.length ?? 0).toBeGreaterThan(0);
    expect(lvl.forts.length).toBeGreaterThanOrEqual(3);
  }, 60_000);
  it('?level=valley loads the older river valley; ?test the greybox range', () => {
    const a = chooseLevel(new URLSearchParams(''));
    const v = chooseLevel(new URLSearchParams('level=valley'));
    const t = chooseLevel(new URLSearchParams('test=1'));
    expect(v.spawns.player).not.toEqual(a.spawns.player);
    expect(t.spawns.player).not.toEqual(a.spawns.player);
  }, 60_000);
});
