// THE SLOPE-LANDING FIX (the Mechanics Lead's ruling (A)): on main a leap's body test sat 3 cm over the ground, so on
// ground sloping more than ~4–5° its uphill corners were "inside" the hill: every portal arrival near a player standing on
// a gentle slope was refused and the ground strike shortened to nothing and whiffed — he was untouchable. A leap's body
// test now RIDES walkable terrain under its footprint (up to TERRAIN_RIDE ≈ 0.42 m: the walk slope's rise over the body's
// radius); solids are never ridden, terrain rising more than that and terrain steeper than the walk limit still refuse.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { bodyFree, landingFor, leapBodyFree, leapClear, TERRAIN_RIDE } from './appear';
import { terrainFromFn } from '../../core/terrain';
import { MOVE, PHANTOM } from '../shared/tuning';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn } from './testkit';
import { buildJourney } from '../../world/ascent/journey';
type B = any;

const rad = (d: number) => (d * Math.PI) / 180;
/** a plane sloping `deg` along a skewed direction (so a footprint's corners rise diagonally, the worst case) */
const plane = (deg: number) => (x: number, z: number) => (x * 0.6 + z * 0.8) * Math.tan(rad(deg));

/** A leashed phantom 6 m from a player standing on the level: the first arrival, tell, strike and hit. */
function fight(level: ReturnType<typeof flatLevel>, h: (x: number, z: number) => number, s = 10) {
  const w = setup([spawn(901, at(0, h(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, h(0, 0) + 0.01, 0), level) as B;
  const ev = { appear: -1, tell: -1, hit: -1, strike: -1 };
  w.sim.events.on('teleport', (e: B) => { if (e.actorId === 901 && e.phase === 'appear' && ev.appear < 0) ev.appear = w.sim.time; });
  w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === 901 && ev.tell < 0) ev.tell = w.sim.time; });
  w.sim.events.on('swipe', (e: B) => { if (e.ownerId === 901 && ev.strike < 0) ev.strike = w.sim.time; });
  w.sim.events.on('hit', (e: B) => { if (e.attackerId === 901 && e.targetId === w.player.id && e.damage > 0 && ev.hit < 0) ev.hit = w.sim.time; });
  w.run(0.2);
  alertOn(w, w.phantoms[0]);
  for (let i = 0; i < s * 60 && ev.hit < 0; i++) w.step();
  return { w, ev };
}

