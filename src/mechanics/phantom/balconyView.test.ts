// PLAIN-SIGHT FALLBACK FOR BATTLE-WITH-ACTS WHITES (Mechanics Lead aee46b54):
// When an ordinary out-of-view search finds 0 spots (e.g. player backed onto autumn's balcony so every balcony spot is
// in his view cone and every lawn spot fails `dist`), a battle-with-acts white tries ONE in-view search on the next step
// (never 2 searches in 1 step), opening in plain sight (`shownAt === true`), inside `inArena`, with full warning length.
// On open ground (where out-of-view spots exist): `inViewFallbackUses === 0` and exact same first appear spot as without the cure.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { battleOf, inArena, setActiveActGround, setArrivedInAct, type GardenBattleV2 } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { PHANTOM } from '../shared/tuning';
import { arrivalRank } from './appear';
import { PhantomActor } from './phantom';

/** Raised balcony (y = 4.8 m, matching pagoda's 4.77 m above lawn) backed by a wall behind the player so 100% of
 *  standable balcony spots sit inside the player's forward view cone (+Z) while the lawn below fails `dist`. */
function balconyLevel(withActs: boolean): Level {
  const act1 = [box3(-12, -2, -12, 12, 12, 16)];
  const act2 = [box3(12, -2, -12, 28, 12, 16)];
  const battle: GardenBattleV2 = {
    groupId: 919,
    gap: 0.4,
    strip: 4,
    ground: [...act1, ...act2],
    ...(withActs ? { acts: [{ keeper: 91, ground: act1 }, { keeper: 92, ground: act2 }] } : {}),
  };
  const base = flatLevel();
  return {
    ...base,
    bounds: box3(-30, -10, -30, 40, 25, 30),
    solids: [
      ...base.solids,
      // Balcony deck along +Z (top at y = 4.8 m, matching pagoda's 4.77 m): x in [-2.0, 2.0], z in [-0.2, 8.0]
      // (no floor behind player at z < -0.2, so 100% of standable balcony spots lie ahead in +Z view cone!)
      { id: 9001, box: box3(-2.0, 4.3, -0.2, 2.0, 4.8, 8.0), material: 'wood', tag: 'wall' },
    ],
    battles: [battle as NonNullable<Level['battles']>[number]],
  };
}

function openGroundActsLevel(withActs: boolean): Level {
  const act1 = [box3(-20, -2, -20, 20, 12, 20)];
  const battle: GardenBattleV2 = {
    groupId: 920,
    gap: 0.4,
    strip: 4,
    ground: act1,
    ...(withActs ? { acts: [{ keeper: 91, ground: act1 }] } : {}),
  };
  const base = flatLevel();
  return {
    ...base,
    bounds: box3(-30, -10, -30, 30, 25, 30),
    battles: [battle as NonNullable<Level['battles']>[number]],
  };
}

