// Enemies v3 stage A — pursuit through the parkour space (plan §4). Tests may import src/world (production code never).
import { describe, expect, it } from 'vitest';
import type { Actor, Level, Solid, ZoneKind } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { makeTestLevel } from '../../core/testLevel';
import { thawLevel } from '../shared/testing/frozenLevel';
import { HERON_GATE } from './fixtures/heronGate';
import { TERRACES } from './fixtures/terraces';
import { VILLAGE_ROOFS } from './fixtures/villageRoofs';
import { deliverHit, makeHit } from '../shared/damage';
import { passesThroughBodies } from '../shared/separation';
import { NINJA } from '../shared/tuning';
import { NinjaActor, Squad, squadFor } from './index';
import { GROUND, kickSweep, navFor, prepareNav, PURSUIT, surfaceAt } from './nav';
import { hazardAt } from './steer';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

const HAZ: ZoneKind[] = ['deepWater', 'killVolume'];
const LOG = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.PURSUIT_LOG === '1';
type W = ReturnType<typeof setup> | ReturnType<typeof setupReal>;

const MANOEUVRES = ['climbJump', 'climb', 'hang', 'mantle', 'hop', 'dropOut', 'kick'];
/** A pursuer pose is validated against bodies before and during the move; a walker may close one step (≤ 0.08 m) before
 *  its own separation resolves it (update order). Two walkers: the shared soft separation (≤ 0.15 m transient). */
const MANOEUVRE_TOL = 0.08;
const WALK_TOL = 0.15;
/**
 * SAFETY, every tick: no ninja inside a solid or a hazard zone; no pursuer in a manoeuvre (hop / climb / hang / mantle /
 * drop-out: kinematic, validated against bodies) inside a living body (cylinders, MANOEUVRE_TOL); walking ninjas rely
 * on the shared body separation (soft between squad-mates: WALK_TOL).
 */
function assertSafe(w: W): void {
  const phys = w.sim.physics;
  const actors: Actor[] = w.sim.actors.filter((a) => a.alive());
  for (const n of w.ninjas) {
    if (!n.alive()) continue;
    const b = n.bounds();
    expect(phys.isFree(b), `ninja ${n.id} inside a solid at ${JSON.stringify(n.pos)} (${n.debug().action})`).toBe(true);
    for (const k of HAZ) expect(phys.inZone(b, k), `ninja ${n.id} in ${k}`).toBe(false);
    // bodies are cylinders (radius 0.35): centre distance ≥ 0.7 − tolerance while they overlap vertically
    for (const o of actors) {
      // bodies overlapping by less than 0.3 m of height only graze (one stands on a crate beside the other)
      if (o === n || passesThroughBodies(o) || Math.abs(o.pos.y - n.pos.y) >= 1.7 - 0.3) continue;
      const other = o instanceof NinjaActor ? o.debug().action : 'player';
      const tol = MANOEUVRES.includes(n.debug().action) || MANOEUVRES.includes(other) ? MANOEUVRE_TOL : WALK_TOL;
      expect(distXZ(o.pos, n.pos), `ninja ${n.id} (${n.debug().action}) inside actor ${o.id} (${other}) at ${JSON.stringify(n.pos)}`).toBeGreaterThanOrEqual(0.7 - tol);
    }
  }
}

interface ChaseResult {
  first: number;
  second: number;
  throws: number;
  arrivals: { id: number; t: number; pos: Vec3 }[];
}
/** A squad alerted on the player's position; first / second time a ninja STANDS on the player's surface. */
function chase(w: W, seconds: number, input: (t: number) => ReturnType<typeof emptyInput> = () => emptyInput()): ChaseResult {
  w.run(0.05);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  const t0 = w.sim.time;
  const target = surfaceAt(w.sim.physics, w.player.pos);
  const arrivals: ChaseResult['arrivals'] = [];
  w.run(seconds, () => input(w.sim.time - t0), () => {
    w.player.health.invuln = 5;
    assertSafe(w);
    for (const n of w.ninjas)
      if (!arrivals.some((a) => a.id === n.id) && n.alive() && n.view().grounded && surfaceAt(w.sim.physics, n.pos) === target && Math.abs(n.pos.y - w.player.pos.y) < 0.4)
        arrivals.push({ id: n.id, t: w.sim.time - t0, pos: { ...n.pos } });
  });
  const r = { first: arrivals[0]?.t ?? -1, second: arrivals[1]?.t ?? -1, throws: w.events('throw', (p) => w.ninjas.some((n) => n.id === p.ownerId)).length, arrivals };
  if (LOG) console.log(`[pursuit] ${expect.getState().currentTestName} → first ${r.first.toFixed(2)} s, second ${r.second.toFixed(2)} s, throws ${r.throws}`);
  return r;
}
const squad4 = (c: Vec3, g = 50) => [at(-1.2, 0, -1.2), at(1.2, 0, -1.2), at(-1.2, 0, 1.2), at(1.2, 0, 1.2)].map((o, i) => spawn(970 + i, at(c.x + o.x, 0, c.z + o.z), 0, { groupId: g }));

// FROZEN pieces of the former river valley (seed 1), cut with shared/testing/frozenLevel (same terrain grid: physics
// inside each piece is bit-identical to the valley's) — the routes and pins below are unchanged by the move
const village = (): Level => thawLevel(VILLAGE_ROOFS);
const heronGate = (): Level => thawLevel(HERON_GATE);
const terraces = (): Level => thawLevel(TERRACES);

