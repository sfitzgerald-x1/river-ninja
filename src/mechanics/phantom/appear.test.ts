// Appear-point search: over ≥ 300 seeded situations (8 hand-built settings + the real valley for half) every chosen
// point is valid by an INDEPENDENT checker written here from raw physics queries (not the module's own helpers).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, boxesOverlap, Rng } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildRiverValley } from '../../world';
import { inPlayerView } from '../shared/perception';
import { StubPlayer, TrainingDummy } from '../shared/testing/stubs';
import { bodyInHazard, landingOk, landingPoseFree, leapBodyContact, leapBodyFree, leapClear, leapSweep, sweptSolidsFree } from './appear';
import { MOVE, PHANTOM } from '../shared/tuning';
import { APPEAR, bestFirst, checkAppear, landingFor, leapPoint, searchAppearPoint, type AppearFilter, type AppearSearch } from './appear';
import { flatLevel, solid, zone } from './testkit';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
const WALK_Y = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** Does physics leave a body put with its feet at `p` where it is (1 s of gravity, 2 cm)? The floor rule since the arrival and
 *  the landing are judged at the RESTED pose (rested.test.ts): on a slope or a step the feet stand on the highest support
 *  under the footprint, above the ground under the centre — it asks physics, not the code under test. */
function staysPut(phys: Sim['physics'], p: Vec3): boolean {
  const pos = { ...p }, body = { pos, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
  for (let n = 0; n < 60; n++) {
    body.vel.y -= 20 * FIXED_DT;
    phys.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
  }
  return Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z) <= 0.02;
}

/** INDEPENDENT validity checker: returns the list of violated rules (empty = valid). */
function violations(sim: Sim, player: StubPlayer, perceived: Vec3, p: Vec3): string[] {
  const phys = sim.physics;
  const ctx = sim.context(emptyInput(), FIXED_DT);
  const out: string[] = [];
  const d = Math.hypot(p.x - perceived.x, p.z - perceived.z);
  if (d < PHANTOM.appearDistMin - 1e-6 || d > PHANTOM.appearDistMax + 1e-6) out.push(`distance ${d.toFixed(2)}`);
  // standable: support right under the feet, the whole footprint supported, walkable if terrain
  const g = phys.groundHeight(p.x, p.z, p.y + 0.2);
  if (p.y - g.y > MOVE.stepHeight + 0.01 || p.y < g.y - 0.05 || !staysPut(phys, p)) out.push(`no floor (feet ${p.y.toFixed(2)}, ground ${g.y.toFixed(2)})`);
  for (const [sx, sz] of [
    [-R, -R],
    [R, -R],
    [-R, R],
    [R, R],
  ])
    if (Math.abs(phys.groundHeight(p.x + sx, p.z + sz, p.y + 0.2).y - g.y) > 0.31) out.push('footprint over an edge');
  if (!g.solid && phys.terrain.normal(p.x, p.z).y < WALK_Y - 0.05) out.push('terrain too steep');
  // body volume free (headroom included), no other living body
  const body = bodyBox({ pos: { x: p.x, y: p.y + 0.05, z: p.z }, radius: R, height: H - 0.08 });
  if (!phys.isFree(body)) out.push('body volume not free');
  for (const a of sim.actors) if (a !== player && a.alive() && boxesOverlap(a.bounds(), body)) out.push(`overlaps actor ${a.id}`);
  // not in a hazard
  const feetBox = bodyBox({ pos: { x: p.x, y: p.y - 0.4, z: p.z }, radius: R, height: H + 0.4 });
  if (phys.inZone(feetBox, 'deepWater') || phys.inZone(feetBox, 'killVolume')) out.push('hazard');
  // a clear line chest → perceived chest
  if (!phys.lineOfSight({ x: p.x, y: p.y + H * 0.6, z: p.z }, { x: perceived.x, y: perceived.y + H * 0.6, z: perceived.z })) out.push('no line to the player');
  // out of view, or ≥ appearAboveMin above
  if (p.y - perceived.y < PHANTOM.appearAboveMin - 1e-6 && inPlayerView(ctx, player, { x: p.x, y: p.y + H * 0.6, z: p.z }, PHANTOM.appearViewHalfDeg)) out.push('in view');
  // the leap swept free (independent sampling, 30 samples), the landing on the ground and outside hazards
  const land = landingFor(ctx, p, perceived);
  for (let i = 1; i <= 30; i++) {
    const s = leapPoint(p, land, i / 30);
    // (the slope-landing rule, re-implemented here: the body rides WALKABLE terrain under its footprint by up to the walk
    //  slope's rise over its radius; solids, steeper terrain and higher rises are not ridden)
    let top = -Infinity, walkable = true;
    for (const [ox, oz] of [[R, R], [R, -R], [-R, R], [-R, -R]]) {
      if (phys.terrain.normal(s.x + ox, s.z + oz).y < WALK_Y - 1e-9) walkable = false;
      top = Math.max(top, phys.terrain.height(s.x + ox, s.z + oz));
    }
    const ride = walkable && top - s.y > 0 && top - s.y <= R * Math.tan(Math.acos(WALK_Y)) + 1e-9 ? top - s.y : 0;
    const b = bodyBox({ pos: { x: s.x, y: s.y + ride + 0.05, z: s.z }, radius: R, height: H - 0.08 });
    // (the boss reviewer: the allowance is for TERRAIN only — a solid in the RAW, unlifted body is a violation even where the
    //  ridden box clears it: the real leap sweeps the raw arc)
    const raw = bodyBox({ pos: { x: s.x, y: s.y + 0.05, z: s.z }, radius: R, height: H - 0.08 });
    if (phys.querySolids(raw).length) {
      out.push(`solid in the raw leap at ${(i / 30).toFixed(2)}`);
      break;
    }
    if (!phys.isFree(b)) {
      out.push(`leap blocked at ${(i / 30).toFixed(2)}`);
      break;
    }
    if (phys.inZone(b, 'deepWater') || phys.inZone(b, 'killVolume')) {
      out.push(`leap crosses a hazard at ${(i / 30).toFixed(2)}`);
      break;
    }
  }
  // both footprints inside level.bounds
  const lb = sim.level.bounds;
  for (const q of [p, land]) if (q.x - R < lb.min.x || q.x + R > lb.max.x || q.z - R < lb.min.z || q.z + R > lb.max.z) out.push('outside level.bounds');
  const lg = phys.groundHeight(land.x, land.z, land.y + 0.3);
  if (Math.abs(lg.y - land.y) > MOVE.stepHeight + 0.01 || !staysPut(phys, land)) out.push('landing not on the ground');
  if (phys.inZone(bodyBox({ pos: { x: land.x, y: land.y - 0.4, z: land.z }, radius: R, height: H + 0.4 }), 'deepWater')) out.push('landing in water');
  return out;
}

