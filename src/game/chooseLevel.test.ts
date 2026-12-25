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
  it('old links to the ascent and the valley land on the journey, at the seed they name; ?test the greybox', async () => {
    const d = await chooseLevel(new URLSearchParams(''));
    const d2 = await chooseLevel(new URLSearchParams('seed=2'));
    for (const [old, now] of [['level=ascent', d], ['level=valley', d], ['level=ascent&seed=2', d2]] as const) {
      const l = await chooseLevel(new URLSearchParams(old));
      expect(l.name, old).toBe(now.name);
      expect(l.backdrop.seed, old).toBe(now.backdrop.seed);
      expect(l.spawns, old).toEqual(now.spawns);
    }
    const t = await chooseLevel(new URLSearchParams('test=1'));
    expect(t.spawns.player).not.toEqual(d.spawns.player);
  }, 180_000);
  it('save keys and share links are the journey\'s, also from an old link', () => {
    for (const level of ['', 'level=journey', 'level=ascent', 'level=valley']) {
      const q = new URLSearchParams(level);
      expect(levelOf(q), level).toBe('journey');
      expect(levelKey(q), level).toEqual({ level: 'journey', seed: 1 });
      q.set('seed', '2');
      expect(levelKey(q), level).toEqual({ level: 'journey', seed: 2 });
      // the share link names no level: there is only the journey
      expect(levelLink('http://x/game.html', q), level).toBe('http://x/game.html?seed=2');
      expect(levelLink('http://x/game.html?level=ascent', q), level).toBe('http://x/game.html?seed=2');
    }
  });
});

import { debugBossHp } from './registry';
import { isPractice, levelKey, levelOf } from './runSave';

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