// --------------------------------------------------------------------------------------------- 1. village roof
describe('1 — village roof (river valley, seed 1)', () => {
  // (a frozen piece: fixtures/villageRoofs)
  // house 1000: plaster x −75…−67 z −246…−240 (3.6 m), roof slab x −75.6…−65.2 z −246.6…−239.4, top y 4.5
  const roofP = at(-70, 4.5, -243);
  const starts: [string, Vec3][] = [
    ['S, 12 m', at(-70, 0, -255)],
    ['E, 12 m (street)', at(-58, 0, -243)],
    ['W, 12 m', at(-82, 0, -243)],
    ['N, 10 m (street between the rows; the next house beside the line)', at(-62, 0, -237.5)],
  ];
  for (const [name, c] of starts)
    it(`${name}: first ninja on the roof ≤ 8 s, second ≤ 14 s; no unsafe pose`, () => {
      const lvl = village();
      const w = setup(squad4(c), roofP, lvl);
      const r = chase(w, 14);
      expect(surfaceAt(w.sim.physics, w.player.pos)).not.toBe(GROUND);
      expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
      expect(r.first).toBeLessThanOrEqual(8);
      expect(r.second, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
      expect(r.second).toBeLessThanOrEqual(14);
    });
});

// --------------------------------------------------------------------------------------------- 2. fort wall tops
describe('2 — fort wall tops (8 m, climbable)', () => {
  const run = (lvl: Level, playerAt: Vec3, c: Vec3) => {
    const w = setup(squad4(c), playerAt, lvl);
    const r = chase(w, 16);
    return r;
  };
  // Heron Gate (valley fort 1): south wall-walk x 98…119.75, z 88…89.5, top 28 (ground 19.4)
  const heron: [string, Vec3][] = [
    ['outside S', at(108, 0, 78)],
    ['outside SW', at(100, 0, 79)],
    ['outside SE', at(116, 0, 79)],
    ['inside the fort', at(108, 0, 100)],
  ];
  for (const [name, c] of heron)
    it(`Heron Gate wall-walk, ${name}: first on top ≤ 10 s, second ≤ 16 s, by different columns`, () => {
      const r = run(heronGate(), at(108, 28, 88.75), c);
      expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
      expect(r.first).toBeLessThanOrEqual(10);
      expect(r.second, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
      expect(r.second).toBeLessThanOrEqual(16);
      expect(distXZ(r.arrivals[0].pos, r.arrivals[1].pos)).toBeGreaterThan(0.7);
    });
  // test range fort: south wall x 3…20, z 150…151.5, top 8
  const tf: [string, Vec3][] = [
    ['outside S', at(10, 0, 140)],
    ['outside SE', at(17, 0, 141)],
    ['outside SW', at(5, 0, 141)],
    ['inside', at(10, 0, 160)],
  ];
  for (const [name, c] of tf)
    it(`test-range fort wall, ${name}: first on top ≤ 10 s, second ≤ 16 s, by different columns`, () => {
      const r = run(makeTestLevel(), at(12, 8, 150.75), c);
      expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
      expect(r.first).toBeLessThanOrEqual(10);
      expect(r.second).toBeGreaterThan(0);
      expect(r.second).toBeLessThanOrEqual(16);
      expect(distXZ(r.arrivals[0].pos, r.arrivals[1].pos)).toBeGreaterThan(0.7);
    });
});

// --------------------------------------------------------------------------------------------- 3. crates and blocks
describe('3 — crate stack and a plain block', () => {
  it('the test-range crate stack at (10, 28) (3 m + 2 m, climbable): reached ≤ 6 s', () => {
    // the top is 2 × 2 m: a player in its middle leaves no room for another body, so he stands at one corner
    const w = setup(squad4(at(10, 0, 20)), at(10.55, 5, 28.55));
    const r = chase(w, 6);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
    expect(r.first).toBeLessThanOrEqual(6);
  });
  it('a non-climbable 3.2 m block with a free top: reached ≤ 6 s (ledge grab)', () => {
    const w = setup(squad4(at(0, 0, -8)), at(0, 3.2, 0), flatLevel([solid(box3(-2, 0, -2, 2, 3.2, 2), 'plaster')]));
    const r = chase(w, 6);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
    expect(r.first).toBeLessThanOrEqual(6);
  });
});

// --------------------------------------------------------------------------------------------- 4. chains, unreachable
describe('4 — chains and an unreachable perch', () => {
  it('crate → wall top → roof (three links: hop, ledge, ledge) is planned and reached', () => {
    const lvl = flatLevel([
      solid(box3(-0.6, 0, -6.2, 0.6, 1.5, -5), 'wood'), // 1.5 m crate
      solid(box3(-3, 0, -5, 3, 4, -3), 'stone'), // 4 m wall (from the crate: 2.5 m)
      solid(box3(-3, 0, -3, 3, 7.5, 3), 'plaster'), // 7.5 m house (from the wall top: 3.5 m), plain
    ]);
    const w = setup(squad4(at(0, 0, -14)), at(0, 7.5, 0), lvl);
    const nav = navFor(w.sim.physics);
    const route = nav.route(at(0, 0, -14), GROUND, w.player.pos, surfaceAt(w.sim.physics, w.player.pos));
    expect(route).not.toBeNull();
    expect(route!.map((l) => l.kind).filter((k) => k !== 'walk').length).toBeGreaterThanOrEqual(2);
    const r = chase(w, 14);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
  });
  it('a 9 m plain tower: no route — no token, no hop, no jitter; the squad throws', () => {
    // the player stands at the near edge of the top (in the middle of a 4 m top nobody below could see him); the squad
    // starts far enough out to see him up there
    const w = setup(squad4(at(0, 0, -19)), at(0, 9, -1.5), flatLevel([solid(box3(-2, 0, -2, 2, 9, 2), 'plaster')]));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 50);
    w.run(12, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      expect(sq.climbers.size).toBe(0);
    });
    expect(w.events('jump', (p) => w.ninjas.some((n) => n.id === p.id)).length).toBe(0);
    expect(w.events('throw', (p) => w.ninjas.some((n) => n.id === p.ownerId)).length).toBeGreaterThan(0);
  });
});

