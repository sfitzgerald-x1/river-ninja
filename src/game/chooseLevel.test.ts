import { describe, expect, it } from 'vitest';
import { chooseLevel } from './registry';

describe('chooseLevel', () => {
  it('the default is the designed ascent (authored debug sections, three or more forts)', () => {
    const lvl = chooseLevel(new URLSearchParams(''));
    expect(lvl.sections?.length ?? 0).toBeGreaterThan(0);
    expect(lvl.forts.length).toBeGreaterThanOrEqual(3);
  }, 60_000);
  it('a stale ?level= from an old link still loads the ascent; ?test loads the greybox range', () => {
    const a = chooseLevel(new URLSearchParams(''));
    const old = chooseLevel(new URLSearchParams('level=valley'));
    const t = chooseLevel(new URLSearchParams('test=1'));
    expect(old.spawns.player).toEqual(a.spawns.player);
    expect(t.spawns.player).not.toEqual(a.spawns.player);
  }, 60_000);
});
