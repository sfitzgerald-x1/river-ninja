import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { PLAYER } from '../mechanics/shared/tuning';
import { HeartTracker, nextPipAt, pipsForKills, type HeartsConfig } from './hearts';
import { RUNTIME_ID_BASE, RunTracker } from './run';

/** The game's own table, never a copy; the numbers expected below are written out, so changing the table shows here. */
const CFG: HeartsConfig = PLAYER.hearts;

describe('heart pips from unique kills (user: start 4, +1 at 10 / 25 / 60, 7 at most)', () => {
  it('maps kill counts to pips and the next threshold', () => {
    expect([0, 9, 10, 24, 25, 59, 60, 200].map((k) => pipsForKills(CFG, k))).toEqual([4, 4, 5, 5, 6, 6, 7, 7]);
    expect([0, 9, 10, 24, 25, 59, 60, 200].map((k) => nextPipAt(CFG, k))).toEqual([10, 10, 25, 25, 60, 60, null, null]);
  });

  it('gains a pip exactly at each threshold, once, and never lowers it', () => {
    const h = new HeartTracker(CFG);
    const gained: number[] = [];
    for (let k = 1; k <= 70; k++) {
      const e = h.onKills(k);
      if (e) {
        expect(e.gained).toBe(true);
        gained.push(e.kills);
      }
    }
    expect(gained).toEqual([10, 25, 60]);
    expect(h.maxHp).toBe(7);
    expect(h.onKills(5)).toBeNull();
    expect(h.maxHp).toBe(7);
  });

  it('sync reports the current values without a gain (start, resume, restore)', () => {
    const h = new HeartTracker(CFG);
    expect(h.sync(0)).toEqual({ maxHp: 4, kills: 0, nextAt: 10, prevAt: 0, gained: false });
    expect(h.sync(30)).toEqual({ maxHp: 6, kills: 30, nextAt: 60, prevAt: 25, gained: false });
    expect(h.onKills(31)).toBeNull(); // already at 6 after the restore: no message replayed
    expect(h.onKills(60)?.maxHp).toBe(7);
  });

  it('counts RunTracker unique kills: a respawned enemy killed again and runtime actors never count', () => {
    const events = new EventBus<GameEvents>();
    const run = new RunTracker(events, () => 1, () => '', () => 0, 0, { resumeOnDeath: true });
    run.start();
    const h = new HeartTracker(CFG);
    const seen: GameEvents['maxHealthUp'][] = [];
    events.on('hit', (e) => {
      if (!e.killed || e.attackerId !== 1) return;
      const ev = h.onKills(run.uniqueKills);
      if (ev) seen.push(ev);
    });
    const kill = (targetId: number) =>
      events.emit('hit', { attackerId: 1, targetId, damage: 1, killed: true } as GameEvents['hit']);
    for (let id = 100; id < 109; id++) kill(id); // 9 unique
    for (let id = 100; id < 109; id++) kill(id); // the same 9 again (respawned): nothing
    kill(RUNTIME_ID_BASE + 5); // a reinforcement: nothing
    expect(run.uniqueKills).toBe(9);
    expect(seen).toEqual([]);
    kill(200); // the 10th unique kill
    expect(seen).toEqual([{ maxHp: 5, kills: 10, nextAt: 25, prevAt: 10, gained: true }]);
  });
});