// --------------------------------------------------------------------------------------------- 5. fairness
/** A house like the village's: 3.6 m plain wall under a 0.5 m slab overhanging 0.6 m, roof top 4.1. */
const house = (): Solid[] => [solid(box3(-4, 0, -3, 4, 3.6, 3), 'plaster'), { ...solid(box3(-4.6, 3.6, -3.6, 4.6, 4.1, 3.6), 'roof'), tag: 'roof' }];
describe('5 — fairness', () => {
  const untilAction = (w: W, n: NinjaActor, acts: string[], max = 900) => {
    for (let i = 0; i < max && !acts.includes(n.debug().action); i++) {
      w.player.health.invuln = 5;
      w.step();
    }
    return acts.includes(n.debug().action);
  };
  const knock = (how: 'swipe' | 'shuriken') => {
    const w = setup([spawn(900, at(0, 0, -10), 0)], at(0, 4.1, 0), flatLevel(house()));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    expect(untilAction(w, n, ['hang', 'mantle', 'climb'])).toBe(true);
    const at0 = w.sim.time;
    // the player strikes from the eave right above it (a real blow carries knockback)
    w.player.pos.x = n.pos.x;
    w.player.pos.z = -3.6 + 0.36;
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: how, damage: 1, knockback: 3 }));
    expect(n.debug().action).toBe('fall');
    expect(n.debug().holdsClimb).toBe(false);
    let stagger = 0;
    let retry = -1;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      if (n.debug().action === 'stagger') stagger++;
      if (retry < 0 && (n.debug().action === 'climbJump' || n.debug().action === 'hop')) retry = w.sim.time - at0;
    });
    expect(Math.abs(stagger - Math.round(PURSUIT.knockStagger * 60))).toBeLessThanOrEqual(1);
    expect(squadFor(w.sim.physics, 1).climbers.has(n.id) && n.debug().action === 'fall').toBe(false);
    expect(retry).toBeGreaterThanOrEqual(PURSUIT.retryCooldown - 1e-6); // may try again only after the cooldown
  };
  it('knocked off a hang / mantle by a swipe: falls, staggers 0.6 s on landing, token free, retries after the cooldown', () => knock('swipe'));
  it('knocked off by a shuriken: the same', () => knock('shuriken'));
  it('a dodge roll along the roof edge through a hanging ninja\'s hands kicks it off without damage', () => {
    const w = setup([spawn(900, at(0, 0, -10), 0)], at(0, 4.1, 0), flatLevel(house()));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    expect(untilAction(w, n, ['hang'])).toBe(true);
    // the player, on the roof, rolls along the eave through the ninja's hands (its feet hang ≈ 2 m up: a roll on the
    // ground passes beneath)
    const p = w.player;
    p.pos.x = n.pos.x - 1.6;
    p.pos.y = 4.1;
    p.pos.z = -3.6 + 0.36;
    const hp = n.health.hp;
    let kicked = false;
    for (let i = 0; i < 30 && !kicked; i++) {
      w.step(scriptedInput(['left'], i === 0 ? ['dodge'] : [], [], 0)); // camera yaw 0: 'left' is +x
      if (n.debug().action === 'fall') kicked = true;
    }
    expect(kicked).toBe(true);
    expect(n.health.hp).toBe(hp);
    expect(n.debug().holdsClimb).toBe(false);
  });
  it('footing 0.6 s after arriving; no telegraph on the surface until 0.8 s after the first arrival; every hit follows a full telegraph', () => {
    const w = setup(squad4(at(0, 0, -10)), at(0, 4.1, 1), flatLevel(house()));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const roof = surfaceAt(w.sim.physics, w.player.pos);
    const sq = squadFor(w.sim.physics, 50);
    const arrived = new Map<number, number>();
    const tells = new Map<number, number>(); // ninja → frames of its current 'slash' tell
    w.run(14, emptyInput(), () => {
      assertSafe(w);
      // (once the player has died the encounter is over: blades stand down — E-RESUME — and a later one is a new episode)
      if (w.events('playerDied').length) return;
      const t = w.sim.time;
      for (const n of w.ninjas) {
        if (!n.alive()) continue;
        const d = n.debug();
        // arrival measured PHYSICALLY (grounded on the roof), never from the footing timer under test
        if (!arrived.has(n.id) && n.view().grounded && surfaceAt(w.sim.physics, n.pos) === roof && Math.abs(n.pos.y - w.player.pos.y) < 0.4) arrived.set(n.id, t);
        const a = arrived.get(n.id);
        if (a !== undefined && t - a < PURSUIT.footing - 1e-6) expect(d.action === 'windup' || d.action === 'throwWindup').toBe(false);
        if (n.view().telegraph && surfaceAt(w.sim.physics, n.pos) === roof) {
          const first = sq.surfaceArrival.get(roof);
          expect(first).toBeDefined();
          expect(t - first! >= PURSUIT.surfaceDelay - 1e-6 || n.view().telegraph === 'throw').toBe(true);
        }
        tells.set(n.id, n.view().telegraph === 'slash' ? (tells.get(n.id) ?? 0) + 1 : n.debug().action === 'strike' ? (tells.get(n.id) ?? 0) : 0);
      }
      for (const h of w.events('hit', (p) => p.targetId === w.player.id).filter((e) => e.time > t - 1 / 60 - 1e-9 && e.time <= t + 1e-9))
        if (h.p.kind === 'enemySlash') expect(tells.get(h.p.attackerId as number) ?? 0).toBeGreaterThanOrEqual(Math.round(NINJA.slashTelegraph * 60) - 1);
    });
    expect(arrived.size).toBeGreaterThanOrEqual(1);
  });
});

// --------------------------------------------------------------------------------------------- 6. safety
describe('6 — safety', () => {
  it('no drop link of the village / Heron Gate / terrace pieces ends in water or a hazard; every link end is standable', () => {
    let drops = 0;
    for (const lvl of [village(), heronGate(), terraces()]) {
      const phys = new PhysicsWorld(lvl);
      const nav = navFor(phys);
      for (const l of nav.links) {
        if (l.kind !== 'drop') continue;
        drops++;
        expect(phys.waterAt(l.end.x, l.end.z)).toBeNull();
        expect(hazardAt(phys, l.end)).toBe(false);
      }
    }
    expect(drops).toBeGreaterThan(50);
  });
  it('the player drops off the roof: the pursuers follow him down (drop links) within 5 s, safely', () => {
    const w = setup(squad4(at(0, 0, -10)), at(0, 4.1, 0), flatLevel(house()));
    const r = chase(w, 12);
    expect(r.first).toBeGreaterThan(0);
    // the player walks off the roof (+z) in full view and lands on the ground
    const t0 = w.sim.time;
    let down = -1;
    w.run(5, () => scriptedInput(w.sim.time - t0 < 1.2 ? ['forward'] : [], [], [], 0), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      if (down < 0 && r.arrivals.some((a) => { const n = w.ninjas.find((m) => m.id === a.id)!; return n.view().grounded && surfaceAt(w.sim.physics, n.pos) === GROUND; })) down = w.sim.time - t0;
    });
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThanOrEqual(5);
  });
});

