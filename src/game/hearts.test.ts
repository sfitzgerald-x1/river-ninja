import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/events';
import type { GameEvents, Level } from '../core/contract';
import { PLAYER } from '../mechanics/shared/tuning';
import { HEARTS_MAX, HeartTracker, KILLS_GIVE_HEARTS, nextPipAt, pipsForKills, type HeartsConfig } from './hearts';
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

const WITH = { battles: [{ groupId: 78, gap: 0.4 }] } as Pick<Level, 'battles'>, WITHOUT: Pick<Level, 'battles'> = {};
const ids = (n: number) => Array.from({ length: n }, (_, i) => 100 + i);
/** A run with so many wells drunk; `save`: what it is loaded from. */
const tracker = (killsGive: boolean, save: Parameters<typeof HeartTracker.of>[2] = null, wells = 0, level = WITH) => {
  const drunk = { n: wells };
  return { h: HeartTracker.of(CFG, level, save, () => drunk.n, killsGive), drunk };
};

describe('hearts from kills and from wells together', () => {
  it('kills give them until the four battles are in the game', () => expect(KILLS_GIVE_HEARTS).toBe(true));

  it('kills on: one more for each well, eight at most, and no next one is promised at eight', () => {
    const { h, drunk } = tracker(true);
    drunk.n = 1;
    expect(h.onWell(3)).toEqual({ maxHp: 5, kills: 3, nextAt: 10, prevAt: 0, gained: true });
    expect(h.onKills(10)).toEqual({ maxHp: 6, kills: 10, nextAt: 25, prevAt: 10, gained: true });
    expect(h.onKills(25)?.maxHp).toBe(7);
    drunk.n = 2;
    expect(h.onWell(25)).toEqual({ maxHp: HEARTS_MAX, kills: 25, nextAt: null, prevAt: 25, gained: true });
    expect(h.onKills(60), 'the kills count on, but he has eight').toBeNull();
    drunk.n = 3;
    expect(h.onWell(60)).toMatchObject({ maxHp: HEARTS_MAX, gained: false });
    expect([h.sync(60).maxHp, h.saved()]).toEqual([HEARTS_MAX, { hearts: 7 }]);
  });

  it('kills off: a new run has four and its wells, whatever he kills; no next one, and the save says four', () => {
    const { h, drunk } = tracker(false);
    expect(h.sync(0)).toEqual({ maxHp: 4, kills: 0, nextAt: null, prevAt: 0, gained: false });
    expect([h.onKills(10), h.onKills(60)]).toEqual([null, null]);
    for (let n = 1; n <= 4; n++) {
      drunk.n = n;
      expect(h.onWell(60)).toMatchObject({ maxHp: 4 + n, gained: true });
    }
    expect(h.saved()).toEqual({ hearts: 4 });
    // (loaded again, its sixty kills are not taken for an old run's)
    expect(tracker(false, { ...h.saved(), counted: ids(60) }, 4).h.sync(60).maxHp).toBe(8);
  });

  it('a run in progress keeps what kills gave it: by its save, or by today’s table where that does not say, on or off', () => {
    for (const killsGive of [true, false]) {
      expect(tracker(killsGive, { counted: ids(30) }).h.sync(30).maxHp).toBe(6);
      expect(tracker(killsGive, { counted: ids(30) }, 1).h.sync(30).maxHp).toBe(7);
      const { h } = tracker(killsGive, { counted: ids(12), hearts: 6 });
      expect([h.sync(12).maxHp, h.sync(12).nextAt, h.saved()]).toEqual([6, killsGive ? 60 : null, { hearts: 6 }]);
      expect(h.onKills(25), 'no second heart for what he has').toBeNull();
    }
  });

  it('the save says it only where it matters: with battles, with kills off, or once it did', () => {
    expect(tracker(true, null, 0, WITHOUT).h.saved()).toEqual({});
    expect(tracker(true, { counted: ids(30) }, 0, WITHOUT).h.saved()).toEqual({});
    expect(tracker(true, { counted: [], hearts: 5 }, 0, WITHOUT).h.saved()).toEqual({ hearts: 5 });
    expect(tracker(false, null, 0, WITHOUT).h.saved()).toEqual({ hearts: 4 });
    expect(tracker(true).h.saved()).toEqual({ hearts: 4 });
  });
});
