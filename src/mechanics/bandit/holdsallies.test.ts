// Shared BossActor.holdsAllies (the fort's post archers read it by fort through bossHoldsAlliesAt): the King reports
// EXACTLY the hold his henchmen obey on main — bandit.ts's wind-up admission,
// `BANDIT_KING.henchmen.holdInOpenings && KING_OF_SQUAD.get(squad)?.inOpening()`.
import { describe, expect, it, vi } from 'vitest';
import { BANDIT_KING } from '../shared/tuning';
import { squadFor } from '../enemies';
import { fight } from './bots';
import { KING_OF_SQUAD } from './common';
import { isKing, type BanditKing } from './king';

vi.setConfig({ testTimeout: 120_000 });

describe('the King\'s holdsAllies()', () => {
  it('equals the henchmen\'s hold on every tick of three decent fights (seeds 1–3)', () => {
    let ticks = 0;
    let held = 0;
    let differ = 0;
    for (const seed of [1, 2, 3]) {
      fight('decent', seed, {
        camp: 'ascent',
        maxTime: 90,
        onStep: (w) => {
          const k = w.sim.actors.find(isKing) as BanditKing | undefined;
          if (!k) return;
          const henchmenHold = BANDIT_KING.henchmen.holdInOpenings && !!KING_OF_SQUAD.get(squadFor(w.sim.physics, k.groupId))?.inOpening();
          const a = k.holdsAllies();
          ticks++;
          if (a) held++;
          if (a !== henchmenHold) differ++;
        },
      });
    }
    console.log(`[holdsAllies] ${held} of ${ticks} ticks held, ${differ} differing from the henchmen's hold`);
    expect(held).toBeGreaterThan(200);
    expect(differ).toBe(0);
  });
});
