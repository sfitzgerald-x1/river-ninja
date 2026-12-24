// THE BATTLE's EDGE AND THE BERSERKER's GATEHOUSE (`gardenEdge.ts`), alone on level ground. The stage gives them the walls they lean on, as plain blocks: the south
// wall, the inner wall, the audience hall's corner and the outer walls. Every row has its control: the same measurement on a level where the thing is wrong.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld, type Body } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { BERSERKER } from '../../../mechanics/berserker';
import { createPlayer } from '../../../mechanics/player';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { MOVE } from '../../../mechanics/shared/tuning';
import { BODY, DECOR_SIZE } from '../../metrics';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { Flood } from './flood.testkit';
import { GARDEN_BIG as B } from './gardenBig';
import { EDGE_PARTS, edgeGates, gardenEdge } from './gardenEdge';
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';
import { LADDER, PalaceBuilder } from './kit';
import { COURT, type Site } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
const FLOOR: number = GARDEN_PLAN.floor;
const G: Rect = B.ground, A: Rect = B.avenue, OPEN: Rect = B.open, HOUSE = B.gatehouse, YARD: Rect = HOUSE.yard, STAIR: Rect = HOUSE.stair;
const WALK: Rect & { top: number } = { x0: HOUSE.x, x1: HOUSE.walk.x1, z0: HOUSE.walk.z0, z1: HOUSE.walk.z1, top: HOUSE.walk.top };
const FACE: number = HOUSE.x, HEAD: number = HOUSE.head, CEILING = WALK.top + EDGE_PARTS.walkRoom;
const GATE_Z: [number, number] = [HOUSE.z - HOUSE.half, HOUSE.z + HOUSE.half];
const ARCHERS: readonly P2[] = HOUSE.walk.archers;
const R = BODY.player.radius;