interface Situation {
  name: string;
  level: Level;
  at: Vec3;
  yaw: number;
}

/** Standable player spots (body free, not a hazard) sampled deterministically in `box`. */
function sampleSpots(level: Level, name: string, n: number, area: { x0: number; z0: number; x1: number; z1: number }, seed: number, topY = 60): Situation[] {
  const phys = new PhysicsWorld(level);
  const rng = new Rng(seed);
  const out: Situation[] = [];
  for (let k = 0; k < n * 40 && out.length < n; k++) {
    const x = rng.range(area.x0, area.x1);
    const z = rng.range(area.z0, area.z1);
    const g = phys.groundHeight(x, z, topY);
    if (!Number.isFinite(g.y)) continue;
    const at = { x, y: g.y + 0.02, z };
    if (!g.solid && phys.terrain.normal(x, z).y < WALK_Y) continue;
    if (!phys.isFree(bodyBox({ pos: { x, y: at.y + 0.05, z }, radius: 0.35, height: 1.6 }))) continue;
    const feet = bodyBox({ pos: { x, y: at.y - 0.4, z }, radius: 0.35, height: 2.1 });
    if (phys.inZone(feet, 'deepWater') || phys.inZone(feet, 'killVolume')) continue;
    out.push({ name, level, at, yaw: rng.range(-Math.PI, Math.PI) });
  }
  return out;
}

