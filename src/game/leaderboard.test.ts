import { describe, expect, it } from 'vitest';
import type { RunResult } from '../core/contract';
import { BOARD_SIZE, LocalLeaderboard, boardKey, compareRuns } from './leaderboard';
import type { SaveStorage } from './runSave';

class MemStore implements SaveStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const clear = (time: number, deaths = 0, kills = 40, at = 1000 + time): RunResult => ({ time, kills, deaths, bosses: 4, completed: true, at });

describe('local leaderboard (user: play again + a self-leaderboard of clear times, kills and deaths)', () => {
  it('ranks full clears by time, then fewer deaths, then more kills', () => {
    const b = new LocalLeaderboard(new MemStore(), boardKey({ level: 'journey', seed: 1 }));
    expect(b.record(clear(900)).rank).toBe(1);
    expect(b.record(clear(800)).rank).toBe(1);
    expect(b.record(clear(850, 2)).rank).toBe(2);
    expect(b.record(clear(850, 1)).rank).toBe(2); // same time, fewer deaths: ahead of the 2-death run
    expect(b.record(clear(850, 1, 60)).rank).toBe(2); // same time and deaths, more kills: ahead again
    expect(b.entries().map((e) => [e.time, e.deaths, e.kills])).toEqual([
      [800, 0, 40],
      [850, 1, 60],
      [850, 1, 40],
      [850, 2, 40],
      [900, 0, 40],
    ]);
  });

  it('persists across instances (a reload) and keeps only the best BOARD_SIZE', () => {
    const s = new MemStore();
    const key = boardKey({ level: 'journey', seed: 1 });
    for (let i = 0; i < BOARD_SIZE + 3; i++) new LocalLeaderboard(s, key).record(clear(1000 - i * 10));
    const entries = new LocalLeaderboard(s, key).entries();
    expect(entries).toHaveLength(BOARD_SIZE);
    expect(entries[0].time).toBe(1000 - (BOARD_SIZE + 2) * 10);
    expect(new LocalLeaderboard(s, key).record(clear(5000)).rank).toBeNull(); // slower than all ten: unranked
    expect(new LocalLeaderboard(s, key).entries()).toHaveLength(BOARD_SIZE);
  });

  it('records only full clears; a chapter end or a death is never on the board', () => {
    const b = new LocalLeaderboard(new MemStore(), 'k');
    expect(b.record({ ...clear(300), bosses: 3 }).rank).toBeNull();
    expect(b.record({ ...clear(300), completed: false }).rank).toBeNull();
    expect(b.entries()).toEqual([]);
  });

  it('keeps one board per level and seed', () => {
    const s = new MemStore();
    new LocalLeaderboard(s, boardKey({ level: 'journey', seed: 1 })).record(clear(700));
    expect(new LocalLeaderboard(s, boardKey({ level: 'journey', seed: 2 })).entries()).toEqual([]);
    expect(new LocalLeaderboard(s, boardKey({ level: 'ascent', seed: 1 })).entries()).toEqual([]);
  });

  it('survives a corrupt store, a refused write and no storage at all', () => {
    const s = new MemStore();
    s.setItem('k', '{not json');
    expect(new LocalLeaderboard(s, 'k').entries()).toEqual([]);
    s.setItem('k', JSON.stringify([{ time: -1, kills: 1, at: 1 }, { time: 'x' }, { time: 500, kills: 9, deaths: 2, at: 5 }]));
    expect(new LocalLeaderboard(s, 'k').entries().map((e) => e.time)).toEqual([500]);
    const refusing: SaveStorage = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => undefined };
    expect(new LocalLeaderboard(refusing, 'k').record(clear(400)).rank).toBe(1);
    expect(new LocalLeaderboard(null, 'k').record(clear(400)).rank).toBe(1);
  });

  it('orders ties by the earlier run', () => {
    expect(compareRuns(clear(500, 0, 40, 1), clear(500, 0, 40, 2))).toBeLessThan(0);
  });
});

describe('RunTracker hands a full clear to the board', () => {
  it('ranks a completed run, exposes the board on the view and in runEnd; no board = unranked', async () => {
    const { EventBus } = await import('../core/events');
    const { BOSS_ORDER } = await import('../core/contract');
    const { RunTracker } = await import('./run');
    type Ev = import('../core/contract').GameEvents;
    const finish = (board?: LocalLeaderboard) => {
      const events = new EventBus<Ev>();
      const ends: Ev['runEnd'][] = [];
      events.on('runEnd', (e) => ends.push(e));
      const run = new RunTracker(events, () => 1, () => '', () => 5, 0, { resumeOnDeath: true, board });
      run.start();
      run.step(600);
      for (const boss of BOSS_ORDER) events.emit('bossDefeated', { enemyId: 9, fortId: 1, boss } as Ev['bossDefeated']);
      run.step(1 / 60);
      return { view: run.view(), ends };
    };
    const s = new MemStore();
    const board = new LocalLeaderboard(s, 'k');
    board.record(clear(500));
    const a = finish(new LocalLeaderboard(s, 'k'));
    expect(a.view.state).toBe('won');
    expect(a.view.rank).toBe(2);
    expect(a.view.leaderboard?.map((e) => Math.round(e.time))).toEqual([500, 600]);
    expect(a.ends[0].rank).toBe(2);
    const b = finish(undefined);
    expect(b.view.rank).toBeNull();
    expect(b.view.leaderboard).toBeUndefined();
  });
});

describe('review fixes (Sol, #399)', () => {
  it('drops malformed rows instead of printing garbage or improving their rank', () => {
    const s = new MemStore();
    s.setItem('k', JSON.stringify([
      { time: 1e300, kills: 1, at: 1 }, // absurd time
      { time: 300, kills: 1, at: 1e300 }, // invalid date
      { time: 300, kills: 1, deaths: -3, at: 5 }, // negative deaths (would have jumped the ranking)
      { time: 300, kills: 1, deaths: 1.5, at: 5 }, // fractional deaths
      { time: 400, kills: 2, deaths: 1, at: 5 }, // valid
    ]));
    expect(new LocalLeaderboard(s, 'k').entries().map((e) => e.time)).toEqual([400]);
  });

  it('a chapter finish (bosses < 4) never shows the clear board', async () => {
    const { EventBus } = await import('../core/events');
    const { RunTracker } = await import('./run');
    type Ev = import('../core/contract').GameEvents;
    const events = new EventBus<Ev>();
    const board = new LocalLeaderboard(new MemStore(), 'k');
    const run = new RunTracker(events, () => 1, () => '', () => 5, 0, { resumeOnDeath: true, board });
    run.start();
    run.step(100);
    run.completeChapter();
    expect(run.view().state).toBe('won');
    expect(run.view().leaderboard).toBeUndefined();
    expect(run.view().rank).toBeNull();
    expect(board.entries()).toEqual([]);
  });
});