const f2 = (v: number) => v.toFixed(2);
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} ${at3(s.box.min)} … ${at3(s.box.max)}`;
const holds = (s: Solid, x: number, y: number, z: number) => x > s.box.min.x - EPS && x < s.box.max.x + EPS && y > s.box.min.y - EPS && y < s.box.max.y + EPS && z > s.box.min.z - EPS && z < s.box.max.z + EPS;

const STAGE = 'stage-wall';
function stage(): Level {
  const { bounds: O, hallCorner: H } = B, top = FLOOR + 18, t = 1;
  const walls: Rect[] = [
    { x0: H.x, z0: O.z0 - t, x1: O.x1 + t, z1: O.z0 }, // the south wall
    { x0: H.x - t, z0: O.z0 - t, x1: H.x, z1: H.z }, // the audience hall's east wall
    { x0: O.x0 - t, z0: H.z - t, x1: H.x - t, z1: H.z }, // the west garden's south wall
    { x0: O.x0 - t, z0: H.z, x1: O.x0, z1: O.z1 + t },
    { x0: O.x0, z0: O.z1, x1: O.x1 + t, z1: O.z1 + t }, // the inner wall
    { x0: O.x1, z0: O.z0, x1: O.x1 + t, z1: O.z1 }, // the outer wall in the east, far behind the gatehouse
  ];
  return {
    name: 'the edge alone',
    bounds: box3(-66, 40, 824, 120, 120, 908),
    terrain: terrainFromFn(-66, 824, 2, 94, 43, () => FLOOR),
    solids: walls.map((r, i) => ({ id: i + 1, box: box3(r.x0, FLOOR - 1, r.z0, r.x1, top, r.z1), material: 'stone', tag: STAGE })),
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: (OPEN.x0 + OPEN.x1) / 2, y: FLOOR, z: (OPEN.z0 + OPEN.z1) / 2 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
}
const L = ((): Level => {
  const level = stage(), S: Site = { level, b: new PalaceBuilder(level), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenEdge(S);
  return level;
})();
/** the level with some pieces gone, with some more, or with every top one to stand on */
const without = (gone: (s: Solid) => boolean): Level => ({ ...L, solids: L.solids.filter((s) => !gone(s)) });
const withMore = (...more: Box3[]): Level => ({ ...L, solids: [...L.solids, ...more.map((box, i): Solid => ({ id: 90_000 + i, box, material: 'stone', tag: 'control' }))] });
const plainTops = (): Level => ({ ...L, solids: L.solids.map((s) => ({ ...s, slideTop: false })) });

const MINE = L.solids.filter((s) => s.tag !== STAGE);
const tagged = (tag: string) => MINE.filter((s) => s.tag === tag);
const isLeaf = (s: Solid) => s.tag === COURT.berserker.tag;
const isStair = (s: Solid) => s.tag === 'court-stair';
const isPier = (s: Solid) => s.tag === 'berserker-yard' && s.box.max.x === YARD.x1 && s.box.min.z > YARD.z0 && s.box.max.z < YARD.z1;
/** the short piece from the west wall to the audience hall's corner */
const isCorner = (s: Solid) => s.tag === EDGE_PARTS.tag && s.box.min.x === B.hallCorner.x;

/** a round gate's opening, `more` wider on either side */
const opening = (i: number, more = 0): Box3 => {
  const { at: [x, z], wide, high } = edgeGates()[i], a = wide / 2 + more;
  return box3(x - B.edge.thick, FLOOR + 0.02, z - a, x + B.edge.thick, FLOOR + high - 0.001, z + a);
};

// ---------------------------------------------------------------------------------------------- the real player
type Pace = 'walk' | 'run';
const PACE = { walk: MOVE.walkSpeed, run: MOVE.runSpeed };
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw }), w = { sim, p, jumps: 0, back: 0 };
  sim.add(p);
  sim.events.on('jump', () => void w.jumps++);
  sim.events.on('playerReturned', () => void w.back++);
  return w;
}
function heading(yaw: number, pace: Pace = 'run'): InputState {
  const i = emptyInput();
  i.move = { x: 0, y: pace === 'walk' ? 0.45 : 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
/** On foot through these points, never a jump. Null: he got there, and ended at the height `y` */
function goes(level: Level, from: Vec3, pts: readonly P2[], pace: Pace, y: number): string | null {
  const w = world(level, from, yawOf({ x: pts[0][0] - from.x, y: 0, z: pts[0][1] - from.z })), { sim, p } = w;
  for (const [x, z] of pts) {
    // (twice the time the way takes, and a second to get going)
    let left = Math.ceil(((2 * Math.hypot(x - p.pos.x, z - p.pos.z)) / PACE[pace] + 1) / FIXED_DT);
    for (; left > 0 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4; left--) sim.step(heading(yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z }), pace), FIXED_DT);
    if (left <= 0) return `held at ${at3(p.pos)} before (${x}, ${z})`;
  }
  if (w.jumps || w.back) return w.jumps ? 'he jumped' : 'put back';
  return Math.abs(p.pos.y - y) > 0.35 ? `ends at ${at3(p.pos)}` : null;
}

/** He falls onto a top, `d` eighths of a turn on the stick, 8: none. Null: he ended on the ground, the stair or the walk, stayed there and can leave it */
function ends(level: Level, from: Vec3, d: number): { why: string | null; touched: boolean } {
  const w = world(level, from), { sim, p } = w, under = level.solids.filter(({ box: b, tag }) => tag !== STAGE && b.max.y < from.y && b.min.x < from.x + R && b.max.x > from.x - R && b.min.z < from.z + R && b.max.z > from.z - R);
  const top = Math.max(...under.map((s) => s.box.max.y));
  let touched = false, still = 0;
  for (let k = 0; k < 900 && still < 30; k++) {
    sim.step(d < 8 && still === 0 ? heading((d * Math.PI) / 4) : emptyInput(), FIXED_DT);
    touched ||= Math.abs(p.pos.y - top) < 0.06;
    still = p.motor.grounded && !isUnstandableTop(p.body.groundSolid) ? still + 1 : 0;
  }
  const on = p.body.groundSolid, at = { ...p.pos };
  if (w.back) return { why: `put back to ${at3(at)}`, touched };
  if (still < 30) return { why: `never at rest, at ${at3(at)}`, touched };
  if (on && !isStair(on) && on.tag !== 'archers-walk') return { why: `he stands on ${show(on)}`, touched };
  const free = Array.from({ length: 8 }, (_, h) => (h * Math.PI) / 4).some((yaw) => {
    const q = world(level, at);
    for (let k = 0; k < 90; k++) q.sim.step(heading(yaw), FIXED_DT);
    return !q.back && Math.hypot(q.p.pos.x - at.x, q.p.pos.z - at.z) >= 2;
  });
  return { why: free ? null : `held at ${at3(at)}`, touched };
}

// ---------------------------------------------------------------------------------------------- the pieces
describe("the battle's edge and the berserker's gatehouse, alone on level ground", () => {
  const ph = new PhysicsWorld(L);

  it('four round gates, each exactly as wide and as high as planned, between two posts', () => {
    const gates = edgeGates();
    expect(gates.map((g) => g.at)).toEqual(B.edge.gates);
    expect(tagged(EDGE_PARTS.postTag).length).toBe(2 * gates.length);
    gates.forEach(({ at: [x, z], out, wide }, i) => {
      const what = `the gate at (${x}, ${z})`, posts = tagged(EDGE_PARTS.postTag).filter((s) => holds(s, x, FLOOR + 1, s.box.min.z) && Math.abs((s.box.min.z + s.box.max.z) / 2 - z) < wide);
      expect(posts.length, what).toBe(2);
      expect(ph.isFree(opening(i, -0.001)), `${what} is open`).toBe(true);
      // THE CONTROLS: a hair wider, or higher, and the posts and the lintel are in the way
      expect(ph.isFree(opening(i, 0.01)), `${what}: its posts`).toBe(false);
      const o = opening(i, -0.001);
      expect(ph.isFree(box3(o.min.x, o.min.y, o.min.z, o.max.x, o.max.y + 0.02, o.max.z)), `${what}: its lintel`).toBe(false);
      // (out of the battle's ground: 1 m that way is outside it, 1 m the other way inside)
      const inside = (d: number) => x + d * out[0] > G.x0 && x + d * out[0] < G.x1;
      expect([inside(1), inside(-1)], what).toEqual([false, true]);
    });
  });

  it('the wall is as high as planned, and beside the stair as high as the parapet of the walk', () => {
    const top = (l: Level, x: number, z: number) => new PhysicsWorld(l).groundHeight(x, z, CEILING).y - FLOOR, high = WALK.top + COURT.parapet.high - FLOOR;
    // (not in a gate: on its lintel)
    const places: P2[] = [[G.x0, 870], [G.x0, 854], [G.x1, 840], [G.x1, 890], [B.hallCorner.x + 1, B.hallCorner.z], [A.x0 + 1, A.z0], [A.x0 + 5, A.z1]];
    for (const [x, z] of places) expect(top(L, x, z), `(${x}, ${z})`).toBeCloseTo(B.edge.high, 6);
    for (let x = STAIR.x0 + 0.05; x < FACE; x += 0.25) expect(top(L, x, A.z0), `beside the stair, x ${f2(x)}`).toBeCloseTo(high, 6);
    // THE CONTROL: without that piece nothing is there to hold him
    expect(top(without((s) => s.tag === EDGE_PARTS.tag && s.box.max.y - FLOOR > high - EPS), STAIR.x0 + 1, A.z0)).toBeLessThan(high);
  });

  it('nothing sheds him that is too wide, and every such top has a way off', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(capExitProblems(L, ph)).toEqual([]);
    // THE CONTROLS: a course of the roof 0.2 m wider; and a wall all round the roof, over which nobody slides off
    const roof = tagged('court-roof'), high = Math.max(...roof.map((s) => s.box.max.y));
    expect(roof.length).toBeGreaterThan(1);
    const roofAs = (f: (b: Box3) => Box3): Level => ({ ...L, solids: L.solids.map((s) => (s.tag === 'court-roof' ? { ...s, box: f(s.box) } : s)) });
    expect(slideTopProblems(roofAs((b) => box3(b.min.x - 0.2, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z))).length).toBe(roof.length);
    const { z0, z1 } = HOUSE.front, x0 = FACE, x1 = HOUSE.back, t = 0.5, up = high + 4;
    const pit = withMore(...[[x0 - t, z0 - t, x0, z1 + t], [x1, z0 - t, x1 + t, z1 + t], [x0, z0 - t, x1, z0], [x0, z1, x1, z1 + t]].map(([a, b, c, d]) => box3(a, CEILING, b, c, up, d)));
    expect(capExitProblems(pit, new PhysicsWorld(pit)).length).toBeGreaterThan(0);
  });

  it("he may run along it only where the plan says, on the battle's side; everywhere else it is closed to a run", () => {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const pieces = tagged(EDGE_PARTS.tag), open = pieces.filter((s) => s.runSide), runs = B.edge.runs;
    expect(pieces.filter((s) => !s.slideTop).map(show), 'a plain piece would carry him on both sides').toEqual([]);
    expect(open.filter((s) => s.material === 'roof').map(show), 'never on its tiles').toEqual([]);
    for (const s of open) {
      const { min, max } = s.box, z = max.z - min.z > max.x - min.x, line = z ? (min.x + max.x) / 2 : (min.z + max.z) / 2, [a, b] = z ? [min.z, max.z] : [min.x, max.x];
      expect(runs.some((q) => q.along === (z ? 'z' : 'x') && Math.abs(q.line - line) < 0.01 && a > q.from - 0.01 && b < q.to + 0.01 && JSON.stringify(s.runSide) === JSON.stringify([q.side])), show(s)).toBe(true);
    }
    // (and it is open over nearly the whole of every stretch: its gates are the rest)
    const long = (s: Solid) => Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
    expect(open.reduce((n, s) => n + long(s), 0)).toBeGreaterThan(0.85 * runs.reduce((n, q) => n + q.to - q.from, 0));
    // toward the temple's wall exactly the two stretches the Movement Audit has flown
    const near = open.filter((s) => s.box.max.z > B.bounds.z1 - 24);
    expect([...new Set(near.map((s) => `${r1((s.box.min.x + s.box.max.x) / 2)} ${s.runSide}`))].sort()).toEqual(['-26 +x', '64 -x']);
    expect(near.filter((s) => s.box.min.z < 870.9).map(show)).toEqual([]);
  });

  it('nothing to stand on but the stair and the walk', () => {
    const open = (l: Level): string[] => {
      const world = new PhysicsWorld(l), out: string[] = [];
      for (const s of l.solids) {
        if (s.tag === STAGE || isStair(s) || s.tag === 'archers-walk' || isUnstandableTop(s)) continue;
        for (let x = s.box.min.x + 0.05; x < s.box.max.x; x += 0.2) for (let z = s.box.min.z + 0.05; z < s.box.max.z; z += 0.2)
          if (!world.querySolids(box3(x - 0.01, s.box.max.y + 0.01, z - 0.01, x + 0.01, s.box.max.y + 0.05, z + 0.01)).length) { out.push(show(s)); x = Infinity; break; }
      }
      return out;
    };
    expect(open(L)).toEqual([]);
    expect(open(without((s) => s.tag === 'court-roof')).length, 'the control: without its roof').toBeGreaterThan(0);
  });

  it('no gap of 0.5 to 1 m between two pieces, nor to a wall it leans on or a lantern of the plan', () => {
    const r = DECOR_SIZE.stoneLantern.w / 2, lamps = B.lanterns.map(([x, z], i): Solid => ({ id: 80_000 + i, tag: 'lantern', material: 'stone', box: box3(x - r, FLOOR - 0.6, z - r, x + r, FLOOR + DECOR_SIZE.stoneLantern.h, z + r) }));
    const gaps = (l: Level): string[] => {
      const all = [...l.solids, ...lamps], out: string[] = [];
      for (const a of l.solids.filter((s) => s.tag !== STAGE)) for (const b of all) for (const [n, w] of [['x', 'z'], ['z', 'x']] as ['x' | 'z', 'x' | 'z'][]) {
        if (a === b) continue;
        const g0 = Math.min(a.box.max[n], b.box.max[n]), g1 = Math.max(a.box.min[n], b.box.min[n]), gap = g1 - g0;
        if (gap < 0.5 - EPS || gap >= 1 - EPS) continue;
        const o0 = Math.max(a.box.min[w], b.box.min[w]), o1 = Math.min(a.box.max[w], b.box.max[w]), y0 = Math.max(a.box.min.y, b.box.min.y, FLOOR), y1 = Math.min(a.box.max.y, b.box.max.y);
        if (o1 - o0 <= 0.02 || y1 - y0 <= 0.3) continue;
        // (only where its middle is open)
        const m = (g0 + g1) / 2, o = (o0 + o1) / 2, y = y1 - 0.05;
        if (!all.some((s) => (n === 'x' ? holds(s, m, y, o) : holds(s, o, y, m)))) out.push(`${f2(gap)} m along ${n}: ${show(a)} — ${show(b)}`);
      }
      return out;
    };
    expect(gaps(L)).toEqual([]);
    // THE CONTROL: a block 0.7 m before the avenue's north wall
    const z = A.z1 - B.edge.thick / 2 - 0.7;
    expect(gaps(withMore(box3(A.x0 + 3, FLOOR - 0.6, z - 1, A.x0 + 5, FLOOR + 2, z))).length).toBeGreaterThan(0);
  });

  /** faces that run along z in the gatehouse: how long the longest is without a break, at any height under its roof. A piece that sheds him carries nobody along it */
  const longest = (l: Level): { long: number; what: string } => {
    const F = HOUSE.front, d = 0.25, all = l.solids.filter((s) => s.box.max.x > FACE - 1 && s.box.min.x < HOUSE.back + 2 && s.box.max.z > F.z0 - 1 && s.box.min.z < F.z1 + 1);
    let best = { long: 0, what: '' };
    const planes = new Map<string, [number, number]>();
    for (const s of all) if (!s.slideTop) for (const [x, way] of [[s.box.min.x, -1], [s.box.max.x, 1]] as [number, number][]) if (x > FACE - EPS && x < HOUSE.back + EPS) planes.set(`${x.toFixed(3)}|${way}`, [x, way]);
    for (const [x, way] of planes.values()) for (let y = FLOOR + 0.25; y < CEILING; y += 0.5) {
      const here = all.filter((s) => y > s.box.min.y && y < s.box.max.y);
      let run = 0;
      for (let z = F.z0 + d / 2; z < F.z1; z += d) {
        const face = here.some((s) => !s.slideTop && holds(s, x - way * 0.01, y, z)), shut = here.some((s) => holds(s, x + way * 0.01, y, z) || holds(s, x + way * R, y, z));
        run = face && !shut ? run + d : 0;
        if (run > best.long) best = { long: run, what: `x ${x}, ${way > 0 ? 'east' : 'west'} side, y ${y}, up to z ${f2(z)}` };
      }
    }
    return best;
  };
  it('no plain face of the gatehouse runs 12 m or more toward the inner wall', () => {
    const { long, what } = longest(L);
    expect(long, what).toBeLessThan(12);
    expect(long, 'it did measure faces').toBeGreaterThan(5);
    // THE CONTROLS: the stair breaks the front, a pier each the back wall's two faces
    expect(longest(without(isStair)).long).toBeGreaterThanOrEqual(12);
    expect(MINE.filter(isPier).length).toBe(1);
    expect(longest(without(isPier)).long).toBeGreaterThanOrEqual(12);
    const outside = (s: Solid) => s.tag === 'berserker-yard' && s.box.min.x === HOUSE.back;
    expect(MINE.filter(outside).length).toBe(1);
    expect(longest(without(outside)).long).toBeGreaterThanOrEqual(12);
  });

  it("the archers' walk: open to the garden only, a parapet but where the stair arrives, stone behind, over it and at both ends", () => {
    const { high, thick } = COURT.parapet, landing = STAIR.z1, d = 0.25;
    const wrong = (l: Level): string[] => {
      const world = new PhysicsWorld(l), near = l.solids.filter((s) => s.box.max.x > FACE - 1 && s.box.min.x < WALK.x1 + 1), at = (x: number, y: number, z: number) => near.some((s) => holds(s, x, y, z)), bad: string[] = [];
      const say = (what: string, x: number, y: number, z: number) => bad.push(`${what} at (${f2(x)}, ${f2(y)}, ${f2(z)})`);
      for (let z = WALK.z0 + d / 2; z < WALK.z1; z += d) {
        for (let x = FACE + d / 2; x < WALK.x1; x += d) {
          const rail = z > landing && x < FACE + thick, floor = rail ? WALK.top + high : WALK.top, g = world.groundHeight(x, z, CEILING - 1);
          if (Math.abs(g.y - floor) > EPS || (g.solid?.slideTop === true) !== rail) say(`the floor is ${f2(g.y)}`, x, floor, z);
          for (let y = floor + 0.1; y < CEILING; y += d) if (at(x, y, z)) say('not free', x, y, z);
          if (!at(x, CEILING + 0.1, z)) say('no ceiling', x, CEILING + 0.1, z);
        }
        for (let y = WALK.top + 0.1; y < WALK.top + 3.5; y += d) {
          if (!at(WALK.x1 + 0.1, y, z)) say('open behind', WALK.x1 + 0.1, y, z);
          // (from the stair's south edge on: before that the high wall ends at the face)
          if (z > STAIR.z0 && at(FACE - 0.1, y, z)) say('shut to the garden', FACE - 0.1, y, z);
        }
      }
      for (let x = FACE + d / 2; x < WALK.x1; x += d) for (let y = WALK.top + 0.1; y < WALK.top + 3.5; y += d) for (const z of [WALK.z0 - 0.1, WALK.z1 + 0.1]) if (!at(x, y, z)) say('open at its end', x, y, z);
      return bad;
    };
    expect(wrong(L).slice(0, 5)).toEqual([]);
    for (const [x, z] of ARCHERS) expect(ph.isFree(box3(x - 0.45, WALK.top + 0.02, z - 0.45, x + 0.45, WALK.top + 2, z + 0.45)), `an archer at (${x}, ${z})`).toBe(true);
    // THE CONTROL: without the stone round it
    const bare = wrong(without((s) => s.tag === 'berserker-yard' && s.box.max.y > WALK.top));
    expect(bare.some((q) => q.startsWith('open behind')) && bare.some((q) => q.startsWith('open at its end'))).toBe(true);
  });

  it('the stair: risers of at most 0.3 m, its landing level with the walk', () => {
    const tops = (l: Level) => { const world = new PhysicsWorld(l), z = (STAIR.z0 + STAIR.z1) / 2; return Array.from({ length: Math.round((FACE - STAIR.x0 + 1) / 0.05) }, (_, k) => world.groundHeight(STAIR.x0 - 0.5 + 0.05 * k + 0.02, z, CEILING - 1).y); };
    const most = (y: number[]) => Math.max(...y.slice(1).map((v, i) => Math.abs(v - y[i])));
    const y = tops(L);
    expect([y[0], y[y.length - 1]]).toEqual([FLOOR, WALK.top]);
    expect(most(y)).toBeLessThanOrEqual(LADDER.riser + EPS);
    // THE CONTROL: one step taken out of the middle (each runs on to the flight's end, so the one before it stays under it)
    const steps = tagged('court-stair').sort((p, q) => p.box.max.y - q.box.max.y), gone = steps[7];
    expect(most(tops(without((s) => s === gone)))).toBeGreaterThan(LADDER.riser + EPS);
  });

  it('the yard is shut on every side and overhead while the leaves are shut', () => {
    const door = FACE + COURT.berserker.door, P = EDGE_PARTS.pier, m = (YARD.z0 + YARD.z1) / 2, d = 0.25;
    const room = (x: number, y: number, z: number) => y > FLOOR && y < HEAD && x > door && x < YARD.x1 && (x < YARD.x0 ? z > GATE_Z[0] && z < GATE_Z[1] : z > YARD.z0 && z < YARD.z1) && !(x > YARD.x1 - P.deep && Math.abs(z - m) < P.wide / 2);
    const wrong = (l: Level): { n: number; bad: string[] } => {
      const near = l.solids.filter((s) => s.box.max.x > FACE - 1), at = (x: number, y: number, z: number) => near.some((s) => holds(s, x, y, z)), bad: string[] = [];
      let n = 0;
      for (let x = door + d / 2; x < YARD.x1; x += d) for (let z = YARD.z0 + d / 2; z < YARD.z1; z += d) for (let y = FLOOR + d / 2; y < HEAD; y += d) {
        if (!room(x, y, z)) continue;
        n++;
        if (at(x, y, z)) bad.push(`not free at (${f2(x)}, ${f2(y)}, ${f2(z)})`);
        for (const [dx, dy, dz] of [[d, 0, 0], [-d, 0, 0], [0, d, 0], [0, 0, d], [0, 0, -d]]) if (!room(x + dx, y + dy, z + dz) && !at(x + dx, y + dy, z + dz)) bad.push(`open at (${f2(x + dx)}, ${f2(y + dy)}, ${f2(z + dz)})`);
      }
      return { n, bad };
    };
    const { n, bad } = wrong(L);
    expect(n).toBeGreaterThan(20_000);
    expect(bad.slice(0, 5)).toEqual([]);
    expect(wrong(without(isLeaf)).bad.length, 'the control: with the leaves out').toBeGreaterThan(0);
    // (the leaves lie in the front's face and fill the gate; nothing else has their tag)
    expect(MINE.filter(isLeaf).map((s) => [s.box.min.x, s.box.min.z, s.box.max.z, s.box.max.y]).sort((p, q) => p[1] - q[1])).toEqual([[FACE, GATE_Z[0], HOUSE.z, HEAD], [FACE, HOUSE.z, GATE_Z[1], HEAD]]);
  }, T);
});

// ---------------------------------------------------------------------------------------------- on foot
describe('on foot from the battle’s ground', () => {
  const F = new Flood(L), from: P2 = [(OPEN.x0 + OPEN.x1) / 2, (OPEN.z0 + OPEN.z1) / 2], bars = edgeGates().map((_, i) => opening(i));
  const west = (p: Vec3) => p.x < G.x0 - R && p.z > B.hallCorner.z;
  const east = (p: Vec3) => p.x > G.x1 + R && (p.z < A.z0 || p.z > A.z1) && !yard(p);
  const yard = (p: Vec3) => p.x > FACE && p.x < YARD.x1 && p.y < HEAD - 1 && p.z > YARD.z0 && p.z < YARD.z1;
  const onWalk = (p: Vec3) => p.x > FACE && p.x < WALK.x1 && p.z > WALK.z0 && p.z < WALK.z1 && Math.abs(p.y - WALK.top) < 0.05;
  /** is there a way from the open ground to such a place? */
  const leads = (f: Flood, to: (p: Vec3) => boolean, shut: Box3[]) => f.walk(f.start(...from), () => true, (n) => to(f.at[n]), shut) !== null;

  it('the edge is closed: with its four gates shut he gets to no outer garden; each gate alone lets him into the one behind it', () => {
    const all = [...F.reach([F.start(...from)], bars)].map((n) => F.at[n]);
    expect(all.filter((p) => west(p) || east(p) || yard(p)).slice(0, 5).map(at3)).toEqual([]);
    // (he did fill the ground, the avenue up to the leaves, and the walk over the stair)
    expect(all.length).toBeGreaterThan((0.9 * ((G.x1 - G.x0) * (G.z1 - G.z0))) / 0.25);
    expect([all.some((p) => p.x > FACE - 1 && p.x < FACE && Math.abs(p.z - HOUSE.z) < 1), all.some(onWalk)]).toEqual([true, true]);
    // THE CONTROLS: one gate open at a time; and the short piece at the audience hall's corner taken out
    edgeGates().forEach(({ at, out }, i) => expect(leads(F, out[0] < 0 ? west : east, bars.filter((_, k) => k !== i)), `through the gate at (${at.join(', ')})`).toBe(true));
    expect(MINE.filter(isCorner).length).toBe(2);
    expect(leads(new Flood(without(isCorner)), west, bars), 'round the south end of the west wall').toBe(true);
  }, T);

  it('nobody gets into the yard while the leaves are shut, from the outer gardens either', () => {
    const all = [...F.reach([F.start(...from)], [])].map((n) => F.at[n]);
    expect([all.some(west), all.some(east)], 'all four gates are open').toEqual([true, true]);
    expect(all.filter(yard).slice(0, 5).map(at3)).toEqual([]);
    expect(leads(new Flood(without(isLeaf)), yard, []), 'the control: with the leaves out').toBe(true);
  }, T);

  for (const { at: [x, z], out, wide } of edgeGates()) it(`he walks and runs through the gate at (${x}, ${z}), 5 of 5 each way, never a jump`, () => {
    const bad: string[] = [], side = wide / 2 - R - 0.1, far = 3;
    for (const pace of ['walk', 'run'] as Pace[]) for (const way of [1, -1]) for (let n = 0; n < 5; n++) {
      const lz = z - side + (side * n) / 2, a = x - way * out[0] * far, c = x + way * out[0] * far, why = goes(L, { x: a, y: FLOOR, z: lz }, [[c, lz]], pace, FLOOR);
      if (why) bad.push(`${way > 0 ? 'out' : 'in'} at a ${pace}, z ${f2(lz)}: ${why}`);
    }
    expect(bad).toEqual([]);
    // THE CONTROL: 2 m beside the opening the wall stops him. (At a walk: at a run he goes up a wall he meets head-on)
    const beside = z + wide / 2 + 2;
    expect(goes(L, { x: x - out[0] * far, y: FLOOR, z: beside }, [[x + out[0] * far, beside]], 'walk', FLOOR)).toMatch(/^held/);
  }, T);

  it('up the stair to both archers’ places and down again, never a jump: 10 of 10 at a walk and at a run', () => {
    const mid = (STAIR.z0 + STAIR.z1) / 2, foot = STAIR.x0 - 1.5, bad: string[] = [], turn: P2 = [FACE + 1.2, mid - 0.2];
    let n = 0;
    for (const pace of ['walk', 'run'] as Pace[]) for (const o of [-0.3, -0.15, 0, 0.15, 0.3]) for (const [x, z] of ARCHERS) {
      n++;
      const up = goes(L, { x: foot, y: FLOOR, z: mid + o }, [[STAIR.x1 + 0.4, mid + o], turn, [x, z]], pace, WALK.top);
      const down = goes(L, { x, y: WALK.top, z }, [turn, [STAIR.x1 + 0.4, mid + o], [foot, mid + o]], pace, FLOOR);
      if (up) bad.push(`up to (${x}, ${z}) at a ${pace}, ${o} m aside: ${up}`);
      if (down) bad.push(`down from (${x}, ${z}) at a ${pace}, ${o} m aside: ${down}`);
    }
    expect(n).toBe(20);
    expect(bad).toEqual([]);
    expect(goes(without(isStair), { x: foot, y: FLOOR, z: mid }, [[STAIR.x1 + 0.4, mid], turn, ARCHERS[0]], 'walk', WALK.top), 'the control: without the stair').not.toBeNull();
  }, T);

  // THE BERSERKER AND HIS SIX as bodies of their real size, in three files, each straight out of the gate to the edge of the open ground
  /** `out`: how many got there; `close`: the least room between two of them; `took`: s the first of them needed from the threshold */
  const march = (level: Level, pace: number): { out: number; close: number; took: number } => {
    const world = new PhysicsWorld(level), big = { radius: BERSERKER.radius, height: BERSERKER.height }, row = GATE_Z[1] - HOUSE.z - 0.5;
    const place = (x: number, dz: number, size: { radius: number; height: number }): Body => ({ pos: { x, y: FLOOR + 0.001, z: HOUSE.z + dz }, vel: { x: 0, y: 0, z: 0 }, ...size });
    const all = [place(FACE + 3, 0, big), ...[5, 7].flatMap((x) => [-row, 0, row].map((dz) => place(FACE + x, dz, BODY.ninja)))], ground = all.map(() => true);
    for (const q of all) if (!world.isFree(box3(q.pos.x - q.radius, q.pos.y, q.pos.z - q.radius, q.pos.x + q.radius, q.pos.y + q.height, q.pos.z + q.radius))) throw new Error(`no room in the yard at ${at3(q.pos)}`);
    let close = Infinity, left = NaN, took = NaN;
    for (let k = 0; k * FIXED_DT < 20; k++) {
      all.forEach((q, i) => {
        if (q.pos.x <= OPEN.x1) return;
        q.vel = { x: -pace, y: ground[i] ? 0 : q.vel.y - MOVE.gravity * FIXED_DT, z: 0 };
        ground[i] = world.moveAndCollide(q, FIXED_DT, { wasGrounded: ground[i], stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded;
      });
      if (Number.isNaN(left) && all[0].pos.x <= FACE) left = k * FIXED_DT;
      if (Number.isNaN(took) && all[0].pos.x <= OPEN.x1) took = k * FIXED_DT - left;
      // (only those still on their way: at the open ground each one stops where he arrives, in this march)
      const going = all.filter((q) => q.pos.x > OPEN.x1);
      going.forEach((p, i) => going.slice(i + 1).forEach((q) => { close = Math.min(close, Math.max(Math.abs(p.pos.x - q.pos.x), Math.abs(p.pos.z - q.pos.z)) - p.radius - q.radius); }));
    }
    return { out: all.filter((q) => q.pos.x <= OPEN.x1 && q.pos.z > OPEN.z0 && q.pos.z < OPEN.z1 && Math.abs(q.pos.y - FLOOR) < 0.05).length, close, took };
  };
  it('with the leaves out the berserker and six more leave the yard and reach the open ground; with them shut nobody does', () => {
    const got = march(without(isLeaf), BERSERKER.walkSpeed);
    expect(got.out).toBe(7);
    expect(got.close, 'they do not stand in one another').toBeGreaterThan(0);
    // (the gate's whole width is free as far as the avenue goes: nothing of the stair stands in it)
    const lane = (l: Level) => new PhysicsWorld(l).isFree(box3(A.x0, FLOOR + 0.02, GATE_Z[0], YARD.x0, HEAD - 0.01, GATE_Z[1]));
    expect(lane(without(isLeaf))).toBe(true);
    // THE CONTROLS
    expect(lane(L)).toBe(false);
    expect(march(L, BERSERKER.walkSpeed).out).toBe(0);
  }, T);
  it('from the gate’s threshold to the edge of the open ground he needs at most 6 s, even at his walk', () => {
    const open = without(isLeaf);
    expect(march(open, BERSERKER.walkSpeed).took).toBeLessThanOrEqual(6);
    expect(march(open, MOVE.sneakSpeed).took, 'the control: at a sneak it is too far').toBeGreaterThan(6);
  }, T);
});

// ---------------------------------------------------------------------------------------------- from above
describe('nobody stays up there', () => {
  /** 20 places spread evenly over the whole length of the edge's tops, clear of each piece's ends */
  const edgeTops = ((): Vec3[] => {
    const caps = tagged(EDGE_PARTS.tag).filter((s) => s.material === 'roof'), long = (s: Solid) => Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z), all = caps.reduce((n, s) => n + long(s), 0);
    return Array.from({ length: 20 }, (_, i) => {
      let u = ((i + 0.5) * all) / 20, k = 0;
      while (u > long(caps[k])) u -= long(caps[k++]);
      const { min, max } = caps[k].box, a = Math.max(0.5, Math.min(long(caps[k]) - 0.5, u)), alongX = max.x - min.x > max.z - min.z;
      return { x: alongX ? min.x + a : (min.x + max.x) / 2, y: max.y + 2, z: alongX ? (min.z + max.z) / 2 : min.z + a };
    });
  })();
  const roofTops = ((): Vec3[] => {
    const roof = tagged('court-roof'), y = Math.max(...roof.map((s) => s.box.max.y)) + 2, F = HOUSE.front;
    return Array.from({ length: 20 }, (_, i) => ({ x: FACE + ((YARD.x1 - FACE) * ((i % 5) + 0.5)) / 5, y, z: F.z0 + ((F.z1 - F.z0) * (Math.floor(i / 5) + 0.5)) / 4 }));
  })();
  for (const [name, places] of [['the edge', edgeTops], ['the gatehouse’s roof', roofTops]] as const) it(`dropped onto ${name} at 20 places he ends on a floor and moves freely, with and without the stick`, () => {
    const bad: string[] = [], plain = plainTops();
    let touched = 0, stands = 0;
    places.forEach((q, i) => {
      for (const d of [8, i % 8]) {
        const got = ends(L, q, d);
        if (d === 8 && got.touched) touched++;
        if (got.why) bad.push(`from ${at3(q)} toward ${d < 8 ? d * 45 : 'nothing'}: ${got.why}`);
      }
      // THE CONTROL: the same tops without the flag keep him
      if (ends(plain, q, 8).why?.startsWith('he stands on')) stands++;
    });
    expect(bad).toEqual([]);
    expect(places.length).toBe(20);
    expect(stands, 'the control: on plain tops he stays').toBe(20);
    expect(touched, 'he did come down on them').toBe(20);
  }, T);

  it('no jump from the floor beside the edge ends on it, single or double, straight or slanting', () => {
    // (at the plain wall and at a gate, at its post and under its lintel, from both sides)
    const [, winter, , spring] = B.edge.gates, places: P2[] = [[G.x0, (G.z0 + G.z1) / 2], [G.x0, winter[1] + B.edge.gateWide / 2 + EDGE_PARTS.post / 2], [G.x1, G.z0 + 8], [G.x1, spring[1]]];
    const stood = (level: Level): { tries: number; on: string[]; up: string[] } => {
      const out = { tries: 0, on: [] as string[], up: [] as string[] };
      for (const [x, z] of places) for (const way of [1, -1]) for (const off of [1.2, 2.4]) for (const slant of [-0.6, 0, 0.6]) for (const twice of [false, true]) for (const hold of [14, 24, 60]) {
        // (slanting or not, his line meets the wall at that place)
        const yaw = (way * Math.PI) / 2 + slant, start = { x: x - way * off, y: FLOOR, z: z + way * off * Math.tan(slant) }, { sim, p } = world(level, start, yaw);
        let on = '';
        out.tries++;
        for (let k = 0; k < 240; k++) {
          const i = k < hold ? heading(yaw) : emptyInput();
          if (k < 40) i.down.jump = true;
          if (k === 2 || (twice && k === 20)) i.pressed.jump = true;
          sim.step(i, FIXED_DT);
          const s = p.motor.grounded ? p.body.groundSolid : null;
          if (s && s.tag?.startsWith(EDGE_PARTS.tag)) on ||= `${at3(p.pos)} on ${show(s)}`;
        }
        if (on) out.on.push(on);
        if (!p.motor.grounded || Math.abs(p.pos.y - FLOOR) > 0.1) out.up.push(`from ${at3(start)}: at ${at3(p.pos)}`);
      }
      return out;
    };
    const got = stood(L);
    expect(got.tries).toBe(288);
    expect(got.on).toEqual([]);
    expect(got.up).toEqual([]);
    expect(stood(plainTops()).on.length, 'the control: on a plain top he can stand').toBeGreaterThan(0);
  }, T);
});
