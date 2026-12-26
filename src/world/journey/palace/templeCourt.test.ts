// THE TEMPLE's GARDEN, ITS WALLS (`templeCourt.ts`), seed 1, on World Terrain's ground: both switches on for this file's builds only, and the audience hall before the
// lane, as the garden needs it. With the switch off nothing has changed; its pieces neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a
// perch but what is named here; its closing walls have no hole and are all of one kind; the hall's side sheds him from the floor to the top.
// THE BUILDING ALONE IS MEASURED, at the heights it is built at (`asBuilt`; that the valley lifts it in one piece is `lift.test.ts`). That the garden is closed
// to a walker, and its descents, are measured on the finished level: `gardenWalls.test.ts`. The pagoda, the battle's edge with the berserker's house, the trees and the
// people have tests of their own.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { type Box3, box3, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { ownLanternBody } from '../lanternBodies';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { ARROW_WALK } from './arrowWalk';
import { COPING } from './copings';
import { GARDEN } from './garden';
import { BORDER_PARTS } from './gardenBorder';
import { doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PARTS } from './gardenParts';
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';
import { HALL_FIRST_ON, hallIsFirst } from './hallIsFirst';
import { HILLSIDE } from './hillsideReturn';
import { LADDER } from './kit';
import { asBuilt } from './lift.testkit';
import { SCENE_PARTS } from './gardenScenes';
import { TOWER_PARTS } from './gardenTower';
import { WEST } from './westWing';
import { COURT, COURT_GATE, COURT_HEAD_SHRINE, courtStands, TEMPLE_COURT_OF, TEMPLE_COURT_ON, waterGate, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000;
const EPS = 1e-6;
type Axis = 'x' | 'z';
/** the garden's bounds, and gate 3's gatehouse, which stands into it */
const P: Rect = GARDEN_PLAN.bounds, G3 = ARROW_WALK.g3;
/** the audience hall stands in the bounds' south-west corner and is no part of the garden */
const HC: { x: number; z: number } = GARDEN_PLAN.hallCorner, inHall = (x: number, z: number) => x < HC.x && z < HC.z;
/** the way in: steps in the lane, gate 3's passage, the landing and the broad steps down, as planned */
const TERRACE: { top: number; up: Rect; passage: Rect; floor: Rect; down: Rect; steps: number } = GARDEN_PLAN.terrace;
const PIERS: { deep: number; wide: number; east: readonly number[]; west: readonly number[] } = GARDEN_PLAN.buttresses;
const LEDGE: Rect & { top: number } = COURT.yard.ledge;
/** what the outer walls are built up to at one place along them: they are higher over the raised path and behind summer's tower */
const innerTop = (x: number): number => (x > COURT.inner.spring.from ? COURT.inner.spring.top : COURT.inner.winter.find((w) => x < w.to)?.top ?? COURT.inner.top);
const eastTop = (z: number): number => COURT.east.higher.find(([to]) => z < to)?.[1] ?? COURT.east.top;
const southTop = (x: number): number => COURT.south.higher.find(([a, b]) => x > a && x < b)?.[2] ?? COURT.south.top;
const show = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;
/** (a round solid is round here too: in the corners of its box there is air) */
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS
  && (s.shape !== 'cylinder' || Math.hypot(x - (s.box.min.x + s.box.max.x) / 2, z - (s.box.min.z + s.box.max.z) / 2) <= (s.box.max.x - s.box.min.x) / 2 + EPS);

describe("the temple's garden, its walls (seed 1)", () => {
  let L: Level, off: Level, C: TempleCourtBuilt, ph: PhysicsWorld;
  /** the garden without the ice on the hall's east wall (`COURT.ice.on`) */
  let noIce: Level;
  /** everything in and round the garden, the great stair and the forecourt's south end */
  let near: Solid[];
  const around = (l: Level) => l.solids.filter((s) => s.box.max.x > P.x0 - 6 && s.box.min.x < P.x1 + 8 && s.box.max.z > 830 && s.box.min.z < 922);
  const without = (gone: (s: Solid) => boolean, l = L): Level => ({ ...l, solids: l.solids.filter((s) => !gone(s)) });
  const part = (...names: string[]) => (s: Solid) => names.includes(C.partOf.get(s.id) ?? '');
  beforeAll(() => {
    // (whatever the switches ship as: the levels are built here, and the switches go back to what they were)
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on], ice = COURT.ice.on, build = () => asBuilt(() => buildJourney(1));
    expect(ice, "the hall's side ships with its ice").toBe(true);
    expect(shipped[0], 'the court and its ground go on together').toBe(shipped[1]);
    try {
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
      L = build();
      COURT.ice.on = false;
      noIce = build();
      COURT.ice.on = ice;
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

  it('with the switch off the level is the one built without the call', async () => {
    expect(TEMPLE_COURT_OF.has(off)).toBe(false);
    expect([courtStands(off), courtStands(L)]).toEqual([false, true]);
    expect([off, L, noIce].map(hallIsFirst), 'the hall comes first in all of them').toEqual([true, true, true]);
    // THE CONTROL: the same sources, the switch ON, the call itself doing nothing. (The switch brings the hall's move along: `palace.ts`)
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

  it('no two of its pieces overlap, unless both belong to one stair, one rock, one battlement or a wall and its own post', () => {
    const mine = [...new Set([...C.added, ...C.changed])], bad: string[] = [];
    const flight = new Map(C.stairs.flatMap((f) => f.steps.map((s) => [s.id, f.name] as const)));
    const over = (a: Solid, b: Solid, k: 'x' | 'y' | 'z') => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]);
    /** is `q` only in a corner of the round `c`'s box, or, at summer's tower, less than 0.25 m in its stone? Its footholds may be 0.6 m in: they are 2.5 m wide and flat, the drum is round, and at their ends no gap may be left between the two */
    const beside = (c: Solid, q: Solid) => {
      if (c.shape !== 'cylinder') return false;
      const x = (c.box.min.x + c.box.max.x) / 2, z = (c.box.min.z + c.box.max.z) / 2, deep = c.tag !== TOWER_PARTS.platform ? 0.02 : q.tag === SCENE_PARTS.edge.tag ? 0.6 : 0.25;
      return Math.hypot(Math.max(q.box.min.x - x, 0, x - q.box.max.x), Math.max(q.box.min.z - z, 0, z - q.box.max.z)) > (c.box.max.x - c.box.min.x) / 2 - deep;
    };
    const tags = (a: Solid, b: Solid, p: string, q: string) => (a.tag === p && b.tag === q) || (a.tag === q && b.tag === p);
    const pairs = (all: readonly Solid[]): string[] => {
      const bad: string[] = [];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const [a, b] = [all[i], all[j]];
          if (!(over(a, b, 'x') > 0.02 && over(a, b, 'y') > 0.02 && over(a, b, 'z') > 0.02)) continue;
          if (flight.has(a.id) && flight.get(a.id) === flight.get(b.id)) continue;
          if (tags(a, b, 'garden-rock', 'garden-rock') && Math.hypot(a.box.min.x + a.box.max.x - b.box.min.x - b.box.max.x, a.box.min.z + a.box.max.z - b.box.min.z - b.box.max.z) < 4) continue; // (the two crossed boxes of one cover rock)
          if (tags(a, b, TOWER_PARTS.battlement, TOWER_PARTS.battlement)) continue; // (small square stones side by side round a circle)
          if (tags(a, b, TOWER_PARTS.platform, TOWER_PARTS.tree)) continue; // (the great tree has grown into the tower)
          if (['court-wall', 'court-coping', 'forecourt-floor'].some((t) => tags(a, b, t, 'wall-post'))) continue; // (the palace's own posts, which the garden's walls were built up to)
          if (tags(a, b, 'court-wall', 'garden-door-house')) continue; // (winter's gatehouse is set into the old wall, stone in stone)
          if (tags(a, b, 'court-wall', 'spring-door-tree')) continue; // (the trunks beside spring's gate lean on the wall)
          if (tags(a, b, 'temple-wall', 'wall-post')) continue; // (the forecourt's walls end in posts that stand in them, as every wall of the valley does)
          if (beside(a, b) || beside(b, a)) continue;
          bad.push(`${show(a)} — ${show(b)}`);
        }
      return bad;
    };
    bad.push(...pairs(mine));
    // THE CONTROL (looked at before the garden's own pairs, so that a red garden does not hide it): a post 0.1 m deep in the landing
    const { floor: F, top } = TERRACE, landing = mine.find((s) => s.tag === 'garden-terrace' && s.box.max.x === F.x1)!;
    expect(pairs([landing, { id: 9_000_000, material: 'stone', tag: 'control', box: box3(F.x1 - 0.1, COURT.floor, F.z0 + 1, F.x1 + 1, top, F.z0 + 2) }]).length, 'the control').toBe(1);
    expect(bad).toEqual([]);
  });

  /** the gaps of 0.5 to 1 m between one of `mine` and anything */
  const gaps = (l: Level, mine: readonly Solid[]): string[] => {
    // (a gap counts where its middle is open, over the ground, with both sides more than a step over the floor there)
    const bad: string[] = [], ph = new PhysicsWorld(l), near = around(l);
    // (the slot gorge's remains north of z 912, x 50 … 61, are no part of the garden; two pieces of the palace it never touched are the palace's own matter)
    const gorge = (s: Solid) => s.box.min.x >= COURT.gorge.x0 && s.box.max.x <= COURT.gorge.x1 && s.box.min.z >= COURT.gorge.z1;
    for (const a of mine.filter((s) => !gorge(s)))
      for (const b of near) {
        if (a === b) continue;
        for (const [n, w] of [['x', 'z'], ['z', 'x']] as [Axis, Axis][]) {
          const g0 = Math.min(a.box.max[n], b.box.max[n]), g1 = Math.max(a.box.min[n], b.box.min[n]), gap = g1 - g0;
          if (gap < 0.5 - EPS || gap >= 1 - EPS) continue;
          if (a.tag === TOWER_PARTS.battlement && b.tag === TOWER_PARTS.battlement) continue; // (between two of its stones he looks and leaps out)
          if (gap < 0.7 - EPS && [a, b].some((s) => s.tag === 'garden-tree-winter') && [a, b].some((s) => s.tag === 'court-wall')) continue; // (one winter trunk before the north wall: no body, 0.7 m wide, gets in behind it)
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
          if (open()) bad.push(`${gap.toFixed(2)} m along ${n}: ${show(a)} — ${show(b)}`);
        }
      }
    return bad;
  };
  it('no gap of 0.5 to 1 m between any two pieces, trees and piers among them', () => {
    // THE CONTROL: a block 0.7 m before the plain face of the east wall, between two piers
    const [a, b] = PIERS.east, block: Solid = { id: 9_000_000, material: 'stone', tag: 'control', box: box3(P.x1 - 1.7, COURT.floor - 1, (a + PIERS.wide + b) / 2 - 0.5, P.x1 - 0.7, COURT.floor + 2, (a + PIERS.wide + b) / 2 + 0.5) };
    const slots = gaps({ ...L, solids: [...L.solids, block] }, [block]);
    expect([slots.length > 0, slots.every((q) => q.startsWith('0.70') && q.includes('court-wall'))], slots.join('; ')).toEqual([true, true]);
    expect(gaps(L, [...C.added, ...C.changed])).toEqual([]);
  }, T);

  it('every stair: risers of at most 0.3 m, and 2.3 m clear over every tread', () => {
    expect(C.stairs.map((f) => f.name)).toEqual(['great stair', 'way in, up', 'way in, down', ...GARDEN_PLAN.tiers.stairs.map((s) => s.name), 'pagoda stair']);
    expect(C.stairs.find((f) => f.name === 'great stair')!.steps.length).toBe(34);
    for (const way of ['up', 'down']) expect(C.stairs.find((f) => f.name === `way in, ${way}`)!.steps.length, way).toBe(TERRACE.steps);
    const AIR = 2.3;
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
          const over = near.find((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.max.y > tread + EPS && s.box.min.y < tread + AIR - EPS);
          if (over) bad.push(`${f.name} at (${x.toFixed(2)}, ${tread.toFixed(2)}, ${z.toFixed(2)}): under or in ${show(over)}`);
        }
    }
    expect(bad).toEqual([]);
  });

  it('what stood here is gone: the wall walk with its flights and merlons, the lake, the gorge, the lanterns, the west wing, every tree and rock of main', () => {
    const TAGS = new Set(['walk-deck', 'walk-stair', 'merlon', 'bridge', 'lake-bridge', 'moat-landing', 'rock', 'temple-step', 'run-rock', 'gorge-fill', 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post',
      'stair-tower', 'granary', 'door-sill', 'hall-edge', 'court-wall', 'court-coping', 'lintel']);
    // (what stands in the garden and not only in the hall. Gate 3's house, with its lintel, stands into it)
    const inIt = (l: Level) => l.solids.filter(({ box: { min, max } }) => max.x > P.x0 + EPS && min.x < P.x1 - EPS && max.z > P.z0 + EPS && min.z < P.z1 - EPS && !inHall(max.x - EPS, max.z - EPS) && !(min.x >= G3.x0 && max.x <= G3.x1 && max.z <= G3.z1));
    // (what the garden itself built is no old piece, whatever its tag)
    const old = (l: Level) => inIt(l).filter((s) => TAGS.has(s.tag ?? '') && !TEMPLE_COURT_OF.get(l)?.added.includes(s));
    expect(old(L).map(show)).toEqual([]);
    // (a tree of main's keeps its number; the plan's trees are new ones)
    const trunks = new Set(off.solids.filter((s) => s.tag === 'trunk').map((s) => s.id));
    expect(inIt(L).filter((s) => trunks.has(s.id)).map(show)).toEqual([]);
    const lit = (l: Level) => l.decor.filter((d) => d.kind === 'stoneLantern' && d.tag === 'garden' && d.pos.x > P.x0 && d.pos.x < P.x1 && d.pos.z > P.z0 && d.pos.z < P.z1).map((d) => d.id), had = new Set(lit(off));
    expect(lit(L).filter((id) => had.has(id))).toEqual([]);
    // THE CONTROL: all of it stood here
    const tags = new Set(old(off).map((s) => s.tag));
    expect([old(off).length > 60, had.size > 0], `${old(off).length} pieces, ${had.size} lanterns`).toEqual([true, true]);
    expect(['stair-tower', 'granary', 'door-sill', 'hall-edge', 'court-wall', 'court-coping', 'lintel'].filter((t) => !tags.has(t))).toEqual([]);
  });

  it('the storehouses behind the inner wall and the hall south of its corner stand on, cut at the outer walls and otherwise as they were', () => {
    const { g1, g2, g3, g5 } = WEST, bad: string[] = [];
    const at = (r: Rect) => off.solids.find((s) => s.tag === 'granary' && s.box.min.x === r.x0 && s.box.max.x === r.x1 && s.box.min.z === r.z0 && s.box.max.z === r.z1)!;
    // (by place: with the garden's ground there are fewer rocks before the palace, so its ids are others. A piece keeps one of its two ends, its foot follows the ground, and the hall's east wall gives its outer half metre to the ice)
    const now = (s: Solid) => L.solids.find((q) => q.tag === s.tag && q.box.min.x === s.box.min.x && (q.box.max.x === s.box.max.x || Math.abs(s.box.max.x - COURT.ice.deep - q.box.max.x) < 1e-6) && Math.abs(q.box.max.y - s.box.max.y) < 1e-6 && (q.box.min.z === s.box.min.z || q.box.max.z === s.box.max.z));
    const plan = ({ min, max }: Box3) => [min.x, min.z, max.x, max.y, max.z];
    expect(now(at(g1)), 'G1 stood wholly in the garden').toBeUndefined();
    expect(plan(now(at(g2))!.box), 'G2 stands behind the inner wall').toEqual(plan(at(g2).box));
    for (const r of [g3, g5]) { const b = at(r).box; expect(plan(now(at(r))!.box)).toEqual([b.min.x, COURT.inner.z1, b.max.x, b.max.y, b.max.z]); }
    // every wall of the hall that ran past its corner (its west wall is two pieces, cut there already) ends there, its coping with it
    const [e0, e1] = GARDEN.hall.east, past = off.solids.filter((s) => (s.tag === 'court-wall' || s.tag === COPING.tag) && s.box.min.x === e0 && s.box.max.x === e1 && s.box.min.z < HC.z && s.box.max.z > HC.z);
    expect(past.length, 'the wall and its coping ran on').toBe(2);
    for (const s of past) if (now(s)?.box.max.z !== HC.z || now(s)?.box.min.z !== s.box.min.z) bad.push(show(s));
    expect(bad).toEqual([]);
  });

  it("the wall walk's door into the audience hall is one piece of wall from the floor to its lintel", () => {
    const D = GARDEN.w4Door, [x0] = GARDEN.hall.east;
    /** the pieces it is made of, from the floor up; 'open' where there is none */
    const made = (l: Level) => { const all = around(l), out = new Set<string>(); for (let z = D.z0 + 0.05; z < D.z1; z += 0.1) for (let y = COURT.floor + 0.05; y < D.head; y += 0.1) out.add(all.filter((s) => holds(s, x0 + 0.05, y, z)).map((s) => s.tag).join(' and ') || 'open'); return [...out]; };
    expect(made(L)).toEqual(['court-wall']);
    expect(made(off).sort(), 'the control: with the switch off its sill is there').toContain('door-sill');
  });

  it('nothing to stand on in the garden over 68.3 but what the plan has there to be stood on, and that no higher than planned', () => {
    // (the pagoda with its two blocks, the way in, spring's walk, summer's tower, the river's rocks and bridge, and at the gates the edges he catches, the cherries' trunks and winter's stone)
    const MAY = new Set(['pagoda', 'terrace', "spring's walk", "summer's tower", 'river', 'doors', ...C.stairs.map((f) => f.name)]);
    const TAGS = new Set(['garden-set-rock']);
    // (the arched bridge, up to its crown; gate 3's gatehouse stands into the garden with a top nobody reaches)
    const A: Rect & { crown: number } = GARDEN_PLAN.bridge;
    const bridge = (s: Solid) => s.box.min.x >= A.x0 - 0.5 && s.box.max.x <= A.x1 + 0.5 && s.box.min.z >= A.z0 - 0.5 && s.box.max.z <= A.z1 + 0.5 && s.box.max.y <= COURT.floor + A.crown + EPS;
    const gate3 = (s: Solid) => s.box.min.x >= G3.x0 && s.box.max.x <= G3.x1 && s.box.max.z <= G3.z1 && s.box.max.y === LADDER.thickG3;
    const may = (s: Solid) => MAY.has(C.partOf.get(s.id) ?? '') || TAGS.has(s.tag ?? '') || bridge(s) || gate3(s);
    const bad: string[] = [];
    for (const s of near) {
      const B = s.box;
      if (B.max.x <= P.x0 + EPS || B.min.x >= P.x1 - EPS || B.max.z <= P.z0 + EPS || B.min.z >= COURT.gatehouse.z0 - EPS || inHall(B.max.x - EPS, B.max.z - EPS)) continue;
      if (B.max.y <= 68.3 + EPS || isUnstandableTop(s) || may(s)) continue;
      // open to the air anywhere: no other piece lies on it there
      let open: string | null = null;
      for (let x = B.min.x + 0.05; x < B.max.x && !open; x += 0.25)
        for (let z = B.min.z + 0.05; z < B.max.z && !open; z += 0.25)
          if (!near.some((q) => q !== s && holds(q, x, B.max.y + 0.01, z))) open = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
      if (open) bad.push(`${show(s)} at ${open}`);
    }
    expect(bad).toEqual([]);
    // (each of them inside the garden's walls no higher than the plan says)
    const inIt = ({ box: { min, max } }: Solid) => max.x > P.x0 + EPS && min.x < P.x1 - EPS && max.z > P.z0 + EPS && min.z < P.z1 - EPS;
    const high = (part: string) => Math.max(...C.added.filter((s) => C.partOf.get(s.id) === part && !s.slideTop && inIt(s)).map((s) => s.box.max.y));
    const { doors: D, tower, tiers, border, floor } = GARDEN_PLAN, stone = D.stone.axle + D.stone.r;
    const most: Record<string, number> = {
      terrace: TERRACE.top, 'way in, down': TERRACE.top, "spring's walk": tiers.high, "summer's tower": tower.platforms[tower.platforms.length - 1].top,
      river: floor + Math.max(border.bridge.crown, border.cascade.high * BORDER_PARTS.cascade.sides.z0.beside.high), doors: floor + Math.max(D.trunks.high, stone, SCENE_PARTS.edge.up),
    };
    for (const [part, top] of Object.entries(most)) expect(high(part), part).toBeCloseTo(top, 2);
  });

  it('every tree of the plan stands there once, and the berserker’s gate has its two leaves', () => {
    const K = GARDEN_PARTS.tree.tag, plan = Object.values(GARDEN_PLAN.trees).flat();
    const wrong = (l: Level): string[] => {
      const all = l.solids.filter((s) => s.tag?.startsWith(K)), here = ([x, z]: P2) => all.filter((s) => Math.hypot((s.box.min.x + s.box.max.x) / 2 - x, (s.box.min.z + s.box.max.z) / 2 - z) < 0.01).length;
      return [...plan.map(([x, z]): P2 => [x, z]).filter((q) => here(q) !== 1).map((q) => `${here(q)} trees at (${q.join(', ')})`), ...(all.length === plan.length ? [] : [`${all.length} trees, not ${plan.length}`])];
    };
    expect(wrong(L)).toEqual([]);
    const one = L.solids.find((s) => s.tag?.startsWith(K))!;
    expect(wrong({ ...L, solids: [...L.solids, { ...one, id: 9_000_000 }] }).length, 'the control: one tree twice').toBeGreaterThan(0);
    expect(L.solids.filter((s) => s.tag === COURT.berserker.tag).length).toBe(2);
    expect(off.solids.filter((s) => s.tag === COURT.berserker.tag).length).toBe(0);
  });

  /** every place where one of the closing walls is open, along its middle line, corners included, from the ground to the top it is planned with there. In a gate's opening what closes it lies further back: the shut leaves, and
   *  over spring's the niche's back wall. A place counts as closed where one of these holds it */
  const holes = (l: Level): string[] => {
    const { inner: I, west: W, step: S, east: E, south, gatehouse } = COURT, near = l.solids.filter((s) => s.box.max.x > P.x0 - 6 && s.box.min.x < P.x1 + 8 && s.box.max.z > 827 && s.box.min.z < 922), out: string[] = [], bar = COURT_GATE.bar[0], hall = 82, m = 0.1;
    const column = (what: string, x: number, z: number, top: number, from = -Infinity, behind: readonly P2[] = []) => {
      const places: P2[] = [[x, z], ...behind];
      for (let y = Math.max(from, ph.terrainHeight(x, z)) + 0.05; y < top; y += 0.25) if (!places.some(([u, v]) => near.some((s) => holds(s, u, y, v)))) { out.push(`${what} at (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`); return; }
    };
    /** in the opening of a gate that looks along this axis, `u` along its wall: the places behind (or, winter's stone, before) the wall's middle line that close it */
    const doors = doorPlaces(), N = GARDEN_PLAN.berserkerGate.walk;
    const shut = (into: readonly string[], u: number): P2[] => doors.filter((D) => into.includes(D.into) && u > (D.into === '+z' ? D.room.x0 : D.room.z0) && u < (D.into === '+z' ? D.room.x1 : D.room.z1)).flatMap((D): P2[] => {
      const w = D.leaf + (D.into === '-x' ? 0.1 : -0.1);
      return D.into === '+z' ? [[u, w]] : D.group === 1 ? [[w, u], [N.x1 + 0.1, u]] : [[w, u]];
    });
    for (let x = W.x0 + m; x < E.x1; x += 0.25) column('inner wall', x, (I.z0 + I.z1) / 2, innerTop(x), x > bar.min.x && x < bar.max.x ? gatehouse.head : undefined);
    for (let x = HC.x - 1 + m; x < E.x1; x += 0.25) column('south wall', x, (south.z0 + south.z1) / 2, x < south.x0 ? LADDER.barrierPagoda : southTop(x), x > G3.passage[0] && x < G3.passage[1] ? G3.head : undefined, shut(['+z'], x));
    for (let z = W.z0 + m; z < I.z1; z += 0.25) column('west wall', (W.x0 + W.x1) / 2, z, W.top, undefined, shut(['+x'], z));
    for (let x = W.x0 + m; x < HC.x; x += 0.25) column('at the hall, its north side', x, (S.z0 + S.z1) / 2, x < S.x1 ? S.top : hall);
    for (let z = south.z0 + m; z < HC.z; z += 0.25) column('at the hall, its east side', HC.x - COURT.ice.deep / 2, z, hall);
    for (let z = south.z0 + m; z < I.z1; z += 0.25) column('east wall', (E.x0 + E.x1) / 2, z, z < E.z0 ? south.top : eastTop(z), undefined, shut(['-x'], z));
    return out;
  };
  it('the closing walls have no hole from the ground to their tops, the seasons’ shut gates included, but for gate 3 and the temple’s gate', () => {
    // THE CONTROLS: each piece of it taken out leaves one
    for (const name of ['inner wall', 'west wall', 'step at the hall', 'east wall', 'south wall', 'water gate', 'west ice', "gates' openings in the walls"]) expect(holes(without(part(name))).length, name).toBeGreaterThan(0);
    // ... and so does each gate's own pair of leaves
    for (const { group } of doorPlaces()) expect(holes(without((s) => s.tag === doorTag(group))).length, doorTag(group)).toBeGreaterThan(0);
    expect(holes(L).slice(0, 10)).toEqual([]);
  });

  it('one kind of closing wall: a plain body, the last 0.3 m a slide-off piece over the whole of it, the foot at 67.4 or lower', () => {
    // (how high each piece is planned where it stands)
    const mx = (b: Box3) => (b.min.x + b.max.x) / 2, mz = (b: Box3) => (b.min.z + b.max.z) / 2;
    const tops: Record<string, (b: Box3) => number> = {
      'inner wall': (b) => innerTop(mx(b)), 'west wall': () => WEST.top, 'step at the hall': () => COURT.step.top, 'east wall': (b) => eastTop(mz(b)), 'south wall': (b) => southTop(mx(b)), 'east piers': (b) => eastTop(mz(b)), 'west piers': () => WEST.top,
      'walls beside the great stair': (b) => (b.max.x <= COURT.yard.west ? COURT.yard.top : COURT.beside.top), gatehouse: () => COURT.gatehouse.top,
    };
    const all = L.solids.filter((s) => C.partOf.has(s.id)), bad: string[] = [];
    for (const [name, topOf] of Object.entries(tops)) {
      const own = all.filter((s) => C.partOf.get(s.id) === name), caps = own.filter((s) => s.slideTop), bodies = own.filter((s) => !s.slideTop);
      expect([caps.length > 0, bodies.length > 0], name).toEqual([true, true]);
      for (const s of caps) {
        if (Math.abs(s.box.max.y - topOf(s.box)) > EPS || Math.abs(s.box.max.y - s.box.min.y - COPING.high) > EPS) bad.push(`${name}: the coping ${show(s)}`);
        if (Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) > SLIDE_TOP_MAX_WIDTH + EPS) bad.push(`${name}: too wide, ${show(s)}`);
      }
      for (const s of bodies) {
        const B = s.box, top = topOf(B);
        if (B.max.y < top - COPING.high - EPS) { bad.push(`${name}: ends low, ${show(s)}`); continue; }
        if (B.max.y > top - COPING.high + EPS) bad.push(`${name}: no coping, ${show(s)}`);
        // (over the temple's gate and over the stream's grille it hangs)
        const hangs = B.min.y === COURT.gatehouse.head || B.min.y === COURT.south.grille.head;
        if (!hangs && B.min.y > COURT.foot + EPS) bad.push(`${name}: its foot, ${show(s)}`);
        for (let x = B.min.x + 0.05; x < B.max.x; x += 0.25)
          for (let z = B.min.z + 0.05; z < B.max.z; z += 0.25) if (!caps.some((q) => holds(q, x, top - 0.01, z))) { bad.push(`${name}: no coping at (${x.toFixed(2)}, ${z.toFixed(2)})`); x = Infinity; break; }
      }
    }
    expect(bad).toEqual([]);
  });

  it('the outer walls stand on the bounds, their faces in line with what the palace has there, and the piers where the plan has them', () => {
    const own = (name: string) => C.added.filter(part(name)), low = (name: string, k: Axis) => Math.min(...own(name).map((s) => s.box.min[k])), high = (name: string, k: Axis) => Math.max(...own(name).map((s) => s.box.max[k]));
    const frame = (name: string) => [low(name, 'x'), high(name, 'x'), low(name, 'z'), high(name, 'z')], A = ARROW_WALK.gardenWall;
    expect(frame('inner wall')).toEqual([P.x0, P.x1, P.z1, P.z1 + 1]);
    expect(frame('west wall')).toEqual([WEST.west.x0, P.x0, HC.z - 1, WEST.west.z0]);
    expect(frame('step at the hall')).toEqual([P.x0, GARDEN.hall.west[0], HC.z - 1, HC.z]);
    expect([low('east wall', 'x'), low('east wall', 'z'), high('east wall', 'z')]).toEqual([P.x1, P.z0, P.z1 + 1]);
    expect(frame('south wall')).toEqual([A.x1, high('east wall', 'x'), A.z0, P.z0]);
    // (both walls it carries on are as high where it meets them)
    const beside = (x: number, z: number) => Math.max(...L.solids.filter((s) => !C.added.includes(s) && holds(s, x, s.box.max.y, z)).map((s) => s.box.max.y));
    expect([beside(A.x1 - 0.1, A.z0 + 0.5), beside(WEST.west.x0 + 0.5, WEST.west.z0 + 0.5)]).toEqual([COURT.south.top, COURT.west.top]);
    for (const [name, at, x0] of [['east piers', PIERS.east, P.x1 - PIERS.deep], ['west piers', PIERS.west, P.x0]] as const)
      expect(own(name).filter((s) => !s.slideTop).map((s) => [s.box.min.x, s.box.max.x, s.box.min.z, s.box.max.z]), name).toEqual(at.map((z) => [x0, x0 + PIERS.deep, z, z + PIERS.wide]));
  });

  it("the stream's grille: shut, as wide as the stream and as thick as the wall, flush with it, and no hold", () => {
    const { head, tag } = COURT.south.grille, { line: [[x]], wide, surface } = GARDEN_PLAN.stream, G = waterGate(), all = L.solids.filter((s) => s.tag === tag);
    expect(all.map((s) => [s.box.min.x, s.box.min.z, s.box.max.x, s.box.max.z, s.box.max.y, s.slideTop])).toEqual([[G.x0, ARROW_WALK.gardenWall.z0, G.x1, P.z0, head, true]]);
    expect([G.x0, G.x1]).toEqual([x - wide / 2, x + wide / 2]);
    expect([all[0].box.min.y < GARDEN_PLAN.stream.bed, head > surface + 1], 'from under the bed to well over the water').toEqual([true, true]);
    // nobody gets through: a crouching body's room, in the middle of the wall
    const room = box3(x - 0.35, COURT.floor + 0.02, (G.z0 + G.z1) / 2 - 0.35, x + 0.35, head - 0.02, (G.z0 + G.z1) / 2 + 0.35);
    expect(ph.isFree(room)).toBe(false);
    expect(new PhysicsWorld(without((s) => s.tag === tag)).isFree(room), 'the control: without it the way is open').toBe(true);
  });

  it('the way in: its passage and its landing are one level floor, stone down to the ground, with no rail on it and nothing else but the save point’s own lantern', () => {
    const { top, passage: Q, floor: F } = TERRACE;
    const wrong = (l: Level): string[] => {
      // (by its number, and only this one: `ownLanternBody`)
      const own = ownLanternBody(l, l.checkpoints.find((c) => c.name === 'Garden gate shrine')!), clear = { ...l, solids: l.solids.filter((q) => q.id !== own) };
      const bad: string[] = [], ph = new PhysicsWorld(clear), near = around(clear);
      for (const [what, r] of [['the passage', Q], ['the landing', F]] as const) for (let x = r.x0 + 0.125; x < r.x1; x += 0.25) for (let z = r.z0 + 0.125; z < r.z1; z += 0.25) {
        // (looked at from as high as gate 3's passage lets him stand)
        const g = ph.groundHeight(x, z, top + 2.3), at = `${what} at (${x.toFixed(2)}, ${z.toFixed(2)})`;
        if (Math.abs(g.y - top) > EPS || g.solid?.slideTop) bad.push(`${at}: ${g.y.toFixed(2)}${g.solid?.slideTop ? ', shedding' : ''}`);
        for (let y = ph.terrainHeight(x, z) + 0.05; y < top; y += 0.25) if (!near.some((s) => holds(s, x, y, z))) { bad.push(`${at}: hollow at ${y.toFixed(2)}`); break; }
      }
      return bad;
    };
    expect(wrong(L).slice(0, 5)).toEqual([]);
    // THE CONTROLS: a rail along its east side; the landing taken out
    const rail: Solid = { id: 9_000_000, material: 'stone', tag: 'control', slideTop: true, box: box3(F.x1 - COURT.parapet.thick, top, F.z0, F.x1, top + COURT.parapet.high, F.z1) };
    expect(wrong({ ...L, solids: [...L.solids, rail] }).length, 'a rail').toBeGreaterThan(0);
    expect(wrong(without((s) => s.tag === 'garden-terrace')).length, 'without it').toBeGreaterThan(0);
  });

  describe("the hall's east side gives no hold", () => {
    const I = COURT.ice, back = I.x - I.deep, TOP = 82;
    const west = (l: Level) => l.solids.filter((s) => s.box.max.x > -43 && s.box.min.x < -27 && s.box.max.z > 832 && s.box.min.z < 854);
    /** every metre from the floor to the top, and just under the top */
    const heights = (from: number, top: number) => [...Array.from({ length: Math.ceil(top - from - 0.1) }, (_, k) => from + 0.1 + k), top - 0.05];
    const wrong = (l: Level): { n: number; bad: string[] } => {
      const bad: string[] = [], all = west(l);
      let n = 0;
      for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) for (const y of heights(COURT.floor, TOP)) {
        for (const x of [I.x - 0.02, I.x - I.deep / 2, back + 0.02]) {
          const at = all.filter((s) => holds(s, x, y, z));
          n++;
          if (at.length !== 1 || at[0].tag !== I.tag || !at[0].slideTop) bad.push(`(${x.toFixed(2)}, ${y.toFixed(2)}, ${z}): ${at.map(show).join(' and ') || 'open'}`);
        }
        if (!all.some((s) => holds(s, back - 0.02, y, z))) bad.push(`hollow at (${back - 0.02}, ${y.toFixed(2)}, ${z})`);
      }
      return { n, bad };
    };
    it('its outer half metre is filled and sheds him, every 0.25 m and at every metre of height, and nothing is hollow behind it', () => {
      expect([I.x, ...I.z], 'from the south wall to the corner').toEqual([HC.x, P.z0, HC.z]);
      const { n, bad } = wrong(L);
      expect(n).toBeGreaterThan(3_000);
      expect(bad.slice(0, 10)).toEqual([]);
      expect(wrong(noIce).bad.length, 'the control: without the ice').toBe(n);
    });
    it('the ice is drawn on what sheds and on nothing else: each layer half a metre deep', () => {
      const ice = L.solids.filter((s) => s.tag === I.tag);
      expect(ice.length).toBe(I.pieces);
      expect(ice.filter((s) => !s.slideTop || Math.abs(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) - I.deep) > EPS).map(show)).toEqual([]);
      expect(noIce.solids.filter((s) => s.tag === I.tag).map(show)).toEqual([]);
    });
    it('coping and layer end at the same height', () => {
      const bad: string[] = [], all = west(L), top = (of: string, x: number, z: number) => Math.max(...all.filter((s) => s.tag === of && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z).map((s) => s.box.max.y));
      for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) {
        const a = top(COPING.tag, back - 0.02, z), b = top(I.tag, back + 0.02, z);
        if (Math.abs(a - TOP) > EPS || Math.abs(b - TOP) > EPS) bad.push(`z ${z}: the coping at ${a}, the ice at ${b}, not ${TOP}`);
      }
      expect(bad.slice(0, 10)).toEqual([]);
    });
  });

  /** (the game's own test: a body's box, half a metre wider, `Motor.placedSafe`) */
  const touches = (zones: Level['zones'], x: number, y: number, z: number) => zones.some((q) => x + 0.85 > q.box.min.x && x - 0.85 < q.box.max.x && z + 0.85 > q.box.min.z && z - 0.85 < q.box.max.z && y + 1.7 > q.box.min.y && y < q.box.max.y);
  it('the closed pockets give him back, and no zone of theirs touches a floor he may stand on', () => {
    const pockets = L.zones.filter((q) => q.returnOnly && COURT.pockets.some((p) => p.min.x === q.box.min.x && p.min.z === q.box.min.z && p.max.x === q.box.max.x));
    expect(pockets.length).toBe(COURT.pockets.length);
    const zones = [...pockets, ...L.zones.filter((q) => q.tag === HILLSIDE.tag)], bad: string[] = [];
    const floor = (what: string, x0: number, z0: number, x1: number, z1: number, y: number) => {
      for (let x = x0 + 0.36; x <= x1 - 0.36 + EPS; x += 0.25) for (let z = z0 + 0.36; z <= z1 - 0.36 + EPS; z += 0.25) if (touches(zones, x, y, z)) { bad.push(`${what} at (${x.toFixed(2)}, ${z.toFixed(2)})`); return; }
    };
    floor('the garden north of the hall', P.x0, HC.z, P.x1, P.z1, COURT.floor);
    floor('the garden beside the hall', HC.x, P.z0, P.x1, HC.z, COURT.floor);
    // (its first half metre lies beside the hillside's own strip, behind its west wall: that one is the palace's, and `touches` asks for half a metre more than a body)
    floor('the hall', GARDEN.hall.x0 + 0.55, P.z0 + 0.55, GARDEN.hall.x1, HC.z - 1, COURT.floor);
    floor('the great stair', COURT.great.x0, COURT.great.z0, COURT.great.x1, COURT.great.head, 70);
    floor('the forecourt and the annex', -21.4, 906.6, 30, 916, 78);
    floor('the forecourt along its west wall', -21.4, 906.6, -10, 934, 78);
    // (the filled ground behind the low walls east of the great stair: he may stand on it and come back from it)
    floor('the ledge behind the inner wall', LEDGE.x0, LEDGE.z0, LEDGE.x1, LEDGE.z1, LEDGE.top);
    // (whoever waits behind a gate stands in its room, and the berserker in his niche)
    for (const D of doorPlaces()) floor(`the room behind gate ${D.group}`, D.room.x0, D.room.z0, D.room.x1, D.room.z1, COURT.floor);
    const N = GARDEN_PLAN.berserkerGate;
    floor('the berserker’s niche', N.x, N.walk.z0, N.walk.x1, N.walk.z1, N.walk.top);
    expect(bad).toEqual([]);
    // behind the inner wall from end to end, in what is left of the alleys and of the yard, in the gorge's remains, over the stairwell's filling, and outside the west walls
    for (const [x, y, z] of [[-54, 72.5, 900], [-37, 72.5, 900], [-24, 68, 900], [-16, 68, 902], [-37, 72.5, 912], [-55, 72.5, 916], [-45, 72.5, 925], [34, 68, 902], [34, 68, 911], [48, 68, 900], [55, 70, 905], [55, 70, 914], [60, 70, 910], [90, 68, 902], [111, 68, 900], [100, 68, 912], [-27, 78, 918], [-23, 78, 910.5], [-31.5, 78, 933], [-59, 71, 860], [-59, 71, 880], [-50, 71, 840], [-43, 71, 851]]) expect(touches(zones, x, y, z), `(${x}, ${z})`).toBe(true);
  });
  it("the hillside's return zone ends at the garden's walls: with the old one he would be put back out of winter", () => {
    const winter = (zones: Level['zones']) => { let n = 0; for (let x = P.x0 + 0.35; x < HC.x; x += 0.5) for (let z = HC.z + 0.35; z < P.z1; z += 0.5) if (touches(zones, x, COURT.floor, z)) n++; return n; };
    const back = (l: Level) => l.zones.filter((q) => q.kind === 'deepWater');
    expect([back(L).filter((q) => q.tag === HILLSIDE.tag).length, winter(back(L))]).toEqual([HILLSIDE.strips.length, 0]);
    expect(winter(back(off)), 'the control: with the switch off it reaches over that ground').toBeGreaterThan(100);
  });

  it('the entrance shrine’s place on the plan has the terrace’s floor under it and room for a body', () => {
    const [x, z] = GARDEN_PLAN.shrines.entrance, y = TERRACE.top;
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
  // (`per`: samples a metre; `only`: faces at these x alone)
  /** `long`: its longest run without a break */
  interface Face { x: number; side: string; y: number[]; z: number[]; long: number; tags: string[] }
  const plainFaces = (l: Level, least = 12, per = 2, only: (x: number) => boolean = () => true): Face[] => {
    const all = l.solids.filter((q) => q.box.max.x > P.x0 - 3 && q.box.min.x < P.x1 + 3 && q.box.max.z > P.z0 - 1 && q.box.min.z < P.z1 + 2 && q.box.max.y > 68);
    const rows = new Map<string, Map<number, string>>();
    for (const q of all) {
      // (a round one has no straight face to run along)
      if (q.slideTop || q.shape === 'cylinder') continue;
      for (const side of [-1, 1]) {
        const x = side > 0 ? q.box.max.x : q.box.min.x, out = x + side * 0.35;
        if (out < P.x0 || out > P.x1 || !only(x)) continue;
        for (let y = 68.5; y < WEST.top; y += 1) {
          if (y <= q.box.min.y || y >= q.box.max.y) continue;
          for (let k = Math.ceil(Math.max(q.box.min.z, P.z0) * per); k <= Math.min(q.box.max.z, P.z1) * per; k++) {
            if (inHall(out, k / per)) continue;
            // (nothing right before it, not even a thin front, nor a body's width out)
            if (all.some((o) => o !== q && (holds(o, x + side * 0.02, y, k / per) || holds(o, out, y, k / per)))) continue;
            const key = `${x.toFixed(2)}|${side}|${y}`, row = rows.get(key) ?? new Map<number, string>();
            rows.set(key, row.set(k, q.tag ?? q.material));
          }
        }
      }
    }
    const found = new Map<string, Omit<Face, 'tags'> & { tags: Set<string> }>();
    for (const [key, row] of rows) {
      const [x, side, y] = key.split('|').map(Number), ks = [...row.keys()].sort((p, q) => p - q);
      for (let i = 0; i < ks.length; ) {
        let j = i;
        while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++;
        if ((ks[j] - ks[i]) / per >= least) {
          const at = `${x}|${side}`, was = found.get(at) ?? { x, side: side > 0 ? 'east' : 'west', y: [y, y], z: [Infinity, -Infinity], long: 0, tags: new Set<string>() };
          was.y = [Math.min(was.y[0], y), Math.max(was.y[1], y)];
          was.z = [Math.min(was.z[0], ks[i] / per), Math.max(was.z[1], ks[j] / per)];
          was.long = Math.max(was.long, (ks[j] - ks[i]) / per);
          for (let k = i; k <= j; k++) was.tags.add(row.get(ks[k])!);
          found.set(at, was);
        }
        i = j + 1;
      }
    }
    return [...found.values()].map((q) => ({ ...q, tags: [...q.tags].sort() })).sort((p, q) => p.x - q.x);
  };
  /** THE EXCEPTIONS, by tag, each with its reason */
  /** TWO WALLS WITH A SEASON's GATE IN THEM, FLOWN with the real player and all he can do, alone and off a launched archer (the Movement Audit, 25 Dec, 14,000 tries): nobody got over the inner wall, and under its top 6.82 m are
   *  left from the west wall and 9.54 m from the east wall, where 3.6 are asked. The flights hold for these stretches alone: a longer one has not been flown */
  const flown = ({ x, z }: Pick<Face, 'x' | 'z'>): boolean => (x === P.x0 && z[0] >= 862 && z[1] <= 885) || (x === P.x1 && z[0] >= 874 && z[1] <= 889);
  const allowed = ({ x, y, z, tags }: Face): boolean => flown({ x, z }) ||
    // the pagoda's storeys and its balcony's edge are 16 m long at most, and end 39 m before the inner wall
    (tags.every((t) => t.startsWith('pagoda')) && z[1] - z[0] <= 16 + EPS && P.z1 - z[1] >= 39 - EPS)
    // the way in's landing is only 1.5 m high: no wall to run along
    || (tags.every((t) => t === 'garden-terrace' || t === 'court-stair') && y[1] <= 69.5);
  const list = (l: Level, name: string): Face[] => {
    const faces = plainFaces(l);
    for (const q of faces) console.log(`PLAIN FACE, ${name}: x ${q.x} ${q.side}, y ${q.y.join(' to ')}, z ${q.z.join(' to ')}, ${q.long} m on end: ${q.tags.join(', ')}${allowed(q) ? ' (allowed)' : ''}`);
    return faces;
  };
  const at = (faces: Face[]) => faces.filter((q) => !allowed(q)).map((q) => [q.x, q.side]);
  /** the longest run on one of the garden's faces */
  const run = (faces: Face[], x: number) => Math.max(0, ...faces.filter((q) => q.x === x).map((q) => q.long));
  it('no plain face of 12 m or more runs toward the inner wall, but the pagoda’s', () => {
    const faces = list(L, 'as built');
    expect(faces.some((q) => q.tags.some((t) => t.startsWith('pagoda'))), 'the pagoda is still an exception that is needed').toBe(true);
    // THE CONTROLS (before the garden itself is asked, so that a red garden does not hide them): without the ice the hall's side is a face, without the piers the west and the east wall are plain over 25 m and more
    expect(at(list(noIce, 'without the ice'))).toContainEqual([HC.x, 'east']);
    const bare = list(without(part('east piers', 'west piers')), 'without the piers');
    expect([run(bare, P.x0) > 25, run(bare, P.x1) > 25]).toEqual([true, true]);
    expect(at(faces)).toEqual([]);
  }, T);

  it('along the east wall no plain face is longer than 8 m', () => {
    const east = (l: Level) => plainFaces(l, 8.05, 10, (x) => x > P.x1 - 3);
    expect(run(east(without(part('east piers'))), P.x1), 'the control: without the piers').toBeGreaterThan(25);
    expect(east(L).filter((q) => !flown(q)).map((q) => `x ${q.x}, looking ${q.side}: ${q.long.toFixed(1)} m on end, y ${q.y.join(' to ')}, z ${q.z.join(' to ')}`)).toEqual([]);
  }, T);

  // THE RAISED PATH IS THE ONE FLOOR NEAR THE INNER WALL, and how near it may come is FLOWN with the real player, not reckoned (the Movement Audit, 24 Dec: 4.25 m are left over its high stage; summer's tower, under the east
  // wall, leaves 3.80). Those flights hold for these places and heights alone: any other floor in the strip has not been flown and does not belong there.
  it('within 10 m of the inner wall there is no floor over 68.3 but the raised path the plan has there, as far below the wall as was flown', () => {
    const { mid, high, decks, stairs } = GARDEN_PLAN.tiers, E = SCENE_PARTS.edge;
    /** the raised path's floors, by place: a deck, a stair, or an edge he catches on a deck's outer side */
    const flown = (x: number, y: number, z: number): boolean => {
      const on = (r: Rect, more = 0) => x >= r.x0 - more && x <= r.x1 + more && z >= r.z0 - more && z <= r.z1 + more;
      return decks.some((d) => (on(d.rect) && Math.abs(y - (d.on === 'mid' ? mid : high)) < 0.01) || (on(d.rect, E.deep) && y < (d.on === 'mid' ? mid : high))) || stairs.some((s) => on(s.rect) && y <= (s.to === 'mid' ? mid : high) + EPS);
    };
    const floors = (w: PhysicsWorld): { other: string[]; least: number; seen: number } => {
      const other: string[] = [];
      let least = Infinity, seen = 0;
      for (let x = P.x0 + 0.5; x < P.x1; x += 0.5) for (let z = COURT.inner.z0 - 10; z < (Math.abs(x) < COURT.gatehouse.x1 + 0.4 ? COURT.gatehouse.z0 : COURT.inner.z0) - 0.4; z += 0.5) {
        const g = w.groundHeight(x, z, 78);
        if (g.solid?.slideTop || g.y > 78 || !w.isFree(box3(x - 0.35, g.y + 0.02, z - 0.35, x + 0.35, g.y + 1.8, z + 0.35))) continue;
        // (7.3 m is what the Lead reckons for a flight off a launched enemy, 3.6 what has to be left over it; the wall's own top there)
        least = Math.min(least, innerTop(x) - (g.y + 7.3));
        if (g.y <= 68.3 + EPS) continue;
        if (flown(x, g.y, z)) seen++; else other.push(`(${x}, ${g.y.toFixed(2)}, ${z})${g.solid ? ` ${g.solid.tag}` : ''}`);
      }
      return { other, least, seen };
    };
    const got = floors(ph);
    expect(got.other.slice(0, 10)).toEqual([]);
    expect(got.seen, 'the raised path is there').toBeGreaterThan(50);
    expect(got.least, 'left under the wall’s own top').toBeGreaterThanOrEqual(3.6 - EPS);
    // THE CONTROLS: a block 1 m high on the clear ground of winter's descent; the same path 1.5 m higher
    const [x, z] = GARDEN_PLAN.descents.find((d) => d.name === 'W1')!.at, block: Solid = { id: 9_000_000, material: 'stone', tag: 'control', box: box3(x - 1, 67, z - 4, x + 1, COURT.floor + 1, z - 2) };
    const more = floors(new PhysicsWorld({ ...L, solids: [...L.solids, block] }));
    expect([more.other.length > 0, more.least < 3.6], 'a block').toEqual([true, true]);
    const lifted = L.solids.map((s) => (C.partOf.get(s.id) === "spring's walk" ? { ...s, box: box3(s.box.min.x, s.box.min.y + 1.5, s.box.min.z, s.box.max.x, s.box.max.y + 1.5, s.box.max.z) } : s));
    expect(floors(new PhysicsWorld({ ...L, solids: lifted })).other.length, 'the path higher than flown').toBeGreaterThan(0);
  }, T);

  it('no ground in the garden over 68.3, and the gatehouse’s passage is level', () => {
    const bad: string[] = [];
    for (let x = P.x0; x <= P.x1; x += 0.5) for (let z = P.z0; z <= P.z1; z += 0.5) { if (inHall(x, z)) continue; const y = ph.terrainHeight(x, z); if (y > 68.3) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`); }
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
          // (behind the inner wall east of the great stair lies a floor of its own, a metre under that wall's top: whoever comes down there has come down)
          const at = p.pos, ledge = Math.abs(at.y - LEDGE.top) < 0.05 && at.x > LEDGE.x0 - 0.35 && at.x < LEDGE.x1 + 0.35 && at.z > LEDGE.z0 - 0.35 && at.z < LEDGE.z1 + 0.35;
          down = p.pos.y < q.y - 4 || ledge;
        }
        out.tries++;
        if (on) out.touched++;
        const stays = !down && back === was && closed === shut;
        if (back > was) out.back++; else if (stays) out.stays++;
        if ((back > was || stays) && !out.first) out.first = `from (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}) toward ${d < 8 ? d * 45 : 'nothing'}: ${stays ? `still at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})` : `put back from (${last.x.toFixed(2)}, ${last.y.toFixed(2)}, ${last.z.toFixed(2)}) after ${(ticks / 60).toFixed(1)} s`}`;
      }
      return out;
    };
    type Start = { x: number; y: number; z: number };
    const none = (name: string, starts: Start[]) => {
      const got = drops(L, starts);
      console.log('DROPS', name, JSON.stringify(got));
      expect(got.tries, name).toBeGreaterThan(150);
      expect(got, name).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
      // (steering straight off a top 1 m wide he is past it before he is down, so only a part of them touch)
      expect(got.touched / got.tries, `${name}: he was on it`).toBeGreaterThan(0.3);
    };
    const along = (from: number, to: number, step: number, at: (u: number) => Start) => { const out: Start[] = []; for (let u = from; u <= to; u += step) out.push(at(u)); return out; };
    it("dropped on the hall's east wall, along the line where coping and ice meet", () => {
      const I = COURT.ice;
      none("the hall's side", along(I.z[0] + 0.6, I.z[1] - 0.4, 1, (z) => ({ x: I.x - I.deep, y: 82 + 2, z })));
    }, T);
    it('dropped on every outer wall and on the piers, whichever side he comes down on', () => {
      // (clear of the higher walls at a wall's ends, and of the gatehouse)
      const { inner: I, east: E, west: W, step: S, south } = COURT, z = (I.z0 + I.z1) / 2;
      /** 2 m over a wall that is `top` high there. Beside a step in its height: over the higher side, or he would start inside it */
      const over = (top: (u: number) => number, u: number) => Math.max(top(u - 0.6), top(u), top(u + 0.6)) + 2;
      none('the inner wall', [I.west, I.east].flatMap(([a, b]) => along(a + 1, b - 1, 3, (x) => ({ x, y: over(innerTop, x), z }))));
      none('the east wall', along(E.z0 + 1, E.z1 - 1, 3, (u) => ({ x: (E.x0 + E.x1) / 2, y: over(eastTop, u), z: u })));
      none('the south wall', along(south.x0 + 1, E.x0 - 0.5, 3, (x) => ({ x, y: over(southTop, x), z: (south.z0 + south.z1) / 2 })));
      none('the west wall', along(W.z0 + 0.5, I.z0 - 1, 2, (u) => ({ x: (W.x0 + W.x1) / 2, y: W.top + 2, z: u })));
      none('the step at the hall', along(S.x0 + 1, S.x1 - 1, 0.75, (x) => ({ x, y: S.top + 2, z: (S.z0 + S.z1) / 2 })));
      for (const [name, at, face, way, top] of [['the east piers', PIERS.east, E.x0, -1, eastTop], ['the west piers', PIERS.west, W.x1, 1, () => W.top]] as const)
        none(name, at.flatMap((u) => [0.1, 0.25, 0.4].flatMap((d) => [0.1, 0.3, 0.5, 0.7, 0.9].map((dz) => ({ x: face + way * d, y: over(top, u + dz), z: u + dz })))));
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

  // THE WAY IN ON FOOT
  it('out of gate 3 over the terrace into the garden and back by its two flights, at a run and at a sprint', () => {
    const { up: U, floor: F, down: D } = TERRACE, x = (G3.passage[0] + G3.passage[1]) / 2, half = (G3.passage[1] - G3.passage[0]) / 2 - 0.6, mid = (F.z0 + F.z1) / 2, bad: string[] = [];
    for (const pace of ['run', 'sprint'] as Pace[]) for (const o of [-half, -half / 2, 0, half / 2, half]) {
      const out = goes([x + o, COURT.floor, U.z0 - 1.5], [[x + o, mid], [x + o, D.z1 + 1]], pace), back = goes([x + o, COURT.floor, D.z1 + 1], [[x + o, mid], [x + o, U.z0 - 1]], pace);
      for (const [what, g] of [['out', out], ['back', back]] as const) {
        const high = Math.max(...g.track.map((q) => q.y));
        if (!g.there || g.pos.y > COURT.floor + 0.35 || high < TERRACE.top - 0.05) bad.push(`${what}, ${pace}, ${o.toFixed(2)} m aside: ${g.at || `ends at ${g.pos.y.toFixed(2)}, was as high as ${high.toFixed(2)}`}`);
      }
    }
    expect(bad).toEqual([]);
  }, T);
  /** the real player set down on a floor, and whether the game put him back since */
  const stood = (x: number, y: number, z: number, l = L) => {
    const M: Level = { ...l, spawns: { ...l.spawns, player: { x, y: ph.groundHeight(x, z, y + 0.3).y, z }, playerYaw: 0, enemies: [] } }, sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M);
    const w = { sim, p, returned: 0 };
    sim.events.on('playerReturned', () => void w.returned++);
    return w;
  };
  it('he leaps off the landing where it has no steps, and lands on the garden’s floor', () => {
    const { floor: F, top } = TERRACE, bad: string[] = [], wall = doorPlaces().find((D) => D.forward)!.face, run = 3;
    // [from, the way, how far it is to the edge]
    const leaps: [[number, number, number], [number, number], number][] = [];
    // (its west side is free from the wall that steps forward round autumn's gate on, its south side east of gate 3's house)
    for (const z of [wall + 1, (wall + F.z1) / 2, F.z1 - 1]) leaps.push([[F.x0 + run, top, z], [-1, 0], run]);
    for (const z of [F.z0 + 1, (F.z0 + F.z1) / 2, F.z1 - 1]) leaps.push([[F.x1 - run, top, z], [1, 0], run]);
    leaps.push([[(G3.x1 + F.x1) / 2, top, F.z0 + run], [0, -1], run]);
    for (const [[x, y, z], [dx, dz], edge] of leaps) {
      const w = stood(x, y, z), yaw = yawOf({ x: dx, y: 0, z: dz });
      let gone = 0, jumped = false, down = false;
      for (let k = 0; k < 600 && !down; k++) {
        const i = emptyInput();
        i.cameraYaw = yaw;
        gone = (w.p.pos.x - x) * dx + (w.p.pos.z - z) * dz;
        // (he runs, jumps 1.4 m before the edge, and lets go of the stick once he is past it)
        if (gone < edge + 0.4) { i.move = { x: 0, y: 1 }; i.down.forward = true; }
        if (gone > edge - 1.4 && gone < edge + 0.4) { i.down.jump = true; if (!jumped) i.pressed.jump = jumped = true; }
        w.sim.step(i, FIXED_DT);
        down = gone > edge && Math.abs(w.p.pos.y - COURT.floor) < 0.05;
      }
      if (!down || w.returned) bad.push(`from (${x}, ${y}, ${z}) toward (${dx}, ${dz}): ${w.returned ? 'put back' : 'not down'}, at (${w.p.pos.x.toFixed(2)}, ${w.p.pos.y.toFixed(2)}, ${w.p.pos.z.toFixed(2)})`);
    }
    expect(bad).toEqual([]);
  }, T);
  it('nothing holds him in any corner of the way in, the outer walls, the piers and the gates', () => {
    const { floor: F, down: D, top } = TERRACE, c = 0.4, bad: string[] = [], floor = COURT.floor, doors = doorPlaces(), forward = doors.find((q) => q.forward)!, trunks = GARDEN_PLAN.doors.trunks;
    const south = ARROW_WALK.gardenWall.z1, ahead = forward.forward!;
    /** (right beside the pier at spring's gate a cherry's trunk fills the place) */
    const roomy = ([x, , z]: [number, number, number]) => trunks.at.every(([u, v]) => Math.hypot(x - u, z - v) > trunks.r + 0.35);
    const places: [number, number, number][] = [
      // in the corners of the outer walls, and on both sides of every pier
      [P.x0 + c, floor, HC.z + c], [P.x0 + c, floor, P.z1 - c], [P.x1 - c, floor, P.z0 + c], [P.x1 - c, floor, P.z1 - c], [HC.x - c, floor, HC.z + c], [HC.x + c, floor, P.z0 + c],
      ...([[PIERS.east, P.x1 - c], [PIERS.west, P.x0 + c]] as const).flatMap(([at, x]) => at.flatMap((z): [number, number, number][] => [[x, floor, z - c], [x, floor, z + PIERS.wide + c]])).filter(roomy),
      // behind either cherry at spring's gate, where trunk and wall meet, on both its sides
      ...trunks.at.flatMap(([, z]): [number, number, number][] => [[P.x1 - c, floor, z - trunks.r - c], [P.x1 - c, floor, z + trunks.r + c]]).filter(([, , z]) => PIERS.east.every((p) => z < p - 0.35 || z > p + PIERS.wide + 0.35)),
      // on the landing
      ...[F.x0 + c, F.x1 - c].flatMap((x): [number, number, number][] => [F.z0 + c, F.z1 - c].map((z) => [x, top, z])),
      // on the ground round it: beside gate 3's house, in the corner with the wall that steps forward, at the foot of its sides and of the steps
      [G3.x1 + c, floor, south + c], [G3.x1 + c, floor, F.z0 - c], [F.x1 + c, floor, F.z0 + c], [F.x1 + c, floor, F.z1 + c], [F.x0 - c, floor, forward.face + c], [F.x0 - c, floor, F.z1 + c], [D.x0 - c, floor, D.z1 + c], [D.x1 + c, floor, D.z1 + c],
      // where that wall leaves the old one, and in the open gates before their shut leaves
      [ahead.x0 - c, floor, south + c],
      ...doors.filter((q) => q.into === '+z').flatMap((q): [number, number, number][] => [[q.room.x0 + c, floor, q.leaf + c], [q.room.x1 - c, floor, q.leaf + c]]),
    ];
    /** at a run, in one of eight directions, he comes 2 m away from there */
    const leaves = (l: Level, x: number, y: number, z: number): boolean => Array.from({ length: 8 }, (_, h) => (h * Math.PI) / 4).some((yaw) => {
      const q = stood(x, y, z, l);
      for (let k = 0; k < 90; k++) { const i = emptyInput(); i.cameraYaw = yaw; i.move = { x: 0, y: 1 }; i.down.forward = true; q.sim.step(i, FIXED_DT); }
      return !q.returned && Math.hypot(q.p.pos.x - x, q.p.pos.z - z) >= 2;
    });
    for (const [x, y, z] of places) {
      const w = stood(x, y, z), at = { ...w.p.pos };
      if (Math.hypot(at.x - x, at.y - y, at.z - z) > 0.1) { bad.push(`no room at (${x.toFixed(2)}, ${y}, ${z.toFixed(2)}): he stands at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)})`); continue; }
      if (!leaves(L, x, y, z)) bad.push(`held at (${x.toFixed(2)}, ${y}, ${z.toFixed(2)})`);
    }
    // THE CONTROL: at the last of them, between four blocks, he does not get away
    const [x, y, z] = places[places.length - 1];
    const shut = [[-1.2, 0], [1.2, 0], [0, -1.2], [0, 1.2]].map(([u, v], i): Solid => ({ id: 9_000_000 + i, material: 'stone', tag: 'control', box: box3(x + u - 0.8, floor - 1, z + v - 0.8, x + u + 0.8, floor + 12, z + v + 0.8) }));
    expect(leaves({ ...L, solids: [...L.solids, ...shut] }, x, y, z), 'the control').toBe(false);
    expect(bad).toEqual([]);
  }, T);
});
