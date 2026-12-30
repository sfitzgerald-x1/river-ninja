// THE WATCH, second version (watchV2.ts, `WATCH_V2_ON`, on by default) on the finished journey, seed 1: what stands there, that its
// bare stone cannot be climbed and its edges can, and that nothing else changes. Then the real player: up the stair, along the walk round its fallen
// flight and up its one sill, through all six lookouts, onto the gallery and onto the roof's peak, never inside a piece of it; the break and each of
// the two outside routes ten times over, his head never against anything; and not up the bare shaft.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { capExitProblems, slideTopProblems } from '../slideTop';
import { BAND_STEP, WATCH_V2 as W, WATCH_V2_TAGS as T, WATCH_V2_WHEEL as WHEEL, watchV2BreakHolds, watchV2Flights, watchV2Gap, watchV2Routes, watchV2Walk, type WatchHold } from './watchV2';
import { WATCH_V2_FIGHT } from './watchV2Fight';
import { WATCH_V2_ON } from './watchV2On';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { WATCH_V2_WOODS } from './watchV2Woods';

const LONG = 600_000;
type XZ = { x: number; z: number };

const build = (on: boolean): Level => {
  // (the wood above the switchbacks plants round what stands there: held off, so that only the watch differs)
  const [was, ronin, bodies] = [WATCH_V2_ON.on, RONIN_WAY_WOODS_ON.on, LANTERN_BODIES_ON.on]; // (the lanterns' bodies come last of all: lanternBodies.test.ts)
  WATCH_V2_ON.on = on;
  RONIN_WAY_WOODS_ON.on = false;
  LANTERN_BODIES_ON.on = false;
  try { return buildJourney(1); } finally { WATCH_V2_ON.on = was; RONIN_WAY_WOODS_ON.on = ronin; LANTERN_BODIES_ON.on = bodies; }
};
const FALLEN = W.broken.flight;
/** on lookout 4's side: `u` m out from the axis, `v` m along the stair's way (west, towards lookout 5) */
const north = (u: number, v: number): XZ => ({ x: W.x - v, z: W.z + u });
/** entries of the climbs' lists before this version, walks between two jumps and all: 62 on the four sides, 5 round the turret (54 stones built for them) */
const HOLDS_BEFORE = 67;
/** what no hold may have over it, however high */
const OVERHEAD = new Set<string>([T.stair, T.landing, T.bay, T.bayRoof, T.bracket]);
const isGuard = (s: Solid) => s.id <= W.guardFirstId && s.id >= W.guardLastId;
const inRange = (s: Solid) => (s.id <= W.firstId && s.id >= W.lastId) || isGuard(s);
/** the woods' (-4500 to -4899) and the fight's (-4900 to -4999), which the same switch builds: their own tests answer for them */
const neighbours = ({ id }: { id: number }) => [WATCH_V2_WOODS, WATCH_V2_FIGHT].some((q) => id <= q.firstId && id >= q.lastId);
const name = (s: Solid) => `${s.tag ?? s.material} #${s.id}`;
/** `u` m out from the axis on landing `k`'s side (1 west, 2 south, 3 east, 4 north ...) */
const out = (k: number, u: number): XZ => {
  const [x, z] = [[0, 1], [-1, 0], [0, -1], [1, 0]][k % 4];
  return { x: W.x + x * u, z: W.z + z * u };
};

