// STEP 1b: BENCHED BATTLE ARCHERS DO NOT BLOCK PRESSURE (Mechanics Lead 0a89fac2):
// An archer for whom `squad.turn.heldBack(id, time)` is true is reported as not waiting in `pressureFacts()`
// (keeping her age in `this.elig`, and still counting her arrow in flight / cooldown as slots as today).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { squadFor } from '../enemies/squad';
import { SharedTurn } from '../shared/turn';
import { maySlot, PRESSURE } from './pressure';
import { arena, archerSpawn, at, flatLevel } from './testkit';

const T = { timeout: 60_000 };

describe('Step 1b: heldBack battle archers do not starve the turn holder in pressure (Lead 0a89fac2)', () => {
  it('nine archers, one with the runner turn and eight held back: holder is never refused by pressure for their bids', T, () => {
    const spawns = Array.from({ length: 9 }, (_, i) => archerSpawn(9910 + i, at(-12 + i * 3, 0, 18), Math.PI, { groupId: 801 }));
    const B = { groupId: 801, gap: 0.4, ground: [box3(-30, -2, -10, 30, 10, 35)] };
    const L: Level = { ...flatLevel(), battles: [B] };
    const w = arena(spawns, at(0, 0, 2), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 801).turn = turn;
    // Hold back 8 of the 9 (9910..9917), leaving 9918 as the sole chosen holder
    for (let i = 0; i < 8; i++) turn.hold(9910 + i, Infinity);
    w.run(0.05);
    w.alertAll();
    for (let i = 0; i < 8; i++) {
      const a = w.archers[i];
      expect(a.pressureFacts().eligibleAt, `held-back #${a.id} reported as not waiting`).toBe(-Infinity);
    }
    let waitedRefusals = 0;
    const holder = w.archers[8];
    for (let s = 0; s < 10 * 60; s++) {
      w.step();
      if (holder.debug().shot === 'none' && !maySlot(w.sim.physics, w.sim.actors, holder, w.player.id, w.sim.time, FIXED_DT, false, 0, 16)) {
        waitedRefusals++;
      }
    }
    const rels = w.releases(9918).length;
    console.log(`[pressure-1b] 9 archers (8 heldBack, 1 holder #9918): waited=${waitedRefusals}, releases=${rels}`);
    expect(waitedRefusals, 'holder never refused by pressure for held-back bidders').toBe(0);
    expect(rels, 'holder looses arrows cleanly').toBeGreaterThan(0);
  });

  it('with two arrows really in the air (slots full), holder IS refused by pressure as today', () => {
    const spawns = [0, 1, 2].map((i) => archerSpawn(9920 + i, at(-4 + i * 4, 0, 18), Math.PI, { groupId: 802 }));
    const w = arena(spawns, at(0, 0, 2), { level: flatLevel(), player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 802).turn = turn;
    turn.hold(9920, Infinity);
    turn.hold(9921, Infinity);
    w.run(0.05);
    w.alertAll();
    for (const a of [w.archers[0], w.archers[1]]) {
      (a as unknown as { shot: string; slotTo: number }).shot = 'release';
      (a as unknown as { shot: string; slotTo: number }).slotTo = w.player.id;
    }
    expect(PRESSURE.k).toBe(2);
    expect(maySlot(w.sim.physics, w.sim.actors, w.archers[2], w.player.id, w.sim.time, FIXED_DT, false, 0, 16), '2 active slots still refuse holder').toBe(false);
  });

  it('mixed case (1 slot in use + 1 held-back older bidder): holder is NOT refused for the held-back bidder', () => {
    const spawns = [0, 1, 2].map((i) => archerSpawn(9930 + i, at(-4 + i * 4, 0, 18), Math.PI, { groupId: 803 }));
    const w = arena(spawns, at(0, 0, 2), { level: flatLevel(), player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4 });
    squadFor(w.sim.physics, 803).turn = turn;
    turn.hold(9931, Infinity);
    w.run(0.05);
    w.alertAll();
    (w.archers[0] as unknown as { shot: string; slotTo: number }).shot = 'release';
    (w.archers[0] as unknown as { shot: string; slotTo: number }).slotTo = w.player.id;
    const e1 = (w.archers[1] as unknown as { elig: { eligibleAt: number; eligibleSince: number; waitFor: number; waitRange: number } }).elig;
    e1.eligibleAt = w.sim.time; e1.eligibleSince = 0.01; e1.waitFor = w.player.id; e1.waitRange = 16;
    const e2 = (w.archers[2] as unknown as { elig: { eligibleAt: number; eligibleSince: number; waitFor: number; waitRange: number } }).elig;
    e2.eligibleAt = w.sim.time; e2.eligibleSince = w.sim.time; e2.waitFor = w.player.id; e2.waitRange = 16;
    expect(maySlot(w.sim.physics, w.sim.actors, w.archers[2], w.player.id, w.sim.time, FIXED_DT, false, 0, 16), 'mixed 1 active + 1 heldBack bidder allows holder').toBe(true);
  });
});