describe('phantoms can hit a player standing on a slope (the slope-landing fix)', () => {
  for (const deg of [5, 8, 12]) {
    it(`${deg}° slope: a leashed phantom's portal arrival is admitted and its strike lands with its full mark and tell`, () => {
      const h = plane(deg);
      const { ev } = fight(flatLevel([], [], h), h);
      expect(ev.appear, 'a portal arrival near him').toBeGreaterThan(0);
      expect(ev.tell, 'its tell').toBeGreaterThan(0);
      expect(ev.hit, 'its strike lands').toBeGreaterThan(0);
      expect(ev.hit - ev.tell, 'the full tell before the strike lands').toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
    });
  }

  it('the fix is what admits it: at 8° the unridden body box at the landing is blocked by the hill, the ridden leap is clear', () => {
    const h = plane(8);
    const w = setup([spawn(901, at(0, h(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, h(0, 0) + 0.01, 0), flatLevel([], [], h)) as B;
    const ctx = w.ctx();
    const from: Vec3 = { x: 0, y: h(0, 5.5), z: 5.5 };
    const land = landingFor(ctx, from, { x: 0, y: h(0, 0), z: 0 });
    // (the first fix's test: at the height of the ground under its centre, its uphill corners are in the hill — the landing is
    //  now planned at the rested pose, rested.test.ts, where it is free)
    const centre = { ...land, y: ctx.physics.groundHeight(land.x, land.z, land.y + 0.2).y + 0.001 };
    expect(bodyFree(ctx, centre, [w.phantoms[0], w.player], false)).toBe(false);
    expect(bodyFree(ctx, land, [w.phantoms[0], w.player], false)).toBe(true);
    expect(leapClear(ctx, from, land, [w.phantoms[0], w.player])).toBe(true);
    expect(TERRAIN_RIDE).toBeGreaterThan(0.4);
    expect(TERRAIN_RIDE).toBeLessThan(0.45);
  });

  it('the forest’s real dead cell (journey seed 1, (−8.4, 620.4), 9° woods): a leashed group arrives by portal and hits a player standing there', () => {
    // (on main before the fix: 8 strikes started in 16 s, 0 portal arrivals, 0 hits — every leap shortened to nothing)
    // Self-contained (the journey coder's forest re-posts the old group 262 as hunters): three PLAIN leashed phantoms 6 m
    // around the same real cell, on the journey's own terrain — and the cell's premise (a ≥ 7° slope) asserted, so a ground
    // change that removes the case says so instead of passing vacuously.
    const L = buildJourney(1) as B;
    const ground = (x: number, z: number) => setupReal([], at(x, 80, z), L).sim.physics.groundHeight(x, z, 90).y;
    const y = ground(-8.4, 620.4);
    const slope = Math.max(...[0, 1, 2, 3].map((k) => {
      const a = (k * Math.PI) / 4, d = 1;
      return (Math.abs(ground(-8.4 + Math.sin(a) * d, 620.4 + Math.cos(a) * d) - ground(-8.4 - Math.sin(a) * d, 620.4 - Math.cos(a) * d)) / (2 * d));
    }));
    expect(Math.atan(slope) * (180 / Math.PI), 'the cell still slopes like the woods it was found in').toBeGreaterThanOrEqual(7);
    const g = [0, 1, 2].map((k) => {
      const a = (k * 2 * Math.PI) / 3 + 0.4;
      const x = -8.4 + Math.sin(a) * 6, z = 620.4 + Math.cos(a) * 6;
      return spawn(9262 + k, at(x, ground(x, z), z), a + Math.PI, 'phantom', { groupId: 9262 });
    });
    const w = setupReal(g, at(-8.4, y + 0.01, 620.4), L) as B;
    w.player.health.max = 999;
    w.player.health.hp = 999;
    const ids = new Set(g.map((e: B) => e.id));
    let arrivals = 0, hits = 0;
    w.sim.events.on('teleport', (e: B) => { if (ids.has(e.actorId) && e.phase === 'appear') arrivals++; });
    w.sim.events.on('hit', (e: B) => { if (ids.has(e.attackerId) && e.targetId === w.player.id && e.damage > 0) hits++; });
    w.run(0.2);
    for (const ph of w.phantoms) alertOn(w, ph);
    for (let i = 0; i < 16 * 60; i++) {
      Object.assign(w.player.vel, { x: 0, z: 0 });
      w.step();
    }
    expect(Math.hypot(w.player.pos.x + 8.4, w.player.pos.z - 620.4), 'he stayed on the cell').toBeLessThan(2.5);
    expect(arrivals, 'portal arrivals near him').toBeGreaterThan(0);
    expect(hits, 'hits landed').toBeGreaterThan(0);
  });

  describe('what must still be refused (one row each)', () => {
    const from: Vec3 = { x: 0, y: 0, z: 5.5 };
    const target: Vec3 = { x: 0, y: 0, z: 0 };
    const check = (level: ReturnType<typeof flatLevel>, f: Vec3 = from, t: Vec3 = target) => {
      const w = setup([spawn(901, at(0, 0, 9), Math.PI, 'phantom', { groupId: 9 })], at(t.x, t.y, t.z - 3), level) as B;
      const ctx = w.ctx();
      const fy = { ...f, y: ctx.physics.groundHeight(f.x, f.z, 20).y };
      const ty = { ...t, y: ctx.physics.groundHeight(t.x, t.z, 20).y };
      const land = landingFor(ctx, fy, ty);
      return leapClear(ctx, fy, land, [w.phantoms[0], w.player]);
    };
    // (the landing for this geometry: 1.1 m short of the target toward `from`: (0, 1.1))
    it('control: the same leap on flat ground is clear', () => expect(check(flatLevel())).toBe(true));
    it('a SOLID overlapping the landing footprint', () => expect(check(flatLevel([solid(box3(-0.3, 0, 0.9, 0.3, 1.2, 1.3))]))).toBe(false));
    // (the Mechanics Lead's ruling: a rise a walker can step up is support, the landing stands ON it — rested.test.ts; a taller
    //  one is a solid in the body, as ever)
    it('a SOLID kerb taller than a step under one corner', () => expect(check(flatLevel([solid(box3(0.2, 0, 0.7, 1.2, MOVE.stepHeight + 0.05, 1.5))]))).toBe(false));
    it('…and a 0.3 m one, which a walker can step up, is stood on', () => expect(check(flatLevel([solid(box3(0.2, 0, 0.7, 1.2, 0.3, 1.5))]))).toBe(true));
    // (a heightfield's cells are 1 m: terrain rises more than TERRAIN_RIDE inside a footprint only as a bank — 1.5 m over one
    //  cell from the landing's centre puts ~0.52 m under its corner)
    it('terrain rising more than TERRAIN_RIDE under one corner (a 1.5 m bank)', () => expect(check(flatLevel([], [], (x) => (x >= 1 ? 1.5 : 0)))).toBe(false));
    it('terrain steeper than the walk limit at the landing (55°)', () => expect(check(flatLevel([], [], (x, z) => (z < 3 ? z * Math.tan(rad(55)) : 3 * Math.tan(rad(55)))))).toBe(false));
    it('a landing across a WALL from where it leaps', () => expect(check(flatLevel([solid(box3(-3, 0, 3, 3, 3, 3.4))]))).toBe(false));
  });

  it('after a slope landing its body rests ON the terrain, it is grounded and its recovery runs', () => {
    const h = plane(10);
    const { w, ev } = fight(flatLevel([], [], h), h);
    expect(ev.strike).toBeGreaterThan(0);
    const ph = w.phantoms[0] as B;
    // through its recovery: grounded within a few ticks, its feet on the ground under its centre, its recovery timer moving
    let grounded = -1, sunk = 0, floating = 0, seqMoved = false, lastT = -1;
    for (let i = 0; i < 90; i++) {
      w.step();
      if (ph.seq !== 'recover') continue;
      if (ph.grounded && grounded < 0) grounded = i;
      if (ph.grounded) {
        // its feet between the ground under its centre and the highest terrain under its footprint (it stands ON the slope)
        const centre = w.sim.physics.groundHeight(ph.pos.x, ph.pos.z, ph.pos.y + 1).y;
        let top = -Infinity;
        for (const [ox, oz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) top = Math.max(top, w.sim.physics.terrainHeight(ph.pos.x + ox * 0.35, ph.pos.z + oz * 0.35));
        sunk = Math.max(sunk, centre - ph.pos.y);
        floating = Math.max(floating, ph.pos.y - Math.max(centre, top));
      }
      if (lastT >= 0 && ph.seqT > lastT) seqMoved = true;
      lastT = ph.seqT;
    }
    expect(grounded, 'grounded in its recovery').toBeGreaterThanOrEqual(0);
    expect(grounded, 'within a few ticks').toBeLessThanOrEqual(6);
    expect(sunk, 'not sunk below the ground under its centre (≤ a tick’s snap)').toBeLessThanOrEqual(0.05);
    expect(floating, 'not floating above the terrain under its footprint (≤ a tick’s snap)').toBeLessThanOrEqual(0.05);
    expect(seqMoved, 'its recovery timer runs').toBe(true);
  });
});

// ---- the boss reviewer's read of 10042c5e: the terrain allowance is for TERRAIN only — solids against the UNLIFTED body
describe('the terrain allowance is for terrain only: solids are tested against the unlifted body (sweep and landing)', () => {
  const xslope = (deg: number) => (x: number) => x * Math.tan(rad(deg));
  /** the reviewer's fixture: terrain h = x · tan(deg), a portal pad around (0, ·, 5.5), the target at the origin */
  const plan = (deg: number, pad: number, kerb: [number, number, number, number, number, number] | null) => {
    const solids = [solid(box3(-0.7, -0.9, 4.94, 0.7, pad, 6.06))];
    if (kerb) solids.push(solid(box3(...kerb)));
    const level = flatLevel(solids, [], xslope(deg));
    const w = setup([spawn(901, at(0, 0, 9), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.001, -3), level) as B;
    const ctx = w.ctx();
    const from = { x: 0, y: pad + 0.001, z: 5.5 };
    const land = landingFor(ctx, from, { x: 0, y: 0.001, z: 0 });
    return { ok: leapClear(ctx, from, land, [w.phantoms[0], w.player]), land, ctx };
  };
  // (the Mechanics Lead's ruling on the rested pose: a kerb a walker can step up is SUPPORT — the body is planned standing on
  //  it. What these cases guard is unchanged: the landed body overlaps no solid, and physics never moves it)
  const standsOn = (r: ReturnType<typeof plan>) => {
    expect(r.ok).toBe(true);
    const ph = r.ctx.physics, q = { ...r.land };
    expect(ph.querySolids({ min: { x: q.x - 0.35, y: q.y, z: q.z - 0.35 }, max: { x: q.x + 0.35, y: q.y + 1.7, z: q.z + 0.35 } }).length).toBe(0);
    const body = { pos: q, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    for (let n = 0; n < 60; n++) {
      body.vel.y -= 20 / 60;
      ph.moveAndCollide(body, 1 / 60, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    }
    expect(Math.hypot(q.x - r.land.x, q.y - r.land.y, q.z - r.land.z), 'physics leaves the landed body where it was planned').toBeLessThan(0.02);
  };
  it('the reviewer’s 12° case: a 9 cm solid kerb under the downhill corner of the planned landing: it stands on it, unmoved', () => {
    standsOn(plan(12, 0.16, [-0.49, -1, 0.83, -0.2, 0.09, 1.28]));
  });
  it('…and one taller than a step there is refused', () => {
    expect(plan(12, 0.16, [-0.49, -1, 0.83, -0.2, 0.5, 1.28]).ok).toBe(false);
  });
  it('the reviewer’s 38° case: a 30 cm kerb (pad 0.25): it stands clear of it, unmoved', () => {
    const k = 0.3 - 0.2 * Math.tan(rad(38)); // (the kerb's top: 0.30 m over the terrain at its high edge, x = −0.2)
    standsOn(plan(38, 0.25, [-0.49, -1, 0.83, -0.2, k, 1.28]));
  });
  it('the reviewer’s 35° case: a 20 cm kerb (pad 0.25): it stands clear of it, unmoved', () => {
    const k = 0.2 - 0.2 * Math.tan(rad(35));
    standsOn(plan(35, 0.25, [-0.49, -1, 0.83, -0.2, k, 1.28]));
  });
  it('control: the same slopes with no kerb are clear (the terrain allowance itself)', () => {
    expect(plan(12, 0.16, null).ok).toBe(true);
  });

  // the matrix: solid kerbs of 0.09 / 0.2 / 0.3 / 0.45 / 0.6 / 1.0 m under each corner on 5° / 12° / 30°: any landing whose
  // UNLIFTED body touches a solid (or whose sweep does) is refused
  for (const deg of [5, 12, 30]) for (const hgt of [0.09, 0.2, 0.3, 0.45, 0.6, 1.0]) {
    it(`${deg}°, a ${hgt} m solid kerb under each corner of the landing: no admitted plan puts the unlifted body in a solid`, () => {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const cx = sx * 0.33, cz = 1.1 + sz * 0.33;
        const top = cx * Math.tan(rad(deg)) + hgt;
        const r = plan(deg, Math.max(0.16, 5.5 * 0 + 0.16), [cx - 0.12, top - 3, cz - 0.12, cx + 0.12, top, cz + 0.12]);
        if (!r.ok) continue;
        // admitted: the unlifted landing box (and every sample on the way) is free of solids
        const raw = { min: { x: r.land.x - 0.35, y: r.land.y + 0.03, z: r.land.z - 0.35 }, max: { x: r.land.x + 0.35, y: r.land.y + 1.7, z: r.land.z + 0.35 } };
        expect(r.ctx.physics.querySolids(raw).length, `corner (${sx}, ${sz}): admitted with its unlifted body in the kerb`).toBe(0);
      }
    });
  }
});

describe('the planned landing and the real leap agree', () => {
  for (const deg of [5, 8, 12, 30]) {
    it(`${deg}°: the actual leap ends at its planned landing (within a tick’s snap), never stopped short`, () => {
      const h = plane(deg);
      const w = setup([spawn(901, at(0, h(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, h(0, 0) + 0.01, 0), flatLevel([], [], h)) as B;
      const ph = w.phantoms[0] as B;
      w.run(0.2);
      alertOn(w, ph);
      // (the planned pose: the landing resting on the terrain as physics stands a body — its support under the centre and
      //  the corners at 0.9 of the half-width)
      const support = (q: Vec3) => {
        const t = w.sim.physics.terrain, r = 0.35 * 0.9;
        return Math.max(t.height(q.x, q.z), t.height(q.x + r, q.z + r), t.height(q.x + r, q.z - r), t.height(q.x - r, q.z + r), t.height(q.x - r, q.z - r));
      };
      let planned: Vec3 | null = null, leaps = 0, worst = 0, stopped = 0, prev = 'none', settle = -1, worstXZ = 0;
      for (let i = 0; i < 12 * 60 && leaps < 3; i++) {
        w.step();
        // (Sol: compared against an INDEPENDENT landing — 1.1 m short of where the target stands, from where the leap began —
        //  not the leap's own, possibly shortened, destination)
        if (ph.seq === 'leap' && prev !== 'leap') planned = landingFor(w.ctx(), ph.leapFrom, { ...w.player.pos });
        if (prev === 'leap' && ph.seq !== 'leap' && planned) {
          leaps++;
          if (ph.leapStopped) stopped++;
          worst = Math.max(worst, Math.hypot(ph.pos.x - planned.x, ph.pos.y - support(planned), ph.pos.z - planned.z));
          settle = 6; // (and 6 ticks into its recovery, after physics has resolved the landed body: still where it was planned)
        }
        if (settle > 0 && --settle === 0 && planned) worstXZ = Math.max(worstXZ, Math.hypot(ph.pos.x - planned.x, ph.pos.z - planned.z));
        prev = ph.seq;
      }
      expect(leaps, 'leaps made').toBeGreaterThan(0);
      expect(worstXZ, 'its recovery position (x / z) against the plan, 6 ticks in').toBeLessThanOrEqual(0.05);
      expect(stopped, 'leaps stopped short of the plan').toBe(0);
      expect(worst, 'the leap’s end against its plan').toBeLessThanOrEqual(0.05);
    });
  }
});

// ---- Sol's read of 1c631973: the landing pose, one sweep for planning and execution, walkability under the whole body
describe('Sol: the full body at its resting pose, the same sweep as the leap, walkability under the whole footprint', () => {
  const xs = (deg: number) => (x: number) => x * Math.tan(rad(deg));
  const pad = () => solid(box3(-0.7, -0.9, 4.94, 0.7, 0.16, 6.06));
  const planFrom = (level: ReturnType<typeof flatLevel>, playerAt = at(0, 0.001, -3), target = { x: 0, y: 0.001, z: 0 }) => {
    const w = setup([spawn(901, at(0, 0, 9), Math.PI, 'phantom', { groupId: 9 })], playerAt, level) as B;
    const ctx = w.ctx();
    const from = { x: 0, y: 0.161, z: 5.5 };
    const land = landingFor(ctx, from, target);
    return leapClear(ctx, from, land, [w.phantoms[0], w.player]);
  };
  it('(1) the landing pose: a solid lip 11 mm into the head of the body RESTING on its terrain support (12°) is refused', () => {
    expect(planFrom(flatLevel([pad(), solid(box3(-0.1, 1.757, 0.65, 0.1, 3, 0.76))], [], xs(12)))).toBe(false);
    expect(planFrom(flatLevel([pad()], [], xs(12))), 'control: no lip').toBe(true);
  });
  it('(1) the landing pose: the target himself standing raised over the landing at (0, 1.74, 0.43) — never landed inside', () => {
    expect(planFrom(flatLevel([pad()], [], xs(12)), at(0, 1.74, 0.43))).toBe(false);
  });
  it('(2) the same sweep as the real leap: a thin ledge on the path (x −.3….3, y to .676, z 3.22…3.43) is refused, as the leap would stop at it', () => {
    expect(planFrom(flatLevel([pad(), solid(box3(-0.3, -0.5, 3.22, 0.3, 0.676, 3.43))], [], xs(12)))).toBe(false);
  });
  it('(3) walkability under the whole body: a narrow 63° ridge under the leap’s line, its corners on flat ground, is not ridden (0.25 m terrain)', () => {
    const bank = (x: number, z: number) => { const d = Math.abs(x); return d < 0.25 && z >= 1.6 && z <= 4 ? (0.25 - d) * Math.tan(rad(63)) : 0; }; // (a 63° ridge 0.49 m high along the leap’s line x = 0 over z 1.6…4, where the arc dips under it: each sample’s centre on its crest, every corner (|x| 0.315) on flat ground, the landing flat)
    const fine = (h: (x: number, z: number) => number) => ({ ...flatLevel([pad()]), terrain: terrainFromFn(-30, -30, 0.25, 241, 241, h) });
    expect(planFrom(fine(bank) as B)).toBe(false);
    expect(planFrom(fine(() => 0) as B), 'control: flat').toBe(true);
  });
  it('an EMBEDDED pose on flat ground (feet 4 cm below it) is not ridden', () => {
    const w = setup([spawn(901, at(0, 0, 9), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.001, -3), flatLevel()) as B;
    expect(leapBodyFree(w.ctx(), { x: 0, y: -0.04, z: 2 }, [w.phantoms[0]])).toBe(false);
    expect(leapBodyFree(w.ctx(), { x: 0, y: 0.001, z: 2 }, [w.phantoms[0]])).toBe(true);
  });
});

describe('Sol r3: the full UNLIFTED landing box against solids', () => {
  // (at the height of the ground under its centre physics pushed the landed body 31 cm sideways out of the kerb, so it was refused;
  //  at the rested pose — the uphill terrain's height — it stands clear of the kerb and is not moved: the Mechanics Lead's ruling)
  it('a low kerb (top 2.5 cm) under the landing on a 12° cross-slope: the landed body stands clear of it and physics leaves it there', () => {
    const xs = (x: number) => x * Math.tan(rad(12));
    const pad = solid(box3(-0.7, -0.9, 4.94, 0.7, 0.16, 6.06));
    const run = (kerb: boolean) => {
      const level = flatLevel(kerb ? [pad, solid(box3(0.04, -0.2, 0.89, 0.5, 0.025, 1.31))] : [pad], [], xs);
      const w = setup([spawn(901, at(0, 0, 9), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.001, -3), level) as B;
      const ctx = w.ctx();
      const from = { x: 0, y: 0.161, z: 5.5 };
      const land = landingFor(ctx, from, { x: 0, y: 0.001, z: 0 }), q = { ...land }, body = { pos: q, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
      for (let n = 0; n < 60; n++) {
        body.vel.y -= 20 / 60;
        ctx.physics.moveAndCollide(body, 1 / 60, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      }
      expect(Math.hypot(q.x - land.x, q.y - land.y, q.z - land.z), 'moved by physics').toBeLessThan(0.02);
      return leapClear(ctx, from, land, [w.phantoms[0], w.player]);
    };
    expect(run(true)).toBe(true);
    expect(run(false), 'control: no kerb').toBe(true);
  });
});
