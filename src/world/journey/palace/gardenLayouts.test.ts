// THE BIGGER TEMPLE GARDEN's OWN PIECES (`gardenLayouts.ts`), alone on level ground with the plan's waters, measured against the plan. Every row shows with a
// control that it would see the fault it looks for: the same check on a wrong piece, or the same walk without the piece.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { createPlayer } from '../../../mechanics/player';
import { BODY } from '../../metrics';
import { capExitProblems, SLIDE_TOP_MAX_WIDTH, slideTopProblems } from '../../slideTop';
import { PAGODA } from './courtPagoda';
import { GARDEN_BIG as G, type GardenKind } from './gardenBig';
import { bigTrees, bigTrunkRadius, gardenLayouts, rakedGravel, type BigTree, type SetRock } from './gardenLayouts';
import { gardenPaths, type GardenPath, type Season } from './gardenParts';
import { GARDEN_PLAN as P, type P2, type Rect } from './gardenPlan';
import { PalaceBuilder } from './kit';
import type { Site } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
/** the least from a path's middle line to a trunk's middle */
const OFF_PATH = 1.65;
const SEASONS = Object.keys(G.trees) as Season[];
const TREE = 'garden-tree-', ROCK = 'garden-set-rock', BRIDGE = 'garden-little-bridge', STONE = 'garden-step-stone';

