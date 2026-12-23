import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { PLAYER } from '../mechanics/shared/tuning';
import { BOSSES_GIVE_HEARTS, HEARTS_MAX, HeartTracker, KILLS_GIVE_HEARTS, nextPipAt, pipsForKills, type HeartsConfig } from './hearts';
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

const ids = (n: number) => Array.from({ length: n }, (_, i) => 100 + i);
/** The game's tracker with so many mini-bosses beaten. */
const game = (give: { killsGive: boolean; bossesGive: boolean }, save: Parameters<typeof HeartTracker.of>[1] = null, beaten = 0) => {
  const boss = { n: beaten };
  return { h: HeartTracker.of(CFG, save, () => boss.n, give), boss };
};
const KILLS = { killsGive: true, bossesGive: false }, BOSSES = { killsGive: false, bossesGive: true }, NOTHING = { killsGive: false, bossesGive: false };

describe('what gives hearts: the two switches', () => {
  it('kills give them until all four wells are in, bosses none (the user, the captain, 2026-12-23)', () => {
    expect([KILLS_GIVE_HEARTS, BOSSES_GIVE_HEARTS]).toEqual([true, false]);
  });

  it('nothing gives any: four, whatever he kills and beats, and no next one for the HUD to count toward', () => {
    const { h, boss } = game(NOTHING);
    expect(h.sync(0)).toEqual({ maxHp: 4, kills: 0, nextAt: null, prevAt: 0, gained: false });
    boss.n = 3;
    expect([h.onKills(10), h.onKills(60), h.grown(60)]).toEqual([null, null, null]);
    expect(h.sync(60)).toEqual({ maxHp: 4, kills: 60, nextAt: null, prevAt: 0, gained: false });
  });

  it('each mini-boss gives one, once: 4 to 7; kills none; a respawn says the same number without a gain', () => {
    const { h, boss } = game(BOSSES);
    expect(h.grown(0)).toBeNull();
    for (let n = 1; n <= 3; n++) {
      boss.n = n;
      expect(h.grown(20 * n, 'boss')).toEqual({ maxHp: 4 + n, kills: 20 * n, nextAt: null, prevAt: 0, gained: true, source: 'boss' });
      expect([h.grown(20 * n), h.onKills(20 * n + 5)], 'said once').toEqual([null, null]);
      expect(h.sync(20 * n)).toMatchObject({ maxHp: 4 + n, gained: false });
    }
    expect(h.saved(), 'the bosses’ are not in it: the save names the bosses themselves').toEqual({ hearts: 4 });
  });

  it('kills as before the switch: the table, the count to the next, and none from bosses', () => {
    const { h, boss } = game(KILLS);
    boss.n = 2;
    expect([h.grown(9), h.onKills(9)]).toEqual([null, null]);
    expect(h.onKills(10)).toEqual({ maxHp: 5, kills: 10, nextAt: 25, prevAt: 10, gained: true });
    expect(h.saved()).toEqual({ hearts: 5 });
  });

  it('a run in progress keeps what kills gave it, under every switch: by its save, or by its counted kills where that does not say', () => {
    for (const give of [KILLS, BOSSES, NOTHING]) {
      expect([0, 12, 30, 60].map((n) => game(give, { counted: ids(n) }).h.sync(n).maxHp)).toEqual([4, 5, 6, 7]);
      const { h } = game(give, { counted: ids(12), hearts: 6 });
      expect([h.maxHp, h.sync(12).maxHp, h.saved()]).toEqual([6, 6, { hearts: 6 }]);
    }
  });

  it('its hearts from kills and the bosses’ are not added up: the higher counts, and a boss gives one once he passes it', () => {
    const { h, boss } = game(BOSSES, { counted: ids(30) }, 1); // (six from kills, the King beaten)
    expect(h.sync(30).maxHp).toBe(6);
    boss.n = 2;
    expect(h.grown(40)).toBeNull();
    boss.n = 3;
    expect(h.grown(50)).toMatchObject({ maxHp: 7, gained: true });
  });

  it('a run that began with kills off is not taken for an old one at its next load; never more than eight', () => {
    const { h } = game(NOTHING);
    h.onKills(60);
    expect(game(NOTHING, { ...h.saved(), counted: ids(60) }).h.sync(60).maxHp).toBe(4);
    expect(game(BOSSES, { counted: [], hearts: 99 }, 3).h.sync(0).maxHp).toBe(HEARTS_MAX);
  });
});

describe('hearts from the wells, on top of whatever else gives any', () => {
  const drinking = (give: { killsGive: boolean; bossesGive: boolean }, save: Parameters<typeof HeartTracker.of>[1] = null, wells = 0, beaten = 0) => {
    const n = { wells, beaten };
    return { h: HeartTracker.of(CFG, save, () => n.beaten, { ...give, wells: () => n.wells }), n };
  };

  it('kills on: one more for each well, eight at most, and no next one is promised at eight', () => {
    const { h, n } = drinking(KILLS);
    n.wells = 1;
    expect(h.grown(3, 'well')).toEqual({ maxHp: 5, kills: 3, nextAt: 10, prevAt: 0, gained: true, source: 'well' });
    expect(h.onKills(10)).toEqual({ maxHp: 6, kills: 10, nextAt: 25, prevAt: 10, gained: true });
    expect(h.onKills(25)?.maxHp).toBe(7);
    n.wells = 2;
    expect(h.grown(25, 'well')).toEqual({ maxHp: HEARTS_MAX, kills: 25, nextAt: null, prevAt: 25, gained: true, source: 'well' });
    expect(h.onKills(60), 'the kills count on, but he has eight').toBeNull();
    n.wells = 3;
    expect([h.grown(60, 'well'), h.sync(60).maxHp, h.saved()]).toEqual([null, HEARTS_MAX, { hearts: 7 }]);
  });

  it('kills off: a new run has four and its wells, whatever he kills; the save holds them apart', () => {
    const { h, n } = drinking(NOTHING);
    for (n.wells = 1; n.wells <= 4; n.wells++) expect(h.grown(60, 'well')).toMatchObject({ maxHp: 4 + n.wells, nextAt: null, gained: true });
    expect(h.saved()).toEqual({ hearts: 4 });
    expect(drinking(NOTHING, { ...h.saved(), counted: ids(60) }, 4).h.sync(60).maxHp).toBe(8);
  });

  it('an old run keeps its hearts from kills, and a well adds to them; with the bosses’ too, the wells add to the higher', () => {
    for (const give of [KILLS, BOSSES, NOTHING]) expect(drinking(give, { counted: ids(30) }, 1).h.sync(30).maxHp).toBe(7);
    expect(drinking(BOSSES, null, 1, 2).h.sync(0).maxHp).toBe(7);
  });
});
