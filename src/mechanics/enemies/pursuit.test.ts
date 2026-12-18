// Enemies v3 stage A — pursuit through the parkour space (plan §4). Tests may import src/world (production code never).
import { describe, expect, it } from 'vitest';
import type { Actor, Level, Solid, ZoneKind } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { makeTestLevel } from '../../core/testLevel';
import { buildRiverValley } from '../../world';
import { deliverHit, makeHit } from '../shared/damage';
import { passesThroughBodies } from '../shared/separation';
import { NINJA } from '../shared/tuning';
import { NinjaActor, squadFor } from './index';
import { GROUND, navFor, PURSUIT, surfaceAt } from './nav';
import { hazardAt } from './steer';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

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

let valley: Level | null = null;
const valleyLevel = (): Level => (valley ??= buildRiverValley(1));

// --------------------------------------------------------------------------------------------- 1. village roof
describe('1 — village roof (river valley, seed 1)', () => {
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
      const lvl = valleyLevel();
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
      const r = run(valleyLevel(), at(108, 28, 88.75), c);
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
      const t = w.sim.time;
      for (const n of w.ninjas) {
        if (!n.alive()) continue;
        const d = n.debug();
        if (d.footing > PURSUIT.footing - 1 / 60 - 1e-9 && !arrived.has(n.id)) arrived.set(n.id, t);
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
  it('no drop link of the valley ends in water or a hazard; every link end is standable', () => {
    const phys = new PhysicsWorld(valleyLevel());
    const nav = navFor(phys);
    let drops = 0;
    for (const l of nav.links) {
      if (l.kind !== 'drop') continue;
      drops++;
      expect(phys.waterAt(l.end.x, l.end.z)).toBeNull();
      expect(hazardAt(phys, l.end)).toBe(false);
    }
    expect(drops).toBeGreaterThan(100);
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