const f2 = (v: number) => v.toFixed(2);
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} ${at3(s.box.min)} … ${at3(s.box.max)}`;
const middle = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const radius = (s: Solid) => (s.box.max.x - s.box.min.x) / 2;
const isTree = (s: Solid) => !!s.tag?.startsWith(TREE);
const rectOf = (s: Solid): Rect => ({ x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z });
/** the shortest way between two rects seen from above; 0 where they touch or overlap */
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), Math.max(b.z0 - a.z1, a.z0 - b.z1, 0));
const point = ([x, z]: P2): Rect => ({ x0: x, z0: z, x1: x, z1: z });
/** ... between two solids by their real outlines: a cylinder's is its circle */
const between = (a: Solid, b: Solid) => {
  const round = (s: Solid) => s.shape === 'cylinder', of = (s: Solid) => (round(s) ? point(middle(s)) : rectOf(s));
  return Math.max(0, apart(of(a), of(b)) - (round(a) ? radius(a) : 0) - (round(b) ? radius(b) : 0));
};
const toSegment = ([x, z]: P2, a: P2, b: P2) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const toLine = (q: P2, line: readonly P2[]) => Math.min(...line.slice(1).map((b, i) => toSegment(q, line[i], b)));
/** 1 on an oval's edge, 0 in its middle */
const inOval = (o: { x: number; z: number; rx: number; rz: number }, [x, z]: P2) => Math.hypot((x - o.x) / o.rx, (z - o.z) / o.rz);
/** is it inside a closed line? */
const inside = ([x, z]: P2, line: readonly P2[]) => {
  let c = false;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
};

/** the stream's and its basin's water */
const inStream = (q: P2) => toLine(q, G.stream.line) < G.stream.wide / 2;

/** THE STAGE: level ground at the plan's floor, spring's lake, the stream and its basin dug into it at the plan's depths. The cells are a quarter of a metre: in
 *  wider ones the narrow stream would not reach its depth. */
const CELL = 0.25;
const GROUND = (() => {
  const { x0, z0, x1, z1 } = G.bounds, m = 4;
  return terrainFromFn(x0 - m, z0 - m, CELL, (x1 - x0 + 2 * m) / CELL + 1, (z1 - z0 + 2 * m) / CELL + 1, (x, z) => {
    if (inOval(G.shallow, [x, z]) < 1) return G.shallow.bed;
    if (inOval(G.stream.basin, [x, z]) < 1) return G.stream.basin.bed;
    return inStream([x, z]) ? G.stream.bed : P.floor;
  });
})();
function stage(): Level {
  const { shallow: Q, stream: R, bounds: B } = G, v = ([x, z]: P2) => ({ x, y: z });
  const oval = (o: { x: number; z: number; rx: number; rz: number }, y: number) => ({ points: [v([o.x - o.rx, o.z]), v([o.x + o.rx, o.z])], widths: [2 * o.rz, 2 * o.rz], surfaceY: [y, y], flow: 0 });
  return {
    name: 'the bigger garden alone',
    bounds: box3(B.x0 - 3, 40, B.z0 - 3, B.x1 + 3, 120, B.z1 + 3),
    terrain: GROUND,
    solids: [],
    zones: [],
    rivers: [oval(Q, Q.surface), oval(R.basin, R.surface), { points: R.line.map(v), widths: R.line.map(() => R.wide), surfaceY: R.line.map(() => R.surface), flow: 0 }],
    decor: [],
    spawns: { player: { x: P.wayIn[0], y: P.floor, z: P.wayIn[1] }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
}
const L = ((): Level => {
  const level = stage(), S: Site = { level, b: new PalaceBuilder(level), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenLayouts(S);
  return level;
})();
const ph = new PhysicsWorld(L);
const tagged = (tag: string, level = L) => level.solids.filter((s) => s.tag === tag);
/** the level with other solids: a control's */
const withSolids = (solids: Solid[]): Level => ({ ...L, solids });

/** a trunk seen from above */
interface Trunk { at: P2; r: number; what: string }
const TRUNKS = L.solids.filter(isTree).map((s): Trunk => ({ at: middle(s), r: radius(s), what: show(s) }));

describe('the trees of the bigger garden', () => {
  it('every kind stands in the garden at least once, and no tree has a kind that is not there', () => {
    const problems = (kinds: readonly string[]) => [
      ...Object.keys(G.kindWide).filter((k) => !kinds.includes(k)).map((k) => `no ${k}`),
      ...kinds.filter((k) => !(k in G.kindWide)).map((k) => `unknown: ${k}`),
    ];
    const kinds = bigTrees().map((t) => t.kind);
    expect(problems(kinds)).toEqual([]);
    // CONTROL: without its only old tree, and with a palm
    expect(problems(kinds.filter((k) => k !== 'elder'))).toEqual(['no elder']);
    expect(problems([...kinds, 'palm'])).toEqual(['unknown: palm']);
  });

  it("the list for the drawing: the plan's places in its order, as wide as their kind, the same every time, the weeping cherry leaning over the lake", () => {
    const trees = bigTrees(), row = (t: BigTree) => [t.season, t.x, t.z, t.kind, t.width];
    const plan = SEASONS.flatMap((q) => G.trees[q].map(([x, z, kind]) => [q, x, z, kind, G.kindWide[kind]]));
    expect(trees.map(row)).toEqual(plan);
    expect(bigTrees()).toEqual(trees);
    const leans = (t: BigTree) => { const dx = G.weepingLeans[0] - t.x, dz = G.weepingLeans[1] - t.z; return (Math.sin(t.yaw) * dx + Math.cos(t.yaw) * dz) / Math.hypot(dx, dz); };
    const weeping = trees.filter((t) => t.kind === 'weeping');
    expect(weeping.length).toBeGreaterThan(0);
    for (const t of weeping) expect(leans(t)).toBeGreaterThan(0.999);
    // CONTROL: two trees changed over, and the cherry turned a quarter
    expect([trees[1], trees[0], ...trees.slice(2)].map(row)).not.toEqual(plan);
    expect(leans({ ...weeping[0], yaw: weeping[0].yaw + Math.PI / 2 })).toBeLessThan(0.1);
  });

  it('each stands on a round column of its thickness, `trunk` m high, its top shedding him; no tree is drawn from a record', () => {
    const problems = (level: Level) => bigTrees().flatMap((t) => {
      const s = tagged(TREE + t.season, level).find((q) => Math.hypot(middle(q)[0] - t.x, middle(q)[1] - t.z) < 0.002), what = `${t.kind} (${t.x}, ${t.z})`;
      if (!s) return [`${what}: no column`];
      const y = ph.terrainHeight(t.x, t.z);
      return [
        (s.shape !== 'cylinder' || !s.slideTop || s.cameraTag !== 'fades' || s.material !== 'wood') && `${what}: its kind of solid`,
        Math.abs(radius(s) - bigTrunkRadius(t)) > 0.002 && `${what}: its thickness`,
        (Math.abs(s.box.max.y - y - G.trunk) > 0.002 || s.box.min.y > y - 0.5) && `${what}: its height`,
      ].filter((v) => v !== false);
    });
    expect(problems(L)).toEqual([]);
    expect(L.solids.filter(isTree).length).toBe(bigTrees().length);
    expect(L.decor).toEqual([]);
    // thin and thick, against the ordinary trunks
    const of = (...kinds: GardenKind[]) => bigTrees().filter((t) => kinds.includes(t.kind)).map(bigTrunkRadius), ordinary = of('summerWood', 'summer', 'red', 'gold', 'cherry', 'cedar', 'pine', 'giantPine');
    expect(Math.max(...of('bare', 'ginkgo'))).toBeLessThan(Math.min(...ordinary));
    expect(Math.min(...of('den', 'great', 'elder'))).toBeGreaterThan(Math.max(...ordinary));
    // CONTROL: one a box, one twice as high, one gone
    const [a, b, c] = L.solids.filter(isTree), rest = L.solids.filter((s) => s !== a && s !== b && s !== c);
    const high = { ...b, box: box3(b.box.min.x, b.box.min.y, b.box.min.z, b.box.max.x, b.box.max.y + G.trunk, b.box.max.z) };
    expect(problems(withSolids([{ ...a, shape: 'box' }, high, ...rest])).map((s) => s.split(': ')[1])).toEqual(['its kind of solid', 'its height', 'no column']);
  });

  // ------------------------------------------------------------------ where no trunk may stand
  /** the paths as the game draws them, once the new plan's lines have taken the old ones' place */
  const paths = ((): GardenPath[] => {
    const plan = P as unknown as { sidePaths: readonly (readonly P2[])[] }, was = plan.sidePaths;
    try {
      plan.sidePaths = G.sidePaths;
      return gardenPaths();
    } finally { plan.sidePaths = was; }
  })();
  const DESCENTS = G.descents.map(({ name, at: [x, z], into }) => ({ name, x0: x - P.descentClear, x1: x + P.descentClear, z0: into === '-z' ? z - P.descentDeep : z, z1: into === '-z' ? z : z + P.descentDeep }));
  const BALCONY = ((): Rect => { const B = PAGODA.balcony, [x, z] = P.pagoda; return { x0: x + B.x0, z0: z + B.z0, x1: x + B.x1, z1: z + B.z1 }; })();
  const { up, floor, down } = P.terrace;
  const heart = (r: Rect): P2 => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  const on = (t: Trunk, r: Rect) => apart(point(t.at), r) < t.r;
  /** the points of a trunk's edge, and its middle */
  const edge = ({ at: [x, z], r }: Trunk): P2[] => [[x, z], ...Array.from({ length: 32 }, (_, k): P2 => [x + r * Math.sin((k * Math.PI) / 16), z + r * Math.cos((k * Math.PI) / 16)])];
  const { outline } = rakedGravel();
  /** `bad`: does this trunk stand there; `control`: places at which it has to say so, one for each part of the rule */
  const AREAS: { name: string; bad: (t: Trunk) => boolean; control: P2[] }[] = [
    { name: 'on a path', bad: (t) => paths.some((l) => { const d = toLine(t.at, l.points); return d < OFF_PATH || d - t.r < l.width / 2; }), control: paths.map((l) => l.points[5]) },
    { name: "in a descent's clear ground", bad: (t) => DESCENTS.some((d) => on(t, d)), control: DESCENTS.map(heart) },
    { name: 'on the open ground', bad: (t) => on(t, G.open), control: [heart(G.open)] },
    {
      name: 'in water',
      bad: (t) => edge(t).some((q) => inOval(P.lake, q) < 1 || inOval(G.shallow, q) < 1 || inOval(G.stream.basin, q) < 1 || inStream(q)),
      control: [[P.lake.x, P.lake.z], [G.shallow.x, G.shallow.z], [G.stream.basin.x + G.stream.basin.rx - 0.2, G.stream.basin.z], G.stream.line[1]],
    },
    { name: 'on the gravel or its outline', bad: (t) => inside(t.at, outline) || toLine(t.at, outline) < t.r, control: [outline[0], outline[30], heart(G.gravel)] },
    { name: 'on the terrace or its steps', bad: (t) => [up, floor, down].some((r) => on(t, r)), control: [up, floor, down].map(heart) },
    { name: "within 3 m of the pagoda's balcony", bad: (t) => apart(point(t.at), BALCONY) - t.r < 3 - EPS, control: [[BALCONY.x1 + 3, P.pagoda[1]], [P.pagoda[0], BALCONY.z0 - 3]] },
  ];
  for (const { name, bad, control } of AREAS) it(`no trunk stands ${name}`, () => {
    expect(TRUNKS.length).toBe(bigTrees().length);
    expect(TRUNKS.filter(bad).map((t) => t.what)).toEqual([]);
    // CONTROL: a trunk on each of these places
    expect(control.length).toBeGreaterThan(0);
    for (const at of control) expect(bad({ at, r: 0.2, what: '' }), `a trunk at (${at.map(f2).join(', ')})`).toBe(true);
  });

  it("the battle's ground holds trees of all four seasons", () => {
    const missing = (trees: BigTree[]) => SEASONS.filter((q) => !trees.some((t) => t.season === q && apart(point([t.x, t.z]), G.ground) <= 0));
    expect(missing(bigTrees())).toEqual([]);
    // CONTROL: autumn's trees all behind the west edge
    expect(missing(bigTrees().map((t) => (t.season === 'autumn' ? { ...t, x: G.ground.x0 - 5 } : t)))).toEqual(['autumn']);
  });
});

describe("the gardens' own pieces", () => {
  it("winter's rocks: fifteen in five groups, low, uneven, all inside the gravel's outline, each with its solid", () => {
    const { outline, rocks } = rakedGravel();
    const problems = (list: SetRock[]) => {
      const groups = [...new Set(list.map((r) => r.group))], bad: string[] = [];
      if (list.length !== 15 || groups.length !== 5) bad.push(`${list.length} rocks in ${groups.length} groups`);
      for (const g of groups) { const high = list.filter((r) => r.group === g).map((r) => r.high); if (new Set(high).size !== high.length) bad.push(`group ${g}: two of one height`); }
      list.forEach((r, i) => {
        if (r.high < 0.5 || r.high > 1.2) bad.push(`rock ${i}: ${r.high} m high`);
        // (the outline is bent outward all round but for shallow dips: with its corners and its sides' middles inside, the whole rock is)
        const xs = [r.x0, (r.x0 + r.x1) / 2, r.x1], zs = [r.z0, (r.z0 + r.z1) / 2, r.z1];
        if (xs.some((x) => zs.some((z) => !inside([x, z], outline)))) bad.push(`rock ${i}: over the outline`);
      });
      return bad;
    };
    expect(problems(rocks)).toEqual([]);
    expect(rocks.map((r) => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2].map((v) => v.toFixed(2)))).toEqual(G.setRocks.flat().map((q) => q.map((v) => v.toFixed(2))));
    const solids = tagged(ROCK);
    expect(solids.map((s) => ({ ...rectOf(s), high: Math.round((s.box.max.y - P.floor) * 1000) / 1000 }))).toEqual(rocks.map(({ x0, z0, x1, z1, high }) => ({ x0, z0, x1, z1, high })));
    // CONTROL: one missing, one too high, one pushed out of the oval
    expect(problems(rocks.slice(1))).toEqual(['14 rocks in 5 groups']);
    expect(problems([{ ...rocks[0], high: 1.5 }, ...rocks.slice(1)])).toEqual(['rock 0: 1.5 m high']);
    expect(problems([{ ...rocks[0], x0: G.gravel.x0, x1: G.gravel.x0 + 1 }, ...rocks.slice(1)])).toEqual(['rock 0: over the outline']);
  });

  it("the gravel's outline: a closed line in the plan's rect, slightly uneven, the same every time", () => {
    const R = G.gravel, oval = { x: (R.x0 + R.x1) / 2, z: (R.z0 + R.z1) / 2, rx: (R.x1 - R.x0) / 2, rz: (R.z1 - R.z0) / 2 };
    const problems = (line: readonly P2[]) => {
      const far = line.map((q) => inOval(oval, q)), [lo, hi] = [Math.min(...far), Math.max(...far)];
      return [
        line[0].join() !== line[line.length - 1].join() && 'open',
        line.some((q, i) => i > 0 && Math.hypot(q[0] - line[i - 1][0], q[1] - line[i - 1][1]) > 1.5) && 'a gap in it',
        hi > 1.001 && 'out of the rect',
        (hi - lo < 0.02 || lo < 0.9) && 'not slightly uneven',
      ].filter((v) => v !== false);
    };
    const { outline } = rakedGravel();
    expect(problems(outline)).toEqual([]);
    expect(rakedGravel()).toEqual(rakedGravel());
    // CONTROL: not closed, a plain oval, one too large
    expect(problems(outline.slice(0, -1))).toEqual(['open']);
    const plain = (f: number) => outline.map((_, k): P2 => { const a = (2 * Math.PI * (k % (outline.length - 1))) / (outline.length - 1); return [oval.x + oval.rx * f * Math.sin(a), oval.z + oval.rz * f * Math.cos(a)]; });
    expect(problems(plain(1))).toEqual(['not slightly uneven']);
    expect(problems(plain(1.05))).toEqual(['out of the rect', 'not slightly uneven']);
  });

  it("the little bridge: from bank to bank, no riser over 0.25 m, its crown in the middle, no rail, the lake's water free under it", () => {
    const B = G.littleBridge, floorY = P.floor;
    const problems = (level: Level) => {
      const planks = tagged(BRIDGE, level).sort((a, b) => a.box.min.x - b.box.min.x), tops = planks.map((s) => s.box.max.y - floorY), n = planks.length, bad: string[] = [];
      if (Math.abs(planks[0].box.min.x - B.from[0]) > 0.002 || Math.abs(planks[n - 1].box.max.x - B.to[0]) > 0.002) bad.push('not from end to end');
      if (tops[0] > 0.03 || tops[n - 1] > 0.03) bad.push('a step at its end');
      if (Math.abs(Math.max(...tops) - B.crown) > 0.002 || tops.indexOf(Math.max(...tops)) !== (n - 1) / 2) bad.push('its crown');
      planks.forEach((s, i) => {
        const next = planks[i + 1];
        if (s.slideTop) bad.push('he cannot stand on it');
        if (next && Math.abs(next.box.min.x - s.box.max.x) > EPS) bad.push(`a gap after plank ${i}`);
        if (next && Math.abs(tops[i + 1] - tops[i]) > 0.25 + EPS) bad.push(`a riser after plank ${i}`);
        // (over the deep middle of the lake)
        if (inOval(G.shallow, middle(s)) < 0.8 && s.box.min.y < G.shallow.surface) bad.push(`plank ${i} hangs in the water`);
      });
      return bad;
    };
    expect(problems(L)).toEqual([]);
    for (const q of [B.from, B.to]) expect(inOval(G.shallow, q), 'its ends stand on the banks').toBeGreaterThan(1);
    expect(L.solids.filter((s) => s.tag?.startsWith(BRIDGE)).length, 'no rail').toBe(tagged(BRIDGE).length);
    // CONTROL: the plank after the crown gone; the crown 0.3 m higher
    const planks = tagged(BRIDGE).sort((a, b) => a.box.min.x - b.box.min.x), c = (planks.length - 1) / 2, others = (s: Solid) => L.solids.filter((q) => q !== s);
    expect(problems(withSolids(others(planks[c + 1])))).toContain(`a gap after plank ${c}`);
    const { min, max } = planks[c].box;
    expect(problems(withSolids([...others(planks[c]), { ...planks[c], box: box3(min.x, min.y, min.z, max.x, max.y + 0.3, max.z) }]))).toEqual(expect.arrayContaining(['its crown', `a riser after plank ${c}`]));
  });

  it("the stepping stones: as many as the plan's, level with the banks, no gap over 0.4 m, on both banks", () => {
    const C = G.stream.crossing;
    const problems = (level: Level) => {
      const stones = tagged(STONE, level).sort((a, b) => a.box.min.x - b.box.min.x), bad: string[] = [];
      if (stones.length !== C.stones) bad.push(`${stones.length} stones`);
      stones.forEach((s, i) => {
        const next = stones[i + 1];
        if (Math.abs(s.box.max.y - P.floor) > 0.03) bad.push(`stone ${i}: not level`);
        if (next && between(s, next) > 0.4 + EPS) bad.push(`${f2(between(s, next))} m after stone ${i}`);
      });
      for (const s of [stones[0], stones[stones.length - 1]]) if (inStream(middle(s))) bad.push('an end in the water');
      return bad;
    };
    expect(problems(L)).toEqual([]);
    expect(tagged(STONE).some((s) => inStream(middle(s))), 'one stands in the stream').toBe(true);
    // CONTROL: the middle stone gone, and the middle stone sunk
    const stones = tagged(STONE).sort((a, b) => a.box.min.x - b.box.min.x), m = stones[(stones.length - 1) / 2], rest = L.solids.filter((s) => s !== m), { min, max } = m.box;
    const missing = problems(withSolids(rest));
    expect([missing[0], missing.length]).toEqual([`${C.stones - 1} stones`, 2]);
    expect(problems(withSolids([...rest, { ...m, box: box3(min.x, min.y, min.z, max.x, max.y - 0.2, max.z) }]))).toEqual([`stone ${(stones.length - 1) / 2}: not level`]);
  });

  it('no gap of 0.5 to 1 m between two pieces', () => {
    const problems = (solids: Solid[]) => solids.flatMap((a, i) => solids.slice(i + 1).flatMap((b) => {
      if (a.tag === BRIDGE && b.tag === BRIDGE) return []; // (its planks lie one behind the other)
      const d = between(a, b);
      return d >= 0.5 - EPS && d < 1 - EPS ? [`${f2(d)} m: ${show(a)} — ${show(b)}`] : [];
    }));
    expect(problems(L.solids)).toEqual([]);
    // CONTROL: a second trunk 0.7 m beside the first
    const s = L.solids.find(isTree)!, by = 2 * radius(s) + 0.7, { min, max } = s.box;
    expect(problems([s, { ...s, box: box3(min.x + by, min.y, min.z, max.x + by, max.y, max.z) }]).length).toBe(1);
  });

  it('whatever sheds him is narrow enough and has a way off from every point', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(capExitProblems(L, ph)).toEqual([]);
    // CONTROL: a trunk too thick, and a trunk walled in on every side
    const s = L.solids.find(isTree)!, [x, z] = middle(s), r = SLIDE_TOP_MAX_WIDTH / 2 + 0.1, y = s.box.max.y;
    expect(slideTopProblems(withSolids([{ ...s, box: box3(x - r, s.box.min.y, z - r, x + r, y, z + r) }])).length).toBe(1);
    const wall = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x + x0, P.floor - 1, z + z0, x + x1, y + 4, z + z1), material: 'stone' });
    const shut = withSolids([s, wall(9001, -1.2, -1.2, -0.7, 1.2), wall(9002, 0.7, -1.2, 1.2, 1.2), wall(9003, -1.2, -1.2, 1.2, -0.7), wall(9004, -1.2, 0.7, 1.2, 1.2)]);
    expect(capExitProblems(shut, new PhysicsWorld(shut)).length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------- the real player
type Pace = 'sneak' | 'run' | 'sprint';
const SPEED: Record<Pace, number> = { sneak: 2.2, run: 8.5, sprint: 12.5 };
/** him alone in a level, his feet at `at` */
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw });
  sim.add(p);
  return { sim, p };
}
/** the stick toward a point */
function toward(p: Vec3, [x, z]: P2, pace: Pace): InputState {
  const i = emptyInput(), yaw = yawOf({ x: x - p.x, y: 0, z: z - p.z });
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  if (pace !== 'run') i.down[pace] = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

/** Ten times over a way and ten times back, on lines side by side up to `side` m off its middle, from `before` m before it to as far behind it. What went wrong:
 *  empty when he came over every time without a jump and without a foot under the banks. `crown`: so high he has to get */
function over(level: Level, from: P2, to: P2, pace: Pace, side: number, before: number, crown = 0): string[] {
  const phys = new PhysicsWorld(level), long = Math.hypot(to[0] - from[0], to[1] - from[1]), ux = (to[0] - from[0]) / long, uz = (to[1] - from[1]) / long, bad: string[] = [];
  for (const back of [false, true]) for (let n = 0; n < 10; n++) {
    const off = -side + (2 * side * n) / 9, place = (d: number): P2 => [from[0] + ux * d - uz * off, from[1] + uz * d + ux * off];
    const [a, b] = back ? [place(long + before), place(-before)] : [place(-before), place(long + before)];
    const { sim, p } = world(level, { x: a[0], y: phys.groundHeight(a[0], a[1], P.floor + 0.5).y, z: a[1] }, yawOf({ x: b[0] - a[0], y: 0, z: b[1] - a[1] }));
    let jumps = 0, returned = 0, least = Infinity, most = -Infinity, k = 0;
    sim.events.on('jump', () => void jumps++);
    sim.events.on('playerReturned', () => void returned++);
    // (half as long again as the way takes, and a second to get going: whoever is held up is too late)
    const time = Math.round((((long + 2 * before) / SPEED[pace]) * 1.5 + 1) / FIXED_DT);
    for (; k < time && Math.hypot(p.pos.x - b[0], p.pos.z - b[1]) > 0.5; k++) {
      sim.step(toward(p.pos, b, pace), FIXED_DT);
      least = Math.min(least, p.pos.y);
      most = Math.max(most, p.pos.y);
    }
    const why = [k >= time && 'too late', jumps && 'he jumped', returned && 'put back', least < P.floor - 0.1 && `down to ${f2(least)}`, most < P.floor + crown - 0.1 && `only up to ${f2(most)}`].filter(Boolean);
    if (why.length) bad.push(`${back ? 'back' : 'over'}, ${f2(off)} m off the middle: ${why.join(', ')}, at ${at3(p.pos)}`);
  }
  return bad;
}

/** He falls onto a trunk, `d` eighths of a turn on the stick once he has touched it, 8: none. Null: he came down beside it */
function shed(level: Level, s: Solid, n: number, d: number): string | null {
  const [x, z] = middle(s), a = n * 2.4, from = { x: x + 0.1 * Math.sin(a), y: s.box.max.y + 2, z: z + 0.1 * Math.cos(a) }, { sim, p } = world(level, from);
  let back = 0, on = false, down = false;
  sim.events.on('playerReturned', () => void back++);
  for (let k = 0; k < 300 && !down; k++) {
    const i = emptyInput();
    if (d < 8 && on) { i.cameraYaw = (d * Math.PI) / 4; i.move = { x: 0, y: 1 }; i.down.forward = true; }
    sim.step(i, FIXED_DT);
    on ||= Math.abs(p.pos.y - s.box.max.y) < 0.06;
    down = p.motor.grounded && p.pos.y < P.floor + 0.5;
  }
  return on && down && !back ? null : `${n}, ${show(s)}: ${!on ? 'he missed it' : back ? 'put back' : 'still up'} at ${at3(p.pos)}`;
}

describe('on his own feet, the bigger garden alone', () => {
  const without = (tag: string) => withSolids(L.solids.filter((s) => s.tag !== tag));
  const WAYS = [
    { name: 'the little bridge', tag: BRIDGE, ...G.littleBridge, side: G.littleBridge.wide / 2 - BODY.player.radius - 0.1, before: 1 },
    { name: "summer's crossing", tag: STONE, from: G.stream.crossing.from, to: G.stream.crossing.to, crown: 0, side: 0.2, before: 1.5 },
  ];
  for (const { name, tag, from, to, side, before, crown } of WAYS) {
    for (const pace of Object.keys(SPEED) as Pace[]) it(`over ${name} at a ${pace}: 10 of 10 each way, no jump, never under the banks`, () => {
      expect(tagged(tag).length).toBeGreaterThan(0);
      expect(over(L, from, to, pace, side, before, crown)).toEqual([]);
    }, T);

    it(`CONTROL: without ${name} the same walk goes through the water, every time`, () => {
      const bad = over(without(tag), from, to, 'sneak', side, before, crown);
      expect(bad.length).toBe(20);
      for (const b of bad) expect(b).toContain('down to');
    }, T);
  }

  it('whoever steps beside the stones stands in 0.4 m of water', () => {
    const { crossing: C, line, bed, surface } = G.stream, stones = tagged(STONE).sort((a, b) => a.box.min.x - b.box.min.x), [x, z] = middle(stones[(C.stones - 1) / 2]);
    // down the middle of the stream, from the stone in it
    const [a, b] = [line[line.length - 2], line[line.length - 1]], goal: P2 = [a[0] + (b[0] - a[0]) * 0.7, a[1] + (b[1] - a[1]) * 0.7];
    const walk = (level: Level) => {
      const { sim, p } = world(level, { x, y: new PhysicsWorld(level).groundHeight(x, z, P.floor + 0.5).y, z });
      let swum = false;
      for (let k = 0; k < 360 && Math.hypot(p.pos.x - goal[0], p.pos.z - goal[1]) > 0.3; k++) {
        sim.step(toward(p.pos, goal, 'run'), FIXED_DT);
        swum ||= p.motor.mode === 'swim';
      }
      return { there: Math.hypot(p.pos.x - goal[0], p.pos.z - goal[1]) <= 0.3, deep: surface - p.pos.y, swum, stands: p.motor.grounded };
    };
    const { there, deep, swum, stands } = walk(L);
    expect({ there, swum, stands }).toEqual({ there: true, swum: false, stands: true });
    expect(surface - bed).toBeCloseTo(0.4, 6);
    expect(Math.abs(deep - (surface - bed)), `${f2(deep)} m deep`).toBeLessThan(0.05);
    // CONTROL: with the stream filled up level he stands dry
    expect(walk({ ...L, terrain: { ...GROUND, heights: GROUND.heights.map(() => P.floor) } }).deep).toBeLessThan(0);
  }, T);

  for (const kind of Object.keys(G.kindWide) as GardenKind[]) it(`dropped onto a trunk of the kind ${kind} he slides off, 20 of 20`, () => {
    const t = bigTrees().find((q) => q.kind === kind)!, s = tagged(TREE + t.season).find((q) => Math.hypot(middle(q)[0] - t.x, middle(q)[1] - t.z) < 0.002)!;
    expect(Array.from({ length: 20 }, (_, n) => shed(L, s, n, n % 9)).filter((v) => v !== null)).toEqual([]);
    // CONTROL: on the same trunk with an ordinary top he stays, without the stick
    const plain: Solid = { ...s, slideTop: false };
    expect(shed(withSolids(L.solids.map((q) => (q === s ? plain : q))), plain, 0, 8)).toContain('still up');
  }, T);
});
