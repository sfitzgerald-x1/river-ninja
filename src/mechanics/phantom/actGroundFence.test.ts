// ACT-GROUND FENCE FOR THE WHITE ASSASSIN (Lead 09:20Z / e6d60dc9, Garrison 96021d7b):
// Uses shared `inArena` + `arrivedInAct` (`setArrivedInAct` driven by the battle runner). No local arrival latch.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { battleOf, inArena, setActiveActGround, setArrivedInAct, setStandsBy, type GardenBattleV2 } from '../shared/battle';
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

function pinAct1(w: ReturnType<typeof arena>, level: Level, arrivedIds: number[]) {
  const bat = battleOf(level, 707)!;
  setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);
  setArrivedInAct(w.sim.physics, 707, new Set(arrivedIds));
}

describe('White ninja act-ground fence via inArena (Lead e6d60dc9)', () => {
  it('1. arrived white near strip edge looking east into Act 2: every portal exit & walk step stays inside inArena (+ worst-step call count)', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(16, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(23.2, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const b = new Battles(level);
    const ph = w.enemies[0] as PhantomActor;
    pinAct1(w, level, [71]);

    const appearSpots: { x: number; y: number; z: number }[] = [];
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === 71 && e.phase === 'appear') appearSpots.push({ ...e.to });
    });

    ph.notice(w.ctx(), playerPos, 'group');
    let outsideSteps = 0;
    let worstStepChecks = 0;
    let worstStepMs = 0;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.player.heal?.(99);
      const inp = w.input([], []);
      inp.cameraYaw = Math.PI / 2;
      inp.cameraPos = { x: playerPos.x - 4, y: 2.2, z: 0 };
      inp.aimDir = { x: 1, y: -0.1, z: 0 };
      const c0 = ph.arenaChecks;
      const t0 = performance.now();
      w.sim.step(inp, FIXED_DT);
      const dtMs = performance.now() - t0;
      if (dtMs > worstStepMs) worstStepMs = dtMs;
      b.step(w.ctx());
      pinAct1(w, level, [71]);
      const dc = ph.arenaChecks - c0;
      if (dc > worstStepChecks) worstStepChecks = dc;
      if (!inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) outsideSteps++;
    }

    console.log(`[phantom-arena] portals=${appearSpots.length} worstStepInArenaCalls=${worstStepChecks} worstStepMs=${worstStepMs.toFixed(2)}ms totalRefusals=${ph.arenaRefusals}`);
    expect(appearSpots.length, 'opened at least one portal near the strip edge').toBeGreaterThan(0);
    for (const q of appearSpots) {
      expect(inArena(w.sim.physics, ph, q.x, q.z, q.y), `appear spot (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) inside inArena`).toBe(true);
    }
    expect(outsideSteps, 'white never wandered outside inArena').toBe(0);
    expect(ph.arenaRefusals, 'fence actually refused out-of-arena candidates').toBeGreaterThan(0);
  });

  it('2. arrived white displaced outside inArena: opens 0 warnings out there and walks back inside within 3 s', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(16, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(22, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    pinAct1(w, level, [71]);

    ph.notice(w.ctx(), playerPos, 'group');
    for (let i = 0; i < 10; i++) w.sim.step(w.input([], []), FIXED_DT);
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

  it('3. Lead e6d60dc9 #1: white of the NEXT season waiting at his post on the open season strip -> never held, never walks in', () => {
    const level = actGroundLevel();
    // Next-season white #72 has his post at x=22 (on Act 1's 4 m strip!) while Act 1 is open; runner only names #71 as arrived
    const sp71 = bladeSpawn(71, at(10, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    const sp72 = bladeSpawn(72, at(22, 0, 0), -Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(12, 0, 0);
    const w = arena([sp71, sp72], playerPos, { level, player: 'stub' });
    const ph72 = w.enemies[1] as PhantomActor;
    pinAct1(w, level, [71]); // #72 is NOT in arrivedInAct, and waits at his post (setStandsBy) for Act 2
    setStandsBy(w.sim.physics, 72, true);

    // Step 4 seconds while Act 1 is open — #72 stays at his post on Act 1's strip (0 refusals, never dragged into Act 1)
    for (let i = 0; i < Math.round(4 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.sim.step(w.input([], []), FIXED_DT);
      pinAct1(w, level, [71]);
    }
    expect(ph72.arenaRefusals, 'next-season white on open strip is never refused by inArena').toBe(0);
    expect(Math.abs(ph72.pos.x - 22), 'waiting next-season white stays at his post x=22, never walks into Act 1').toBeLessThan(0.2);
  });

  it('4. Lead e6d60dc9 #2: after going back into hiding (rehide), his next portal exit is STILL fenced inside inArena', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(16, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707, ambush: { at: at(16, 0, 0), radius: 12 } });
    const playerPos = at(23.2, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    pinAct1(w, level, [71]);

    // Wake, then rehide, then wake again with player looking east into Act 2 — next appear MUST still stay inside inArena!
    ph.notice(w.ctx(), playerPos, 'group');
    for (let i = 0; i < 10; i++) w.sim.step(w.input([], []), FIXED_DT);
    (ph as unknown as { rehide: (c: ReturnType<typeof w.ctx>) => void }).rehide(w.ctx());
    ph.notice(w.ctx(), playerPos, 'group');

    const appearAfterRehide: { x: number; y: number; z: number }[] = [];
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === 71 && e.phase === 'appear') appearAfterRehide.push({ ...e.to });
    });
    for (let i = 0; i < Math.round(8 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.player.heal?.(99);
      const inp = w.input([], []);
      inp.cameraYaw = Math.PI / 2;
      inp.cameraPos = { x: playerPos.x - 4, y: 2.2, z: 0 };
      inp.aimDir = { x: 1, y: -0.1, z: 0 };
      w.sim.step(inp, FIXED_DT);
      pinAct1(w, level, [71]);
    }
    expect(appearAfterRehide.length, 'opened a portal after rehide').toBeGreaterThan(0);
    for (const q of appearAfterRehide) {
      expect(inArena(w.sim.physics, ph, q.x, q.z, q.y), `post-rehide appear (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) inside inArena`).toBe(true);
    }
  });

  it('5. Lead e6d60dc9 #3: thrown 3 m beyond the strip mid-warning -> warning closes cleanly (not frozen), 0 hits from outside, back inside within 3 s', () => {
    const level = actGroundLevel();
    const sp = bladeSpawn(71, at(18, 0, 0), Math.PI / 2, { class: 'phantom', groupId: 707 });
    const playerPos = at(22.5, 0, 0);
    const w = arena([sp], playerPos, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    pinAct1(w, level, [71]);

    ph.notice(w.ctx(), playerPos, 'group');
    let threwAt = -1;
    let hitsAfterThrow = 0;
    let returnedAt = -1;
    let sawTell = false;
    w.sim.events.on('hit', (e) => {
      if (threwAt >= 0 && e.attackerId === 71 && e.targetId === w.player.id && !inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) hitsAfterThrow++;
    });

    for (let i = 1; i <= Math.round(10 / FIXED_DT); i++) {
      Object.assign(w.player.pos, playerPos);
      w.player.heal?.(99);
      const inp = w.input([], []);
      inp.cameraYaw = -Math.PI / 2;
      inp.cameraPos = { x: playerPos.x + 4, y: 2.2, z: 0 };
      inp.aimDir = { x: -1, y: -0.1, z: 0 };
      w.sim.step(inp, FIXED_DT);
      pinAct1(w, level, [71]);

      if (!sawTell && (ph as unknown as { seq: string }).seq === 'tell') {
        sawTell = true;
        threwAt = i * FIXED_DT;
        // Displace 3 m beyond the strip (x = 27.0 > 24.0) right in the middle of the warning!
        ph.pos.x = 27.0;
        ph.pos.z = 0;
      } else if (threwAt >= 0) {
        if (returnedAt < 0 && inArena(w.sim.physics, ph, ph.pos.x, ph.pos.z, ph.pos.y)) returnedAt = i * FIXED_DT - threwAt;
      }
    }

    expect(sawTell, 'caught white mid-warning').toBe(true);
    expect(hitsAfterThrow, 'zero hits landed from outside the strip').toBe(0);
    expect(returnedAt, 'returned inside inArena after mid-warning throw').toBeGreaterThan(0);
    expect(returnedAt, 'back inside within 3 s').toBeLessThan(3.0);
    // Confirm warning was NOT left frozen after returning
    expect((ph as unknown as { seq: string }).seq, 'attack state not frozen').not.toBe('limbo');
  });

  it('6. Lead 5bd2ac53 #1: player on strip outer edge (x=23.9) for 30 s with two arrived whites -> still warn & land, warning count >= unfenced baseline', () => {
    const runEdge = (fenced: boolean) => {
      const level = actGroundLevel();
      const playerPos = at(23.9, 0, 0); // 0.1 m inside strip outer edge (x=24.0)
      const sp1 = bladeSpawn(71, at(17, 0, -2), Math.PI / 2, { class: 'phantom', groupId: 707 });
      const sp2 = bladeSpawn(72, at(17, 0, 2), Math.PI / 2, { class: 'phantom', groupId: 707 });
      const w = arena([sp1, sp2], playerPos, { level, player: 'stub' });
      const b = new Battles(level);
      const bat = battleOf(level, 707)!;
      setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);
      setArrivedInAct(w.sim.physics, 707, fenced ? new Set([71, 72]) : null);
      for (const e of w.enemies) e.notice(w.ctx(), playerPos, 'group');

      let tells = 0;
      let hits = 0;
      w.sim.events.on('enemyTelegraph', () => tells++);
      w.sim.events.on('hit', (e) => { if (e.targetId === w.player.id) hits++; });

      for (let i = 0; i < Math.round(30 / FIXED_DT); i++) {
        Object.assign(w.player.pos, playerPos);
        w.player.heal?.(99);
        const inp = w.input([], []);
        inp.cameraYaw = -Math.PI / 2; // facing the two whites
        inp.cameraPos = { x: playerPos.x + 4, y: 2.2, z: 0 };
        inp.aimDir = { x: -1, y: -0.1, z: 0 };
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());
        setActiveActGround(w.sim.physics, 707, (bat as GardenBattleV2).acts![0].ground!);
        setArrivedInAct(w.sim.physics, 707, fenced ? new Set([71, 72]) : null);
      }
      return { tells, hits };
    };
    const base = runEdge(false);
    const fenced = runEdge(true);
    console.log(`[phantom-arena] 30s strip outer edge (2 whites): base=${base.tells} tells / ${base.hits} hits | fenced=${fenced.tells} tells / ${fenced.hits} hits`);
    expect(fenced.tells, 'whites still warn on strip outer edge').toBeGreaterThan(0);
    expect(fenced.hits, 'whites still land hits on strip outer edge').toBeGreaterThan(0);
    expect(fenced.tells, 'warning count no lower than unfenced baseline').toBeGreaterThanOrEqual(base.tells);
  }, 60_000);
});