// --------------------------------------------------------------------------------------------- kick-up (wall kicks)
describe('kickUp — zig-zag wall kicks up an alley (two facing plain walls 2.5–4 m apart, top ≤ 6.5 m)', () => {
  /** House A (top 5.5 m, plain) with its −z face across an alley of `gap` m from wall B (6 m, plain). */
  const alley = (gap: number | null) => {
    const solids = [solid(box3(-4, 0, 0, 4, 5.5, 6), 'plaster')];
    if (gap !== null) solids.push(solid(box3(-4, 0, -gap - 6, 4, 6, -gap), 'plaster'));
    return flatLevel(solids);
  };
  it('a 3 m alley: the nav has kickUp links (≤ kickMax kicks, alternating walls) onto the 5.5 m top', () => {
    const phys = new PhysicsWorld(alley(3));
    const ks = navFor(phys).links.filter((l) => l.kind === 'kickUp');
    expect(ks.length).toBeGreaterThan(0);
    for (const l of ks) {
      expect(l.kicks!.length).toBeGreaterThanOrEqual(1);
      expect(l.kicks!.length).toBeLessThanOrEqual(PURSUIT.kickMax);
      for (let i = 1; i < l.kicks!.length; i++) expect(l.kicks![i].normal.z).toBe(-l.kicks![i - 1].normal.z);
    }
  });
  it('a squad in the alley kicks its way up to the player on the roof: the first jump is the tell, safe on every tick', () => {
    const w = setup(squad4(at(0, 0, -1.5)).map((sp, i) => ({ ...sp, pos: at(-2.4 + i * 1.6, 0, -1.5) })), at(0, 5.5, 2.5), alley(3));
    const r = chase(w, 12);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
    const kicker = r.arrivals[0].id;
    const jumps = w.events('jump', (p) => p.id === kicker);
    expect(jumps[0].p.kind).toBe('ground');
    expect(jumps.filter((e) => e.p.kind === 'wall').length).toBeGreaterThanOrEqual(1);
    expect(jumps.filter((e) => e.p.kind === 'wall').length).toBeLessThanOrEqual(PURSUIT.kickMax * 2);
  });
  it('no facing wall, or a 5 m-wide gap: no kickUp link, no route — no token, no hopping at the wall', () => {
    for (const lvl of [alley(null), alley(5)]) {
      const phys = new PhysicsWorld(lvl);
      expect(navFor(phys).links.filter((l) => l.kind === 'kickUp').length).toBe(0);
    }
    const w = setup(squad4(at(0, 0, -6)), at(0, 5.5, 2.5), alley(null));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 50);
    w.run(8, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      expect(sq.climbers.size).toBe(0);
    });
    expect(w.events('jump', (p) => w.ninjas.some((n) => n.id === p.id)).length).toBe(0);
  });
  it('a DROP ATTACK (heavy hit / shockwave) on a ninja mid-kick knocks it off: falls, staggers on landing, token free', () => {
    const w = setup([spawn(900, at(0, 0, -1.5), 0)], at(0, 5.5, 2.5), alley(3));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 600 && n.debug().action !== 'kick'; i++) {
      w.player.health.invuln = 5;
      w.step();
    }
    expect(n.debug().action).toBe('kick');
    w.run(0.1);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 8, knockback: 7 })); // the light shockwave
    expect(n.debug().action).toBe('fall');
    expect(squadFor(w.sim.physics, 1).climbers.has(n.id)).toBe(false);
    let staggered = 0;
    w.run(3, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      if (n.debug().action === 'stagger') staggered++;
    });
    expect(staggered).toBeGreaterThan(0);
  });
});

// --------------------------------------------------------------------------------------------- 9. real player
describe('9 — with the real player (createPlayer + createCombatKit)', () => {
  it('the player jumps onto the house roof (ledge grab); the squad follows; he drops off and is followed down within 5 s', () => {
    const w = setupReal(squad4(at(0, 0, -14)), at(0, 0, -4.6), flatLevel(house()), 0);
    w.run(0.2);
    // run at the eave and jump: the motor grabs the slab edge and mantles (air-only climb)
    let onRoof = false;
    for (let i = 0; i < 180 && !onRoof; i++) {
      w.step(scriptedInput(['forward', 'jump'], i % 20 === 0 ? ['jump'] : [], [], 0));
      onRoof = w.player.pos.y > 4.0 && surfaceAt(w.sim.physics, w.player.pos) !== GROUND;
    }
    expect(onRoof).toBe(true);
    // the squad sees him up there
    const r = chase(w, 12);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
    // he runs off the roof edge (+z) and drops down
    const t0 = w.sim.time;
    let followed = -1;
    w.run(6, () => scriptedInput(['forward'], [], [], 0), () => {
      assertSafe(w);
      if (followed < 0 && w.player.view().grounded && surfaceAt(w.sim.physics, w.player.pos) === GROUND) {
        const someoneDown = r.arrivals.some((a) => { const n = w.ninjas.find((m) => m.id === a.id)!; return n.alive() && n.view().grounded && surfaceAt(w.sim.physics, n.pos) === GROUND; });
        if (someoneDown) followed = w.sim.time - t0;
      }
    });
    expect(followed).toBeGreaterThan(0);
    expect(followed).toBeLessThanOrEqual(5 + 1.5); // the player's own drop takes ≈ 1 s of the window
  });
  it('the player climbs the test-range fort wall (jumping onto it); two pursuers follow onto the wall top', () => {
    const w = setupReal(squad4(at(10, 0, 138)), at(10, 0, 148.6), makeTestLevel(), 0);
    w.run(0.2);
    let up = false;
    for (let i = 0; i < 600 && !up; i++) {
      w.step(scriptedInput(['forward', 'jump'], i % 30 === 0 ? ['jump'] : [], [], 0));
      up = w.player.pos.y > 7.9 && w.player.view().grounded;
    }
    expect(up).toBe(true);
    const r = chase(w, 16);
    expect(r.first, JSON.stringify(r.arrivals)).toBeGreaterThan(0);
    expect(r.second).toBeGreaterThan(0);
  });
});

