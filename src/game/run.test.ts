import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../core/contract';
import { EventBus } from '../core/events';
import { LEADERBOARD_KEY, LEADERBOARD_SIZE, RunTracker, loadLeaderboard, type RunStorage } from './run';

const PLAYER = 1;
const mem = (): RunStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const kill = (bus: EventBus<GameEvents>, attackerId = PLAYER) =>
  bus.emit('hit', { attackerId, targetId: 50, pos: { x: 0, y: 0, z: 0 }, damage: 99, kind: 'swipe', dir: { x: 1, y: 0, z: 0 }, killed: true, heavy: false });
const boss = (bus: EventBus<GameEvents>, id: GameEvents['bossDefeated']['boss']) => bus.emit('bossDefeated', { enemyId: 900, fortId: 1, boss: id });

function run(storage: RunStorage, seconds: number, kills: number, now = 1000) {
  const bus = new EventBus<GameEvents>();
  const ends: GameEvents['runEnd'][] = [];
  bus.on('runEnd', (e) => ends.push(e));
  const t = new RunTracker(bus, () => PLAYER, storage, () => now);
  t.start();
  for (let i = 0; i < kills; i++) kill(bus);
  t.step(seconds);
  return { bus, t, ends };
}

describe('RunTracker (four-boss run)', () => {
  it('counts only the player’s kills and runs the clock while running', () => {
    const { bus, t } = run(mem(), 12.5, 3);
    kill(bus, 77); // an enemy killing something does not count
    expect(t.view()).toMatchObject({ state: 'running', time: 12.5, kills: 3, bosses: 0 });
    expect(t.view().rank).toBeUndefined();
  });

  it('defeating the four bosses wins; the run is ranked and stored', () => {
    const s = mem();
    const { bus, t, ends } = run(s, 300, 20);
    boss(bus, 'banditKing');
    boss(bus, 'dragonEmpress');
    boss(bus, 'hollowRonin');
    expect(t.view().state).toBe('running');
    boss(bus, 'shogun');
    const v = t.view();
    expect(v.state).toBe('won');
    expect(v.result).toMatchObject({ time: 300, kills: 20, bosses: 4, completed: true });
    expect(v.rank).toBe(1);
    expect(ends).toHaveLength(1);
    expect(loadLeaderboard(s)).toHaveLength(1);
    t.step(5);
    expect(t.view().time).toBe(300); // the clock stops at the end
  });

  it('a death ends the run unranked (no deaths allowed) and is not stored', () => {
    const s = mem();
    const { bus, t, ends } = run(s, 90, 7);
    boss(bus, 'banditKing');
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    expect(t.view()).toMatchObject({ state: 'dead', rank: null, result: { completed: false, bosses: 1, kills: 7 } });
    expect(ends[0].rank).toBeNull();
    expect(s.data.get(LEADERBOARD_KEY)).toBeUndefined();
    kill(bus); // nothing counts after the end
    expect(t.view().kills).toBe(7);
  });

  it('ranks completed runs by time (ties: more kills), keeps the top entries, and survives restart', () => {
    const s = mem();
    const finish = (time: number, kills: number) => {
      const r = run(s, time, kills);
      for (const b of ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun'] as const) boss(r.bus, b);
      return r.t.view();
    };
    expect(finish(400, 10).rank).toBe(1);
    expect(finish(300, 5).rank).toBe(1);
    expect(finish(300, 9).rank).toBe(1); // same time, more kills ranks higher
    expect(finish(350, 1).rank).toBe(3);
    const board = loadLeaderboard(s);
    expect(board.map((r) => [r.time, r.kills])).toEqual([[300, 9], [300, 5], [350, 1], [400, 10]]);
    for (let i = 0; i < LEADERBOARD_SIZE; i++) finish(100 + i, 0);
    expect(loadLeaderboard(s)).toHaveLength(LEADERBOARD_SIZE);
    expect(finish(999, 0).rank).toBeNull(); // too slow to place
  });

  it('ignores a corrupt stored board', () => {
    const s = mem();
    s.setItem(LEADERBOARD_KEY, '{not json');
    expect(loadLeaderboard(s)).toEqual([]);
    s.setItem(LEADERBOARD_KEY, JSON.stringify([{ time: 'x' }, { time: 5, kills: 1, bosses: 4, completed: true, at: 1 }, { time: 3, kills: 0, bosses: 1, completed: false, at: 1 }]));
    expect(loadLeaderboard(s).map((r) => r.time)).toEqual([5]);
  });
});
