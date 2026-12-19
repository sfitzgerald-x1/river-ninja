import { describe, expect, it } from 'vitest';
import { chooseLevel } from './registry';
import { levelLink } from './run';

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
  it('?level=journey loads the journey (a preview: legs 2 and 3, their shrines in route order, its leg 2 debug start); its own save key and link; without it the ascent', () => {
    const j = chooseLevel(new URLSearchParams('level=journey'));
    expect((j as { preview?: boolean }).preview).toBe(true);
    const shrines = j.checkpoints.filter((c) => c.shrine).map((c) => c.name);
    const order = ['Hamlet shrine', 'Spur shrine', 'Waystation shrine', 'Gorge shrine'].map((n) => shrines.indexOf(n));
    expect(order.every((k) => k >= 0), `journey shrines: ${shrines.join(', ')}`).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(j.sections?.some((s) => s.id === 'leg-2'), 'the journey\'s leg 2 debug start').toBe(true);
    // the save key: a journey run and an ascent run never share a save
    expect(levelKey(new URLSearchParams('level=journey&seed=2'))).toEqual({ level: 'journey', seed: 2 });
    expect(levelKey(new URLSearchParams('seed=2'))).toEqual({ level: 'ascent', seed: 2 });
    expect(levelKey(new URLSearchParams('level=valley'))).toEqual({ level: 'ascent', seed: 1 });
    // the share link keeps the journey; an ascent link carries no level
    expect(new URL(levelLink('http://x/game.html', new URLSearchParams('level=journey&seed=3'))).searchParams.get('level')).toBe('journey');
    expect(new URL(levelLink('http://x/game.html?level=journey', new URLSearchParams('seed=3'))).searchParams.get('level')).toBeNull();
    // without the parameter: today's ascent
    expect(chooseLevel(new URLSearchParams('')).name).not.toBe(j.name);
  }, 180_000);
});

import { debugBossHp } from './registry';
import { isPractice, levelKey } from './runSave';

describe('?bosshp test flag', () => {
  it('parses a positive whole number, ignores anything else, and marks the run as practice', () => {
    expect(debugBossHp('?bosshp=1')).toBe(1);
    expect(debugBossHp('?at=arena1&bosshp=12.7')).toBe(12);
    expect(debugBossHp('')).toBeUndefined();
    expect(debugBossHp('?bosshp=0')).toBeUndefined();
    expect(debugBossHp('?bosshp=abc')).toBeUndefined();
    expect(isPractice(new URLSearchParams('?bosshp=1'))).toBe(true);
  });
});