// --------------------------------------------------------------------------------------------- review fixes (c82ad7c)
const LOGR = LOG;
/** Physical first grounded occupancy of the player's surface per ninja, and every slash wind-up start on it (B15). */
function graceRun(w: W, seconds: number) {
  w.run(0.05);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  const phys = w.sim.physics;
  const target = surfaceAt(phys, w.player.pos);
  const onAtAlert = new Set(w.ninjas.filter((n) => surfaceAt(phys, n.pos) === target && Math.abs(n.pos.y - w.player.pos.y) < 0.4).map((n) => n.id));
  const occ = new Map<number, number>();
  let first = Infinity;
  const wasWind = new Map<number, boolean>();
  const tells: { id: number; t: number; own: number; sq: number }[] = [];
  w.run(seconds, emptyInput(), () => {
    w.player.health.invuln = 5;
    assertSafe(w);
    const t = w.sim.time;
    for (const n of w.ninjas) {
      if (!n.alive()) continue;
      const on = n.view().grounded && surfaceAt(phys, n.pos) === target && Math.abs(n.pos.y - w.player.pos.y) < 0.4;
      if (on && !onAtAlert.has(n.id) && !occ.has(n.id)) {
        occ.set(n.id, t);
        first = Math.min(first, t);
      }
      const wind = n.debug().action === 'windup';
      if (wind && !wasWind.get(n.id) && on && !onAtAlert.has(n.id)) tells.push({ id: n.id, t, own: t - (occ.get(n.id) ?? t), sq: t - first });
      wasWind.set(n.id, wind);
    }
  });
  return { occ, first, tells, onAtAlert };
}
const expectGrace = (r: ReturnType<typeof graceRun>) => {
  for (const tl of r.tells) {
    expect(tl.own, JSON.stringify(tl)).toBeGreaterThanOrEqual(PURSUIT.footing - 1e-6);
    expect(tl.sq, JSON.stringify(tl)).toBeGreaterThanOrEqual(PURSUIT.surfaceDelay - 1e-6);
  }
};

