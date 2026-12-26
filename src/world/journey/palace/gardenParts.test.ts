// THE TEMPLE GARDEN's BUILDING BLOCKS (`gardenParts.ts`), seed 1, with the trees and the small pieces of `gardenLayouts.ts` among them. Most rows build them alone, on
// level ground with the plan's two lakes, and measure the solids against the plan: they need nothing else of the court. The rows on foot run there and once more in the
// finished level, garden, ground and the hall before the lane all on: those are WRITTEN FOR THE JOINED GARDEN, and stay red until World Terrain's ice and spring lake are in.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY, DECOR_SIZE, ENVELOPE } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { trunkBaseRadius } from '../../trunks';
import { LEG4 } from '../leg4';
import { ARROW_WALK } from './arrowWalk';
import { PAGODA } from './courtPagoda';
import { bigTrees, bigTrunkRadius, gardenLayouts } from './gardenLayouts';
import { GARDEN_DECOR_OF, GARDEN_PARTS, gardenBamboo, gardenParts, gardenPaths, type Season } from './gardenParts';
import { waterEdge } from './gardenWaters';
import { GARDEN_PLAN as P, type GardenTreeAt, type P2, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { PalaceBuilder } from './kit';
import { MAINS, TEMPLE_COURT_ON, type Site } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
/** the tallest thing on the open ground that is no cover */
const KNEE = 0.45;
const EYE = 1.55;

const f2 = (v: number) => v.toFixed(2);
const show = (s: Solid) => `#${s.id} ${s.tag} (${f2(s.box.min.x)}, ${f2(s.box.min.y)}, ${f2(s.box.min.z)}) … (${f2(s.box.max.x)}, ${f2(s.box.max.y)}, ${f2(s.box.max.z)})`;
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const middle = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rectOf = (s: Solid): Rect => ({ x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z });
/** the shortest way between two rects seen from above; 0 where they touch or overlap */
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), Math.max(b.z0 - a.z1, a.z0 - b.z1, 0));
const point = ([x, z]: P2): Rect => ({ x0: x, z0: z, x1: x, z1: z });
/** ... from a solid, by its real outline: a cylinder's is its circle */
const fromSolid = (s: Solid, r: Rect) => (s.shape === 'cylinder' ? Math.max(0, apart(point(middle(s)), r) - (s.box.max.x - s.box.min.x) / 2) : apart(rectOf(s), r));
const between = (a: Solid, b: Solid) => (b.shape === 'cylinder' ? Math.max(0, fromSolid(a, point(middle(b))) - (b.box.max.x - b.box.min.x) / 2) : fromSolid(a, rectOf(b)));
const SEASONS = Object.keys(P.trees) as Season[];
const treeTag = (season: Season) => `garden-tree-${season}`;
const isTree = (s: Solid) => !!s.tag?.startsWith('garden-tree-');
/** 1 on a lake's edge, 0 in its middle */
const inLake = (o: { x: number; z: number; rx: number; rz: number }, x: number, z: number) => Math.hypot((x - o.x) / o.rx, (z - o.z) / o.rz);

/** the pagoda's balcony at the plan's place: its size and its floor's height are the pagoda's own */
const BALCONY = ((): Rect & { y: number } => {
  const B = PAGODA.balcony, hx = (B.x1 - B.x0) / 2, hz = (B.z1 - B.z0) / 2, [x, z] = P.pagoda;
  return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz, y: P.floor + LEG4.pagoda.eaveTop };
})();
const GATES: Record<string, Rect> = {
  'gate 3': { x0: ARROW_WALK.g3.passage[0], z0: ARROW_WALK.g3.z0, x1: ARROW_WALK.g3.passage[1], z1: ARROW_WALK.g3.z1 },
  "the temple's gate": { x0: P.gate.x0, z0: P.gate.z, x1: P.gate.x1, z1: P.gate.z },
  "the berserker's gate": { x0: P.berserkerGate.x, z0: P.berserkerGate.z - P.berserkerGate.half, x1: P.berserkerGate.x, z1: P.berserkerGate.z + P.berserkerGate.half },
  // (summer's, autumn's and winter's: a face along x where the gate looks along z, and the other way round)
  ...Object.fromEntries(P.doors.places.map(({ group, at: [x, z], into }): [string, Rect] => {
    const a = into === '+z' ? P.doors.half : 0, c = into === '+z' ? 0 : P.doors.half;
    return [`the gate of group ${group}`, { x0: x - a, z0: z - c, x1: x + a, z1: z + c }];
  })),
};
/** the clear ground before every place where a wave comes down, on whichever wall it lies */
const DESCENTS = P.descents.map(({ name, at: [x, z], into }): Rect & { name: string } => {
  const a = P.descentClear, d = P.descentDeep;
  return into === '+x' ? { name, x0: x, z0: z - a, x1: x + d, z1: z + a } : { name, x0: x - a, z0: into === '+z' ? z : z - d, x1: x + a, z1: into === '+z' ? z + d : z };
});

/** THE STAGE: level ground at the plan's floor, the great lake's ice as ground with a bank sloping down to it, the spring lake as water, and what main hands over
 *  (the snow cherry with its column, one lantern). `BANK`: how far out from the lake's middle its bank begins, 1 its edge */
