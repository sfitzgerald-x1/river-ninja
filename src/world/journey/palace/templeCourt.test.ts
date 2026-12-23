// THE TEMPLE's GARDEN, ITS WALLS (`templeCourt.ts`), seed 1, on World Terrain's ground: both switches on for this file's builds only. With the switch off
// nothing has changed; its pieces neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a perch but the pagoda and the bridge; its
// closing walls have no hole and are all of one kind; its west side sheds him from the floor to the top, with the audience hall in either place.
// THE BUILDING ALONE IS MEASURED, at the heights it is built at (`asBuilt`; that the valley lifts it in one piece is `lift.test.ts`). That the garden is closed
// to a walker, and its descents, are measured on the finished level: `gardenWalls.test.ts`. The pagoda has its own tests, and so have the people.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { ARROW_WALK } from './arrowWalk';
import { COPING } from './copings';
import { GARDEN } from './garden';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { HALL_FIRST_ON, hallIsFirst } from './hallIsFirst';
import { LADDER } from './kit';
import { asBuilt } from './lift.testkit';
import { WEST } from './westWing';
import { COURT, COURT_GATE, COURT_HEAD_SHRINE, courtStands, TEMPLE_COURT_OF, TEMPLE_COURT_ON, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000;
const EPS = 1e-6;
type Axis = 'x' | 'z';
/** the garden's ground, and gate 3's gatehouse, which stands into it */
const P: Rect = GARDEN_PLAN.bounds, G3 = ARROW_WALK.g3;
const show = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS;

describe("the temple's garden, its walls (seed 1)", () => {
  let L: Level, off: Level, C: TempleCourtBuilt, ph: PhysicsWorld;
  /** the court with the audience hall in its other place (`HALL_FIRST_ON` turned over) */
  let other: Level;
  /** the garden without the ice on its west side (`COURT.ice.on`) */
  let noIce: Level;
  /** everything in and round the garden, the great stair and the forecourt's south end */
  let near: Solid[];
  const around = (l: Level) => l.solids.filter((s) => s.box.max.x > P.x0 - 6 && s.box.min.x < P.x1 + 8 && s.box.max.z > 830 && s.box.min.z < 922);
  beforeAll(() => {
    // (whatever the switches ship as: the levels are built here, and the switches go back to what they were)
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on], ice = COURT.ice.on, build = () => asBuilt(() => buildJourney(1));
    expect(ice, 'the west side ships with its ice').toBe(true);
    expect(shipped[0], 'the court and its ground go on together').toBe(shipped[1]);
    try {
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
      L = build();
      COURT.ice.on = false;
      noIce = build();
      COURT.ice.on = ice;
      HALL_FIRST_ON.on = !shipped[2];
      other = build();
      HALL_FIRST_ON.on = shipped[2];
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = false;
      off = build();
    } finally {
      COURT.ice.on = ice;
      [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped;
    }
    C = TEMPLE_COURT_OF.get(L)!;
    ph = new PhysicsWorld(L);
    near = around(L);
  }, T);
  /** both places of the hall, each with its name */
  const both = () => [L, other].map((l) => ({ l, name: hallIsFirst(l) ? 'the hall first' : 'the hall where it was' }));

  it('with the switch off the level is the one built without the call', async () => {
    expect(TEMPLE_COURT_OF.has(off)).toBe(false);
    expect([courtStands(off), courtStands(L)]).toEqual([false, true]);
    // THE CONTROL: the same sources, the switch ON, the call itself doing nothing
    vi.resetModules();
    vi.doMock('./templeCourt', async (original) => ({ ...(await original<typeof import('./templeCourt')>()), buildTempleCourt: () => null }));
    try {
      const court = await import('./templeCourt'), journey = await import('../../ascent/journey');
      court.TEMPLE_COURT_ON.on = true;
      (await import('../../palaceGround')).TEMPLE_COURT_GROUND_ON.on = false;
      // (these modules are fresh ones, the lift's switch among them)
      const bare = (await import('./lift.testkit')).asBuilt(() => journey.buildJourney(1));
      expect(off.solids).toEqual(bare.solids);
      expect(off).toEqual(bare);
    } finally {
      vi.doUnmock('./templeCourt');
      vi.resetModules();
    }
  }, T);

  it('no two of its pieces overlap, unless both belong to one stair or one rock', () => {
    const mine = [...C.added, ...C.changed], bad: string[] = [];
    const flight = new Map(C.stairs.flatMap((f) => f.steps.map((s) => [s.id, f.name] as const)));
    const over = (a: Solid, b: Solid, k: 'x' | 'y' | 'z') => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]);
    for (let i = 0; i < mine.length; i++)
      for (let j = i + 1; j < mine.length; j++) {
        const [a, b] = [mine[i], mine[j]];
        if (flight.has(a.id) && flight.get(a.id) === flight.get(b.id)) continue;
        if (a.tag === 'garden-rock' && b.tag === 'garden-rock' && Math.hypot(a.box.min.x + a.box.max.x - b.box.min.x - b.box.max.x, a.box.min.z + a.box.max.z - b.box.min.z - b.box.max.z) < 4) continue; // (the two crossed boxes of one cover rock)
        if (over(a, b, 'x') > 0.02 && over(a, b, 'y') > 0.02 && over(a, b, 'z') > 0.02) bad.push(`${show(a)} — ${show(b)}`);
      }
    expect(bad).toEqual([]);
  });

  it('no gap of 0.5 to 1 m between any two pieces, with the hall in either place', () => {
    // (a gap counts where its middle is open, over the ground, with both sides more than a step over the floor there)
    const bad: string[] = [];
    // (the slot gorge's remains north of z 912, x 50 … 61, are no part of the garden; two pieces of the palace it never touched are the palace's own matter)
    const gorge = (s: Solid) => s.box.min.x >= COURT.gorge.x0 && s.box.min.z >= COURT.gorge.z1;
    for (const { l, name } of both()) {
      const C = TEMPLE_COURT_OF.get(l)!, ph = new PhysicsWorld(l), near = around(l);
      for (const a of [...C.added, ...C.changed].filter((s) => !gorge(s)))
        for (const b of near) {
          if (a === b) continue;
          for (const [n, w] of [['x', 'z'], ['z', 'x']] as [Axis, Axis][]) {
            const g0 = Math.min(a.box.max[n], b.box.max[n]), g1 = Math.max(a.box.min[n], b.box.min[n]), gap = g1 - g0;
            if (gap < 0.5 - EPS || gap >= 1 - EPS) continue;
            const o0 = Math.max(a.box.min[w], b.box.min[w]), o1 = Math.min(a.box.max[w], b.box.max[w]);
            const y0 = Math.max(a.box.min.y, b.box.min.y), y1 = Math.min(a.box.max.y, b.box.max.y);
            if (o1 - o0 <= 0.02 || y1 - y0 <= 0.02) continue;
            const open = (): boolean => {
              const m = (g0 + g1) / 2;
              for (let o = o0 + 0.01; o < o1; o += 0.25)
                for (let y = y0 + 0.01; y < y1; y += 0.25) {
                  const x = n === 'x' ? m : o, z = n === 'x' ? o : m;
                  if (ph.terrainHeight(x, z) >= y || near.some((s) => holds(s, x, y, z))) continue;
                  if (y1 - ph.groundHeight(x, z, y).y > 0.3 + EPS) return true;
                }
              return false;
            };
            if (open()) bad.push(`${name}: ${gap.toFixed(2)} m along ${n}: ${show(a)} — ${show(b)}`);
          }
        }
    }
    expect(bad).toEqual([]);
  });

  it('every stair: risers of at most 0.3 m, and 2 m clear over every tread', () => {
    expect(C.stairs.map((f) => f.name)).toEqual(['great stair', 'pagoda stair']);
    expect(C.stairs.find((f) => f.name === 'great stair')!.steps.length).toBe(34);
    const bad: string[] = [];
    for (const f of C.stairs) {
      expect(f.steps.length, f.name).toBeGreaterThan(0);
      const tops = f.steps.map((s) => s.box.max.y).sort((p, q) => p - q);
      expect(tops[tops.length - 1], `${f.name}: its head`).toBeCloseTo(f.top, 6);
      [f.foot, ...tops].forEach((y, i, all) => { if (i && y - all[i - 1] > 0.3 + EPS) bad.push(`${f.name}: a riser of ${(y - all[i - 1]).toFixed(3)} m to ${y.toFixed(2)}`); });
      const x0 = Math.min(...f.steps.map((s) => s.box.min.x)), x1 = Math.max(...f.steps.map((s) => s.box.max.x));
      const z0 = Math.min(...f.steps.map((s) => s.box.min.z)), z1 = Math.max(...f.steps.map((s) => s.box.max.z));
      for (let x = x0 + 0.05; x < x1; x += 0.2)
        for (let z = z0 + 0.05; z < z1; z += 0.2) {
          const tread = Math.max(...f.steps.filter((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z).map((s) => s.box.max.y));
          if (!Number.isFinite(tread)) continue;
          const over = near.find((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.max.y > tread + EPS && s.box.min.y < tread + 2 - EPS);
          if (over) bad.push(`${f.name} at (${x.toFixed(2)}, ${tread.toFixed(2)}, ${z.toFixed(2)}): under or in ${show(over)}`);
        }
    }
    expect(bad).toEqual([]);
  });

  it('what stood here is gone: the wall walk with its flights and merlons, the lake, the gorge, the lanterns, every tree and rock of main', () => {
    const TAGS = new Set(['walk-deck', 'walk-stair', 'merlon', 'bridge', 'lake-bridge', 'moat-landing', 'rock', 'temple-step', 'run-rock', 'gorge-fill', 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);
    const inIt = (l: Level) => l.solids.filter((s) => s.box.max.x > P.x0 + EPS && s.box.min.x < P.x1 - EPS && s.box.max.z > P.z0 + EPS && s.box.min.z < P.z1 - EPS);
    // (what the garden itself built is no old piece, whatever its tag)
    const old = (l: Level) => inIt(l).filter((s) => TAGS.has(s.tag ?? '') && !TEMPLE_COURT_OF.get(l)?.added.includes(s));
    for (const { l, name } of both()) expect(old(l).map(show), name).toEqual([]);
    // (a tree of main's keeps its number; the plan's trees are new ones)
    const trunks = new Set(off.solids.filter((s) => s.tag === 'trunk').map((s) => s.id));
    expect(inIt(L).filter((s) => trunks.has(s.id)).map(show)).toEqual([]);
    const lit = (l: Level) => l.decor.filter((d) => d.kind === 'stoneLantern' && d.tag === 'garden' && d.pos.x > P.x0 && d.pos.x < P.x1 && d.pos.z > P.z0 && d.pos.z < P.z1).map((d) => d.id), had = new Set(lit(off));
    expect(lit(L).filter((id) => had.has(id))).toEqual([]);
    // THE CONTROL: all of it stood here
    expect([old(off).length > 40, had.size > 0], `${old(off).length} pieces, ${had.size} lanterns`).toEqual([true, true]);
  });

  it("the wall walk's door into the audience hall is walled up from the floor to its lintel, with the hall in either place", () => {
    const D = GARDEN.w4Door, [x0, x1] = GARDEN.hall.east, open: string[] = [];
    for (const { l, name } of both()) {
      const all = around(l);
      for (let z = D.z0 + 0.05; z < D.z1; z += 0.1) for (let y = COURT.floor + 0.05; y < D.head + 0.5; y += 0.1) for (const x of [x0 + 0.05, x1 - 0.05]) if (!all.some((s) => holds(s, x, y, z))) open.push(`${name}: (${x}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
    }
    expect(open.slice(0, 5)).toEqual([]);
    expect(off.solids.some((s) => holds(s, (x0 + x1) / 2, D.head - 1, (D.z0 + D.z1) / 2)), 'the control: with the switch off it is a door').toBe(HALL_FIRST_ON.on);
  });

  it('nothing to stand on in the garden over 68.3 but in the pagoda, on its balcony and on the bridge', () => {
    const MAY = new Set(['pagoda', 'pagoda stair']);
    // (the arched bridge, up to its crown; gate 3's gatehouse stands into the garden with a top nobody reaches)
    const A: Rect & { crown: number } = GARDEN_PLAN.bridge;
    const bridge = (s: Solid) => s.box.min.x >= A.x0 - 0.5 && s.box.max.x <= A.x1 + 0.5 && s.box.min.z >= A.z0 - 0.5 && s.box.max.z <= A.z1 + 0.5 && s.box.max.y <= COURT.floor + A.crown + EPS;
    const gate3 = (s: Solid) => s.box.min.x >= G3.x0 && s.box.max.x <= G3.x1 && s.box.max.z <= G3.z1 && s.box.max.y === LADDER.thickG3;
    const may = (s: Solid) => MAY.has(C.partOf.get(s.id) ?? '') || bridge(s) || gate3(s);
    const bad: string[] = [];
    for (const s of near) {
      const B = s.box;
      if (B.max.x <= P.x0 + EPS || B.min.x >= P.x1 - EPS || B.max.z <= P.z0 + EPS || B.min.z >= COURT.gatehouse.z0 - EPS) continue;
      if (B.max.y <= 68.3 + EPS || isUnstandableTop(s) || may(s)) continue;
      // open to the air anywhere: no other piece lies on it there
      let open: string | null = null;
      for (let x = B.min.x + 0.05; x < B.max.x && !open; x += 0.25)
        for (let z = B.min.z + 0.05; z < B.max.z && !open; z += 0.25)
          if (!near.some((q) => q !== s && holds(q, x, B.max.y + 0.01, z))) open = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
      if (open) bad.push(`${show(s)} at ${open}`);
    }
    expect(bad).toEqual([]);
  });

  it('the closing walls have no hole from the ground to their tops, but for the two gates', () => {
    const holes: string[] = [];
    const column = (what: string, x: number, z: number, top: number, from = -Infinity) => {
      for (let y = Math.max(from, ph.terrainHeight(x, z)) + 0.05; y < top; y += 0.25) if (!near.some((s) => holds(s, x, y, z))) { holes.push(`${what} at (${x}, ${y.toFixed(2)}, ${z})`); return; }
    };
    const { inner, west, east, gatehouse } = COURT, south = ARROW_WALK.gardenWall, bar = COURT_GATE.bar[0];
    for (let x = inner.west[0]; x <= inner.east[1] + EPS; x += 0.25) {
      const opening = x > bar.min.x && x < bar.max.x;
      column('inner wall', x, (inner.z0 + inner.z1) / 2, inner.top, opening ? gatehouse.head : undefined);
    }
    for (let x = P.x0; x <= P.x1 + EPS; x += 0.25) column('south wall', x, (south.z0 + south.z1) / 2, LADDER.barrierPagoda, x > G3.passage[0] && x < G3.passage[1] ? G3.head : undefined);
    // (the hall's own wall raised, the stair tower S3, then the court's own; at z 903 the last stairwell's south wall takes over)
    for (let z = west.raised[0]; z <= west.own.z1 + EPS; z += 0.25) column('west wall', -28.5, z, west.top);
    // (the palace's own piece first, then the garden's; just behind the face, where the berserker's gate has its leaves)
    for (let z = P.z0; z <= east.z1 + EPS; z += 0.25) column('east wall', east.x0 + 0.1, z, east.top);
    expect(holes).toEqual([]);
  });

  it('one kind of closing wall: a plain body, the last 0.3 m a slide-off piece over the whole of it, the foot at 67.4 or lower', () => {
    const tops: Record<string, number> = { 'inner wall': COURT.inner.top, 'west wall': COURT.west.top, 'east wall': COURT.east.top, 'walls beside the great stair': COURT.beside.top, gatehouse: COURT.gatehouse.top };
    const all = L.solids.filter((s) => C.partOf.has(s.id)), bad: string[] = [];
    for (const [name, top] of Object.entries(tops)) {
      const own = all.filter((s) => C.partOf.get(s.id) === name), caps = own.filter((s) => s.slideTop), bodies = own.filter((s) => !s.slideTop);
      expect([caps.length > 0, bodies.length > 0], name).toEqual([true, true]);
      for (const s of caps) {
        if (Math.abs(s.box.max.y - top) > EPS || Math.abs(s.box.max.y - s.box.min.y - COPING.high) > EPS) bad.push(`${name}: the coping ${show(s)}`);
        if (Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) > SLIDE_TOP_MAX_WIDTH + EPS) bad.push(`${name}: too wide, ${show(s)}`);
      }
      for (const s of bodies) {
        const B = s.box;
        // (what fills the drawbridge's doorway ends under the lintel, and the lintels hang)
        if (B.max.y < top - COPING.high - EPS) { if (!near.some((q) => q !== s && holds(q, (B.min.x + B.max.x) / 2, B.max.y + 0.01, (B.min.z + B.max.z) / 2))) bad.push(`${name}: ends low, ${show(s)}`); continue; }
        if (B.max.y > top - COPING.high + EPS) bad.push(`${name}: no coping, ${show(s)}`);
        const hangs = s.tag === 'lintel' || B.min.y === COURT.gatehouse.head || B.min.y === COURT.berserker.head;
        if (!hangs && B.min.y > COURT.foot + EPS) bad.push(`${name}: its foot, ${show(s)}`);
        for (let x = B.min.x + 0.05; x < B.max.x; x += 0.25)
          for (let z = B.min.z + 0.05; z < B.max.z; z += 0.25) if (!caps.some((q) => holds(q, x, top - 0.01, z))) { bad.push(`${name}: no coping at (${x.toFixed(2)}, ${z.toFixed(2)})`); x = Infinity; break; }
      }
    }
    expect(bad).toEqual([]);
  });

  it("the east wall stands on the face of the palace's own, from its end to behind the inner wall", () => {
    expect(GARDEN.east.x0, 'one face').toBe(P.x1);
    const own = C.added.filter((s) => C.partOf.get(s.id) === 'east wall'), low = (k: Axis) => Math.min(...own.map((s) => s.box.min[k])), high = (k: Axis) => Math.max(...own.map((s) => s.box.max[k]));
    expect([low('x'), high('x'), low('z'), high('z'), Math.max(...own.map((s) => s.box.max.y))]).toEqual([P.x1, P.x1 + 1.5, GARDEN.east.z1, COURT.inner.z1, 86]);
  });

  it("the berserker's gate: two shut leaves flush with the wall, behind them 1.5 m of room, and stone all round that", () => {
    const D = COURT.berserker, q: { x: number; z: number; half: number; head: number } = GARDEN_PLAN.berserkerGate, bad: string[] = [];
    const leaves = L.solids.filter((s) => s.tag === D.tag).sort((p, r) => p.box.min.z - r.box.min.z), at = (x: number, y: number, z: number) => near.filter((s) => holds(s, x, y, z));
    expect(leaves.map((s) => [s.box.min.x, s.box.max.x, s.box.min.z, s.box.max.z, s.box.max.y])).toEqual([[q.x, q.x + 0.3, q.z - q.half, q.z, q.head], [q.x, q.x + 0.3, q.z, q.z + q.half, q.head]]);
    const x0 = q.x + 0.3, x1 = x0 + D.deep, z0 = q.z - q.half, z1 = q.z + q.half;
    // (the steps end 5 cm short of the next piece: a summed 0.2 lands a hair on either side of it)
    const top = q.head - 0.05;
    for (let z = z0 + 0.1; z < z1 - 0.05; z += 0.2) for (let y = COURT.floor + 0.1; y < top; y += 0.2) {
      if (!at(q.x + 0.02, y, z).some((s) => s.tag === D.tag)) bad.push(`no leaf at (${y.toFixed(1)}, ${z.toFixed(1)})`);
      for (let x = x0 + 0.1; x < x1 - 0.05; x += 0.2) for (const s of at(x, y, z)) bad.push(`in the recess at (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}): ${show(s)}`);
      if (!at(x1 + 0.5, y, z).length) bad.push(`open behind at (${y.toFixed(1)}, ${z.toFixed(1)})`);
    }
    for (let x = x0 + 0.05; x < x1; x += 0.1) {
      for (let y = COURT.floor + 0.1; y < top; y += 0.2) for (const z of [z0 - 0.1, z1 + 0.1]) if (!at(x, y, z).length) bad.push(`open beside at (${x.toFixed(2)}, ${y.toFixed(1)}, ${z})`);
      for (let z = z0 + 0.1; z < z1 - 0.05; z += 0.2) if (!at(x, q.head + 0.1, z).length) bad.push(`open above at (${x.toFixed(2)}, ${z.toFixed(1)})`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
    // (whoever steps out of it stands on the garden's floor: World Terrain's ground is level under the recess too)
    const uneven: string[] = [];
    for (let x = q.x; x <= x1 + EPS; x += 0.3) for (let z = z0; z <= z1; z += 0.5) if (Math.abs(ph.terrainHeight(x, z) - COURT.floor) > 0.02) uneven.push(`(${x.toFixed(1)}, ${z}) at ${ph.terrainHeight(x, z).toFixed(2)}`);
    expect(uneven.slice(0, 5)).toEqual([]);
  });

  describe('the west side gives no hold', () => {
    const I = COURT.ice, S3 = WEST.s3, back = I.x - I.deep;
    const west = (l: Level) => l.solids.filter((s) => s.box.max.x > -43 && s.box.min.x < -27 && s.box.max.z > 832 && s.box.min.z < 904);
    const S3_TOP = WEST.top;
    /** how high the west side is at z: the hall's wall, the same raised, the stair tower, the court's own wall */
    const topAt = (z: number) => (z < COURT.west.raised[0] ? 82 : z < S3.z0 ? COURT.west.top : z < S3.z1 ? S3_TOP : COURT.west.top);
    /** every metre from the floor to the top, and just under the top */
    const heights = (from: number, top: number) => [...Array.from({ length: Math.ceil(top - from - 0.1) }, (_, k) => from + 0.1 + k), top - 0.05];
    it('its outer half metre is filled and sheds him, every 0.25 m and at every metre of height, and nothing is hollow behind it', () => {
      const bad: string[] = [];
      let n = 0;
      for (const { l, name } of both()) {
        const all = west(l);
        for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) for (const y of heights(COURT.floor, topAt(z))) {
          for (const x of [I.x - 0.02, I.x - I.deep / 2, back + 0.02]) {
            const at = all.filter((s) => holds(s, x, y, z));
            n++;
            if (at.length !== 1 || at[0].tag !== I.tag || !at[0].slideTop) bad.push(`${name}, (${x.toFixed(2)}, ${y.toFixed(2)}, ${z}): ${at.map(show).join(' and ') || 'open'}`);
          }
          if (!all.some((s) => holds(s, back - 0.02, y, z))) bad.push(`${name}, hollow at (${back - 0.02}, ${y.toFixed(2)}, ${z})`);
        }
      }
      expect(n).toBeGreaterThan(20_000);
      expect(bad.slice(0, 10)).toEqual([]);
    });
    it('the ice is drawn on what sheds and on nothing else: each layer half a metre deep', () => {
      for (const { l, name } of both()) {
        const ice = l.solids.filter((s) => s.tag === I.tag);
        expect(ice.length, name).toBe(I.pieces + 3);
        expect(ice.filter((s) => !s.slideTop || Math.abs(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) - I.deep) > EPS).map(show), name).toEqual([]);
      }
    });
    it('coping and layer end at the same height', () => {
      const bad: string[] = [];
      for (const { l, name } of both()) {
        const all = west(l), top = (of: string, x: number, z: number) => Math.max(...all.filter((s) => s.tag === of && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z).map((s) => s.box.max.y));
        for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) {
          if (z > S3.z0 && z < S3.z1) continue; // (the tower has no coping: its flat top)
          const a = top(COPING.tag, back - 0.02, z), b = top(I.tag, back + 0.02, z);
          if (Math.abs(a - topAt(z)) > EPS || Math.abs(b - topAt(z)) > EPS) bad.push(`${name}, z ${z}: the coping at ${a}, the ice at ${b}, not ${topAt(z)}`);
        }
      }
      expect(bad.slice(0, 10)).toEqual([]);
    });
    it("the stair tower's south edge sheds him, its passage is open, and its flat top is as it was", () => {
      const bad: string[] = [], [p0, p1] = S3.pass;
      for (const { l, name } of both()) {
        const all = west(l), at = (x: number, y: number, z: number) => all.filter((s) => holds(s, x, y, z));
        for (let x = S3.x0 + 0.1; x < S3.x1; x += 0.25) {
          const passage = x > p0 && x < p1;
          for (const z of [S3.z0 + 0.02, S3.z0 + I.deep - 0.02]) for (const y of heights(passage ? S3.ceiling : COURT.floor, S3_TOP)) {
            const here = at(x, y, z);
            // (the hall's west wall, x −42 … −41, has always run 3 m into the tower: it lies inside the layer there)
            if (!here.some((s) => s.tag === I.tag && s.slideTop) || (x > -41 + EPS && here.some((s) => !s.slideTop))) bad.push(`${name}, (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}): ${here.map(show).join(' and ') || 'open'}`);
          }
          // (over its flight's treads there, 70 at most)
          if (passage) for (let y = 70.1; y < S3.ceiling; y += 0.5) if (at(x, y, S3.z0 + 0.25).length) bad.push(`${name}, the passage is shut at (${x.toFixed(2)}, ${y.toFixed(2)})`);
        }
        for (let x = S3.x0 + 0.1; x < back; x += 0.5) for (let z = S3.z0 + I.deep + 0.1; z < S3.z1; z += 0.5) {
          const here = at(x, S3_TOP, z);
          if (here.length !== 1 || here[0].tag !== 'stair-tower' || here[0].slideTop) bad.push(`${name}, its top at (${x.toFixed(2)}, ${z.toFixed(2)}): ${here.map(show).join(' and ') || 'open'}`);
        }
      }
      expect(bad.slice(0, 10)).toEqual([]);
    });
  });

  it('the closed pockets give him back, and no zone of theirs touches a floor he may stand on', () => {
    const zones = L.zones.filter((q) => q.returnOnly && COURT.pockets.some((p) => p.min.x === q.box.min.x && p.min.z === q.box.min.z && p.max.x === q.box.max.x));
    expect(zones.length).toBe(COURT.pockets.length);
    // (the game's own test: a body's box, half a metre wider, `Motor.placedSafe`)
    const touched = (x: number, y: number, z: number) => zones.some((q) => x + 0.85 > q.box.min.x && x - 0.85 < q.box.max.x && z + 0.85 > q.box.min.z && z - 0.85 < q.box.max.z && y + 1.7 > q.box.min.y && y < q.box.max.y);
    const bad: string[] = [];
    const floor = (what: string, x0: number, z0: number, x1: number, z1: number, y: number) => {
      for (let x = x0 + 0.35; x <= x1 - 0.35 + EPS; x += 0.25) for (let z = z0 + 0.35; z <= z1 - 0.35 + EPS; z += 0.25) if (touched(x, y, z)) { bad.push(`${what} at (${x.toFixed(2)}, ${z.toFixed(2)})`); return; }
    };
    floor('the garden', P.x0, COURT.inner.z0 - 8, P.x1, COURT.inner.z0, 68);
    floor('the great stair', COURT.great.x0, COURT.great.z0, COURT.great.x1, COURT.great.head, 70);
    floor('the forecourt and the annex', -21.4, 906.6, 30, 916, 78);
    floor('the forecourt along its west wall', -21.4, 906.6, -10, 934, 78);
    expect(bad).toEqual([]);
    for (const [x, y, z] of [[-24, 68, 900], [-16, 68, 902], [16, 68, 902], [34, 68, 902], [34, 68, 911], [48, 68, 900], [55, 70, 905], [55, 70, 914], [60, 70, 910], [-27, 78, 918], [-23, 78, 910.5], [-31.5, 78, 933]]) expect(touched(x, y, z), `(${x}, ${z})`).toBe(true);
  });

  it('the entrance shrine’s place on the plan has the floor under it and room for a body', () => {
    const [x, z] = GARDEN_PLAN.shrines.entrance, y = COURT.floor;
    expect(Math.abs(ph.groundHeight(x, z, y + 0.1).y - y)).toBeLessThanOrEqual(0.05);
    expect(ph.isFree(box3(x - 0.5, y + 0.05, z - 0.5, x + 0.5, y + 2, z + 0.5))).toBe(true);
  });

  it('the last stairwell, which comes up behind the gate, no longer opens into the forecourt', () => {
    const G = WEST.gap, open: string[] = [], was: string[] = [], shut = (l: Level, x: number, y: number, z: number) => l.solids.some((s) => holds(s, x, y, z));
    for (let y = 78.2; y < 81; y += 0.2) for (let z = G.z0 + 0.1; z < G.z1; z += 0.2) { if (!shut(L, -21.7, y, z)) open.push(`(${y.toFixed(1)}, ${z.toFixed(1)})`); if (!shut(off, -21.7, y, z)) was.push('open'); }
    expect(open).toEqual([]);
    expect(was.length, 'the control: with the court off the gap is a way').toBeGreaterThan(100);
    const [gap] = L.solids.filter((s) => C.partOf.get(s.id) === 'west gap'), beside = L.solids.filter((s) => s !== gap && s.tag === 'temple-wall' && Math.abs(s.box.min.x + 22) < 1e-6 && (Math.abs(s.box.max.z - G.z0) < 1e-6 || Math.abs(s.box.min.z - G.z1) < 1e-6));
    expect(beside.length).toBe(2);
    // (and at its foot, from the alleys: across the whole of gate 6's old opening)
    const { x0, wall: t, g6 } = WEST.s4, foot: string[] = [];
    for (let y = WEST.terrace + 0.1; y < g6.head; y += 0.2) for (let z = g6.z0 + 0.1; z < g6.z1; z += 0.2) if (!shut(L, x0 + t / 2, y, z)) foot.push(`(${y.toFixed(1)}, ${z.toFixed(1)})`);
    expect(foot).toEqual([]);
    // (and between them the well is stone from its floor to over the head of that opening, so each of the two shuts it alone; over it the pocket)
    expect(78).toBeGreaterThan(g6.head);
    const well: string[] = [];
    for (let x = x0 + t + 0.2; x < WEST.s4.x1; x += 0.7) for (let z = WEST.s4.z0 + 0.8; z < WEST.s4.z1 - 0.6; z += 0.7) for (let y = WEST.terrace + 0.1; y < 78; y += 0.6) if (!shut(L, x, y, z)) well.push(`(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
    expect(well.slice(0, 5)).toEqual([]);
    for (const s of beside) expect([gap.box.max.y, gap.slideTop, gap.material], show(s)).toEqual([s.box.max.y, s.slideTop, s.material]);
  });

  // THE CEILING OF HIS JUMPS BESIDE A PLAIN WALL: 6.33 m over where he last stood, 7.21 beside a blade he launches (highest found, no proven limit): the
  // Movement Audit's rows, commit 252299ed on rn/movement-audit-ceiling (ceiling.test.ts WORLD=wall, bounceWall.test.ts ROW=flat FOE=launch); the Lead plans with 7.3
  // and asks 3.6 m of air under the inner wall's top. ONLY FROM A FLOOR HE STANDS ON: what a glide along a shedding roof adds is the audit's to measure
  // EVERY PLAIN FACE THAT RUNS TOWARD THE INNER WALL, from the solids and at every height: along one of 12 m or more he keeps his height over 40 m and more (the
  // Lead's rule, from the Movement Audit's curve). A solid that sheds him (`slideTop`) carries nobody. Open means: a body's width of air before it, in the garden
  const plainFaces = (l: Level, least = 12): { x: number; side: string; y: number[]; z: number[]; parts: string }[] => {
    const all = l.solids.filter((q) => q.box.max.x > P.x0 - 3 && q.box.min.x < P.x1 + 3 && q.box.max.z > P.z0 - 1 && q.box.min.z < P.z1 + 2 && q.box.max.y > 68), of = TEMPLE_COURT_OF.get(l)!.partOf;
    const rows = new Map<string, Map<number, string>>();
    for (const q of all) {
      if (q.slideTop) continue;
      for (const side of [-1, 1]) {
        const x = side > 0 ? q.box.max.x : q.box.min.x, out = x + side * 0.35;
        if (out < P.x0 || out > P.x1) continue;
        for (let y = 68.5; y < 86; y += 1) {
          if (y <= q.box.min.y || y >= q.box.max.y) continue;
          for (let k = Math.ceil(Math.max(q.box.min.z, P.z0) * 2); k <= Math.min(q.box.max.z, P.z1) * 2; k++) {
            // (nothing right before it, not even a thin front, nor a body's width out)
            if (all.some((o) => o !== q && (holds(o, x + side * 0.02, y, k / 2) || holds(o, out, y, k / 2)))) continue;
            const key = `${x.toFixed(2)}|${side}|${y}`, row = rows.get(key) ?? new Map<number, string>();
            rows.set(key, row.set(k, of.get(q.id) ?? q.tag ?? q.material));
          }
        }
      }
    }
    const found = new Map<string, { x: number; side: string; y: number[]; z: number[]; parts: Set<string> }>();
    for (const [key, row] of rows) {
      const [x, side, y] = key.split('|').map(Number), ks = [...row.keys()].sort((p, q) => p - q);
      for (let i = 0; i < ks.length; ) {
        let j = i;
        while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++;
        if ((ks[j] - ks[i]) / 2 >= least) {
          const at = `${x}|${side}`, was = found.get(at) ?? { x, side: side > 0 ? 'east' : 'west', y: [y, y], z: [Infinity, -Infinity], parts: new Set<string>() };
          was.y = [Math.min(was.y[0], y), Math.max(was.y[1], y)];
          was.z = [Math.min(was.z[0], ks[i] / 2), Math.max(was.z[1], ks[j] / 2)];
          for (let k = i; k <= j; k++) was.parts.add(row.get(ks[k])!);
          found.set(at, was);
        }
        i = j + 1;
      }
    }
    return [...found.values()].map((q) => ({ ...q, parts: [...q.parts].sort().join(', ') }));
  };
  it('the plain faces of 12 m or more toward the inner wall: with the ice the east side alone, without it both long sides', () => {
    const list = (l: Level, name: string) => {
      const faces = plainFaces(l).sort((p, q) => p.x - q.x);
      for (const q of faces) console.log(`PLAIN FACE, ${name}: x ${q.x} ${q.side}, y ${q.y.join(' to ')}, z ${q.z.join(' to ')}: ${q.parts}`);
      return faces.map((q) => [q.x, q.side, q.parts]);
    };
    const east = [P.x1, 'west', "berserker's gate, court-wall, east wall"];
    expect(list(L, 'with the ice')).toEqual([east]);
    expect(noIce.solids.filter((s) => s.tag === COURT.ice.tag).map(show)).toEqual([]);
    expect(list(noIce, 'without the ice')).toEqual([[P.x0, 'east', 'court-wall, lintel, stair-tower, west wall'], east]);
  });

  it('no floor within 10 m of the inner wall is high enough to bring him near its top', () => {
    let high = -Infinity, at = '';
    for (let x = P.x0 + 0.5; x < P.x1; x += 0.5) for (let z = COURT.inner.z0 - 10; z < COURT.gatehouse.z0 - 0.4; z += 0.5) {
      const g = ph.groundHeight(x, z, 78);
      if (g.solid?.slideTop || g.y > 78 || g.y <= high) continue;
      if (!ph.isFree(box3(x - 0.35, g.y + 0.02, z - 0.35, x + 0.35, g.y + 1.8, z + 0.35))) continue;
      high = g.y;
      at = `(${x}, ${g.y.toFixed(2)}, ${z})`;
    }
    expect(Math.min(COURT.inner.top, COURT.gatehouse.top) - (high + 7.3), `from ${at}`).toBeGreaterThanOrEqual(3.6);
  });

  it('no ground in the garden over 68.3, and the gatehouse’s passage is level', () => {
    const bad: string[] = [];
    for (let x = P.x0; x <= P.x1; x += 0.5) for (let z = P.z0; z <= P.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (y > 68.3) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`); }
    const G = COURT.gatehouse;
    for (let x = G.open[0]; x <= G.open[1]; x += 0.5) for (let z: number = G.z0; z <= G.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (Math.abs(y - 68) > 0.02) bad.push(`the passage (${x}, ${z}) at ${y.toFixed(2)}`); }
    expect(bad.slice(0, 20)).toEqual([]);
  });

  describe('nobody who comes down on a closing wall is put back by the game', () => {
    /** the real player let go 2 m over the wall, a direction held for 6 s: put back by the game, or still up there? (Not from just over it: whoever is SET DOWN
     *  on a slide-off top is moved off it by the motor's reset, and that try would never see the coping.) */
    const drops = (l: Level, starts: readonly { x: number; y: number; z: number }[]) => {
      const M: Level = { ...l, spawns: { ...l.spawns, enemies: [] } }, sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), out = { tries: 0, back: 0, stays: 0, moved: 0, touched: 0, first: '' };
      let back = 0, closed = 0;
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back++; else closed++; });
      for (const q of starts) for (let d = 0; d <= 8; d++) {
        const yaw = (d * Math.PI) / 4, was = back, shut = closed;
        p.respawn(q, sim.context(emptyInput(), FIXED_DT));
        if (Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) > 0.05) out.moved++;
        let down = false, on = false, last = { ...q }, ticks = 0;
        for (let k = 0; k < 360 && !down && back === was && closed === shut; k++) {
          const i = emptyInput();
          if (d < 8) { i.cameraYaw = yaw; i.move = { x: 0, y: 1 }; i.down.forward = i.down.sprint = true; }
          sim.step(i, FIXED_DT);
          if (back === was) (last = { ...p.pos }), (ticks = k);
          on ||= l.solids.some((s) => s.slideTop && Math.abs(p.pos.y - s.box.max.y) < 0.06 && p.pos.x > s.box.min.x - 0.35 && p.pos.x < s.box.max.x + 0.35 && p.pos.z > s.box.min.z - 0.35 && p.pos.z < s.box.max.z + 0.35);
          down = p.pos.y < q.y - 4;
        }
        out.tries++;
        if (on) out.touched++;
        const stays = !down && back === was && closed === shut;
        if (back > was) out.back++; else if (stays) out.stays++;
        if ((back > was || stays) && !out.first) out.first = `from (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}) toward ${d < 8 ? d * 45 : 'nothing'}: ${stays ? `still at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})` : `put back from (${last.x.toFixed(2)}, ${last.y.toFixed(2)}, ${last.z.toFixed(2)}) after ${(ticks / 60).toFixed(1)} s`}`;
      }
      return out;
    };
    it('dropped on the west side, along the line where coping and ice meet, with the hall in either place', () => {
      // (not beside a higher piece, where his start would lie in it: the wall steps up at z 853, the stair tower stands from z 866 to 876)
      const I = COURT.ice, W = COURT.west, starts: { x: number; y: number; z: number }[] = [], x = I.x - I.deep;
      for (let z = I.z[0] + 0.6; z < W.raised[0] - 0.4; z += 1.5) starts.push({ x, y: 82 + 2, z });
      for (let z = W.raised[0] + 0.5; z < W.raised[1] - 0.4; z += 1.5) starts.push({ x, y: W.top + 2, z });
      for (let z = W.own.z0 + 0.5; z < I.z[1]; z += 1.5) starts.push({ x, y: W.top + 2, z });
      for (const { l, name } of both()) {
        const got = drops(l, starts);
        console.log('DROPS', `the west side, ${name}`, JSON.stringify(got));
        expect(got.tries, name).toBeGreaterThan(150);
        expect(got, name).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
        // (the two together are 1 m wide: steering straight off it he is past it before he is down, so only a part of them touch)
        expect(got.touched / got.tries, `${name}: he was on it`).toBeGreaterThan(0.3);
      }
    }, T);
    it('dropped on the inner wall and on the east wall, whichever side he comes down on', () => {
      // (clear of the higher east wall, the west wall and the gatehouse at the inner wall's ends)
      const { inner: I, east: E } = COURT, z = (I.z0 + I.z1) / 2, x = (E.x0 + E.x1) / 2, on: Record<string, { x: number; y: number; z: number }[]> = { 'the inner wall': [], 'the east wall': [] };
      for (const [a, b] of [I.west, I.east]) for (let u = a + 1; u <= b - 1; u += 3) on['the inner wall'].push({ x: u, y: I.top + 2, z });
      for (let u = E.z0 + 1; u <= E.z1 - 1; u += 3) on['the east wall'].push({ x, y: E.top + 2, z: u });
      for (const [name, starts] of Object.entries(on)) {
        const got = drops(L, starts);
        console.log('DROPS', name, JSON.stringify(got));
        expect(got.tries, name).toBeGreaterThan(150);
        expect(got, name).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
        expect(got.touched / got.tries, `${name}: he was on it`).toBeGreaterThan(0.3);
      }
    }, T);
  });

  // THE REAL PLAYER ON FOOT, no enemies: the stick toward the next point, never a jump
  type Pace = 'walk' | 'run' | 'sprint';
  const goes = (from: [number, number, number], pts: readonly [number, number][], pace: Pace) => {
    const yaw = yawOf({ x: pts[0][0] - from[0], y: 0, z: pts[0][1] - from[2] });
    const M: Level = { ...L, spawns: { ...L.spawns, player: { x: from[0], y: ph.groundHeight(from[0], from[2], from[1] + 0.3).y, z: from[2] }, playerYaw: yaw, enemies: [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), track: { x: number; y: number; z: number }[] = [];
    for (const [x, z] of pts) {
      let n = 0;
      for (; n < 1200 && Math.hypot(p.pos.x - x, p.pos.z - z) > 0.4; n++) {
        const i = emptyInput(), y = yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
        i.move = { x: 0, y: pace === 'walk' ? 0.45 : 1 };
        i.down.forward = true;
        if (pace === 'sprint') i.down.sprint = true;
        i.cameraYaw = y;
        i.cameraPos = { x: p.pos.x - 4 * Math.sin(y), y: p.pos.y + 2.4, z: p.pos.z - 4 * Math.cos(y) };
        i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
        sim.step(i, FIXED_DT);
        track.push({ ...p.pos });
      }
      if (n >= 1200) return { there: false, at: `held at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) before (${x}, ${z})`, pos: { ...p.pos }, track };
    }
    return { there: true, at: '', pos: { ...p.pos }, track };
  };
  it('up the great stair every line passes the shrine at its head within its reach, 20 of 20', () => {
    const S = COURT_HEAD_SHRINE, bad: string[] = [];
    let n = 0;
    for (const x0 of [-7.4, -4, 0, 4, 7.4]) for (const [x1, pace] of [[-3, 'walk'], [3, 'run'], [0, 'sprint'], [x0 > 0 ? 3 : -3, 'sprint']] as [number, Pace][]) {
      const g = goes([x0, 69.6, 902.3], [[x1, 914.3], [x1 * 0.6, 916.4]], pace), near4 = Math.min(...g.track.map((q) => Math.hypot(q.x - S.x, q.z - S.z)));
      n++;
      if (!g.there || near4 >= 4) bad.push(`from x ${x0} to ${x1}, ${pace}: ${g.at || 'arrives'}, nearest ${near4.toFixed(2)} m`);
    }
    expect(n).toBe(20);
    expect(bad).toEqual([]);
  }, T);
  it('the landing is level, and the shrine has its floor and room there', () => {
    const G = COURT.great, bad: string[] = [];
    for (let x = G.x0 + 0.4; x < G.x1; x += 0.4) for (let z = G.z1 + 0.1; z < G.head + 1; z += 0.4) { if (z > COURT.headScreens.z0 - 0.1 && z < COURT.headScreens.z1 + 0.1 && Math.abs(x) > 3.4) continue; if (z > 915.9 && Math.abs(x) > 2.9) continue; const y = ph.groundHeight(x, z, G.top + 0.3).y; if (Math.abs(y - G.top) > 0.05) bad.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) at ${y.toFixed(2)}`); }
    expect(bad).toEqual([]);
    const S = COURT_HEAD_SHRINE;
    expect(ph.isFree(box3(S.x - 0.5, S.y + 0.02, S.z - 0.5, S.x + 0.5, S.y + 2, S.z + 0.5))).toBe(true);
  });
});