describe('review B14–B17 / S50–S53', () => {
  it('B14: a blocked pair (deep water between it and the wall) never holds a climb token; a clear-side mate lands ≤ 6 s', () => {
    const level = flatLevel([solid(box3(-40, 0, 5, 40, 3, 15))], [zone('deepWater', box3(-40, -1, 1.5, 40, 1, 2))]);
    const pos = [at(-1, 0, 0), at(1, 0, 0), at(5, 0, 3), at(-5, 0, 3)];
    const w = setup(pos.map((p, i) => spawn(970 + i, p, 0, { groupId: 50 })), at(0, 3, 5.38), level);
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 50);
    const run = new Map<number, number>();
    const maxHeld = new Map<number, number>();
    let landed = -1;
    const t0 = w.sim.time;
    w.run(20, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      for (const n of w.ninjas) {
        const held = sq.climbers.has(n.id);
        run.set(n.id, held ? (run.get(n.id) ?? 0) + 1 : 0);
        maxHeld.set(n.id, Math.max(maxHeld.get(n.id) ?? 0, run.get(n.id)!));
        if (landed < 0 && (n.id === 972 || n.id === 973) && n.view().grounded && n.pos.y > 2.9) landed = w.sim.time - t0;
      }
    });
    if (LOGR) console.log(`[B14] clear-side first landing ${landed.toFixed(2)} s; max consecutive token frames ${JSON.stringify([...maxHeld])}`);
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(6);
    expect(maxHeld.get(970)).toBe(0);
    expect(maxHeld.get(971)).toBe(0);
    // a clear-side holder holds it only through its manoeuvre (hop + hang + mantle ≈ 1.15 s), not across replans
    expect(Math.max(maxHeld.get(972)!, maxHeld.get(973)!)).toBeLessThanOrEqual(Math.ceil((PURSUIT.hopTime + PURSUIT.hangTime + 0.5 + PURSUIT.holdMax + 0.5) * 60));
  });

  // B15 — arrival grace on every way onto the player's surface (steps, walks, hops, climbs)
  const graceCases: [string, () => W][] = [
    ['Heron gatehouse roof from the wall-walk W', () => setup([0, 1, 2, 3].map((i) => spawn(980 + i, at(110 + i * 1.2, 28, 88.75), 0, { groupId: 51 })), at(122, 28.5, 88.75), heronGate())],
    ['Heron gatehouse roof from the wall-walk E', () => setup([0, 1, 2, 3].map((i) => spawn(980 + i, at(134 - i * 1.2, 28, 88.75), 0, { groupId: 51 })), at(122, 28.5, 88.75), heronGate())],
    ['Heron gatehouse roof from the ground S', () => setup(squad4(at(122, 0, 80), 51), at(122, 28.5, 88.75), heronGate())],
    ['terrace 86 from terrace 85', () => setup([0, 1, 2, 3].map((i) => spawn(980 + i, at(-80 + i * 1.5, 5.5, -127), 0, { groupId: 51 })), at(-78, 8, -103), terraces())],
    ['village roof from the street', () => setup(squad4(at(-58, 0, -243), 51), at(-70, 4.5, -243), village())],
  ];
  for (const [name, mk] of graceCases)
    it(`B15: ${name} — no slash telegraph on the surface before 0.6 s after the ninja's own (physical) arrival and 0.8 s after the first`, () => {
      const r = graceRun(mk(), 14);
      if (LOGR) console.log(`[B15] ${name}: arrivals ${JSON.stringify([...r.occ].map(([id, t]) => [id, +t.toFixed(2)]))}, tells ${JSON.stringify(r.tells.map((x) => [x.id, Math.round(x.own * 60), Math.round(x.sq * 60)]))}`);
      expect(r.occ.size).toBeGreaterThan(0);
      expect(r.tells.length).toBeGreaterThan(0); // the grace rule was actually exercised
      expectGrace(r);
    });
  it('B15: a ninja already on the player\'s surface when the alert begins keeps ordinary ground behaviour (it may attack at once)', () => {
    const w = setup([spawn(990, at(0, 4.1, -1.5), 0, { groupId: 52 })], at(0, 4.1, 0), flatLevel(house()));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let wind = -1;
    w.run(3, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (wind < 0 && n.debug().action === 'windup') wind = w.sim.time;
    });
    expect(wind).toBeGreaterThan(0);
    expect(n.debug().footing).toBe(0);
  });

  const kickHazard = (kind: ZoneKind) => {
    const level = flatLevel([solid(box3(-5, 0, 0, 5, 5.5, 6)), solid(box3(-5, 0, -9, 5, 6, -3))], [zone(kind, box3(-5, 1.85, -1.12, 5, 2.42, -0.98))]);
    const w = setup([spawn(990, at(0, 0, -2), 0, { groupId: 53 })], at(0, 5.5, 2.5), level);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let inside = 0;
    let kicks = 0;
    w.run(10, emptyInput(), () => {
      w.player.health.invuln = 5;
      if (w.sim.physics.inZone(n.bounds(), kind)) inside++;
      if (n.debug().action === 'kick') kicks++;
    });
    const ks = navFor(w.sim.physics).links.filter((l) => l.kind === 'kickUp');
    // every kept kick-up, swept densely along its executed arcs (kickPose), stays out of the zone
    const clearOfZone = ks.every((l) => kickSweep(w.sim.physics, l.start, l.kicks!, null) === null);
    return { inside, kicks, links: ks.length, clearOfZone };
  };
  it('B16: a kill volume across the kick arc: every kick-up the graph keeps sweeps clear of it; 0 frames in the zone', () => {
    const r = kickHazard('killVolume');
    if (LOGR) console.log(`[B16] killVolume: ${r.links} kick-up links kept (each swept clear), ${r.kicks} kick frames, ${r.inside} frames inside`);
    expect(r.clearOfZone).toBe(true);
    expect(r.inside).toBe(0);
  });
  it('B16: the same with deep water — 0 frames in the zone', () => {
    const r = kickHazard('deepWater');
    if (LOGR) console.log(`[B16] deepWater: ${r.links} kick-up links kept (each swept clear), ${r.kicks} kick frames, ${r.inside} frames inside`);
    expect(r.clearOfZone).toBe(true);
    expect(r.inside).toBe(0);
  });
  it('B16: without the zone the same alley is kicked (the dense sweep does not reject a clear arc)', () => {
    const level = flatLevel([solid(box3(-5, 0, 0, 5, 5.5, 6)), solid(box3(-5, 0, -9, 5, 6, -3))]);
    const w = setup([spawn(990, at(0, 0, -2), 0, { groupId: 53 })], at(0, 5.5, 2.5), level);
    expect(navFor(w.sim.physics).links.filter((l) => l.kind === 'kickUp').length).toBeGreaterThan(0);
  });

  it('B17: a concealed player moving sideways does not change the route the pursuer plans (same last-known position)', () => {
    const trace = (px: number) => {
      const w = setup([spawn(990, at(0, 0, -5), 0, { groupId: 54 })], at(px, 4.1, -2.4), flatLevel(house()));
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), at(0, 4.1, -2.4), 'group');
      const ids: number[] = [];
      for (let i = 0; i < 240; i++) {
        w.player.health.invuln = 5;
        w.step();
        const d = n.debug();
        expect(d.seen).toBe(false);
        if (['climbJump', 'hop', 'hang', 'mantle', 'climb'].includes(d.action)) break;
        const r = n['route'] as { id: number }[] | null;
        ids.push(r && r.length ? r[0].id : -1);
      }
      return ids;
    };
    const a = trace(0);
    const b = trace(1.627);
    const len = Math.min(a.length, b.length);
    expect(len).toBeGreaterThan(10);
    expect(b.slice(0, len)).toEqual(a.slice(0, len));
  });

  it('S50: prepareNav builds the graph once (idempotent) and pursuit uses it', () => {
    const phys = new PhysicsWorld(flatLevel(house()));
    prepareNav(phys);
    const g = navFor(phys);
    prepareNav(phys);
    expect(navFor(phys)).toBe(g);
    expect(g.links.length).toBeGreaterThan(0);
  });

  it('S51: a gate closed at build time is not baked in — its face has ledge links once it opens; while closed none is used', () => {
    const wall = solid(box3(-4, 0, 0, 4, 3, 4), 'plaster');
    const gate = { ...solid(box3(-4, 0, -1.3, 4, 3.5, -0.05), 'wood'), tag: 'gate' };
    const lvl = flatLevel([wall]);
    const fresh = navFor(new PhysicsWorld(flatLevel([wall]))).links.filter((l) => l.to === wall.id && l.normal.z === -1).length;
    const w = setup([spawn(990, at(0, 0, -6), 0, { groupId: 55 })], at(0, 3, 2), lvl);
    w.sim.physics.setDynamicSolids([gate]);
    const nav = navFor(w.sim.physics);
    const southFace = nav.links.filter((l) => l.to === wall.id && l.normal.z === -1).length;
    expect(fresh).toBeGreaterThan(0);
    expect(southFace).toBe(fresh);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let southCommit = false;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      const l = n['link'] as { normal: Vec3; to: number } | null;
      if (l && l.normal.z === -1 && ['climbJump', 'hang', 'mantle'].includes(n.debug().action)) southCommit = true;
    });
    expect(southCommit).toBe(false);
  });

  // S53 — vines
  const strandTower = (h: number): Solid[] => [
    solid(box3(-2.85, 0, -3, 3, h, 3), 'plaster'),
    solid(box3(-3, 0, -3, -2.85, h, -0.2), 'plaster'),
    solid(box3(-3, 0, 0.2, -2.85, h, 3), 'plaster'),
    { ...solid(box3(-3, 0, -0.2, -2.85, h, 0.2), 'vine'), tag: 'vine', climbable: true },
  ];
  it('S53: a one-strand 10 m tower is reached up its vine (first arrival ≤ 9 s); the strand is never a standing surface', () => {
    const tower = strandTower(10);
    const w = setup(squad4(at(-10, 0, 0), 56), at(0.5, 10, 0), flatLevel(tower));
    const nav = navFor(w.sim.physics);
    expect(nav.surfaces.has(tower[3].id)).toBe(false);
    expect(nav.links.some((l) => l.kind === 'climb' && l.plan?.solidId === tower[3].id && l.to === tower[0].id)).toBe(true);
    const r = chase(w, 12);
    if (LOGR) console.log(`[S53] one-strand tower: first ${r.first.toFixed(2)} s, second ${r.second.toFixed(2)} s`);
    expect(r.first).toBeGreaterThan(0);
    expect(r.first).toBeLessThanOrEqual(9);
  });
  it('S53: a plain 10 m tower with no climbable face is not reached — no token, the squad throws', () => {
    const w = setup(squad4(at(-14, 0, 0), 57), at(-2.3, 10, 0), flatLevel([solid(box3(-3, 0, -3, 3, 10, 3), 'plaster')]));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 57);
    w.run(10, emptyInput(), () => {
      w.player.health.invuln = 5;
      expect(sq.climbers.size).toBe(0);
    });
    expect(w.events('throw', (p) => w.ninjas.some((n) => n.id === p.ownerId)).length).toBeGreaterThan(0);
  });
  it('S53: a plain tower reached via an adjacent scalable wall (climb the wall, step across)', () => {
    const level = flatLevel([solid(box3(0, 0, -3, 6, 10, 3), 'plaster'), { ...solid(box3(-1.5, 0, -3, 0, 10, 3), 'rock'), climbable: true }]);
    const w = setup(squad4(at(-9, 0, 0), 58), at(3, 10, 0), level);
    const r = chase(w, 14);
    expect(r.first).toBeGreaterThan(0);
  });
  it('S53: the valley\'s vine-only tower roofs (Heron SW / SE towers) are reached', () => {
    for (const [roofAt, c] of [
      [at(98, 32.4, 88), at(98, 0, 78)],
      [at(146, 32.4, 88), at(146, 0, 78)],
    ] as [Vec3, Vec3][]) {
      const w = setup(squad4(c, 59), roofAt, heronGate());
      const r = chase(w, 16);
      if (LOGR) console.log(`[S53] valley tower roof at ${JSON.stringify(roofAt)}: first ${r.first.toFixed(2)} s, second ${r.second.toFixed(2)} s`);
      expect(r.first).toBeGreaterThan(0);
    }
  });
});

