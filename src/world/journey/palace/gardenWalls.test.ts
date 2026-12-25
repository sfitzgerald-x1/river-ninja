// THE TEMPLE's GARDEN IS CLOSED, AND ITS WALLS LET THE WAVES DOWN (`templeCourt.ts`, `gardenPlan.ts`), seed 1, both switches on for this file's one build, on the
// FINISHED level: the valley has lifted the palace, so every height of the plan gets `palaceLift` on top. A walker let loose on the landing behind gate 3 fills the
// garden, up to spring's raised path and as far as the seasons' shut leaves, and nothing else while the gates are shut; at each of the plan's descents the wall is one
// plain face with room to stand up on its top, the ground before it is empty and level, and from there the way to the middle of the open ground is free. The walls' own
// shape is measured in `templeCourt.test.ts`, the gates in `gardenDoors.test.ts`.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, type Level, type Solid } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { MOVE } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARROW_WALK } from './arrowWalk';
import { bodyAt, crosses, show } from './flood.testkit';
import { doorPlaces } from './gardenDoors';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST, hallIsFirst } from './hallIsFirst';
import { LADDER } from './kit';
import { COURT, gardenDescents, type GardenDescent, TEMPLE_COURT_ON } from './templeCourt';

const T = 600_000, STEP = 0.5, EPS = 1e-6;
const P: Rect = GARDEN_PLAN.bounds, OPEN: Rect = GARDEN_PLAN.open, CLEAR: number = GARDEN_PLAN.descentClear, DEEP: number = GARDEN_PLAN.descentDeep;
/** the audience hall, in the bounds' south-west corner, is no part of the garden */
const HC: { x: number; z: number } = GARDEN_PLAN.hallCorner;
/** where the walker starts: the first look's place on the terrace */
const START = { x: GARDEN_PLAN.terrace.view[0], y: GARDEN_PLAN.terrace.top, z: GARDEN_PLAN.terrace.view[1] };
const R = BODY_SIZE.player.radius, NINJA = BODY_SIZE.ninja;
const name = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;

/** the wall a descent leads down from, at this place along it: how high it is planned, as built, and the line of its face. (Round autumn's gate the south wall steps forward, as high as the lane's wall it stands before) */
const wallAt = (into: '+z' | '-z' | '+x', x: number): { top: number; face: number } => {
  const { inner: I, south: S, west: W } = COURT, ahead = GARDEN_PLAN.doors.places.find((q) => q.forward)!;
  if (into === '+x') return { top: W.top, face: W.x1 };
  if (into === '-z') return { top: x > I.spring.from ? I.spring.top : I.top, face: I.z0 };
  if (x >= S.x0) return { top: S.higher.find(([a, b]) => x > a && x <= b)?.[2] ?? S.top, face: S.z1 };
  return { top: x < ARROW_WALK.gardenWall.spineFrom ? HALL_FIRST.cuts[0].parts.find((q) => q.keeps)!.top : LADDER.barrierSpine, face: x > ahead.forward!.x0 && x < ahead.forward!.x1 ? ahead.at[1] : S.z1 };
};

