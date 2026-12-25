// THE RIVER BETWEEN SPRING AND SUMMER (`gardenBorder.ts`), measured against the plan and crossed on foot. Most rows build it alone, with the garden's trees, on a small stage whose
// bed is dug from the plan's line: they need nothing else of the court. The rows under "in the finished level" need more, and their titles say what: [LAWN] only the level as it
// is, [GROUND] the new arm in palaceGround.ts, [WIRED] that arm and the call of `gardenBorder` in templeCourt.ts. They stay red until those are in.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { alertOn as wakeBandit, setup as banditWorld, spawn as banditSpawn } from '../../../mechanics/bandit/testkit';
import { alertOn as wakeKnight, setup as knightWorld, spawn as knightSpawn } from '../../../mechanics/heavy/testkit';
import { createPlayer } from '../../../mechanics/player';
import type { StubPlayer } from '../../../mechanics/shared/testing/stubs';
import { ENEMY_WADE_DEPTH, MOVE } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { CHAINS, chainStep, realPlayer, type Chain } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { WALL_RUN_CONTAINMENT } from '../../wallReach';
import { BORDER_PARTS, gardenBorder } from './gardenBorder';
import { gardenLayouts } from './gardenLayouts';
import { waterEdge } from './gardenWaters';
import { GARDEN_PLAN as P, type P2, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { PalaceBuilder } from './kit';
import { COURT, TEMPLE_COURT_ON, type Site } from './templeCourt';

const T = 3_600_000, EPS = 1e-6, R = BODY_SIZE.player.radius;
const B = P.border, TAG = BORDER_PARTS.tag, FLOOR: number = P.floor;

const f2 = (v: number) => v.toFixed(2);
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} ${at3(s.box.min)} … ${at3(s.box.max)}`;
const middle = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rectOf = (s: Solid): Rect => ({ x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z });
const point = ([x, z]: P2): Rect => ({ x0: x, z0: z, x1: x, z1: z });
/** the shortest way between two rects seen from above; 0 where they touch or overlap */
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), Math.max(b.z0 - a.z1, a.z0 - b.z1, 0));
/** ... between two solids by their real outlines: a cylinder's is its circle */
const between = (a: Solid, b: Solid) => {
  const round = (s: Solid) => s.shape === 'cylinder', of = (s: Solid) => (round(s) ? point(middle(s)) : rectOf(s)), r = (s: Solid) => (round(s) ? (s.box.max.x - s.box.min.x) / 2 : 0);
  return Math.max(0, apart(of(a), of(b)) - r(a) - r(b));
};
const toSegment = ([x, z]: P2, a: P2, b: P2) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const toLine = (q: P2, line: readonly P2[]) => Math.min(...line.slice(1).map((b, i) => toSegment(q, line[i], b)));
/** 1 on an oval's edge, 0 in its middle */
const inOval = (o: { x: number; z: number; rx: number; rz: number }, [x, z]: P2) => Math.hypot((x - o.x) / o.rx, (z - o.z) / o.rz);
const raised = (s: Solid, by: number): Solid => ({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y + by, s.box.max.z) });

// ---------------------------------------------------------------------------------------------- the stage
/** Level ground with the new arm and its pool dug in: flat in the middle, a soft bank from 0.6 m off the line to 0.6 m outside the water's edge. The cells are a quarter of a metre: in
 *  wider ones the narrow river would not reach its depth. `bed`, `pool`: how high they lie */
const AREA: Rect = { x0: 38, z0: 842, x1: 116, z1: 880 }, CELL = 0.25, STAGE = 'stage-wall';
const soft = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const ground = (bed: number, pool: number) => terrainFromFn(AREA.x0, AREA.z0, CELL, (AREA.x1 - AREA.x0) / CELL + 1, (AREA.z1 - AREA.z0) / CELL + 1, (x, z) =>
  Math.min(bed + (FLOOR - bed) * soft(0.6, B.wide / 2 + 0.6, toLine([x, z], B.line)), pool + (FLOOR - pool) * soft(0.55, 1, inOval(B.pool, [x, z]))));
/** the east wall with its piers, plain to the top: his real one has a coping that gives no hold, so this one is the easier to get over */
const wallAt = (top: number): Solid[] => {
  const { deep, wide, east } = P.buttresses, { x0, x1 } = COURT.east;
  return [{ x0, z0: AREA.z0, x1, z1: AREA.z1 }, ...east.map((z) => ({ x0: x0 - deep, z0: z, x1: x0, z1: z + wide }))].map((r, i) => ({ id: i + 1, box: box3(r.x0, FLOOR - 1, r.z0, r.x1, top, r.z1), material: 'stone', tag: STAGE }));
};
function stage(): { L: Level; mine: Solid[] } {
  const { pool: Q } = B, v = ([x, z]: P2) => ({ x, y: z }), half = Q.rx - Q.rz;
  const L: Level = {
    name: 'the border alone',
    bounds: box3(AREA.x0, 40, AREA.z0, AREA.x1, 120, AREA.z1),
    terrain: ground(B.bed, Q.bed),
    solids: wallAt(COURT.east.top),
    zones: [],
    rivers: [
      { points: B.line.map(v), widths: B.line.map(() => B.wide), surfaceY: B.line.map(() => B.surface), flow: 0 },
      { points: [v([Q.x - half, Q.z]), v([Q.x + half, Q.z])], widths: [2 * Q.rz, 2 * Q.rz], surfaceY: [B.surface, B.surface], flow: 0 },
    ],
    decor: [],
    spawns: { player: { x: P.seal.at[0] + 10, y: FLOOR, z: P.seal.at[1] }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
  const S: Site = { level: L, b: new PalaceBuilder(L), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenLayouts(S);
  const before = S.b.added.length;
  gardenBorder(S);
  const mine = S.b.added.slice(before);
  // (of the trees and rocks only what stands on this stage)
  L.solids = L.solids.filter((s) => apart(rectOf(s), AREA) <= 0);
  return { L, mine };
}
const { L: ALONE, mine: MINE } = stage();
const withSolids = (solids: Solid[], level = ALONE): Level => ({ ...level, solids });
const without = (gone: (s: Solid) => boolean, level = ALONE) => withSolids(level.solids.filter((s) => !gone(s)), level);
const isMine = (s: Solid) => MINE.includes(s);
/** the water 1.6 m deep: nobody wades there, only what lies over it leads across */
const DEEP: Level = { ...ALONE, terrain: ground(B.surface - 1.6, B.surface - 1.6) };

const ofBridge = (s: Solid) => s.tag === TAG.bridge || s.tag === TAG.rail;
/** the stones of the plan's crossing `i`, from its first to its last. (The older crossing's have the same tag) */
const stonesOf = (solids: readonly Solid[], i: number) => {
  const { from, to } = B.crossings[i];
  return solids.filter((s) => s.tag === TAG.stone && toSegment(middle(s), from, to) < 0.3).sort((a, b) => (middle(a)[1] - middle(b)[1]) * (to[1] - from[1]));
};

// ---------------------------------------------------------------------------------------------- the pieces
describe('the river between spring and summer, its pieces alone', () => {
  const ph = new PhysicsWorld(ALONE);

  it('the bridge: from end to end without a gap, steps of 0.25 m at most and 0.41 m deep, its crown in the middle, 3 m between its rails, both ends open, air under the walk', () => {
    const { bridge: Q } = B, W = P.tiers;
    const problems = (all: readonly Solid[]) => {
      const planks = all.filter((s) => s.tag === TAG.bridge).sort((a, b) => a.box.min.z - b.box.min.z), rails = all.filter((s) => s.tag === TAG.rail), n = planks.length, bad: string[] = [];
      const tops = planks.map((s) => s.box.max.y - FLOOR);
      if (Math.abs(planks[0].box.min.z - Q.z0) > EPS || Math.abs(planks[n - 1].box.max.z - Q.z1) > EPS) bad.push('not from end to end');
      if (Math.max(tops[0], tops[n - 1]) > 0.03) bad.push('a step at its end');
      if (Math.abs(tops[(n - 1) / 2] - Q.crown) > 0.002 || Math.max(...tops) > tops[(n - 1) / 2] + EPS) bad.push('its crown');
      planks.forEach((s, i) => {
        const next = planks[i + 1], beside = rails.filter((q) => q.box.min.z === s.box.min.z), open = i === 0 || i === n - 1;
        if (s.slideTop) bad.push(`he cannot stand on plank ${i}`);
        if (s.box.max.z - s.box.min.z < 0.41) bad.push(`plank ${i} is too narrow`);
        if (next && Math.abs(next.box.min.z - s.box.max.z) > EPS) bad.push(`a gap after plank ${i}`);
        if (next && Math.abs(tops[i + 1] - tops[i]) > 0.25 + EPS) bad.push(`a riser after plank ${i}`);
        if (beside.length !== (open ? 0 : 2)) bad.push(`${beside.length} rails at plank ${i}`);
        if (beside.some((q) => !q.slideTop || Math.abs(q.box.max.y - s.box.max.y - BORDER_PARTS.rail.high) > 0.002)) bad.push(`the rails at plank ${i}`);
        if (beside.length === 2 && Math.max(...beside.map((q) => q.box.min.x)) - Math.min(...beside.map((q) => q.box.max.x)) < 3 - EPS) bad.push(`less than 3 m at plank ${i}`);
        if (s.box.min.y < B.surface && toLine(middle(s), B.line) < B.wide / 2) bad.push(`plank ${i} hangs in the water`);
        // (spring's walk begins right behind its north end: whoever goes from one under the other has a metre of either)
        for (const { on, rect } of W.decks) if (apart(rectOf(s), rect) < 1 && W[on] - W.thick - s.box.max.y < 2.6) bad.push(`${f2(W[on] - W.thick - s.box.max.y)} m of air over plank ${i}`);
      });
      return bad;
    };
    expect(problems(MINE)).toEqual([]);
    // CONTROL: the plank after the crown gone; the crown 0.3 m higher
    const planks = MINE.filter((s) => s.tag === TAG.bridge).sort((a, b) => a.box.min.z - b.box.min.z), c = (planks.length - 1) / 2;
    expect(problems(MINE.filter((s) => s !== planks[c + 1]))).toContain(`a gap after plank ${c}`);
    expect(problems(MINE.map((s) => (s === planks[c] ? raised(s, 0.3) : s)))).toEqual(expect.arrayContaining(['its crown', `a riser after plank ${c}`]));
  });

  it('the fallen trunk: one level top, no gap, each box a little beside the one before it, both ends on the banks, the water free under it', () => {
    const { trunk: K } = B;
    const problems = (all: readonly Solid[]) => {
      const row = all.filter((s) => s.tag === TAG.trunk).sort((a, b) => b.box.min.z - a.box.min.z), n = row.length, bad: string[] = [];
      if (Math.abs(row[0].box.max.z - K.from[1]) > EPS || Math.abs(row[n - 1].box.min.z - K.to[1]) > EPS) bad.push('not from end to end');
      row.forEach((s, i) => {
        const next = row[i + 1], aside = next && Math.abs(middle(next)[0] - middle(s)[0]);
        if (s.slideTop || Math.abs(s.box.max.y - FLOOR - K.up) > 0.002) bad.push(`box ${i}: its top`);
        if (s.box.max.x - s.box.min.x < K.wide - EPS) bad.push(`box ${i}: too thin`);
        if (next && Math.abs(next.box.max.z - s.box.min.z) > EPS) bad.push(`a gap after box ${i}`);
        if (next && (aside < 0.05 || aside > 0.35)) bad.push(`box ${i + 1} stands ${f2(aside)} m aside`);
        const wet = toLine(middle(s), B.line) < B.wide / 2, end = i === 0 || i === n - 1;
        if (end && [s.box.min.x, s.box.max.x].some((x) => [s.box.min.z, s.box.max.z].some((z) => toLine([x, z], B.line) < B.wide / 2))) bad.push(`box ${i}: not on the bank`);
        if (end && s.box.min.y > FLOOR - 0.5) bad.push(`box ${i}: not in the ground`);
        if (wet && s.box.min.y < B.surface) bad.push(`box ${i} lies in the water`);
      });
      return bad;
    };
    expect(problems(MINE)).toEqual([]);
    // CONTROL: one box gone, one 0.2 m higher
    const row = MINE.filter((s) => s.tag === TAG.trunk);
    expect(problems(MINE.filter((s) => s !== row[4]))).toContain('a gap after box 3');
    expect(problems(MINE.map((s) => (s === row[4] ? raised(s, 0.2) : s)))).toEqual(['box 4: its top']);
  });

  it('the stepping stones: as many as planned, 0.9 m wide or more, 0.15 to 0.2 m over the water, no gap over 0.4 m, the first and the last on the bank', () => {
    const problems = (all: readonly Solid[]) => B.crossings.flatMap(({ stones }, c) => {
      const row = stonesOf(all, c), bad: string[] = [], say = (what: string) => bad.push(`crossing ${c}: ${what}`);
      if (row.length !== stones) say(`${row.length} stones`);
      row.forEach((s, i) => {
        const over = s.box.max.y - B.surface, r = rectOf(s);
        if (over < 0.15 - EPS || over > 0.2 + EPS) say(`stone ${i} is ${f2(over)} m over the water`);
        if (Math.min(r.x1 - r.x0, r.z1 - r.z0) < 0.9 - EPS || s.slideTop) say(`stone ${i} is no place to stand`);
        if (row[i + 1] && between(s, row[i + 1]) > 0.4) say(`a gap after stone ${i}`);
        if ((i === 0 || i === row.length - 1) !== toLine(middle(s), B.line) > B.wide / 2) say(`stone ${i} on the wrong ground`);
      });
      return bad;
    });
    expect(problems(MINE)).toEqual([]);
    // CONTROL: the middle one gone; the middle one sunk
    const m = stonesOf(MINE, 0)[2];
    expect(problems(MINE.filter((s) => s !== m))).toEqual(expect.arrayContaining(['crossing 0: 4 stones', 'crossing 0: a gap after stone 1']));
    expect(problems(MINE.map((s) => (s === m ? raised(s, -0.2) : s)))).toEqual([`crossing 0: stone 2 is ${f2(m.box.max.y - 0.2 - B.surface)} m over the water`]);
  });

  it('the waterfall: one upright face against the wall that sheds him, lower rocks on both sides falling toward the river, all in the plan’s rect', () => {
    const { cascade: C, line } = B, rocks = MINE.filter((s) => s.tag === TAG.cascade), faces = rocks.filter((s) => s.slideTop), [face] = faces, low = rocks.filter((s) => s !== face);
    expect(faces.length).toBe(1);
    expect([face.box.max.x, face.box.max.y]).toEqual([C.x1, FLOOR + C.high]);
    expect(Math.abs(face.box.max.z - face.box.min.z - 3)).toBeLessThanOrEqual(0.25);
    // (the river's first point lies before its middle)
    expect(middle(face)[1]).toBeCloseTo(line[0][1], 6);
    expect(face.box.min.x).toBeGreaterThan(line[0][0]);
    for (const s of rocks) expect(s.box.min.x >= C.x0 - EPS && s.box.max.x <= C.x1 + EPS && s.box.min.z >= C.z0 - EPS && s.box.max.z <= C.z1 + EPS && s.box.min.y <= FLOOR - 0.4, show(s)).toBe(true);
    for (const side of [low.filter((s) => s.box.max.z <= face.box.min.z + EPS), low.filter((s) => s.box.min.z >= face.box.max.z - EPS)]) {
      const [before, beside] = side.sort((a, b) => a.box.min.x - b.box.min.x);
      expect(side.length).toBe(2);
      expect(before.box.max.y < beside.box.max.y && beside.box.max.y < face.box.max.y - 1).toBe(true);
    }
    expect(slideTopProblems(ALONE)).toEqual([]);
    expect(capExitProblems(ALONE, ph)).toEqual([]);
    // CONTROL: a face 0.2 m too deep; a wall round it, over which nobody slides off
    const { min, max } = face.box, deeper: Solid = { ...face, box: box3(min.x - 0.2, min.y, min.z, max.x, max.y, max.z) };
    expect(slideTopProblems(withSolids([deeper])).length).toBe(1);
    const pit = withSolids([...ALONE.solids, ...[[min.x - 1, min.z - 1, min.x, max.z + 1], [min.x, min.z - 1, max.x, min.z], [min.x, max.z, max.x, max.z + 1]].map(([x0, z0, x1, z1], i): Solid => ({ id: 90_000 + i, box: box3(x0, FLOOR, z0, x1, max.y + 3, z1), material: 'stone' }))]);
    expect(capExitProblems(pit, new PhysicsWorld(pit)).length).toBe(1);
  });

  it('no gap of 0.5 to 1 m to anything he cannot step over, the berserker’s lane free, and no solid for the seal', () => {
    const tall = (s: Solid) => s.box.max.y > FLOOR + MOVE.stepHeight;
    const gaps = (mine: readonly Solid[], all: readonly Solid[]) => mine.filter(tall).flatMap((a) => all.filter((b) => b !== a && tall(b) && !(ofBridge(a) && ofBridge(b))).flatMap((b) => {
      const d = between(a, b);
      return d >= 0.5 - EPS && d < 1 - EPS ? [`${f2(d)} m: ${show(a)} — ${show(b)}`] : [];
    }));
    expect(ALONE.solids.some((s) => s.tag?.startsWith('garden-tree-')), 'the trees are there').toBe(true);
    expect(gaps(MINE, ALONE.solids)).toEqual([]);
    const { line, half } = P.lane;
    const onLane = (all: readonly Solid[]) => all.filter(({ box: { min, max } }) => {
      for (let x = min.x; x <= max.x + EPS; x += (max.x - min.x) / 8) for (let z = min.z; z <= max.z + EPS; z += (max.z - min.z) / 8) if (toLine([x, z], line) < half) return true;
      return false;
    }).map(show);
    expect(onLane(MINE)).toEqual([]);
    expect(MINE.filter((s) => apart(rectOf(s), point(P.seal.at)) < P.seal.r).map(show)).toEqual([]);
    // CONTROL: a block 0.7 m from the waterfall's face; a block on the lane
    const { min, max } = MINE.find((s) => s.tag === TAG.cascade && s.slideTop)!.box, block = (x0: number, z0: number): Solid => ({ id: 90_000, box: box3(x0, FLOOR - 1, z0, x0 + 1, FLOOR + 2, z0 + 1), material: 'stone' });
    expect(gaps(MINE, [...ALONE.solids, block(min.x - 1.7, (min.z + max.z) / 2 - 0.5)]).length).toBeGreaterThan(0);
    expect(onLane([block(line[1][0], line[1][1])]).length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------- the water
/** WHAT IS WRONG WITH THE WATER of the new arm and its pool: none in the middle, too deep, or a bank that has not risen over its surface a metre outside the plan's edge. (The level's
 *  ground lies in cells of 2 m, so its bank does not follow the plan's edge exactly.) `n`: how many places were looked at */
/** `grid`: so much may the bank lie under the water. 0 where the ground is exact; the finished level's is a grid of 2 m, which cannot follow the bank's edge any closer than 5 cm (World Terrain, 25 Dec) */
function waterProblems(level: Level, up = 0, grid = 0): { n: number; bad: string[] } {
  const ph = new PhysicsWorld(level), bad: string[] = [], { line, wide, pool: Q, surface } = B, S = P.stream;
  let n = 0;
  const wet = ([x, z]: P2, needed: boolean) => {
    const w = ph.waterAt(x, z);
    n++;
    if (!w) { if (needed) bad.push(`no water at (${f2(x)}, ${f2(z)})`); return; }
    if (Math.abs(w.surfaceY - surface - up) > 0.01) bad.push(`its surface at (${f2(x)}, ${f2(z)}) is ${f2(w.surfaceY - up)}`);
    if (w.depth > ENEMY_WADE_DEPTH) bad.push(`${f2(w.depth)} m deep at (${f2(x)}, ${f2(z)})`);
  };
  const bank = (q: P2, from: P2) => {
    // (not where the older stream flows in, nor where river and pool meet)
    // (`waterEdge`: m to the water's own smooth edge, which runs wider at the stream's mouth and at the pool: a bank is taken a metre from it, here less)
    if (waterEdge(q[0], q[1]) < 0.97 || toLine(q, S.line) < S.wide / 2 + 2 || toLine(q, line) < wide / 2 + 0.95 || inOval({ ...Q, rx: Q.rx + 0.9, rz: Q.rz + 0.9 }, q) < 1) return;
    n++;
    // (against the water as it lies in this level)
    const over = ph.terrainHeight(...q) - (ph.waterAt(...from)?.surfaceY ?? surface + up);
    if (over <= -grid) bad.push(`the bank at (${f2(q[0])}, ${f2(q[1])}) lies ${f2(-over)} m under the water`);
  };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / long, uz = (b[1] - a[1]) / long;
    for (let d = 0; d <= long; d += 0.5) {
      const place = (off: number): P2 => [a[0] + ux * d - uz * off, a[1] + uz * d + ux * off];
      for (let off = -wide / 2; off <= wide / 2 + EPS; off += 0.3) wet(place(off), Math.abs(off) < 0.05);
      for (const side of [-1, 1]) bank(place(side * (wide / 2 + 1)), place(0));
    }
  }
  for (let k = 0; k < 48; k++) {
    const c = Math.cos((k * Math.PI) / 24), s = Math.sin((k * Math.PI) / 24);
    for (const f of [0, 0.3, 0.6, 0.9]) wet([Q.x + Q.rx * f * c, Q.z + Q.rz * f * s], f < 0.5);
    bank([Q.x + (Q.rx + 1) * c, Q.z + (Q.rz + 1) * s], [Q.x, Q.z]);
  }
  return { n, bad };
}
it('the water: all along the arm and in the pool, never over 0.9 m deep, its surface below the banks', () => {
  const { n, bad } = waterProblems(ALONE);
  expect(n).toBeGreaterThan(1500);
  expect(bad).toEqual([]);
  // CONTROL: the river dry; 0.2 m higher; its bed 1.6 m down
  const water = (by: number): Level => ({ ...ALONE, rivers: ALONE.rivers.map((r) => ({ ...r, surfaceY: r.surfaceY.map((y) => y + by) })) });
  expect(waterProblems({ ...ALONE, rivers: [] }).bad.some((q) => q.startsWith('no water'))).toBe(true);
  expect(waterProblems(water(0.2)).bad.some((q) => q.startsWith('the bank'))).toBe(true);
  expect(waterProblems(DEEP).bad.some((q) => q.includes('m deep'))).toBe(true);
});

// ---------------------------------------------------------------------------------------------- on foot
type Pace = 'walk' | 'run';
const PACE = { walk: MOVE.walkSpeed, run: MOVE.runSpeed };
/** him alone in a level, his feet at `at` */
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw }), w = { sim, p, jumps: 0, back: 0 };
  sim.add(p);
  sim.events.on('jump', () => void w.jumps++);
  sim.events.on('playerReturned', () => void w.back++);
  return w;
}
/** the stick toward a point */
function toward(p: Vec3, [x, z]: P2, pace: Pace): InputState {
  const i = emptyInput(), yaw = yawOf({ x: x - p.x, y: 0, z: z - p.z });
  i.move = { x: 0, y: pace === 'walk' ? 0.45 : 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

interface Way { name: string; gone: (s: Solid) => boolean; from: P2; to: P2; /** so high he gets on it */ crown: number; /** so far off its middle his lines lie */ side: number; /** m before it and behind it */ before: number }
const { bridge: BR, trunk: TR } = B, BR_X = (BR.x0 + BR.x1) / 2;
const WAYS: Way[] = [
  { name: 'the bridge', gone: ofBridge, from: [BR_X, BR.z0], to: [BR_X, BR.z1], crown: BR.crown, side: (BR.x1 - BR.x0) / 2 - R - 0.1, before: 1 },
  // (a cherry stands 1.5 m behind the trunk's north end, right in its line)
  { name: 'the fallen trunk', gone: (s) => s.tag === TAG.trunk, from: TR.from, to: TR.to, crown: TR.up, side: 0.15, before: 0.9 },
  ...B.crossings.map(({ from, to }, i): Way => ({ name: `the stepping stones at x ${from[0]}`, gone: (s) => stonesOf([s], i).length > 0, from, to, crown: 0, side: 0.2, before: 1.3 })),
];
/** `tries` times over a way and as often back, on lines side by side. What went wrong: empty when he came over every time in good time, without a jump and without a foot under the banks */
function over(level: Level, { from, to, crown, side, before }: Way, pace: Pace, tries: number, up = 0): string[] {
  const ph = new PhysicsWorld(level), long = Math.hypot(to[0] - from[0], to[1] - from[1]), ux = (to[0] - from[0]) / long, uz = (to[1] - from[1]) / long, bad: string[] = [], floor = FLOOR + up;
  for (const back of [false, true]) for (let n = 0; n < tries; n++) {
    const off = -side + (2 * side * n) / (tries - 1), place = (d: number): P2 => [from[0] + ux * d - uz * off, from[1] + uz * d + ux * off];
    const [a, b] = back ? [place(long + before), place(-before)] : [place(-before), place(long + before)];
    const w = world(level, { x: a[0], y: ph.groundHeight(a[0], a[1], floor + 0.5).y, z: a[1] }, yawOf({ x: b[0] - a[0], y: 0, z: b[1] - a[1] })), { sim, p } = w;
    // (half as long again as the way takes, and a second to get going: whoever is held up is too late. At a walk more: half a stick is less than walking speed)
    const time = Math.round((((long + 2 * before) / PACE[pace]) * (pace === 'walk' ? 2.4 : 1.5) + 1) / FIXED_DT);
    let least = Infinity, most = -Infinity, k = 0;
    for (; k < time && Math.hypot(p.pos.x - b[0], p.pos.z - b[1]) > 0.4; k++) {
      sim.step(toward(p.pos, b, pace), FIXED_DT);
      least = Math.min(least, p.pos.y - floor);
      most = Math.max(most, p.pos.y - floor);
    }
    const why = [k >= time && 'too late', w.jumps && 'he jumped', w.back && 'put back', least < -0.1 && `down to ${f2(least)}`, most < crown - 0.1 && `only up to ${f2(most)}`].filter(Boolean);
    if (why.length) bad.push(`${back ? 'back' : 'over'}, ${f2(off)} m off the middle: ${why.join(', ')}, at ${at3(p.pos)}`);
  }
  return bad;
}
describe('the player crosses the river, the border alone', () => {
  for (const way of WAYS) {
    for (const pace of Object.keys(PACE) as Pace[]) it(`over ${way.name} at a ${pace}: 10 of 10 each way, no jump, his feet never under the banks`, () => {
      expect(over(ALONE, way, pace, 10)).toEqual([]);
    }, T);
    it(`CONTROL: without ${way.name} the same walk goes through the water, every time`, () => {
      const bad = over(without(way.gone), way, 'walk', 5);
      expect(bad.length).toBe(10);
      for (const b of bad) expect(b).toContain('down to');
    }, T);
  }
});

// ---------------------------------------------------------------------------------------------- the enemies
type Foe = 'bandit' | 'blue knight';
const FOES: readonly Foe[] = ['bandit', 'blue knight'];
interface Chase { /** did he come to z `till`? */ over: boolean; /** his feet over the garden's floor on the way there */ high: number; low: number; at: string }
/** A real bandit or blue knight in spring, awake, the player standing still in summer: twenty seconds to come over to him */
function chase(level: Level, foe: Foe, from: P2, to: P2, till: number, up = 0): Chase {
  const ph = new PhysicsWorld(level), feet = ([x, z]: P2): Vec3 => ({ x, y: ph.groundHeight(x, z, FLOOR + up + 0.6).y + 0.002, z });
  const a = feet(from), p = feet(to), yaw = yawOf({ x: p.x - a.x, y: 0, z: p.z - a.z }), copy: Level = { ...level, spawns: { ...level.spawns, enemies: [] } };
  const run = (step: () => void, player: StubPlayer, him: { pos: Vec3 }): Chase => {
    let high = -Infinity, low = Infinity;
    for (let k = 0; k * FIXED_DT < 20 && him.pos.z > till; k++) {
      Object.assign(player.pos, p);
      Object.assign(player.vel, { x: 0, y: 0, z: 0 });
      player.health.hp = player.health.max;
      player.health.invuln = 5;
      step();
      high = Math.max(high, him.pos.y - FLOOR - up);
      low = Math.min(low, him.pos.y - FLOOR - up);
    }
    return { over: him.pos.z <= till, high, low, at: at3(him.pos) };
  };
  if (foe === 'bandit') {
    // (only one with a border, `letGo`, wades as slowly as the player: this one is so wide that he never reaches it)
    const w = banditWorld([banditSpawn(900, a, yaw, { letGo: { post: 1000, gap: 1000 } })], p, copy, 0, { check: false }), him = w.bandits()[0];
    w.step();
    wakeBandit(w, him);
    return run(() => w.step(), w.player, him);
  }
  const w = knightWorld([knightSpawn(901, a, yaw)], p, copy), him = w.heavies[0];
  w.step();
  wakeKnight(w, him as never);
  return run(() => w.step(), w.player, him);
}
/** over the bridge, and beside it through the water where nothing leads across; the knight's leash is 14 m */
const BY_BRIDGE = { x: BR_X, from: BR.z1 + 0.8, to: BR.z0 - 4, till: BR.z0 - 0.3 }, BY_WATER = { x: 86, from: 866.2, to: 854.6, till: 858.8 };
const chases = (level: Level, foe: Foe, way: typeof BY_BRIDGE, up = 0, asides = [-0.6, -0.3, 0, 0.3, 0.6]) => asides.map((d) => chase(level, foe, [way.x + d, way.from], [way.x + d / 2, way.to], way.till, up));

describe('the enemies cross the river, the border alone', () => {
  for (const foe of FOES) {
    it(`a ${foe} comes over the bridge from spring to summer, 5 of 5, with deep water beside it`, () => {
      const onlyBridge = without((s) => isMine(s) && !ofBridge(s), DEEP);
      expect(chases(onlyBridge, foe, BY_BRIDGE).filter((c) => !c.over || c.high < BR.crown - 0.1 || c.low < -0.1)).toEqual([]);
      // CONTROL: without the bridge the deep water stops him
      expect(chases(without(isMine, DEEP), foe, BY_BRIDGE).filter((c) => c.over)).toEqual([]);
    }, T);
    it(`a ${foe} wades through the shallow water from spring to summer, 5 of 5`, () => {
      const bare = without(isMine), deep = B.surface - B.bed;
      expect(chases(bare, foe, BY_WATER).filter((c) => !c.over || c.low > B.surface - FLOOR - 0.5 * deep)).toEqual([]);
      // CONTROL: through 1.6 m he does not
      expect(chases(without(isMine, DEEP), foe, BY_WATER).filter((c) => c.over)).toEqual([]);
    }, T);
  }
});

// ---------------------------------------------------------------------------------------------- the waterfall and the outer wall
describe('nobody gets over the outer wall from the waterfall', () => {
  const ROCKS = MINE.filter((s) => s.tag === TAG.cascade), FACE = ROCKS.find((s) => s.slideTop)!, LOW = ROCKS.filter((s) => s !== FACE);

  it('its face sheds him: dropped on it he comes down beside it, every time', () => {
    const { min, max } = FACE.box;
    const rests = (level: Level) => [min.x + 0.3, (min.x + max.x) / 2, max.x - 0.4].flatMap((x) => [min.z + 0.4, (min.z + max.z) / 2, max.z - 0.4].map((z) => {
      const { sim, p } = world(level, { x, y: max.y + 2, z });
      for (let k = 0; k < 300; k++) sim.step(emptyInput(), FIXED_DT);
      return p.motor.grounded && p.pos.y < max.y - 0.5 ? null : at3(p.pos);
    })).filter((v) => v !== null);
    expect(rests(ALONE)).toEqual([]);
    // CONTROL: with an ordinary top he stays on it
    expect(rests(withSolids(ALONE.solids.map((s) => (s === FACE ? { ...s, slideTop: false } : s)))).length).toBe(9);
  }, T);

  it('from every lower rock and from the ground before it, by every chain of moves, metres are left to the wall’s top', () => {
    const starts: Vec3[] = [...LOW.map((s) => ({ x: middle(s)[0], y: s.box.max.y + 0.002, z: middle(s)[1] })), { x: B.cascade.x0 - 1.5, y: FLOOR + 0.002, z: middle(FACE)[1] }];
    const climb = (level: Level, at: Vec3, yaw: number, chain: Chain): number => {
      const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), { p } = realPlayer(sim, at);
      for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
      let high = p.pos.y;
      for (let k = 0; k < 180; k++) { chainStep(sim, p, yaw, k, chain); high = Math.max(high, p.pos.y); }
      return high;
    };
    const highest = (level: Level) => Math.max(...starts.flatMap((at) => [0, -0.5, 0.5].flatMap((turn) => CHAINS.map((c) => climb(level, at, Math.PI / 2 + turn, c)))));
    const high = highest(ALONE), left = COURT.east.top - high, best = Math.max(...LOW.map((s) => s.box.max.y));
    console.log(`BORDER: the highest rock he may stand on is ${f2(best - FLOOR)} m over the floor; his feet got to ${f2(high - FLOOR)} m, ${f2(left)} m are left to the outer wall's top`);
    // (he did try: well over the rock he stood on)
    expect(high).toBeGreaterThan(best + 2);
    expect(left).toBeGreaterThan(WALL_RUN_CONTAINMENT.lineClearance);
    // (the lead's rule for a wall's top, from the highest place to stand, and even from the face's top if it held him)
    expect(COURT.east.top - best).toBeGreaterThan(WALL_RUN_CONTAINMENT.lineClearance);
    expect(COURT.east.top - FACE.box.max.y).toBeGreaterThan(WALL_RUN_CONTAINMENT.lineClearance);
    // CONTROL: a wall of 4.5 m he gets onto
    const low = FLOOR + 4.5;
    expect(highest(withSolids([...wallAt(low), ...ALONE.solids.filter((s) => s.tag !== STAGE)]))).toBeGreaterThan(low - 0.05);
  }, T);
});

