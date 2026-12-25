import { describe, expect, it } from 'vitest';
import { chooseLevel } from './registry';
import { levelLink } from './run';

describe('chooseLevel', () => {
  it('the default is THE JOURNEY (launch day: "Launch the journey as far as it is ready"); ?level=journey is the same level', async () => {
    const d = await chooseLevel(new URLSearchParams(''));
    const j = await chooseLevel(new URLSearchParams('level=journey'));
    expect((d as { preview?: boolean }).preview).toBe(true);
    expect(d.name).toBe(j.name);
    expect(d.spawns.player).toEqual(j.spawns.player);
    const shrines = d.checkpoints.filter((c) => c.shrine).map((c) => c.name);
    const order = ['Village gate shrine', 'Spur shrine', 'Gorge shrine'].map((n) => shrines.indexOf(n));
    expect(order.every((k) => k >= 0), `journey shrines: ${shrines.join(', ')}`).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(shrines, 'taken out').not.toContain('Waystation shrine');
    expect(d.sections?.some((s) => s.id === 'leg-2'), 'the journey\'s leg 2 debug start').toBe(true);
  }, 180_000);
  it('?level=ascent keeps the previous ascent (authored sections, three or more forts); a stale ?level= loads the journey; ?test the greybox', async () => {
    const d = await chooseLevel(new URLSearchParams(''));
    const a = await chooseLevel(new URLSearchParams('level=ascent'));
    const old = await chooseLevel(new URLSearchParams('level=valley'));
    const t = await chooseLevel(new URLSearchParams('test=1'));
    expect(a.sections?.length ?? 0).toBeGreaterThan(0);
    expect(a.forts.length).toBeGreaterThanOrEqual(3);
    expect(a.name).not.toBe(d.name);
    expect(old.name).toBe(d.name);
    expect(t.spawns.player).not.toEqual(d.spawns.player);
  }, 180_000);
  it('save keys and share links follow the level: the journey by default, the ascent only when named', () => {
    // the save key: a journey run and an ascent run never share a save
    expect(levelKey(new URLSearchParams('seed=2'))).toEqual({ level: 'journey', seed: 2 });
    expect(levelKey(new URLSearchParams('level=journey&seed=2'))).toEqual({ level: 'journey', seed: 2 });
    expect(levelKey(new URLSearchParams('level=ascent&seed=2'))).toEqual({ level: 'ascent', seed: 2 });
    expect(levelKey(new URLSearchParams('level=valley'))).toEqual({ level: 'journey', seed: 1 });
    // the share link: a journey run carries no level (the default); an ascent run names it
    expect(new URL(levelLink('http://x/game.html', new URLSearchParams('level=journey&seed=3'))).searchParams.get('level')).toBeNull();
    expect(new URL(levelLink('http://x/game.html', new URLSearchParams('seed=3'))).searchParams.get('level')).toBeNull();
    expect(new URL(levelLink('http://x/game.html', new URLSearchParams('level=ascent&seed=3'))).searchParams.get('level')).toBe('ascent');
    expect(new URL(levelLink('http://x/game.html?level=ascent', new URLSearchParams('seed=3'))).searchParams.get('level')).toBeNull();
  });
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