describe('the watch, second version (seed 1)', () => {
  let off: Level, on: Level, mine: Solid[], ph: PhysicsWorld;
  beforeAll(() => {
    off = build(false);
    on = build(true);
    mine = on.solids.filter(inRange);
    ph = new PhysicsWorld(on);
  }, LONG);
  const tagged = (tag: string) => mine.filter((s) => s.tag === tag);
  const ground = ({ x, z }: XZ, from: number) => ph.groundHeight(x, z, from).y;

  it('is switched on by default; switched off, nothing of it exists', () => {
    expect(WATCH_V2_ON.on).toBe(true);
    const tags = new Set<string>(Object.values(T));
    expect(off.solids.filter((s) => inRange(s) || s.group === W.group || tags.has(s.tag ?? '')).map(name)).toEqual([]);
  });

  it("neither its bare stone nor its roofs, rails and waterworks are climbed; every piece has an id of its own from -4000 to -4499 (the guard's from -5300), and only the rock behind the fall, the guard and the gallery’s parapet away from the cornice shed him", () => {
    console.log(`THE WATCH: ${mine.length} solids, ids ${W.firstId} to ${Math.min(...mine.map((s) => s.id))}: ${Object.values(T).map((t) => `${t} ${tagged(t).length}`).join(', ')}`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBe(on.solids.filter((s) => s.group === W.group).length);
    for (const [first, part] of [[W.firstId, mine.filter((s) => !isGuard(s))], [W.guardFirstId, mine.filter(isGuard)]] as const) expect(part.map((s) => s.id).sort((a, b) => b - a)).toEqual(part.map((_, i) => first - i));
    expect(mine.filter((s) => isGuard(s) !== (s.tag === T.guard)).map(name)).toEqual([]);
    expect(mine.filter((s) => !!s.slideTop !== (s.tag === T.cliff || s.tag === T.guard || (s.tag === T.parapet && !(s.box.min.z > W.z && Math.abs((s.box.min.x + s.box.max.x) / 2 - W.x) <= W.parapetHold)))).map(name)).toEqual([]);
    // #816 rule: no plain face is climbable — only ladders, vines, ropes and nets; every hold is caught by its edge alone
    expect(mine.filter((s) => s.climbable).map(name)).toEqual([]);
  });

  /** his body at `p`, its feet at `y`, `up` m high */
  const body = (p: XZ, y: number, up: number) => box3(p.x - 0.35, y + 0.02, p.z - 0.35, p.x + 0.35, y + up, p.z + 0.35);
  /** hold by hold from a floor at `was`: its top, its room, the sky over it and over the place he jumps from */
  const checkHolds = (what: string, holds: WatchHold[], was: number): void => {
    for (const [i, h] of holds.entries()) {
      const at = `${what}, hold ${i} at ${h.top}`;
      expect(h.top - was, at).toBeLessThanOrEqual(BAND_STEP + 1e-6);
      const hit = ph.groundHeight(h.on.x, h.on.z, h.top + 0.05);
      expect(hit.y, `${at}: its top`).toBeCloseTo(h.top, 2);
      expect(hit.solid && inRange(hit.solid) && !hit.solid.slideTop && hit.solid.tag !== T.stair, `${at}: ${hit.solid && name(hit.solid)}`).toBe(true);
      expect(ph.querySolids(body(h.on, h.top, 2.2)).map(name), `${at}: 2.2 m free over it`).toEqual([]);
      if (!h.walk) {
        expect(ph.querySolids(body(h.on, h.top, 60)).filter((s) => OVERHEAD.has(s.tag ?? '')).map(name), `${at}: no floor, tread or lookout's roof over it`).toEqual([]);
        // (a plain jump lifts his feet 2.2 m, so his head 3.9 m)
        expect(ground(h.from, was + 0.05), `${at}: where he jumps from`).toBeCloseTo(was, 2);
        expect(ph.querySolids(body(h.from, was, 3.95)).map(name), `${at}: a whole jump free over the take-off`).toEqual([]);
      }
      was = h.top;
    }
  };

  it('has just two ways up its outside, parts of the building under open sky, and at most 16 holds in all', () => {
    const routes = watchV2Routes(), crossing = watchV2BreakHolds();
    expect(routes.map((r) => r.name)).toEqual(['beams', 'cornice']);
    const all = [...routes.flatMap((r) => r.holds), ...crossing], built = all.flatMap((h) => h.pieces);
    console.log(`THE WATCH, climbing holds: ${HOLDS_BEFORE} before, ${all.length} now (${built.length} built for it, 54 before): ${routes.map((r) => `${r.name} ${r.holds.length}`).join(', ')}, the break ${crossing.length}`);
    expect(all.length).toBeLessThanOrEqual(16);
    expect(all.length).toBeLessThan(HOLDS_BEFORE / 4);
    // (every band, ledge and sill there is belongs to one of these: no loose stone is left)
    expect(built.length).toBe([T.band, T.ledge, T.breakSill].flatMap(tagged).length);
    for (const r of routes) checkHolds(r.name, r.holds, W.landings[r.from - 1].y);
    // each one built stands at least 0.8 m clear of the drum behind it (the block on the gallery's rim has none)
    for (const { box: { min, max }, tag } of built) {
      if (max.y > W.gallery.y) continue;
      const drum = W.drums.find((d) => max.y < d.top - 0.1)?.r ?? W.drums[W.drums.length - 1].r;
      const far = Math.max(Math.abs(min.x - W.x), Math.abs(max.x - W.x), Math.abs(min.z - W.z), Math.abs(max.z - W.z));
      expect(far - drum, `${tag}, top ${max.y}: clear of the wall`).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('has lost its fifth flight: 0.9 m of walk along the shaft is left, nothing over it, and one sill at its end', () => {
    const [lo, hi] = [W.landings[FALLEN - 1].y, W.landings[FALLEN].y];
    expect([lo, hi]).toEqual([68.5, 73]);
    expect(watchV2Gap()).toBeGreaterThan(10);
    expect(tagged(T.stair).filter((s) => s.box.max.y > lo + 1e-3 && s.box.max.y < hi - 1e-3).map(name)).toEqual([]);
    expect([tagged(T.broken).length, tagged(T.breakSill).length, tagged(T.breakRubble).length, tagged(T.breakRail).length]).toEqual([3, 1, 3, 2]);
    // the turret is gone: nothing sheer stands in the gap
    expect(mine.filter((s) => s.tag === 'watch-turret').map(name)).toEqual([]);

    const { walk: Q } = W.broken, { steps } = watchV2Walk(), course = tagged(T.breakWalk);
    expect(course.length).toBe(Q.n);
    // (KNOWN: the lookouts stand a quarter turn apart, and past lookout 5's edge its floor and the sixth flight hang over the wall: no 135 degrees)
    console.log(`THE WATCH, the walk round the break: ${(Q.a1 - Q.a0 + (2 * Q.disc * 180) / Math.PI / Q.r).toFixed(1)} degrees of the shaft, ${lo} to ${steps[steps.length - 1].y} m`);
    let was: number = lo;
    for (const p of steps) { expect(p.y - was).toBeLessThanOrEqual(0.35); was = p.y; }
    expect(was).toBeCloseTo(70.6, 3);
    for (let a = Q.a0; a <= Q.a1; a += 0.5) for (let r = 8.03; r <= 8.9; r += 0.145) {
      const p = { x: W.x - Math.sin((a * Math.PI) / 180) * r, z: W.z + Math.cos((a * Math.PI) / 180) * r }, y = ground(p, 70.65);
      const at = `${a.toFixed(1)} degrees, ${r.toFixed(2)} m out`;
      expect(y, `${at}: the walk`).toBeGreaterThan(68.6);
      // (up to the gallery's beams, 6 m over it)
      const over = ph.querySolids(box3(p.x - 0.01, y + 0.02, p.z - 0.01, p.x + 0.01, 76.7, p.z + 0.01)).filter((s) => s.tag !== T.breakWalk && s.tag !== T.breakSill);
      expect(over.map(name), `${at}: over it`).toEqual([]);
    }
    const end = steps[steps.length - 1].y;
    expect(tagged(T.breakSill)[0].box.max.y - end).toBeCloseTo(2.4, 3);
    checkHolds('the break', watchV2BreakHolds(), end);
    // the rubble and the torn rail: on lookout 4's floor, on his left as he goes to the break, out of his way
    for (const s of [...tagged(T.breakRubble), ...tagged(T.breakRail)]) {
      expect(s.box.min.y, name(s)).toBeGreaterThanOrEqual(lo);
      expect(s.box.min.z, name(s)).toBeGreaterThan(north(10, 0).z);
      expect(s.box.max.x, name(s)).toBeLessThan(north(0, 0.8).x);
    }
  });

  it('touches no other solid, and its feet are in the ground', () => {
    // (the fight's well stands inside the ring built for it here)
    const others = on.solids.filter((s) => !inRange(s) && !neighbours(s));
    const hits = mine.flatMap((m) => others.filter((s) => !(m.tag === T.cliff && s.tag === 'ledge-cap') && s.box.min.x < m.box.max.x && s.box.max.x > m.box.min.x && s.box.min.y < m.box.max.y && s.box.max.y > m.box.min.y && s.box.min.z < m.box.max.z && s.box.max.z > m.box.min.z).map((s) => `${name(m)}: ${name(s)}`));
    expect(hits).toEqual([]);
    const feet: number[] = [W.foot, W.wheel.foot, W.cliff.foot];
    for (const s of mine) {
      const { min, max } = s.box;
      let [lo, hi] = [Infinity, -Infinity];
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const h = ph.terrainHeight(min.x + ((max.x - min.x) * i) / 8, min.z + ((max.z - min.z) * j) / 8);
        [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
      }
      if (feet.includes(min.y)) expect(lo, `${name(s)}: its foot hangs free`).toBeGreaterThan(min.y + 0.1);
      // (room for him under everything else, over the cliff in the north too)
      else if (!hidden(s)) expect(min.y - hi, `${name(s)}: over the ground`).toBeGreaterThan(1.8);
    }
  });
  /** (inside the lowest drums, over ground he never stands on) */
  const hidden = (s: Solid) => s.tag === T.shaft || s.tag === T.footing;

  it('tapers from 9 m to 7.5 m and carries a clear, level gallery of 10 m with the well in its middle', () => {
    const drums = tagged(T.shaft).map(({ box: { min, max } }) => ({ r: (max.x - min.x) / 2, x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, y0: min.y, y1: max.y }));
    expect(drums[0].r).toBeCloseTo(9, 3);
    expect(drums[drums.length - 1].r).toBeCloseTo(7.5, 3);
    drums.forEach((d, i) => {
      expect([d.x, d.z]).toEqual([108, 514]);
      if (i) expect([d.y0, d.r < drums[i - 1].r]).toEqual([drums[i - 1].y1, true]);
    });
    const [floor] = tagged(T.gallery);
    expect((floor.box.max.x - floor.box.min.x) / 2).toBeCloseTo(10.7, 3);
    expect(floor.box.max.y).toBeCloseTo(77.6, 3);
    // (between the well and the rim, 3 m up: nothing but the roof's eight posts)
    const blocks = new Set<string>();
    for (let a = 0; a < 360; a += 3) for (let r = 2; r <= 9.2; r += 0.3) {
      const x = W.x + Math.cos((a * Math.PI) / 180) * r, z = W.z + Math.sin((a * Math.PI) / 180) * r;
      expect(ground({ x, z }, 78)).toBeCloseTo(77.6, 3);
      for (const s of ph.querySolids(box3(x - 0.05, 77.65, z - 0.05, x + 0.05, 80.6, z + 0.05))) blocks.add(s.tag ?? '');
    }
    expect([...blocks]).toEqual([T.post]);
    const [well] = tagged(T.well);
    expect((well.box.max.x - well.box.min.x) / 2).toBeCloseTo(1.5, 3);
    expect(tagged(T.parapet).every((s) => Math.abs(s.box.max.y - s.box.min.y - 0.55) < 2e-3)).toBe(true);
  });

  it('has six lookouts, 4 m deep landings and steps of at most 0.35 m', () => {
    expect(tagged(T.bay).map((s) => s.box.max.y)).toEqual([55, 59.5, 64, 68.5, 73, 77]);
    expect(tagged(T.cover).length).toBe(18);
    for (const l of tagged(T.landing).slice(0, 6)) expect([l.box.max.x - l.box.min.x, l.box.max.z - l.box.min.z].some((v) => Math.abs(v - 4) < 2e-3)).toBe(true);
    for (const { steps } of watchV2Flights()) for (let j = 1; j < steps.length; j++) expect(steps[j].y - steps[j - 1].y).toBeLessThanOrEqual(0.35);
  });

  it('has a solid, swept roof in courses he can walk, from 81.2 m to its peak at 86 m', () => {
    const roof = tagged(T.roof).sort((a, b) => a.box.max.y - b.box.max.y);
    expect(roof[0].box.min.y).toBeCloseTo(81.2, 3);
    expect((roof[0].box.max.x - roof[0].box.min.x) / 2).toBeCloseTo(8.2, 3);
    expect(roof[roof.length - 1].box.max.y).toBeCloseTo(86, 3);
    expect(roof.length).toBeGreaterThanOrEqual(9);
    expect(roof.length).toBeLessThanOrEqual(12);
    for (let i = 1; i < roof.length; i++) {
      expect(roof[i].box.min.y).toBeCloseTo(roof[i - 1].box.max.y, 3);
      // (a step he walks up is at most 0.4 m)
      expect(roof[i].box.max.y - roof[i - 1].box.max.y).toBeLessThan(0.4);
    }
    // steeper course by course, and its broad eave stands out past the posts
    const r = roof.map((s) => (s.box.max.x - s.box.min.x) / 2), treads = r.slice(1).map((v, i) => r[i] - v);
    treads.forEach((v, i) => { expect(v).toBeGreaterThan(0); if (i) expect(v).toBeLessThanOrEqual(treads[i - 1] + 2e-3); });
    expect(r[0] - (W.posts.at + W.posts.r)).toBeGreaterThan(1.2);
    expect(roof.every((s) => !s.climbable && !s.slideTop)).toBe(true);
  });

  it('has a roof on two posts over each lookout, 3.5 m over its floor, open between the cover and the roof', () => {
    const roofs = tagged(T.bayRoof).sort((a, b) => a.box.min.y - b.box.min.y), bays = tagged(T.bay).sort((a, b) => a.box.max.y - b.box.max.y);
    expect(roofs.length).toBe(6);
    const corner = tagged(T.post).filter((s) => s.shape !== 'cylinder');
    expect(corner.length).toBe(12);
    expect(tagged(T.bracket).length).toBe(6 * 2 * 2 + 4 * W.corbel.n);
    roofs.forEach((roof, i) => {
      const { y, r1 } = W.landings[i], b = bays[i].box, lip = r1 + W.bay.deep;
      expect(roof.box.min.y - y, `lookout ${i + 1}`).toBeCloseTo(3.5, 3);
      // out past the lip and both sides; inwards at most 0.35 m short of the landing (the fifth)
      const c = { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 }, long = W.bay.deep / 2 - 0.36;
      const [ox, oz] = [Math.sign(Math.round(c.x - W.x)), Math.sign(Math.round(c.z - W.z))];
      for (const u of [-long, W.bay.deep / 2 + 0.1]) for (const v of [-2.1, 2.1]) {
        const x = c.x + ox * u + oz * v, z = c.z + oz * u + ox * v;
        expect(x > roof.box.min.x && x < roof.box.max.x && z > roof.box.min.z && z < roof.box.max.z, `lookout ${i + 1}, (${u}, ${v})`).toBe(true);
      }
      const posts = corner.filter((s) => Math.abs(s.box.max.y - roof.box.min.y) < 2e-3);
      expect(posts.map((s) => s.box.min.y), `lookout ${i + 1}: its posts stand on the cover`).toEqual([y + W.bay.cover, y + W.bay.cover].map((v) => expect.closeTo(v, 3)));
      // clear shots, straight out and to both sides, from a kneeling to a standing eye
      // (what the lookout itself has in the way. KNOWN: the wheel's axle, 56.25 m high, crosses the first one's lowest line straight out)
      const eye = out(i + 1, lip - 0.8);
      for (const h of [1.1, 1.6, 2.4]) for (const deg of [-90, -60, -30, 0, 30, 60, 90]) {
        const a = Math.atan2(oz, ox) + (deg * Math.PI) / 180;
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        const blocks = new Set<string>();
        for (let t = 0; t <= 4; t += 0.1) for (const s of ph.querySolids(box3(eye.x + dx * t - 0.05, y + h - 0.05, eye.z + dz * t - 0.05, eye.x + dx * t + 0.05, y + h + 0.05, eye.z + dz * t + 0.05))) if (s.tag !== T.axle) blocks.add(name(s));
        expect([...blocks], `lookout ${i + 1}, ${h} m up, ${deg} degrees`).toEqual([]);
      }
    });
  });

  it("has posts along the stair's outer edge and corbels under it, and leaves his way up the middle free", () => {
    const rail = tagged(T.rail);
    expect(rail.length).toBe(5 * W.rail.n);
    const steps = watchV2Flights().filter((_, k) => k !== FALLEN).flatMap((f) => f.steps);
    for (const s of rail) {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2, top = s.box.max.y - W.rail.height;
      const p = steps.filter((q) => Math.abs(q.y - top) < 2e-3).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      expect(p && Math.hypot(p.x - x, p.z - z), `${name(s)}: on its step's edge`).toBeCloseTo(p.y < W.rail.low ? W.rail.lowAt : W.rail.at, 2);
      expect(Math.hypot(x - W.x, z - W.z), `${name(s)}: the outer one`).toBeGreaterThan(Math.hypot(p.x - W.x, p.z - W.z) + 1.4);
    }
    const inWay = new Set<string>();
    for (const p of steps) for (const s of ph.querySolids(box3(p.x - 0.7, p.y + 0.4, p.z - 0.7, p.x + 0.7, p.y + 1.72, p.z + 0.7))) if ([T.rail, T.bracket, T.bayRoof, T.post].some((t) => t === s.tag)) inWay.add(name(s));
    expect([...inWay]).toEqual([]);
  });

  it('has a wheel clear of the first lookout, on an axle and a frame of its own', () => {
    expect(WHEEL).toEqual({ center: { x: 88.5, y: 55.2, z: 514 }, r: 5.8, paddleWidth: 1.8 });
    const bay = tagged(T.bay).find((s) => s.box.max.y === 55)!, half = WHEEL.paddleWidth / 2;
    expect(bay.box.min.x).toBeCloseTo(93.8, 3);
    // (1.4 m from the wheel's middle plane; its paddles reach 0.9 m nearer, to 1.1 m from the lookout)
    expect(bay.box.min.x - WHEEL.center.x).toBeGreaterThanOrEqual(1.4);
    expect(bay.box.min.x - (WHEEL.center.x + half)).toBeGreaterThan(1.05);
    const [axle] = tagged(T.axle);
    expect(tagged(T.axle).length).toBe(1);
    expect([(axle.box.min.y + axle.box.max.y) / 2, (axle.box.min.z + axle.box.max.z) / 2]).toEqual([expect.closeTo(WHEEL.center.y, 3), expect.closeTo(514, 3)]);
    expect(axle.box.min.x < WHEEL.center.x - half && axle.box.max.x > WHEEL.center.x).toBe(true);
    expect(tagged(T.frame).length).toBe(6);
    // nothing solid where it turns but its axle
    const c = WHEEL.center;
    const swept = on.solids.filter(({ box: b }) => b.max.x > c.x - half && b.min.x < c.x + half && Math.hypot(Math.max(b.min.y - c.y, 0, c.y - b.max.y), Math.max(b.min.z - c.z, 0, c.z - b.max.z)) < WHEEL.r);
    expect([...new Set(swept.map((s) => s.tag))].sort()).toEqual([T.axle]);
  });

  it('has an undershot wheel: its lowest paddle is under the river, its top far below the lip', () => {
    const { center: c, r } = WHEEL, low = c.y - r, half = WHEEL.paddleWidth / 2;
    const river = on.rivers.filter((q) => q.flow > 0 && Math.abs(q.surfaceY[0] - fall().foot.y) <= 0.5 && Math.hypot(q.points[0].x - fall().foot.x, q.points[0].y - fall().foot.z) < 12);
    expect(river.length, 'the reach the fall pours into').toBe(1);
    expect(low).toBeLessThan(river[0].surfaceY[0]);
    expect(c.y + r).toBeLessThan(fall().lip.y);
    // (how much of the paddles' width the water really covers: printed, the wheel's place is the lead's)
    const wet = [-1, -0.5, 0, 0.5, 1].map((k) => { const x = c.x + k * half, w = ph.waterAt(x, c.z); return `x ${x.toFixed(2)}: ${w ? `water ${w.surfaceY.toFixed(2)}, ${w.depth.toFixed(2)} deep` : 'dry'}, ground ${ph.terrainHeight(x, c.z).toFixed(2)}`; });
    console.log(`THE WATCH, the wheel's lowest paddle at ${low.toFixed(2)}: ${wet.join('; ')}`);
  });

  /** the fall below the Ronin's: its lip on the row z 538 */
  const fall = () => on.falls!.find((f) => Math.abs(f.lip.z - 538) < 2 && f.lip.x > 66 && f.lip.x < 92)!;

  it('has no flume and no sluice: nothing of it stands in the fall or before it', () => {
    expect(mine.filter((s) => s.tag === 'watch-flume' || s.tag === 'watch-sluice').map(name)).toEqual([]);
    expect(Object.values(T).filter((t) => /flume|sluice/.test(t))).toEqual([]);
    const { lip, halfWidth: w } = fall();
    const before = mine.filter(({ box: b }) => b.max.x > Math.min(78, lip.x - w) && b.min.x < Math.max(88, lip.x + w) && b.max.z > 521 && b.min.z < lip.z);
    expect(before.map(name)).toEqual([]);
  });

  it('leaves the whole fall in sight from (86, 422) and from the foot of the tower', () => {
    /** the segment a-b meets the solid's box (a cylinder's too: never less than the solid) */
    const meets = ({ box: { min, max } }: Solid, a: Vec3, b: Vec3): boolean => {
      let [t0, t1] = [0, 1];
      for (const k of ['x', 'y', 'z'] as const) {
        const d = b[k] - a[k];
        if (Math.abs(d) < 1e-9) { if (a[k] < min[k] || a[k] > max[k]) return false; continue; }
        const [p, q] = [(min[k] - a[k]) / d, (max[k] - a[k]) / d];
        [t0, t1] = [Math.max(t0, Math.min(p, q)), Math.min(t1, Math.max(p, q))];
      }
      return t0 <= t1;
    };
    const { lip, foot, halfWidth: w } = fall();
    const grid = (x0: number, x1: number, z: number): Vec3[] => Array.from({ length: 21 * 12 }, (_, i) => ({ x: x0 + ((x1 - x0) * (i % 21)) / 20, y: foot.y + 0.2 + ((lip.y - foot.y - 0.3) * Math.floor(i / 21)) / 11, z }));
    // (the tower's foot: on the meadow, just outside the closed first flight, on the fall's side)
    for (const [from, at] of [['(86, 422)', { x: 86, z: 422 }], ["the tower's foot", { x: 97, z: 522.5 }]] as const) {
      const eye: Vec3 = { x: at.x, y: ph.terrainHeight(at.x, at.z) + 1.6, z: at.z };
      const blocks = (to: Vec3) => mine.filter((s) => meets(s, eye, to));
      // the water itself, bank to bank
      const water = grid(lip.x - w, lip.x + w, lip.z - 1);
      expect([...new Set(water.flatMap(blocks).map(name))], `${from}: the curtain`).toEqual([]);
      // the plane z 530, x 78 ... 88, before it. KNOWN: from (86, 422) the wheel's axle and frame (the wheel's place is the lead's) cross its last
      // 2.3 m, east of the water
      const plane = grid(78, 88, 530);
      expect([...new Set(plane.filter((q) => q.x < 85.7).flatMap(blocks).map(name))], `${from}: z 530`).toEqual([]);
      expect(plane.flatMap(blocks).filter((s) => s.tag !== T.axle && s.tag !== T.frame).map(name), `${from}: z 530, all of it`).toEqual([]);
      // (ground, trees and all the rest that was there before: printed, not the Watch's)
      const open = water.filter((q) => ph.lineOfSight(eye, q)).length;
      console.log(`THE WATCH, from ${from}: ${open} of ${water.length} points of the curtain in sight past the ground and everything else`);
    }
  });

  it('closes the way over the lip with one sheer rock face BEHIND the water, up to 94 m', () => {
    const cliff = tagged(T.cliff), { lip, halfWidth: w } = fall();
    expect(cliff.length).toBe(1);
    const [{ box: { min, max }, ...rock }] = cliff;
    expect(rock).toMatchObject({ material: 'stone', climbable: false, slideTop: true });
    expect([min.x, max.x, max.y]).toEqual([68, 98, 95.5]);
    // (one smooth box: no edge between its foot, under the basin's floor, and its top)
    expect(min.y).toBeLessThan(ph.terrainHeight(lip.x, lip.z - 2));
    // behind the lip's row, so the curtain hangs clear before it; and too near to it for his body (0.7 m) to stand between
    expect(min.z).toBeGreaterThan(lip.z);
    expect(min.z - lip.z).toBeLessThan(0.7);
    // from bank to bank (the curtain's outer strands meet the bank's own rock)
    expect(min.x).toBeLessThan(lip.x - w + 0.6);
    expect(max.x).toBeGreaterThan(lip.x + w);
    const ofMine = (l: string[]) => l.filter((p) => p.startsWith(`solid ${cliff[0].id} `));
    expect(ofMine(slideTopProblems(on))).toEqual([]);
    expect(ofMine(capExitProblems({ ...on, solids: [...on.solids.filter((s) => !s.slideTop), ...cliff] }, ph))).toEqual([]);
  });

  it('has a guard along the outer edge of its five standing flights: arrows and sight pass it, no gap is half as wide as a body, and the stair is no narrower', () => {
    const guard = tagged(T.guard).filter((s) => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) > 0.05), mid = ({ box: { min, max } }: Solid): XZ => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
    expect(tagged(T.guard).filter((s) => !s.openRail).map(name)).toEqual([]);
    watchV2Flights().forEach(({ steps }, k) => {
      const bare: string[] = [];
      steps.slice(1).forEach((p, i) => {
        const a = steps[i], b = steps[Math.min(steps.length - 1, i + 2)], d = Math.hypot(b.x - a.x, b.z - a.z), s0 = Math.sign((b.z - a.z) * (p.x - W.x) - (b.x - a.x) * (p.z - W.z));
        for (const side of [1, -1]) {
          const e = { x: p.x + (side * s0 * (b.z - a.z) * W.guard.at) / d, z: p.z - (side * s0 * (b.x - a.x) * W.guard.at) / d };
          // (a body is 0.7 m wide: a stake within half of that to either side of every step's edge, up to waist height over it)
          const held = guard.some((s) => Math.hypot(mid(s).x - e.x, mid(s).z - e.z) < 0.35 && s.box.max.y > p.y + 0.9 && s.box.min.y < p.y + 0.3);
          // outward every standing flight but the low steps over the meadow; inward only the last, the others' treads touch the shaft
          const wants = k !== FALLEN && (side > 0 ? p.y >= W.ground + W.guard.low + 0.2 : k === W.landings.length - 1 && p.y <= W.guard.innerTo);
          if (held !== wants && !(side > 0 && !k && p.y < W.ground + W.guard.low + 0.6) && !(side < 0 && Math.abs(p.y - W.guard.innerTo) < 0.3)) bare.push(`flight ${k + 1}, step ${i + 1}, ${side > 0 ? 'outside' : 'inside'}: ${held ? 'held' : 'bare'}`);
        }
      });
      expect(bare).toEqual([]);
    });
    // (no nearer to his way than the posts)
    for (const s of guard) expect(Math.min(...watchV2Flights().flatMap((f) => f.steps).filter((p) => Math.abs(p.y + 0.9 - s.box.max.y) < 0.6).map((p) => Math.hypot(p.x - mid(s).x, p.z - mid(s).z))), name(s)).toBeGreaterThan(1.25);
  });

  describe('the real player', () => {
    const start = (from: XZ, yaw: number, y?: number): { sim: Sim; p: Player } => {
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: from.x, y: (y ?? sim.physics.terrainHeight(from.x, from.z)) + 0.02, z: from.z }, yaw, autoRespawn: false });
      sim.add(p);
      return { sim, p };
    };
    const where = (p: Player) => `(${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.body.mode}`;
    /** one tick towards `to` (`stick` 0: he stands); he must not be inside anything afterwards */
    const step = (sim: Sim, p: Player, to: XZ, stick: number, jump: { down?: boolean; press?: boolean; sprint?: boolean; dash?: boolean } = {}): void => {
      const i = emptyInput();
      i.cameraYaw = yawOf({ x: to.x - p.pos.x, y: 0, z: to.z - p.pos.z });
      i.move = { x: 0, y: stick };
      i.down.forward = stick > 0;
      i.down.jump = !!jump.down;
      i.pressed.jump = !!jump.press;
      i.down.sprint = !!jump.sprint;
      i.down.dodge = i.pressed.dodge = !!jump.dash;
      sim.step(i, FIXED_DT);
      const { x, y, z } = p.pos, r = 0.35 - 0.02;
      const inside = sim.physics.querySolids(box3(x - r, y + 0.03, z - r, x + r, y + p.body.height - 0.03, z + r)).filter(inRange);
      if (inside.length) throw new Error(`he is inside ${name(inside[0])} at ${where(p)}`);
    };
    const dist = (p: Player, to: XZ) => Math.hypot(p.pos.x - to.x, p.pos.z - to.z);
    const go = (sim: Sim, p: Player, to: XZ, stick: number, near: number): void => {
      for (let k = 0; dist(p, to) > near; k++) {
        if (k > 600) throw new Error(`not at (${to.x.toFixed(2)}, ${to.z.toFixed(2)}) in 10 s: ${where(p)}`);
        step(sim, p, to, stick);
      }
    };
    const WALK = 0.45;
    /** What went wrong on the way: his head against a piece of the Watch, a fall under the hold he left, a hang he did not get out of */
    interface Trouble { head: string[]; falls: string[]; hangs: string[] }
    const watch = (sim: Sim, p: Player): Trouble => {
      const t: Trouble = { head: [], falls: [], hangs: [] }, { physics } = sim, move = physics.moveAndCollide.bind(physics);
      physics.moveAndCollide = (...a) => {
        const c = move(...a);
        if (c.ceiling && inRange(c.ceiling)) t.head.push(`${name(c.ceiling)} at ${where(p)}`);
        return c;
      };
      return t;
    };
    /** hold by hold from a floor at `was`, with forward and jump alone: one plain jump at each, and jump once more in the hang. `off`: how far
     *  beside the best place he jumps from */
    const climb = (sim: Sim, p: Player, what: string, holds: WatchHold[], was: number, t: Trouble, off: XZ = { x: 0, z: 0 }): void => {
      holds.forEach((h, i) => {
        const at = `${what}, hold ${i} at ${h.top}`;
        go(sim, p, { x: h.from.x + off.x, z: h.from.z + off.z }, 0.3, 0.1);
        for (let k = 0; k < 15; k++) step(sim, p, h.on, 0);
        let hang = 0, low = p.pos.y;
        if (h.walk) go(sim, p, h.on, WALK, 0.15);
        else for (let k = 0; k < 240 && !(p.body.grounded && p.pos.y > h.top - 0.1); k++) {
          step(sim, p, h.on, 1, { down: true, press: k === 0 || (p.body.mode === 'ledgeHang' && k % 10 === 0) });
          low = Math.min(low, p.pos.y);
          hang = p.body.mode === 'ledgeHang' ? hang + 1 : 0;
          if (hang === 60) t.hangs.push(`${at}: ${where(p)}`);
        }
        for (let k = 0; k < 15; k++) step(sim, p, h.on, 0);
        if (Math.min(low, p.pos.y) < Math.min(was, h.top) - 0.5) t.falls.push(`${at}: down to ${Math.min(low, p.pos.y).toFixed(2)}`);
        expect(p.body.grounded, `${at}: ${where(p)}`).toBe(true);
        expect(p.pos.y, `${at}: ${where(p)}`).toBeCloseTo(h.top, 1);
        was = h.top;
      });
    };
    /** from lookout 4's floor along the walk, up the sill and on to lookout 5's floor */
    const crossBreak = (sim: Sim, p: Player, t: Trouble, off?: XZ): void => {
      const { steps, line } = watchV2Walk();
      for (const q of line) {
        go(sim, p, q, WALK, 0.25);
        if (p.pos.y < W.landings[FALLEN - 1].y - 0.1) t.falls.push(`off the walk: ${where(p)}`);
      }
      climb(sim, p, 'the break', watchV2BreakHolds(), steps[steps.length - 1].y, t, off);
    };
    const RUNS = Array.from({ length: 10 }, (_, i) => i);
    /** run `i`'s own offset, up to 8 cm to every side */
    const aside = (i: number): XZ => ({ x: 0.08 * Math.cos(i * 2.4), z: 0.08 * Math.sin(i * 2.4) });
    /** ten runs, each with an offset of its own: all of them must arrive, and nothing may go wrong on any */
    const tenOutOfTen = (what: string, run: (i: number) => Trouble): void => {
      const bad: string[] = [];
      for (const i of RUNS) {
        try {
          const t = run(i);
          for (const k of ['head', 'falls', 'hangs'] as const) if (t[k].length) bad.push(`run ${i}, ${k} ${t[k].length}: ${t[k][0]}`);
        } catch (e) { bad.push(`run ${i}: ${(e as Error).message}`); }
      }
      console.log(`THE WATCH, ${what}: ${RUNS.length - new Set(bad.map((b) => b.split(/[,:]/)[0])).size} of ${RUNS.length} runs clean${bad.map((b) => `\n  ${b}`).join('')}`);
      expect(bad).toEqual([]);
    };

    it('runs up the stair from the ground, walks round its fallen flight, looks out of all six bays, stands on the gallery and climbs onto the roof', () => {
      const flights = watchV2Flights();
      const [a, b] = flights[0].line;
      const { sim, p } = start({ x: a.x - (b.x - a.x) * 1.5, z: a.z - (b.z - a.z) * 1.5 }, yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z } as Vec3));
      const hp = p.hp(), t = watch(sim, p);
      for (let k = 0; k < 20; k++) step(sim, p, a, 0);
      flights.forEach(({ line }, i) => {
        if (i === FALLEN) crossBreak(sim, p, t);
        else for (const q of line) go(sim, p, q, 1, 1);
        const k = i + 1, { y, r1 } = W.landings[i];
        go(sim, p, out(k, r1 - 1.5), WALK, 0.4);
        go(sim, p, out(k, r1 + 1), WALK, 0.3);
        expect(p.pos.y, `lookout ${k}`).toBeCloseTo(y, 1);
        go(sim, p, out(k, r1 - 1.5), WALK, 0.4);
      });
      // (a slow walk, and he stops outside the roof's edge)
      const south = W.landings.length;
      go(sim, p, out(south, 9.15), 0.3, 0.1);
      for (let k = 0; k < 20; k++) step(sim, p, out(south, 0), 0);
      expect(p.body.grounded).toBe(true);
      expect(p.pos.y, `the gallery: ${where(p)}`).toBeCloseTo(77.6, 1);
      expect(dist(p, W), `clear of the eaves: ${where(p)}`).toBeGreaterThan(W.roof.r + 0.35);
      expect(t).toEqual({ head: [], falls: [], hangs: [] });

      // up beside the eaves, a second jump at the top of the first, then in to the roof's edge
      let jumps = 0, was = p.pos.y;
      const roof = () => p.body.grounded && p.pos.y >= 81;
      for (let k = 0; k < 240 && !roof(); k++) {
        const press = jumps === 0 || (jumps === 1 && k > 8 && p.pos.y <= was);
        if (press) jumps++;
        was = p.pos.y;
        step(sim, p, out(south, 0), jumps === 2 && p.pos.y > 79.7 || p.pos.y > 81 || p.body.mode !== 'air' && k > 8 ? 1 : 0, { down: true, press });
      }
      expect(roof(), `on the roof: ${where(p)}`).toBe(true);
      for (let k = 0; k < 20; k++) step(sim, p, out(south, 0), 0);
      go(sim, p, W, WALK, 0.3);
      expect(p.pos.y, `the peak: ${where(p)}`).toBeCloseTo(86, 1);
      expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
    }, LONG);

    it('walks round the break and jumps once, on to its sill, and goes on up to the gallery: ten times out of ten', () => {
      tenOutOfTen('round the break to the gallery', (i) => {
        const off = aside(i), from = north(9.5 + off.z, off.x);
        const { sim, p } = start(from, yawOf({ x: -1, y: 0, z: 0 }), W.landings[FALLEN - 1].y);
        const hp = p.hp(), t = watch(sim, p);
        for (let k = 0; k < 10 + i; k++) step(sim, p, north(9.5, 5), 0);
        crossBreak(sim, p, t, off);
        expect(p.pos.y, `lookout 5: ${where(p)}`).toBeCloseTo(73, 1);
        for (const q of watchV2Flights()[FALLEN + 1].line) go(sim, p, q, 1, 1);
        go(sim, p, out(6, W.landings[5].r1 - 1.5), WALK, 0.4);
        go(sim, p, out(6, 9.15), 0.3, 0.1);
        expect(p.pos.y, `the gallery: ${where(p)}`).toBeCloseTo(77.6, 1);
        expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
        return t;
      });
    }, LONG);

    it.each(watchV2Routes().map((r) => [r.name, r] as const))('climbs the outside by the %s with plain jumps alone: ten times out of ten', (what, { from, holds }) => {
      tenOutOfTen(`outside by the ${what}`, (i) => {
        const y = W.landings[from - 1].y, off = aside(i), s = holds[0].from;
        const { sim, p } = start({ x: s.x + off.x, z: s.z + off.z }, yawOf({ x: holds[0].on.x - s.x, y: 0, z: holds[0].on.z - s.z }), y);
        const hp = p.hp(), t = watch(sim, p);
        for (let k = 0; k < 10 + i; k++) step(sim, p, holds[0].on, 0);
        climb(sim, p, what, holds, y, t, off);
        if (what === 'beams') {
          // from the last beam on to the walk, and round the rest of the break like anybody else
          const { steps, line } = watchV2Walk();
          for (const q of line.slice(4)) go(sim, p, q, WALK, 0.25);
          climb(sim, p, 'the break', watchV2BreakHolds(), steps[steps.length - 1].y, t, off);
          expect(p.pos.y, `lookout 5: ${where(p)}`).toBeCloseTo(73, 1);
        } else {
          go(sim, p, W, WALK, 0.3);
          expect(p.pos.y, `the peak: ${where(p)}`).toBeCloseTo(86, 1);
        }
        expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
        return t;
      });
    }, LONG);

    it('falls from the break onto the stair below, unhurt', () => {
      const { sim, p } = start(north(9.5, 0), yawOf({ x: -1, y: 0, z: 0 }), W.landings[FALLEN - 1].y);
      const hp = p.hp();
      for (let k = 0; k < 10; k++) step(sim, p, W, 0);
      for (let k = 0; k < 300 && p.body.grounded; k++) step(sim, p, north(9.5, 20), WALK);
      expect(p.body.grounded, `over the edge: ${where(p)}`).toBe(false);
      for (let k = 0; k < 300 && !p.body.grounded; k++) step(sim, p, north(9.5, 20), 0);
      for (let k = 0; k < 30; k++) step(sim, p, W, 0);
      expect(p.body.grounded, where(p)).toBe(true);
      expect(sim.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.05).solid?.tag, where(p)).toBe(T.stair);
      expect(p.pos.y, where(p)).toBeLessThan(W.landings[0].y);
      expect([p.hp(), p.unstuckReturns, p.hazardReturns]).toEqual([hp, 0, 0]);
    }, LONG);

    it('does not fall off the standing flights: running and dodging outward and inward; with a jump he still gets over the guard', () => {
      const bad: string[] = [];
      let over = 0;
      watchV2Flights().forEach(({ line }, k) => {
        if (k === FALLEN) return;
        for (const i of k ? [2, 6, 10] : [6, 8, 10]) for (const how of ['run', 'dodge', 'jump'] as const) for (const side of how === 'jump' || k < W.landings.length - 1 ? [1] : [1, -1]) {
          const q = line[i], r = Math.hypot(q.x - W.x, q.z - W.z), to = { x: q.x + ((q.x - W.x) * 9 * side) / r, z: q.z + ((q.z - W.z) * 9 * side) / r };
          const { sim, p } = start(q, 0, ground(q, q.y + 0.7) + 0.5); // (over the next step's edge, down on to his own)
          for (let n = 0; n < 40; n++) step(sim, p, to, 0);
          const y = p.pos.y;
          for (let n = 0; n < 90; n++) step(sim, p, to, n < 45 ? 1 : 0, how === 'jump' ? { down: n < 12, press: n === 0 } : { dash: how === 'dodge' && n === 0 });
          if (how === 'jump') over += Number(Math.hypot(p.pos.x - W.x, p.pos.z - W.z) > r + 1.6);
          else if (p.pos.y < y - 1.1) bad.push(`flight ${k + 1}, ${how} ${side > 0 ? 'outward' : 'inward'} from step ${i}: ${where(p)}`);
        }
      });
      expect(bad).toEqual([]);
      expect(over, 'of 15 jumps outward').toBeGreaterThan(10);
    });

    it('stops at the gallery’s parapet when he runs into it, and jumps over it', () => {
      const over = { run: 0, jump: 0 };
      for (const a of [0, 1, 2, 3, 4, 5, 6, 7]) for (const how of ['run', 'jump'] as const) {
        const t = (a * Math.PI) / 4 + 0.35, at = (r: number): XZ => ({ x: W.x + Math.sin(t) * r, z: W.z + Math.cos(t) * r }), { sim, p } = start(at(8.8), t, W.gallery.y);
        for (let n = 0; n < 60; n++) step(sim, p, at(16), 1, how === 'jump' ? { down: n < 12, press: n === 0 } : {});
        for (let n = 0; n < 60; n++) step(sim, p, at(16), 0);
        over[how] += Number(p.pos.y < W.gallery.y - 1);
      }
      expect(over.run).toBe(0);
      expect(over.jump).toBeGreaterThan(4);
    });

    it('stops at a lookout’s cover when he runs or dodges into it, and jumps over it', () => {
      const over: Record<string, number> = { run: 0, dodge: 0, jump: 0 };
      W.landings.forEach(({ y, r1 }, i) => {
        for (const how of ['run', 'dodge', 'jump']) for (const d of [-0.8, 0.8]) {
          const from = out(i + 1, r1 + 0.4), away = out(i + 1, r1 + 9), { sim, p } = start(from, 0, y), to = { x: away.x + d, z: away.z + d };
          for (let n = 0; n < 60; n++) step(sim, p, to, 1, how === 'jump' ? { down: n < 12, press: n === 0 } : { dash: how === 'dodge' && n === 0 });
          for (let n = 0; n < 60; n++) step(sim, p, to, 0);
          over[how] += Number(p.pos.y < y - 1);
        }
      });
      expect(over).toEqual({ run: 0, dodge: 0, jump: 12 });
    });

    it("does not climb the shaft's bare face", () => {
      // (between the east and the north, where no flight passes under 67 m and there is no hold)
      const a = (335 * Math.PI) / 180;
      const from = { x: W.x - Math.sin(a) * 10.4, z: W.z + Math.cos(a) * 10.4 };
      const { sim, p } = start(from, yawOf({ x: W.x - from.x, y: 0, z: W.z - from.z }));
      for (let k = 0; k < 20; k++) step(sim, p, W, 0);
      let up = 0, high = -Infinity;
      const modes = new Set<string>();
      for (let k = 0; k < 1200; k++) {
        const press = p.body.grounded && k % 15 === 0;
        if (press) up = 12;
        step(sim, p, W, 1, { down: up-- > 0, press });
        high = Math.max(high, p.pos.y);
        modes.add(p.body.mode);
      }
      expect([...modes]).not.toContain('climb');
      // (the lowest drum's rim is an edge a jump may just reach: from there no face takes him further)
      expect(high, where(p)).toBeLessThan(W.drums[0].top + 2.5);
      expect([p.unstuckReturns, p.hazardReturns]).toEqual([0, 0]);
    }, LONG);
  });
});
