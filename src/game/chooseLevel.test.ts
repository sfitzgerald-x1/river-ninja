import { describe, expect, it } from 'vitest';
import { chooseLevel } from './registry';

describe('chooseLevel', () => {
  it('?level=ascent loads the designed ascent (authored debug sections, three or more forts)', () => {
    const lvl = chooseLevel(new URLSearchParams('level=ascent'));
    expect(lvl.sections?.length ?? 0).toBeGreaterThan(0);
    expect(lvl.forts.length).toBeGreaterThanOrEqual(3);
  }, 60_000);
  it('the default stays the river valley for now; ?test loads the greybox range', () => {
    const v = chooseLevel(new URLSearchParams(''));
    const a = chooseLevel(new URLSearchParams('level=ascent'));
    const t = chooseLevel(new URLSearchParams('test=1'));
    expect(v.spawns.player).not.toEqual(a.spawns.player);
    expect(t.spawns.player).not.toEqual(v.spawns.player);
  }, 60_000);
});
