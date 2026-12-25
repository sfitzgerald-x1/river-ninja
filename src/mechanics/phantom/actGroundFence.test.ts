// ACT-GROUND FENCE FOR THE WHITE ASSASSIN (Lead 09:20Z, Garrison ae717056):
// In any battle whose acts have their own ground, once a white has arrived inside `onActiveGround` (open act's ground + strip),
// every portal exit and goal stays inside `onActiveGround`; if ever found outside, he returns inside and opens no warning out there.
// Before arrival (way in / waiting post) and outside battles with act grounds: unchanged.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { battleOf, inArena, setActiveActGround, type GardenBattleV2 } from '../shared/battle';
import { PhantomActor } from './phantom';

function actGroundLevel(): Level {
  // Adjoining acts (exact shape of the garden & shared/arena.test.ts): wrongSide is false on act2 (x=20..40), while inArena ends at x=24 (strip=4)
  const act1 = [box3(0, -2, -10, 20, 10, 10)];
  const act2 = [box3(20, -2, -10, 40, 10, 10)];
  const battle: GardenBattleV2 = {
    groupId: 707,
    gap: 0.4,
    strip: 4,
    ground: [...act1, ...act2],
    acts: [
      { keeper: 71, ground: act1 },
      { keeper: 72, ground: act2 },
    ],
  };
  const base = flatLevel();
  return {
    ...base,
    bounds: box3(-40, -10, -40, 60, 20, 40),
    battles: [battle as NonNullable<Level['battles']>[number]],
  };
}

describe('White ninja act-ground fence (Lead 09:20Z, Garrison ae717056)', () => {
  it('1. once arrived in the open act, every portal appear and walk goal stays inside inArena (act ground + 4 m strip)', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(16, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    // Player stands near the east edge of act 1's 4 m strip (x = 23.2; act1 ends at x = 20, strip ends at x = 24; x = 25..35 is on act2!)
    const playerPos = at(23.2, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const b = new Battles(level);
    const ph = w.enemies[0] as PhantomActor;
    const bat = battleOf(level, 707)!;
    setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);

    const appearSpots: { x: number; y: number; z: number }[] = [];
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === 71 && e.phase === 'appear') appearSpots.push({ ...e.to });
    });

    ph.notice(w.ctx(), playerPos, 'group');
    let maxOutside = 0;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.player.heal?.(99);
      // Player looks east (+X, out past Act 1's strip at x=14 into Act 2's ground x=[20..40]): without inArena, portals land at x > 14!
      const yaw = Math.PI / 2;
      const inp = w.input([], []);
      inp.cameraYaw = yaw;
      inp.cameraPos = { x: playerPos.x - 4, y: 2.2, z: playerPos.z };
      inp.aimDir = { x: 1, y: -0.1, z: 0 };
      w.sim.step(inp, FIXED_DT);
      b.step(w.ctx());
      // Keep act 1 pinned active so Battles doesn't switch
      setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);
      if (!inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) maxOutside++;
    }

    expect(appearSpots.length, 'opened at least one portal near the strip edge').toBeGreaterThan(0);
    for (const q of appearSpots) {
      expect(inArena(w.sim.physics, ph, q.x, q.z, q.y), `appear spot (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) inside inArena`).toBe(true);
    }
    expect(maxOutside, 'white never wandered outside inArena').toBe(0);
  });

  it('2. if an arrived white is found outside inArena, he opens no warning out there and walks back inside', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(16, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(22, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    const bat = battleOf(level, 707)!;
    setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);

    // Settle inside act 1 so he has arrived, then displace him onto act 2 (x = 29, beyond act 1 strip x <= 24)
    ph.notice(w.ctx(), playerPos, 'group');
    for (let i = 0; i < 10; i++) w.sim.step(w.input([], []), FIXED_DT);
    expect(inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)).toBe(true);

    ph.pos.x = 29;
    ph.pos.z = 0;
    let warnedOutside = 0;
    let returnedAt = -1;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === 71 && !inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) warnedOutside++;
    });

    for (let i = 1; i <= Math.round(6 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.player.heal?.(99);
      const inp = w.input([], []);
      inp.cameraYaw = Math.PI / 2;
      inp.cameraPos = { x: playerPos.x - 4, y: 2.2, z: 0 };
      inp.aimDir = { x: 1, y: -0.1, z: 0 };
      w.sim.step(inp, FIXED_DT);
      if (returnedAt < 0 && inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) returnedAt = i * FIXED_DT;
    }

    expect(warnedOutside, 'opened zero warnings while outside inArena').toBe(0);
    expect(returnedAt, 'walked back inside inArena').toBeGreaterThan(0);
    expect(returnedAt).toBeLessThan(3.0);
  });

  it('3. before arriving (waiting post outside the open act), his way in is untouched until he enters inArena', () => {
    const level = actGroundLevel();
    // Starts at x = 32 on act 2 (outside act 1's strip x <= 24), walking in toward act 1
    const sp = bladeSpawn(71, at(32, 0, 0), -Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(16, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    const bat = battleOf(level, 707)!;
    setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);

    ph.notice(w.ctx(), playerPos, 'group');
    let arrived = false;
    for (let i = 0; i < Math.round(6 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.sim.step(w.input([], []), FIXED_DT);
      if (inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) { arrived = true; break; }
    }
    expect(arrived, 'white walked in from outside post into open act ground').toBe(true);
  });
});