// ---- 8 hand-built settings (20 situations each)
function settings(): Situation[] {
  const out: Situation[] = [];
  out.push(...sampleSpots(flatLevel(), 'open meadow', 20, { x0: -20, z0: -20, x1: 20, z1: 20 }, 11));
  // forest: a grid of trunks
  const trunks: Solid[] = [];
  for (let x = -20; x <= 20; x += 4) for (let z = -20; z <= 20; z += 4) trunks.push(solid(box3(x + ((z * 7) % 3) * 0.4 - 0.3, 0, z - 0.3, x + ((z * 7) % 3) * 0.4 + 0.3, 9, z + 0.3), 'wood', 'trunk'));
  out.push(...sampleSpots(flatLevel(trunks), 'forest', 20, { x0: -14, z0: -14, x1: 14, z1: 14 }, 12));
  // village street: two rows of houses (3 m tall) along a 4 m street
  const houses: Solid[] = [];
  for (let z = -24; z <= 24; z += 8) {
    houses.push(solid(box3(-9, 0, z, -2, 3, z + 6), 'wood', 'house'));
    houses.push(solid(box3(2, 0, z, 9, 3, z + 6), 'wood', 'house'));
  }
  const village = flatLevel(houses);
  out.push(...sampleSpots(village, 'village street', 20, { x0: -1.6, z0: -20, x1: 1.6, z1: 20 }, 13, 2));
  out.push(...sampleSpots(village, 'on a roof', 20, { x0: 2.5, z0: -20, x1: 8.5, z1: 20 }, 14, 10).filter((s) => s.at.y > 2.5));
  // fort courtyard: 20 × 20 m, 7 m walls
  const fort = flatLevel([solid(box3(-11.5, 0, -11.5, 11.5, 7, -10)), solid(box3(-11.5, 0, 10, 11.5, 7, 11.5)), solid(box3(-11.5, 0, -10, -10, 7, 10)), solid(box3(10, 0, -10, 11.5, 7, 10))]);
  out.push(...sampleSpots(fort, 'fort courtyard', 20, { x0: -9, z0: -9, x1: 9, z1: 9 }, 15, 6));
  // beside the river: deep water for x > 3
  const river = flatLevel([], [zone('deepWater', box3(3, -3, -40, 14, 0.5, 40))], (x) => (x > 3 && x < 14 ? -2 : 0));
  out.push(...sampleSpots(river, 'beside the river', 20, { x0: -4, z0: -15, x1: 2.5, z1: 15 }, 16));
  // terrace edge: 1.5 m steps every 6 m
  const terrace = flatLevel([], [], (x) => Math.floor((x + 30) / 6) * 1.5);
  out.push(...sampleSpots(terrace, 'terrace edge', 20, { x0: -10, z0: -10, x1: 10, z1: 10 }, 17));
  // a thicket: a bamboo grove zone with dense stalks
  const stalks: Solid[] = [];
  for (let x = -6; x <= 6; x += 1.6) for (let z = -6; z <= 6; z += 1.6) stalks.push(solid(box3(x - 0.08, 0, z - 0.08, x + 0.08, 6, z + 0.08), 'wood', 'bamboo'));
  out.push(...sampleSpots(flatLevel(stalks, [zone('thicket', box3(-7, 0, -7, 7, 6, 7))]), 'thicket', 20, { x0: -6, z0: -6, x1: 6, z1: 6 }, 18));
  return out;
}

// ---- the real valley (160 situations)
let valley: Level | null = null;
function valleySituations(n: number): Situation[] {
  valley ??= buildRiverValley();
  const b = valley.bounds;
  return sampleSpots(valley, 'valley', n, { x0: b.min.x + 10, z0: b.min.z + 10, x1: b.max.x - 10, z1: b.max.z - 10 }, 21, b.max.y);
}

function runSituations(list: Situation[]) {
  let found = 0;
  let checks = 0;
  let ms = 0;
  const bad: string[] = [];
  const byCat = [0, 0, 0, 0];
  for (const [k, s] of list.entries()) {
    const sim = new Sim(s.level);
    const player = new StubPlayer({ spawn: s.at, yaw: s.yaw });
    sim.add(player);
    player.pos = { ...s.at };
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const t0 = performance.now();
    const r: AppearSearch = searchAppearPoint(ctx, null, player, s.at, 1000 + k);
    ms += performance.now() - t0;
    checks += r.checks;
    if (!r.chosen) continue;
    found++;
    byCat[r.chosen.category]++;
    const v = violations(sim, player, s.at, r.chosen.pos);
    if (v.length) bad.push(`${s.name} #${k} at (${s.at.x.toFixed(1)}, ${s.at.y.toFixed(1)}, ${s.at.z.toFixed(1)}) yaw ${s.yaw.toFixed(2)} → (${r.chosen.pos.x.toFixed(1)}, ${r.chosen.pos.y.toFixed(1)}, ${r.chosen.pos.z.toFixed(1)}): ${v.join(', ')}`);
  }
  return { found, checks, ms, bad, byCat };
}