// --------------------------------------------------------------------------------------------- v4 E1 (S54–S56)
describe('v4 E1 — narrow corridors, one approach snapshot per tick, swept dynamic blocking', () => {
  /** A 3.4 m wall (z 0…7) at the end of a corridor of width `wd` (walls z −14…−0.05): the take-off is at its end. */
  const corridor = (wd: number, n = 1) => {
    const h = wd / 2;
    const level = flatLevel([solid(box3(-10, 0, 0, 10, 3.4, 7)), solid(box3(-6, 0, -14, -h, 5, -0.05)), solid(box3(h, 0, -14, 6, 5, -0.05))]);
    return setup(Array.from({ length: n }, (_, i) => spawn(990 + i, at(0, 0, -3 - i * 1.5), 0, { groupId: 60 })), at(0, 3.4, 2), level);
  };
  const arrivalsIn = (w: W, seconds: number) => {
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 60);
    const t0 = w.sim.time;
    const arr: number[] = [];
    let maxApproach = 0;
    let granted = 0;
    w.run(seconds, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      // the hard caps: committed climbers ≤ maxInTransit, and this tick's approach snapshot never grants more than the
      // tokens that were free at the same tick boundary (S55 / v4.1 S2)
      const snap = sq['upSnap'] as { t: number; allowed: Set<number> };
      const fresh = Math.abs(w.sim.time - snap.t) <= 1 / 60 + 1e-9;
      const busyPrev = [...sq.heldLastTick()].length; // the frozen previous tick's holders (independent of stamping order)
      if (fresh) granted = Math.max(granted, snap.allowed.size + busyPrev);
      maxApproach = Math.max(maxApproach, sq.climbers.size, fresh ? snap.allowed.size + busyPrev : 0);
      for (const n of w.ninjas) if (!arr[n.id - 990] && n.view().grounded && n.pos.y > 3.3) arr[n.id - 990] = w.sim.time - t0;
    });
    return { arrivals: arr.filter((x) => x !== undefined), maxApproach, granted };
  };
  it('S54: the reviewer\'s 1.7 m corridor — a lone ninja commits to the validated take-off and lands', () => {
    const r = arrivalsIn(corridor(1.7), 10);
    if (LOGR) console.log(`[S54] 1.7 m solo: landed at ${r.arrivals.map((t) => t.toFixed(2)).join(', ')} s`);
    expect(r.arrivals.length).toBe(1);
    expect(r.arrivals[0]).toBeLessThan(5);
  });
  for (const wd of [1.1, 1.7, 2.1, 3.2])
    it(`S54: corridor ${wd} m, a 4-squad: arrivals on the wall top within 60 s (logged), never more committed or granted than tokens`, () => {
      const r = arrivalsIn(corridor(wd, 4), 60);
      if (LOGR) console.log(`[S54] corridor ${wd} m, 4-squad: ${r.arrivals.length} arrivals at ${r.arrivals.map((t) => t.toFixed(2)).join(', ')} s; max committed / granted+busy ${r.maxApproach} (snapshot ${r.granted})`);
      expect(r.granted).toBeGreaterThan(0); // the snapshot really was observed
      expect(r.arrivals.length).toBeGreaterThan(0);
      expect(r.maxApproach).toBeLessThanOrEqual(PURSUIT.maxInTransit);
    });
  it('S55: one approach snapshot per tick — from last tick\'s reports, by distance then id, whatever the query order', () => {
    const dt = 1 / 60;
    const ask = (rev: boolean) => {
      const sq = new Squad(70);
      for (const id of [1, 2, 3, 4]) sq.join({ id, pos: { x: 0, y: 0, z: 0 }, alive: () => true });
      // last tick (t = 0): 1 at 3 m, 2 and 3 at 1 m; 4 did not report
      sq.reportApproach(1, 3, 0);
      sq.reportApproach(2, 1, 0);
      sq.reportApproach(3, 1, 0);
      const ids = rev ? [4, 3, 2, 1] : [1, 2, 3, 4];
      const out: Record<number, boolean> = {};
      for (const id of ids) {
        out[id] = sq.approachAllowed(id, dt, dt);
        sq.reportApproach(id, 0, dt); // reports during this tick never change this tick's snapshot
      }
      return out;
    };
    const a = ask(false);
    expect(ask(true)).toEqual(a);
    expect(a).toEqual({ 1: false, 2: true, 3: true, 4: false }); // top two by distance, ties by id
  });
  it('S56: a dynamic slab across the front column blocks the front ledges (swept volume) — routes take another face', () => {
    const wall = solid(box3(-4, 0, 0, 4, 3, 4), 'plaster');
    const w = setup([spawn(990, at(0, 0, -6), 0, { groupId: 61 })], at(0, 3, 0.6), flatLevel([wall]));
    w.sim.physics.setDynamicSolids([{ ...solid(box3(-8, 2.2, -1, 8, 2.4, -0.05), 'wood'), tag: 'gate' }]);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let front = false;
    let routed = false;
    w.run(8, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      const r = n['route'] as { normal: Vec3; kind: string; to: number }[] | null;
      if (r && r.length) routed = true;
      if (r && r.some((l) => l.to === wall.id && l.normal.z === -1 && l.kind !== 'walk' && l.kind !== 'drop')) front = true;
    });
    expect(routed).toBe(true);
    expect(front).toBe(false);
    // v4.2 S4: foreign solids are checked LAZILY — only the links of chosen routes, never per expanded link
    const g = navFor(w.sim.physics);
    expect(g.queries).toBeGreaterThan(0);
    expect(g.liveChecks).toBeLessThanOrEqual(g.queries * 8 * (PURSUIT.liveRetries + 1));
    expect(g.liveChecks).toBeLessThan(g.relaxed / 10);
  });
});

