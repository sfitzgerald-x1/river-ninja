// THE USER'S RULING (2026-12-19): four braziers in the great hall (the world coder's arena4.ts), stage 1 kept hard, stage
// 2's pool 440 → 420. Here: the pools and the debugHp split; and the LEASH in the REAL hall — his `inArena` is the fort's
// courtyard, which for arena 4 is exactly the hall's inner wall faces (pad x 4…40, z 30…54), so a player in the strip
// along the walls or behind a corner brazier is inside it (no reset); beyond the walls the leash resets him as before.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../../core/contract';
import { buildAscent } from '../../../world/ascent/build';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;

describe("the user's ruling: stage 2's pool 420; the leash in the real hall", () => {
  it('the pools are 340 / 420; debugHp splits 340 : 420', () => {
    const w = setupReal(at(0, 0, 2), masterSpawn(), templeHall());
    const m = w.master as B;
    expect(m.stagePool(1)).toBe(340);
    expect(m.stagePool(2)).toBe(420);
    expect(MASTER_AI.stages.pools).toEqual([340, 420]);
    const v = setupReal(at(0, 0, 2), { ...masterSpawn(), debugHp: 76 }, templeHall());
    expect((v.master as B).stagePool(1)).toBeCloseTo(34, 6);
    expect((v.master as B).stagePool(2)).toBeCloseTo(42, 6);
  });

  it('REAL hall: held 10 s in the strip along the walls (and at each brazier corner) — no reset; beyond the walls — one reset', () => {
    const L = buildAscent(1) as Level;
    const spawn = L.spawns.enemies.find((e) => e.boss === 'shogun' && e.fortId === 4) as EnemySpawn;
    const C = L.forts.find((f) => f.id === 4)!.courtyard;
    // the strip: 0.3 m inside each corner's walls (behind where a corner brazier stands)
    const corners = [at(C.min.x + 0.3, spawn.pos.y, C.min.z + 0.3), at(C.max.x - 0.3, spawn.pos.y, C.min.z + 0.3), at(C.min.x + 0.3, spawn.pos.y, C.max.z - 0.3), at(C.max.x - 0.3, spawn.pos.y, C.max.z - 0.3)];
    for (const q of corners) {
      const w = setupReal({ ...spawn.pos, z: spawn.pos.z - 8 }, spawn, L);
      const m = w.master as B;
      w.run(0.05);
      engage(w);
      pastEngageBeat(w);
      let maxOut = 0;
      for (let i = 0; i < 600; i++) {
        (w.player as B).body.pos.x = q.x;
        (w.player as B).body.pos.z = q.z;
        (w.player as B).health.hp = (w.player as B).health.max; // held there alive: only the leash may reset him
        w.step();
        maxOut = Math.max(maxOut, m.leashOut);
      }
      expect(m.inArena(q)).toBe(true);
      expect(maxOut).toBe(0);
      expect(w.player.alive()).toBe(true);
      expect(w.events('bossDisengaged')).toHaveLength(0);
    }
    // beyond the south wall (outside the hall): one reset, as today
    const w = setupReal({ ...spawn.pos, z: spawn.pos.z - 8 }, spawn, L);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    const out = at(spawn.pos.x, spawn.pos.y, C.min.z - 3);
    for (let i = 0; i < 60 * (MASTER_AI.leashTime + 1); i++) {
      (w.player as B).body.pos.x = out.x;
      (w.player as B).body.pos.z = out.z;
      w.step();
    }
    expect(w.events('bossDisengaged')).toHaveLength(1);
  });
});