it('leap checks agree with the full roster when bodies move at the margin, above the arc and across the path', () => {
  const sim = new Sim(flatLevel()), from = { x: -3, y: 0.001, z: 0 }, to = { ...from, x: 3 };
  const far = new TrainingDummy({ id: 2, pos: { x: 20, y: 0, z: 0 } });
  const wide = new TrainingDummy({ id: 3, kind: 'shogun', pos: { x: 0, y: 0, z: 0 } });
  const player = new StubPlayer({ spawn: { x: 0, y: 0, z: 4 } });
  sim.add(far); sim.add(wide); sim.add(player);
  const ctx = sim.context(emptyInput(), FIXED_DT), exclude = [player];
  let reads = 0;
  const bounds = far.bounds.bind(far);
  far.bounds = () => { reads++; return bounds(); };
  // The previous planner: every substep against the complete roster, including the player for contact.
  const full = () => {
    let prev = from;
    for (const s of leapSweep(from, to)) {
      if (!sweptSolidsFree(ctx, prev, s, prev === from) || !leapBodyFree(ctx, s, exclude) || leapBodyContact(ctx, s, [], prev, prev === from) || bodyInHazard(ctx, s)) return false;
      prev = s;
    }
    return landingOk(ctx, to) && landingPoseFree(ctx, to, []);
  };
  const check = (expected: boolean) => {
    reads = 0;
    expect(full()).toBe(expected);
    const before = reads;
    reads = 0;
    expect(leapClear(ctx, from, to, exclude)).toBe(expected);
    expect(reads).toBeLessThanOrEqual(2); // one shortlist, one full landing check
    return `${before}→${reads}`;
  };
  const edge = R + BODY_SIZE.shogun.radius + APPEAR.bodyMargin;
  wide.pos.z = edge + 0.001;
  console.log(`[leap] clear 6 m, far actor bounds reads ${check(true)}`);
  wide.pos.z = edge - 0.001;
  check(false);
  wide.pos.z = 0;
  wide.pos.y = H + 0.25; // above both ends, but not the apex
  check(false);
  wide.pos.y = H + 1;
  player.pos.z = 0;
  check(false);
  player.dodgeInvulnerable = true;
  check(true);
  player.pos.x = to.x; // a rolling player still occupies the landing
  check(false);
});