describe('Battle-with-acts white plain-sight fallback on balcony (Lead aee46b54)', () => {
  it('1. player held on balcony (4.8 m above lawn, facing across balcony): warns <= 4.0 s, shownAt=true, full warning length, inside inArena, <= 1 search/step', () => {
    const level = balconyLevel(true);
    // Player stands centered near the back of the balcony (0, 4.8, 0.4) facing +Z: every standable balcony spot
    // (x in [-1.5..1.5], z in [3.9..7.0]) is within ±25° of +Z (100% inside ±65° view cone), while lawn below (y=0) fails dist!
    const playerPos = at(0, 4.8, 0.4);
    const sp = bladeSpawn(91, at(8.5, 0, 0.4), -Math.PI / 2, { class: 'phantom', groupId: 919 });
    const w = arena([sp], playerPos, { level }); // real player with camera
    const b = new Battles(level);
    const ph = w.enemies[0] as PhantomActor;
    const bat = battleOf(level, 919)!;
    const act1 = (bat as GardenBattleV2).acts![0].ground!;
    setActiveActGround(w.sim.physics, 919, act1);
    setArrivedInAct(w.sim.physics, 919, new Set([91]));
    ph.notice(w.ctx(), playerPos, 'group');

    // Count physics queries per step (raycast + groundHeight) and searches per step
    let qCount = 0;
    const origRay = w.sim.physics.raycast.bind(w.sim.physics);
    const origGnd = w.sim.physics.groundHeight.bind(w.sim.physics);
    w.sim.physics.raycast = (...args) => { qCount++; return origRay(...args); };
    w.sim.physics.groundHeight = (...args) => { qCount++; return origGnd(...args); };

    const appearSpots: { pos: { x: number; y: number; z: number }; shown: boolean; inArena: boolean }[] = [];
    const tells: { at: number; duration: number }[] = [];
    let vanishes = 0;
    let worstStepPhys = 0;
    let maxSearchesInStep = 0;

    w.sim.events.on('teleport', (e) => {
      if (e.actorId !== 91) return;
      if (e.phase === 'vanish') vanishes++;
      if (e.phase === 'appear') {
        const ctx = w.ctx();
        const cam = !!(w.player as Partial<{ camera(): unknown }>).camera?.();
        const shown = (!cam || arrivalRank(ctx, w.player, e.to) !== null) && inPicture(ctx, { x: e.to.x, y: e.to.y + 0.9, z: e.to.z });
        appearSpots.push({ pos: { ...e.to }, shown, inArena: inArena(w.sim.physics, ph, e.to.x, e.to.z, e.to.y) });
      }
    });
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === 91) tells.push({ at: w.sim.time, duration: e.duration });
    });

    for (let k = 1; k <= Math.round(20 / FIXED_DT); k++) {
      // Pin player on the balcony facing +X across it
      Object.assign(w.player.pos, playerPos);
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      w.player.heal?.(99);
      const inp = w.input([], []);
      inp.aspect = 16 / 9;
      inp.fovY = Math.PI / 3;
      inp.cameraYaw = 0; // looking +Z straight down balcony (matching player.yaw = 0)
      inp.cameraPos = { x: playerPos.x, y: playerPos.y + 2.2, z: playerPos.z - 4.2 };
      inp.aimDir = { x: 0, y: -0.1, z: 1 };
      const q0 = qCount;
      const s0 = ph.debug().searches;
      w.sim.step(inp, FIXED_DT);
      b.step(w.ctx());
      setActiveActGround(w.sim.physics, 919, act1);
      setArrivedInAct(w.sim.physics, 919, new Set([91]));
      const dq = qCount - q0;
      const ds = ph.debug().searches - s0;
      if (dq > worstStepPhys) worstStepPhys = dq;
      if (ds > maxSearchesInStep) maxSearchesInStep = ds;
    }

    const firstWarn = tells.length ? tells[0].at : Infinity;
    console.log(`[balcony-view] vanishes=${vanishes} warns=${tells.length} firstWarn=${firstWarn.toFixed(2)}s fallbackUses=${ph.inViewFallbackUses} maxSearchesInStep=${maxSearchesInStep} worstStepPhys=${worstStepPhys} appear0=${JSON.stringify(appearSpots[0]?.pos)}`);
    expect(vanishes, 'white vanished from lawn onto balcony').toBeGreaterThan(0);
    expect(tells.length, 'white warned on balcony').toBeGreaterThan(0);
    expect(firstWarn, 'first warning within 4.0 s').toBeLessThanOrEqual(4.0);
    expect(ph.inViewFallbackUses, 'used plain-sight fallback when ordinary search found nothing').toBeGreaterThan(0);
    expect(maxSearchesInStep, 'never two searches in one step').toBeLessThanOrEqual(1);
    for (const a of appearSpots) {
      expect(a.shown, `appear spot (${a.pos.x.toFixed(1)}, ${a.pos.y.toFixed(1)}, ${a.pos.z.toFixed(1)}) passes shownAt`).toBe(true);
      expect(a.inArena, `appear spot (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}) passes inArena`).toBe(true);
    }
    for (const t of tells) {
      expect(t.duration, 'warning keeps full appearTell duration').toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-3);
    }
  });

  it('2. open-ground control: inViewFallbackUses === 0 and exact same first appear spot as without the cure (acts off vs acts on)', () => {
    const runOpen = (withActs: boolean) => {
      const level = openGroundActsLevel(withActs);
      const playerPos = at(0, 0, 0);
      const sp = bladeSpawn(91, at(0, 0, 6), Math.PI, { class: 'phantom', groupId: 920 });
      const w = arena([sp], playerPos, { level });
      const b = new Battles(level);
      const ph = w.enemies[0] as PhantomActor;
      if (withActs) {
        const bat = battleOf(level, 920)!;
        setActiveActGround(w.sim.physics, 920, (bat as GardenBattleV2).acts![0].ground!);
        setArrivedInAct(w.sim.physics, 920, new Set([91]));
      }
      ph.notice(w.ctx(), playerPos, 'group');
      let firstAppear: { x: number; y: number; z: number } | null = null;
      w.sim.events.on('teleport', (e) => {
        if (e.actorId === 91 && e.phase === 'appear' && !firstAppear) firstAppear = { ...e.to };
      });
      for (let k = 1; k <= Math.round(5 / FIXED_DT) && !firstAppear; k++) {
        Object.assign(w.player.pos, playerPos);
        const inp = w.input([], []);
        inp.aspect = 16 / 9;
        inp.fovY = Math.PI / 3;
        inp.cameraYaw = 0;
        inp.cameraPos = { x: 0, y: 2.2, z: -4.2 };
        inp.aimDir = { x: 0, y: -0.1, z: 1 };
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());
      }
      return { firstAppear, fallbackUses: ph.inViewFallbackUses };
    };
    const withoutActs = runOpen(false);
    const withActs = runOpen(true);
    console.log(`[balcony-view] open ground: fallbackUses=${withActs.fallbackUses} firstAppear=${JSON.stringify(withActs.firstAppear)}`);
    expect(withActs.fallbackUses, 'open ground never triggers plain-sight fallback').toBe(0);
    expect(withActs.firstAppear, 'open ground still appears').not.toBeNull();
    expect(withActs.firstAppear, 'exact same first appear spot as without the cure').toEqual(withoutActs.firstAppear);
  });
});