// ---------------------------------------------------------------------------------------------- the finished level
describe('in the finished level', () => {
  let L: Level, ph: PhysicsWorld, up: number, floor: number;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
    up = palaceLift(L);
    floor = FLOOR + up;
  }, T);
  const { at: [sx, sz], r: SR } = P.seal;

  it('[LAWN] where the seal is drawn the ground is flush, and he runs across it in eight directions without a jolt', () => {
    const uneven = (level: Level) => {
      const world = new PhysicsWorld(level), bad: string[] = [];
      for (let x = -SR; x <= SR; x += 0.5) for (let z = -SR; z <= SR; z += 0.5) {
        if (Math.hypot(x, z) > SR) continue;
        const y = world.groundHeight(sx + x, sz + z, floor + 1).y - floor;
        if (Math.abs(y) > 0.02) bad.push(`${f2(y)} m at (${sx + x}, ${sz + z})`);
      }
      return bad;
    };
    const runs = (level: Level) => Array.from({ length: 8 }, (_, d) => (d * Math.PI) / 4).flatMap((yaw) => {
      const c = Math.sin(yaw) * (SR + 1), s = Math.cos(yaw) * (SR + 1), w = world(level, { x: sx - c, y: floor + 0.002, z: sz - s }, yaw), { sim, p } = w, goal: P2 = [sx + c, sz + s];
      let lo = Infinity, hi = -Infinity, slow = Infinity, k = 0;
      const time = Math.round((((2 * (SR + 1)) / MOVE.runSpeed) * 1.5 + 1) / FIXED_DT);
      for (; k < time && Math.hypot(p.pos.x - goal[0], p.pos.z - goal[1]) > 0.4; k++) {
        sim.step(toward(p.pos, goal, 'run'), FIXED_DT);
        lo = Math.min(lo, p.pos.y);
        hi = Math.max(hi, p.pos.y);
        // (after half a second he has his speed, and keeps it)
        if (k > 30) slow = Math.min(slow, Math.hypot(p.vel.x, p.vel.z));
      }
      const why = [k >= time && 'too late', hi - lo > 0.05 && `${f2(hi - lo)} m up and down`, slow < 0.95 * MOVE.runSpeed && `slowed to ${f2(slow)} m/s`, w.jumps && 'he jumped'].filter(Boolean);
      return why.length ? [`toward ${Math.round((yaw * 180) / Math.PI)}°: ${why.join(', ')}`] : [];
    });
    expect(uneven(L)).toEqual([]);
    expect(runs(L)).toEqual([]);
    // CONTROL: a slab 0.1 m high in its middle
    const slab: Solid = { id: 990_001, box: box3(sx - 2, floor - 0.4, sz - 2, sx + 2, floor + 0.1, sz + 2), material: 'stone' }, bumpy = withSolids([...L.solids, slab], L);
    expect(uneven(bumpy).length).toBeGreaterThan(0);
    expect(runs(bumpy).length).toBe(8);
  }, T);

  it('[LAWN] nothing but the ground lies where the seal is drawn, up to 3 m above it', () => {
    const on = (solids: readonly Solid[]) => solids.filter((s) => s.box.max.y > floor + 0.02 && s.box.min.y < floor + 3 && apart(rectOf(s), point(P.seal.at)) < SR).map(show);
    expect(on(L.solids)).toEqual([]);
    // CONTROL: a stone near its edge
    expect(on([...L.solids, { id: 990_002, box: box3(sx + SR - 0.5, floor - 0.4, sz - 0.4, sx + SR + 0.5, floor + 0.2, sz + 0.4), material: 'rock' }]).length).toBe(1);
  });

  it('[GROUND] the water: all along the arm and in the pool, never over 0.9 m deep, its surface below the banks', () => {
    const { n, bad } = waterProblems(L, up, 0.05);
    expect(n).toBeGreaterThan(1500);
    expect(bad.slice(0, 10)).toEqual([]);
    // CONTROL: the same water 0.6 m higher is too deep, and over its banks
    const high = waterProblems({ ...L, rivers: L.rivers.map((r) => ({ ...r, surfaceY: r.surfaceY.map((y) => y + 0.6) })) }, up).bad;
    expect([high.some((q) => q.includes('m deep')), high.some((q) => q.includes('its surface'))]).toEqual([true, true]);
  });

  for (const way of WAYS) for (const pace of Object.keys(PACE) as Pace[]) it(`[WIRED] over ${way.name} at a ${pace}: 3 of 3 each way`, () => {
    expect(L.solids.filter(way.gone).length, 'it stands').toBeGreaterThan(0);
    expect(over(L, way, pace, 3, up)).toEqual([]);
    // CONTROL: without it he goes through the water
    for (const b of over(without(way.gone, L), way, pace, 2, up)) expect(b).toContain('down to');
  }, T);

  for (const foe of FOES) it(`[WIRED] a ${foe} gets from spring to summer over the bridge and through the shallow water`, () => {
    expect(L.solids.filter(ofBridge).length, 'the bridge stands').toBeGreaterThan(0);
    expect(chases(L, foe, BY_BRIDGE, up, [-0.3, 0, 0.3]).filter((c) => !c.over || c.high < BR.crown - 0.1)).toEqual([]);
    expect(chases(L, foe, BY_WATER, up, [-0.3, 0, 0.3]).filter((c) => !c.over || c.low > B.surface - FLOOR - 0.1)).toEqual([]);
    // CONTROL: a wall along the north bank, from the garden's one end to the other, stops him
    const NORTH = 864;
    const shut = withSolids([...L.solids, { id: 990_003, box: box3(P.bounds.x0, floor - 1, NORTH, COURT.east.x0, floor + 6, NORTH + 0.3), material: 'stone' }], L);
    expect(chases(shut, foe, BY_WATER, up, [0]).filter((c) => c.over)).toEqual([]);
  }, T);

  it('[WIRED] behind the waterfall stands the outer wall in its full height', () => {
    const rocks = L.solids.filter((s) => s.tag === TAG.cascade), z = (B.cascade.z0 + B.cascade.z1) / 2;
    expect(rocks.length).toBe(MINE.filter((s) => s.tag === TAG.cascade).length);
    const left = ph.groundHeight(COURT.east.x0 + 0.5, z).y - Math.max(...rocks.map((s) => s.box.max.y));
    // (the wall goes down in steps from behind summer's tower)
    expect(left).toBeCloseTo((COURT.east.higher.find(([to]) => z < to)?.[1] ?? COURT.east.top) - FLOOR - B.cascade.high, 2);
    // CONTROL: the wall gone, the ground behind it is no such height
    const open = new PhysicsWorld(without((s) => s.box.min.x >= COURT.east.x0 - EPS && s.box.max.y > floor + 10, L));
    expect(open.groundHeight(COURT.east.x0 + 0.5, z).y).toBeLessThan(floor + COURT.east.top - FLOOR);
  });
});