describe('appear-point search: every chosen point is valid (independent checker)', () => {
  it('8 hand-built settings × 20 situations (meadow, forest, village street, roof, fort courtyard, river, terrace, thicket)', () => {
    const list = settings();
    expect(list.length).toBeGreaterThanOrEqual(150);
    const r = runSituations(list);
    console.log(`[phantom] settings: ${list.length} situations, ${r.found} with a point (categories above-behind/behind/flank/other ${r.byCat.join('/')}); ${(r.checks / list.length).toFixed(0)} checks and ${(r.ms / list.length).toFixed(2)} ms per search`);
    if (r.bad.length) console.log(r.bad.join('\n'));
    expect(r.bad).toEqual([]);
    expect(r.found / list.length).toBeGreaterThan(0.8);
  });

  it('the real valley: 160 situations', () => {
    const list = valleySituations(160);
    expect(list.length).toBe(160);
    const r = runSituations(list);
    console.log(`[phantom] valley: ${list.length} situations, ${r.found} with a point (categories ${r.byCat.join('/')}); ${(r.checks / list.length).toFixed(0)} checks and ${(r.ms / list.length).toFixed(2)} ms per search`);
    expect(r.bad).toEqual([]);
    expect(r.found / list.length).toBeGreaterThan(0.6);
  }, 120_000);

  // The search checks the place it likes best first and stops at the first good one. Here every place is checked, and the lowest score of the
  // good ones taken, the first of equals: how it was done before (and what it cost: 10 to 20 ms in one step in the forest).
  it('it picks the very place it would pick with every one checked, and checks far fewer', () => {
    const list = [...settings(), ...valleySituations(80)], blocked: AppearFilter = (q) => Math.floor(q.x * 3 + q.z * 5) % 4 !== 0;
    let same = 0, none = 0, looked = 0, all = 0;
    for (const [k, s] of list.entries()) {
      const sim = new Sim(s.level), player = new StubPlayer({ spawn: s.at, yaw: s.yaw }), seed = 1000 + k, accept = k % 2 ? blocked : undefined;
      sim.add(player);
      player.pos = { ...s.at };
      const ctx = sim.context(emptyInput(), FIXED_DT), got = searchAppearPoint(ctx, null, player, s.at, seed, accept, true), full = searchAppearPoint(ctx, null, player, s.at, seed, accept);
      const rng = new Rng((Math.imul(seed, 2654435761) ^ 0x9e3779b9) >>> 0);
      let want = -1, best = Infinity;
      for (const [i, c] of got.candidates.entries()) {
        const score = c.category * 10 + rng.next();
        if (checkAppear(ctx, null, player, s.at, c.pos, undefined, accept) === null && score < best) (best = score), (want = i);
      }
      expect([k, got.chosen ? got.candidates.indexOf(got.chosen) : -1]).toEqual([k, want]);
      // (asked for all of them it says of every one why not, and chooses the same)
      expect([k, full.chosen ? full.candidates.indexOf(full.chosen) : -1, full.candidates.every((c) => c.ok || c.reason !== null)]).toEqual([k, want, true]);
      same++;
      if (want < 0) none++;
      looked += got.candidates.filter((c) => c.ok || c.reason !== null).length;
      all += got.candidates.length;
      // (nothing found: every one was looked at, and says why not)
      if (want < 0) expect([k, got.candidates.every((c) => c.reason !== null)]).toEqual([k, true]);
    }
    console.log(`[phantom] best first: the same place in ${same} of ${list.length} situations (nothing found in ${none}); looked at ${looked} of ${all} places`);
    expect(none).toBeGreaterThan(0);
    expect(looked).toBeLessThan(all / 2);
  }, 120_000);

  it('of two places it likes equally the first is it, as before', () => {
    expect(bestFirst([3, 1, 2, 1, 0.5, 0.5])).toEqual([4, 5, 1, 3, 2, 0]);
  });

  it('the search is deterministic (same seed → same point)', () => {
    const s = settings()[25];
    const one = () => {
      const sim = new Sim(s.level);
      const p = new StubPlayer({ spawn: s.at, yaw: s.yaw });
      sim.add(p);
      return searchAppearPoint(sim.context(emptyInput(), FIXED_DT), null, p, s.at, 4242).chosen?.pos ?? null;
    };
    expect(one()).toEqual(one());
  });

  it('prefers above-and-behind, then behind, then flank', () => {
    // a roof behind the player (3 m up) and open ground everywhere: the roof wins
    const level = flatLevel([solid(box3(-3, 0, -9, 3, 3, -4), 'wood', 'house')]);
    const sim = new Sim(level);
    const p = new StubPlayer({ spawn: { x: 0, y: 0.02, z: 0 }, yaw: 0 });
    sim.add(p);
    const r = searchAppearPoint(sim.context(emptyInput(), FIXED_DT), null, p, { x: 0, y: 0.02, z: 0 }, 7);
    expect(r.chosen?.category).toBe(0);
    expect(r.chosen!.pos.y).toBeGreaterThan(2.9);
    // open meadow: behind
    const sim2 = new Sim(flatLevel());
    const p2 = new StubPlayer({ spawn: { x: 0, y: 0.02, z: 0 }, yaw: 0 });
    sim2.add(p2);
    const r2 = searchAppearPoint(sim2.context(emptyInput(), FIXED_DT), null, p2, { x: 0, y: 0.02, z: 0 }, 7);
    expect(r2.chosen?.category).toBe(1);
    expect(r2.chosen!.pos.z).toBeLessThan(0); // behind a player facing +Z
  });

  it(`candidates: ≤ 2 × ${APPEAR.bearings} × ${APPEAR.radii.length}`, () => {
    const sim = new Sim(flatLevel());
    const p = new StubPlayer({ spawn: { x: 0, y: 0.02, z: 0 }, yaw: 0 });
    sim.add(p);
    const r = searchAppearPoint(sim.context(emptyInput(), FIXED_DT), null, p, { x: 0, y: 0.02, z: 0 }, 1);
    expect(r.candidates.length).toBeLessThanOrEqual(2 * APPEAR.bearings * APPEAR.radii.length);
  });
});