describe("the temple's garden is closed, and its descents (seed 1)", () => {
  let L: Level, ph: PhysicsWorld, up: number, floor: number, descents: GardenDescent[];
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
    up = palaceLift(L);
    floor = GARDEN_PLAN.floor + up;
    descents = gardenDescents(L);
  }, T);
  const bar = (id: number): Box3 => { const g = (L.barredGates ?? []).find((q) => q.id === id); expect(g, `gate ${id}`).toBeDefined(); return g!.bar[0]; };

  /** where a body comes to stand in this cell, stepping up at most a stair's rise and dropping any depth; null: no room, or a top that sheds him */
  const stand = (x: number, z: number, y: number): Vec3 | null => {
    // (out to a millimetre inside the body's outline: a step that only its last 3 cm reach carries him too)
    let top = -Infinity, sheds = false;
    const r = R - 0.001;
    for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const g = ph.groundHeight(x + dx * r, z + dz * r, y + MOVE.stepHeight);
      if (g.y > top) (top = g.y), (sheds = g.solid?.slideTop === true);
    }
    const p = { x, y: top, z };
    return top > y + MOVE.stepHeight + EPS || sheds || !ph.isFree(bodyAt({ ...p, y: top + 0.02 })) ? null : p;
  };
  /** every place he can walk to from there (from the floor, if no `y` is given), cell by cell, `shut` standing in the way; between two cells he stops half-way,
   *  or a stair's steps would come two at a time. `till`: the search ends there. (What lies outside this frame is counted and not walked on from: a hole would lead across half the valley) */
  const fill = (from: { x: number; y?: number; z: number }, shut: readonly Box3[], may: (p: Vec3) => boolean = () => true, till: (p: Vec3) => boolean = () => false): Vec3[] => {
    const first = stand(from.x, from.z, from.y ?? floor);
    if (!first) throw new Error(`no room to stand at (${from.x}, ${from.z})`);
    const key = (p: Vec3) => `${Math.round((p.x - from.x) / STEP)},${Math.round((p.z - from.z) / STEP)},${Math.round(p.y * 4)}`;
    const seen = new Set([key(first)]), all = [first];
    for (let i = 0; i < all.length && !till(all[i]); i++) {
      const a = all[i];
      if (a.x < P.x0 - 8 || a.x > P.x1 + 8 || a.z < P.z0 - 8 || a.z > P.z1 + 20) continue;
      for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]]) {
        const h = stand(a.x + dx / 2, a.z + dz / 2, a.y), p = h && stand(a.x + dx, a.z + dz, h.y);
        if (!h || !p || shut.some((b) => crosses(b, bodyAt(h))) || seen.has(key(p)) || !may(p) || shut.some((b) => crosses(b, bodyAt(p)))) continue;
        seen.add(key(p));
        all.push(p);
      }
    }
    return all;
  };

  it("gate 3's house has no top to stand on: every piece over its passage's lintel sheds, and it is covered whole", () => {
    const up = palaceLift(L), box = { x0: 28, x1: 36, z0: 831.5, z1: 836.5 }, ph3 = new PhysicsWorld(L), plain: string[] = [];
    for (let x = box.x0 + 0.05; x < box.x1; x += 0.25) for (let z = box.z0 + 0.05; z < box.z1; z += 0.25) {
      const g = ph3.groundHeight(x, z);
      if (!(g.y > 86.8 + up && g.solid?.slideTop)) plain.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) at ${(g.y - up).toFixed(2)}`);
    }
    expect(plain).toEqual([]);
  });
  it('the garden is closed: from the landing a walker fills it and nothing else, as far as gate 3, the temple’s gate, every descent, three far corners, every deck of the raised path and the seasons’ shut leaves', () => {
    expect(hallIsFirst(L), 'the garden brings the hall before the lane').toBe(true);
    const from = { ...START, y: START.y + up }, N = GARDEN_PLAN.berserkerGate.walk, g3 = bar(3), g4 = bar(4), [p0, p1] = ARROW_WALK.g3.passage;
    const all = fill(from, (L.barredGates ?? []).flatMap((g) => g.bar));
    // (south of the bounds lie gate 3's own passage, up to its shut doors, and the open cave before summer's stone door)
    const caves = doorPlaces().filter((D) => D.into === '+z');
    const inside = (p: Vec3) => p.x > P.x0 && p.x < P.x1 && p.z < P.z1 && !(p.x < HC.x && p.z < HC.z) && (p.z > P.z0 || (p.x > p0 && p.x < p1 && p.z > g3.max.z) || caves.some((D) => p.x > D.room.x0 && p.x < D.room.x1 && p.z > D.leaf));
    expect(all.filter((p) => !inside(p)).slice(0, 5).map(show)).toEqual([]);
    expect(all.length, 'most of its cells').toBeGreaterThan(0.75 * ((P.x1 - P.x0) * (P.z1 - P.z0) - (HC.x - P.x0) * (HC.z - P.z0)) / STEP ** 2);
    const reached = (q: { x: number; z: number }, y = floor) => all.some((p) => Math.abs(p.y - y) < 0.1 && Math.hypot(p.x - q.x, p.z - q.z) < 0.75);
    expect(reached({ x: (g3.min.x + g3.max.x) / 2, z: g3.max.z + R }, GARDEN_PLAN.terrace.top + up), 'gate 3, at the height of its raised passage').toBe(true);
    expect(reached({ x: (g4.min.x + g4.max.x) / 2, z: g4.min.z - R }), 'the gate').toBe(true);
    expect(descents.filter((d) => !reached(d.foot)).map((d) => d.name), 'descents out of reach').toEqual([]);
    for (const [x, z] of [[P.x0 + 1, HC.z + 1], [P.x1 - 1, P.z0 + 1], [P.x1 - 1, P.z1 - 1]]) expect(all.some((p) => Math.abs(p.y - floor) < 0.1 && Math.hypot(p.x - x, p.z - z) < 2), `the corner at (${x}, ${z})`).toBe(true);
    // (a metre in from a corner of each deck: the great cherry's hole lies in the middle of one)
    const { decks, mid, high } = GARDEN_PLAN.tiers;
    expect(decks.filter(({ on, rect: r }) => !reached({ x: r.x0 + 1, z: r.z0 + 1 }, (on === 'mid' ? mid : high) + up)).map(({ rect: r }) => `(${r.x0}, ${r.z0})`), 'decks of the raised path out of reach').toEqual([]);
    expect(caves.filter((D) => !reached({ x: D.mid, z: D.leaf + R })).map((D) => D.group), 'shut leaves he cannot walk up to').toEqual([]);
    // (the berserker's niche over spring's gate: nobody walks up into it)
    expect(all.filter((p) => p.x > P.x1 - 0.2 || (p.y > floor + 1 && p.x > N.x1 - 3 && p.z > N.z0 && p.z < N.z1)).slice(0, 5).map(show)).toEqual([]);
    // (nowhere in it does the closed ground behind its walls give him back)
    expect(all.filter((p) => ph.inZone(bodyAt(p), 'deepWater')).slice(0, 5).map(show)).toEqual([]);
    // THE CONTROL: with the temple's gate open the same walker gets out, through the gatehouse to the foot of the great stair
    const out = fill(from, (L.barredGates ?? []).filter((g) => g.id !== 4).flatMap((g) => g.bar), undefined, (p) => p.z > P.z1 + 1);
    expect(out[out.length - 1].z).toBeGreaterThan(P.z1 + 1);
  }, T);

  it('the descents as the waves will read them: the plan’s, on the walls’ tops and on the floor, some for every season', () => {
    expect(descents.map((d) => d.name)).toEqual(GARDEN_PLAN.descents.map((d) => d.name));
    // (spring's since 24 Dec, for the red ninjas who come with the Butcher and at half his health: the Mechanics Lead)
    expect([...new Set(descents.map((d) => d.group))].sort()).toEqual([1, 2, 3, 4]);
    GARDEN_PLAN.descents.forEach(({ at: [x, z], into }, i) => {
      const d = descents[i], what = `descent ${d.name}`, wall = wallAt(into, x);
      expect([d.into.x, d.into.y, d.into.z], what).toEqual([into === '+x' ? 1 : 0, 0, into === '+z' ? 1 : into === '-z' ? -1 : 0]);
      // (the point on the plan is on the wall's face)
      expect(into === '+x' ? x : z, what).toBe(wall.face);
      for (const [p, off] of [[d.top, -COURT.descent], [d.foot, COURT.descent]] as const) {
        expect(p.x, what).toBeCloseTo(x + d.into.x * off, 6);
        expect(p.z, what).toBeCloseTo(z + d.into.z * off, 6);
      }
      expect(d.top.y, what).toBeCloseTo(wall.top + up, 3);
      expect(Math.abs(d.foot.y - floor), what).toBeLessThan(0.02);
      expect(Math.sin(d.yaw), what).toBeCloseTo(d.into.x, 6);
      expect(Math.cos(d.yaw), what).toBeCloseTo(d.into.z, 6);
    });
  });

  /** a box at a descent: `a` along the wall either way of its middle, from `n0` to `n1` out of its face into the garden (negative: into the wall) */
  const boxAt = (d: GardenDescent, a: number, n0: number, n1: number, y0: number, y1: number): Box3 => {
    const fx = d.foot.x - d.into.x * COURT.descent, fz = d.foot.z - d.into.z * COURT.descent, xs = [fx + d.into.x * n0, fx + d.into.x * n1], zs = [fz + d.into.z * n0, fz + d.into.z * n1];
    if (d.into.x) return box3(Math.min(...xs), y0, fz - a, Math.max(...xs), y1, fz + a);
    return box3(fx - a, y0, Math.min(...zs), fx + a, y1, Math.max(...zs));
  };
  const pointAt = (d: GardenDescent, along: number, out: number) => {
    const fx = d.foot.x + d.into.x * (out - COURT.descent), fz = d.foot.z + d.into.z * (out - COURT.descent);
    return d.into.x ? { x: fx, z: fz + along } : { x: fx + along, z: fz };
  };
  const holding = (of: readonly Solid[], x: number, y: number, z: number) => of.filter(({ box: b }) => x > b.min.x - EPS && x < b.max.x + EPS && y > b.min.y - EPS && y < b.max.y + EPS && z > b.min.z - EPS && z < b.max.z + EPS);

  for (const { name: at } of GARDEN_PLAN.descents) describe(`descent ${at}`, () => {
    const here = () => descents.find((d) => d.name === at)!;
    it('the wall is one plain face from its top to the floor', () => {
      const d = here(), near = ph.querySolids(boxAt(d, CLEAR + 1, -2, 2, floor - 1, d.top.y + 1)), bad: string[] = [];
      // (a buttress may begin exactly where the clear ground ends: the last sample on either side lies a hair inside it, as in the row on that ground)
      const side = CLEAR - 2 * EPS, into = GARDEN_PLAN.descents.find((q) => q.name === at)!.into;
      for (let k = -CLEAR; k <= CLEAR + EPS; k += 0.25) {
        const a = Math.max(-side, Math.min(side, k)), w = pointAt(d, a, -0.02), f = pointAt(d, a, 0.02);
        // (behind summer's tower the wall is higher on one side of S2 than on the other: at each place up to its own top)
        const top = Math.min(d.top.y, wallAt(into, w.x).top + up);
        for (let y = floor + 0.05; y < top - 0.01; y += 0.1) {
          if (!holding(near, w.x, y, w.z).length) bad.push(`a hollow at (${w.x.toFixed(2)}, ${y.toFixed(2)}, ${w.z.toFixed(2)})`);
          for (const s of holding(near, f.x, y, f.z)) bad.push(`it stands out at (${f.x.toFixed(2)}, ${y.toFixed(2)}, ${f.z.toFixed(2)}): ${name(s)}`);
        }
      }
      expect(bad.slice(0, 5)).toEqual([]);
      // THE CONTROL: a metre out of the wall's face the same samples find nothing to stand on or run along
      const air = pointAt(d, 0, 1);
      expect(holding(near, air.x, floor + 1, air.z).map(name)).toEqual([]);
    });
    it('a ninja has 1 m of room on its top to stand up', () => {
      const d = here(), bad: string[] = [];
      for (let a = -0.5; a <= 0.5 + EPS; a += 0.25) for (let n = -0.02; n >= -0.99; n -= 0.194) {
        const p = pointAt(d, a, n), tops = holding(L.solids, p.x, d.top.y - 0.01, p.z);
        if (!tops.some((s) => Math.abs(s.box.max.y - d.top.y) < EPS)) bad.push(`no top at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
      }
      expect(bad).toEqual([]);
      expect(ph.querySolids(boxAt(d, 0.5, -1, 0, d.top.y + 0.02, d.top.y + NINJA.height + 0.1)).map(name)).toEqual([]);
    });
    it(`${CLEAR} m to either side and ${DEEP} m into the garden: nothing stands there, and the ground is level and dry`, () => {
      const d = here(), bad: string[] = [];
      expect(ph.querySolids(boxAt(d, CLEAR - EPS, 0.001, DEEP, floor + 0.02, d.top.y)).map(name)).toEqual([]);
      for (let a = -CLEAR; a <= CLEAR + EPS; a += 0.5) for (let n = 0; n <= DEEP; n += 0.5) {
        const p = pointAt(d, a, n), y = ph.terrainHeight(p.x, p.z), w = ph.waterAt(p.x, p.z);
        // (the far corner of S2, 6 m out and 2 m to its side, is the stream's bank)
        if (d.name === 'S2' && p.x >= 72.5 - EPS && n >= 6 - EPS) continue;
        if (Math.abs(y - floor) > 0.02) bad.push(`(${p.x}, ${p.z}) at ${(y - up).toFixed(2)}`);
        if (w && w.surfaceY > y + 0.01) bad.push(`(${p.x}, ${p.z}) is wet`);
      }
      expect(bad.slice(0, 5)).toEqual([]);
    });
    it('from there he has a free way over level ground to the middle of the open ground', () => {
      const d = here(), goal = { x: (OPEN.x0 + OPEN.x1) / 2, z: (OPEN.z0 + OPEN.z1) / 2 }, there = (p: Vec3) => Math.hypot(p.x - goal.x, p.z - goal.z) < 0.5;
      const all = fill(d.foot, (L.barredGates ?? []).flatMap((g) => g.bar), (p) => Math.abs(p.y - floor) <= 0.3, there);
      expect(all.some(there), `${all.length} places reached, none within 0.5 m of (${goal.x}, ${goal.z})`).toBe(true);
    }, T);
  });
});
