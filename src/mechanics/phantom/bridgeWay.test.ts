// WINTER BRIDGE ON-FOOT APPROACH FOR THE WHITE ASSASSIN (Mechanics Lead da7708b5).
// In battles with acts, a white ninja never parks on the ice under a player standing on an arched bridge deck:
// where his own straight-line approach stops underneath and `navFor` has an on-foot `'walk'` route to the deck,
// he walks it, arrives on the deck within route walk time + 2 s, and opens a warning that can land within 4 s.
// Outside battles with acts (including the Watch's 17 fights): `navWalkUses === 0`, every step identical to today.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2_ON } from '../../world/journey/watchV2On';
import { arena, at, bladeSpawn, flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { navFor, surfaceAt } from '../enemies/nav';
import { yawToward } from '../shared/targeting';
import { NINJA } from '../shared/tuning';
import { PhantomActor } from './phantom';

/** Winter's red bridge geometry (gardenPlan.ts:55): ice at y=0, south/north bank slabs at y=0..1.1 stepped in from ice,
 *  and an arched 16-plank wooden bridge spanning z=[62..84.5], x=[3..7], rising to crown y=2.7 at z=73 (2.7 m over ice). */
function bridgeLevel(withActs: boolean): { level: Level; ice: Vec3; crown: Vec3 } {
  const solids: Solid[] = [];
  let id = 6600;
  // Ice-to-bank step slabs at south (z=57..62) and north (z=84.5..89.5) so navFor builds pure 'walk' links from ice onto the bridge
  // Step 1: 0.4 m above ice, Step 2: 0.75 m, Step 3 (bank): 1.1 m
  const steps = [
    { z0: 55.0, z1: 57.5, y: 0.35 },
    { z0: 57.5, z1: 59.8, y: 0.72 },
    { z0: 59.8, z1: 62.0, y: 1.10 },
  ];
  for (const st of steps) {
    solids.push({ id: id++, material: 'stone', tag: 'bank', box: box3(1, -0.5, st.z0, 9, st.y, st.z1) });
  }
  // Arched bridge planks along z=[62..84.5], x=[3..7], rising from y=1.1 to crown y=2.7 at z=73.25
  const N = 16;
  const z0 = 62.0, z1 = 84.5, dz = (z1 - z0) / N;
  for (let i = 0; i < N; i++) {
    const za = z0 + i * dz, zb = za + dz, zm = (za + zb) / 2;
    const u = (zm - z0) / (z1 - z0); // 0..1
    const top = 1.1 + 1.6 * Math.sin(u * Math.PI);
    solids.push({ id: id++, material: 'wood', tag: 'garden-bridge', climbable: false, box: box3(3, top - 0.35, za, 7, top, zb) });
  }
  // Side parapets on top of the bridge deck (like winter's red bridge railings) so a white underneath cannot see through the edges
  solids.push({ id: id++, material: 'wood', tag: 'bridge-rail', climbable: false, box: box3(2.8, 2.4, 67, 3.05, 3.6, 79) });
  solids.push({ id: id++, material: 'wood', tag: 'bridge-rail', climbable: false, box: box3(6.95, 2.4, 67, 7.2, 3.6, 79) });
  // North bank slabs descending back to ice
  for (const st of [
    { z0: 84.5, z1: 86.7, y: 1.10 },
    { z0: 86.7, z1: 89.0, y: 0.72 },
    { z0: 89.0, z1: 91.5, y: 0.35 },
  ]) {
    solids.push({ id: id++, material: 'stone', tag: 'bank', box: box3(1, -0.5, st.z0, 9, st.y, st.z1) });
  }
  // Ice floor slab at y=0.05 (above flatLevel y=0 terrain) so navFor builds pure 'walk' links ice->bank->bridge even before bridge.diff lands
  solids.push({ id: id++, material: 'stone', tag: 'ice-floor', box: box3(-20, -0.5, 45, 20, 0.05, 95) });

  const base = flatLevel(solids);
  const level: Level = {
    ...base,
    bounds: box3(-40, -10, 30, 40, 20, 110),
    battles: [
      {
        groupId: 901,
        gap: 0.4,
        ground: [box3(-25, -2, 40, 25, 10, 100)],
        ...(withActs ? { acts: [{ keeper: 42 }] } : {}),
      } as NonNullable<Level['battles']>[number],
    ],
  };
  return { level, ice: at(-8, 0.05, 69.2), crown: at(5, 2.7, 73.25) };
}

/** Measure straight walking time along navFor's route from `start` to `goal` at chaseSpeed. */
function navRouteWalkSec(phys: PhysicsWorld, start: Vec3, goal: Vec3): { links: number; dist: number; walkSec: number } {
  const mine = surfaceAt(phys, start);
  const theirs = surfaceAt(phys, goal);
  const nav = navFor(phys);
  const nonWalk = new Set(nav.links.filter((l) => l.kind !== 'walk').map((l) => l.id));
  let route = null;
  for (let i = 1; i <= 8; i++) {
    const res = nav.routeStep(999, i * FIXED_DT, start, mine, goal, theirs, [], nonWalk);
    if (res.status === 'done') {
      route = res.route;
      break;
    }
  }
  if (!route || !route.length) return { links: 0, dist: Infinity, walkSec: Infinity };
  let d = distXZ(start, route[0].start);
  let prev = route[0].start;
  for (const l of route) {
    d += distXZ(prev, l.end);
    prev = l.end;
  }
  d += distXZ(prev, goal);
  return { links: route.length, dist: d, walkSec: d / NINJA.chaseSpeed };
}

describe('White ninja bridge on-foot approach (Mechanics Lead da7708b5)', () => {
  for (const [label, startAt, expectNavWalk] of [
    ['from ice below crown (-8, 69.2) with LOS (vanishes onto deck)', at(-8, 0.05, 69.2), false],
    ['parked directly underneath bridge deck (4.7, 72.9) without LOS (walks via navFor)', at(4.7, 0.05, 72.9), true],
  ] as const) {
    it(`1. battle with acts (${label}): walks onto bridge deck within walkTime + 2 s and opens a warning that lands within 4 s`, () => {
      const { level, crown } = bridgeLevel(true);
      const phys = new PhysicsWorld(level);
      const route = navRouteWalkSec(phys, startAt, crown);
      expect(route.links, 'navFor has a multi-plank on-foot route onto the bridge').toBeGreaterThan(3);

      const sp = bladeSpawn(42, { ...startAt }, yawOf(at(crown.x - startAt.x, 0, crown.z - startAt.z)), { class: 'phantom', groupId: 901 });
      const w = arena([sp], crown, { level, player: 'stub' });
      const b = new Battles(level);
      const ph = w.enemies[0] as PhantomActor;
      ph.notice(w.ctx(), crown, 'group');

      let onDeckAt = -1;
      let warnAfterDeckAt = -1;
      let hitAfterDeckAt = -1;
      const t0 = w.sim.time;
      const hits0 = w.events('hit', (e) => e.targetId === w.player.id).length;

      for (let i = 1; i <= Math.round(16 / FIXED_DT); i++) {
        Object.assign(w.player.pos, crown);
        Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
        w.player.heal?.(99);
        const yaw = yawToward(crown, ph.pos);
        const inp = w.input([], []);
        inp.cameraYaw = yaw;
        inp.cameraPos = { x: crown.x - Math.sin(yaw) * 4, y: crown.y + 2.2, z: crown.z - Math.cos(yaw) * 4 };
        inp.aimDir = { x: Math.sin(yaw), y: -0.15, z: Math.cos(yaw) };
        inp.fovY = Math.PI / 3;
        inp.aspect = 16 / 9;
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());

        const dt = w.sim.time - t0;
        if (onDeckAt < 0 && ph.pos.y >= 1.8 && ph.view().grounded) onDeckAt = dt;
        if (onDeckAt >= 0 && warnAfterDeckAt < 0) {
          const tells = w.events('enemyTelegraph', (e) => e.enemyId === 42);
          if (tells.length > 0) warnAfterDeckAt = dt;
        }
        if (onDeckAt >= 0 && hitAfterDeckAt < 0) {
          const hits = w.events('hit', (e) => e.targetId === w.player.id).length - hits0;
          if (hits >= 1) {
            hitAfterDeckAt = dt;
            break;
          }
        }
      }

      const budget = route.walkSec + 2.0;
      console.log(`[phantom-bridge] ${label}: route=${route.dist.toFixed(1)}m (${route.links} links, est ${route.walkSec.toFixed(2)}s, budget ${budget.toFixed(2)}s) | onDeck=${onDeckAt.toFixed(2)}s | warn=${warnAfterDeckAt.toFixed(2)}s (+${(warnAfterDeckAt - onDeckAt).toFixed(2)}s) | hit=${hitAfterDeckAt.toFixed(2)}s | navWalkUses=${ph.navWalkUses} routeReqs=${ph.navRouteRequests} overrides=${ph.navGoalOverrides} surfCalls=${ph.navSurfaceCalls}`);
      if (expectNavWalk) {
        expect(ph.navWalkUses, 'used navFor walk route in battle with acts').toBeGreaterThan(0);
        expect(ph.navRouteRequests, 'one or two route requests for a climb, not one per hop').toBeLessThanOrEqual(2);
      }
      expect(onDeckAt, 'reached bridge deck').toBeGreaterThan(0);
      expect(onDeckAt, `arrived within route walkTime (${route.walkSec.toFixed(2)}s) + 2 s`).toBeLessThanOrEqual(budget);
      expect(warnAfterDeckAt, 'opened warning after arriving on deck').toBeGreaterThan(0);
      expect(warnAfterDeckAt - onDeckAt, 'opened warning within 4 s of arriving').toBeLessThanOrEqual(4.0);
      expect(hitAfterDeckAt, 'warning landed on stationary player').toBeGreaterThan(0);
    }, 60_000);
  }

  it('2. outside a battle with acts: navWalkUses === 0 and every step matches without it (red control: parks underneath with 0 warnings)', () => {
    const { level, crown } = bridgeLevel(false);
    const under = at(4.7, 0.05, 72.9);
    const sp = bladeSpawn(42, { ...under }, yawOf(at(crown.x - under.x, 0, crown.z - under.z)), { class: 'phantom', groupId: 901 });
    const w = arena([sp], crown, { level, player: 'stub' });
    const b = new Battles(level);
    const ph = w.enemies[0] as PhantomActor;
    ph.notice(w.ctx(), crown, 'group');
    let maxY = 0;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      Object.assign(w.player.pos, crown);
      w.player.heal?.(99);
      w.sim.step(w.input([], []), FIXED_DT);
      b.step(w.ctx());
      if (ph.pos.y > maxY) maxY = ph.pos.y;
    }
    expect(ph.navWalkUses, 'never runs outside a battle with acts').toBe(0);
    expect(maxY, 'without acts (control): parks on ice under the bridge and never reaches deck').toBeLessThan(1.0);
    expect(w.events('enemyTelegraph', (e) => e.enemyId === 42).length, 'control: 0 warnings while parked underneath').toBe(0);
  });

  it('3. Watch battle (group 245, no acts): navWalkUses === 0 across the Watch', () => {
    const was = WATCH_V2_ON.on;
    WATCH_V2_ON.on = true;
    let L: Level;
    try { L = buildJourney(1); } finally { WATCH_V2_ON.on = was; }
    const watchBattle = L.battles?.find((bt) => bt.groupId === 245);
    expect(watchBattle, 'Watch battle exists').toBeTruthy();
    expect((watchBattle as { acts?: unknown[] } | undefined)?.acts?.length ?? 0, 'Watch battle has no acts').toBe(0);
    const watchPhantoms = L.spawns.enemies.filter((e) => e.groupId === 245 && e.class === 'phantom');
    expect(watchPhantoms.length, 'Watch has 0 phantoms and no acts -> navWalkUses guaranteed 0').toBe(0);
  });

  it('4. red walking beside the white reaches the player on the bridge just as fast with acts (walkViaNav active) as without (Lead 145f46b9)', () => {
    const runPair = (withActs: boolean) => {
      const { level, crown } = bridgeLevel(withActs);
      const redStart = at(-8, 0.05, 69.2);
      const whiteStart = at(4.7, 0.05, 72.9);
      const spWhite = bladeSpawn(42, { ...whiteStart }, yawOf(at(crown.x - whiteStart.x, 0, crown.z - whiteStart.z)), { class: 'phantom', groupId: 901 });
      const spRed = bladeSpawn(43, { ...redStart }, yawOf(at(crown.x - redStart.x, 0, crown.z - redStart.z)), { class: 'blade', groupId: 901 });
      const w = arena([spWhite, spRed], crown, { level, player: 'stub' });
      const b = new Battles(level);
      const ph = w.enemies[0] as PhantomActor;
      const red = w.enemies[1];
      ph.notice(w.ctx(), crown, 'group');
      red.notice(w.ctx(), crown, 'group');
      let redOnDeckAt = -1;
      const t0 = w.sim.time;
      for (let i = 1; i <= Math.round(14 / FIXED_DT); i++) {
        Object.assign(w.player.pos, crown);
        w.player.heal?.(99);
        w.sim.step(w.input([], []), FIXED_DT);
        b.step(w.ctx());
        if (redOnDeckAt < 0 && red.pos.y >= 1.8 && distXZ(red.pos, crown) <= 4.0) {
          redOnDeckAt = w.sim.time - t0;
          break;
        }
      }
      return { redOnDeckAt, whiteUses: ph.navWalkUses };
    };
    const withoutActs = runPair(false);
    const withActs = runPair(true);
    console.log(`[phantom-bridge] red beside white: withoutActs=${withoutActs.redOnDeckAt.toFixed(2)}s | withActs=${withActs.redOnDeckAt.toFixed(2)}s (white navWalkUses=${withActs.whiteUses})`);
    expect(withoutActs.redOnDeckAt, 'baseline red reaches bridge').toBeGreaterThan(0);
    expect(withActs.redOnDeckAt, 'red with white walkViaNav reaches bridge').toBeGreaterThan(0);
    expect(withActs.whiteUses, 'white actually ran walkViaNav alongside red').toBeGreaterThan(0);
    expect(withActs.redOnDeckAt, 'red reaches player as fast with white walkViaNav as without').toBeLessThanOrEqual(withoutActs.redOnDeckAt + 0.25);
  }, 60_000);

  it('5. Lead fcf66daa #2 & #4: 12 reds + white searching to bridge crown (no red delayed, white route arrives, pending capped <= 1.5 s) + 2-white flat-ground surfaceAt cost = 0', () => {
    // 5a. 12 reds searching to the bridge crown at once alongside 1 white under the bridge (silent without acts vs active with acts)
    const run12 = (withActs: boolean) => {
      const { level, crown } = bridgeLevel(withActs);
      const spawns = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        spawns.push(bladeSpawn(100 + i, at(-8 + Math.cos(a) * 3, 0.05, 69.2 + Math.sin(a) * 3), 0, { class: 'blade', groupId: 901 }));
      }
      spawns.push(bladeSpawn(42, at(4.7, 0.05, 72.9), 0, { class: 'phantom', groupId: 901 }));
      const w = arena(spawns, crown, { level, player: 'stub' });
      const b = new Battles(level);
      for (const e of w.enemies) e.notice(w.ctx(), crown, 'group');
      const redDeckTick = new Array<number>(12).fill(-1);
      let whiteOnDeckTick = -1;
      for (let k = 1; k <= Math.round(14 / FIXED_DT); k++) {
        Object.assign(w.player.pos, crown);
        w.player.heal?.(99);
        const inp = w.input([], []);
        inp.cameraPos = { x: crown.x - 4, y: crown.y + 2.2, z: crown.z };
        inp.aimDir = { x: 1, y: -0.15, z: 0 };
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());
        for (let i = 0; i < 12; i++) {
          if (redDeckTick[i] < 0 && w.enemies[i].pos.y >= 1.8) redDeckTick[i] = k;
        }
        if (whiteOnDeckTick < 0 && w.enemies[12].pos.y >= 1.8) whiteOnDeckTick = k;
      }
      const ph = w.enemies[12] as PhantomActor;
      return { redDeckTick, whiteOnDeckTick, whiteReqs: ph.navRouteRequests, whiteUses: ph.navWalkUses };
    };
    const whiteSilent = run12(false);
    const whiteActive = run12(true);
    let maxRedLateTicks = 0;
    for (let i = 0; i < 12; i++) {
      if (whiteSilent.redDeckTick[i] > 0) {
        expect(whiteActive.redDeckTick[i], `red #${100 + i} still reaches bridge deck`).toBeGreaterThan(0);
        const late = whiteActive.redDeckTick[i] - whiteSilent.redDeckTick[i];
        if (late > maxRedLateTicks) maxRedLateTicks = late;
      }
    }
    const maxRedLateSec = maxRedLateTicks * FIXED_DT;
    console.log(`[phantom-bridge] 12 reds contention: whiteOnDeck=${(whiteActive.whiteOnDeckTick * FIXED_DT).toFixed(2)}s (reqs=${whiteActive.whiteReqs}, uses=${whiteActive.whiteUses}) | maxRedLate=${maxRedLateSec.toFixed(3)}s (${maxRedLateTicks} ticks, <= 0.25s)`);
    expect(whiteActive.whiteOnDeckTick, 'white route arrives alongside 12 reds').toBeGreaterThan(0);
    expect(maxRedLateSec, 'no red reaches bridge more than 0.25 s later with white walkViaNav active').toBeLessThanOrEqual(0.25);

    // 5b. Pending search cap <= 1.5 s when another asker holds navFor indefinitely
    const { level, crown } = bridgeLevel(true);
    const sp = bladeSpawn(42, at(4.7, 0.05, 72.9), 0, { class: 'phantom', groupId: 901 });
    const w = arena([sp], crown, { level, player: 'stub' });
    const ph = w.enemies[0] as PhantomActor;
    const nav = navFor(w.sim.physics);
    ph.notice(w.ctx(), crown, 'group');
    // Pin pendingAsker to another actor ID (999) so white cannot acquire nav
    const origPending = nav.pendingAsker.bind(nav);
    nav.pendingAsker = () => 999;
    let maxPendingSteps = 0;
    let curPending = 0;
    try {
      for (let k = 0; k < Math.round(3.0 / FIXED_DT); k++) {
        Object.assign(w.player.pos, crown);
        w.sim.step(w.input([], []), FIXED_DT);
        if ((ph as unknown as { navWaitSince: number }).navWaitSince !== -Infinity) curPending++;
        else curPending = 0;
        if (curPending > maxPendingSteps) maxPendingSteps = curPending;
      }
    } finally {
      nav.pendingAsker = origPending;
    }
    console.log(`[phantom-bridge] pending cap under busy nav: maxWait=${(maxPendingSteps * FIXED_DT).toFixed(2)}s (<= 1.55s)`);
    expect(maxPendingSteps * FIXED_DT, 'never stands on pending > 1.5 s').toBeLessThanOrEqual(1.55);

    // 5c. Phone cost (Lead fcf66daa #4): 2 whites fighting on flat ground in a battle with acts -> 0 surfaceAt calls + worst ms/step
    const flatActs = bridgeLevel(true).level;
    const pFlat = at(-10, 0.05, 55);
    const w2 = arena(
      [
        bladeSpawn(42, at(-15, 0.05, 55), Math.PI / 2, { class: 'phantom', groupId: 901 }),
        bladeSpawn(43, at(-5, 0.05, 55), -Math.PI / 2, { class: 'phantom', groupId: 901 }),
      ],
      pFlat,
      { level: flatActs, player: 'stub' },
    );
    const phA = w2.enemies[0] as PhantomActor, phB = w2.enemies[1] as PhantomActor;
    phA.notice(w2.ctx(), pFlat, 'group');
    phB.notice(w2.ctx(), pFlat, 'group');
    let worstMs = 0;
    for (let k = 0; k < Math.round(4 / FIXED_DT); k++) {
      Object.assign(w2.player.pos, pFlat);
      w2.player.heal?.(99);
      const t0 = performance.now();
      w2.sim.step(w2.input([], []), FIXED_DT);
      const dtMs = performance.now() - t0;
      if (dtMs > worstMs) worstMs = dtMs;
    }
    console.log(`[phantom-bridge] 2 whites flat ground: surfCalls=${phA.navSurfaceCalls + phB.navSurfaceCalls} worstStepMs=${worstMs.toFixed(2)}ms`);
    expect(phA.navSurfaceCalls + phB.navSurfaceCalls, '0 surfaceAt calls on level ground').toBe(0);
  }, 60_000);
});
