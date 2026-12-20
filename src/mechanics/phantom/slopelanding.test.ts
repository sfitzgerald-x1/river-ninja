// THE SLOPE-LANDING FIX (the Mechanics Lead's ruling (A)): on main a leap's body test sat 3 cm over the ground, so on
// ground sloping more than ~4–5° its uphill corners were "inside" the hill: every portal arrival near a player standing on
// a gentle slope was refused and the ground strike shortened to nothing and whiffed — he was untouchable. A leap's body
// test now RIDES walkable terrain under its footprint (up to TERRAIN_RIDE ≈ 0.42 m: the walk slope's rise over the body's
// radius); solids are never ridden, terrain rising more than that and terrain steeper than the walk limit still refuse.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { bodyFree, landingFor, leapClear, TERRAIN_RIDE } from './appear';
import { PHANTOM } from '../shared/tuning';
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
    expect(bodyFree(ctx, land, [w.phantoms[0], w.player], false)).toBe(false); // (main's test: its uphill corners in the hill)
    expect(leapClear(ctx, from, land, [w.phantoms[0], w.player])).toBe(true);
    expect(TERRAIN_RIDE).toBeGreaterThan(0.4);
    expect(TERRAIN_RIDE).toBeLessThan(0.45);
  });

  it('the forest’s real dead cell (journey seed 1, (−8.4, 620.4), 9° woods beside group 262): a leashed group arrives by portal and hits a player standing there', () => {
    // (on main before the fix: 8 strikes started in 16 s, 0 portal arrivals, 0 hits — every leap shortened to nothing)
    const L = buildJourney(1) as B;
    L.spawns.enemies = L.spawns.enemies.map((e: B) => (e.ambush?.pursue ? { ...e, ambush: { at: e.ambush.at, radius: e.ambush.radius } } : e));
    const g = L.spawns.enemies.filter((e: B) => e.class === 'phantom' && e.groupId === 262);
    expect(g.length).toBeGreaterThan(0);
    const ground = (x: number, z: number) => setupReal([], at(x, 80, z), L).sim.physics.groundHeight(x, z, 90).y;
    const y = ground(-8.4, 620.4);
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
    it('a 0.3 m SOLID kerb under one corner (solids are never ridden)', () => expect(check(flatLevel([solid(box3(0.2, 0, 0.7, 1.2, 0.3, 1.5))]))).toBe(false));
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