// --------------------------------------------------------------------------------------------- v4.1 S1–S3
describe('v4.1 — S1 occupancy by overlap, S2 snapshot at one tick boundary, S3 public dynamic check', () => {
  it('S1: a 1.1 m corridor, the blade off-centre at (0.1, 0, −2.4), the player at (0.03, 3.5, 1.7): it lands ≤ 4 s', () => {
    const level = flatLevel([solid(box3(-10, 0, 0, 10, 3.5, 7)), solid(box3(-6, 0, -14, -0.55, 5, -0.05)), solid(box3(0.55, 0, -14, 6, 5, -0.05))]);
    const w = setup([spawn(990, at(0.1, 0, -2.4), 0, { groupId: 62 })], at(0.03, 3.5, 1.7), level);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const t0 = w.sim.time;
    let landed = -1;
    w.run(8, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      if (landed < 0 && n.view().grounded && n.pos.y > 3.4) landed = w.sim.time - t0;
    });
    if (LOGR) console.log(`[S1] offset 1.1 m corridor: landed at ${landed.toFixed(2)} s`);
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThanOrEqual(4);
  });
  it('S2 (v4.2): reports and holders are double-buffered — a holder stamping before or after the first query of a tick gives the same grant', () => {
    const dt = 1 / 60;
    const T0 = 10 * dt;
    const T1 = 11 * dt;
    const ask = (holderFirst: boolean) => {
      const sq = new Squad(71);
      for (const id of [1, 2, 3]) sq.join({ id, pos: { x: 0, y: 0, z: 0 }, alive: () => true });
      // tick T0: member 1 holds a token, 2 and 3 approach
      sq.reportClimbHeld(1, T0);
      sq.reportApproach(2, 1, T0);
      sq.reportApproach(3, 2, T0);
      // tick T1: the holder stamps again either before or after the first query
      const out: Record<number, boolean> = {};
      if (holderFirst) sq.reportClimbHeld(1, T1);
      out[2] = sq.approachAllowed(2, T1, dt);
      if (!holderFirst) sq.reportClimbHeld(1, T1);
      out[3] = sq.approachAllowed(3, T1, dt);
      // the prior holder counted independently of the stamping
      expect([...sq.heldLastTick()]).toEqual([1]);
      return out;
    };
    const a = ask(true);
    expect(ask(false)).toEqual(a);
    expect(a).toEqual({ 2: true, 3: false }); // one token held at the boundary: one free
  });
  it('S3: a solid ADDED at runtime (not dynamic) across the front column also blocks the front ledges — the check fails closed', () => {
    const wall = solid(box3(-4, 0, 0, 4, 3, 4), 'plaster');
    const w = setup([spawn(990, at(0, 0, -6), 0, { groupId: 63 })], at(0, 3, 0.6), flatLevel([wall]));
    navFor(w.sim.physics); // graph built first
    w.sim.physics.addSolid({ ...solid(box3(-8, 2.2, -1, 8, 2.4, -0.05), 'wood'), tag: 'gate' });
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let front = false;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      assertSafe(w);
      const r = n['route'] as { normal: Vec3; kind: string; to: number }[] | null;
      if (r && r.some((l) => l.to === wall.id && l.normal.z === -1 && l.kind !== 'walk' && l.kind !== 'drop')) front = true;
    });
    expect(front).toBe(false);
  });
});

describe('v5.7b — the route search keeps the original float arithmetic', () => {
  it('a two-link TIE (c0 = 56/333, both penalties on link 0): link 0 is selected, as before v5.7 (penalties summed before adding c0)', () => {
    // A synthetic graph on an empty world: two links from surface 101 to surface 102, both starting where the
    // pursuer stands and ending where the target is (no walk legs, heuristic 0). Link 0 costs 56/333 s and carries
    // BOTH penalties (it is a squad-mate's planned link, and a body stands on its landing); link 1 costs exactly what
    // the ORIGINAL arithmetic gives link 0 — c0 + (secondLinkPenalty + occupiedPenalty) — so the two tie and the first
    // pushed (link 0) is selected. Regrouped as (c0 + second) + occupied, link 0 is one ulp dearer and link 1 wins.
    const g = navFor(new PhysicsWorld(flatLevel([])));
    const c0 = 56 / 333;
    const tie = c0 + (PURSUIT.secondLinkPenalty + PURSUIT.occupiedPenalty);
    expect(c0 + PURSUIT.secondLinkPenalty + PURSUIT.occupiedPenalty, 'the fixture needs the two groupings to differ').not.toBe(tie);
    const start = at(0, 2, 0);
    const end = at(0, 4, 3);
    const mk = (id: number, time: number, endY: number) => ({ id, kind: 'hop' as const, from: 101, to: 102, start: { ...start }, end: { ...end, y: endY }, time, normal: { x: 0, y: 0, z: -1 } });
    const l0 = mk(0, c0, end.y);
    const l1 = mk(1, tie, end.y + 5); // (its landing 5 m above the occupied spot: no occupancy penalty)
    const saved = { links: [...g.links], out: new Map(g.out) };
    try {
      g.links.length = 0;
      g.links.push(l0, l1);
      g.out.clear();
      g.out.set(101, [l0, l1]);
      // the avoid entry marks link 0 only (same id; kind 'walk' so it does not mark link 1 by proximity)
      const avoid = [{ ...l0, kind: 'walk' as const }];
      const occupied = [{ ...end }];
      const route = (g as unknown as { routeOnce: (...a: unknown[]) => { id: number }[] | null }).routeOnce(start, 101, { ...end }, 102, avoid, new Set<number>(), occupied);
      expect(route?.map((l) => l.id)).toEqual([0]);
    } finally {
      g.links.length = 0;
      g.links.push(...saved.links);
      g.out.clear();
      for (const [k, v] of saved.out) g.out.set(k, v);
    }
  });
});
