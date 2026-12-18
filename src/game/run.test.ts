import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../core/contract';
import { EventBus } from '../core/events';
import { RunTracker, formatRunTime, shareIntentUrl, shareText } from './run';

const PLAYER = 1;
const GAME = 'https://example.test/river-ninja/game.html';
const kill = (bus: EventBus<GameEvents>, attackerId = PLAYER) =>
  bus.emit('hit', { attackerId, targetId: 50, pos: { x: 0, y: 0, z: 0 }, damage: 99, kind: 'swipe', dir: { x: 1, y: 0, z: 0 }, killed: true, heavy: false });
const boss = (bus: EventBus<GameEvents>, id: GameEvents['bossDefeated']['boss']) => bus.emit('bossDefeated', { enemyId: 900, fortId: 1, boss: id });

function run(seconds: number, kills: number) {
  const bus = new EventBus<GameEvents>();
  const ends: GameEvents['runEnd'][] = [];
  bus.on('runEnd', (e) => ends.push(e));
  const t = new RunTracker(bus, () => PLAYER, () => GAME, () => 1000);
  t.start();
  for (let i = 0; i < kills; i++) kill(bus);
  t.step(seconds);
  return { bus, t, ends };
}

describe('RunTracker (four-boss run, share to X)', () => {
  it('counts only the player’s kills and runs the clock while running', () => {
    const { bus, t } = run(12.5, 3);
    kill(bus, 77); // an enemy killing something does not count
    expect(t.view()).toMatchObject({ state: 'running', time: 12.5, kills: 3, bosses: 0 });
    expect(t.view().rank).toBeUndefined();
    expect(t.view().shareUrl).toBeUndefined();
  });

  it('defeating the four bosses wins; the clock stops; the end view carries a share link', () => {
    const { bus, t, ends } = run(462.34, 58);
    boss(bus, 'banditKing');
    boss(bus, 'dragonEmpress');
    boss(bus, 'hollowRonin');
    expect(t.view().state).toBe('running');
    boss(bus, 'shogun');
    const v = t.view();
    expect(v).toMatchObject({ state: 'won', rank: null, result: { time: 462.34, kills: 58, bosses: 4, completed: true } });
    expect(ends).toHaveLength(1);
    const u = new URL(v.shareUrl!);
    expect(u.origin + u.pathname).toBe('https://x.com/intent/post');
    expect(u.searchParams.get('url')).toBe(GAME);
    expect(u.searchParams.get('text')).toContain('7:42.3');
    expect(u.searchParams.get('text')).toContain('58 kills');
    t.step(5);
    expect(t.view().time).toBe(462.34);
  });

  it('a death ends the run (no deaths allowed); the share names how far you got', () => {
    const { bus, t, ends } = run(90, 1);
    boss(bus, 'banditKing');
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    const v = t.view();
    expect(v).toMatchObject({ state: 'dead', rank: null, result: { completed: false, bosses: 1, kills: 1 } });
    expect(ends[0].rank).toBeNull();
    expect(shareText(v.result!)).toContain('1 of 4 bosses');
    expect(shareText(v.result!)).toContain('the Dragon Empress');
    expect(shareText(v.result!)).toContain('1 kill,');
    kill(bus); // nothing counts after the end
    expect(t.view().kills).toBe(1);
  });

  it('formats times and encodes the intent', () => {
    expect(formatRunTime(0)).toBe('0:00.0');
    expect(formatRunTime(65.25)).toBe('1:05.3');
    const url = shareIntentUrl({ time: 30, kills: 2, bosses: 4, completed: true, at: 0 }, 'https://a.test/?x=1&y=2');
    expect(new URL(url).searchParams.get('url')).toBe('https://a.test/?x=1&y=2');
  });
});