const BANK = 0.7;
/** the ground's cells are this wide, and it reaches this far round the garden */
const CELL = 2, ROUND = 14;
function stage(): Level {
  const { x0, z0, x1, z1 } = P.bounds, [gx, gz] = [x0, z0].map((v) => CELL * Math.floor((v - ROUND) / CELL)), [nx, nz] = [Math.ceil((x1 + ROUND - gx) / CELL), Math.ceil((z1 + ROUND - gz) / CELL)];
  const { lake: O, shallow: Q } = P, M = MAINS, r = trunkBaseRadius(M.cherry.kind, M.cherry.scale, M.cherry.seed)!, c = M.cherry.pos;
  const ground = (x: number, z: number) => {
    const e = inLake(O, x, z);
    if (e < 1) return O.ice + (P.floor - O.ice) * Math.max(0, (e - BANK) / (1 - BANK));
    return inLake(Q, x, z) < 1 ? Q.bed : P.floor;
  };
  return {
    name: 'the garden alone',
    bounds: box3(gx, 40, gz, gx + CELL * nx, 120, gz + CELL * nz),
    terrain: terrainFromFn(gx, gz, CELL, nx + 1, nz + 1, ground),
    solids: [{ id: 1, box: box3(c.x - r, c.y - 0.6, c.z - r, c.x + r, c.y + 1.8, c.z + r), material: 'wood', tag: 'trunk', shape: 'cylinder', leg: 4 }],
    zones: [],
    rivers: [{ points: [{ x: Q.x - Q.rx, y: Q.z }, { x: Q.x + Q.rx, y: Q.z }], widths: [2 * Q.rz, 2 * Q.rz], surfaceY: [Q.surface, Q.surface], flow: 0 }],
    decor: [{ ...M.cherry, id: 1, leg: 4 }, { ...M.lantern, id: 2, leg: 4 }],
    spawns: { player: { x: P.wayIn[0], y: P.floor, z: P.wayIn[1] }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
}
function built(): Level {
  const level = stage(), S: Site = { level, b: new PalaceBuilder(level), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenParts(S);
  gardenLayouts(S);
  return level;
}

describe("the temple garden's building blocks, alone on level ground", () => {
  const L = built(), ph = new PhysicsWorld(L);
  const tagged = (tag: string) => L.solids.filter((s) => s.tag === tag);
  const isAbutment = (s: Solid) => s.tag === 'outcrop' && s.shape === 'cylinder' && s.box.min.x >= P.bridge.x0 && s.box.max.x <= P.bridge.x1 && s.box.min.z >= P.bridge.z0 && s.box.max.z <= P.bridge.z1;
  const ofBridge = (s: Solid) => s.tag === 'garden-bridge' || s.tag === 'garden-bridge-rail' || isAbutment(s);
  /** how far a solid rises over the floor */
  const rise = (s: Solid) => s.box.max.y - P.floor;

  it('every place of the plan has its piece; every lantern is drawn in its own column, no tree is drawn from a record', () => {
    const near = (s: Solid, [x, z]: P2) => Math.hypot(middle(s)[0] - x, middle(s)[1] - z) < 0.6;
    for (const [tag, list, each] of [['garden-rock', P.rocks, 2], ['garden-stone', P.stones, 1], ['garden-lantern', P.lanterns, 1], ...SEASONS.map((q) => [treeTag(q), P.trees[q], 1] as const)] as const) {
      expect(tagged(tag).length, tag).toBe(each * list.length);
      for (const [x, z] of list) expect(tagged(tag).filter((s) => near(s, [x, z])).length, `${tag} at (${x}, ${z})`).toBe(each);
    }
    expect(L.decor.filter((d) => d.kind === MAINS.lantern.kind).length).toBe(P.lanterns.length);
    for (const at of P.lanterns) {
      const [d, ...more] = L.decor.filter((q) => q.kind === MAINS.lantern.kind && Math.hypot(q.pos.x - at[0], q.pos.z - at[1]) < 0.001);
      expect([!!d, more.length], `the lantern at (${at.join(', ')})`).toEqual([true, 0]);
      expect(GARDEN_DECOR_OF.get(L)!.has(d.id), 'the build may not take it out').toBe(true);
      const s = tagged('garden-lantern').find((q) => Math.hypot(middle(q)[0] - at[0], middle(q)[1] - at[1]) < 0.001)!;
      expect((s.box.max.x - s.box.min.x) / 2, 'its column is the size drawn').toBeCloseTo(DECOR_SIZE.stoneLantern.w / 2, 2);
    }
    // (main's own lantern moved, its id kept; main's snow cherry is gone, record and column, and nothing but lanterns has a record)
    expect(L.decor.filter((d) => d.tag === MAINS.lantern.tag).map((d) => [d.id, d.pos.x, d.pos.z])).toEqual([[2, ...P.lanterns[0]]]);
    expect(L.decor.filter((d) => d.kind !== MAINS.lantern.kind)).toEqual([]);
    expect(L.solids.filter((s) => s.id === 1 || s.tag === 'trunk')).toEqual([]);
  });

  it("the trees: the plan's places in its order, each a round column as thick as the trunk is drawn, `trunk` m high, its top shedding", () => {
    const trees = bigTrees(), bad: string[] = [];
    expect(trees.map((t) => [t.season, t.x, t.z, t.kind])).toEqual(SEASONS.flatMap((q) => P.trees[q].map(([x, z, kind]) => [q, x, z, kind])));
    for (const t of trees) {
      const s = tagged(treeTag(t.season)).find((q) => Math.hypot(middle(q)[0] - t.x, middle(q)[1] - t.z) < 0.001), what = `${t.season} (${t.x}, ${t.z})`;
      if (!s) { bad.push(`${what}: no column`); continue; }
      if (s.shape !== 'cylinder' || !s.slideTop || s.material !== 'wood') bad.push(`${what}: ${s.shape}, ${s.material}, ${s.slideTop ? 'sheds' : 'he stands on it'}`);
      if (Math.abs((s.box.max.x - s.box.min.x) / 2 - bigTrunkRadius(t)) > 0.002) bad.push(`${what}: not the size drawn, ${show(s)}`);
      if (Math.abs(s.box.max.y - ph.terrainHeight(t.x, t.z) - P.trunk) > 0.002 || s.box.min.y > ph.terrainHeight(t.x, t.z) - 0.5) bad.push(`${what}: its height, ${show(s)}`);
    }
    expect(bad).toEqual([]);
  });

  it('the bridge: no step at either end, no riser over 0.25 m, its crown in the middle, a rail on both sides', () => {
    const B = P.bridge, planks = tagged('garden-bridge').sort((a, b) => a.box.min.z - b.box.min.z), rails = tagged('garden-bridge-rail'), bad: string[] = [];
    expect([planks[0].box.min.z, planks[planks.length - 1].box.max.z]).toEqual([B.z0, B.z1]);
    const tops = planks.map((s) => s.box.max.y);
    for (const y of [tops[0], tops[tops.length - 1]]) expect(Math.abs(y - P.floor), 'an end lies flush').toBeLessThanOrEqual(0.03);
    expect(Math.max(...tops)).toBeCloseTo(P.floor + B.crown, 3);
    expect(tops.indexOf(Math.max(...tops))).toBe((tops.length - 1) / 2);
    planks.forEach((s, i) => {
      if ([s.box.min.x, s.box.max.x].join() !== [B.x0, B.x1].join()) bad.push(`its width: ${show(s)}`);
      if (s.slideTop) bad.push(`he cannot stand on ${show(s)}`);
      const next = planks[i + 1];
      if (next && Math.abs(next.box.min.z - s.box.max.z) > EPS) bad.push(`a gap after ${show(s)}`);
      if (next && Math.abs(next.box.max.y - s.box.max.y) > 0.25 + EPS) bad.push(`a riser of ${f2(next.box.max.y - s.box.max.y)} after ${show(s)}`);
      const own = rails.filter((r) => r.box.min.z === s.box.min.z && r.box.max.z === s.box.max.z);
      if (own.length !== 2 || own.some((r) => !r.slideTop || Math.abs(r.box.min.y - s.box.max.y) > EPS || Math.abs(r.box.max.y - s.box.max.y - 0.7) > 0.002)) bad.push(`the rails on ${show(s)}`);
    });
    expect(bad).toEqual([]);
  });

  it('free ice under the bridge: nothing stands in the open middle, only the two rounded abutments close the low ends', () => {
    const bad: string[] = [];
    let over = 0;
    for (let x: number = P.bridge.x0; x <= P.bridge.x1; x += 0.5) for (let z: number = P.bridge.z0; z <= P.bridge.z1; z += 0.25) {
      if (inLake(P.lake, x, z) >= 1) continue;
      over++;
      for (const s of ph.querySolids(box3(x - 0.01, P.lake.ice - 0.5, z - 0.01, x + 0.01, P.floor, z + 0.01))) {
        if (isAbutment(s) && (z <= 869.5 + EPS || z >= 877.0 - EPS)) continue;
        bad.push(`(${x}, ${z}): ${show(s)}`);
      }
    }
    expect(over).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });

  it('the stones at the water are 0.2 m high, low enough to step over on every side', () => {
    const high = 0.2;
    const problems = (stones: readonly Solid[]) => stones.flatMap((s) => {
      // (on a bank its upper side may lie in the ground, not the whole of it)
      const rises = [s.box.min.x, s.box.max.x].flatMap((x) => [s.box.min.z, s.box.max.z].map((z) => s.box.max.y - ph.terrainHeight(x, z))), most = Math.max(...rises);
      return most > Math.min(KNEE, ENVELOPE.autoStep) + EPS || Math.abs(most - high) > 0.002 ? [`${show(s)}: ${f2(most)} m`] : [];
    });
    expect(problems(tagged('garden-stone'))).toEqual([]);
    // THE CONTROL: 0.15 m higher he steps over them still, and each is told
    expect(problems(tagged('garden-stone').map((s) => ({ ...s, box: { ...s.box, max: { ...s.box.max, y: s.box.max.y + 0.15 } } }))).length).toBe(P.stones.length);
  });

  it('no lantern stands on the open ground, and none within 3 m of the balcony', () => {
    const problems = (places: readonly P2[]) => places.flatMap(([x, z]) => {
      const r = DECOR_SIZE.stoneLantern.w / 2, open = apart(point([x, z]), P.open) - r, balcony = apart(point([x, z]), BALCONY) - r;
      return [...(open <= 0 ? [`(${x}, ${z}) on the open ground`] : []), ...(balcony < 3 - EPS ? [`(${x}, ${z}): ${f2(balcony)} m from the balcony`] : [])];
    });
    expect(problems(P.lanterns)).toEqual([]);
    // THE CONTROL: one just inside the open ground's edge, and one 3 m from the balcony by its middle, so nearer by its side
    expect(problems([[P.open.x0 + 0.1, P.open.z0 + 0.1], [BALCONY.x1 + 3, P.pagoda[1]]]).length).toBe(2);
  });

  it('on the open ground nothing but the cover rocks is taller than his knee', () => {
    expect(L.solids.filter((s) => s.tag !== 'garden-rock' && rise(s) > KNEE + EPS && fromSolid(s, P.open) <= 0).map(show)).toEqual([]);
  });

  it('cover: from every place on the open ground a rock is at most 13.5 m away', () => {
    let far = 0, at = '';
    for (let x: number = P.open.x0; x <= P.open.x1; x += 0.5) for (let z: number = P.open.z0; z <= P.open.z1; z += 0.5) {
      const d = Math.min(...P.rocks.map((q) => Math.hypot(q[0] - x, q[1] - z)));
      if (d > far) (far = d), (at = `(${x}, ${z})`);
    }
    expect(far, at).toBeLessThanOrEqual(13.5);
  });

  it('a rock hides him whole when he stands behind it: from 16 sides, and from the balcony', () => {
    const r = BODY.player.radius, h = BODY.player.height, bad: string[] = [];
    const B = BALCONY, tower: P2[] = [[B.x0, B.z0], [B.x1, B.z0], [B.x0, B.z1], [B.x1, B.z1], [B.x1, P.pagoda[1]]];
    const near = tagged('garden-rock');
    for (const [x, z] of P.rocks) {
      const eyes: Vec3[] = [...tower.map(([ex, ez]) => ({ x: ex, y: B.y + EYE, z: ez })), ...Array.from({ length: 16 }, (_, k) => ({ x: x + 15 * Math.sin((k * Math.PI) / 8), y: P.floor + EYE, z: z + 15 * Math.cos((k * Math.PI) / 8) }))];
      const own = new Set(near.filter((s) => Math.hypot(middle(s)[0] - x, middle(s)[1] - z) < 0.6));
      for (const eye of eyes) {
        const l = Math.hypot(x - eye.x, z - eye.z), dx = (x - eye.x) / l, dz = (z - eye.z) / l;
        // (straight behind it, as near as his body fits)
        let d = 0;
        while (!ph.isFree(box3(x + dx * d - r, P.floor + 0.01, z + dz * d - r, x + dx * d + r, P.floor + h, z + dz * d + r))) d += 0.05;
        const px = x + dx * d, pz = z + dz * d;
        for (const ox of [-r, r]) for (const oz of [-r, r]) for (const y of [0.05, h / 2, h]) {
          const hit = ph.raycast(eye, { x: px + ox, y: P.floor + y, z: pz + oz }, (s) => !own.has(s));
          if (!hit?.solid) bad.push(`the rock at (${x}, ${z}), from ${at3(eye)}: ${y} m of him`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  // (that none stands in a descent's clear ground, on the open ground, on the main path or near the balcony: the rows for every solid say so)
  it('no tree stands on the terrace or its steps, nor in either lake', () => {
    const { up, floor, down } = P.terrace, trees = L.solids.filter(isTree), bad: string[] = [];
    expect(trees.length).toBe(bigTrees().length);
    for (const s of trees) {
      for (const [name, r] of Object.entries({ 'the way up': up, 'the terrace': floor, 'its steps': down })) if (fromSolid(s, r) <= 0) bad.push(`on ${name}: ${show(s)}`);
      const [x, z] = middle(s), r = (s.box.max.x - s.box.min.x) / 2;
      for (const [name, o] of [['the ice', P.lake], ['the spring lake', P.shallow]] as const)
        if (Array.from({ length: 24 }, (_, k) => inLake(o, x + r * Math.sin((k * Math.PI) / 12), z + r * Math.cos((k * Math.PI) / 12))).some((e) => e < 1)) bad.push(`in ${name}: ${show(s)}`);
    }
    expect(bad).toEqual([]);
  });

  it("nothing stands in a descent's clear ground, not even bamboo", () => {
    const bad: string[] = [];
    for (const D of DESCENTS) {
      for (const s of L.solids) if (fromSolid(s, D) <= 0) bad.push(`${D.name}: ${show(s)}`);
      for (const c of gardenBamboo()) if (apart(point([c.x, c.z]), D) <= 0) bad.push(`${D.name}: a cane at (${c.x}, ${c.z})`);
    }
    // THE CONTROL: a trunk in the middle of each of them, and one just behind its far edge
    const inOne = (x: number, z: number) => { const s: Solid = { id: 9_000_000, material: 'wood', tag: 'control', box: box3(x - 0.2, P.floor, z - 0.2, x + 0.2, P.floor + 2, z + 0.2) }; return DESCENTS.filter((D) => fromSolid(s, D) <= 0).map((D) => D.name); };
    for (const { name, at: [x, z], into } of P.descents) {
      const [u, v] = into === '+x' ? [1, 0] : into === '+z' ? [0, 1] : [0, -1], d = P.descentDeep;
      expect(inOne(x + (u * d) / 2, z + (v * d) / 2), name).toContain(name);
      expect(inOne(x + u * (d + 0.5), z + v * (d + 0.5)), name).not.toContain(name);
    }
    expect(bad).toEqual([]);
  });

  it("nothing stands within 3 m of the pagoda's balcony", () => {
    expect(L.solids.filter((s) => fromSolid(s, BALCONY) < 3 - EPS).map((s) => `${show(s)}: ${f2(fromSolid(s, BALCONY))} m`)).toEqual([]);
  });

  it('nothing but the bridge stands on the main path', () => {
    const line = gardenPaths().find((p) => p.main)!, bad: string[] = [];
    for (const s of L.solids) {
      if (ofBridge(s)) continue;
      const d = Math.min(...line.points.map((q) => fromSolid(s, point(q))));
      if (d < line.width / 2) bad.push(`${show(s)}: ${f2(d)} m from its middle`);
    }
    expect(bad).toEqual([]);
  });

  it('nothing stands within 2 m of a gate', () => {
    expect(Object.entries(GATES).flatMap(([name, g]) => L.solids.filter((s) => fromSolid(s, g) < 2 - EPS).map((s) => `${name}: ${show(s)}, ${f2(fromSolid(s, g))} m`))).toEqual([]);
  });

  it('no gap of 0.5 to 1 m between two pieces he cannot step over', () => {
    const tall = L.solids.filter((s) => rise(s) > KNEE), bad: string[] = [];
    tall.forEach((a, i) => {
      for (const b of tall.slice(i + 1)) {
        if (ofBridge(a) && ofBridge(b)) continue; // (its planks lie one behind the other)
        const d = between(a, b);
        if (d >= 0.5 - EPS && d < 1 - EPS) bad.push(`${f2(d)} m: ${show(a)} — ${show(b)}`);
      }
    });
    expect(bad).toEqual([]);
  });

  it("the first look from the terrace: no tree and no rock before the gate, the bridge's middle, the balcony's north-east corner, the berserker's gate and the spring lake's middle", () => {
    const eye = { x: P.terrace.view[0], y: P.terrace.top + 2.5, z: P.terrace.view[1] }, B = P.bridge, G = P.berserkerGate, Q = P.shallow, bad: string[] = [];
    const hides = (s: Solid) => isTree(s) || s.tag === 'garden-rock' || s.tag === 'garden-stone';
    const to: Record<string, Vec3[]> = {
      'the gate': [0.1, 2, 4].map((y) => ({ x: (P.gate.x0 + P.gate.x1) / 2, y: P.floor + y, z: P.gate.z })),
      "the bridge's middle": [{ x: (B.x0 + B.x1) / 2, y: P.floor + B.crown, z: (B.z0 + B.z1) / 2 }],
      "the balcony's corner": [{ x: BALCONY.x1, y: BALCONY.y, z: BALCONY.z1 }],
      // (the middle of its doors and their head: a cover rock stands before their foot)
      "the berserker's gate": [(P.floor + G.head) / 2, G.head].map((y) => ({ x: G.x, y, z: G.z })),
      "the spring lake's middle": [{ x: Q.x, y: Q.surface, z: Q.z }],
    };
    for (const [what, points] of Object.entries(to)) for (const q of points) {
      const hit = ph.raycast(eye, q, (s) => !hides(s));
      if (hit?.solid) bad.push(`${what}: ${show(hit.solid)}`);
    }
    expect(bad).toEqual([]);
  });

  it('whatever sheds him is narrow enough and has a way off from every point', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(capExitProblems(L, ph)).toEqual([]);
  });

  it('dropped on a rock, a lantern or a rail, whichever way he steers, he comes down beside it', () => {
    const starts: Vec3[] = [];
    const over = (s: Solid, dx = 0, dz = 0) => starts.push({ x: middle(s)[0] + dx, y: s.box.max.y + 2, z: middle(s)[1] + dz });
    for (const s of tagged('garden-rock')) for (const [dx, dz] of [[0, 0], [0.4, 0.4], [-0.4, 0.4]]) over(s, dx, dz);
    for (const s of tagged('garden-lantern')) over(s);
    tagged('garden-bridge-rail').filter((_, i) => i % 8 === 0).forEach((s) => over(s));
    const bad: string[] = [];
    let touched = 0;
    for (const q of starts) for (let d = 0; d <= 8; d++) {
      const { on, down, back, at } = dropped(L, q, d);
      if (on) touched++;
      if (!down || back) bad.push(`from ${at3(q)} toward ${d < 8 ? d * 45 : 'nothing'}: ${back ? 'put back' : 'still up'} at ${at3(at)}`);
    }
    // (without the stick he comes down on every one of them)
    expect(touched, 'he did land on them').toBeGreaterThanOrEqual(starts.length);
    expect(bad).toEqual([]);
  }, T);

  it('moving works: another place in the list moves exactly that piece', () => {
    // (one rock and one maple, 1.3 m and 0.9 m aside)
    const rocks = P.rocks as unknown as P2[], maples = P.trees.autumn as unknown as GardenTreeAt[], R = 4, C = 3, was = [rocks[R], maples[C]] as const;
    const moved: [P2, GardenTreeAt] = [[was[0][0] + 1.3, was[0][1]], [was[1][0], was[1][1] + 0.9, was[1][2]]];
    let M: Level;
    try {
      [rocks[R], maples[C]] = moved;
      M = built();
    } finally { [rocks[R], maples[C]] = was; }
    const byId = <X extends { id: number }>(list: X[]) => new Map(list.map((q) => [q.id, q]));
    const [a, b] = [byId(L.solids), byId(M.solids)], [p, q] = [byId(L.decor), byId(M.decor)];
    expect([[...b.keys()], [...q.keys()]]).toEqual([[...a.keys()], [...p.keys()]]);
    const other = [...a.values()].filter((s) => JSON.stringify(s) !== JSON.stringify(b.get(s.id))), drawn = [...p.values()].filter((d) => JSON.stringify(d) !== JSON.stringify(q.get(d.id)));
    expect(other.map((s) => s.tag).sort()).toEqual(['garden-rock', 'garden-rock', treeTag('autumn')]);
    for (const s of other) {
      const [x0, z0] = middle(s), [x1, z1] = middle(b.get(s.id)!), [dx, dz] = isTree(s) ? [0, 0.9] : [1.3, 0];
      expect([x1 - x0, z1 - z0].map((v, k) => Math.abs(v - [dx, dz][k]) < 0.002), show(s)).toEqual([true, true]);
    }
    expect(drawn, 'a tree has no record').toEqual([]);
  });

  it("the bamboo: one, two or three canes at a place, thin over the whole of summer, no two places in a clump or a row, clear of water, ways and trunks, the same every time, and no solid", () => {
    const canes = gardenBamboo(), places = P.thinBamboo, bad: string[] = [];
    expect(canes.length).toBe(places.reduce((n, q) => n + q[2], 0));
    expect(places.every((q) => q[2] >= 1 && q[2] <= 3)).toBe(true);
    expect(gardenBamboo()).toEqual(canes);
    expect(L.solids.filter((s) => s.material === 'bamboo')).toEqual([]);
    const lines = gardenPaths(), trunks = Object.values(P.trees).flat();
    for (const c of canes) {
      if (waterEdge(c.x, c.z) < 0.3) bad.push(`in the water: (${c.x}, ${c.z})`);
      if (lines.some((l) => l.points.some(([x, z]) => Math.hypot(x - c.x, z - c.z) < l.width / 2))) bad.push(`on a path: (${c.x}, ${c.z})`);
      if (trunks.some(([x, z]) => Math.hypot(x - c.x, z - c.z) < 0.7)) bad.push(`in a trunk: (${c.x}, ${c.z})`);
    }
    expect(bad).toEqual([]);
    // (how far from each place its nearest neighbour stands: never a clump, and never the same twice over)
    const near = (all: readonly (readonly number[])[]) => all.map((a) => Math.min(...all.filter((b) => b !== a).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
    const d = near(places), mean = d.reduce((a, b) => a + b, 0) / d.length, spread = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
    expect(Math.min(...d)).toBeGreaterThan(1.8);
    expect(spread, 'uneven').toBeGreaterThan(0.25);
    // THE CONTROL: planted in ranks
    const ranks = near(places.map((_, i) => [40 + (i % 12) * 3, 836 + Math.floor(i / 12) * 3]));
    expect(Math.max(...ranks) - Math.min(...ranks)).toBeLessThan(0.01);
    // (both halves of the quarter have some, west of the tower and round it)
    expect(places.filter((q) => q[0] < 78).length).toBeGreaterThan(30);
    expect(places.filter((q) => q[0] >= 78).length).toBeGreaterThan(30);
  });

  it("the seal's ways: whatever path comes near it lies dead straight on one of its five axes and points at its middle", () => {
    const { at: [cx, cz], r } = P.seal, W = P.sealWays;
    const wrong = (lines: ReturnType<typeof gardenPaths>) => {
      const bad: string[] = [], used = new Set<number>();
      for (const l of lines) for (const [x, z] of l.points) {
        const u = x - cx, v = z - cz, d = Math.hypot(u, v);
        if (d < r - 0.01 || d > r + W.straight - 0.2) continue;
        const off = W.ways.map(([a, b]) => (a * u + b * v > 0 ? Math.abs(a * v - b * u) : Infinity)), least = Math.min(...off);
        if (least > 0.2) bad.push(`(${f2(x)}, ${f2(z)}) is ${f2(least)} m beside`);
        else used.add(off.indexOf(least));
      }
      return { bad, used: used.size };
    };
    expect(wrong(gardenPaths())).toEqual({ bad: [], used: W.ways.length });
    // THE CONTROL: a path as it came before, at a slant
    expect(wrong([{ points: [[37, 861], [38, 860.3], [39, 859.5]], width: 2, main: false, stepping: false }]).bad.length).toBeGreaterThan(0);
  });

  it("the paths: through every point of the plan, without a corner, and straight along the bridge's middle", () => {
    const lines = gardenPaths(), B = P.bridge, bad: string[] = [];
    expect(lines.map((l) => l.main)).toEqual([true, ...P.sidePaths.map(() => false)]);
    expect(lines[0].width).toBe(P.pathWide);
    // (each by its place in the plan's list, not by how many there are: were the main path counted with them, the next one would have the stones)
    const stepping = (all: typeof lines) => P.sidePaths.flatMap((line, i) => (all.find((l) => !l.main && [0, 1].every((c) => l.points[0][c] === line[0][c] && l.points[l.points.length - 1][c] === line[line.length - 1][c]))?.stepping ? [i] : []));
    expect([lines[0].stepping, stepping(lines)], 'the ones of stepping stones').toEqual([false, [...P.steppingPaths]]);
    expect(stepping(lines.map((l, i) => ({ ...l, stepping: lines[i - 1]?.stepping ?? false }))), 'THE CONTROL: one line off').not.toEqual([...P.steppingPaths]);
    lines.forEach((l, i) => {
      for (const q of i ? P.sidePaths[i - 1] : P.path) if (!l.points.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 0.002)) bad.push(`line ${i} misses (${q.join(', ')})`);
      for (let k = 1; k < l.points.length; k++) {
        const [a, b, c] = [l.points[k - 1], l.points[k], l.points[k + 1]], step = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (step > 0.75) bad.push(`line ${i}: ${f2(step)} m to (${b.join(', ')})`);
        if (!c) continue;
        const turn = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
        if (turn > Math.PI / 6) bad.push(`line ${i}: a corner of ${((turn * 180) / Math.PI).toFixed(0)}° at (${b.join(', ')})`);
      }
    });
    for (const [x, z] of lines[0].points) if (z >= B.z0 && z <= B.z1 && Math.abs(x - (B.x0 + B.x1) / 2) > 0.002) bad.push(`off the bridge's middle at (${x}, ${z})`);
    expect(bad).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------- the real player
type Pace = 'sneak' | 'run' | 'sprint';
/** him alone in a level, his feet at `at` */
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw });
  sim.add(p);
  return { sim, p };
}
/** the stick toward a point */
function toward(p: Vec3, x: number, z: number, pace: Pace): InputState {
  const i = emptyInput(), yaw = yawOf({ x: x - p.x, y: 0, z: z - p.z });
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  if (pace !== 'run') i.down[pace] = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

/** He falls onto a top that sheds him, `d` eighths of a turn on the stick, 8: none. `late`: the stick only once he has touched it */
function dropped(level: Level, from: Vec3, d: number, late = false): { on: boolean; down: boolean; back: number; at: Vec3 } {
  const { sim, p } = world(level, from), caps = level.solids.filter((s) => s.slideTop && fromSolid(s, point([from.x, from.z])) < 30);
  const under = (s: Solid) => Math.abs(p.pos.y - s.box.max.y) < 0.06;
  let back = 0, on = false, down = false;
  sim.events.on('playerReturned', () => void back++);
  for (let k = 0; k < 300 && !down; k++) {
    const i = emptyInput();
    if (d < 8 && (on || !late)) { i.cameraYaw = (d * Math.PI) / 4; i.move = { x: 0, y: 1 }; i.down.forward = true; }
    sim.step(i, FIXED_DT);
    on ||= caps.some((s) => under(s) && fromSolid(s, point([p.pos.x, p.pos.z])) < BODY.player.radius);
    down = p.motor.grounded && !caps.some((s) => under(s) && fromSolid(s, point([p.pos.x, p.pos.z])) <= 0);
  }
  return { on, down, back, at: p.pos };
}
/** what stops him where he would stand at (x, z), beyond a step's height and with 0.1 m over his head. HE STANDS ON THE HIGHEST GROUND UNDER HIS FEET, the middle or
 *  a corner, as the motor has it: on a bank that is higher than under his middle, and beneath the arch it takes his head up to the planks */
const inHisWay = (ph: PhysicsWorld, x: number, z: number): Solid | undefined => {
  const c = 0.9 * BODY.player.radius, r = BODY.player.radius + 0.05;
  const g = Math.max(ph.terrainHeight(x, z), ...[-c, c].flatMap((dx) => [-c, c].map((dz) => ph.terrainHeight(x + dx, z + dz))));
  return ph.querySolids(box3(x - r, g + ENVELOPE.autoStep + 0.05, z - r, x + r, g + BODY.player.height + 0.1, z + r))[0];
};

for (const where of ['alone', 'in the finished level'] as const) describe(`on his own feet, the garden ${where}`, () => {
  let L: Level, ph: PhysicsWorld, up: number;
  beforeAll(() => {
    if (where === 'alone') L = built();
    else {
      const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
      try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    }
    ph = new PhysicsWorld(L);
    up = palaceLift(L);
  }, T);
  const stands = () => expect(L.solids.some((s) => s.tag === 'garden-bridge'), 'the bridge is built').toBe(true);
  if (where !== 'alone') it('nothing of the old ward grows in it any more: no snowy grass, no reeds, no cane, but outside its walls they stand as before', () => {
    const old = L.decor.filter((d) => d.kind === 'grass' || d.kind === 'reeds' || d.kind === 'bamboo'), B = P.bounds, H = P.hallCorner;
    // (the south-west corner is the audience hall's)
    const inside = old.filter((d) => d.pos.x > B.x0 && d.pos.x < B.x1 && d.pos.z > B.z0 && d.pos.z < B.z1 && !(d.pos.x < H.x && d.pos.z < H.z));
    expect(inside.map((d) => `#${d.id} ${d.kind} ${d.tag ?? ''} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`)).toEqual([]);
    expect(old.length).toBeGreaterThan(1000);
  });
  /** on dry ground past a lake's edge */
  const ashore = (o: Parameters<typeof inLake>[0], x: number, z: number, y: number) => inLake(o, x, z) > 1 && y > P.floor + up - 0.1;
  /** the first thing in his way on a straight line out of a lake */
  const blocked = (o: Parameters<typeof inLake>[0], x: number, z: number, dx: number, dz: number): Solid | undefined => {
    for (let t = 0; t < 50; t += 0.1) {
      const s = inHisWay(ph, x + dx * t, z + dz * t);
      if (s || ashore(o, x + dx * t, z + dz * t, ph.terrainHeight(x + dx * t, z + dz * t))) return s;
    }
    return undefined;
  };
  const wet = (p: Vec3) => { const w = ph.waterAt(p.x, p.z); return !!w && p.y < w.surfaceY; };

  for (const pace of ['sneak', 'run', 'sprint'] as Pace[]) it(`over the bridge at a ${pace}: 10 of 10 each way, no jump, no fall`, () => {
    stands();
    const B = P.bridge, before = 3, speed = { sneak: 2.2, run: 8.5, sprint: 12.5 }[pace], bad: string[] = [];
    // (ten lines beside each other, from rail to rail)
    const free = GARDEN_PARTS.bridge.rail.wide + BODY.player.radius + 0.05;
    for (const north of [true, false]) for (let n = 0; n < 10; n++) {
      const x = B.x0 + free + ((B.x1 - B.x0 - 2 * free) * n) / 9, [z0, z1] = north ? [B.z0 - before, B.z1 + before] : [B.z1 + before, B.z0 - before];
      const { sim, p } = world(L, { x, y: ph.groundHeight(x, z0, P.floor + up + 0.5).y, z: z0 }, north ? 0 : Math.PI);
      let jumps = 0, back = 0, least = Infinity, crown = -Infinity, k = 0;
      sim.events.on('jump', () => void jumps++);
      sim.events.on('playerReturned', () => void back++);
      // (half as long again as the way takes, and a second to get going: whoever is held up is too late)
      const time = Math.round(((Math.abs(z1 - z0) / speed) * 1.5 + 1) / FIXED_DT);
      for (; k < time && Math.abs(p.pos.z - z1) > 0.5; k++) {
        sim.step(toward(p.pos, x, z1, pace), FIXED_DT);
        least = Math.min(least, p.pos.y);
        crown = Math.max(crown, p.pos.y);
      }
      const why = [k >= time && 'too late', jumps && 'he jumped', back && 'put back', least < P.floor + up - 0.1 && `down to ${f2(least)}`, crown < P.floor + up + B.crown - 0.1 && `only up to ${f2(crown)}`].filter(Boolean);
      if (why.length) bad.push(`${north ? 'north' : 'south'} on x ${f2(x)}: ${why.join(', ')}, at ${at3(p.pos)}`);
    }
    expect(bad).toEqual([]);
  }, T);

  it('under the bridge over the ice, 10 of 10 each way: upright, no jump, nothing holds his head', () => {
    stands();
    const B = P.bridge, r = BODY.player.radius, before = 3, bad: string[] = [], free: number[] = [];
    // (the lines on which he has room under the arch over its whole width; toward both shores it comes down to the bank)
    for (let z: number = B.z0; z <= B.z1; z += 0.25) {
      let room = true;
      for (let x = B.x0 - r; x <= B.x1 + r && room; x += 0.1) room = !inHisWay(ph, x, z);
      if (room) free.push(z);
    }
    const z0 = free[0], z1 = free[free.length - 1];
    expect(z1 - z0, 'how wide the way under it is').toBeGreaterThanOrEqual(6);
    console.log(`UNDER THE BRIDGE, ${where}: free from z ${f2(z0)} to ${f2(z1)}`);
    // (THE CONTROL: where the abutments or low planks close the ends of the arch, there is no room)
    expect([z0 - 0.5, z1 + 0.5].map((z) => Array.from({ length: 41 }, (_, k) => inHisWay(ph, B.x0 + ((B.x1 - B.x0) * k) / 40, z)?.tag).some((tag) => tag === 'garden-bridge' || tag === 'outcrop')), 'just beside the way').toEqual([true, true]);
    expect(free.length, 'one way, not two').toBe(Math.round((z1 - z0) / 0.25) + 1);
    for (const east of [true, false]) for (let n = 0; n < 10; n++) {
      const z = z0 + ((z1 - z0) * n) / 9, [x0, x1] = east ? [B.x0 - before, B.x1 + before] : [B.x1 + before, B.x0 - before];
      const { sim, p } = world(L, { x: x0, y: ph.terrainHeight(x0, z), z }, east ? Math.PI / 2 : -Math.PI / 2);
      let jumps = 0, back = 0, k = 0, held = 0, low = 0, highest = -Infinity;
      sim.events.on('jump', () => void jumps++);
      sim.events.on('playerReturned', () => void back++);
      for (; k < 180 && Math.abs(p.pos.x - x1) > 0.5; k++) {
        const was = p.pos.x;
        sim.step(toward(p.pos, x1, z, 'run'), FIXED_DT);
        if (p.pos.x < B.x0 - r || p.pos.x > B.x1 + r) continue;
        highest = Math.max(highest, p.pos.y);
        if (p.motor.height < 1.5) low++;
        if (Math.abs(p.pos.x - was) < (8.5 * FIXED_DT) / 2) held++;
      }
      const why = [k >= 180 && 'too late', jumps && 'he jumped', back && 'put back', low && 'he ducked', held && `held for ${held} steps`, highest > P.floor + up && `up at ${f2(highest)}`].filter(Boolean);
      if (why.length) bad.push(`${east ? 'east' : 'west'} on z ${f2(z)}: ${why.join(', ')}, at ${at3(p.pos)}`);
    }
    expect(bad).toEqual([]);
  }, T);

  it('out from under the bridge: old wedges are closed; from Sakura’s lines straight at either bank in <= 2 s (max still <= 0.3 s), 0/16 directions stuck, seal in <= 2 s', () => {
    stands();
    const B = P.bridge, bad: string[] = [];
    // The three old wedged spots under the low ends are now closed by the rounded stone abutments
    for (const [nm, x, z] of [['decent 5', 6.19, 867.85], ['ordinary 0', 6.08, 867.88], ['decent 0', 5.55, 878.37]] as const) {
      if (!inHisWay(ph, x, z)) bad.push(`old wedge ${nm} (${x}, ${z}) is still open`);
    }
    const spots: readonly [string, number, number][] = [
      ['decent 5 line', 6.19, 869.8],
      ['ordinary 0 line', 6.08, 869.8],
      ['decent 0 line', 5.55, 876.6],
      ['west side', 3.65, 876.5],
    ];
    const clear = (x: number, z: number) => x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1;
    // Straight at either bank with the ordinary run: open ground within 2 s, never still > 0.3 s, never put back
    for (const [nm, x, z] of spots) for (const [dir, yaw] of [['south', Math.PI], ['north', 0]] as const) {
      const { sim, p } = world(L, { x, y: ph.terrainHeight(x, z), z }, yaw);
      let back = 0, outAt = -1, still = 0, maxStill = 0;
      sim.events.on('playerReturned', () => void back++);
      for (let k = 0; k < Math.round(2.5 / FIXED_DT); k++) {
        const bx = p.pos.x, bz = p.pos.z;
        sim.step(toward(p.pos, p.pos.x + Math.sin(yaw) * 10, p.pos.z + Math.cos(yaw) * 10, 'run'), FIXED_DT);
        if (Math.hypot(p.pos.x - bx, p.pos.z - bz) < 0.01) { still++; maxStill = Math.max(maxStill, still * FIXED_DT); } else still = 0;
        if (outAt < 0 && clear(p.pos.x, p.pos.z)) { outAt = (k + 1) * FIXED_DT; break; }
      }
      if (back || outAt < 0 || outAt > 2 || maxStill > 0.3) bad.push(`${nm} -> ${dir}: outAt=${outAt < 0 ? 'never' : f2(outAt)}s maxStill=${f2(maxStill)}s back=${back} at ${at3(p.pos)}`);
    }
    // Sixteen directions (steps of 22.5°): sticks (< 0.5 m moved in 3 s) in 0 of 16
    for (const [nm, x, z] of spots) for (let k = 0; k < 16; k++) {
      const yaw = (k * Math.PI) / 8, { sim, p } = world(L, { x, y: ph.terrainHeight(x, z), z }, yaw);
      let back = 0;
      sim.events.on('playerReturned', () => void back++);
      const from = { ...p.pos };
      for (let n = 0; n < Math.round(3 / FIXED_DT); n++) sim.step(toward(p.pos, p.pos.x + Math.sin(yaw) * 10, p.pos.z + Math.cos(yaw) * 10, 'run'), FIXED_DT);
      if (back || Math.hypot(p.pos.x - from.x, p.pos.z - from.z) < 0.5) bad.push(`${nm} yaw ${k * 22.5}°: stuck at ${at3(p.pos)} back=${back}`);
    }
    // Straight at the seal (31, 866): clears the bridge within 2 s
    for (const [nm, x, z] of spots.slice(0, 3)) {
      const { sim, p } = world(L, { x, y: ph.terrainHeight(x, z), z }, 0);
      let back = 0, outAt = -1;
      sim.events.on('playerReturned', () => void back++);
      for (let k = 0; k < Math.round(2.5 / FIXED_DT); k++) {
        sim.step(toward(p.pos, 31, 866, 'run'), FIXED_DT);
        if (outAt < 0 && clear(p.pos.x, p.pos.z)) { outAt = (k + 1) * FIXED_DT; break; }
      }
      if (back || outAt < 0 || outAt > 2) bad.push(`${nm} -> seal: outAt=${outAt < 0 ? 'never' : f2(outAt)}s back=${back} at ${at3(p.pos)}`);
    }
    expect(bad).toEqual([]);
  }, T);

  /** He runs straight on until he is ashore. Null: he got there without a jump, a swim or a return */
  const runsOut = (o: Parameters<typeof inLake>[0], x: number, z: number, dx: number, dz: number): string | null => {
    const { sim, p } = world(L, { x, y: ph.terrainHeight(x, z), z });
    let out = false, jumps = 0, back = 0, swum = false;
    sim.events.on('jump', () => void jumps++);
    sim.events.on('playerReturned', () => void back++);
    for (let k = 0; k < 900 && !out; k++) {
      sim.step(toward(p.pos, p.pos.x + dx, p.pos.z + dz, 'run'), FIXED_DT);
      swum ||= p.motor.mode === 'swim';
      out = p.motor.grounded && !wet(p.pos) && ashore(o, p.pos.x, p.pos.z, p.pos.y);
    }
    const why = [!out && 'held', jumps && 'he jumped', back && 'put back', swum && 'he swam'].filter(Boolean);
    return why.length ? `from (${f2(x)}, ${f2(z)}) toward (${f2(dx)}, ${f2(dz)}): ${why.join(', ')} at ${at3(p.pos)}` : null;
  };

  it('the ice: no water on it, and from every place he walks out in eight directions', () => {
    stands();
    const O = P.lake, bad: string[] = [];
    let places = 0;
    for (let x: number = O.x - O.rx + 0.5; x < O.x + O.rx; x += 2.5) for (let z: number = O.z - O.rz + 0.6; z < O.z + O.rz; z += 2) {
      if (inLake(O, x, z) >= 1) continue;
      if (ph.waterAt(x, z)) bad.push(`water at (${f2(x)}, ${f2(z)})`);
      // (the ice itself, not its bank, and where he has room to stand)
      if (ph.terrainHeight(x, z) > O.ice + up + 0.05 || inHisWay(ph, x, z)) continue;
      places++;
      let ways = 0;
      for (let k = 0; k < 8; k++) {
        const dx = Math.sin((k * Math.PI) / 4), dz = Math.cos((k * Math.PI) / 4), s = blocked(O, x, z, dx, dz);
        // (the arch's low ends, their stone abutments, and the lanterns beside them stand on the shore: straight at them there is no way out)
        if (s) { if (s.tag !== 'garden-bridge' && s.tag !== 'garden-bridge-rail' && s.tag !== 'garden-lantern' && s.tag !== 'outcrop') bad.push(`from (${f2(x)}, ${f2(z)}): ${show(s)} in his way`); continue; }
        ways++;
        const why = runsOut(O, x, z, dx, dz);
        if (why) bad.push(why);
      }
      // (under the arch's two low ends the shore is close and the arch stands in five of them: three are enough to walk out by)
      const underEnd = x > P.bridge.x0 && x < P.bridge.x1;
      if (ways < (underEnd ? 3 : 4)) bad.push(`from (${f2(x)}, ${f2(z)}): only ${ways} of 8 ways are open`);
    }
    expect(places).toBeGreaterThanOrEqual(30);
    expect(bad).toEqual([]);
  }, T);

  it('the spring lake: he wades through it and gets out on every side, without a jump and without swimming', () => {
    stands();
    const Q = P.shallow, bad: string[] = [];
    let tried = 0;
    for (let n = 0; n < 24; n++) {
      // (straight through the middle, from as far on the other side as nothing stands in his way)
      const a = (n * Math.PI) / 12, ex = Q.rx * Math.sin(a), ez = Q.rz * Math.cos(a), l = Math.hypot(ex, ez);
      const from = Array.from({ length: 33 }, (_, k): P2 => [Q.x + (k * 0.05 - 0.7) * ex, Q.z + (k * 0.05 - 0.7) * ez]).filter(([x, z]) => wet({ x, y: ph.terrainHeight(x, z), z }));
      if (!from.length) { bad.push(`no water toward (${f2(Q.x + ex)}, ${f2(Q.z + ez)})`); continue; }
      const start = from.find(([x, z]) => !blocked(Q, x, z, ex / l, ez / l));
      if (!start) {
        // (a lantern on the waterline, a cherry on the bank and a pier of the walk he goes round)
        const s = blocked(Q, ...from[from.length - 1], ex / l, ez / l)!;
        if (s.tag !== 'garden-lantern' && s.tag !== treeTag('spring') && s.tag !== 'cherry-walk-pier') bad.push(`toward (${f2(Q.x + ex)}, ${f2(Q.z + ez)}): ${show(s)} in his way`);
        continue;
      }
      tried++;
      const why = runsOut(Q, ...start, ex / l, ez / l);
      if (why) bad.push(why);
    }
    // (at most four of the 24 directions end at a lantern, a trunk or a pier)
    expect(tried).toBeGreaterThanOrEqual(20);
    expect(bad).toEqual([]);
  }, T);

  for (const season of SEASONS) describe(`a tree of ${season} helps nobody up`, () => {
    const trunks = () => { const all = L.solids.filter((s) => s.tag === treeTag(season)); expect(all.length).toBe(P.trees[season].length); return all; };

    it('dropped onto the trunk he slides off, 20 of 20', () => {
      const all = trunks(), bad: string[] = [];
      for (let n = 0; n < 20; n++) {
        const s = all[n % all.length], [x, z] = middle(s), a = n * 2.4, from = { x: x + 0.1 * Math.sin(a), y: s.box.max.y + 2, z: z + 0.1 * Math.cos(a) };
        const { on, down, back, at } = dropped(L, from, n % 9, true);
        if (!on || !down || back || at.y > P.floor + up + 0.5) bad.push(`${n}, ${show(s)}: ${!on ? 'he missed it' : back ? 'put back' : 'still up'} at ${at3(at)}`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('running at the trunk and jumping from everything that bears him, his feet stay under 2.6 m, 20 of 20', () => {
      const all = trunks(), r = BODY.player.radius, bad: string[] = [];
      for (let n = 0; n < 20; n++) {
        const s = all[n % all.length], [x, z] = middle(s), wide = (s.box.max.x - s.box.min.x) / 2;
        // (from 2 m off, on the first side from the n-th on that is free)
        const from = Array.from({ length: 16 }, (_, k) => n * 2.4 + (k * Math.PI) / 8).map((a) => ({ x: x + 2 * Math.sin(a), z: z + 2 * Math.cos(a) }))
          .map((q) => ({ ...q, y: ph.terrainHeight(q.x, q.z) + 0.01 })).find((q) => ph.isFree(box3(q.x - r, q.y + 0.01, q.z - r, q.x + r, q.y + BODY.player.height, q.z + r)));
        if (!from) { bad.push(`no room beside ${show(s)}`); continue; }
        const { sim, p } = world(L, from);
        let top = -Infinity, jumps = 0, touched = false;
        sim.events.on('jump', () => void jumps++);
        for (let k = 0; k < 300; k++) {
          const i = toward(p.pos, x, z, 'run');
          // (a jump only from footing: the second one in the air carries him as high beside any tree. `n` shifts the first)
          if (p.motor.grounded && k > n % 10) i.pressed.jump = true;
          i.down.jump = true;
          sim.step(i, FIXED_DT);
          top = Math.max(top, p.pos.y);
          touched ||= Math.hypot(p.pos.x - x, p.pos.z - z) < wide + r * Math.SQRT2 + 0.05;
        }
        if (!touched || jumps < 3 || top > P.floor + up + 2.6) bad.push(`${n}, ${show(s)}: feet at most ${f2(top - P.floor - up)} m up, ${jumps} jumps${touched ? '' : ', never at the trunk'}`);
      }
      expect(bad).toEqual([]);
    }, T);
  });
});
